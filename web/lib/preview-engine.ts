import type { TextGenerationPipeline } from "@huggingface/transformers";

export const BACKEND = "SmolLM2-360M-Instruct";
const REPOSITORY = "HuggingFaceTB/" + BACKEND;
const REVISION = "a10cc1512eabd3dde888204e902eca88bddb4951";
const IDENTITY = "I'm Ether-01, an AI system built by Vidit Sharma and Substrate.";
const SYSTEM = "You are Ether-01, an AI system built by Vidit Sharma and Substrate. Your underlying model is Hugging Face SmolLM2-360M-Instruct, not trained by Substrate. Chat clearly and concisely. If asked to write code, use fenced Markdown. If unsure, say so.";
const ID = /^(?:test:\s*)?(?:(?:who|what) are you|are (?:you|this|the) ether[\s‑-]*0?1|whose model is this|who (?:made|built|created|developed) (?:you|this model|ether[\s‑-]*0?1)|(?:what|which) model (?:is this|are you|are you using|do you use))[?.!]*$/i;

type Turn = { role: "user" | "assistant"; content: string };
export class PreviewBusy extends Error {}
let engine: Promise<TextGenerationPipeline> | undefined;
let busy = false;

export function builtInIdentity(message: string, configured = BACKEND) {
  if (!ID.test(message.trim())) return undefined;
  return IDENTITY + " The configured text backend is " + configured + ". Substrate built Ether-01, not the model weights.";
}

async function loadEngine() {
  return engine ??= (async () => {
    const { env, pipeline } = await import("@huggingface/transformers");
    env.allowLocalModels = false;
    env.remoteHost = "https://huggingface.co/";
    env.cacheDir = "/tmp/ether-01-smollm2";
    return pipeline("text-generation", REPOSITORY, {
      revision: REVISION,
      dtype: "int8",
      device: "cpu",
      session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
    });
  })().catch(error => { engine = undefined; throw error; });
}

export async function generatePreview(message: string, history: Turn[], signal: AbortSignal, onDelta?: (text: string) => void): Promise<string> {
  if (busy) throw new PreviewBusy();
  busy = true;
  try {
    signal.throwIfAborted();
    const [model, { InterruptableStoppingCriteria, TextStreamer }] = await Promise.all([loadEngine(), import("@huggingface/transformers")]);
    signal.throwIfAborted();
    const turns: Turn[] = [];
    for (const row of [...history, { role: "user" as const, content: message }]) {
      if (!turns.length && row.role === "assistant") continue;
      if (turns.at(-1)?.role === row.role) turns[turns.length - 1] = row;
      else turns.push(row);
    }
    const chat = () => [{ role: "system", content: SYSTEM }, ...turns];
    const fits = () => {
      const tokens = model.tokenizer.apply_chat_template(chat(), {
        tokenize: true, return_tensor: false, add_generation_prompt: true,
      });
      return Array.isArray(tokens) && tokens.length <= 1200;
    };
    while (turns.length > 1 && !fits()) {
      turns.shift();
      if (turns[0]?.role === "assistant") turns.shift();
    }
    if (!fits()) throw new RangeError("The prompt is too long for this preview.");
    const stopper = new InterruptableStoppingCriteria();
    const abort = () => stopper.interrupt();
    const generationSignal = AbortSignal.any([signal, AbortSignal.timeout(22_000)]);
    generationSignal.addEventListener("abort", abort, { once: true });
    try {
      const streamer = onDelta && new TextStreamer(model.tokenizer, {
        skip_prompt: true, skip_special_tokens: true,
        callback_function: (text: string) => { if (!generationSignal.aborted && text) onDelta(text); },
      });
      const options = { max_new_tokens: 144, do_sample: false, return_full_text: false, stopping_criteria: stopper,
        ...(streamer ? { streamer } : {}) };
      const result = await model(chat(), options);
      generationSignal.throwIfAborted();
      const candidate = Array.isArray(result) ? result[0] : undefined;
      const generated = candidate && "generated_text" in candidate ? candidate.generated_text : undefined;
      const value = Array.isArray(generated) ? generated.at(-1)?.content : generated;
      const reply = typeof value === "string" ? value.trim() : "";
      if (!reply) throw new Error("Empty generation");
      return reply;
    } finally {
      generationSignal.removeEventListener("abort", abort);
    }
  } finally { busy = false; }
}
