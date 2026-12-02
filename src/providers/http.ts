import { isAbort, sleep } from '../util.js';
import type { ChatHooks } from '../types.js';

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly contextOverflow = false,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

const OVERFLOW = /prompt is too long|context.?length|maximum context|too many tokens|request_too_large|exceeds the (?:model|context)/i;

async function toError(res: Response | null, cause: unknown): Promise<ProviderError> {
  if (!res) return new ProviderError(`network error: ${(cause as Error)?.message ?? String(cause)}`, 0);
  const raw = await res.text().catch(() => '');
  let message = raw.trim();
  try {
    const json = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
    if (typeof json.error === 'string') message = json.error;
    else if (json.error?.message) message = json.error.message;
    else if (json.message) message = json.message;
  } catch {
    message = message.slice(0, 400);
  }
  const text = message || res.statusText || 'request failed';
  return new ProviderError(`${res.status}: ${text}`, res.status, OVERFLOW.test(text));
}

export async function postWithRetry(url: string, init: RequestInit, signal: AbortSignal, hooks: ChatHooks): Promise<Response> {
  let attempt = 0;
  for (;;) {
    let res: Response | null = null;
    let cause: unknown;
    try {
      res = await fetch(url, { ...init, signal });
    } catch (e) {
      if (isAbort(e) || signal.aborted) throw e;
      cause = e;
    }
    if (res && res.ok) return res;
    const status = res?.status ?? 0;
    const retriable = !res || status === 408 || status === 409 || status === 429 || status === 529 || status >= 500;
    if (!retriable || attempt >= 4) throw await toError(res, cause);
    const header = Number(res?.headers.get('retry-after'));
    const waitMs = Number.isFinite(header) && header > 0 ? Math.min(header * 1000, 60000) : Math.min(2000 * 2 ** attempt, 20000);
    attempt++;
    const reason = !res ? 'connection problem' : status === 429 ? 'rate limited' : `server error ${status}`;
    await res?.body?.cancel().catch(() => undefined);
    hooks.onRetry?.({ attempt, waitMs, reason });
    await sleep(waitMs, signal);
  }
}

export interface SseEvent {
  event: string;
  data: string;
}

export async function* sseEvents(res: Response): AsyncGenerator<SseEvent> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const parse = (block: string): SseEvent | null => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':') || line === '') continue;
      const idx = line.indexOf(':');
      const field = idx === -1 ? line : line.slice(0, idx);
      const value = idx === -1 ? '' : line.slice(idx + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    return data.length ? { event, data: data.join('\n') } : null;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const ev = parse(buf.slice(0, idx));
        buf = buf.slice(idx + 2);
        if (ev) yield ev;
      }
    }
    const rest = parse(buf);
    if (rest) yield rest;
  } finally {
    reader.releaseLock();
  }
}

export function parseArgs(raw: string): { input: Record<string, unknown>; error?: string } {
  const text = raw.trim();
  if (text === '') return { input: {} };
  try {
    const value = JSON.parse(text) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) return { input: value as Record<string, unknown> };
    return { input: {}, error: 'tool arguments must be a JSON object' };
  } catch {
    return { input: {}, error: 'tool arguments were not valid JSON' };
  }
}
