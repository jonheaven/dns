// Run: node --test reference/resolve.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileAt, openName, parseSiteMap } from './resolve.mjs';

const vectors = JSON.parse(readFileSync(new URL('../vectors/conformance.json', import.meta.url), 'utf8'));

describe('site_lookups', () => {
  for (const [i, v] of vectors.site_lookups.entries()) {
    it(`${i}: ${v.path}`, () => {
      assert.equal(fileAt(parseSiteMap(JSON.stringify({ map: v.map, entry: v.entry })), v.path), v.expect);
    });
  }
});

describe('opens', () => {
  for (const v of vectors.opens) {
    it(v.id, async () => {
      const got = await openName(v.open, '/', { records: async (n) => v.names[n] ?? null, content: async () => null });
      const { kind, from, value } = v.expect;
      assert.equal(got.kind, kind);
      if (from) assert.equal(got.from, from);
      if (value) assert.equal(got.url ?? got.id, value);
    });
  }
});

describe('site maps', () => {
  it('reads every config vector that is its own site, and refuses the rest', () => {
    const cases = vectors.vectors.filter((v) => typeof v.site_is_self === 'boolean' && v.id !== 'site-beats-map');
    assert.ok(cases.length >= 5);
    for (const v of cases) assert.equal(parseSiteMap(v.body) !== null, v.site_is_self, v.id);
  });
});
