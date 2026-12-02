import { c, palette, tint, type RGB } from './theme.js';
import { truncateAnsi } from '../util.js';

export interface Op {
  kind: 'eq' | 'add' | 'del';
  text: string;
  oldNo: number;
  newNo: number;
}

export function diffOps(a: string[], b: string[]): Op[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ops: Op[] = [];
  for (let i = 0; i < start; i++) ops.push({ kind: 'eq', text: a[i]!, oldNo: i + 1, newNo: i + 1 });
  const A = a.slice(start, endA);
  const B = b.slice(start, endB);
  const n = A.length;
  const m = B.length;
  if (n === 0 || m === 0 || n * m > 4_000_000) {
    for (let i = 0; i < n; i++) ops.push({ kind: 'del', text: A[i]!, oldNo: start + i + 1, newNo: 0 });
    for (let j = 0; j < m; j++) ops.push({ kind: 'add', text: B[j]!, oldNo: 0, newNo: start + j + 1 });
  } else {
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] =
          A[i] === B[j] ? dp[(i + 1) * w + j + 1]! + 1 : Math.max(dp[(i + 1) * w + j]!, dp[i * w + j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) {
        ops.push({ kind: 'eq', text: A[i]!, oldNo: start + i + 1, newNo: start + j + 1 });
        i++;
        j++;
      } else if (dp[(i + 1) * w + j]! >= dp[i * w + j + 1]!) {
        ops.push({ kind: 'del', text: A[i]!, oldNo: start + i + 1, newNo: 0 });
        i++;
      } else {
        ops.push({ kind: 'add', text: B[j]!, oldNo: 0, newNo: start + j + 1 });
        j++;
      }
    }
    while (i < n) {
      ops.push({ kind: 'del', text: A[i]!, oldNo: start + i + 1, newNo: 0 });
      i++;
    }
    while (j < m) {
      ops.push({ kind: 'add', text: B[j]!, oldNo: 0, newNo: start + j + 1 });
      j++;
    }
  }
  const tailA = endA;
  const tailB = endB;
  for (let k = 0; k < a.length - tailA; k++) {
    ops.push({ kind: 'eq', text: a[tailA + k]!, oldNo: tailA + k + 1, newNo: tailB + k + 1 });
  }
  return ops;
}

function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export interface DiffView {
  lines: string[];
  added: number;
  removed: number;
}

const DEL_BG: RGB = [64, 30, 32];
const DEL_FG: RGB = [255, 168, 164];
const ADD_BG: RGB = [28, 56, 38];
const ADD_FG: RGB = [176, 232, 190];

export function renderDiff(oldText: string, newText: string, opts: { maxLines?: number; width?: number; context?: number } = {}): DiffView {
  const maxLines = opts.maxLines ?? 24;
  const width = Math.max(30, opts.width ?? 90);
  const context = opts.context ?? 2;
  const ops = diffOps(splitLines(oldText), splitLines(newText));
  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.kind === 'add') added++;
    else if (op.kind === 'del') removed++;
  }
  const keep = new Array<boolean>(ops.length).fill(false);
  ops.forEach((op, i) => {
    if (op.kind === 'eq') return;
    for (let k = Math.max(0, i - context); k <= Math.min(ops.length - 1, i + context); k++) keep[k] = true;
  });
  const maxNo = ops.reduce((m, op) => Math.max(m, op.oldNo, op.newNo), 1);
  const numW = String(maxNo).length;
  const body = width - numW - 4;
  const lines: string[] = [];
  let shown = 0;
  let gap = false;
  for (let i = 0; i < ops.length; i++) {
    if (!keep[i]) {
      gap = true;
      continue;
    }
    if (shown >= maxLines) {
      const rest = ops.slice(i).filter((o) => o.kind !== 'eq').length;
      if (rest > 0) lines.push(c.faint(`${' '.repeat(numW + 2)}⋯ ${rest} more changed lines`));
      break;
    }
    if (gap && lines.length > 0) lines.push(c.faint(`${' '.repeat(numW + 2)}⋯`));
    gap = false;
    const op = ops[i]!;
    const no = String(op.kind === 'del' ? op.oldNo : op.newNo).padStart(numW);
    const raw = op.text.replace(/\t/g, '  ');
    const text = truncateAnsi(raw, body);
    if (op.kind === 'eq') {
      lines.push(c.faint(`${no}   `) + c.ash(text));
    } else if (op.kind === 'add') {
      lines.push(tint(`${no} + ${text.padEnd(body)}`, ADD_BG, ADD_FG));
    } else {
      lines.push(tint(`${no} - ${text.padEnd(body)}`, DEL_BG, DEL_FG));
    }
    shown++;
  }
  return { lines, added, removed };
}

export function statText(added: number, removed: number): string {
  const parts: string[] = [];
  if (added) parts.push(c.moss(`+${added}`));
  if (removed) parts.push(c.rust(`-${removed}`));
  return parts.length ? parts.join(' ') : c.ash('no change');
}

export const diffTones = { add: palette.moss, del: palette.rust };
