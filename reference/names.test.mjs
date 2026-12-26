/** The public test cases against the reference reader. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bitwork } from './bitwork.mjs';
import { readBody, readName } from './names.mjs';
import { Replay } from './replay.mjs';
import { claimsName, dnsBody } from './verify.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const bodies = read('../vectors/conformance.json').vectors.filter((v) => !v.carrier || v.carrier === 'inscription-body');

test('reads every body as the spec says', () => {
  assert.ok(bodies.length > 110);
  for (const v of bodies) {
    const got = readBody(new TextEncoder().encode(v.body), v.type);
    assert.equal(Boolean(got), v.ok, v.id);
    if (!got) continue;
    if (v.op) assert.equal(got.op, v.op, v.id);
    if (v.name !== undefined) assert.equal(got.name, v.name, v.id);
    assert.equal(got.parent, v.parent, v.id);
    const { site, ...records } = got.records;
    if (v.site_is_self !== undefined) assert.equal(site === 'this', v.site_is_self, v.id);
    if (v.sets) assert.deepEqual(site === undefined || site === 'this' ? records : { ...records, site }, v.sets, v.id);
  }
});

test('the browser finds the same claims in a file as the index', () => {
  for (const v of bodies.filter((v) => !v.type || /^(text\/plain|application\/json)/.test(v.type))) {
    const got = readBody(v.body, v.type);
    if (got?.op === 'register') assert.ok(claimsName(v.body, got.name), v.id);
    else if (v.name) assert.ok(!claimsName(v.body, v.name), v.id);
    if (got && v.body.trimStart().startsWith('{')) assert.ok(dnsBody(v.body), v.id);
  }
});

test('a body that is not text is nothing', () => {
  assert.equal(readBody(Uint8Array.of(0x6a, 0xff, 0x2e, 0x64)), null);
  assert.equal(readBody(new Uint8Array()), null);
  assert.equal(readName(undefined), null);
});

test('every character that reads as a dot or a slash is refused', () => {
  const list = readFileSync(new URL('../data/dot-slash-lookalikes.txt', import.meta.url), 'utf8').match(/^U\+[0-9A-F]+/gm);
  assert.equal(list.length, 31);
  for (const code of list) assert.equal(readName(`a${String.fromCodePoint(parseInt(code.slice(2), 16))}b.doge`), null, code);
});

test('claims of work', () => {
  const { txid, cases } = read('../vectors/bitwork.json');
  assert.ok(cases.length > 5);
  for (const c of cases) assert.equal(bitwork(c.rule, txid), c.valid && c.matches, c.rule);
});

test('the blocks of vectors/chain.json give the names it lists', () => {
  for (const s of read('../vectors/chain.json').scenarios) {
    const index = new Replay();
    s.blocks.forEach((hexes, i) => index.block(s.first + i, hexes));
    for (const want of s.names) {
      const row = index.name(want.name);
      const got = { name: row.name, id: row.id, owner: row.owner, records: row.records, configured: row.configured, status: row.status, subnames: row.subnames };
      assert.deepEqual({ ...got, key: [row.key.height, row.key.tx, row.key.vout] }, want, s.title);
    }
    for (const name of s.missing) assert.equal(index.name(name), undefined, name);
    assert.deepEqual(Object.fromEntries(index.wears), s.primaries, s.title);
  }
});
