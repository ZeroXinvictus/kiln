import { c, palette, tint, type RGB } from './theme.js';
import { padAnsi, truncateAnsi, visibleWidth, wrapAnsi } from '../util.js';

const KEYWORDS = new Set(
  (
    'abstract as async await break case catch class const continue crate debugger default defer del delete do elif else enum except export extends ' +
    'extern false final finally fn for from func function go if impl implements import in instanceof interface is lambda let loop match mod module ' +
    'mut namespace new nil none not null of or override package pass priv private protected pub public raise readonly ref return select self static ' +
    'struct super switch then this throw trait true try type typeof union unsafe use using var void volatile where while with yield'
  ).split(' '),
);

const HASH_LANGS = new Set(['sh', 'bash', 'zsh', 'shell', 'python', 'py', 'yaml', 'yml', 'toml', 'ruby', 'rb', 'perl', 'dockerfile', 'makefile', 'ini', 'conf', 'env', 'r']);
const DASH_LANGS = new Set(['sql', 'lua', 'haskell', 'hs']);

const BOX = 44;
const CODE_BG: RGB = [46, 40, 36];
const CODE_FG: RGB = [255, 214, 160];

function highlight(line: string, lang: string): string {
  if (lang === 'diff' || lang === 'patch') {
    if (line.startsWith('+') && !line.startsWith('+++')) return c.moss(line);
    if (line.startsWith('-') && !line.startsWith('---')) return c.rust(line);
    if (line.startsWith('@@')) return c.tide(line);
    return c.ash(line);
  }
  const comment = HASH_LANGS.has(lang) ? '#.*' : DASH_LANGS.has(lang) ? '--.*' : '\\/\\/.*|#(?![\\w!]).*';
  const re = new RegExp(
    `("(?:[^"\\\\]|\\\\.)*"?|'(?:[^'\\\\]|\\\\.)*'?|\`(?:[^\`\\\\]|\\\\.)*\`?)|(${comment})|(\\b\\d[\\d_.]*\\b)|([A-Za-z_$][\\w$]*)`,
    'g',
  );
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    out += c.bone(line.slice(last, m.index));
    const [tok, str, com, num, word] = m;
    if (str !== undefined) out += c.moss(tok);
    else if (com !== undefined) out += c.faint(c.italic(tok));
    else if (num !== undefined) out += c.glow(tok);
    else if (word !== undefined) {
      if (KEYWORDS.has(word)) out += c.ember(word);
      else if (/^[A-Z]/.test(word)) out += c.tide(word);
      else out += c.bone(word);
    }
    last = m.index + tok.length;
  }
  out += c.bone(line.slice(last));
  return out;
}

export function inline(src: string): string {
  const spans: string[] = [];
  let s = src.replace(/`([^`]+)`/g, (_, code: string) => {
    spans.push(tint(` ${code} `, CODE_BG, CODE_FG));
    return `\u0000${spans.length - 1}\u0000`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text: string, url: string) =>
    text === url ? c.underline(c.tide(text)) : c.underline(text) + c.ash(` ${url}`),
  );
  s = s.replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a: string | undefined, b: string | undefined) => c.bold(a ?? b ?? ''));
  s = s.replace(/(^|[^\w*])\*(?!\s)([^*]+?)(?<!\s)\*(?![\w*])/g, (_, pre: string, a: string) => pre + c.italic(a));
  s = s.replace(/(^|[^\w])_(?!\s)([^_]+?)(?<!\s)_(?!\w)/g, (_, pre: string, a: string) => pre + c.italic(a));
  s = s.replace(/~~(.+?)~~/g, (_, a: string) => c.strike(a));
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => spans[Number(i)] ?? '');
}

function splitRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((x) => x.trim());
}

function isSeparator(cells: string[]): boolean {
  return cells.length > 0 && cells.every((x) => /^:?-{2,}:?$/.test(x));
}

export interface Lead {
  first: string;
  rest: string;
  width: number;
}

export class MarkdownStream {
  private buf = '';
  private inCode = false;
  private lang = '';
  private table: string[] = [];
  private lastBlank = true;
  private started = false;

  constructor(
    private emit: (row: string) => void,
    private lead: Lead,
    private cols: () => number,
  ) {}

  push(delta: string): void {
    this.buf += delta;
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      this.line(line);
    }
  }

  end(): void {
    if (this.buf) {
      this.line(this.buf);
      this.buf = '';
    }
    this.flushTable();
    if (this.inCode) {
      this.out(c.faint('╰' + '─'.repeat(Math.min(this.width() - 1, BOX - 1))));
      this.inCode = false;
    }
  }

  private width(): number {
    return Math.max(20, Math.min(this.cols(), 110) - this.lead.width - 1);
  }

  private out(row: string): void {
    const prefix = this.started ? this.lead.rest : this.lead.first;
    this.started = true;
    this.emit(prefix + row);
    this.lastBlank = false;
  }

  private blank(): void {
    if (this.lastBlank || !this.started) return;
    this.emit(this.lead.rest.trimEnd());
    this.lastBlank = true;
  }

  private wrapped(text: string, firstPrefix: string, restPrefix: string): void {
    const pw = visibleWidth(restPrefix);
    const rows = wrapAnsi(text, this.width() - pw);
    rows.forEach((r, i) => this.out((i === 0 ? firstPrefix : restPrefix) + r));
  }

  private line(raw: string): void {
    const fence = /^\s*(```|~~~)\s*([\w+-]*)/.exec(raw);
    if (this.inCode) {
      if (fence && raw.trim().replace(/[`~]/g, '') === '') {
        this.out(c.faint('╰' + '─'.repeat(Math.min(this.width() - 1, BOX - 1))));
        this.inCode = false;
        return;
      }
      this.out(c.faint('│ ') + highlight(raw.replace(/\t/g, '  '), this.lang));
      return;
    }
    if (/^\s*\|/.test(raw)) {
      this.table.push(raw);
      return;
    }
    this.flushTable();
    if (fence) {
      this.inCode = true;
      this.lang = (fence[2] ?? '').toLowerCase();
      this.blank();
      const label = this.lang ? ` ${this.lang} ` : '';
      this.out(c.faint('╭─') + c.clay(label) + c.faint('─'.repeat(Math.max(2, Math.min(this.width(), BOX) - 2 - label.length))));
      return;
    }
    if (raw.trim() === '') {
      this.blank();
      return;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(raw);
    if (heading) {
      this.blank();
      const level = heading[1]!.length;
      const text = inline(heading[2]!);
      const styled = level === 1 ? c.bold(c.glow(text)) : level === 2 ? c.bold(c.ember(text)) : c.bold(c.bone(text));
      this.wrapped(styled, '', '');
      return;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) {
      this.out(c.faint('─'.repeat(Math.min(this.width(), 48))));
      return;
    }
    const quote = /^\s*>\s?(.*)$/.exec(raw);
    if (quote) {
      this.wrapped(c.italic(c.ash(inline(quote[1]!))), c.clay('▎ '), c.clay('▎ '));
      return;
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(raw);
    if (item) {
      const depth = Math.floor(item[1]!.length / 2);
      const pad = '  '.repeat(Math.min(depth, 4));
      let body = item[3]!;
      let mark = /^\d/.test(item[2]!) ? c.ash(item[2]!) : depth === 0 ? c.ember('•') : c.clay('◦');
      const task = /^\[([ xX])\]\s+(.*)$/.exec(body);
      if (task) {
        mark = task[1] === ' ' ? c.ash('○') : c.moss('●');
        body = task[2]!;
      }
      const markW = visibleWidth(mark);
      this.wrapped(inline(body), pad + mark + ' ', pad + ' '.repeat(markW + 1));
      return;
    }
    this.wrapped(inline(raw.trim()), '', '');
  }

  private flushTable(): void {
    if (this.table.length === 0) return;
    const rows = this.table.map(splitRow);
    this.table = [];
    const sepIdx = rows.findIndex(isSeparator);
    const aligns = sepIdx >= 0 ? rows[sepIdx]!.map((x) => (x.startsWith(':') && x.endsWith(':') ? 'c' : x.endsWith(':') ? 'r' : 'l')) : [];
    const data = rows.filter((_, i) => i !== sepIdx);
    const colCount = Math.max(...data.map((r) => r.length));
    const cells = data.map((r) => Array.from({ length: colCount }, (_, i) => inline(r[i] ?? '')));
    const widths = Array.from({ length: colCount }, (_, i) => Math.max(...cells.map((r) => visibleWidth(r[i]!)), 1));
    const avail = this.width() - 1 - (colCount * 3 + 1);
    let total = widths.reduce((a, b) => a + b, 0);
    while (total > avail) {
      const idx = widths.indexOf(Math.max(...widths));
      if (widths[idx]! <= 6) break;
      widths[idx]!--;
      total--;
    }
    const line = (l: string, m: string, r: string) => c.faint(l + widths.map((w) => '─'.repeat(w + 2)).join(m) + r);
    const fmtRow = (r: string[], head: boolean) =>
      c.faint('│') +
      r
        .map((cell, i) => {
          const w = widths[i]!;
          let text = truncateAnsi(cell, w);
          if (head) text = c.bold(c.ember(text));
          const gap = w - visibleWidth(text);
          const a = aligns[i] ?? 'l';
          const body = a === 'r' ? ' '.repeat(gap) + text : a === 'c' ? ' '.repeat(Math.floor(gap / 2)) + text + ' '.repeat(gap - Math.floor(gap / 2)) : padAnsi(text, w);
          return ' ' + body + ' ';
        })
        .join(c.faint('│')) +
      c.faint('│');
    this.blank();
    this.out(line('╭', '┬', '╮'));
    cells.forEach((r, i) => {
      this.out(fmtRow(r, i === 0 && sepIdx === 1));
      if (i === 0 && sepIdx === 1) this.out(line('├', '┼', '┤'));
    });
    this.out(line('╰', '┴', '╯'));
  }
}

export const accents = { code: CODE_FG, ember: palette.ember };
