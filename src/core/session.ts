import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../config.js';
import { uid } from '../util.js';
import type { Message, Todo } from '../types.js';

export interface SessionData {
  id: string;
  cwd: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  provider: string;
  model: string;
  messages: Message[];
  todos: Todo[];
  usage: { input: number; output: number };
}

export interface SessionMeta {
  id: string;
  cwd: string;
  title: string;
  updatedAt: number;
  turns: number;
}

export function newSession(cwd: string, provider: string, model: string): SessionData {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return {
    id: `${stamp}-${uid()}`,
    cwd,
    title: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    provider,
    model,
    messages: [],
    todos: [],
    usage: { input: 0, output: 0 },
  };
}

function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function saveSession(data: SessionData): void {
  if (data.messages.length === 0) return;
  fs.mkdirSync(paths.sessions(), { recursive: true });
  data.updatedAt = Date.now();
  if (!data.title) {
    const first = data.messages.find((m) => m.role === 'user')?.content.find((b) => b.type === 'text');
    if (first && first.type === 'text') data.title = first.text.replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  const turns = data.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text')).length;
  const meta: SessionMeta = { id: data.id, cwd: data.cwd, title: data.title, updatedAt: data.updatedAt, turns };
  writeAtomic(path.join(paths.sessions(), `${data.id}.json`), JSON.stringify(data));
  writeAtomic(path.join(paths.sessions(), `${data.id}.meta`), JSON.stringify(meta));
}

export function listSessions(): SessionMeta[] {
  let files: string[];
  try {
    files = fs.readdirSync(paths.sessions()).filter((f) => f.endsWith('.meta'));
  } catch {
    return [];
  }
  const out: SessionMeta[] = [];
  for (const f of files) {
    try {
      out.push(JSON.parse(fs.readFileSync(path.join(paths.sessions(), f), 'utf8')) as SessionMeta);
    } catch {
      continue;
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function loadSession(idOrPrefix: string): SessionData | null {
  const all = listSessions();
  const hit = all.find((s) => s.id === idOrPrefix) ?? all.find((s) => s.id.startsWith(idOrPrefix));
  if (!hit) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(paths.sessions(), `${hit.id}.json`), 'utf8')) as SessionData;
  } catch {
    return null;
  }
}

export function latestFor(cwd: string): SessionMeta | null {
  return listSessions().find((s) => s.cwd === cwd) ?? null;
}

export function deleteSession(idOrPrefix: string): boolean {
  const all = listSessions();
  const hit = all.find((s) => s.id === idOrPrefix) ?? all.find((s) => s.id.startsWith(idOrPrefix));
  if (!hit) return false;
  for (const ext of [".json", ".meta"]) {
    try {
      fs.unlinkSync(path.join(paths.sessions(), `${hit.id}${ext}`));
    } catch {
      
    }
  }
  return true;
}

export function deleteAllSessions(): number {
  const metas = listSessions();
  for (const m of metas) deleteSession(m.id);
  return metas.length;
}
