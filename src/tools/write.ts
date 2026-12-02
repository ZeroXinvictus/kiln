import fs from 'node:fs/promises';
import path from 'node:path';
import { relPath } from '../util.js';
import { renderDiff } from '../ui/diff.js';
import { ToolError, reqStr } from './util.js';
import type { Tool } from './types.js';
import type { RunState } from '../core/state.js';

export async function readIfExists(abs: string): Promise<string | null> {
  try {
    return await fs.readFile(abs, 'utf8');
  } catch {
    return null;
  }
}

export async function assertFresh(state: RunState, abs: string): Promise<void> {
  const known = state.readFiles.get(abs);
  if (known === undefined) throw new ToolError(`${path.basename(abs)} exists but has not been read yet; read it before modifying it`);
  const stat = await fs.stat(abs);
  if (Math.abs(stat.mtimeMs - known) > 2) throw new ToolError(`${path.basename(abs)} changed on disk after it was read; read it again before modifying it`);
}

export async function commit(state: RunState, abs: string, previous: string | null, next: string): Promise<void> {
  state.snapshot(abs, previous);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, next, 'utf8');
  const stat = await fs.stat(abs);
  state.readFiles.set(abs, stat.mtimeMs);
}

export const writeTool: Tool = {
  name: 'write',
  label: 'write',
  description:
    'Create a new file or completely replace an existing one. Parent directories are created automatically. ' +
    'To change part of an existing file prefer the edit tool. An existing file must be read first.',
  schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Absolute path, or path relative to the working directory' },
      content: { type: 'string', description: 'Full file contents' },
    },
    required: ['path', 'content'],
  },
  access: (input, state) => {
    const abs = state.resolve(reqStr(input, 'path'));
    return { kind: 'edit', subject: abs, outside: !state.inside(abs) };
  },
  describe: (input, state) => relPath(state.cwd, state.resolve(reqStr(input, 'path'))),
  async preview(input, state) {
    const abs = state.resolve(reqStr(input, 'path'));
    const content = typeof input.content === 'string' ? input.content : '';
    const existing = await readIfExists(abs);
    return renderDiff(existing ?? '', content, { maxLines: 18 }).lines;
  },
  async run(input, ctx) {
    const abs = ctx.state.resolve(reqStr(input, 'path'));
    if (typeof input.content !== 'string') throw new ToolError("missing 'content'");
    const content = input.content;
    const existing = await readIfExists(abs);
    if (existing !== null) await assertFresh(ctx.state, abs);
    await commit(ctx.state, abs, existing, content);
    const view = renderDiff(existing ?? '', content, { maxLines: 24 });
    const lineCount = content === '' ? 0 : content.split('\n').length;
    return {
      text: existing === null ? `created ${abs} (${lineCount} lines)` : `updated ${abs} (+${view.added} -${view.removed})`,
      summary: existing === null ? `new file, ${lineCount} lines` : `+${view.added} -${view.removed}`,
      body: view.lines,
    };
  },
};
