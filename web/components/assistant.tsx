"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Artifact, ChatMessage } from "@/lib/types";
import { Dictate } from "./dictate";
import { CanvasExportActions } from "./canvas-export-actions";
import { readPreviewStream } from "@/lib/preview-stream";
import { MAX_SOURCE_BYTES } from "@/lib/preview-documents";
import { ArrowUp, AudioLines, ChevronDown, FileText, Image as ImageIcon, LogOut, Mic, Paperclip, Plus, Save, Sparkles, X } from "lucide-react";

type SavedMessage = ChatMessage & { conversation_id: string };
export function Assistant({ hostedPreview = false, previewImage = false, qwenPipeline = false, mcpTools = false, textOnly = false }: { hostedPreview?: boolean; previewImage?: boolean; qwenPipeline?: boolean; mcpTools?: boolean; textOnly?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [user, setUser] = useState<any>(null); const [conversations, setConversations] = useState<any[]>([]); const [localConversations, setLocalConversations] = useState<any[]>([]); const [conversationId, setConversationId] = useState("");
  const [messages, setMessages] = useState<SavedMessage[]>([]); const [draft, setDraft] = useState(""); const [file, setFile] = useState<File|null>(null); const [intent, setIntent] = useState<"text"|"image"|"audio">("text");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [active, setActive] = useState<{artifact:Artifact; messageId:string}|null>(null); const [edited, setEdited] = useState(""); const bottom = useRef<HTMLDivElement>(null); const picker = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [mobileCanvas, setMobileCanvas] = useState(false);
  const canvasClose = useRef<HTMLButtonElement>(null);
  const canvasOrigin = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (mobileCanvas) canvasClose.current?.focus();
  }, [mobileCanvas]);
  const recentLocal = useRef<any[]>([]);
  const [storageWarning,setStorageWarning] = useState(false);
  const [partial, setPartial] = useState("");
  const [stage, setStage] = useState("");
  const [localVoice, setLocalVoice] = useState(false);
  useEffect(() => {
    if (textOnly || !hostedPreview || !("speechSynthesis" in window)) return;
    const update = () => setLocalVoice(window.speechSynthesis.getVoices().some(voice => voice.localService));
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () => { window.speechSynthesis.removeEventListener("voiceschanged", update); window.speechSynthesis.cancel(); };
  }, [hostedPreview,textOnly]);
  function readAloud(content: string) {
    const voice = window.speechSynthesis.getVoices().find(item => item.localService);
    if (!voice) return;
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(content);
    speech.voice = voice;
    speech.lang = voice.lang;
    window.speechSynthesis.speak(speech);
  }
  function attachPreviewFile(selected: File | undefined) {
    if (!selected) return;
    if (!/\.(txt|md|csv)$/i.test(selected.name) || selected.size > MAX_SOURCE_BYTES) {
      setError("Choose a .txt, .md or .csv file up to 48 KB."); return;
    }
    setError(""); setFile(selected);
  }
  useEffect(() => { if(!supabase){let rows:any[]=[];try{const stored=JSON.parse(localStorage.getItem("ether1-conversations")||"[]");if(Array.isArray(stored))rows=stored;}catch{setStorageWarning(true);}recentLocal.current=rows;setLocalConversations(rows);setConversations(rows);if(rows.length){setConversationId(rows[0].id);setMessages(rows[0].messages||[]);}return;} (async()=>{const {data:{user}}=await supabase.auth.getUser();setUser(user);if(!user)return;const {data}=await supabase.from("conversations").select("id,title,updated_at").order("updated_at",{ascending:false}).limit(30);const rows=data||[];setConversations(rows);if(rows.length) await openConversation(rows[0].id);})(); }, [supabase]);
  useEffect(()=>{bottom.current?.scrollIntoView({behavior:"smooth"})},[messages,busy]);
  function persistLocal(rows:any[]){recentLocal.current=rows;setLocalConversations(rows);setConversations(rows);
    try {localStorage.setItem("ether1-conversations",JSON.stringify(rows));setStorageWarning(false);}
    catch {setStorageWarning(true);}
  }
  async function openConversation(id:string){if(busy)return;setConversationId(id);setActive(null);setMobileCanvas(false);if(!supabase){const row=localConversations.find(c=>c.id===id);setMessages(row?.messages||[]);return;}const {data}=await supabase.from("messages").select("id,conversation_id,role,content,artifacts,created_at").eq("conversation_id",id).order("created_at");setMessages((data||[]) as SavedMessage[]); }
  async function newConversation(){if(busy)return;setMobileCanvas(false);if(!supabase){const row={id:crypto.randomUUID(),title:"New conversation",updated_at:new Date().toISOString(),messages:[]};persistLocal([row,...localConversations]);setConversationId(row.id);setMessages([]);setActive(null);return;}if(!user)return;const {data,error}=await supabase.from("conversations").insert({user_id:user.id,title:"New conversation"}).select("id,title,updated_at").single();if(error){setError(error.message);return}setConversations(rows=>[data,...rows]);setConversationId(data.id);setMessages([]);setActive(null);}
  async function saveMessage(conversation:string,role:"user"|"assistant",content:string,artifacts:Artifact[]=[],route:string[]=[]){if(!supabase){const saved:SavedMessage={id:crypto.randomUUID(),conversation_id:conversation,role,content,artifacts,route,created_at:new Date().toISOString()};setMessages(rows=>[...rows,saved]);const latest=recentLocal.current;const updated=latest.map((c:any)=>c.id===conversation?{...c,updated_at:saved.created_at,messages:[...(c.messages||[]),saved],title:c.title==="New conversation"&&role==="user"?content.slice(0,70):c.title}:c);persistLocal(updated);return saved;}if(!user)throw new Error("Sign in to save chats.");const {data,error}=await supabase.from("messages").insert({conversation_id:conversation,user_id:user.id,role,content,artifacts}).select("id,conversation_id,role,content,artifacts,created_at").single();if(error)throw error;const saved={...(data as SavedMessage),route};setMessages(rows=>[...rows,saved]);return saved;}
  async function send(e?:React.FormEvent){e?.preventDefault();if(busy||request.current||(!draft.trim()&&(hostedPreview||!file)))return;setError("");let current=conversationId;if(!current){if(!supabase){const row={id:crypto.randomUUID(),title:(draft.trim()||"New conversation").slice(0,70),updated_at:new Date().toISOString(),messages:[]};current=row.id;setConversationId(current);persistLocal([row,...localConversations]);}else{if(!user){setError("Sign in to start a chat.");return}const {data,error}=await supabase.from("conversations").insert({user_id:user.id,title:(draft.trim()||"New conversation").slice(0,70)}).select("id,title,updated_at").single();if(error){setError(error.message);return}current=data.id;setConversationId(current);setConversations(rows=>[data,...rows]);}}
    const prompt=draft.trim();const attached=file;setDraft("");setFile(null);setBusy(true);setPartial("");setStage("");
    const controller=new AbortController();request.current=controller;
    const last=messages.at(-1);
    const retry=hostedPreview&&last?.role==="user"&&last.content===prompt;
    // Public tool data is shown in chat but never replayed into hosted inference.
    const context=(retry?messages.slice(0,-1):messages).filter(m =>
      m.role==="user" ? !/^\/(?:agent|mcp|github|docs)(?:\s|$)/i.test(m.content.trim()) :
        !m.route?.some(label => /^(?:MCP|Agent) ·/.test(label)));
    const publicToolRequest=/^\/(?:agent|mcp|github|docs)(?:\s|$)/i.test(prompt);
    try{if(!retry)await saveMessage(current,"user",prompt||"[Audio attachment]");if(supabase&&messages.length===0&&prompt){await supabase.from("conversations").update({title:prompt.slice(0,70),updated_at:new Date().toISOString()}).eq("id",current);setConversations(rows=>rows.map(row=>row.id===current?{...row,title:prompt.slice(0,70)}:row));}const form=new FormData();form.append("message",prompt);form.append("intent",intent);form.append("history",JSON.stringify(messages.slice(-12).map(m=>({role:m.role,content:m.content}))));if(attached)form.append("file",attached);
      const api=process.env.NEXT_PUBLIC_API_URL||"http://127.0.0.1:8000";const headers:Record<string,string>={};if(supabase){const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error("Your session expired. Please sign in again.");headers.Authorization=`Bearer ${session.access_token}`;}const response=hostedPreview && intent==="image"
        ? await fetch("/api/preview-image",{method:"POST",signal:controller.signal,headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({message:prompt})})
        : hostedPreview
        ? await fetch("/api/preview-chat",{method:"POST",headers:{...headers,"Content-Type":"application/json"},
          signal:controller.signal,body:JSON.stringify({message:prompt,stream:true,history:publicToolRequest?[]:context.slice(-8).map(m=>({role:m.role,content:m.content.slice(0,1200)})),
            ...(attached ? {document:{name:attached.name,text:await attached.text()}} : {})})})
        : await fetch(`${api}/api/v1/chat`,{method:"POST",headers,body:form});const result=await readPreviewStream(response, value=>setPartial(current=>current+value),setStage);const saved=await saveMessage(current,"assistant",result.reply,result.artifacts||[],result.route||[]);const first=(result.artifacts||[])[0];if(first){setActive({artifact:first,messageId:saved.id});setEdited(first.content||"");}
    }catch(err:any){setDraft(value=>value||prompt);if(attached)setFile(attached);if(!controller.signal.aborted)setError(err.message||"Something went wrong.");}finally{request.current=null;setPartial("");setStage("");setBusy(false);}
  }
  function chooseArtifact(artifact:Artifact,messageId:string,source?:HTMLButtonElement){
    setActive({artifact,messageId});setEdited(artifact.content||"");
    if(source && window.matchMedia("(max-width: 900px)").matches){
      canvasOrigin.current=source;
      setMobileCanvas(true);
    }
  }
  function closeCanvas(){
    setActive(null);
    setMobileCanvas(false);
    const origin=canvasOrigin.current;
    canvasOrigin.current=null;
    if(origin)requestAnimationFrame(()=>origin.focus());
  }
  async function saveArtifact(){if(!active)return;const row=messages.find(m=>m.id===active.messageId);if(!row)return;const updated=row.artifacts.map(a=>a.id===active.artifact.id?{...a,content:edited}:a);if(supabase){const {error}=await supabase.from("messages").update({artifacts:updated}).eq("id",row.id);if(error){setError(error.message);return}}setMessages(rows=>rows.map(m=>m.id===row.id?{...m,artifacts:updated}:m));if(!supabase){const chats=localConversations.map(c=>c.id===row.conversation_id?{...c,messages:c.messages.map((m:SavedMessage)=>m.id===row.id?{...m,artifacts:updated}:m)}:c);persistLocal(chats);}setActive({artifact:{...active.artifact,content:edited},messageId:row.id});}
  async function signOut(){if(!supabase)return;await supabase.auth.signOut();location.assign("/auth");}
  const allArtifacts=messages.flatMap(m=>m.artifacts.map(a=>({artifact:a,messageId:m.id})));
  return <main className={active && mobileCanvas ? "app-shell show-mobile-canvas" : "app-shell"}>
    <aside className="rail"><div className="brand-mark small"><Sparkles size={17}/></div><button className="rail-icon selected" title="Workspace"><AudioLines size={18}/></button><div className="rail-spacer"/><button className="rail-icon" title="Sign out" onClick={signOut}><LogOut size={18}/></button><div className="avatar">{user?.email?.[0]?.toUpperCase()||"M"}</div></aside>
    <section className="chat-column"><header className="chat-header"><div><span className="eyebrow">ETHER 01 WORKSPACE</span><h1>Assistant</h1></div><button className="new-chat" onClick={newConversation} disabled={busy}><Plus size={16}/> New chat</button></header>
      {conversations.length>0&&<div className="history-strip"><span>RECENTS</span>{conversations.slice(0,5).map(c=><button key={c.id} className={conversationId===c.id?"history-item active":"history-item"} onClick={()=>openConversation(c.id)}>{c.title}</button>)}</div>}
      <div className="messages">{messages.length===0&&!busy?<div className="welcome"><div className="welcome-icon"><Sparkles size={20}/></div><p className="eyebrow">A LITTLE SPACE TO THINK</p><h2>What would you like<br/>to make today?</h2><p className="muted">Ask a question, explore an idea, or create something new.</p><div className="suggestions"><button onClick={()=>setDraft("Help me plan a thoughtful product launch")}>Plan a product launch <span>↗</span></button>{!textOnly&&(!hostedPreview||previewImage)&&<button onClick={()=>{setDraft("Generate an image of a quiet reading nook in warm afternoon light");setIntent("image")}}>Imagine a scene <span>↗</span></button>}<button onClick={()=>setDraft("Create a simple landing page with a hero section")}>Build a landing page <span>↗</span></button>{mcpTools&&<button type="button" onClick={()=>setDraft("/mcp")}>Explore read-only tools <span>↗</span></button>}</div></div>:<>{messages.map(m=><article className={`message ${m.role}`} key={m.id}><div className="message-label">{m.role==="user"?"YOU":"ETHER 01"}</div><p className="message-body">{m.content}</p>{m.role==="assistant"&&localVoice&&<button type="button" className="mode-button" onClick={()=>readAloud(m.content)}>Read aloud</button>}{m.role==="assistant"&&m.route&&m.route.length>0&&<div className="route-trace">Handled by {m.route.join(" → ")}</div>}{m.artifacts.length>0&&<div className="artifact-pills">{m.artifacts.map(a=><button key={a.id} onClick={event=>chooseArtifact(a,m.id,event.currentTarget)}><ArtifactIcon type={a.type}/>{a.title}</button>)}</div>}</article>)}{busy&&(partial?<article className="message assistant" aria-label="Streaming reply"><div className="message-label">ETHER-01</div><p className="message-body">{partial}</p></article>:<div className="thinking" role="status"><span/><span/><span/> {stage || "Thinking…"}</div>)}<div ref={bottom}/></>}</div>
      {storageWarning&&<div className="error-banner" role="status">Browser storage is unavailable or full. New changes stay in this tab until it closes.</div>}
      {error&&<div className="error-banner"><span>{error}</span><button onClick={()=>setError("")}><X size={15}/></button></div>}
      <form className="composer" onSubmit={send}><input ref={picker} type="file" hidden accept={hostedPreview?".txt,.md,.csv":intent==="audio"?"audio/*":"image/*,audio/*,.pdf,.txt"} onChange={e=>{const selected=e.target.files?.[0];if(hostedPreview)attachPreviewFile(selected);else setFile(selected||null);e.target.value="";}}/>{file&&<div className="attachment-chip"><Paperclip size={13}/>{file.name}<button type="button" onClick={()=>setFile(null)}><X size={13}/></button></div>}<textarea value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send()}}} placeholder={intent==="image"?"Describe the image you want to create…":"Message Ether 01…"} rows={2}/><div className="composer-bottom"><div className="composer-tools">{mcpTools&&<button type="button" className="mode-button" disabled={busy||Boolean(file)} aria-label="Start a read-only Agent request" onClick={()=>setDraft(value=>/^\/agent(?:\s|$)/i.test(value.trim())?value:value.trim()?"/agent "+value:"/agent how do I configure Azure App Service deployment slots?")}><Sparkles size={14}/> Agent</button>}{hostedPreview&&<>{intent==="text"&&<button type="button" className="mode-button" onClick={()=>picker.current?.click()} disabled={busy} aria-label="Attach text document"><Paperclip size={15}/> Attach</button>}
      {!textOnly&&<Dictate disabled={busy} onText={transcript=>setDraft(value=>[value.trimEnd(),transcript].filter(Boolean).join(" "))} />}
      {previewImage&&<button type="button" className={intent==="image"?"mode-button chosen":"mode-button"} aria-pressed={intent==="image"} disabled={busy}
        onClick={()=>{setFile(null);setIntent(intent==="image"?"text":"image");}}><ImageIcon size={14}/> Image</button>}</>}{!textOnly&&!hostedPreview&&<><button type="button" className="tool-button" onClick={()=>picker.current?.click()} title="Attach an image or audio"><Paperclip size={17}/></button><button type="button" className={intent==="audio"?"tool-button chosen":"tool-button"} onClick={()=>{setIntent(intent==="audio"?"text":"audio");picker.current?.setAttribute("accept","audio/*")}} title="Audio mode"><Mic size={17}/></button><button type="button" className={intent==="image"?"mode-button chosen":"mode-button"} onClick={()=>setIntent(intent==="image"?"text":"image")}><ImageIcon size={14}/> Image</button></>}<button type="button" className="mode-button" onClick={()=>setIntent("text")}><FileText size={14}/> Chat</button></div>{hostedPreview&&busy?<button type="button" className="mode-button" onClick={()=>request.current?.abort()}>Stop reply</button>:<button className="send-button" disabled={busy||(!draft.trim()&&(hostedPreview||!file))} aria-label="Send message"><ArrowUp size={18}/></button>}</div></form><p className="fine-print">{hostedPreview?qwenPipeline?"Ether 01 Qwen pipeline. Prompts and excerpts go to the configured provider.":"Basic text preview. The Qwen pipeline is not connected here.":"AI can make mistakes. Review important information."}</p>
    </section>
    <section className="canvas-column" aria-label="Canvas"><header className="canvas-header"><div><span className="eyebrow">YOUR SIDE PANEL</span><h2>Canvas <ChevronDown size={15}/></h2></div><div className="canvas-status"><i/> Synced</div></header><div className="canvas-tabs"><span className="tab-active">Workspace</span><span>{allArtifacts.length} artefact{allArtifacts.length===1?"":"s"}</span></div>
      {!active?<div className="canvas-empty"><div className="empty-orbit"><div className="orbit-dot one"/><div className="orbit-dot two"/><div className="orbit-center"><Sparkles size={21}/></div></div><h3>Your canvas is ready</h3><p>Generated code, documents, images, and audio will appear here. Select an artefact in the conversation to edit it.</p>{allArtifacts.length>0&&<div className="artifact-list">{allArtifacts.map(({artifact,messageId})=><button key={artifact.id} onClick={()=>chooseArtifact(artifact,messageId)}><ArtifactIcon type={artifact.type}/><span>{artifact.title}<small>{artifact.type}</small></span><ChevronDown className="list-arrow" size={15}/></button>)}</div>}</div>:<div className="canvas-content"><div className="canvas-title-row"><div className="artifact-type"><ArtifactIcon type={active.artifact.type}/><span>{active.artifact.type.toUpperCase()}</span></div><button ref={canvasClose} type="button" className="icon-button canvas-close" aria-label="Close Canvas" onClick={closeCanvas}><X size={17}/></button></div><h3 className="artifact-heading">{active.artifact.title}</h3>{active.artifact.type==="image"&&active.artifact.url?<img className="artifact-image" src={active.artifact.url} alt={active.artifact.title}/>:active.artifact.type==="audio"&&active.artifact.url?<audio className="audio-player" controls src={active.artifact.url}/>:<><textarea className="artifact-editor" aria-label="Artefact editor" value={edited} onChange={e=>setEdited(e.target.value)} spellCheck={false}/><div className="editor-meta"><span>{active.artifact.language||"Plain text"} · Editable</span><button className="save-button" onClick={saveArtifact}><Save size={14}/> Save</button></div></>}{["text","code","document"].includes(active.artifact.type)&&<CanvasExportActions key={active.artifact.id} artifact={active.artifact} content={edited}/>}</div>}
      <footer className="canvas-footer"><span><i/> Private workspace</span><span>{supabase?"Changes save to your account":"Chats save in this browser"}</span></footer>
    </section>
  </main>;
}
function ArtifactIcon({type}:{type:string}){return type==="image"?<ImageIcon size={15}/>:type==="audio"?<AudioLines size={15}/>:type==="code"?<span className="code-icon">&lt;/&gt;</span>:<FileText size={15}/>}
