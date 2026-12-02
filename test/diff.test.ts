import test from 'node:test';
import assert from 'node:assert/strict';
import { diffOps, renderDiff, statText } from '../src/ui/diff.js';

test('diffOps identical', () => {
  const ops = diffOps(['a', 'b'], ['a', 'b']);
  assert.ok(ops.every((o) => o.kind === 'eq'));
});

test('diffOps pure addition', () => {
  const ops = diffOps(['a'], ['a', 'b', 'c']);
  assert.equal(ops.filter((o) => o.kind === 'add').length, 2);
});

test('diffOps pure deletion', () => {
  const ops = diffOps(['a', 'b', 'c'], ['a']);
  assert.equal(ops.filter((o) => o.kind === 'del').length, 2);
});

test('renderDiff counts add/remove', () => {
  const view = renderDiff('x\ny\nz', 'x\nq\nz', { maxLines: 40 });
  assert.equal(view.added, 1);
  assert.equal(view.removed, 1);
  assert.ok(view.lines.some((l) => l.includes('+')));
  assert.ok(view.lines.some((l) => l.includes('-')));
});

test('statText', () => {
  assert.ok(statText(3, 1).includes('+3'));
  assert.ok(statText(0, 0) !== '');
});
