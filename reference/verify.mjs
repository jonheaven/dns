/**
 * Check a Dogecoin name's site yourself, from raw transactions, so you do not have to trust whoever gave them to you.
 *
 * One file, no dependencies, public domain (CC0). It runs in a browser or in Node. Checked by `verify.test.mjs`
 * against the real transactions of wizard.dog.
 *
 *   readTx(hex)              a transaction and its id, which is the hash of its bytes
 *   readInscription(txs)     the file in a reveal (or a chain of them): { type, body, left }
 *   checkRecordWriter(...)   did this address's key sign this dns record, and does it cover every byte?
 *   claimsName(...)          is this file a claim of that name?
 *   paysAddress(...)         does this coin belong to that address?
 *
 * What this proves: a file is the one its id names, and a record was written by the key of an address. What no single
 * transaction can prove: that nobody claimed the name earlier, or that no newer record exists. For that, ask more than
 * one index. An index can leave something out. It cannot make something up.
 */

// ---------- hashes ----------

const rotl = (x, n) => (x << n) | (x >>> (32 - n));
const PRIMES = (() => {
  const out = [];
  for (let n = 2; out.length < 64; n++) if (out.every((p) => n % p)) out.push(n);
  return out;
})();
const fraction = (x) => ((x - Math.floor(x)) * 2 ** 32) | 0;
const K256 = PRIMES.map((p) => fraction(Math.cbrt(p)));
const H256 = PRIMES.slice(0, 8).map((p) => fraction(Math.sqrt(p)));

/** SHA-256 without WebCrypto, which pages opened from a file or a sandbox may not have. */
export function sha256(bytes) {
  const size = ((bytes.length + 8) >> 6) * 64 + 64;
  const data = new Uint8Array(size);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(size - 8, Math.floor(bytes.length / 2 ** 29));
  view.setUint32(size - 4, (bytes.length << 3) >>> 0);
  const h = [...H256];
  const w = new Int32Array(64);
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15];
      const b = w[i - 2];
      w[i] = (w[i - 16] + (rotl(a, 25) ^ rotl(a, 14) ^ (a >>> 3)) + w[i - 7] + (rotl(b, 15) ^ rotl(b, 13) ^ (b >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotl(e, 26) ^ rotl(e, 21) ^ rotl(e, 7)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
      const t2 = ((rotl(a, 30) ^ rotl(a, 19) ^ rotl(a, 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [k, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
    }
    [a, b, c, d, e, f, g, k].forEach((x, i) => (h[i] = (h[i] + x) | 0));
  }
  const out = new DataView(new ArrayBuffer(32));
  h.forEach((x, i) => out.setInt32(i * 4, x));
  return new Uint8Array(out.buffer);
}

const RL = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8],
  [3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12],
  [1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2],
  [4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8, 11, 6, 15, 13],
];
const RR = [
  [5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12],
  [6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2],
  [15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13],
  [8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14],
  [12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11],
];
const SL = [
  [11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8],
  [7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12],
  [11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5],
  [11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12],
  [9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6],
];
const SR = [
  [8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6],
  [9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11],
  [9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5],
  [15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8],
  [8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11],
];
const KL = [0, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e];
const KR = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0];
const mix = (j, x, y, z) =>
  j === 0 ? x ^ y ^ z : j === 1 ? (x & y) | (~x & z) : j === 2 ? (x | ~y) ^ z : j === 3 ? (x & z) | (y & ~z) : x ^ (y | ~z);

function ripemd160(bytes) {
  const size = ((bytes.length + 8) >> 6) * 64 + 64;
  const data = new Uint8Array(size);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(size - 8, (bytes.length << 3) >>> 0, true);
  let h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let at = 0; at < size; at += 64) {
    const lane = (order, shift, k, right) => {
      let [a, b, c, d, e] = h;
      for (let j = 0; j < 5; j++) {
        for (let i = 0; i < 16; i++) {
          const f = mix(right ? 4 - j : j, b, c, d);
          const t = (rotl((a + f + view.getInt32(at + order[j][i] * 4, true) + k[j]) | 0, shift[j][i]) + e) | 0;
          [a, e, d, c, b] = [e, d, rotl(c, 10), b, t];
        }
      }
      return [a, b, c, d, e];
    };
    const l = lane(RL, SL, KL, false);
    const r = lane(RR, SR, KR, true);
    h = [h[1] + l[2] + r[3], h[2] + l[3] + r[4], h[3] + l[4] + r[0], h[4] + l[0] + r[1], h[0] + l[1] + r[2]].map((x) => x | 0);
  }
  const out = new DataView(new ArrayBuffer(20));
  h.forEach((x, i) => out.setInt32(i * 4, x, true));
  return new Uint8Array(out.buffer);
}

export const hash160 = (bytes) => ripemd160(sha256(bytes));
const hash256 = (bytes) => sha256(sha256(bytes));

// ---------- bytes ----------

export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export function fromHex(hex) {
  if (hex.length % 2 || /[^0-9a-f]/i.test(hex)) throw new Error('not hex');
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
}
const same = (a, b) => Boolean(a && b) && a.length === b.length && a.every((x, i) => x === b[i]);
function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const number = (bytes) => bytes.reduce((n, b, i) => n + b * 256 ** i, 0);
const big = (bytes) => BigInt(`0x${toHex(bytes) || '0'}`);
const text = (bytes) => new TextDecoder().decode(bytes);

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** The Dogecoin address of a hash: of a key (D…), or with version 0x16 of a script (9… or A…). */
export function addressOf(hash, version = 0x1e) {
  const body = join([Uint8Array.of(version), hash]);
  let n = big(join([body, hash256(body).subarray(0, 4)]));
  let out = '';
  for (; n; n /= 58n) out = B58[Number(n % 58n)] + out;
  return out;
}

/** A mainnet address (D…, 9… or A…) whose checksum matches. Anything else is not a pay-to (spec §7). */
export function isDogecoinAddress(address) {
  const s = String(address).trim();
  if (!/^[DA9][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s)) return false;
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const hex = n.toString(16).padStart(50, '0');
  if (hex.length !== 50) return false;
  const bytes = fromHex(hex);
  return (bytes[0] === 0x1e || bytes[0] === 0x16) && same(hash256(bytes.subarray(0, 21)).subarray(0, 4), bytes.subarray(21));
}

// ---------- names ----------

/** Fullwidth letters become ASCII (not the full stop), then only ASCII letters change case: `Ðoge` and `ðoge` stay two names. */
export const lowerName = (name) => String(name ?? '').trim()
  .replace(/[\uFF01-\uFF0D\uFF0F-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  .replace(/[A-Z]/g, (c) => c.toLowerCase());

/** What a name looks like. Two names with the same look key are twins: different names, same picture (spec §6.1). */
export const lookKey = (name) => lowerName(String(name).replace(/[\uFE0E\uFE0F]/g, '').normalize('NFC'));

// ---------- transactions ----------

/** A transaction from its hex. Its `id` is worked out from the bytes, so compare it with the id you asked for. */
export function readTx(hex) {
  const raw = fromHex(hex);
  let at = 0;
  const take = (n) => {
    if (at + n > raw.length) throw new Error('the transaction is cut short');
    return raw.subarray(at, (at += n));
  };
  const count = () => {
    const [n] = take(1);
    return n < 0xfd ? n : number(take(n === 0xfd ? 2 : n === 0xfe ? 4 : 8));
  };
  const version = take(4);
  const inputs = Array.from({ length: count() }, () => ({ prev: take(32), index: take(4), script: take(count()), sequence: take(4) }));
  const outputs = Array.from({ length: count() }, () => ({ value: take(8), script: take(count()) }));
  const locktime = take(4);
  if (at !== raw.length) throw new Error('bytes left over');
  const name = (hash) => toHex(Uint8Array.from(hash).reverse());
  return {
    id: name(hash256(raw)),
    version,
    inputs: inputs.map((i) => ({ ...i, txid: name(i.prev), vout: number(i.index) })),
    outputs,
    locktime,
  };
}

/** What a push-only script pushes, or null when it does anything else. */
export function pushes(script) {
  const out = [];
  for (let i = 0; i < script.length; ) {
    const op = script[i++];
    let n = op;
    if (op === 0x4f) n = -1;
    else if (op >= 0x51 && op <= 0x60) n = -2;
    else if (op === 0x4c || op === 0x4d) {
      const wide = op - 0x4b;
      n = number(script.subarray(i, i + wide));
      i += wide;
    } else if (op > 0x4d) return null;
    if (n < 0) {
      out.push(Uint8Array.of(n === -1 ? 0x81 : op - 0x50));
      continue;
    }
    if (i + n > script.length) return null;
    out.push(script.subarray(i, (i += n)));
  }
  return out;
}

/**
 * The file in a reveal: { type, body, left }. A big file runs over several transactions, each spending the one before:
 * pass them in order. `left` is how many pieces are still missing, and `body` is then the start of the file.
 */
export function readInscription(txs) {
  const [first, ...rest] = Array.isArray(txs) ? txs : [txs];
  let list = pushes(first.inputs[0].script);
  if (!list || !list[0] || text(list[0]) !== 'ord' || list.length < 4 || list[1].length > 8) return null;
  let left = number(list[1]);
  if (!left) return null;
  const type = text(list[2]);
  const body = [];
  list = list.slice(3);
  let before = first;
  for (;;) {
    let at = 0;
    while (left && at + 1 < list.length && list[at].length < 5 && number(list[at]) === left - 1) {
      body.push(list[at + 1]);
      left--;
      at += 2;
    }
    const next = rest.shift();
    if (!left || !next) break;
    if (!next.inputs[0] || next.inputs[0].txid !== before.id) break;
    list = pushes(next.inputs[0].script) ?? [];
    before = next;
  }
  return { type, body: join(body), left };
}

// ---------- signatures (secp256k1) ----------

const P = 2n ** 256n - 2n ** 32n - 977n;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [
  0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
];
const mod = (a, m) => ((a % m) + m) % m;
function inverse(a, m) {
  let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n];
  while (r1) {
    const q = r0 / r1;
    [r0, r1, s0, s1] = [r1, r0 - q * r1, s1, s0 - q * s1];
  }
  return mod(s0, m);
}
function power(a, e) {
  let out = 1n;
  for (; e; e >>= 1n, a = (a * a) % P) if (e & 1n) out = (out * a) % P;
  return out;
}
function add(p, q) {
  if (!p || !q) return p ?? q;
  if (p[0] === q[0] && mod(p[1] + q[1], P) === 0n) return null;
  const slope = p[0] === q[0] ? 3n * p[0] * p[0] * inverse(2n * p[1], P) : (q[1] - p[1]) * inverse(q[0] - p[0], P);
  const x = mod(slope * slope - p[0] - q[0], P);
  return [x, mod(slope * (p[0] - x) - p[1], P)];
}
function times(p, k) {
  let out = null;
  for (; k; k >>= 1n, p = add(p, p)) if (k & 1n) out = add(out, p);
  return out;
}
function pointOf(key) {
  const x = big(key.subarray(1, 33));
  if (x >= P) return null;
  const square = mod(x * x * x + 7n, P);
  if (key.length === 65) {
    const y = big(key.subarray(33));
    return key[0] === 4 && (y * y) % P === square ? [x, y] : null;
  }
  let y = power(square, (P + 1n) / 4n);
  if ((key[0] !== 2 && key[0] !== 3) || (y * y) % P !== square) return null;
  if (Number(y & 1n) !== (key[0] & 1)) y = P - y;
  return [x, y];
}
function signedBy(key, hash, der) {
  if (der[0] !== 0x30 || der[2] !== 0x02 || der[4 + der[3]] !== 0x02) return false;
  const r = big(der.subarray(4, 4 + der[3]));
  const s = big(der.subarray(6 + der[3], 6 + der[3] + der[5 + der[3]]));
  const point = pointOf(key);
  if (!point || r <= 0n || r >= N || s <= 0n || s >= N) return false;
  const w = inverse(s, N);
  const sum = add(times(G, mod(big(hash) * w, N)), times(point, mod(r * w, N)));
  return Boolean(sum) && mod(sum[0], N) === r;
}

/** What input 0's signature is over, for the lock `code` and "sign everything" (SIGHASH_ALL). */
function signedHash(tx, code) {
  const size = (n) => (n < 0xfd ? Uint8Array.of(n) : Uint8Array.of(0xfd, n & 255, n >> 8));
  return hash256(join([
    tx.version,
    size(tx.inputs.length),
    ...tx.inputs.flatMap((i, at) => [i.prev, i.index, ...(at ? [size(0)] : [size(code.length), code]), i.sequence]),
    size(tx.outputs.length),
    ...tx.outputs.flatMap((o) => [o.value, size(o.script.length), o.script]),
    tx.locktime,
    Uint8Array.of(1, 0, 0, 0),
  ]));
}

/** The committed lock for these pushes (committed-envelope.md §2): it fixes every byte of the file. */
export function committedLock(key, data) {
  const literal = (p) => {
    if (!p.length) return Uint8Array.of(0);
    if (p.length === 1 && p[0] >= 1 && p[0] <= 16) return Uint8Array.of(0x50 + p[0]);
    if (p.length === 1 && p[0] === 0x81) return Uint8Array.of(0x4f);
    return join([Uint8Array.of(p.length), p]);
  };
  const checks = [...data].reverse().map((p) =>
    p.length <= 20 ? join([literal(p), Uint8Array.of(0x88)]) : join([Uint8Array.of(0xa9, 20), hash160(p), Uint8Array.of(0x88)]));
  return join([Uint8Array.of(key.length), key, Uint8Array.of(0xad), ...checks, Uint8Array.of(0x51)]);
}

/**
 * Did `address` write the inscription in `reveal`? (spec §5.8). `commit` is the transaction its input 0 spends.
 *
 *   signed  the address's key signed this transaction
 *   bound   its signature also fixes every byte of the file. When this is false (an older kind of lock), somebody who
 *           passed the transaction on could have changed the words before it was mined, so also check that this exact
 *           transaction is in a block.
 *
 * How many blocks lie between the two (spec §5.8 rule 3) is for an index: a transaction does not know its own block.
 */
export function checkRecordWriter(reveal, commit, address) {
  const no = { signed: false, bound: false };
  const [input] = reveal.inputs;
  const list = pushes(input.script);
  if (!list || list.length < 3 || commit.id !== input.txid) return no;
  const lock = list.at(-1);
  const signature = list.at(-2);
  const size = lock[0];
  if ((size !== 33 && size !== 65) || lock[size + 1] !== 0xad || signature.at(-1) !== 1) return no;
  const key = lock.subarray(1, size + 1);
  if (addressOf(hash160(key)) !== address) return no;
  const paid = commit.outputs[input.vout]?.script;
  if (!same(paid, join([Uint8Array.of(0xa9, 20), hash160(lock), Uint8Array.of(0x87)]))) return no;
  if (!signedBy(key, signedHash(reveal, lock), signature.subarray(0, -1))) return no;
  return { signed: true, bound: same(lock, committedLock(key, list.slice(0, -2))) };
}

/** Does this coin (an output of a transaction you checked) belong to the address? */
export const paysAddress = (tx, vout, address) => {
  const script = tx.outputs[vout]?.script;
  return Boolean(script) && script.length === 25 && toHex(script.subarray(0, 3)) === '76a914' &&
    toHex(script.subarray(23)) === '88ac' && addressOf(script.subarray(3, 23)) === address;
};

const HALF = /\p{Cs}/u;
/** Half of a surrogate pair is not text, so a body that holds one is not JSON (spec §5.2). */
const wholeText = (key, v) => {
  if (HALF.test(key) || (typeof v === 'string' && HALF.test(v))) throw new Error('not text');
  return v;
};

/** The value of a record that has more than one name: the first of them that is text decides (spec §5.2). */
export const recordText = (body, ...names) => names.map((n) => body[n]).find((v) => typeof v === 'string');

/** Takes out a comma that has only JSON white space between it and a closing bracket. Text in quotes is left alone. */
export const looseCommas = (json) => json.replace(/"(?:[^"\\]|\\.)*"|,(?=[ \t\r\n]*[}\]])/gs, (m) => (m === ',' ? '' : m));

/** A dns body as JSON, with the trailing commas indexers allow and `config` fields read as its own (spec §5.2, §5.3). */
export function dnsBody(source) {
  if (!source.trimStart().startsWith('{')) return null;
  for (const json of [source, looseCommas(source)]) {
    try {
      const v = JSON.parse(json, wholeText);
      if (!v || typeof v !== 'object' || String(v.p).toLowerCase() !== 'dns') return null;
      return v.config && typeof v.config === 'object' && !Array.isArray(v.config) ? { ...v.config, ...v } : v;
    } catch {
      // Not JSON as written.
    }
  }
  return null;
}

/** Is this file a claim of `name`? (spec §5.1, §5.2) */
export function claimsName(source, name) {
  const body = dnsBody(source);
  if (body) return /^reg(ister)?$/i.test(String(body.op)) && typeof body.name === 'string' && lowerName(`|${body.name}|`) === `|${name}|`;
  return !source.trimStart().startsWith('{') && lowerName(source.trim().split(/\s/)[0]) === name;
}
