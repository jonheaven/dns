/**
 * Two private Dogecoin Core nodes, connected to each other, with the relay rules of the real network.
 * They live in a temporary folder on random ports, and it all goes away afterwards. Nothing here can reach a real wallet or
 * the real chain: it stops if a node says it is on anything but regtest.
 */
import { spawn } from 'node:child_process';
import { createHash, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromHex, readTx, toHex } from '../reference/verify.mjs';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const hash256 = (b) => createHash('sha256').update(createHash('sha256').update(b).digest()).digest();
const le32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const reversed = (hex) => [...fromHex(hex)].reverse();
const count = (n) => (n < 0xfd ? [n] : [0xfd, n & 255, n >> 8]);

export const findCore = () =>
  [process.env.DOGECOIND, 'C:/Program Files/Dogecoin/daemon/dogecoind.exe', '/usr/local/bin/dogecoind', '/usr/bin/dogecoind'].find((p) => p && existsSync(p));

/** A block on top of `parent`, with the work regtest asks for (every second try has it). */
export function buildBlock(parent, time, hexes) {
  let level = hexes.map((hex) => Buffer.from(reversed(readTx(hex).id)));
  while (level.length > 1) {
    level = Array.from({ length: Math.ceil(level.length / 2) }, (_, i) => hash256(Buffer.concat([level[2 * i], level[2 * i + 1] ?? level[2 * i]])));
  }
  // Version 4 with the chain id of regtest (0x62), which Core insists on.
  const start = [...le32(0x00620004), ...reversed(parent), ...level[0], ...le32(time), ...le32(0x207fffff)];
  for (let nonce = 0; ; nonce++) {
    const header = Uint8Array.from([...start, ...le32(nonce)]);
    if (scryptSync(header, header, 32, { N: 1024, r: 1, p: 1 })[31] < 0x7f) {
      return { hash: toHex(Uint8Array.from(hash256(header)).reverse()), hex: toHex(header) + toHex(Uint8Array.from(count(hexes.length))) + hexes.join('') };
    }
  }
}

/** The transactions of a raw block without a merge-mining header, as hex. */
export function splitBlock(hex) {
  const raw = fromHex(hex);
  let at = 80;
  const size = () => {
    const n = raw[at++];
    if (n < 0xfd) return n;
    const wide = n === 0xfd ? 2 : 4;
    at += wide;
    return raw.subarray(at - wide, at).reduce((sum, b, i) => sum + b * 256 ** i, 0);
  };
  // Move on, then past a script of the length written there.
  const skip = (n) => {
    at += n;
    const long = size();
    at += long;
    if (!(at <= raw.length)) throw new Error('the block is cut short');
  };
  const out = [];
  for (let left = size(); left; left--) {
    const from = at;
    at += 4;
    for (let n = size(); n; n--) {
      skip(36);
      at += 4;
    }
    for (let n = size(); n; n--) skip(8);
    at += 4;
    out.push(hex.slice(2 * from, 2 * at));
  }
  if (at !== raw.length) throw new Error('bytes left over in a block');
  return out;
}

const freePort = () => new Promise((done, fail) => {
  const s = createServer().once('error', fail);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => done(port));
  });
});

class Node {
  async start(exe, folder) {
    [this.port, this.peer] = [await freePort(), await freePort()];
    mkdirSync(folder);
    writeFileSync(join(folder, 'dogecoin.conf'), [
      'regtest=1', 'server=1', 'rpcuser=regtest', 'rpcpassword=regtest-only', 'rpcbind=127.0.0.1', 'rpcallowip=127.0.0.1', `rpcport=${this.port}`,
      'bind=127.0.0.1', `port=${this.peer}`, 'listen=1', 'dnsseed=0', 'disablewallet=1', 'dbcache=16', 'maxmempool=20', 'par=1',
      // The relay rules of the real network: a transaction it would not pass on is refused here too.
      'acceptnonstdtxn=0',
      // A whitelisted peer hears of a transaction at once. Others wait a random time, which only makes a test slow.
      'whitelist=127.0.0.1', 'whitelistforcerelay=0', '',
    ].join('\n'));
    this.process = spawn(exe, [`-datadir=${folder}`, '-regtest'], { stdio: 'ignore', windowsHide: true });
    this.chain = [];
    for (let i = 0; i < 300; i++) {
      if (this.process.exitCode !== null) throw new Error('dogecoind stopped');
      const info = await this.rpc('getblockchaininfo').catch(() => null);
      if (info && info.chain !== 'regtest') throw new Error(`this node is on ${info.chain}, not regtest`);
      if (info) return this;
      await wait(200);
    }
    throw new Error('dogecoind did not start');
  }

  async rpc(method, ...params) {
    const res = await fetch(`http://127.0.0.1:${this.port}`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from('regtest:regtest-only').toString('base64')}` },
      body: JSON.stringify({ id: 1, method, params }),
    });
    const { result, error } = await res.json();
    if (error) throw new Error(`${method}: ${error.message}`);
    return result;
  }

  /** Every block from height 1, as this node has them. Only new ones are fetched. */
  async blocks() {
    const fresh = [];
    let hash = await this.rpc('getbestblockhash');
    for (;;) {
      const { height, previousblockhash } = await this.rpc('getblockheader', hash);
      if (!height || this.chain[height - 1]?.hash === hash) {
        this.chain.length = height;
        break;
      }
      fresh.push({ hash, txs: splitBlock(await this.rpc('getblock', hash, false)) });
      hash = previousblockhash;
    }
    this.chain.push(...fresh.reverse());
    return this.chain.map((b) => b.txs);
  }

  async stop() {
    if (!this.process || this.process.exitCode !== null) return;
    const gone = new Promise((done) => this.process.once('exit', done));
    await this.rpc('stop').catch(() => {});
    await Promise.race([gone, wait(15_000).then(() => this.process.kill())]);
    await gone;
  }
}

export class Core {
  async start(exe = findCore()) {
    if (!exe) throw new Error('no dogecoind found: set DOGECOIND to its path');
    this.folder = mkdtempSync(join(tmpdir(), 'dns-regtest-'));
    this.nodes = [new Node(), new Node()];
    await Promise.all(this.nodes.map((n, i) => n.start(exe, join(this.folder, String(i)))));
    const [a, b] = this.nodes;
    await a.rpc('addnode', `127.0.0.1:${b.peer}`, 'onetry');
    await this.#until(async () => (await a.rpc('getpeerinfo')).length && (await b.rpc('getpeerinfo')).length, 'the nodes did not connect');
    this.tips = [await a.rpc('getblockhash', 0)];
    this.time = Math.floor(Date.now() / 1000) - 3_000;
    this.version = (await a.rpc('getnetworkinfo')).subversion;
    return this;
  }

  async #until(ready, why, seconds = 30) {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(50)) if (await ready()) return;
    throw new Error(why);
  }

  /** Give a block to the first node. The second one gets it over the network. */
  async submit(hexes) {
    const block = buildBlock(this.tips.at(-1), ++this.time, hexes);
    const answer = await this.nodes[0].rpc('submitblock', block.hex);
    if (answer !== null && !(this.forked && answer === 'inconclusive')) throw new Error(`Core refuses the block: ${answer}`);
    this.tips.push(block.hash);
  }

  /** What Core says to the last transaction, and to a block that has them all. */
  async refuse(hexes) {
    const said = await this.nodes[0].rpc('sendrawtransaction', hexes.at(-1)).catch((e) => e);
    if (!(said instanceof Error)) throw new Error('Core took the transaction');
    const answer = await this.nodes[0].rpc('submitblock', buildBlock(this.tips.at(-1), this.time + 1, hexes).hex);
    if (answer === null) throw new Error('Core took the block');
    return `${said.message} / ${answer}`;
  }

  /** Does a transaction given to one node reach the other? */
  async relays(hexes) {
    await this.#same();
    for (const hex of hexes) {
      const txid = await this.nodes[0].rpc('sendrawtransaction', hex);
      await this.#until(async () => (await this.nodes[1].rpc('getrawmempool')).includes(txid), `${txid} did not reach the other node`);
    }
    return true;
  }

  async fork(blocks) {
    this.tips.length -= blocks;
    this.forked = true;
  }

  async join() {
    this.forked = false;
    await this.#same();
  }

  #same() {
    return this.#until(async () => (await Promise.all(this.nodes.map((n) => n.rpc('getbestblockhash')))).every((h) => h === this.tips.at(-1)), 'the nodes are not on the same block');
  }

  async blocks() {
    await this.#same();
    return Promise.all(this.nodes.map((n) => n.blocks()));
  }

  async stop() {
    await Promise.all((this.nodes ?? []).map((n) => n.stop()));
    if (this.folder) rmSync(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}
