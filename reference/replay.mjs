/**
 * Every rule of the dns spec, applied to blocks: a small index to check a big one against.
 *
 * One file next to `names.mjs` and `verify.mjs`, public domain (CC0). It keeps everything in memory, so it is for tests and
 * for short stretches of chain, not for running a service. `regtest/` runs it on blocks made by Dogecoin Core.
 *
 *   const index = new Replay();                            // { committedRecordsFrom, subnamesFrom, subsidy } for a test chain
 *   index.block(height, ['<raw transaction hex>', …]);     // every transaction of the block, in order
 *   index.name('jon.doge')                                 // { owner, records, configured, id, key, status, … } or undefined
 *   index.subname('pay.jon.doge')                          // { name, parent, records, id }, or undefined
 *   index.primary('D…')                                    // the name this address wears, or undefined
 *   index.log                                              // what became of each dns inscription, in order
 *
 * After a reorg, start a new one: the answer depends only on the blocks, never on the order they arrived in.
 */
import { bitwork } from './bitwork.mjs';
import { overlay, readBody, readReveal } from './names.mjs';
import { addressOf, committedLock, hash160, pushes, readTx, toHex } from './verify.mjs';

/** A commit counts for this many blocks (§5.7). */
export const WINDOW = 30;
/** From this block, records count only from a committed lock (§5.8). */
export const COMMITTED_RECORDS_FROM = 6_550_000;
/** From this block, a config can write a subname (§5.9), and a name has at most this many. */
export const SUBNAMES_FROM = 6_550_000;
export const MAX_SUBNAMES = 100;

const koinu = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true);
const before = (a, b) => a.height - b.height || a.tx - b.tx || a.vout - b.vout;

/** The address an output pays: P2PKH or P2SH. Anything else has no owner. */
export function ownerOf(script) {
  const hex = toHex(script);
  if (/^76a914[0-9a-f]{40}88ac$/.test(hex)) return addressOf(script.subarray(3, 23));
  if (/^a914[0-9a-f]{40}87$/.test(hex)) return addressOf(script.subarray(2, 22), 0x16);
  return null;
}

/** What a reveal says about itself: the key that signed it, the hash its commit paid, and if every byte was fixed. */
function lockOf(tx) {
  const list = pushes(tx.inputs[0].script);
  if (!list || list.length < 3) return null;
  const lock = list.at(-1);
  const long = lock[0];
  if ((long !== 33 && long !== 65) || lock.length < long + 2 || lock[long + 1] !== 0xad) return null;
  const key = lock.subarray(1, long + 1);
  const committed = long === 33 && (key[0] === 2 || key[0] === 3) && toHex(lock) === toHex(committedLock(key, list.slice(0, -2)));
  return { signer: addressOf(hash160(key)), pays: `a914${toHex(hash160(lock))}87`, committed, signsAll: list.at(-2).at(-1) === 1 };
}

export class Replay {
  /** `subsidy(height)` is what a block makes, in koinu. The default is right from block 600,000 on. */
  constructor({ committedRecordsFrom = COMMITTED_RECORDS_FROM, subnamesFrom = SUBNAMES_FROM, subsidy = () => 10_000n * 100_000_000n } = {}) {
    Object.assign(this, { from: committedRecordsFrom, subnamesFrom, subsidy, height: 0, names: new Map(), wears: new Map(), coins: new Map(), commits: new Map(), log: [] });
  }

  name(name) {
    const row = this.names.get(name);
    return row && { ...row, status: this.height > row.key.height + WINDOW ? 'final' : 'pending' };
  }

  subname(name) {
    const [label, ...parent] = name.split('.');
    const row = this.names.get(parent.join('.'));
    // `constructor` is a label like any other, and every object has something by that name.
    if (!row || !Object.hasOwn(row.subnames, label)) return undefined;
    return { name, parent: row.name, ...row.subnames[label] };
  }

  primary(address) {
    return this.wears.get(address);
  }

  block(height, hexes) {
    this.height = height;
    const txs = hexes.map(readTx);
    txs.forEach((tx, at) => tx.outputs.forEach((o, vout) => {
      if (/^a914[0-9a-f]{40}87$/.test(toHex(o.script))) this.commits.set(`${tx.id}:${vout}`, { height, tx: at, vout, script: toHex(o.script) });
    }));
    for (const [coin, c] of this.commits) if (height - c.height > WINDOW) this.commits.delete(coin);

    // The miner's own transaction comes last: a name that was spent as a fee lands in it.
    let fees = [];
    for (const [at, tx] of [...txs.entries()].slice(1)) fees = fees.concat(this.#apply(tx, at, height));
    this.#payMiner(txs[0], fees, this.subsidy(height));
  }

  /** Move what the inputs hold, then read the inscription. Returns the names that went to the miner. */
  #apply(tx, at, height) {
    let paid = 0n;
    const riding = [];
    for (const input of tx.inputs) {
      const coin = this.coins.get(`${input.txid}:${input.vout}`);
      if (!coin) throw new Error(`${tx.id} spends a coin this index never saw. Start from the first block.`);
      riding.push(...coin.names.map(({ name, offset }) => ({ name, offset: paid + offset })));
      paid += coin.value;
      this.coins.delete(`${input.txid}:${input.vout}`);
    }
    const end = this.#addOutputs(tx);
    for (const r of riding) if (r.offset < end) this.#land(r.name, tx, r.offset);
    this.#inscription(tx, at, height, end);
    const burned = riding.filter((r) => r.offset >= end).map((r) => ({ name: r.name, offset: r.offset - end }));
    return [{ names: burned, value: paid - end }];
  }

  /** The coinbase takes the block's subsidy first, then the fees in the order of the transactions (§5.4). */
  #payMiner(tx, fees, at) {
    this.#addOutputs(tx);
    for (const { names, value } of fees) {
      for (const { name, offset } of names) this.#land(name, tx, at + offset);
      at += value;
    }
  }

  #addOutputs(tx) {
    return tx.outputs.reduce((sum, o, vout) => {
      this.coins.set(`${tx.id}:${vout}`, { value: koinu(o.value), script: o.script, names: [] });
      return sum + koinu(o.value);
    }, 0n);
  }

  /** The output that holds this koinu. */
  #place(tx, offset) {
    let start = 0n;
    for (const [vout, o] of tx.outputs.entries()) {
      const value = koinu(o.value);
      if (offset >= start && offset < start + value) return { coin: `${tx.id}:${vout}`, offset: offset - start, owner: ownerOf(o.script) };
      start += value;
    }
    return null;
  }

  /** A name arrives somewhere. A new owner starts with no records (§5.3), and the old one stops wearing it (§5.6). */
  #land(name, tx, offset) {
    const row = this.names.get(name);
    const spot = this.#place(tx, offset);
    if (spot) this.coins.get(spot.coin).names.push({ name, offset: spot.offset });
    const owner = spot?.owner ?? null;
    if (owner === row.owner) return void Object.assign(row, { coin: spot?.coin ?? null });
    if (this.wears.get(row.owner) === name) this.wears.delete(row.owner);
    Object.assign(row, { owner, coin: spot?.coin ?? null, records: {}, configured: false, subnames: {} });
  }

  #inscription(tx, at, height, end) {
    const file = readReveal(tx);
    const body = file && readBody(file.body, file.type);
    if (!body) return;
    const id = `${tx.id}i0`;
    if (body.parent && height < this.subnamesFrom) return;
    const say = (outcome) => this.log.push({ height, id, op: body.op, name: body.name, outcome });
    const spot = end ? this.#place(tx, 0n) : null;
    const owner = spot?.owner ?? null;
    const lock = lockOf(tx);
    const [{ txid, vout }] = tx.inputs;
    const commit = this.commits.get(`${txid}:${vout}`);
    const paid = Boolean(lock && commit && commit.script === lock.pays);
    const signed = paid && lock.signsAll && lock.signer === owner && (lock.committed || height < this.from);
    const records = body.records.site === 'this' ? { ...body.records, site: id } : body.records;

    if (body.op === 'register') {
      const key = paid && lock.committed ? { height: commit.height, tx: commit.tx, vout: commit.vout } : { height, tx: at, vout: 0 };
      if (!bitwork(body.work?.bitworkc, txid) || !bitwork(body.work?.bitworkr, tx.id)) return say('bad-bitwork');
      const old = this.names.get(body.name);
      if (old && !(before(key, old.key) < 0 && height <= old.key.height + WINDOW)) return say('missed');
      if (old) {
        const coin = this.coins.get(old.coin);
        if (coin) coin.names = coin.names.filter((n) => n.name !== body.name);
        if (this.wears.get(old.owner) === body.name) this.wears.delete(old.owner);
      }
      this.names.set(body.name, { name: body.name, id, owner, coin: spot?.coin ?? null, key, records: signed ? overlay({}, records) : {}, configured: false, subnames: {} });
      if (spot) this.coins.get(spot.coin).names.push({ name: body.name, offset: spot.offset });
      return say('registered');
    }
    if (!signed) return say('not-signed');
    if (body.op === 'primary' && !body.name) return void (this.wears.delete(owner), say('cleared'));
    const row = this.names.get(body.parent ?? body.name);
    if (!row) return say('no-such-name');
    if (row.owner !== owner) return say('not-holder');
    if (body.parent) return say(this.#subname(row, body.name.split('.')[0], records, id));
    if (body.op === 'primary') this.wears.set(owner, body.name);
    else Object.assign(row, { records: overlay(row.records, records), configured: true });
    return say('applied');
  }

  /** It lives in the row of its parent, so whatever empties that row ends it too (§5.9). */
  #subname(row, label, records, id) {
    const { [label]: found, ...others } = row.subnames;
    const old = Object.hasOwn(row.subnames, label) ? found : null;
    const now = overlay(old?.records ?? {}, records);
    const gone = !Object.keys(now).length;
    if (!gone && !old && Object.keys(others).length >= MAX_SUBNAMES) return 'full';
    row.subnames = gone ? others : { ...others, [label]: { records: now, id } };
    return 'applied';
  }
}
