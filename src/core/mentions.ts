import fs from 'node:fs/promises';
import type { RunState } from './state.js';
import { relPath } from '../util.js';

export interface Expanded {
  text: string;
  attached: string[];
}

export async function expandMentions(text: string, state: RunState): Promise<Expanded> {
  const seen = new Set<string>();
  const blocks: string[] = [];
  const attached: string[] = [];
  const re = /(^|\s)@([\w./~+@-]+[\w/])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[2]!;
    const abs = state.resolve(raw);
    if (seen.has(abs)) continue;
    seen.add(abs);
    try {
      const stat = await fs.stat(abs);
      const rel = relPath(state.cwd, abs);
      if (stat.isDirectory()) {
        const names = (await fs.readdir(abs, { withFileTypes: true })).slice(0, 200).map((e) => e.name + (e.isDirectory() ? '/' : ''));
        blocks.push(`<directory path="${rel}">\n${names.join('\n')}\n</directory>`);
        attached.push(rel + '/');
      } else if (stat.size <= 200_000) {
        const buf = await fs.readFile(abs);
        if (buf.subarray(0, 4000).includes(0)) continue;
        state.readFiles.set(abs, stat.mtimeMs);
        blocks.push(`<file path="${rel}">\n${buf.toString('utf8')}\n</file>`);
        attached.push(rel);
      }
    } catch {
      continue;
    }
  }
  if (blocks.length === 0) return { text, attached };
  return { text: `${text}\n\n${blocks.join('\n\n')}`, attached };
}
