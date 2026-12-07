"use client";
import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

export function Dictate({ disabled, onText }: { disabled: boolean; onText: (text: string) => void }) {
  const [supported,setSupported] = useState(false);
  const [listening,setListening] = useState(false);
  const [notice,setNotice] = useState("");
  const [disclose,setDisclose] = useState(false);
  const running = useRef<Recognition | null>(null);
  const disposed = useRef(false);
  useEffect(() => {
    disposed.current = false;
    const w=window as SpeechWindow;
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => { disposed.current = true; running.current?.abort(); running.current=null; };
  }, []);
  useEffect(() => {
    if (disabled && running.current) {
      const previous = running.current;
      running.current=null;setListening(false);previous.abort();
    }
  }, [disabled]);
  if (!supported) return null;
  function start() {
    const w=window as SpeechWindow, Factory=w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Factory || running.current || disabled) return;
    const recognition=new Factory();
    running.current=recognition;
    recognition.lang=navigator.language || "en-US";
    recognition.interimResults=false;
    recognition.continuous=false;
    recognition.onresult=event=>{
      if (disposed.current || running.current!==recognition) return;
      const transcript=Array.from(event.results).filter(row=>row.isFinal).map(row=>row[0].transcript).join(" ").trim();
      if (transcript) onText(transcript);
    };
    recognition.onerror=event=>{
      if (disposed.current || running.current!==recognition) return;
      setNotice(event.error==="not-allowed"?"Allow microphone access in your browser to dictate.":"Dictation isn’t available right now.");
    };
    recognition.onend=()=>{
      if (disposed.current || running.current!==recognition) return;
      running.current=null;setListening(false);
    };
    setNotice("");setDisclose(false);setListening(true);
    try { recognition.start(); } catch { running.current=null;setListening(false);setNotice("Couldn’t start the microphone."); }
  }
  return <span>
    <button type="button" className="mode-button" disabled={disabled} aria-label={listening?"Stop dictation":"Dictate"}
      onClick={()=>listening?running.current?.stop():setDisclose(value=>!value)}>
      <Mic size={15}/> {listening?"Stop dictation":"Dictate"}
    </button>
    {disclose && <div className="error-banner" role="group" aria-label="Dictation consent">
      <span>Your browser may send audio to its speech service. Only the transcript goes into your draft; nothing sends automatically.</span>
      <button type="button" disabled={disabled} onClick={start}>Start microphone</button>
      <button type="button" onClick={()=>setDisclose(false)}>Cancel</button>
    </div>}
    {notice&&<span role="status">{notice}</span>}
  </span>;
}
