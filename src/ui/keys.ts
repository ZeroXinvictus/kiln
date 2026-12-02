export interface Key {
  name: string;
  ch?: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  paste?: string;
}

export interface ParseState {
  paste: string | null;
}

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';

function modifiers(param: string | undefined): Pick<Key, 'ctrl' | 'alt' | 'shift'> {
  const n = param ? Number(param) - 1 : 0;
  if (!Number.isFinite(n) || n <= 0) return {};
  return { shift: !!(n & 1), alt: !!(n & 2), ctrl: !!(n & 4) };
}

function csiKey(params: string, final: string): Key | null {
  const parts = params.split(';');
  const mods = modifiers(parts[1]);
  switch (final) {
    case 'A':
      return { name: 'up', ...mods };
    case 'B':
      return { name: 'down', ...mods };
    case 'C':
      return { name: 'right', ...mods };
    case 'D':
      return { name: 'left', ...mods };
    case 'H':
      return { name: 'home', ...mods };
    case 'F':
      return { name: 'end', ...mods };
    case 'Z':
      return { name: 'backtab', shift: true };
    case '~': {
      const code = Number(parts[0]);
      const table: Record<number, string> = { 1: 'home', 3: 'delete', 4: 'end', 5: 'pageup', 6: 'pagedown', 7: 'home', 8: 'end' };
      const name = table[code];
      return name ? { name, ...mods } : null;
    }
    case 'u': {
      const code = Number(parts[0]);
      if (code === 13) return { name: 'enter', ...mods };
      if (code === 9) return { name: 'tab', ...mods };
      if (code === 27) return { name: 'escape', ...mods };
      if (code === 127) return { name: 'backspace', ...mods };
      if (code >= 32) return { name: 'char', ch: String.fromCodePoint(code), ...mods };
      return null;
    }
    default:
      return null;
  }
}

export function parseKeys(s: string, state: ParseState): Key[] {
  const keys: Key[] = [];
  let i = 0;
  while (i < s.length) {
    if (state.paste !== null) {
      const end = s.indexOf(PASTE_END, i);
      if (end === -1) {
        state.paste += s.slice(i);
        break;
      }
      state.paste += s.slice(i, end);
      keys.push({ name: 'paste', paste: state.paste });
      state.paste = null;
      i = end + PASTE_END.length;
      continue;
    }
    if (s.startsWith(PASTE_START, i)) {
      state.paste = '';
      i += PASTE_START.length;
      continue;
    }
    const ch = s[i]!;
    if (ch === '\x1b') {
      const next = s[i + 1];
      if (next === undefined) {
        keys.push({ name: 'escape' });
        i += 1;
        continue;
      }
      if (next === '[') {
        let j = i + 2;
        while (j < s.length && !/[\x40-\x7e]/.test(s[j]!)) j++;
        const key = csiKey(s.slice(i + 2, j), s[j] ?? '');
        if (key) keys.push(key);
        i = j + 1;
        continue;
      }
      if (next === 'O') {
        const key = csiKey('', s[i + 2] ?? '');
        if (key) keys.push(key);
        i += 3;
        continue;
      }
      if (next === '\r' || next === '\n') {
        keys.push({ name: 'enter', alt: true });
        i += 2;
        continue;
      }
      if (next === '\x7f') {
        keys.push({ name: 'backspace', alt: true });
        i += 2;
        continue;
      }
      const cp = String.fromCodePoint(s.codePointAt(i + 1)!);
      keys.push({ name: 'char', ch: cp, alt: true });
      i += 1 + cp.length;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (ch === '\r') {
      keys.push({ name: 'enter' });
      i++;
    } else if (ch === '\n') {
      keys.push({ name: 'j', ctrl: true });
      i++;
    } else if (ch === '\t') {
      keys.push({ name: 'tab' });
      i++;
    } else if (code === 0x7f || code === 0x08) {
      keys.push({ name: 'backspace' });
      i++;
    } else if (code < 0x20) {
      keys.push({ name: String.fromCharCode(code + 96), ctrl: true });
      i++;
    } else {
      const cp = String.fromCodePoint(s.codePointAt(i)!);
      keys.push({ name: 'char', ch: cp });
      i += cp.length;
    }
  }
  return keys;
}

export type KeyHandler = (key: Key) => void;

export class InputManager {
  private handler: KeyHandler | null = null;
  private state: ParseState = { paste: null };
  private started = false;
  typeahead = '';

  get interactive(): boolean {
    return !!process.stdin.isTTY && !!process.stdout.isTTY;
  }

  start(): void {
    if (this.started || !this.interactive) return;
    this.started = true;
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.resume();
    process.stdin.on('data', this.onData);
    process.stdout.write('\x1b[?2004h');
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    process.stdin.off('data', this.onData);
    try {
      process.stdout.write('\x1b[?2004l\x1b[?25h');
      process.stdin.setRawMode(false);
    } catch {
      return;
    }
    process.stdin.pause();
  }

  setHandler(handler: KeyHandler | null): void {
    this.handler = handler;
  }

  private onData = (data: string): void => {
    for (const key of parseKeys(data, this.state)) {
      if (this.handler) this.handler(key);
      else if (key.name === 'char' && key.ch && !key.ctrl && !key.alt) this.typeahead += key.ch;
    }
  };
}

export const input = new InputManager();
