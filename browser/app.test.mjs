// Run: node --test browser/app.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { NEWS, addressText, boxed, fits, followLink, goodAddon, localSite, makeReader, olderSites, openAddress, openWith, parseAddress, provePayTo, readNews, withIndex } from './app.mjs';
import { qrCode } from './qr.mjs';
import { lookKey, readInscription, readTx } from '../reference/verify.mjs';
import { pack } from './build.mjs';
import { commitTo, keyOf, pay, reveal } from '../regtest/build.mjs';

const { record, txs } = JSON.parse(readFileSync(new URL('./fixtures/wizard.dog.json', import.meta.url), 'utf8'));
const SOURCES = { index: ['https://one.example/name/{name}'], tx: ['https://bad.example/{txid}', 'https://tx.example/{txid}'], next: ['https://next.example/{txid}'], content: ['https://files.example/{id}'] };
const claim = record.inscription_id.slice(0, 64);
/** The picture is spread over several transactions. Its first bytes come from the first one. */
const picture = readInscription(readTx(txs[record.records.site.slice(0, 64)])).body;

/** A file spread over one transaction per piece, each spending the one before, as inscribers do it. */
function bigFile(pieces) {
  const hex = (s) => Buffer.from(s).toString('hex');
  const push = (h) => (h.length / 2).toString(16).padStart(2, '0') + h;
  const small = (n) => (n ? (0x50 + n).toString(16) : '00');
  let prev = '11'.repeat(32);
  return pieces.map((piece, i) => {
    const head = i ? '' : push(hex('ord')) + small(pieces.length) + push(hex('text/plain'));
    const script = head + small(pieces.length - 1 - i) + push(hex(piece));
    const raw = `0100000001${prev}00000000${push(script)}ffffffff01a086010000000000026a0000000000`;
    const { id } = readTx(raw);
    prev = id.match(/../g).reverse().join('');
    return { id, hex: raw };
  });
}

/** One letter per transaction. */
function longFile(n) {
  const num = (v) => (v > 16 ? (v < 128 ? `01${v.toString(16).padStart(2, '0')}` : `02${(v & 255).toString(16).padStart(2, '0')}${(v >> 8).toString(16).padStart(2, '0')}`) : v ? (0x50 + v).toString(16) : '00');
  const le = (v) => v.toString(16).padStart(4, '0').match(/../g).reverse().join('');
  let prev = '11'.repeat(32);
  return Array.from({ length: n }, (_, i) => {
    const script = `${i ? '' : `036f7264${num(n)}0a${Buffer.from('text/plain').toString('hex')}`}${num(n - 1 - i)}0178`;
    const raw = `0100000001${prev}00000000${script.length / 2 < 253 ? (script.length / 2).toString(16).padStart(2, '0') : `fd${le(script.length / 2)}`}${script}ffffffff01a086010000000000026a0000000000`;
    const { id } = readTx(raw);
    prev = id.match(/../g).reverse().join('');
    return { id, hex: raw };
  });
}

/** Answers like the real services do. `lie` changes what one of them says. */
function world({ index = {}, tx = {}, content } = {}) {
  return async (url) => {
    const last = url.split('/').pop();
    if (url.includes('/name/')) {
      const { host } = new URL(url);
      const say = host in index ? index[host] : {};
      return last === 'wizard.dog' && say !== null ? Response.json({ ...record, ...say }) : new Response('', { status: 404 });
    }
    if (url.startsWith('https://bad.example')) return Response.json({ hex: txs[claim] });
    if (url.startsWith('https://tx.example')) return (tx[last] ?? txs[last]) ? Response.json({ hex: tx[last] ?? txs[last] }) : new Response('', { status: 404 });
    return content ? new Response(content, { headers: { 'content-type': 'image/png' } }) : new Response('', { status: 502 });
  };
}
/** `pay.jon.doge` as its parent's holder really signed it, on a chain and in an index of one. */
function withSubname(records, { signer = keyOf(7), committed = true, say = {}, twins = [] } = {}) {
  const key = keyOf(7);
  const out = (value) => ({ value, script: key.script });
  const inscribe = (body, by, options) => {
    const made = commitTo(body, by, options);
    const commit = pay([{ txid: '22'.repeat(32), vout: 0, key }], [{ value: 200_000n, script: made.script }]);
    return [commit, reveal(made, { txid: commit.txid, vout: 0 }, [out(100_000n)])];
  };
  const claimed = inscribe('jon.doge', key);
  const set = inscribe(JSON.stringify({ p: 'dns', op: 'config', name: 'pay.jon.doge', ...records }), signer, { committed });
  const held = Object.fromEntries([...claimed, ...set].map((t) => [t.txid, t.hex]));
  const names = {
    'jon.doge': { name: 'jon.doge', inscription_id: `${claimed[1].txid}i0`, owner: key.address, satpoint: `${claimed[1].txid}:0:0`, records: { address: 'DTheHoldersOther' }, twins },
    'pay.jon.doge': { name: 'pay.jon.doge', parent: 'jon.doge', subname: true, owner: null, inscription_id: null, config_inscription_id: `${set[1].txid}i0`, config_height: 6_550_001, records, ...say },
  };
  return {
    holder: key.address,
    ask: async (url) => {
      const last = decodeURIComponent(url.split('/').pop());
      const got = url.includes('/name/') ? names[last] : held[last] && { hex: held[last] };
      return got ? Response.json(got) : new Response('', { status: 404 });
    },
  };
}
const HIS = keyOf(11).address;

/** A record that a test key really signed, for a name that key holds. */
function signedLink(url, site) {
  const key = keyOf(7);
  const made = commitTo(JSON.stringify({ p: 'dns', op: 'config', name: 'wizard.dog', url, site }), key);
  const commit = pay([{ txid: '22'.repeat(32), vout: 0, key }], [{ value: 200_000n, script: made.script }]);
  const set = reveal(made, { txid: commit.txid, vout: 0 }, [{ value: 100_000n, script: key.script }]);
  return {
    tx: { [commit.txid]: commit.hex, [set.txid]: set.hex },
    say: { owner: key.address, satpoint: `${set.txid}:0:0`, config_inscription_id: `${set.txid}i0`, records: { url, site } },
  };
}
const open = (typed, w, sources = SOURCES, choose = 0) => openAddress(parseAddress(typed), makeReader(sources, w), choose);
const verdicts = (r) => r.proofs.flatMap((p) => p.lines.map((l) => l.ok));

describe('the Doge browser', () => {
  it('opens wizard.dog and proves the claim, the holder and the site record', async () => {
    const got = await open('wizard.dog', world({ content: picture }));
    assert.deepEqual([got.kind, got.id, got.wrong], ['page', record.records.site, false]);
    assert.deepEqual(verdicts(got), [true, true, true]);
  });

  it('skips a host that sends the wrong transaction', async () => {
    const tx = await makeReader(SOURCES, world()).tx(record.config_inscription_id.slice(0, 64));
    assert.equal(tx.id, record.config_inscription_id.slice(0, 64));
  });

  it('stops when the index names another holder', async () => {
    const got = await open('wizard.dog', world({ content: picture, index: { 'one.example': { owner: 'D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn' } } }));
    assert.equal(got.wrong, true);
  });

  it('stops when the index passes off another file as the claim', async () => {
    const got = await open('wizard.dog', world({ content: picture, index: { 'one.example': { inscription_id: record.config_inscription_id } } }));
    assert.equal(got.wrong, true);
  });

  it('says so when another name looks the same, and does not repeat names that look different', async () => {
    const plain = 'wizard.dog';
    const quiet = await open(plain, world({ content: picture, index: { 'one.example': { twins: ['lizard.dog'] } } }));
    assert.deepEqual(quiet.twins, []);
    const heart = '\u2764\ufe0f.doge';
    const asked = [];
    const index = async (url) => {
      const name = decodeURIComponent(url.split('/').pop());
      asked.push(name);
      return name === '\u2764.doge' ? Response.json({ ...record, name, records: {} }) : new Response('', { status: 404 });
    };
    const got = await open(heart, index);
    assert.equal(got.kind, 'unregistered');
    assert.deepEqual(got.twins, [lookKey(heart)]);
    assert.deepEqual(asked, [heart, '\u2764.doge']);
  });

  it('changes the case of ASCII letters only', () => {
    assert.equal(parseAddress('\u00d0OGE.Doge/About').name, '\u00d0oge.doge');
  });

  it('stops when the index tells another site or link than the signed record', async () => {
    const got = await open('wizard.dog', world({ content: picture, index: { 'one.example': { records: { site: record.inscription_id } } } }));
    assert.deepEqual(verdicts(got), [true, true, false]);
    const link = signedLink('https://example.com/shop');
    const told = async (url) => (await open('wizard.dog', world({ content: picture, tx: link.tx, index: { 'one.example': { ...link.say, records: { url } } } })));
    assert.deepEqual([(await told('https://example.com/shop')).wrong, (await told('https://example.com/shop')).kind], [false, 'link']);
    assert.equal((await told('https://evil.example/')).wrong, true);
  });

  it('opens the site of a name that also has a website, and offers the website', async () => {
    const both = signedLink('https://example.com/shop', record.records.site);
    const got = await open('wizard.dog', world({ content: picture, tx: both.tx, index: { 'one.example': both.say } }));
    assert.deepEqual([got.kind, got.id, got.website, got.wrong], ['page', record.records.site, 'https://example.com/shop', false]);
    assert.ok(got.proofs[0].lines.some((l) => l.link && l.ok));
    const evil = await open('wizard.dog', world({ content: picture, tx: both.tx, index: { 'one.example': { ...both.say, records: { ...both.say.records, url: 'https://evil.example/' } } } }));
    assert.equal(evil.wrong, true);
    // An older record set the link: the site is still proved, and the link is only what the index says.
    const old = await open('wizard.dog', world({ content: picture, index: { 'one.example': { records: { ...record.records, url: 'https://example.com/' } } } }));
    assert.deepEqual([old.kind, old.website, old.wrong, old.proofs[0].lines.some((l) => l.link)], ['page', 'https://example.com/', false, false]);
    assert.deepEqual(verdicts(old), [true, true, true]);
  });

  it('asks the visitor when two indexes disagree', async () => {
    const sources = { ...SOURCES, index: ['https://one.example/name/{name}', 'https://two.example/name/{name}'] };
    const w = world({ content: picture, index: { 'two.example': null } });
    assert.equal((await open('wizard.dog', w, sources)).kind, 'disagree');
    assert.equal((await open('wizard.dog', w, sources, 1)).kind, 'page');
    assert.equal((await open('wizard.dog', world({ content: picture }), sources)).kind, 'page');
  });

  it('checks the start of a big file, and refuses a host that sends another one', async () => {
    assert.equal((await makeReader(SOURCES, world({ content: picture })).file(record.records.site)).checked, 'start');
    await assert.rejects(makeReader(SOURCES, world({ content: 'not that picture' })).file(record.records.site), /Nobody asked/);
  });

  it('follows a big file to its end, and catches one changed byte near it', async () => {
    const chain = bigFile(['Such', ' long', ' file']);
    const whole = new TextEncoder().encode('Such long file');
    const id = `${chain[0].id}i0`;
    const serve = (bytes, next) => makeReader(SOURCES, async (url) => {
      const at = chain.findIndex((c) => url.endsWith(c.id));
      if (url.startsWith('https://files.example')) return new Response(bytes, { headers: { 'content-type': 'text/plain' } });
      if (at < 0 || url.startsWith('https://bad.example')) return new Response('', { status: 404 });
      return Response.json(url.startsWith('https://next.example') ? next(at) : { hex: chain[at].hex });
    });
    const list = () => ({ txids: chain.map((c) => c.id) });
    const step = (at) => ({ spent: true, txid: chain[at + 1]?.id });
    const explorer = (at) => ({ outputs: [{ spent_by: chain[at + 1]?.id }] });
    for (const next of [list, step, explorer]) assert.equal(await serve(whole, next).proveWhole(id), true);
    const changed = Uint8Array.from(whole);
    changed[changed.length - 1] ^= 1;
    assert.equal(await serve(changed, list).proveWhole(id), false);
    assert.equal(await serve(whole.subarray(0, -1), list).proveWhole(id), false);
    // An index that skips a part, or names a stranger, proves nothing.
    await assert.rejects(serve(whole, () => ({ txids: [chain[0].id, chain[2].id] })).proveWhole(id), /could not be followed/);
  });

  it('says when nobody holds a name', async () => {
    assert.equal((await open('nobody-has-this.doge', world())).kind, 'unregistered');
  });

  it('puts a big file together from the chain when no host has it', async () => {
    const chain = bigFile(['Such', ' long', ' file']);
    const reader = makeReader(SOURCES, async (url) => {
      const at = chain.findIndex((c) => url.endsWith(c.id));
      if (at < 0 || url.startsWith('https://files.example')) return new Response('', { status: 404 });
      return Response.json(url.startsWith('https://next.example') ? { txids: chain.map((c) => c.id) } : { hex: chain[at].hex });
    });
    const file = await reader.file(`${chain[0].id}i0`);
    assert.deepEqual([new TextDecoder().decode(file.bytes), file.checked], ['Such long file', 'all']);
  });

  it('keeps transactions between visits, and does not trust what it kept', async () => {
    const [{ id, hex }] = bigFile(['Wow']);
    const kept = new Map();
    const shelf = { get: async (k) => kept.get(k), put: (k, v) => kept.set(k, v) };
    const online = async (url) => (url.endsWith(id) ? Response.json({ hex }) : new Response('', { status: 404 }));
    const offline = async () => { throw new Error('offline'); };
    await makeReader(SOURCES, online, shelf).tx(id);
    assert.equal((await makeReader(SOURCES, offline, shelf).file(`${id}i0`)).checked, 'all');
    kept.set(id, bigFile(['Not'])[0].hex);
    await assert.rejects(makeReader(SOURCES, offline, shelf).tx(id), /Nobody asked/);
  });

  it('does not wait for a storage that never answers', async () => {
    const [{ id, hex }] = bigFile(['Wow']);
    const stuck = { get: () => new Promise(() => {}), put() {} };
    assert.equal((await makeReader(SOURCES, async () => Response.json({ hex }), stuck).tx(id)).id, id);
  });

  it('follows a file of hundreds of parts when an index lists them', async () => {
    const chain = longFile(300);
    const id = `${chain[0].id}i0`;
    const reader = makeReader(SOURCES, async (url) => {
      const c = chain.find((x) => url.endsWith(x.id));
      if (url.startsWith('https://files.example')) return new Response('x'.repeat(300), { headers: { 'content-type': 'text/plain' } });
      return Response.json(url.startsWith('https://next.example') ? { txids: chain.map((x) => x.id) } : { hex: c.hex });
    });
    assert.equal(await reader.proveWhole(id), true);
  });

  it('asks again when the connection drops', async () => {
    let times = 0;
    const flaky = async (url) => {
      if (url.includes('/name/') && !times++) throw new TypeError('Failed to fetch');
      return world({ content: picture })(url);
    };
    assert.equal((await open('wizard.dog', flaky)).kind, 'page');
  });

  it('opens a name it saw before without a connection, and says how old that is', async () => {
    const box = new Map();
    const shelf = { get: async (k) => box.get(k), put: (k, v) => void box.set(k, structuredClone(v)) };
    await openAddress(parseAddress('wizard.dog'), makeReader(SOURCES, world({ content: picture }), shelf));
    const off = await openAddress(parseAddress('wizard.dog'), makeReader(SOURCES, async () => { throw new TypeError('offline'); }, shelf)).catch((e) => e);
    // The picture was never read to its end, so only the name is here.
    assert.match(off.message ?? '', /Nobody asked has the file/);
    const [said] = await makeReader(SOURCES, async () => { throw new TypeError('offline'); }, shelf).answers('wizard.dog');
    assert.equal(said.record.claim, record.inscription_id);
    assert.ok(Date.now() - said.old < 60_000);
  });

  it('opens a site map by its id, and refuses one that a host changed near its end', async () => {
    const [page, other] = [bigFile(['<p>one'])[0], bigFile(['<p>two'])[0]];
    const map = JSON.stringify({ map: { '/': `${page.id}i0`, '/b': `${page.id}i0` } });
    const chain = bigFile([map.slice(0, 40), map.slice(40, 110), map.slice(110)]);
    const id = `${chain[0].id}i0`;
    const all = [page, other, ...chain];
    const reader = (text) => makeReader(SOURCES, async (url) => {
      if (url.startsWith('https://files.example')) return new Response(text, { headers: { 'content-type': 'text/plain' } });
      if (url.startsWith('https://next.example')) return Response.json({ txids: chain.map((c) => c.id) });
      const c = all.find((x) => url.endsWith(x.id));
      return c ? Response.json({ hex: c.hex }) : new Response('', { status: 404 });
    });
    const go = (path, text = map) => openAddress(parseAddress(`${id}${path}`), reader(text));
    assert.deepEqual(await go('/b').then((r) => [r.kind, r.id, r.site, r.maps]), ['page', `${page.id}i0`, id, [id]]);
    assert.equal((await go('/none')).kind, 'not-found');
    await assert.rejects(go('/b', map.replace(new RegExp(`${page.id}(?=i0"}})`), other.id)), /does not match the chain/);
  });

  it('lists the sites a name had, newest first', async () => {
    const config = record.config_inscription_id;
    const events = [{ type: 'register', inscriptionId: record.inscription_id, height: 1 }, { type: 'config', inscriptionId: config, height: 2, timestamp: 5 }, { type: 'config', inscriptionId: 'junk' }];
    const reader = makeReader(SOURCES, async (url) => (url.endsWith('/history') ? Response.json({ events }) : world({ content: picture })(url)));
    assert.deepEqual(await olderSites('wizard.dog', reader), [{ site: record.records.site, height: 2, at: 5000 }]);
  });

  it('opens a file with the add-on that is for it', () => {
    const id = `${'c'.repeat(64)}i0`;
    const a = goodAddon({ id, title: 'M', opens: ['model/*', 'text/html', '*/*;x'] });
    assert.deepEqual([fits(a, 'model/gltf-binary'), fits(a, 'text/html;charset=utf-8'), fits(a, 'image/png')], [true, true, false]);
    assert.equal(goodAddon({ id: 'https://x', opens: ['a/b'] }), null);
    assert.deepEqual(parseAddress(openWith(a, id)), { id, path: '/', tail: `?open=/content/${id}` });
  });

  it('opens an inscription by its id without asking who holds anything', async () => {
    const [{ id, hex }] = bigFile(['Wow']);
    const asked = [];
    const got = await open(`${id.toUpperCase()}i0`, async (url) => (asked.push(url), Response.json({ hex })));
    assert.deepEqual([got.kind, got.id, got.wrong, asked.filter((u) => u.includes('/name/'))], ['page', `${id}i0`, false, []]);
  });

  it('opens an @handle, and stops when the claim is for another one', async () => {
    const claimOf = (text) => bigFile([text])[0];
    const holder = 'D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn';
    const at = (text, handle = '@such') => {
      const c = claimOf(text);
      const sources = { ...SOURCES, handle: ['https://hand.example/{name}'] };
      const say = { record: { handle, inscriptionId: `${c.id}i0`, inscription_id: `${c.id}i0`, owner: holder, satpoint: `${c.id}:0:0`, records: { site: null } } };
      return openAddress(parseAddress('@SUCH'), makeReader(sources, async (url) => url.startsWith('https://hand.') ? Response.json(url.endsWith(encodeURIComponent(handle)) ? say : {}) : Response.json({ hex: c.hex })));
    };
    // The coin in these made-up transactions belongs to nobody, so only the first line can be proved.
    assert.equal(verdicts(await at('@such'))[0], true);
    assert.equal(verdicts(await at('{"p":"at","op":"reg","name":"such",}'))[0], true);
    assert.equal(verdicts(await at('{"p":"dns","op":"reg","name":"@such"}'))[0], false);
    assert.equal(verdicts(await at('@much'))[0], false);
  });

  it('does not count a record with the older lock from block 6,550,000 on', async () => {
    const site = async (config_height) => verdicts(await open('wizard.dog', world({ content: picture, index: { 'one.example': { config_height } } }))).at(-1);
    assert.deepEqual([await site(6_549_999), await site(6_550_000)], [true, false]);
  });

  it('says a pay address is proved only when the holder signed every byte of it', async () => {
    const got = await open('wizard.dog', world({ content: picture }));
    const payer = (answer) => {
      const w = world({ content: picture });
      const reader = makeReader({ ...SOURCES, spent: ['https://spent.example/{txid}/{vout}'] }, async (url) => (url.startsWith('https://spent.') ? Response.json(answer) : w(url)));
      return (change) => provePayTo('wizard.dog', { ...got.record, ...change }, reader);
    };
    const pay = payer({ outputs: [{ value: 1 }] });
    assert.equal((await pay({ records: {} })).ok, true);
    // Every signature is still right after a sale. Only the coin shows it.
    const [txid, vout] = got.record.satpoint.split(':');
    for (const moved of [{ outputs: [{ spent_by: 'x' }] }, { spent: true }, { data: { [txid]: { outputs: [{ index: Number(vout), is_spent: true }] } } }]) {
      assert.deepEqual(await payer(moved)({ records: {} }).then((p) => [p.ok, p.address]), [false, '']);
    }
    assert.equal((await payer({ error: 'Limits reached.' })({ records: {} })).ok, null);
    assert.equal((await pay({ records: {}, owner: 'D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn' })).ok, false);
    assert.equal((await pay({ records: { address: 'D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn' } })).ok, null);
  });

  it('opens a subname, and proves it with the coin of its parent', async () => {
    const site = 'https://example.com/';
    const w = withSubname({ url: site, address: HIS });
    const got = await open('Pay.jon.doge', w.ask);
    assert.deepEqual([got.kind, got.url, got.record.parent, got.record.owner, got.wrong], ['link', site, 'jon.doge', w.holder, false]);
    assert.deepEqual(verdicts(got), [true, true, true]);
    assert.match(got.proofs[0].lines[0].text, /claims jon\.doge is real/);
    const paid = await provePayTo('pay.jon.doge', got.record, makeReader(SOURCES, w.ask));
    assert.deepEqual([paid.address, paid.ok], [HIS, null]);
    // Somebody else's record, the older lock, and an index that changes the address.
    for (const bad of [{ signer: keyOf(9) }, { committed: false }]) assert.equal((await open('pay.jon.doge', withSubname({ url: site }, bad).ask)).wrong, true);
    const lie = withSubname({ address: HIS }, { say: { records: { address: w.holder } } });
    const { record: said } = await open('pay.jon.doge', lie.ask);
    const caught = await provePayTo('pay.jon.doge', said, makeReader(SOURCES, lie.ask));
    assert.deepEqual([caught.address, caught.ok], ['', false]);
  });

  it('never pays a subname through its parent, and never calls one free to claim', async () => {
    const w = withSubname({ content: 'gm' });
    const got = await open('pay.jon.doge', w.ask);
    assert.equal(got.kind, 'profile');
    const paid = await provePayTo('pay.jon.doge', got.record, makeReader(SOURCES, w.ask));
    assert.deepEqual([paid.address, paid.ok], ['', false]);
    for (const [name, parent] of [['shop.jon.doge', 'jon.doge'], ['pay.nobody.doge', 'nobody.doge'], ['a.b.jon.doge', 'jon.doge']]) {
      const none = await open(name, w.ask);
      assert.deepEqual([none.kind, none.parent], ['no-subname', parent]);
    }
  });

  it('warns of the twin of a parent', async () => {
    const got = await open('pay.jon.doge', withSubname({ content: 'gm' }, { twins: ['jon\uFE0F.doge', 'else.doge'] }).ask);
    assert.deepEqual(got.twins, ['jon\uFE0F.doge']);
  });

  it('takes news only from the holder it knows, and only when all of it is proved', async () => {
    const addon = { title: 'Models', id: `${'b'.repeat(64)}i0`, opens: ['model/*', 'x'] };
    const news = { version: 2, browser: `${'a'.repeat(64)}i0`, places: [{ open: 'Wizard.dog', title: 'T' }, { open: 'javascript:alert(1)' }, null],
      offers: [addon, { title: 'Find', search: 'find.doge/?q={words}' }, { title: 'Bad', search: 'javascript:{words}', id: 'x', opens: ['a/b'] }, { title: 'Second', index: 'https://two.example/{name}', handle: 'http://two.example/{name}', tx: "https://x/{txid}'; script-src *" }, { title: 'No hole', index: 'https://x/' }, null] };
    const said = (change = {}, checked = 'all') => readNews(
      { file: async () => ({ checked, bytes: new TextEncoder().encode(JSON.stringify(news)) }) },
      async () => ({ kind: 'page', id: 'x', name: 'wizard.dog', from: 'wizard.dog', wrong: false, record: { owner: NEWS.from }, proofs: [{ lines: [{ ok: true }] }], ...change }),
    );
    assert.deepEqual(await said(), { version: 2, browser: news.browser, places: [{ to: 'wizard.dog', title: 'T', about: '' }], offers: [{ title: 'Models', about: '', addon: { ...addon, opens: ['model/*'] } }, { title: 'Find', about: '', search: 'find.doge/?q={words}' }, { title: 'Second', about: '', index: 'https://two.example/{name}' }] });
    assert.equal(await said({ record: { owner: 'D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn' } }), null);
    assert.equal(await said({ proofs: [{ lines: [{ ok: true }, { ok: null }] }] }), null);
    assert.equal(await said({}, 'start'), null);
    assert.equal(await readNews(makeReader(SOURCES, world({ content: picture }))), null);
  });

  it('adds a suggested index behind the ones that are there', () => {
    const offer = { title: 'x', index: 'https://two.example/{name}', tx: SOURCES.tx[0] };
    const next = withIndex(SOURCES, offer);
    assert.deepEqual(next, { ...SOURCES, index: [...SOURCES.index, offer.index] });
    assert.deepEqual(withIndex(next, offer), next);
  });

  it('reads what people type', () => {
    const id = `${'ab'.repeat(32)}i0`;
    assert.deepEqual(parseAddress(' Wizard.dog/about%20us?x#y '), { name: 'wizard.dog', path: '/about us', tail: '?x#y' });
    assert.deepEqual(parseAddress('doge://jon.doge'), { name: 'jon.doge', path: '/' });
    assert.deepEqual(parseAddress('@Jon'), { name: '@jon', path: '/' });
    assert.deepEqual(parseAddress(id), { id, path: '/' });
    for (const no of ['hello', '', 'a.', '.a', '@', 'ab'.repeat(32)]) assert.equal(parseAddress(no), null, no);
    for (const same of ['jon.doge', 'jon.doge/a?b#c', '@jon/x', `${id}?a`, `${id}/a/b?c`]) assert.equal(addressText(parseAddress(same)), same);
  });

  it('follows links inside a site, to other names, and out to the web', () => {
    const id = `${'ab'.repeat(32)}i0`;
    const from = { name: 'jon.doge', path: '/blog/one' };
    const go = (ref) => followLink(ref, from);
    assert.deepEqual(go('two'), { to: 'jon.doge/blog/two' });
    assert.deepEqual(go('../'), { to: 'jon.doge' });
    assert.deepEqual(go('/a?b=1#c'), { to: 'jon.doge/a?b=1#c' });
    assert.deepEqual(go('doge://wizard.dog/x'), { to: 'wizard.dog/x' });
    assert.deepEqual(go('DOGE://@jon'), { to: '@jon' });
    assert.deepEqual(go(`/content/${id}`), { to: id });
    assert.deepEqual(go(`https://doginals.lol/content/${id}`), { to: id });
    assert.deepEqual(go('https://example.com/a'), { out: 'https://example.com/a' });
    assert.deepEqual(go('//example.com'), { out: 'https://example.com' });
    for (const no of ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/x', 'blob:x', 'doge://nothing']) assert.equal(go(no), null, no);
  });

  it('passes on only chain questions from a page', async () => {
    const asked = [];
    const { more } = makeReader({ ...SOURCES, live: ['https://live.example{path}'] }, async (url) => (asked.push(url), Response.json(1)));
    assert.equal((await more('/r/blockheight')).status, 200);
    for (const no of ['/r/../api/x', '/r/a?b=typed', '/api/x', '/r/a/%2e%2e/b']) assert.equal((await more(no)).status, 404, no);
    assert.deepEqual(asked, ['https://live.example/r/blockheight']);
  });

  it('shows a folder from a disk by the rules a site has', async () => {
    const files = ['site/index.html', 'site/about.html', 'site/a/b.css'].map((path) => ({ path, bytes: new TextEncoder().encode(path) }));
    const site = localSite(files, makeReader(SOURCES, world()));
    const at = async (path) => {
      const id = await site.fileAt(path);
      return id && (await site.reader.file(id));
    };
    assert.equal((await at('/')).type, 'text/html;charset=utf-8');
    assert.equal(new TextDecoder().decode((await at('/about')).bytes), 'site/about.html');
    assert.equal((await at('/a/b.css')).type, 'text/css');
    assert.equal(await at('/nope'), null);
    const one = localSite([{ path: 'cat.png', bytes: new Uint8Array(1) }], makeReader(SOURCES, world()));
    assert.equal((await one.reader.file(await one.fileAt('/'))).type, 'image/png');
  });

  it('keeps a saved page in its box', () => {
    const page = boxed('<p title="a">&amp;</p>"></iframe><script>out()</script>', 'x"><script>out()</script>');
    assert.equal(page.match(/<script/g), null);
    assert.equal(page.match(/<iframe [^>]*>/g).length, 1);
    assert.ok(page.includes(' sandbox="allow-scripts allow-forms allow-modals" ') && !page.includes('allow-same-origin'));
  });

  it('draws the QR code a phone expects', () => {
    // The same squares as the qrcode.react library draws for these texts (47 texts compared when this was written).
    const print = (text) => createHash('sha256').update(JSON.stringify(qrCode(text))).digest('hex').slice(0, 16);
    assert.deepEqual([21, 57], [qrCode('a').length, qrCode('q'.repeat(213)).length]);
    assert.deepEqual(['a', 'dogecoin:D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn'].map(print), ['ad5d91aeb99cd989', 'e35613d736bb405a']);
    assert.throws(() => qrCode('q'.repeat(214)), /too long/);
  });

  it('packs into one file that loads nothing, and the copy in the repo is up to date', () => {
    const html = pack();
    assert.ok(!/<(script|link|img)[^>]+(src|href)=/i.test(html.slice(0, html.indexOf('<script type="module">'))));
    const code = html.slice(html.indexOf('<script type="module">') + 22, html.lastIndexOf('</script>'));
    execFileSync(process.execPath, ['--check', '--input-type=module', '-'], { input: code });
    assert.equal(readFileSync(new URL('./doge-browser.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), html);
  });
});
