// Web Worker that hosts the WebLLM engine off the main thread so the UI stays
// responsive while a model loads or generates. The official WebWorkerMLCEngineHandler
// does all the message wiring for us.
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();

self.onmessage = (msg: MessageEvent) => {
  handler.onmessage(msg);
};
