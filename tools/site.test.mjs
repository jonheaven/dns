// Run: node --test tools/site.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { findFile, parseSiteMap } from '../reference/resolve.mjs';
import { check, filesOf, plan, preview, privateReason, run, warningsFor } from './site.mjs';

const room = mkdtempSync(join(tmpdir(), 'dns-site-'));
after(() => rmSync(room, { recursive: true, force: true }));
const id = (n) => `${n.toString(16).padStart(64, '0')}i0`;
const go = async (...args) => {
  const said = [];
  const code = await run(args, (s) => said.push(s));
  return { code, said: said.join('\n') };
};

describe('site tool', () => {
  it('takes a new folder to a record on a name, then a one-page edit to a small one', async () => {
    const site = join(room, 'mine');
    assert.equal((await go('new', site)).code, 0);
    assert.equal((await go('new', site)).code, 1, 'never writes over a folder');
    assert.deepEqual(filesOf(site).map((f) => f.path), ['/', '/404.html', '/about.html', '/style.css']);
    assert.deepEqual(warningsFor(filesOf(site)), []);
    assert.match((await go('build', site, 'jon.doge')).said, /not inscribed yet: index.html/);
    let n = 1;
    for (const f of ['index.html', '404.html', 'about.html', 'style.css']) assert.equal((await go('add', site, f, id(n++))).code, 0);
    assert.equal((await go('build', site, 'Jon.doge')).code, 0);
    const first = readFileSync(`${site}-record.json`, 'utf8');
    assert.deepEqual(check(first), []);
    assert.deepEqual(JSON.parse(first), { p: 'dns', op: 'config', name: 'jon.doge', map: { '/': id(1), '/404.html': id(2), '/about.html': id(3), '/style.css': id(4) } });
    assert.equal((await go('live', site, id(100))).code, 0);

    writeFileSync(join(site, 'about.html'), '<h1>New</h1>');
    assert.match((await go('status', site)).said, /changed {3}about\.html/);
    await go('add', site, 'about.html', id(9));
    await go('build', site, 'jon.doge');
    const second = readFileSync(`${site}-record.json`, 'utf8');
    assert.deepEqual(JSON.parse(second).map, { '/about.html': id(9), '/*': id(100) });
    // Read back the way a browser reads it.
    const content = async (at) => (at === id(100) ? first : null);
    assert.equal(await findFile(parseSiteMap(second), '/about', content), id(9));
    assert.equal(await findFile(parseSiteMap(second), '/', content), id(1));

    // A page that is gone has to go, so the whole map is written again.
    unlinkSync(join(site, '404.html'));
    await go('build', site, 'jon.doge');
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(`${site}-record.json`, 'utf8')).map), ['/', '/about.html', '/style.css']);
  });

  it('gives a big site a map of its own, then a small record', () => {
    const map = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i ? `/${i}.html` : '/', id(i + 1)]));
    const first = plan('big.doge', map, null);
    assert.deepEqual(first, { mapFile: { map }, full: true });
    assert.deepEqual(plan('big.doge', map, { id: id(99), map }).record, { p: 'dns', op: 'config', name: 'big.doge', site: id(99) });
    assert.deepEqual(plan('big.doge', { ...map, '/': id(7) }, { id: id(99), map }).record.map, { '/': id(7), '/*': id(99) });
  });

  it('says what is wrong with a record in plain words', () => {
    const good = { p: 'dns', op: 'config', name: 'jon.doge', map: { '/': id(1) } };
    const wrong = (v) => check(JSON.stringify({ ...good, ...v })).join('\n');
    assert.equal(wrong({}), '');
    assert.match(wrong({ p: 'config' }), /has to be "dns"/);
    assert.match(wrong({ op: undefined }), /missing/);
    assert.match(wrong({ map: { about: id(1) } }), /starts with \//);
    assert.match(wrong({ map: { '/': 'abc' } }), /not an inscription id/);
    assert.match(wrong({ note: 'x'.repeat(1300) }), /one transaction/);
    assert.match(check('{')[0], /not JSON/);
  });

  it('warns about what works on a web host and not on a name', () => {
    const page = (html) => [{ path: '/', bytes: Buffer.from(html) }];
    assert.match(warningsFor(page('<img src="/pic.png">'))[0], /starts with a slash/);
    assert.match(warningsFor(page('<script src="https://cdn.example/x.js"></script>'))[0], /another website/);
    assert.match(warningsFor(page('<link rel="stylesheet" href="https://fonts.example/x.css">'))[0], /another website/);
    assert.deepEqual(warningsFor(page('<a href="https://example.com">x</a><a href="about">y</a><img src="/content/1">')), []);
  });

  it('keeps keys at home, and says nothing about files that only look like it', async () => {
    const site = join(room, 'keys');
    await go('new', site);
    writeFileSync(join(site, 'notes.txt'), '-----BEGIN PRIVATE KEY-----\nabc');
    const { code, said } = await go('status', site);
    assert.equal(code, 1);
    assert.match(said, /notes\.txt: it has a private key in it/);
    const file = (path, text) => privateReason({ path, bytes: Buffer.from(text) });
    // The most famous example key there is: the number 1.
    assert.match(file('/a.js', 'k="5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf"'), /wallet’s private key/);
    assert.equal(file('/a.js', 'k="5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDg"'), null);
    assert.match(file('/id_rsa', 'x'), /usually hold keys/);
    assert.equal(file('/about.html', '<p>Never share your private key or password.</p>'), null);
  });

  it('previews by the same rules a browser follows', async () => {
    const site = join(room, 'look');
    await go('new', site);
    const { server, url } = await preview(site, 0);
    try {
      const get = async (path) => {
        const r = await fetch(new URL(path, url));
        return [r.status, await r.text()];
      };
      assert.equal((await get('about'))[0], 200);
      const [code, page] = await get('nope');
      assert.equal(code, 404);
      assert.match(page, /Much lost/);
      assert.match((await get('/about'))[1], /outside your site/);
      assert.equal((await get('.dns-site.json'))[0], 404);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
