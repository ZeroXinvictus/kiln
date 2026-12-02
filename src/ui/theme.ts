export type RGB = [number, number, number];

function detectLevel(): 0 | 1 | 2 | 3 {
  const env = process.env;
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') return 0;
  const force = env.FORCE_COLOR;
  if (force === '0' || force === 'false') return 0;
  if (force === '1') return 1;
  if (force === '2') return 2;
  if (force === '3') return 3;
  if (!process.stdout.isTTY) return 0;
  if (env.TERM === 'dumb') return 0;
  if (env.COLORTERM === 'truecolor' || env.COLORTERM === '24bit' || env.WT_SESSION) return 3;
  if (env.TERM_PROGRAM === 'iTerm.app' || env.TERM_PROGRAM === 'vscode' || env.TERM_PROGRAM === 'WezTerm') return 3;
  if (/256color/.test(env.TERM ?? '') || env.TERM_PROGRAM) return 2;
  return 1;
}

export const level = detectLevel();

function to256([r, g, b]: RGB): number {
  if (r === g && g === b) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return Math.round(((r - 8) / 247) * 24) + 232;
  }
  const q = (v: number) => Math.round((v / 255) * 5);
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

function to16([r, g, b]: RGB, background: boolean): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let base: number;
  if (max < 50) base = 0;
  else if (max - min < 28) base = max > 190 ? 7 : 0;
  else base = (r > 127 ? 1 : 0) | (g > 127 ? 2 : 0) | (b > 127 ? 4 : 0);
  const bright = max > 170 || (base === 0 && max >= 50);
  const code = (background ? 40 : 30) + base + (bright ? 60 : 0);
  return code;
}

function fgOpen(c: RGB): string {
  if (level === 0) return '';
  if (level === 3) return `\x1b[38;2;${c[0]};${c[1]};${c[2]}m`;
  if (level === 2) return `\x1b[38;5;${to256(c)}m`;
  return `\x1b[${to16(c, false)}m`;
}

function bgOpen(c: RGB): string {
  if (level === 0) return '';
  if (level === 3) return `\x1b[48;2;${c[0]};${c[1]};${c[2]}m`;
  if (level === 2) return `\x1b[48;5;${to256(c)}m`;
  return `\x1b[${to16(c, true)}m`;
}

export type Painter = (s: string) => string;

function painter(open: string, close: string): Painter {
  if (level === 0 || !open) return (s) => s;
  return (s) => {
    if (s === '') return s;
    const body = s.includes(close) ? s.split(close).join(close + open) : s;
    return open + body + close;
  };
}

export const palette = {
  ember: [96, 165, 250] as RGB,
  glow: [56, 189, 248] as RGB,
  clay: [148, 163, 184] as RGB,
  ash: [148, 163, 184] as RGB,
  faint: [100, 116, 139] as RGB,
  bone: [226, 232, 240] as RGB,
  moss: [103, 232, 170] as RGB,
  rust: [248, 113, 113] as RGB,
  tide: [56, 189, 248] as RGB,
  ink: [15, 23, 42] as RGB,
  slate: [30, 41, 59] as RGB,
};

const fg = (c: RGB) => painter(fgOpen(c), '\x1b[39m');

export const c = {
  ember: fg(palette.ember),
  glow: fg(palette.glow),
  clay: fg(palette.clay),
  ash: fg(palette.ash),
  faint: fg(palette.faint),
  bone: fg(palette.bone),
  moss: fg(palette.moss),
  rust: fg(palette.rust),
  tide: fg(palette.tide),
  slate: fg(palette.slate),
  bold: painter(level ? '\x1b[1m' : '', '\x1b[22m'),
  italic: painter(level ? '\x1b[3m' : '', '\x1b[23m'),
  underline: painter(level ? '\x1b[4m' : '', '\x1b[24m'),
  strike: painter(level ? '\x1b[9m' : '', '\x1b[29m'),
};

export function chip(text: string, bg: RGB, color: RGB = palette.ink): string {
  if (level === 0) return `[${text}]`;
  if (level === 1) return `\x1b[7m${fgOpen(bg)}${text}\x1b[0m`;
  return `${bgOpen(bg)}${fgOpen(color)}${text}\x1b[39m\x1b[49m`;
}

export function tint(text: string, bg: RGB, color: RGB): string {
  if (level < 2) return fg(color)(text);
  return `${bgOpen(bg)}${fgOpen(color)}${text}\x1b[39m\x1b[49m`;
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

export function color(rgb: RGB): Painter {
  return fg(rgb);
}

export function gradient(text: string, from: RGB, to: RGB): string {
  if (level < 2) return fg(to)(text);
  const chars = [...text];
  const last = Math.max(1, chars.length - 1);
  return chars
    .map((ch, i) => (ch === ' ' ? ch : fgOpen(mix(from, to, i / last)) + ch))
    .join('') + '\x1b[39m';
}

export const toolTone: Record<string, RGB> = {
  read: palette.tide,
  edit: palette.glow,
  exec: palette.ember,
  net: palette.moss,
  meta: palette.clay,
  mcp: palette.clay,
};

export const modeTone: Record<string, RGB> = {
  ask: palette.ash,
  edit: palette.glow,
  plan: palette.tide,
  auto: palette.rust,
};
