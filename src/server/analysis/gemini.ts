import { AnalysisError, isRecord } from "./input";
import type { AnalysisModel, ModelRequest } from "./types";

export const GEMINI_MODEL = "gemini-3.8-flash";
export const AI_REQUEST_TIMEOUT_MS = 25_000;

async function readOutput(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    const candidate: unknown = isRecord(body) && Array.isArray(body.candidates) ? body.candidates[0] : undefined;
    if (!isRecord(candidate) || candidate.finishReason !== "STOP" || !isRecord(candidate.content) ||
        !Array.isArray(candidate.content.parts)) {
      throw new Error("Incomplete candidate.");
    }
    const output = (candidate.content.parts as unknown[])
      .flatMap((part) => isRecord(part) && part.thought !== true && typeof part.text === "string" ? [part.text] : [])
      .join("");
    return JSON.parse(output) as unknown;
  } catch {
    throw new AnalysisError("AI_OUTPUT_INVALID", "Gemini returned an incomplete or invalid structured response.");
  }
}

/** A single deadline covers both attempts and the response body. */
export function createGeminiModel(options: {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
} = {}): AnalysisModel {
  return async ({ systemInstruction, prompt, responseSchema }: ModelRequest) => {
    const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY)?.trim();
    const model = (options.model ?? (process.env.GEMINI_MODEL?.trim() || GEMINI_MODEL)).replace(/^models\//u, "");
    const timeoutMs = options.timeoutMs ?? Number(process.env.AI_REQUEST_TIMEOUT_MS || AI_REQUEST_TIMEOUT_MS);
    if (!apiKey || !/^[a-z0-9][a-z0-9.-]*$/iu.test(model) ||
        !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
      throw new AnalysisError("AI_UNAVAILABLE", "Gemini credentials or server configuration are missing or invalid.");
    }
    const signal = AbortSignal.timeout(timeoutMs);
    const send = options.fetch ?? globalThis.fetch;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const request: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      redirect: "error",
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: responseSchema },
      }),
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        signal.throwIfAborted();
        const response = await send(url, request);
        if (response.ok) return await readOutput(response);
        if (response.body) await response.body.cancel();
        const timedOut = response.status === 408 || response.status === 504;
        if (attempt === 0 && (timedOut || response.status === 429 || response.status >= 500)) continue;
        if (timedOut) throw new AnalysisError("AI_TIMEOUT", `Gemini returned HTTP ${response.status}.`);
        throw new AnalysisError("AI_UNAVAILABLE", `Gemini returned HTTP ${response.status}.`);
      } catch (error) {
        if (signal.aborted) throw new AnalysisError("AI_TIMEOUT", "Gemini exceeded the analysis request deadline.");
        if (error instanceof AnalysisError) throw error;
        if (attempt === 1) break;
      }
    }
    throw new AnalysisError("AI_UNAVAILABLE", "Gemini could not be reached.");
  };
}
