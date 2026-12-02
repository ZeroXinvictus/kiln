import fs from 'node:fs/promises';
import path from 'node:path';
import { plural, relPath } from '../util.js';
import { ToolError, optNum, reqStr } from './util.js';
import type { Tool } from './types.js';

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.pdf']);

export const readTool: Tool = {
  name: 'read',
  label: 'read',
  description:
    'Read a file from the filesystem. Returns numbered lines. Use offset and limit for large files. Reading a directory lists its entries. ' +
    'Always read a file before editing or overwriting it.',
  schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Absolute path, or path relative to the working directory' },
      offset: { type: 'integer', description: 'First line to read, starting at 1' },
      limit: { type: 'integer', description: 'Maximum number of lines to return (default 2000)' },
    },
    required: ['path'],
  },
  access: (input, state) => ({ kind: 'read', subject: state.resolve(reqStr(input, 'path')) }),
  describe: (input, state) => {
    const rel = relPath(state.cwd, state.resolve(reqStr(input, 'path')));
    const offset = optNum(input, 'offset');
    const limit = optNum(input, 'limit');
    return offset || limit ? `${rel}:${offset ?? 1}${limit ? `+${limit}` : ''}` : rel;
  },
  parallel: () => true,
  async run(input, ctx) {
    const abs = ctx.state.resolve(reqStr(input, 'path'));
    let stat;
    try {
      stat = await fs.stat(abs);
    } catch {
      throw new ToolError(`no such file or directory: ${abs}`);
    }
    if (stat.isDirectory()) {
      const entries = await fs.readdir(abs, { withFileTypes: true });
      const names = entries
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
        .map((e) => (e.isDirectory() ? e.name + '/' : e.name));
      return { text: names.join('\n') || '(empty directory)', summary: `${names.length} entries` };
    }
    if (IMAGE_EXT.has(path.extname(abs).toLowerCase())) {
      throw new ToolError(`${path.basename(abs)} is a binary document or image, which this tool cannot display`);
    }
    if (stat.size > 25 * 1024 * 1024) throw new ToolError(`file is too large (${Math.round(stat.size / 1048576)} MB); use grep or bash to inspect it`);
    const buf = await fs.readFile(abs);
    if (buf.subarray(0, 8000).includes(0)) throw new ToolError(`${path.basename(abs)} looks like a binary file`);
    const lines = buf.toString('utf8').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    ctx.state.readFiles.set(abs, stat.mtimeMs);
    if (lines.length === 0) return { text: '(empty file)', summary: 'empty' };
    const offset = Math.max(1, Math.floor(optNum(input, 'offset') ?? 1));
    const limit = Math.max(1, Math.floor(optNum(input, 'limit') ?? 2000));
    const slice = lines.slice(offset - 1, offset - 1 + limit);
    if (slice.length === 0) throw new ToolError(`offset ${offset} is past the end of the file (${lines.length} lines)`);
    const width = String(offset + slice.length - 1).length;
    const body = slice
      .map((line, i) => `${String(offset + i).padStart(width)}\t${line.length > 2000 ? line.slice(0, 2000) + ' [line truncated]' : line}`)
      .join('\n');
    const end = offset + slice.length - 1;
    const partial = offset > 1 || end < lines.length;
    const note = end < lines.length ? `\n\n[showing lines ${offset}-${end} of ${lines.length}; pass offset=${end + 1} to continue]` : '';
    return {
      text: body + note,
      summary: partial ? `lines ${offset}-${end} of ${lines.length}` : plural(lines.length, 'line'),
    };
  },
};
