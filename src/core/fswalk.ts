import fs from 'node:fs';
import path from 'node:path';

const ALWAYS_SKIP = new Set(['.git', 'node_modules', '.DS_Store', '.hg', '.svn']);

function escapeRe(ch: string): string {
  return /[.+^${}()|[\]\\]/.test(ch) ? '\\' + ch : ch;
}

function convert(glob: string): string {
  let re = '';
  let i = 0;
  while (i < glob.length) {
    const ch = glob[i]!;
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 3;
        } else {
          re += '.*';
          i += 2;
        }
      } else {
        re += '[^/]*';
        i++;
      }
    } else if (ch === '?') {
      re += '[^/]';
      i++;
    } else if (ch === '{') {
      const end = glob.indexOf('}', i);
      if (end > i) {
        re += '(?:' + glob.slice(i + 1, end).split(',').map(convert).join('|') + ')';
        i = end + 1;
      } else {
        re += '\\{';
        i++;
      }
    } else if (ch === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end > i) {
        re += glob.slice(i, end + 1).replace('[!', '[^');
        i = end + 1;
      } else {
        re += '\\[';
        i++;
      }
    } else {
      re += escapeRe(ch);
      i++;
    }
  }
  return re;
}

export function globToRegex(glob: string): RegExp {
  return new RegExp('^' + convert(glob) + '$');
}

export function matchGlob(pattern: string, rel: string): boolean {
  const normalized = pattern.includes('/') ? pattern.replace(/^\.\//, '') : '**/' + pattern;
  return globToRegex(normalized).test(rel.split(path.sep).join('/'));
}

type IgnoreFn = (rel: string, isDir: boolean) => boolean;

export function loadIgnore(root: string): IgnoreFn {
  const rules: Array<{ re: RegExp; dirOnly: boolean }> = [];
  try {
    const text = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    for (const raw of text.split('\n')) {
      let line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('!')) continue;
      const dirOnly = line.endsWith('/');
      if (dirOnly) line = line.slice(0, -1);
      const anchored = line.startsWith('/') || line.includes('/');
      line = line.replace(/^\//, '');
      const body = convert(line);
      rules.push({ re: new RegExp(anchored ? `^${body}$` : `(?:^|/)${body}$`), dirOnly });
    }
  } catch {
    rules.length = 0;
  }
  return (rel, isDir) => {
    const base = rel.slice(rel.lastIndexOf('/') + 1);
    if (ALWAYS_SKIP.has(base)) return true;
    for (const rule of rules) {
      if (rule.dirOnly && !isDir) continue;
      if (rule.re.test(rel)) return true;
    }
    return false;
  };
}

export interface WalkEntry {
  abs: string;
  rel: string;
  isDir: boolean;
}

export async function* walk(root: string, signal?: AbortSignal, ignore?: IgnoreFn): AsyncGenerator<WalkEntry> {
  const skip = ignore ?? loadIgnore(root);
  const stack: string[] = [''];
  while (stack.length) {
    if (signal?.aborted) return;
    const relDir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(path.join(root, relDir), { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const dirs: string[] = [];
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const isDir = entry.isDirectory();
      if (skip(rel, isDir)) continue;
      if (isDir) {
        dirs.push(rel);
        yield { abs: path.join(root, rel), rel, isDir: true };
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        yield { abs: path.join(root, rel), rel, isDir: false };
      }
    }
    for (let i = dirs.length - 1; i >= 0; i--) stack.push(dirs[i]!);
  }
}
