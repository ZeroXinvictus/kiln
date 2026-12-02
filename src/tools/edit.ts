import { relPath } from '../util.js';
import { renderDiff } from '../ui/diff.js';
import { ToolError, optBool, reqStr } from './util.js';
import { assertFresh, commit, readIfExists } from './write.js';
import type { Tool } from './types.js';
import type { RunState } from '../core/state.js';

function occurrences(content: string, needle: string): number[] {
  const out: number[] = [];
  let i = content.indexOf(needle);
  while (i !== -1) {
    out.push(i);
    i = content.indexOf(needle, i + needle.length);
  }
  return out;
}

function leading(line: string): string {
  return /^[ \t]*/.exec(line)![0];
}

function squash(line: string): string {
  return line.trim().replace(/\s+/g, ' ');
}

interface Located {
  start: number;
  end: number;
  replacement: string;
}

function fuzzy(content: string, oldText: string, newText: string): Located | 'ambiguous' | null {
  const fileLines = content.split('\n');
  const oldLines = oldText.split('\n');
  while (oldLines.length && oldLines[oldLines.length - 1]!.trim() === '') oldLines.pop();
  while (oldLines.length && oldLines[0]!.trim() === '') oldLines.shift();
  if (oldLines.length === 0) return null;
  const target = oldLines.map(squash);
  const hits: number[] = [];
  for (let i = 0; i + target.length <= fileLines.length; i++) {
    let ok = true;
    for (let j = 0; j < target.length; j++) {
      if (squash(fileLines[i + j]!) !== target[j]) {
        ok = false;
        break;
      }
    }
    if (ok) hits.push(i);
  }
  if (hits.length === 0) return null;
  if (hits.length > 1) return 'ambiguous';
  const first = hits[0]!;
  let start = 0;
  for (let i = 0; i < first; i++) start += fileLines[i]!.length + 1;
  const spanLines = fileLines.slice(first, first + target.length);
  const end = start + spanLines.join('\n').length;
  const oldIndent = leading(oldLines.find((l) => l.trim() !== '') ?? '');
  const fileIndent = leading(spanLines.find((l) => l.trim() !== '') ?? '');
  let replacement = newText.replace(/^\n+|\n+$/g, '');
  if (oldIndent !== fileIndent) {
    replacement = replacement
      .split('\n')
      .map((l) => (l.startsWith(oldIndent) ? fileIndent + l.slice(oldIndent.length) : l))
      .join('\n');
  }
  return { start, end, replacement };
}

interface Plan {
  abs: string;
  before: string;
  after: string;
  count: number;
}

async function plan(input: Record<string, unknown>, state: RunState, requireFresh: boolean): Promise<Plan> {
  const abs = state.resolve(reqStr(input, 'path'));
  const oldText = typeof input.old_string === 'string' ? input.old_string : '';
  const newText = typeof input.new_string === 'string' ? input.new_string : '';
  if (oldText === '') throw new ToolError("'old_string' must not be empty; use the write tool to create a file");
  if (oldText === newText) throw new ToolError("'old_string' and 'new_string' are identical");
  const before = await readIfExists(abs);
  if (before === null) throw new ToolError(`no such file: ${abs}`);
  if (requireFresh) await assertFresh(state, abs);
  const all = optBool(input, 'replace_all');
  const hits = occurrences(before, oldText);
  if (hits.length === 1 || (hits.length > 1 && all)) {
    let after = '';
    let last = 0;
    for (const at of hits) {
      after += before.slice(last, at) + newText;
      last = at + oldText.length;
    }
    after += before.slice(last);
    return { abs, before, after, count: hits.length };
  }
  if (hits.length > 1) {
    throw new ToolError(`'old_string' matches ${hits.length} places; include more surrounding lines to make it unique, or set replace_all`);
  }
  const loose = fuzzy(before, oldText, newText);
  if (loose === 'ambiguous') throw new ToolError("'old_string' matches several places once whitespace is ignored; include more surrounding lines");
  if (!loose) throw new ToolError("'old_string' was not found. Read the file again and copy the text exactly, including indentation");
  return { abs, before, after: before.slice(0, loose.start) + loose.replacement + before.slice(loose.end), count: 1 };
}

export const editTool: Tool = {
  name: 'edit',
  label: 'edit',
  description:
    'Replace an exact piece of text in an existing file. old_string must match the file contents and be unique unless replace_all is set. ' +
    'Include enough surrounding lines to make it unique. The file must be read first.',
  schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Absolute path, or path relative to the working directory' },
      old_string: { type: 'string', description: 'Text to replace' },
      new_string: { type: 'string', description: 'Replacement text' },
      replace_all: { type: 'boolean', description: 'Replace every occurrence instead of requiring a unique match' },
    },
    required: ['path', 'old_string', 'new_string'],
  },
  access: (input, state) => {
    const abs = state.resolve(reqStr(input, 'path'));
    return { kind: 'edit', subject: abs, outside: !state.inside(abs) };
  },
  describe: (input, state) => relPath(state.cwd, state.resolve(reqStr(input, 'path'))),
  async preview(input, state) {
    try {
      const p = await plan(input, state, false);
      return renderDiff(p.before, p.after, { maxLines: 18 }).lines;
    } catch {
      return null;
    }
  },
  async run(input, ctx) {
    const p = await plan(input, ctx.state, true);
    await commit(ctx.state, p.abs, p.before, p.after);
    const view = renderDiff(p.before, p.after, { maxLines: 24 });
    return {
      text: `edited ${p.abs}${p.count > 1 ? ` (${p.count} replacements)` : ''}`,
      summary: `+${view.added} -${view.removed}`,
      body: view.lines,
    };
  },
};
