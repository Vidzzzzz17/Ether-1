"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Compass, Plus } from "lucide-react";
import { toEdithMessage } from "@/lib/edith-commands";
import { readPreviewStream } from "@/lib/preview-stream";
import type { PreviewReply } from "@/lib/preview-stream";

type Entry = { prompt: string; result?: PreviewReply; error?: string };
const starters = ["research CSS container queries", "evaluate the npm package zod", "compare Node.js and Python support dates"];

export function EdithWorkspace({ qwenPlannerAvailable }: { qwenPlannerAvailable: boolean }) {
  const [draft, setDraft] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [entries, progress]);
  useEffect(() => () => controller.current?.abort(), []);

  function pick(text: string) { setDraft(text); composer.current?.focus(); }
  async function submit(text: string) {
    const prompt = text.trim();
    const message = toEdithMessage(prompt);
    if (!message || controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setEntries(rows => [...rows, { prompt }]);
    setDraft("");
    setBusy(true);
    setProgress("Preparing a read-only plan…");
    const complete = (next: Omit<Entry, "prompt">) => setEntries(rows =>
      rows.map((row,i) => i === rows.length - 1 ? { ...row,...next } : row));
    try {
      const response = await fetch("/api/preview-chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
        body: JSON.stringify({ workspace:"edith", message, stream:true }),
      });
      const result = await readPreviewStream(response, () => {}, setProgress);
      complete({result});
    } catch (error) {
      complete({error:request.signal.aborted ? "Stopped." : error instanceof Error ? error.message : "Edith couldn’t finish this request."});
      setDraft(value => value || prompt);
    } finally {
      controller.current = null;
      setBusy(false);
      setProgress("");
    }
  }

  return <main className="edith-shell">
    <header className="edith-header">
      <div><span className="eyebrow">AGENT WORKSPACE</span><h1>Edith 1</h1></div>
      <div className="edith-actions">
        <button type="button" className="mode-button" disabled={busy} onClick={()=>{setEntries([]);setDraft("");composer.current?.focus()}}><Plus size={15}/> New run</button>
        <a className="mode-button edith-inline-link" href="/"><ArrowLeft size={15}/> Ether‑01</a>
      </div>
    </header>
    <section className="edith-thread" aria-label="Edith 1 tool conversation">
      {entries.length === 0 && <div className="edith-intro">
        <div className="welcome-icon"><Compass size={23}/></div>
        <h2>What should Edith look into?</h2>
        <p>Edith is the agent. It plans a public lookup, uses approved tools, and shows what it found. Ether‑01 is a separate model.</p>
        <div className="suggestions">{starters.map(text=><button type="button" key={text} onClick={()=>pick(text)}>{text} <span>↗</span></button>)}</div>
      </div>}
      {entries.map((entry,index)=><div key={index} className="edith-exchange">
        <article className="message user"><div className="message-label">YOU</div><p className="message-body">{entry.prompt}</p></article>
        {entry.result && <article className="message assistant"><div className="message-label">EDITH 1</div>
          <p className="message-body">{entry.result.reply}</p>
          {!!entry.result.route.length && <div className="route-trace">{entry.result.route.join(" → ")}</div>}
          {entry.result.artifacts.map(a=>a.type==="document" ? <details className="edith-document" key={a.id}><summary>{a.title}</summary>
            <p>{a.content}</p>{a.url?.startsWith("https://github.com/vidit5791/Ether-1/")&&<a href={a.url}>Open source document</a>}</details> : null)}
        </article>}
        {entry.error && <p className="error-banner" role="status">{entry.error}</p>}
      </div>)}
      {busy&&<p className="thinking" role="status">{progress}</p>}
      <div ref={end}/>
    </section>
    <div className="edith-entry">
      <form className="composer" onSubmit={event=>{event.preventDefault();void submit(draft)}}>
        <textarea ref={composer} value={draft} onChange={event=>setDraft(event.target.value)}
          onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();void submit(draft)}}}
          placeholder="Ask Edith to research a public topic…" aria-label="Ask Edith" rows={2}/>
        <div className="composer-bottom">
          <button type="button" className="mode-button" disabled={busy} onClick={()=>pick("/mcp")}>Tool directory</button>
          {busy?<button type="button" className="mode-button" onClick={()=>controller.current?.abort()}>Stop run</button>:
            <button className="send-button" type="submit" disabled={!draft.trim()} aria-label="Send to Edith"><ArrowUp size={18}/></button>}
        </div>
      </form>
      <p className="fine-print">Read‑only public sources. {qwenPlannerAvailable ? "Configured Qwen planning is available for research requests." : "Using Edith’s built-in planner."} This chat stays in this tab until you leave.</p>
    </div>
  </main>;
}
