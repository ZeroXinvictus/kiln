import { oneLine, plural } from '../util.js';
import type { Todo } from '../types.js';
import { ToolError, reqStr } from './util.js';
import type { Tool } from './types.js';

const STATUSES = new Set(['pending', 'in_progress', 'completed']);

export const todoTool: Tool = {
  name: 'todo',
  label: 'plan',
  description:
    'Maintain a checklist for the current task. Send the complete list every time. Use it for work with three or more steps; keep exactly one item in_progress, ' +
    'and mark items completed as soon as they are done.',
  schema: {
    type: 'object',
    properties: {
      todos: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            content: { type: 'string' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
          },
          required: ['content', 'status'],
        },
      },
    },
    required: ['todos'],
  },
  access: () => ({ kind: 'meta', subject: 'todo' }),
  describe: (input) => {
    const list = Array.isArray(input.todos) ? input.todos.length : 0;
    return `${list} items`;
  },
  async run(input, ctx) {
    if (!Array.isArray(input.todos)) throw new ToolError("'todos' must be an array");
    const list: Todo[] = [];
    for (const raw of input.todos) {
      const item = raw as { content?: unknown; status?: unknown };
      if (typeof item.content !== 'string' || typeof item.status !== 'string' || !STATUSES.has(item.status)) {
        throw new ToolError('each todo needs a string content and a status of pending, in_progress or completed');
      }
      list.push({ content: item.content, status: item.status as Todo['status'] });
    }
    ctx.state.todos = list;
    ctx.sink.todos(list);
    const done = list.filter((t) => t.status === 'completed').length;
    return { text: 'todo list updated', summary: `${done}/${list.length} done` };
  },
};

export const askTool: Tool = {
  name: 'ask',
  label: 'ask',
  description:
    'Ask the user a question and wait for the answer. Use it when a decision genuinely belongs to the user and cannot be inferred. ' +
    'Provide options when the answer is a choice between a few alternatives.',
  schema: {
    type: 'object',
    properties: {
      question: { type: 'string' },
      options: { type: 'array', items: { type: 'string' }, description: 'Two to five choices' },
    },
    required: ['question'],
  },
  access: () => ({ kind: 'meta', subject: 'ask' }),
  describe: (input) => oneLine(reqStr(input, 'question'), 90),
  async run(input, ctx) {
    const question = reqStr(input, 'question');
    const options = Array.isArray(input.options) ? input.options.filter((o): o is string => typeof o === 'string') : undefined;
    const answer = await ctx.sink.ask(question, options && options.length ? options : undefined);
    if (answer === '') throw new ToolError('the user did not answer; continue with your best judgement and state your assumption');
    return { text: `user answered: ${answer}`, summary: oneLine(answer, 40) };
  },
};

export const taskTool: Tool = {
  name: 'task',
  label: 'agent',
  description:
    'Delegate a self-contained job to a sub-agent that works in its own fresh context and returns a written report. ' +
    'kind=explore gives it read-only tools and lets several run in parallel, which suits codebase research. ' +
    'kind=general gives it write and shell access. The prompt must contain everything the sub-agent needs, because it cannot see this conversation.',
  schema: {
    type: 'object',
    properties: {
      description: { type: 'string', description: 'Three to six word label' },
      prompt: { type: 'string', description: 'Complete instructions, including what to report back' },
      kind: { type: 'string', enum: ['explore', 'general'], description: 'Default explore' },
    },
    required: ['description', 'prompt'],
  },
  access: () => ({ kind: 'meta', subject: 'task' }),
  describe: (input) => oneLine(String(input.description ?? 'sub-agent'), 70),
  parallel: (input) => input.kind !== 'general',
  async run(input, ctx) {
    if (!ctx.subagent) throw new ToolError('sub-agents cannot start other sub-agents');
    const prompt = reqStr(input, 'prompt');
    const label = oneLine(String(input.description ?? 'sub-agent'), 60);
    const kind = input.kind === 'general' ? 'general' : 'explore';
    const report = await ctx.subagent({ prompt, kind, label });
    return { text: report.text, summary: `${kind} \u00b7 ${plural(report.calls, "tool call")}` };
  },
};
