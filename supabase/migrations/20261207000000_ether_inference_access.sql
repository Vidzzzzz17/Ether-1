-- Apply in the Ether-01 Supabase project only. No prompts or replies are stored here.
create schema if not exists ether_private;
revoke all on schema ether_private from public, anon, authenticated;

create table if not exists ether_private.inference_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);
create table if not exists ether_private.inference_counter (
  lane text not null check (lane in ('chat', 'image')),
  window_start timestamptz not null,
  subject text not null,
  used integer not null check (used > 0),
  primary key (lane, window_start, subject)
);
alter table ether_private.inference_access enable row level security;
alter table ether_private.inference_counter enable row level security;

create or replace function public.ether_consume_inference(p_user_id uuid, p_lane text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_start timestamptz := pg_catalog.date_bin('1 hour'::interval, pg_catalog.statement_timestamp(), '2000-01-01 00:00:00+00'::timestamptz);
  v_user_max integer;
  v_total_max integer;
  v_user integer;
  v_total integer;
begin
  case p_lane
    when 'chat' then v_user_max := 30; v_total_max := 180;
    when 'image' then v_user_max := 3; v_total_max := 12;
    else return 'invalid';
  end case;

  -- All instances share a transaction-scoped lane lock. Quotas count attempts,
  -- not successful generations, so disconnects cannot sidestep the cap.
  perform pg_catalog.pg_advisory_xact_lock(19782026, case p_lane when 'chat' then 1 else 2 end);
  if p_user_id is null or not exists (
    select 1 from ether_private.inference_access where user_id=p_user_id and enabled
  ) then return 'not_enrolled'; end if;

  select used into v_user from ether_private.inference_counter
    where lane=p_lane and window_start=v_start and subject=p_user_id::text;
  select used into v_total from ether_private.inference_counter
    where lane=p_lane and window_start=v_start and subject='@all';
  if coalesce(v_user,0)>=v_user_max or coalesce(v_total,0)>=v_total_max then
    return 'rate_limited';
  end if;

  insert into ether_private.inference_counter as existing(lane,window_start,subject,used)
    values (p_lane,v_start,p_user_id::text,1),(p_lane,v_start,'@all',1)
    on conflict (lane,window_start,subject) do update set used=existing.used+1;

  delete from ether_private.inference_counter
    where lane=p_lane and window_start < v_start - '24 hours'::interval;
  return 'allowed';
end;
$$;

revoke all on function public.ether_consume_inference(uuid,text) from public, anon, authenticated;
grant execute on function public.ether_consume_inference(uuid,text) to service_role;
