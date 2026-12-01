import { HttpError } from "../security/http.js";

export const ALLOWED_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] as const;
export type AllowedModel = (typeof ALLOWED_MODELS)[number];
export const DEFAULT_MODEL: AllowedModel = "claude-sonnet-5-5";

export interface ToolCall {
  system: string;
  user: string;
  tool: { name: string; description: string; input_schema: Record<string, unknown> };
  maxTokens: number;
  /** "Stop": aborts the call (and Ollama stops generating when the connection closes). */
  signal?: AbortSignal;
}

/** Thrown when you stop the work: not an error to report. */
export const stopped = () => new HttpError(409, "stopped", "Stopped.");
/** Every call this client makes can be stopped with the signal. */
export function withSignal(ai: AiClient, signal: AbortSignal): AiClient {
  return { model: ai.model, local: ai.local, callTool: (call) => { if (signal.aborted) throw stopped(); return ai.callTool({ ...call, signal }); } };
}

/** Anything that can run a forced tool call and return the tool input (unvalidated). */
export interface AiClient {
  model: string;
  /** true for a model on this server (Ollama): slow, so interactive calls run in the background */
  local?: boolean;
  callTool(call: ToolCall): Promise<unknown>;
}

const TIMEOUT_MS = 120_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/**
 * Minimal Anthropic Messages API client using fetch. The host is fixed by
 * config (not user-supplied), TLS verification is always on [A04-5].
 * No tools are executed: the "tool" is only a JSON schema for structured output.
 */
export class AnthropicClient implements AiClient {
  constructor(
    private readonly apiKey: string,
    public readonly model: string,
    private readonly baseUrl: string,
  ) {}

  async callTool(call: ToolCall): Promise<unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      max_tokens: call.maxTokens,
      temperature: 0,
      system: call.system,
      tools: [call.tool],
      tool_choice: { type: "tool", name: call.tool.name },
      messages: [{ role: "user", content: call.user }],
    };
    let res = await this.post(body, call.signal);
    if (res.status === 400 && /temperature/i.test(res.text)) {
      // Some models fix sampling settings; retry with the provider default.
      delete body.temperature;
      res = await this.post(body, call.signal);
    }
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(502, "ai_key_rejected", "The AI provider rejected the API key. Check it in Settings.");
    }
    if (res.status === 429) throw new HttpError(503, "ai_busy", "The AI provider is rate-limiting requests. Please try again in a minute.");
    if (res.status >= 400) throw new HttpError(502, "ai_error", "The AI provider returned an error. Please try again later.");
    let json: { stop_reason?: string; content?: { type: string; name?: string; input?: unknown }[] };
    try {
      json = JSON.parse(res.text);
    } catch {
      throw new HttpError(502, "ai_error", "The AI provider sent an unreadable answer.");
    }
    if (json.stop_reason === "max_tokens") throw new HttpError(502, "ai_error", "The AI answer was cut off. Try fewer criteria.");
    const block = json.content?.find((c) => c.type === "tool_use" && c.name === call.tool.name);
    if (!block) throw new HttpError(502, "ai_error", "The AI provider did not return a structured answer.");
    return block.input;
  }

  private async post(body: Record<string, unknown>, stop?: AbortSignal): Promise<{ status: number; text: string }> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(body),
        redirect: "error",
        signal: stop ? AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), stop]) : AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (stop?.aborted) throw stopped();
      throw new HttpError(503, "ai_unreachable", "The AI provider could not be reached. Check the network and try again.");
    }
    const text = await readCapped(res, MAX_RESPONSE_BYTES);
    return { status: res.status, text };
  }
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new HttpError(502, "ai_error", "The AI answer was too large.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
