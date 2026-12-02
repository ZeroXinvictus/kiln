import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newSession, saveSession, listSessions, loadSession, deleteSession, deleteAllSessions, latestFor } from '../src/core/session.js';
import { RunState } from '../src/core/state.js';
import { Permissions } from '../src/core/permissions.js';
import type { Tool } from '../src/tools/types.js';

test('session save/load/list/delete lifecycle', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kiln-sess-'));
  process.env.KILN_HOME = home;
  const cwd = path.join(home, 'proj');
  fs.mkdirSync(cwd, { recursive: true });
  const s = newSession(cwd, 'anthropic', 'claude-sonnet-4-5');
  s.messages = [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }];
  saveSession(s);
  assert.ok(listSessions().some((m) => m.id === s.id));
  assert.ok(loadSession(s.id));
  assert.ok(latestFor(cwd)?.id === s.id);
  assert.ok(deleteSession(s.id));
  assert.ok(!loadSession(s.id));
  assert.equal(deleteAllSessions(), 0);
  delete process.env.KILN_HOME;
  fs.rmSync(home, { recursive: true, force: true });
});

test('deleteSession with prefix', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kiln-sess2-'));
  process.env.KILN_HOME = home;
  const s = newSession(home, 'anthropic', 'm');
  s.messages = [{ role: 'user', content: [{ type: 'text', text: 'x' }] }];
  saveSession(s);
  assert.ok(deleteSession(s.id.slice(0, 8)));
  delete process.env.KILN_HOME;
  fs.rmSync(home, { recursive: true, force: true });
});

test('RunState undo multi-level', () => {
  const st = new RunState('/tmp');
  st.beginTurn();
  st.snapshot('/a.txt', 'old-a');
  st.endTurn();
  st.beginTurn();
  st.snapshot('/b.txt', null);
  st.endTurn();
  assert.equal(st.undoLevels(), 2);
  const popped = st.undo(2);
  assert.equal(popped.length, 2);
  assert.ok(popped[1].has('/a.txt'));
  assert.ok(popped[0].has('/b.txt'));
  assert.equal(st.undoLevels(), 0);
});

const fakeReadTool: Tool = {
  name: 'read',
  label: 'read',
  description: 'read',
  schema: {},
  access: () => ({ kind: 'read', subject: '/x' }),
  describe: () => '/x',
  run: async () => ({ text: '' }),
};

test('permissions: deny always wins', () => {
  const perms = new Permissions('auto', [], ['bash:rm*'], false);
  const execTool: Tool = {
    ...fakeReadTool,
    name: 'bash',
    label: 'run',
    access: () => ({ kind: 'exec', subject: 'rm -rf /', safe: false }),
    describe: () => 'rm -rf /',
    run: async () => ({ text: '' }),
  };
  const d = perms.decide(execTool, execTool.access({} as never, undefined as never));
  assert.equal(d.action, 'deny');
});

test('permissions: plan mode blocks edits', () => {
  const perms = new Permissions('plan', [], [], false);
  const editTool: Tool = {
    ...fakeReadTool,
    name: 'edit',
    label: 'edit',
    access: () => ({ kind: 'edit', subject: '/x/a.ts' }),
    describe: () => 'a.ts',
    run: async () => ({ text: '' }),
  };
  const d = perms.decide(editTool, editTool.access({} as never, undefined as never));
  assert.equal(d.action, 'deny');
});

test('permissions: read is always allowed', () => {
  const perms = new Permissions('ask', [], [], false);
  const d = perms.decide(fakeReadTool, fakeReadTool.access({} as never, undefined as never));
  assert.equal(d.action, 'allow');
});
