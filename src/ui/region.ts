import { screen } from './screen.js';

export class Region {
  private rows = 0;
  private cursorRow = 0;

  draw(lines: string[], cursor?: { row: number; col: number }): void {
    let out = '';
    if (this.rows > 0) {
      out += '\r';
      if (this.cursorRow > 0) out += `\x1b[${this.cursorRow}A`;
    }
    out += '\x1b[J' + lines.join('\n');
    const target = cursor ?? { row: lines.length - 1, col: 0 };
    const up = lines.length - 1 - target.row;
    if (up > 0) out += `\x1b[${up}A`;
    out += '\r';
    if (target.col > 0) out += `\x1b[${target.col}C`;
    out += cursor ? '\x1b[?25h' : '\x1b[?25l';
    screen.raw(out);
    this.rows = lines.length;
    this.cursorRow = target.row;
  }

  clear(): void {
    if (this.rows === 0) return;
    let out = '\r';
    if (this.cursorRow > 0) out += `\x1b[${this.cursorRow}A`;
    out += '\x1b[J\x1b[?25h';
    screen.raw(out);
    this.rows = 0;
    this.cursorRow = 0;
  }

  reset(): void {
    this.rows = 0;
    this.cursorRow = 0;
  }
}
