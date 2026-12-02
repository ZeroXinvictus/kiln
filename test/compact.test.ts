import test from 'node:test';
import assert from 'node:assert/strict';
import { compactMessages, estimateContext, splitPoint } from '../src/core/compact.js';
import type { Message } from '../src/types.js';

function msg(role: 'user' | 'assistant', text: string): Message {
  return { role, content: [{ type: 'text', text }] };
}

test('splitPoint finds a human-start boundary', () => {
  const messages = [
    msg('user', 'a'),
    msg('assistant', 'b'),
    msg('user', 'c'),
    msg('assistant', 'd'),
    msg('user', 'e'),
  ];
  const point = splitPoint(messages, 2);
  assert.ok(point >= 0);
  assert.equal(messages[point]!.role, 'user');
});

test('splitPoint returns -1 when not enough messages', () => {
  const messages = [msg('user', 'a'), msg('assistant', 'b')];
  assert.equal(splitPoint(messages, 6), -1);
});

test('estimateContext counts tokens', () => {
  const messages = [msg('user', 'hello world this is a test')];
  const est = estimateContext(messages, 0, 0);
  assert.ok(est > 0);
});

test('estimateContext with cached input', () => {
  const messages = [msg('user', 'a'), msg('assistant', 'b'), msg('user', 'c')];
  const est = estimateContext(messages, 100, 2);
  assert.ok(est >= 100);
});
