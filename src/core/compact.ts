import type { Message, Provider } from '../types.js';
import { estimateTokens } from '../util.js';

function humanStart(m: Message | undefined): boolean {
  return !!m && m.role === 'user' && m.content.some((b) => b.type === 'text');
}

function transcript(messages: Message[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    for (const b of m.content) {
      if (b.type === 'text') parts.push(`${m.role === 'user' ? 'USER' : 'ASSISTANT'}: ${b.text}`);
      else if (b.type === 'tool_use') parts.push(`TOOL CALL ${b.name} ${JSON.stringify(b.input).slice(0, 500)}`);
      else parts.push(`TOOL RESULT${b.isError ? ' (error)' : ''}: ${b.content.slice(0, 600)}`);
    }
  }
  const joined = parts.join('\n\n');
  return joined.length > 400_000 ? joined.slice(joined.length - 400_000) : joined;
}

export function splitPoint(messages: Message[], keep: number): number {
  const target = messages.length - keep;
  for (let i = Math.max(2, target); i < messages.length; i++) if (humanStart(messages[i])) return i;
  for (let i = Math.min(target, messages.length - 1) - 1; i >= 2; i--) if (humanStart(messages[i])) return i;
  return -1;
}

const INSTRUCTION = `Write a handoff summary of the conversation above so that work can continue without the original messages. Use these sections and be specific:

Goal: what the user is trying to achieve.
Done: what has been completed, with the files changed and how.
Decisions: choices made and constraints the user stated.
State: commands that matter (build, test, run), the current branch or environment facts, anything half finished.
Next: the concrete next steps.

Keep exact file paths, identifiers and error messages. Omit pleasantries. Do not invent details.`;

export interface Compacted {
  messages: Message[];
  folded: number;
}

export async function compactMessages(
  provider: Provider,
  model: string,
  messages: Message[],
  signal: AbortSignal,
  keep = 6,
): Promise<Compacted | null> {
  const split = splitPoint(messages, keep);
  if (split < 2) return null;
  const head = messages.slice(0, split);
  const tail = messages.slice(split);
  const result = await provider.chat(
    {
      model,
      system: 'You write precise engineering handoff summaries.',
      messages: [{ role: 'user', content: [{ type: 'text', text: `<conversation>\n${transcript(head)}\n</conversation>\n\n${INSTRUCTION}` }] }],
      tools: [],
      maxTokens: 4000,
      signal,
    },
    { onText: () => undefined },
  );
  const summary = result.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
  if (!summary) return null;
  return {
    folded: head.length,
    messages: [
      { role: 'user', content: [{ type: 'text', text: `Summary of the earlier conversation:\n\n${summary}` }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Understood. I will continue from that summary.' }] },
      ...tail,
    ],
  };
}

export function estimateContext(messages: Message[], lastInput: number, lastCount: number): number {
  const fresh = lastInput > 0 && lastCount <= messages.length ? messages.slice(lastCount) : messages;
  let chars = 0;
  for (const m of fresh) {
    for (const b of m.content) {
      if (b.type === 'text') chars += b.text.length;
      else if (b.type === 'tool_use') chars += JSON.stringify(b.input).length + b.name.length;
      else chars += b.content.length;
    }
  }
  const base = lastInput > 0 && lastCount <= messages.length ? lastInput : 0;
  return base + estimateTokens('x'.repeat(chars));
}
