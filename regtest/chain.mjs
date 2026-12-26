/**
 * A small private chain for the tests: it builds every block itself, so a test decides the exact order of the transactions.
 *
 * With no nodes it only keeps the blocks (`node --test`). With two Dogecoin Core nodes (`core.mjs`) the same blocks go to
 * them, and Core decides if they are valid.
 */
import { keyOf, pay, serialize } from './build.mjs';
import { Replay } from '../reference/replay.mjs';
import { readTx } from '../reference/verify.mjs';

/** What a regtest block makes, in koinu (Core: GetDogecoinBlockSubsidy). */
export const subsidy = (height) => (height < 900 ? (500_000n * 100_000_000n) >> BigInt(Math.floor(height / 150)) : 10_000n * 100_000_000n);

const value = (o) => new DataView(o.value.buffer, o.value.byteOffset, 8).getBigUint64(0, true);

export class Chain {
  /** `core` is two running nodes, or nothing. `base` is the height before the first block (0 on a new chain). */
  constructor({ core, base = 0, subsidy: makes = subsidy } = {}) {
    Object.assign(this, { core, base, makes, blocks: [], bank: keyOf(9_999), miner: keyOf(9_998) });
  }

  get height() {
    return this.base + this.blocks.length;
  }

  /** Blocks until there is money to spend: Core lets a coinbase be spent after 60 of them. */
  async start(wait = 62) {
    await this.empty(1, this.bank.script);
    const txid = readTx(this.blocks[0][0]).id;
    this.purse = { txid, vout: 0, value: this.makes(this.height), key: this.bank };
    await this.empty(wait);
  }

  async empty(count, script) {
    for (let i = 0; i < count; i++) await this.mine([], { script });
  }

  /** Pay these outputs from the test's purse. The change is output 0, so output n of the list is vout n + 1. */
  give(...outputs) {
    const left = this.purse.value - outputs.reduce((sum, o) => sum + BigInt(o.value), 0n) - 10_000_000n;
    const tx = pay([this.purse], [{ value: left, script: this.bank.script }, ...outputs]);
    this.purse = { ...this.purse, txid: tx.txid, vout: 0, value: left };
    return tx;
  }

  /** The coinbase takes everything there is, or `claim(all)`. */
  #coinbase(hexes, height, script = this.miner.script, claim = (all) => all) {
    const coins = new Map();
    for (const hex of [...this.blocks.flat(), ...hexes]) {
      const tx = readTx(hex);
      tx.outputs.forEach((o, vout) => coins.set(`${tx.id}:${vout}`, value(o)));
    }
    let all = this.makes(height);
    for (const tx of hexes.map(readTx)) {
      all += tx.inputs.reduce((sum, i) => sum + coins.get(`${i.txid}:${i.vout}`), 0n) - tx.outputs.reduce((sum, o) => sum + value(o), 0n);
    }
    const tag = Uint8Array.of(3, height & 255, (height >> 8) & 255, height >> 16, 1, this.blocks.length & 127);
    return Buffer.from(serialize({ inputs: [{ txid: '0'.repeat(64), vout: 0xffffffff, script: tag }], outputs: [{ value: claim(all), script }] })).toString('hex');
  }

  /** One block with these transactions, in this order. Returns its height. */
  async mine(txs = [], { script, claim } = {}) {
    const hexes = txs.map((t) => t.hex);
    const block = [this.#coinbase(hexes, this.height + 1, script, claim), ...hexes];
    if (this.core) await this.core.submit(block);
    this.blocks.push(block);
    return this.height;
  }

  /** Why Core would not have this block (null: no Core here to ask). It throws when Core takes it. */
  async refused(txs) {
    if (!this.core) return null;
    const hexes = txs.map((t) => t.hex);
    return this.core.refuse([this.#coinbase(hexes, this.height + 1), ...hexes]);
  }

  /** Is this an ordinary transaction that nodes pass on? (No Core here: not known, so true.) */
  async relays(...txs) {
    return this.core ? this.core.relays(txs.map((t) => t.hex)) : true;
  }

  /** Throw the last `count` blocks away and mine these lists instead: a longer branch from the other node. */
  async replace(count, lists) {
    if (lists.length <= count) throw new Error('the other branch has to be longer');
    if (this.core) await this.core.fork(count);
    this.blocks.length -= count;
    for (const txs of lists) await this.mine(txs);
    if (this.core) await this.core.join();
  }

  /** The names after every block so far. On Core, both nodes are read, and they must agree. */
  async index({ recordsFrom = 1, subnamesFrom = 1 } = {}) {
    const views = this.core ? await this.core.blocks() : [this.blocks];
    const all = views.map((blocks) => {
      const index = new Replay({ committedRecordsFrom: recordsFrom, subnamesFrom, subsidy: this.makes });
      blocks.forEach((hexes, i) => index.block(this.base + i + 1, hexes));
      return index;
    });
    const picture = (index) => JSON.stringify([...index.names.keys()].sort().map((n) => index.name(n)));
    if (all.some((index) => picture(index) !== picture(all[0]))) throw new Error('the two nodes do not agree');
    return all[0];
  }
}
