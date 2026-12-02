import type { Block, ChatHooks, ChatRequest, ChatResult, Message, Provider, ToolUseBlock } from '../types.js';
import { ProviderError, parseArgs, postWithRetry, sseEvents } from './http.js';

interface WireBlock {
  type: string;
  [key: string]: unknown;
}

function toWire(messages: Message[]): Array<{ role: string; content: WireBlock[] }> {
  const wire = messages.map((m) => ({
    role: m.role,
    content: m.content.map((b): WireBlock => {
      if (b.type === 'text') return { type: 'text', text: b.text };
      if (b.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
      return { type: 'tool_result', tool_use_id: b.toolUseId, content: b.content || '(empty)', is_error: b.isError === true };
    }),
  }));
  const last = wire[wire.length - 1];
  const tail = last?.content[last.content.length - 1];
  if (tail) tail.cache_control = { type: 'ephemeral' };
  return wire;
}

export class AnthropicProvider implements Provider {
  readonly id = 'anthropic';

  constructor(
    private apiKey: string,
    private baseUrl: string,
  ) {}

  async chat(req: ChatRequest, hooks: ChatHooks): Promise<ChatResult> {
    const body = {
      model: req.model,
      max_tokens: req.maxTokens,
      stream: true,
      system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
      messages: toWire(req.messages),
      tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })),
    };
    const res = await postWithRetry(
      `${this.baseUrl.replace(/\/$/, '')}/v1/messages`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
      },
      req.signal,
      hooks,
    );

    const slots = new Map<number, { block: Block | null; raw: string }>();
    const usage = { input: 0, output: 0 };
    let stop: ChatResult['stop'] = 'end';

    for await (const ev of sseEvents(res)) {
      let data: Record<string, any>;
      try {
        data = JSON.parse(ev.data);
      } catch {
        continue;
      }
      switch (data.type) {
        case 'message_start': {
          const u = data.message?.usage ?? {};
          usage.input = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
          usage.output = u.output_tokens ?? 0;
          break;
        }
        case 'content_block_start': {
          const cb = data.content_block ?? {};
          if (cb.type === 'text') slots.set(data.index, { block: { type: 'text', text: cb.text ?? '' }, raw: '' });
          else if (cb.type === 'tool_use') slots.set(data.index, { block: { type: 'tool_use', id: cb.id, name: cb.name, input: {} }, raw: '' });
          else slots.set(data.index, { block: null, raw: '' });
          break;
        }
        case 'content_block_delta': {
          const slot = slots.get(data.index);
          if (!slot?.block) break;
          const d = data.delta ?? {};
          if (d.type === 'text_delta' && slot.block.type === 'text') {
            slot.block.text += d.text;
            hooks.onText(d.text);
          } else if (d.type === 'input_json_delta') {
            slot.raw += d.partial_json ?? '';
          }
          break;
        }
        case 'content_block_stop': {
          const slot = slots.get(data.index);
          if (slot?.block?.type === 'tool_use') {
            const parsed = parseArgs(slot.raw);
            slot.block.input = parsed.input;
            if (parsed.error) (slot.block as ToolUseBlock).parseError = parsed.error;
          }
          break;
        }
        case 'message_delta': {
          const reason = data.delta?.stop_reason;
          if (reason === 'tool_use') stop = 'tool';
          else if (reason === 'max_tokens') stop = 'length';
          else stop = 'end';
          if (data.usage?.output_tokens !== undefined) usage.output = data.usage.output_tokens;
          break;
        }
        case 'error': {
          const message = data.error?.message ?? 'stream error';
          throw new ProviderError(message, 0, /too long|context/i.test(message));
        }
      }
    }

    const content = [...slots.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, s]) => s.block)
      .filter((b): b is Block => b !== null);
    if (content.some((b) => b.type === 'tool_use') && stop === 'end') stop = 'tool';
    return { content, stop, usage };
  }
}
