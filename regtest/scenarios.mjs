/**
 * What somebody could try, and what has to happen (spec §5). Each scenario mines its own transactions on the chain it gets,
 * in the order it needs, and then asks the index. They run on a chain in memory (`reference/replay.test.mjs`) and on two real
 * nodes (`regtest/run.mjs`).
 */
import assert from 'node:assert/strict';
import { commitTo, envelope, keyOf, p2sh, pay, push, reveal, serialize, signInput, swapFile } from './build.mjs';
import { committedLock, readTx, toHex } from '../reference/verify.mjs';

const NAME = 100_000; // koinu in the output that holds a name
const LOCK = 5_000_000; // koinu in a commit: enough for the reveal's fee
let seeds = 100;
const person = () => keyOf(seeds++);
const json = (op, name, more = {}) => JSON.stringify({ p: 'dns', op, name, ...more });
const to = (who, value = NAME) => ({ value, script: who.script });
const at = (tx, vout, key, value = NAME) => ({ txid: tx.txid, vout, key, value });

/** The commit and the reveal of one inscription. `out` is where it goes: its own key, unless it says so. */
function make(c, body, key, { outs = [to(key)], extra, ...options } = {}) {
  const made = commitTo(body, key, options);
  const commit = c.give({ value: LOCK, script: made.script });
  return { made, commit, reveal: reveal(made, { txid: commit.txid, vout: 1 }, outs, { extra, kind: options.kind }) };
}

/** Commit in one block, reveal in the next. */
async function inscribe(c, body, key, options) {
  const x = make(c, body, key, options);
  await c.mine([x.commit]);
  await c.mine([x.reveal]);
  return x.reveal;
}

const outcome = (index, tx) => index.log.find((l) => l.id === `${tx.txid}i0`)?.outcome;

export const scenarios = {
  'a name copied out of the mempool stays with who committed first': async (c) => {
    const [ann, bob] = [person(), person()];
    const a = make(c, 'copied.doge', ann);
    await c.mine([a.commit]);
    const b = make(c, 'copied.doge', bob);
    await c.mine([b.commit, b.reveal]);
    assert.equal((await c.index()).name('copied.doge').owner, bob.address);
    assert.ok(await c.relays(a.reveal));
    await c.mine([a.reveal]);
    let row = (await c.index()).name('copied.doge');
    assert.deepEqual([row.owner, row.status], [ann.address, 'pending']);
    await c.empty(30);
    row = (await c.index()).name('copied.doge');
    assert.deepEqual([row.owner, row.status], [ann.address, 'final']);
  },

  'a commit counts for 30 blocks and not for 31': async (c) => {
    for (const [name, wait, wins] of [['edge-30.doge', 29, true], ['edge-31.doge', 30, false]]) {
      const [ann, bob] = [person(), person()];
      const a = make(c, name, ann);
      const start = await c.mine([a.commit]);
      const b = make(c, name, bob);
      await c.mine([b.commit, b.reveal]);
      await c.empty(wait - 1);
      assert.equal((await c.mine([a.reveal])) - start, wait + 1);
      assert.equal((await c.index()).name(name).owner, (wins ? ann : bob).address);
    }
  },

  'in one block, the first commit wins whatever the order of the reveals': async (c) => {
    const [ann, bob] = [person(), person()];
    const [a, b] = [make(c, 'same-block.doge', ann), make(c, 'same-block.doge', bob)];
    await c.mine([a.commit, b.commit, b.reveal, a.reveal]);
    assert.equal((await c.index()).name('same-block.doge').owner, ann.address);
  },

  'a pending name can be sold and then lost, and a final one cannot': async (c) => {
    const [seller, buyer] = [person(), person()];
    // The seller hides an earlier commit for the same name and reveals it after the sale.
    const hidden = make(c, 'sold-twice.doge', seller);
    await c.mine([hidden.commit]);
    const shown = make(c, 'sold-twice.doge', seller);
    await c.mine([shown.commit, shown.reveal]);
    const sale = pay([at(shown.reveal, 0, seller), at(shown.commit, 0, c.bank, c.purse.value)], [to(buyer), to(c.bank, c.purse.value - 10_000_000n)]);
    c.purse = { ...c.purse, txid: sale.txid, vout: 1, value: c.purse.value - 10_000_000n };
    await c.mine([sale]);
    const before = (await c.index()).name('sold-twice.doge');
    assert.deepEqual([before.owner, before.status], [buyer.address, 'pending']);
    await c.mine([hidden.reveal]);
    assert.equal((await c.index()).name('sold-twice.doge').owner, seller.address);

    // The same trick, but the buyer waited until the index said "final".
    const late = make(c, 'sold-once.doge', seller);
    await c.mine([late.commit]);
    const first = await inscribe(c, 'sold-once.doge', seller);
    await c.empty(31);
    assert.equal((await c.index()).name('sold-once.doge').status, 'final');
    const gift = c.give(to(c.bank, 20_000_000));
    await c.mine([gift, pay([at(first, 0, seller), at(gift, 1, c.bank, 20_000_000)], [to(buyer), to(c.bank)]), late.reveal]);
    assert.equal((await c.index()).name('sold-once.doge').owner, buyer.address);
  },

  'the older lock lets anybody change the file, the committed lock does not': async (c) => {
    const [ann, thief] = [person(), person()];
    await inscribe(c, 'swapped.doge', ann);
    const wanted = json('config', 'swapped.doge', { address: ann.address });
    const evil = json('config', 'swapped.doge', { address: thief.address });

    const old = make(c, wanted, ann, { committed: false });
    const swapped = swapFile(old.reveal.hex, old.made, evil);
    await c.mine([old.commit]);
    assert.ok(await c.relays(swapped), 'the changed file is an ordinary transaction');
    await c.mine([swapped]);
    // Before the block height of §5.8 this really worked. From it, nobody listens to that lock.
    assert.equal((await c.index({ recordsFrom: Infinity })).name('swapped.doge').records.address, thief.address);
    const index = await c.index();
    assert.deepEqual([index.name('swapped.doge').records, outcome(index, swapped)], [{}, 'not-signed']);

    const good = make(c, wanted, ann);
    await c.mine([good.commit]);
    const why = await c.refused([swapFile(good.reveal.hex, good.made, evil)]);
    if (why !== null) assert.match(why, /script-verify-flag-failed.* \/ .*(script-verify|bad-inputs)/);
    await c.mine([good.reveal]);
    assert.equal((await c.index()).name('swapped.doge').records.address, ann.address);
  },

  'a sale pays the seller and the name goes to the buyer, with no records left': async (c) => {
    const [seller, buyer] = [person(), person()];
    const name = await inscribe(c, json('reg', 'for-sale.doge', { address: seller.address }), seller);
    assert.equal((await c.index()).name('for-sale.doge').records.address, seller.address);
    // How marketplaces build it: small coin first, the name at input 1, the money after it.
    const money = c.give(to(buyer), to(buyer, 300_000_000));
    const sale = pay([at(money, 1, buyer), at(name, 0, seller), at(money, 2, buyer, 300_000_000)], [to(buyer), to(buyer), to(seller, 250_000_000)]);
    await c.mine([money, sale]);
    const row = (await c.index()).name('for-sale.doge');
    assert.deepEqual([row.owner, row.records, row.configured, row.coin], [buyer.address, {}, false, `${sale.txid}:1`]);
  },

  'the name follows its koinu, not the number of its input': async (c) => {
    const [seller, buyer, other] = [person(), person(), person()];
    const name = await inscribe(c, 'wrong-place.doge', seller);
    // A coin of another size in front moves the name into the output after it.
    const money = c.give(to(buyer, 3 * NAME), to(buyer, 100_000_000));
    const sale = pay([at(money, 1, buyer, 3 * NAME), at(name, 0, seller), at(money, 2, buyer, 100_000_000)], [to(buyer), to(buyer), to(other, 90_000_000)]);
    await c.mine([money, sale]);
    assert.equal((await c.index()).name('wrong-place.doge').owner, other.address);
  },

  'two names can share a coin, and both can leave it': async (c) => {
    const [ann, bob, eve] = [person(), person(), person()];
    const one = await inscribe(c, 'one.doge', ann);
    const two = await inscribe(c, 'two.doge', ann);
    const money = c.give(to(ann, 50_000_000));
    const together = pay([at(one, 0, ann), at(two, 0, ann), at(money, 1, ann, 50_000_000)], [to(bob, 2 * NAME), to(ann, 40_000_000)]);
    await c.mine([money, together]);
    let index = await c.index();
    assert.deepEqual([index.name('one.doge').owner, index.name('two.doge').owner], [bob.address, bob.address]);
    const more = c.give(to(bob, 50_000_000));
    await c.mine([more, pay([at(together, 0, bob, 2 * NAME), at(more, 1, bob, 50_000_000)], [to(bob), to(eve), to(bob, 40_000_000)])]);
    index = await c.index();
    assert.deepEqual([index.name('one.doge').owner, index.name('two.doge').owner], [bob.address, eve.address]);
  },

  'registered and sold in one block: the records do not come along': async (c) => {
    const [seller, buyer] = [person(), person()];
    const x = make(c, json('reg', 'quick.doge', { address: seller.address }), seller);
    const money = c.give(to(buyer), to(buyer, 100_000_000));
    const sale = pay([at(money, 1, buyer), at(x.reveal, 0, seller), at(money, 2, buyer, 100_000_000)], [to(buyer), to(buyer), to(seller, 90_000_000)]);
    await c.mine([x.commit, x.reveal, money, sale]);
    const row = (await c.index()).name('quick.doge');
    assert.deepEqual([row.owner, row.records], [buyer.address, {}]);
  },

  'a config in the transaction of the sale counts for the buyer and not for the seller': async (c) => {
    const [seller, buyer] = [person(), person()];
    const name = await inscribe(c, 'moving-in.doge', seller);
    const mine = make(c, json('config', 'moving-in.doge', { address: buyer.address }), buyer, { outs: [to(buyer, LOCK), to(buyer)], extra: [at(name, 0, seller)] });
    const fee = c.give(to(buyer, 20_000_000));
    // The commit pays for itself plus the fee: add a coin for it at the end.
    const made = mine.made;
    const whole = reveal(made, { txid: mine.commit.txid, vout: 1 }, [to(buyer, LOCK), to(buyer)], { extra: [at(name, 0, seller), at(fee, 1, buyer, 20_000_000)] });
    await c.mine([mine.commit, fee]);
    await c.mine([whole]);
    let index = await c.index();
    assert.deepEqual([index.name('moving-in.doge').owner, index.name('moving-in.doge').records], [buyer.address, { address: buyer.address }]);

    // The other way round: the holder signs a config and gives the name away in the same transaction.
    const next = person();
    const parting = make(c, json('config', 'moving-in.doge', { address: buyer.address }), buyer);
    const more = c.give(to(buyer, 20_000_000));
    const leave = reveal(parting.made, { txid: parting.commit.txid, vout: 1 }, [to(buyer, LOCK), to(next)], { extra: [at(whole, 1, buyer), at(more, 1, buyer, 20_000_000)] });
    await c.mine([parting.commit, more]);
    await c.mine([leave]);
    index = await c.index();
    assert.deepEqual([index.name('moving-in.doge').owner, index.name('moving-in.doge').records, outcome(index, leave)], [next.address, {}, 'not-holder']);
  },

  'only the key that holds a name writes its records': async (c) => {
    const [ann, eve] = [person(), person()];
    await inscribe(c, json('reg', 'mine.doge', { url: 'https://example.com' }), ann);
    const records = { url: 'https://example.com' };
    const evil = json('config', 'mine.doge', { address: eve.address });
    // Sent to the holder's address, signed by a stranger.
    const gift = await inscribe(c, evil, eve, { outs: [to(ann)] });
    // The holder's wallet was asked to pay an address that is really the stranger's commit.
    const trick = commitTo(evil, eve);
    const coin = c.give(to(ann, 50_000_000));
    const paid = pay([at(coin, 1, ann, 50_000_000)], [{ value: LOCK, script: trick.script }]);
    const tricked = reveal(trick, { txid: paid.txid, vout: 0 }, [to(ann)]);
    // The stranger signs for their own address.
    const own = make(c, evil, eve);
    await c.mine([coin, paid, own.commit]);
    await c.mine([tricked, own.reveal]);
    const index = await c.index();
    assert.deepEqual(index.name('mine.doge').records, records);
    assert.deepEqual([gift, tricked, own.reveal].map((tx) => outcome(index, tx)), ['not-signed', 'not-signed', 'not-holder']);
  },

  'a signature that leaves something open does not count': async (c) => {
    const ann = person();
    await inscribe(c, 'half-signed.doge', ann);
    for (const kind of [0x81, 0x83, 0x02, 0x03]) {
      const tx = await inscribe(c, json('config', 'half-signed.doge', { content: `kind ${kind}` }), ann, { kind });
      const index = await c.index();
      assert.deepEqual([index.name('half-signed.doge').records, outcome(index, tx)], [{}, 'not-signed'], `kind ${kind}`);
    }
  },

  'a key of 65 bytes ranks by its reveal': async (c) => {
    const [ann, bob] = [keyOf(seeds++, { compressed: false }), person()];
    const a = make(c, 'long-key.doge', ann);
    await c.mine([a.commit]);
    const b = make(c, 'long-key.doge', bob);
    await c.mine([b.commit, b.reveal]);
    await c.mine([a.reveal]);
    assert.equal((await c.index()).name('long-key.doge').owner, bob.address);
  },

  'a coin that held another inscription can hold a name': async (c) => {
    const ann = person();
    const old = await inscribe(c, 'gm', ann, { outs: [to(ann, LOCK)] });
    const made = commitTo('reused.doge', ann);
    const more = c.give(to(ann, 50_000_000));
    const commit = pay([at(old, 0, ann, LOCK), at(more, 1, ann, 50_000_000)], [{ value: LOCK, script: made.script }, to(ann, 40_000_000)]);
    await c.mine([more, commit]);
    await c.mine([reveal(made, { txid: commit.txid, vout: 0 }, [to(ann)])]);
    assert.equal((await c.index()).name('reused.doge').owner, ann.address);
  },

  'a burned name stays taken and nobody writes for it': async (c) => {
    const [ann, bob] = [person(), person()];
    const name = await inscribe(c, json('reg', 'burned.doge', { url: 'https://example.com' }), ann);
    const more = c.give(to(ann, 50_000_000));
    // An output that is not an address: only a proof of a sum opens it.
    await c.mine([more, pay([at(name, 0, ann), at(more, 1, ann, 50_000_000)], [{ value: NAME, script: Uint8Array.of(0x6a, 2, 0x67, 0x6d) }, to(ann, 40_000_000)])]);
    const again = await inscribe(c, 'burned.doge', bob);
    const config = await inscribe(c, json('config', 'burned.doge', { address: bob.address }), bob);
    const index = await c.index();
    const row = index.name('burned.doge');
    assert.deepEqual([row.owner, row.records], [null, {}]);
    assert.deepEqual([outcome(index, again), outcome(index, config)], ['missed', 'not-holder']);
  },

  'a name spent as a fee goes to the miner': async (c) => {
    const [ann, miner] = [person(), person()];
    const name = await inscribe(c, 'tip.doge', ann);
    const other = c.give(to(ann, 30_000_000));
    // The coin in front pays the only output, so the name is in the fee.
    const away = pay([at(other, 1, ann, 30_000_000), at(name, 0, ann)], [to(ann, 30_000_000)]);
    await c.mine([other]);
    const fee = c.give(to(ann));
    await c.mine([fee, away], { script: miner.script });
    assert.equal((await c.index()).name('tip.doge').owner, miner.address);
    // A miner who does not claim every fee leaves the last ones to nobody.
    const second = await inscribe(c, 'lost-tip.doge', ann);
    const coin = c.give(to(ann, 30_000_000));
    await c.mine([coin, pay([at(coin, 1, ann, 30_000_000), at(second, 0, ann)], [to(ann, 30_000_000)])], { script: miner.script, claim: (all) => all - 100_000n });
    assert.equal((await c.index()).name('lost-tip.doge').owner, null);
  },

  'an address wears a name until it leaves, and it does not come back by itself': async (c) => {
    const [ann, bob] = [person(), person()];
    const name = await inscribe(c, 'worn.doge', ann);
    await inscribe(c, json('primary', 'worn.doge'), bob);
    await inscribe(c, json('primary', 'worn.doge'), ann);
    let index = await c.index();
    assert.deepEqual([index.primary(ann.address), index.primary(bob.address)], ['worn.doge', undefined]);
    const coins = c.give(to(ann, 20_000_000), to(bob, 20_000_000));
    const go = pay([at(name, 0, ann), at(coins, 1, ann, 20_000_000)], [to(bob), to(ann, 10_000_000)]);
    const back = pay([at(go, 0, bob), at(coins, 2, bob, 20_000_000)], [to(ann), to(bob, 10_000_000)]);
    await c.mine([coins, go, back]);
    index = await c.index();
    assert.deepEqual([index.name('worn.doge').owner, index.primary(ann.address), index.primary(bob.address)], [ann.address, undefined, undefined]);
  },

  'a script address can hold a name and send it on, and has no records': async (c) => {
    const [ann, bob] = [person(), person()];
    const lock = Uint8Array.from([0x51, 33, ...ann.pub, 33, ...bob.pub, 0x52, 0xae]);
    const vault = { address: undefined, script: p2sh(lock) };
    const name = await inscribe(c, json('reg', 'vault.doge', { address: ann.address }), ann, { outs: [to(vault)] });
    let row = (await c.index()).name('vault.doge');
    assert.match(row.owner, /^[9A]/);
    assert.deepEqual(row.records, {});
    const more = c.give(to(ann, 50_000_000));
    const tx = { inputs: [{ txid: name.txid, vout: 0 }, { txid: more.txid, vout: 1 }], outputs: [to(bob), to(ann, 40_000_000)] };
    const scripts = [
      [0, ...push(signInput(tx, 0, lock, ann)), ...push(lock)],
      [...push(signInput(tx, 1, ann.script, ann)), ...push(ann.pub)],
    ];
    scripts.forEach((script, i) => (tx.inputs[i].script = Uint8Array.from(script)));
    await c.mine([more, { hex: toHex(serialize(tx)) }]);
    row = (await c.index()).name('vault.doge');
    assert.equal(row.owner, bob.address);
  },

  'only the holder of a name writes its subnames': async (c) => {
    const [ann, bob] = [person(), person()];
    await inscribe(c, 'jon.doge', ann);
    const early = await inscribe(c, json('config', 'pay.nobody.doge', { address: ann.address }), ann);
    const mine = await inscribe(c, json('config', 'Pay.jon.doge', { address: ann.address }), ann);
    const his = await inscribe(c, json('config', 'pay.jon.doge', { address: bob.address }), bob);
    // Landing at the holder's address is not a signature.
    const gift = await inscribe(c, json('config', 'pay.jon.doge', { address: bob.address }), bob, { outs: [to(ann)] });
    const loose = await inscribe(c, json('config', 'pay.jon.doge', { address: bob.address }), ann, { committed: false });
    const tries = [];
    for (const body of ['pay.jon.doge', json('reg', 'shop.jon.doge', { address: bob.address }), json('primary', 'pay.jon.doge'), json('config', 'a.pay.jon.doge', { content: 'gm' })]) {
      tries.push(await inscribe(c, body, ann));
    }
    await inscribe(c, json('config', 'pay.jon.doge', { content: 'tips' }), ann);
    const index = await c.index();
    assert.deepEqual([early, mine, his, gift, loose].map((tx) => outcome(index, tx)), ['no-such-name', 'applied', 'not-holder', 'not-signed', 'not-signed']);
    for (const tx of tries) assert.equal(outcome(index, tx), undefined);
    assert.deepEqual(index.subname('pay.jon.doge').records, { address: ann.address, content: 'tips' });
    assert.equal(index.subname('shop.jon.doge'), undefined);
    assert.equal(index.name('pay.jon.doge'), undefined);
    assert.deepEqual([index.name('jon.doge').records, index.name('jon.doge').configured], [{}, false]);
  },

  'a sale ends every subname, and clearing one ends that one': async (c) => {
    const [ann, bob] = [person(), person()];
    const name = await inscribe(c, 'club.doge', ann);
    for (const label of ['pay', 'blog', 'constructor']) await inscribe(c, json('config', `${label}.club.doge`, { address: ann.address }), ann);
    await inscribe(c, json('config', 'blog.club.doge', { address: '' }), ann);
    await inscribe(c, json('config', 'never.club.doge', { address: '' }), ann);
    assert.deepEqual(Object.keys((await c.index()).name('club.doge').subnames).sort(), ['constructor', 'pay']);
    // To the same address: nothing changes.
    const fee = c.give(to(ann, 20_000_000), to(ann, 20_000_000), to(bob, 20_000_000));
    const same = pay([at(name, 0, ann), at(fee, 1, ann, 20_000_000)], [to(ann)]);
    await c.mine([fee, same]);
    assert.equal(Object.keys((await c.index()).name('club.doge').subnames).length, 2);
    const sale = pay([at(same, 0, ann), at(fee, 2, ann, 20_000_000)], [to(bob)]);
    await c.mine([sale]);
    assert.deepEqual((await c.index()).name('club.doge').subnames, {});
    const late = await inscribe(c, json('config', 'pay.club.doge', { address: ann.address }), ann);
    await inscribe(c, json('config', 'pay.club.doge', { content: 'new' }), bob);
    // Back to the first holder: the old ones do not come back.
    let index = await c.index();
    assert.equal(outcome(index, late), 'not-holder');
    assert.deepEqual(index.subname('pay.club.doge').records, { content: 'new' });
    await c.mine([pay([at(sale, 0, bob), at(fee, 3, bob, 20_000_000)], [to(ann)])]);
    index = await c.index();
    assert.deepEqual([index.name('club.doge').owner, index.name('club.doge').subnames], [ann.address, {}]);
  },

  'a subname goes when an earlier claim takes the name': async (c) => {
    const [ann, bob] = [person(), person()];
    const a = make(c, 'early.doge', ann);
    await c.mine([a.commit]);
    await inscribe(c, 'early.doge', bob);
    await inscribe(c, json('config', 'pay.early.doge', { address: bob.address }), bob);
    assert.equal((await c.index()).subname('pay.early.doge').records.address, bob.address);
    await c.mine([a.reveal]);
    const row = (await c.index()).name('early.doge');
    assert.deepEqual([row.owner, row.subnames], [ann.address, {}]);
  },

  'a name has at most 100 subnames': async (c) => {
    const ann = person();
    await inscribe(c, 'many.doge', ann);
    const write = async (labels, more) => {
      const all = labels.map((l) => make(c, json('config', `${l}.many.doge`, more), ann));
      await c.mine(all.map((x) => x.commit));
      await c.mine(all.map((x) => x.reveal));
      return all.map((x) => x.reveal);
    };
    await write(Array.from({ length: 100 }, (_, i) => `n${i}`), { content: 'gm' });
    const [over] = await write(['over'], { content: 'gm' });
    // One that is there can still change, and one that goes makes room.
    await write(['n7'], { content: 'wow' });
    let index = await c.index();
    assert.equal(outcome(index, over), 'full');
    assert.deepEqual([index.subname('over.many.doge'), index.subname('n7.many.doge').records], [undefined, { content: 'wow' }]);
    await write(['n8', 'next'], { content: '' });
    await write(['next'], { content: 'gm' });
    index = await c.index();
    assert.deepEqual([Object.keys(index.name('many.doge').subnames).length, index.subname('n8.many.doge')], [100, undefined]);
    assert.ok(index.subname('next.many.doge'));
  },

  'subnames start at their block and do not count from before it': async (c) => {
    const ann = person();
    await inscribe(c, 'start.doge', ann);
    const early = await inscribe(c, json('config', 'pay.start.doge', { content: 'early' }), ann);
    const from = c.height + 2;
    await inscribe(c, json('config', 'blog.start.doge', { content: 'on time' }), ann);
    const index = await c.index({ subnamesFrom: from });
    assert.equal(outcome(index, early), undefined);
    assert.deepEqual(Object.keys(index.name('start.doge').subnames), ['blog']);
  },

  'a claim of work must be met': async (c) => {
    const [ann, bob] = [person(), person()];
    const body = json('reg', 'worked.doge', { bitworkr: '0' });
    const made = commitTo(body, bob);
    const commit = c.give({ value: LOCK, script: made.script });
    // Every signature is another transaction id, so sign until one fits.
    const mint = (what, coin, who, fits) => {
      for (;;) {
        const tx = reveal(what, { txid: coin.txid, vout: 1 }, [to(who)]);
        if (tx.txid.startsWith('0') === fits) return tx;
      }
    };
    await c.mine([commit, mint(made, commit, bob, false)]);
    assert.equal((await c.index()).name('worked.doge'), undefined);
    const again = commitTo(body, ann);
    const paid = c.give({ value: LOCK, script: again.script });
    await c.mine([paid, mint(again, paid, ann, true)]);
    assert.equal((await c.index()).name('worked.doge').owner, ann.address);
  },

  'a long push, a page and a later input hold no name': async (c) => {
    const ann = person();
    // One piece of 300 bytes needs OP_PUSHDATA2, which the original reader measures wrong.
    const long = `long-push.doge ${'x'.repeat(290)}`;
    const data = [...envelope('').slice(0, 4), new TextEncoder().encode(long)];
    const lock = committedLock(ann.pub, data);
    const commit = c.give({ value: LOCK, script: p2sh(lock) });
    const whole = reveal({ data, lock, key: ann }, { txid: commit.txid, vout: 1 }, [to(ann)]);
    assert.ok(readTx(whole.hex).inputs[0].script.includes(0x4d));
    await c.mine([commit, whole]);
    await inscribe(c, 'page.doge', ann, { type: 'text/html' });
    const late = commitTo('second-input.doge', ann);
    const coins = c.give({ value: LOCK, script: late.script }, to(ann, 20_000_000));
    const tx = { inputs: [{ txid: coins.txid, vout: 2 }, { txid: coins.txid, vout: 1 }], outputs: [to(ann)] };
    const scripts = [
      [...push(signInput(tx, 0, ann.script, ann)), ...push(ann.pub)],
      [...late.data.flatMap((p) => [...push(p)]), ...push(signInput(tx, 1, late.lock, ann)), ...push(late.lock)],
    ];
    scripts.forEach((script, i) => (tx.inputs[i].script = Uint8Array.from(script)));
    await c.mine([coins, { hex: toHex(serialize(tx)) }]);
    const index = await c.index();
    assert.deepEqual(['long-push.doge', 'page.doge', 'second-input.doge'].map((n) => index.name(n)), [undefined, undefined, undefined]);
  },

  'after a reorg the names are those of the new branch': async (c) => {
    const [ann, bob] = [person(), person()];
    const purse = c.purse;
    const a = make(c, 'reorg.doge', ann);
    await c.mine([a.commit]);
    await c.mine([a.reveal]);
    assert.equal((await c.index()).name('reorg.doge').owner, ann.address);
    c.purse = purse;
    const b = make(c, 'reorg.doge', bob);
    await c.replace(2, [[b.commit], [b.reveal], []]);
    assert.equal((await c.index()).name('reorg.doge').owner, bob.address);
  },

  'a site signed as one chain can’t show before its files are there': async (c) => {
    const ann = person();
    await inscribe(c, 'one-chain.doge', ann);
    const fund = c.give({ value: 100_000_000, script: ann.script });
    // Each inscription is paid with the change of the one before it, so all of it can be signed at once.
    let coin = at(fund, 1, ann, 100_000_000);
    const steps = [];
    const add = (body, type) => {
      const made = commitTo(body, ann, { type });
      const commit = pay([coin], [{ value: LOCK, script: made.script }, to(ann, coin.value - LOCK - 2_000_000)]);
      const change = at(commit, 1, ann, coin.value - LOCK - 2_000_000);
      const shown = reveal(made, { txid: commit.txid, vout: 0 }, [to(ann), to(ann, change.value)], { extra: [change] });
      steps.push(commit, shown);
      coin = at(shown, 1, ann, change.value);
      return `${shown.txid}i0`;
    };
    const map = { '/': add('<link rel="stylesheet" href="a.css">Hello', 'text/html'), '/a.css': add('body{color:gold}', 'text/css') };
    add(json('config', 'one-chain.doge', { map }), 'application/json');
    const last = steps.at(-1);

    // The record alone, or with one file missing, fits in no block.
    for (const some of [[last], steps.slice(2)]) {
      const why = await c.refused([fund, ...some]).catch((e) => e.message);
      if (why !== null) assert.match(why, /missingorspent|missing-inputs/);
    }
    assert.ok(await c.relays(fund, ...steps), 'the whole chain is ordinary transactions');
    await c.mine([fund, ...steps.slice(0, 3)]);
    assert.equal((await c.index()).name('one-chain.doge').records.site, undefined);
    await c.mine(steps.slice(3));
    assert.equal((await c.index()).name('one-chain.doge').records.site, `${last.txid}i0`);
  },
};
