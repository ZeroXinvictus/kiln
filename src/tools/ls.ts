import fs from 'node:fs/promises';
import path from 'node:path';
import { plural, relPath } from '../util.js';
import { loadIgnore } from '../core/fswalk.js';
import { ToolError, optNum, optStr } from './util.js';
import type { Tool } from './types.js';

export const lsTool: Tool = {
  name: 'ls',
  label: 'tree',
  description: 'Show a directory as an indented tree. Directories come first. Respects .gitignore. Default depth is 2.',
  schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Directory (default: working directory)' },
      depth: { type: 'integer', description: 'How many levels to descend (default 2, max 6)' },
    },
  },
  access: (input, state) => ({ kind: 'read', subject: state.resolve(optStr(input, 'path') ?? '.') }),
  describe: (input, state) => relPath(state.cwd, state.resolve(optStr(input, 'path') ?? '.')),
  parallel: () => true,
  async run(input, ctx) {
    const root = ctx.state.resolve(optStr(input, 'path') ?? '.');
    const depth = Math.min(6, Math.max(1, Math.floor(optNum(input, 'depth') ?? 2)));
    try {
      if (!(await fs.stat(root)).isDirectory()) throw new ToolError(`${root} is not a directory`);
    } catch (e) {
      if (e instanceof ToolError) throw e;
      throw new ToolError(`no such directory: ${root}`);
    }
    const ignore = loadIgnore(root);
    const lines: string[] = [];
    let count = 0;
    const visit = async (rel: string, level: number): Promise<void> => {
      let entries;
      try {
        entries = await fs.readdir(path.join(root, rel), { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
      for (const entry of entries) {
        const childRel = rel ? `${rel}/${entry.name}` : entry.name;
        const isDir = entry.isDirectory();
        if (ignore(childRel, isDir)) continue;
        if (count >= 400) return;
        count++;
        lines.push(`${'  '.repeat(level)}${entry.name}${isDir ? '/' : ''}`);
        if (isDir && level + 1 < depth) await visit(childRel, level + 1);
      }
    };
    await visit('', 0);
    if (lines.length === 0) return { text: '(empty)', summary: 'empty' };
    const note = count >= 400 ? '\n\n[listing truncated at 400 entries]' : '';
    return { text: lines.join('\n') + note, summary: plural(count, 'entry', 'entries') };
  },
};
