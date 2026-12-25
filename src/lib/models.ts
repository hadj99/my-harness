import { listModels, RECOMMENDED_MODELS } from "./webllm";
import type { ModelInfo } from "./types";

/** Returns the full model list with a `recommended` flag for the small ones. */
export function getModelList(): ModelInfo[] {
  const all = listModels();
  return all.map((m) => ({
    id: m.id,
    size: m.size,
    vram: m.vram,
    recommended: RECOMMENDED_MODELS.includes(m.id),
  }));
}

export function shortModelName(id: string): string {
  return id.replace(/-q4f16_1-MLC$/, "").replace(/-MLC$/, "").replace(/-Instruct.*$/, "");
}
