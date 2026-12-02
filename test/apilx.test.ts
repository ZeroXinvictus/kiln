import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSearchHits, ocrTool, searchTool } from '../src/tools/apilx.js';

test('parseSearchHits extracts results from the API payload', () => {
  const payload = {
    status: true,
    code: 200,
    data: {
      status: true,
      mode: 'web',
      query: 'lofi hip hop',
      count: 10,
      results: [
        { title: 'A', url: 'https://a.com', display_url: 'a.com', snippet: 'sa' },
        { title: 'B', url: 'https://b.com', snippet: 'sb' },
        { title: 'bad', url: 'javascript:alert(1)', snippet: 'skip' },
      ],
    },
  };
  const hits = parseSearchHits(payload);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]!.url, 'https://a.com');
  assert.equal(hits[0]!.title, 'A');
});

test('parseSearchHits handles missing data', () => {
  assert.deepEqual(parseSearchHits({}), []);
  assert.deepEqual(parseSearchHits(null), []);
});

test('ocr tool shape', () => {
  assert.equal(ocrTool.name, 'ocr');
  assert.equal(typeof ocrTool.run, 'function');
  const access = ocrTool.access({ path: '/tmp/x.png' } as never, undefined as never);
  assert.equal(access.kind, 'net');
});

test('search tool uses the apilx host', () => {
  assert.equal(searchTool.name, 'websearch');
  const access = searchTool.access({} as never, undefined as never);
  assert.ok((access.subject as string).includes('apixzz.my-website.eu.cc'));
});
