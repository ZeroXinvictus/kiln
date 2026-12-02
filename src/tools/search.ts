import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { plural, relPath } from '../util.js';
import { loadIgnore, matchGlob, walk } from '../core/fswalk.js';
import { ToolError, optBool, optNum, optStr, reqStr } from './util.js';
import type { Tool } from './types.js';

let rgPath: string | null | undefined;

function ripgrep(): string | null {
  if (rgPath !== undefined) return rgPath;
  const probe = spawnSync('rg', ['--version'], { stdio: 'ignore' });
  rgPath = probe.status === 0 ? 'rg' : null;
  return rgPath;
}

export const globTool: Tool = {
  name: 'glob',
  label: 'glob',
  description:
    'Find files by glob pattern, for example "**/*.ts" or "src/**/*.{js,jsx}". Patterns without a slash match file names at any depth. ' +
    'Results are sorted by modification time, newest first. Respects .gitignore.',
  schema: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'Glob pattern' },
      path: { type: 'string', description: 'Directory to search (default: working directory)' },
    },
    required: ['pattern'],
  },
  access: (input, state) => ({ kind: 'read', subject: state.resolve(optStr(input, 'path') ?? '.') }),
  describe: (input) => reqStr(input, 'pattern'),
  parallel: () => true,
  async run(input, ctx) {
    const pattern = reqStr(input, 'pattern');
    const root = ctx.state.resolve(optStr(input, 'path') ?? '.');
    const found: Array<{ rel: string; mtime: number }> = [];
    const ignore = loadIgnore(root);
    let scanned = 0;
    for await (const entry of walk(root, ctx.signal, ignore)) {
      scanned++;
      if (entry.isDir || !matchGlob(pattern, entry.rel)) continue;
      let mtime = 0;
      try {
        mtime = (await fs.stat(entry.abs)).mtimeMs;
      } catch {
        mtime = 0;
      }
      found.push({ rel: entry.rel, mtime });
      if (found.length >= 3000 || scanned > 200_000) break;
    }
    found.sort((a, b) => b.mtime - a.mtime);
    const shown = found.slice(0, 300);
    if (found.length === 0) return { text: 'no files matched', summary: 'no matches' };
    const note = found.length > shown.length ? `\n\n[${found.length - shown.length} more not shown]` : '';
    return { text: shown.map((f) => f.rel).join('\n') + note, summary: plural(found.length, 'file') };
  },
};

interface GrepArgs {
  pattern: string;
  root: string;
  glob?: string;
  ignoreCase: boolean;
  context: number;
  mode: 'content' | 'files' | 'count';
}

function runRipgrep(args: GrepArgs, cwd: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const argv = ['--no-heading', '--with-filename', '--line-number', '--color', 'never', '--max-columns', '300', '--max-columns-preview', '--hidden', '--no-require-git', '--glob', '!.git', '--glob', '!node_modules'];
    if (args.ignoreCase) argv.push('-i');
    if (args.context > 0 && args.mode === 'content') argv.push('-C', String(args.context));
    if (args.glob) argv.push('--glob', args.glob);
    if (args.mode === 'files') argv.push('-l');
    if (args.mode === 'count') argv.push('-c');
    const rel = path.relative(cwd, args.root);
    argv.push('-e', args.pattern, '--', rel === '' ? '.' : rel.startsWith('..') ? args.root : rel);
    const child = spawn('rg', argv, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      if (out.length < 2_000_000) out += d;
    });
    child.stderr.on('data', (d: string) => {
      err += d;
    });
    const onAbort = () => child.kill('SIGTERM');
    signal.addEventListener('abort', onAbort, { once: true });
    child.on('error', reject);
    child.on('close', (code) => {
      signal.removeEventListener('abort', onAbort);
      if (code === 2 && !out) reject(new ToolError(err.trim() || 'search failed'));
      else resolve(out);
    });
  });
}

async function scanFiles(args: GrepArgs, signal: AbortSignal): Promise<string> {
  let re: RegExp;
  try {
    re = new RegExp(args.pattern, args.ignoreCase ? 'i' : '');
  } catch (e) {
    throw new ToolError(`invalid regular expression: ${(e as Error).message}`);
  }
  const lines: string[] = [];
  const stat = await fs.stat(args.root);
  const files: Array<{ abs: string; rel: string }> = [];
  if (stat.isFile()) files.push({ abs: args.root, rel: path.basename(args.root) });
  else {
    for await (const e of walk(args.root, signal)) {
      if (!e.isDir && (!args.glob || matchGlob(args.glob, e.rel))) files.push({ abs: e.abs, rel: e.rel });
      if (files.length > 50_000) break;
    }
  }
  for (const file of files) {
    if (signal.aborted) break;
    let text: string;
    try {
      const st = await fs.stat(file.abs);
      if (st.size > 2_000_000) continue;
      const buf = await fs.readFile(file.abs);
      if (buf.subarray(0, 4000).includes(0)) continue;
      text = buf.toString('utf8');
    } catch {
      continue;
    }
    const rows = text.split('\n');
    const hits: number[] = [];
    rows.forEach((row, i) => {
      if (re.test(row)) hits.push(i);
    });
    if (hits.length === 0) continue;
    if (args.mode === 'files') lines.push(file.rel);
    else if (args.mode === 'count') lines.push(`${file.rel}:${hits.length}`);
    else {
      const show = new Set<number>();
      for (const h of hits) for (let k = Math.max(0, h - args.context); k <= Math.min(rows.length - 1, h + args.context); k++) show.add(k);
      let prev = -2;
      for (const k of [...show].sort((a, b) => a - b)) {
        if (prev >= 0 && k > prev + 1 && args.context > 0) lines.push('--');
        const sep = hits.includes(k) ? ':' : '-';
        lines.push(`${file.rel}${sep}${k + 1}${sep}${rows[k]!.slice(0, 300)}`);
        prev = k;
      }
    }
  }
  return lines.join('\n');
}

export const grepTool: Tool = {
  name: 'grep',
  label: 'grep',
  description:
    'Search file contents with a regular expression. Uses ripgrep when available. Output modes: content (matching lines with file and line number), ' +
    'files (only file names), count (matches per file). Respects .gitignore.',
  schema: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'Regular expression' },
      path: { type: 'string', description: 'File or directory to search (default: working directory)' },
      glob: { type: 'string', description: 'Only search files matching this glob, for example "*.ts"' },
      ignore_case: { type: 'boolean' },
      context: { type: 'integer', description: 'Lines of context around each match (content mode)' },
      mode: { type: 'string', enum: ['content', 'files', 'count'], description: 'Output mode, default content' },
    },
    required: ['pattern'],
  },
  access: (input, state) => ({ kind: 'read', subject: state.resolve(optStr(input, 'path') ?? '.') }),
  describe: (input, state) => {
    const p = optStr(input, 'path');
    return `${JSON.stringify(reqStr(input, 'pattern'))}${p ? ' in ' + relPath(state.cwd, state.resolve(p)) : ''}`;
  },
  parallel: () => true,
  async run(input, ctx) {
    const mode = optStr(input, 'mode');
    const args: GrepArgs = {
      pattern: reqStr(input, 'pattern'),
      root: ctx.state.resolve(optStr(input, 'path') ?? '.'),
      glob: optStr(input, 'glob'),
      ignoreCase: optBool(input, 'ignore_case'),
      context: Math.min(10, Math.max(0, Math.floor(optNum(input, 'context') ?? 0))),
      mode: mode === 'files' || mode === 'count' ? mode : 'content',
    };
    try {
      await fs.stat(args.root);
    } catch {
      throw new ToolError(`no such file or directory: ${args.root}`);
    }
    const raw = ripgrep() ? await runRipgrep(args, ctx.state.cwd, ctx.signal) : await scanFiles(args, ctx.signal);
    const all = raw.split('\n').filter((l) => l !== '');
    if (all.length === 0) return { text: 'no matches', summary: 'no matches' };
    const limit = args.mode === 'content' ? 250 : 400;
    const shown = all.slice(0, limit);
    const note = all.length > limit ? `\n\n[${all.length - limit} more lines not shown; narrow the pattern or path]` : '';
    const files = new Set(all.map((l) => l.split(/[:-]\d+[:-]|:\d+$/)[0]));
    const summary =
      args.mode === 'files' ? plural(all.length, 'file') : args.mode === 'count' ? plural(all.length, 'file') : `${plural(all.filter((l) => l !== '--').length, 'line')} in ${plural(files.size, 'file')}`;
    return { text: shown.join('\n') + note, summary };
  },
};
