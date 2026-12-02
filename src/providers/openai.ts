import type { Block, ChatHooks, ChatRequest, ChatResult, Message, Provider, ToolUseBlock } from '../types.js';
import { ProviderError, parseArgs, postWithRetry, sseEvents } from './http.js';

type Wire = Record<string, unknown>;

function toWire(system: string, messages: Message[]): Wire[] {
  const out: Wire[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'assistant') {
      const text = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      const calls = m.content.flatMap((b) =>
        b.type === 'tool_use' ? [{ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input) } }] : [],
      );
      if (!text && calls.length === 0) continue;
      const msg: Wire = { role: 'assistant', content: text || (calls.length ? null : '') };
      if (calls.length) msg.tool_calls = calls;
      out.push(msg);
    } else {
      for (const b of m.content) {
        if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.toolUseId, content: b.content || '(empty)' });
      }
      const text = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
      if (text) out.push({ role: 'user', content: text });
    }
  }
  return out;
}

export class OpenAIProvider implements Provider {
  constructor(
    readonly id: string,
    private apiKey: string | undefined,
    private baseUrl: string,
  ) {}

  async chat(req: ChatRequest, hooks: ChatHooks): Promise<ChatResult> {
    const body: Wire = {
      model: req.model,
      messages: toWire(req.system, req.messages),
      stream: true,
      stream_options: { include_usage: true },
    };
    if (req.tools.length) {
      body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
    }
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    const res = await postWithRetry(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) }, req.signal, hooks);

    let text = '';
    const calls = new Map<number, { id: string; name: string; args: string }>();
    const usage = { input: 0, output: 0 };
    let finish: string | null = null;

    for await (const ev of sseEvents(res)) {
      if (ev.data === '[DONE]') break;
      let data: Record<string, any>;
      try {
        data = JSON.parse(ev.data);
      } catch {
        continue;
      }
      if (data.error) {
        const message = typeof data.error === 'string' ? data.error : (data.error.message ?? 'stream error');
        throw new ProviderError(message, 0, /too long|context/i.test(message));
      }
      if (data.usage) {
        usage.input = data.usage.prompt_tokens ?? usage.input;
        usage.output = data.usage.completion_tokens ?? usage.output;
      }
      const choice = data.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta ?? {};
      if (typeof delta.content === 'string' && delta.content) {
        text += delta.content;
        hooks.onText(delta.content);
      }
      for (const tc of delta.tool_calls ?? []) {
        const idx: number = tc.index ?? 0;
        const slot = calls.get(idx) ?? { id: '', name: '', args: '' };
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.name += tc.function.name;
        if (tc.function?.arguments) slot.args += tc.function.arguments;
        calls.set(idx, slot);
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }

    const content: Block[] = [];
    if (text) content.push({ type: 'text', text });
    [...calls.entries()]
      .sort((a, b) => a[0] - b[0])
      .forEach(([idx, c], n) => {
        if (!c.name) return;
        const parsed = parseArgs(c.args);
        const block: ToolUseBlock = { type: 'tool_use', id: c.id || `call_${Date.now().toString(36)}_${idx}_${n}`, name: c.name, input: parsed.input };
        if (parsed.error) block.parseError = parsed.error;
        content.push(block);
      });
    const hasTools = content.some((b) => b.type === 'tool_use');
    const stop: ChatResult['stop'] = hasTools ? 'tool' : finish === 'length' ? 'length' : 'end';
    return { content, stop, usage };
  }
}
