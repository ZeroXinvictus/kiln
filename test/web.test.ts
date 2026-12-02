import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText } from '../src/tools/web.js';

test('htmlToText strips tags', () => {
  const out = htmlToText('<html><head><title>t</title></head><body><h1>Hi</h1><p>Hello <b>world</b></p></body></html>');
  assert.ok(out.includes('Hi'));
  assert.ok(out.includes('Hello'));
  assert.ok(out.includes('world'));
  assert.ok(!out.includes('<h1>'));
});

test('htmlToText converts links to markdown', () => {
  const out = htmlToText('<a href="https://x.com">click</a>');
  assert.ok(out.includes('[click](https://x.com)'));
});

test('htmlToText handles code blocks', () => {
  const out = htmlToText('<pre><code>let x = 1;</code></pre>');
  assert.ok(out.includes('let x = 1;'));
  assert.ok(out.includes('```'));
});

test('htmlToText removes scripts and styles', () => {
  const out = htmlToText('<script>var a</script><style>.x{}</style><p>visible</p>');
  assert.ok(!out.includes('var a'));
  assert.ok(!out.includes('.x{}'));
  assert.ok(out.includes('visible'));
});

test('htmlToText decodes entities', () => {
  const out = htmlToText('<p>a &amp; b &lt; c</p>');
  assert.ok(out.includes('a & b < c'));
});
