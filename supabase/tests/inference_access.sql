-- This test is for an already migrated disposable database. It rolls back.
-- The first two fixture UUIDs must be present in auth.users.
begin;
insert into ether_private.inference_access (user_id) values ('00000000-0000-4000-8000-000000000001');
set local role service_role;
do $$
declare result text;
begin
  result:=public.ether_consume_inference('00000000-0000-4000-8000-000000000002','chat');
  if result<>'not_enrolled' then raise exception 'unenrolled user accepted'; end if;
  for i in 1..3 loop
    if public.ether_consume_inference('00000000-0000-4000-8000-000000000001','image')<>'allowed' then
      raise exception 'image attempt % incorrectly blocked',i;
    end if;
  end loop;
  if public.ether_consume_inference('00000000-0000-4000-8000-000000000001','image')<>'rate_limited' then
    raise exception 'image quota not enforced';
  end if;
  if public.ether_consume_inference('00000000-0000-4000-8000-000000000001','chat')<>'allowed' then
    raise exception 'lanes were not independent';
  end if;
end;
$$;
rollback;
