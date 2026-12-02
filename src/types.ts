export type Json = Record<string, unknown>;

export interface TextBlock {
  type: 'text';
  text: string;
}

export interface ToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: Json;
  parseError?: string;
}

export interface ToolResultBlock {
  type: 'tool_result';
  toolUseId: string;
  content: string;
  isError?: boolean;
}

export type Block = TextBlock | ToolUseBlock | ToolResultBlock;

export interface Message {
  role: 'user' | 'assistant';
  content: Block[];
}

export interface ToolSpec {
  name: string;
  description: string;
  schema: Json;
}

export interface Usage {
  input: number;
  output: number;
}

export interface ChatRequest {
  model: string;
  system: string;
  messages: Message[];
  tools: ToolSpec[];
  maxTokens: number;
  signal: AbortSignal;
}

export interface ChatHooks {
  onText(delta: string): void;
  onRetry?(info: { attempt: number; waitMs: number; reason: string }): void;
}

export interface ChatResult {
  content: Block[];
  stop: 'end' | 'tool' | 'length';
  usage: Usage;
}

export interface Provider {
  readonly id: string;
  chat(req: ChatRequest, hooks: ChatHooks): Promise<ChatResult>;
}

export interface Todo {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export type Mode = 'ask' | 'edit' | 'plan' | 'auto';
