// Run: node --test reference/resolve.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileAt, findFile, openName, parseSiteMap, payTo } from './resolve.mjs';

const vectors = JSON.parse(readFileSync(new URL('../vectors/conformance.json', import.meta.url), 'utf8'));

describe('site_lookups', () => {
  for (const [i, v] of vectors.site_lookups.entries()) {
    it(`${i}: ${v.path}`, () => {
      assert.equal(fileAt(parseSiteMap(JSON.stringify({ map: v.map, entry: v.entry })), v.path), v.expect);
    });
  }
});

describe('site_folders', () => {
  for (const v of vectors.site_folders) {
    it(v.id, async () => {
      const held = v.contents ?? vectors.site_folders_contents;
      const content = async (id) => (held[id] ? JSON.stringify(held[id]) : null);
      assert.equal(await findFile(parseSiteMap(await content(v.site)), v.path, content), v.expect);
    });
  }

  it('gives the error page of the site with a page that is not there', async () => {
    const [{ site }] = vectors.site_folders;
    const got = await openName('jon.doge', '/nope', {
      records: async () => ({ site }),
      content: async (id) => (vectors.site_folders_contents[id] ? JSON.stringify(vectors.site_folders_contents[id]) : null),
    });
    assert.deepEqual([got.kind, got.id], ['not-found', `${'d'.repeat(64)}i0`]);
  });
});

describe('opens', () => {
  for (const v of vectors.opens) {
    it(v.id, async () => {
      const got = await openName(v.open, '/', { records: async (n) => v.names[n] ?? null, content: async () => null });
      const { kind, from, value, parent, pay, website = null } = v.expect;
      assert.equal(got.kind, kind);
      if (from) assert.equal(got.from ?? got.name, from);
      assert.equal(got.parent, parent);
      if (pay !== undefined && v.names[v.open]) assert.equal(payTo(v.open, v.names[v.open], 'holder'), pay);
      if (value) assert.equal(got.url ?? got.id, value);
      if (kind === 'page') assert.equal(got.website, website);
    });
  }
});

describe('site maps', () => {
  it('reads every config vector that is its own site, and refuses the rest', () => {
    // Beside a `site` that was written the map is still a map. That the site wins is for the index (names.test.mjs).
    const cases = vectors.vectors.filter((v) => typeof v.site_is_self === 'boolean' && !/^site-(beats|cleared|not-valid)/.test(v.id));
    assert.ok(cases.length >= 5);
    for (const v of cases) assert.equal(parseSiteMap(v.body) !== null, v.site_is_self, v.id);
  });
});
