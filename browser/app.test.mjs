// Run: node --test browser/app.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { makeReader, openAddress, parseAddress } from './app.mjs';
import { lookKey, readInscription, readTx } from '../reference/verify.mjs';
import { pack } from './build.mjs';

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

  it('does not call a site proved when the signed record names another one', async () => {
    const got = await open('wizard.dog', world({ content: picture, index: { 'one.example': { records: { site: record.inscription_id } } } }));
    assert.deepEqual(verdicts(got), [true, true, null]);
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

  it('reads what people type', () => {
    assert.deepEqual(parseAddress(' Wizard.dog/about%20us?x#y '), { name: 'wizard.dog', path: '/about us' });
    assert.deepEqual(parseAddress('https://jon.doge'), { name: 'jon.doge', path: '/' });
    assert.equal(parseAddress('hello'), null);
  });

  it('packs into one file that loads nothing, and the copy in the repo is up to date', () => {
    const html = pack();
    assert.ok(!/<(script|link|img)[^>]+(src|href)=/i.test(html.slice(0, html.indexOf('<script type="module">'))));
    const code = html.slice(html.indexOf('<script type="module">') + 22, html.lastIndexOf('</script>'));
    execFileSync(process.execPath, ['--check', '--input-type=module', '-'], { input: code });
    assert.equal(readFileSync(new URL('./doge-browser.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), html);
  });
});
