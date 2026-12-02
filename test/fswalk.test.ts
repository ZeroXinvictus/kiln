import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { globToRegex, matchGlob, walk, loadIgnore } from '../src/core/fswalk.js';

test('globToRegex basic', () => {
  assert.ok(globToRegex('*.ts').test('a.ts'));
  assert.ok(!globToRegex('*.ts').test('a.tsx'));
  assert.ok(globToRegex('**/*.ts').test('src/a.ts'));
  assert.ok(globToRegex('src/**/*.{ts,tsx}').test('src/a.tsx'));
});

test('matchGlob patterns', () => {
  assert.ok(matchGlob('*.ts', 'a.ts'));
  assert.ok(matchGlob('*.ts', 'src/a.ts'));
  assert.ok(matchGlob('src/*.ts', 'src/a.ts'));
  assert.ok(!matchGlob('src/*.ts', 'src/sub/a.ts'));
});

test('walk yields files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiln-test-'));
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'a.ts'), 'x');
  fs.writeFileSync(path.join(dir, 'sub', 'b.ts'), 'y');
  const files: string[] = [];
  for await (const e of walk(dir)) if (!e.isDir) files.push(e.rel);
  assert.ok(files.includes('a.ts'));
  assert.ok(files.includes('sub/b.ts'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('loadIgnore skips node_modules and .git', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiln-ig-'));
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\ndist/\n');
  const skip = loadIgnore(dir);
  assert.ok(skip('node_modules', true));
  assert.ok(skip('dist', true));
  assert.ok(!skip('src', true));
  fs.rmSync(dir, { recursive: true, force: true });
});
