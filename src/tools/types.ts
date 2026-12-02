import type { Json } from '../types.js';
import type { RunState } from '../core/state.js';
import type { Sink } from '../core/sink.js';

export type AccessKind = 'read' | 'edit' | 'exec' | 'net' | 'mcp' | 'meta';

export interface Access {
  kind: AccessKind;
  subject: string;
  safe?: boolean;
  outside?: boolean;
}

export interface ToolOutput {
  text: string;
  isError?: boolean;
  summary?: string;
  body?: string[];
  meta?: string;
}

export interface SubRequest {
  prompt: string;
  kind: 'explore' | 'general';
  label: string;
}

export interface ToolContext {
  state: RunState;
  signal: AbortSignal;
  sink: Sink;
  depth: number;
  progress(line: string): void;
  subagent?: (req: SubRequest) => Promise<{ text: string; calls: number }>;
}

export interface Tool {
  name: string;
  label: string;
  description: string;
  schema: Json;
  access(input: Json, state: RunState): Access;
  describe(input: Json, state: RunState): string;
  preview?(input: Json, state: RunState): Promise<string[] | null>;
  parallel?(input: Json): boolean;
  run(input: Json, ctx: ToolContext): Promise<ToolOutput>;
}
