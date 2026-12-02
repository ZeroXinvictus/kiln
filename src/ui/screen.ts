import { c, gradient, level, mix, palette, type RGB } from './theme.js';
import { truncateAnsi, fmtDuration } from '../util.js';

export interface SpinnerView {
  label: string;
  extra: () => string;
}

const CELLS = 9;
const COLD: RGB = [70, 62, 58];

export class Spinner {
  private timer: NodeJS.Timeout | null = null;
  private frame = 0;
  private startedAt = 0;
  label = '';
  extra: () => string = () => '';

  constructor(private screen: Screen) {}

  get running(): boolean {
    return this.timer !== null;
  }

  start(label: string): void {
    this.label = label;
    if (this.timer) return;
    this.startedAt = Date.now();
    this.frame = 0;
    this.screen.raw('\x1b[?25l');
    this.draw();
    this.timer = setInterval(() => {
      this.frame++;
      this.draw();
    }, 80);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    this.screen.raw('\r\x1b[2K\x1b[?25h');
  }

  elapsed(): number {
    return Date.now() - this.startedAt;
  }

  bar(): string {
    const span = CELLS + 5;
    const pos = ((this.frame * 0.45) % span) - 2.5;
    let out = '';
    for (let i = 0; i < CELLS; i++) {
      const heat = Math.max(0, 1 - Math.abs(i - pos) / 3);
      if (level >= 2) {
        const col = heat < 0.55 ? mix(COLD, palette.ember, heat / 0.55) : mix(palette.ember, palette.glow, (heat - 0.55) / 0.45);
        out += `\x1b[38;${level === 3 ? `2;${col[0]};${col[1]};${col[2]}` : `5;${col256(col)}`}m▰`;
      } else {
        out += heat > 0.45 ? '▰' : '▱';
      }
    }
    return out + (level >= 2 ? '\x1b[39m' : '');
  }

  draw(): void {
    const cols = this.screen.cols;
    const head = ` ${this.bar()}  ${c.bone(this.label)}`;
    const tail = c.ash(` ${fmtDuration(this.elapsed())}${this.extra()} esc to interrupt`);
    this.screen.raw('\r\x1b[2K' + truncateAnsi(head + tail, cols - 1));
  }
}

function col256([r, g, b]: RGB): number {
  const q = (v: number) => Math.round((v / 255) * 5);
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

export class Screen {
  spinner = new Spinner(this);

  get cols(): number {
    return Math.max(40, process.stdout.columns || 80);
  }

  get tty(): boolean {
    return !!process.stdout.isTTY;
  }

  raw(s: string): void {
    try {
      process.stdout.write(s);
    } catch {
      return;
    }
  }

  write(s: string): void {
    if (this.spinner.running) {
      this.raw('\r\x1b[2K' + s);
      this.spinner.draw();
    } else {
      this.raw(s);
    }
  }

  clear(): void {
    if (!this.tty) return;
    this.raw('\x1b[2J\x1b[H\x1b[3J');
  }

  line(s = ''): void {
    this.write(s + '\n');
  }

  rule(label = '', tone: RGB = palette.faint): string {
    const width = Math.min(this.cols - 2, 100);
    if (!label) return ' ' + gradient('─'.repeat(width), tone, tone);
    const left = `── ${label} `;
    return ' ' + c.faint(left) + c.faint('─'.repeat(Math.max(2, width - left.length)));
  }
}

export const screen = new Screen();
