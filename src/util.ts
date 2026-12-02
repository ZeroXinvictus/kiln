import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export function abortError(): Error {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
}

export function isAbort(e: unknown): boolean {
  const err = e as { name?: string; code?: string; message?: string } | null;
  return !!err && (err.name === 'AbortError' || err.code === 'ABORT_ERR' || err.message === 'aborted');
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function anySignal(signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener('abort', () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

export function uid(): string {
  return randomBytes(3).toString('hex');
}

export const ANSI_PATTERN = '\\x1b\\[[0-9;?]*[ -/]*[@-~]|\\x1b\\][^\\x07\\x1b]*(?:\\x07|\\x1b\\\\)';
const ANSI_GLOBAL = new RegExp(ANSI_PATTERN, 'g');

export function stripAnsi(s: string): string {
  return s.replace(ANSI_GLOBAL, '');
}

export function cpWidth(cp: number): number {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (
    (cp >= 0x300 && cp <= 0x36f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0xfeff
  ) {
    return 0;
  }
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

export function strWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += cpWidth(ch.codePointAt(0)!);
  return w;
}

export function visibleWidth(s: string): number {
  return strWidth(stripAnsi(s));
}

interface Token {
  ansi: boolean;
  text: string;
}

function tokenize(s: string): Token[] {
  const out: Token[] = [];
  const re = new RegExp(ANSI_PATTERN, 'y');
  let i = 0;
  while (i < s.length) {
    if (s[i] === '\x1b') {
      re.lastIndex = i;
      const m = re.exec(s);
      if (m) {
        out.push({ ansi: true, text: m[0] });
        i += m[0].length;
        continue;
      }
    }
    const ch = String.fromCodePoint(s.codePointAt(i)!);
    out.push({ ansi: false, text: ch });
    i += ch.length;
  }
  return out;
}

export function truncateAnsi(s: string, max: number): string {
  if (visibleWidth(s) <= max) return s;
  if (max < 2) return '';
  let out = '';
  let w = 0;
  for (const tok of tokenize(s)) {
    if (tok.ansi) {
      out += tok.text;
      continue;
    }
    const cw = cpWidth(tok.text.codePointAt(0)!);
    if (w + cw > max - 1) break;
    out += tok.text;
    w += cw;
  }
  return out + '…\x1b[0m';
}

export function padAnsi(s: string, width: number): string {
  const w = visibleWidth(s);
  return w >= width ? s : s + ' '.repeat(width - w);
}

class SgrState {
  private fg = '';
  private bg = '';
  private flags = new Set<number>();

  feed(seq: string): void {
    if (!seq.endsWith('m') || !seq.startsWith('\x1b[')) return;
    const body = seq.slice(2, -1);
    const nums = body === '' ? [0] : body.split(';').map((n) => Number(n) || 0);
    for (let i = 0; i < nums.length; i++) {
      const n = nums[i]!;
      if (n === 0) {
        this.fg = '';
        this.bg = '';
        this.flags.clear();
      } else if (n === 22) {
        this.flags.delete(1);
        this.flags.delete(2);
      } else if (n >= 23 && n <= 29 && n !== 28) {
        this.flags.delete(n - 20);
      } else if (n === 1 || n === 2 || n === 3 || n === 4 || n === 7 || n === 9) {
        this.flags.add(n);
      } else if (n === 38 || n === 48) {
        const len = nums[i + 1] === 2 ? 5 : 3;
        const code = `\x1b[${nums.slice(i, i + len).join(';')}m`;
        if (n === 38) this.fg = code;
        else this.bg = code;
        i += len - 1;
      } else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) {
        this.fg = `\x1b[${n}m`;
      } else if (n === 39) {
        this.fg = '';
      } else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) {
        this.bg = `\x1b[${n}m`;
      } else if (n === 49) {
        this.bg = '';
      }
    }
  }

  get active(): boolean {
    return !!this.fg || !!this.bg || this.flags.size > 0;
  }

  open(): string {
    let s = this.fg + this.bg;
    for (const f of this.flags) s += `\x1b[${f}m`;
    return s;
  }
}

export function wrapAnsi(text: string, width: number): string[] {
  width = Math.max(8, width);
  const lines: string[] = [];
  const sgr = new SgrState();
  let cur = '';
  let curW = 0;

  const flush = () => {
    lines.push(cur + (sgr.active ? '\x1b[0m' : ''));
    cur = sgr.open();
    curW = 0;
  };

  const feedAll = (s: string) => {
    for (const tok of tokenize(s)) if (tok.ansi) sgr.feed(tok.text);
  };

  for (const word of text.split(' ')) {
    const ww = visibleWidth(word);
    if (ww > width) {
      if (curW > 0) flush();
      for (const tok of tokenize(word)) {
        if (tok.ansi) {
          cur += tok.text;
          sgr.feed(tok.text);
          continue;
        }
        const cw = cpWidth(tok.text.codePointAt(0)!);
        if (curW + cw > width) flush();
        cur += tok.text;
        curW += cw;
      }
      continue;
    }
    if (curW > 0 && curW + 1 + ww > width) flush();
    if (curW > 0) {
      cur += ' ';
      curW += 1;
    }
    cur += word;
    curW += ww;
    feedAll(word);
  }
  lines.push(cur + (sgr.active ? '\x1b[0m' : ''));
  return lines;
}

export function fmtTokens(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 10000) return (n / 1000).toFixed(1) + 'k';
  if (n < 1000000) return Math.round(n / 1000) + 'k';
  return (n / 1000000).toFixed(1) + 'M';
}

export function fmtDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60000);
  const s = Math.round((ms % 60000) / 1000);
  return `${m}m${String(s).padStart(2, '0')}s`;
}

export function homeRel(p: string): string {
  const h = os.homedir();
  if (p === h) return '~';
  if (p.startsWith(h + path.sep)) return '~' + p.slice(h.length);
  return p;
}

export function relPath(cwd: string, abs: string): string {
  const rel = path.relative(cwd, abs);
  if (rel === '') return '.';
  if (rel.startsWith('..') || path.isAbsolute(rel)) return homeRel(abs);
  return rel;
}

export function oneLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return flat.slice(0, Math.max(0, max - 1)) + '…';
}

export function plural(n: number, word: string, many?: string): string {
  return `${n} ${n === 1 ? word : (many ?? word + 's')}`;
}

export function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function estimateTokens(s: string): number {
  return Math.ceil(s.length / 3.6);
}

export function wildcard(pattern: string, subject: string): boolean {
  const re = new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 's');
  return re.test(subject);
}
