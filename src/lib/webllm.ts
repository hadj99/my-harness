import {
  CreateWebWorkerMLCEngine,
  prebuiltAppConfig,
  type MLCEngineInterface,
  type ChatCompletionMessageParam,
} from "@mlc-ai/web-llm";

let enginePromise: Promise<MLCEngineInterface> | null = null;
let currentModelId: string | null = null;
let progressCb: ((report: InitProgressReport) => void) | null = null;

export interface InitProgressReport {
  progress: number;
  text: string;
  timeElapsed: number;
}

export interface GenerateOptions {
  temperature?: number;
  maxTokens?: number;
}

export interface GenerateCallbacks {
  onToken: (delta: string, full: string) => void;
  onUsage?: (usage: unknown) => void;
  onError?: (message: string) => void;
}

export function isWebGPUSupported(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator;
}

export function listModels(): { id: string; size?: string; vram?: string }[] {
  return prebuiltAppConfig.model_list.map((m) => ({
    id: m.model_id,
    vram: m.vram_required_MB ? `${m.vram_required_MB} MB` : undefined,
    size: m.vram_required_MB ? `${(m.vram_required_MB / 1024).toFixed(1)} GB` : undefined,
  }));
}

/** Small, fast models that work well on a laptop integrated GPU. */
export const RECOMMENDED_MODELS = [
  "Qwen3-0.6B-q4f16_1-MLC",
  "Llama-3.2-1B-Instruct-q4f16_1-MLC",
  "Llama-3.2-3B-Instruct-q4f16_1-MLC",
  "Phi-3.5-mini-instruct-q4f16_1-MLC",
  "Qwen2.5-3B-Instruct-q4f16_1-MLC",
];

function getWorker(): Worker {
  return new Worker(new URL("./webllm.worker.ts", import.meta.url), {
    type: "module",
  });
}

export async function getEngine(): Promise<MLCEngineInterface> {
  if (!enginePromise) {
    const worker = getWorker();
    // No model yet — the caller picks one via loadModel()/engine.reload().
    enginePromise = CreateWebWorkerMLCEngine(
      worker,
      undefined as unknown as string,
      {
        initProgressCallback: (r: InitProgressReport) => progressCb?.(r),
      },
    );
  }
  return enginePromise;
}

export async function loadModel(
  modelId: string,
  onProgress?: (report: InitProgressReport) => void,
): Promise<string> {
  progressCb = onProgress ?? null;
  const engine = await getEngine();
  await engine.reload(modelId);
  currentModelId = modelId;
  return modelId;
}

export async function generate(
  messages: ChatCompletionMessageParam[],
  opts: GenerateOptions,
  cb: GenerateCallbacks,
): Promise<string> {
  const engine = await getEngine();
  if (!currentModelId) throw new Error("No model is loaded yet.");
  try {
    const stream = await engine.chat.completions.create({
      messages,
      stream: true,
      stream_options: { include_usage: true },
      temperature: opts.temperature ?? 0.7,
      max_tokens: opts.maxTokens,
    });
    let full = "";
    for await (const chunk of stream) {
      const delta = (chunk.choices[0]?.delta?.content as string) || "";
      if (delta) {
        full += delta;
        cb.onToken(delta, full);
      }
      const usage = (chunk as unknown as { usage?: unknown }).usage;
      if (usage) cb.onUsage?.(usage);
    }
    return full;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    cb.onError?.(message);
    throw e;
  }
}

export async function interrupt(): Promise<void> {
  const engine = await getEngine();
  await engine.interruptGenerate();
}

export async function unload(): Promise<void> {
  const engine = await getEngine();
  await engine.unload();
  currentModelId = null;
}

export function getCurrentModel(): string | null {
  return currentModelId;
}
