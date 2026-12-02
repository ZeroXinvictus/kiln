import type { Json } from '../types.js';

export class ToolError extends Error {}

export function reqStr(input: Json, key: string): string {
  const v = input[key];
  if (typeof v === 'string' && v !== '') return v;
  throw new ToolError(`missing or invalid '${key}' (expected a non-empty string)`);
}

export function optStr(input: Json, key: string): string | undefined {
  const v = input[key];
  return typeof v === 'string' && v !== '' ? v : undefined;
}

export function optNum(input: Json, key: string): number | undefined {
  const v = input[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

export function optBool(input: Json, key: string): boolean {
  const v = input[key];
  return v === true || v === 'true';
}

export function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.6);
  const tail = max - head;
  return `${text.slice(0, head)}\n\n[... ${text.length - max} characters omitted ...]\n\n${text.slice(text.length - tail)}`;
}

export function tailLines(text: string, count: number): string[] {
  const lines = text.replace(/\n+$/, '').split('\n');
  return lines.slice(-count);
}
