import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKeys, type Key } from '../src/ui/keys.js';

function keys(input: string): Key[] {
  return parseKeys(input, { paste: null });
}

test('plain char input', () => {
  const out = keys('abc');
  assert.equal(out.length, 3);
  assert.equal(out[0]!.name, 'char');
  assert.equal(out[0]!.ch, 'a');
});

test('enter from carriage return', () => {
  const out = keys('\r');
  assert.equal(out[0]!.name, 'enter');
});

test('backspace', () => {
  const out = keys('\x7f');
  assert.equal(out[0]!.name, 'backspace');
});

test('ctrl-c', () => {
  const out = keys('\x03');
  assert.equal(out[0]!.name, 'c');
  assert.equal(out[0]!.ctrl, true);
});

test('arrow keys via CSI', () => {
  const up = keys('\x1b[A');
  assert.equal(up[0]!.name, 'up');
  const down = keys('\x1b[B');
  assert.equal(down[0]!.name, 'down');
  const left = keys('\x1b[D');
  assert.equal(left[0]!.name, 'left');
  const right = keys('\x1b[C');
  assert.equal(right[0]!.name, 'right');
});

test('tab', () => {
  const out = keys('\t');
  assert.equal(out[0]!.name, 'tab');
});

test('alt-modifier keys', () => {
  const out = keys('\x1b[A');
  assert.equal(out[0]!.name, 'up');
});

test('paste bracketed input', () => {
  const out = keys('\x1b[200~hello\x1b[201~');
  assert.equal(out[0]!.name, 'paste');
  assert.equal(out[0]!.paste, 'hello');
});
