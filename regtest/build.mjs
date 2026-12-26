/**
 * Make and sign the transactions the tests need: a commit's lock, its reveal, and plain payments. Node only, no packages.
 * For tests on a private chain. It takes keys as they are and checks no fees, so do not use it with real coins.
 */
import { createECDH, createHash, createPrivateKey, sign } from 'node:crypto';
import { addressOf, committedLock, fromHex, hash160, readTx, toHex } from '../reference/verify.mjs';

const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'number' ? [p] : [...p])));
const le = (n, size) => Uint8Array.from({ length: size }, (_, i) => Number((BigInt(n) >> BigInt(8 * i)) & 255n));
const count = (n) => (n < 0xfd ? le(n, 1) : bytes(0xfd, le(n, 2)));
const sized = (b) => bytes(count(b.length), b);
const sha256 = (b) => createHash('sha256').update(b).digest();
export const utf8 = (s) => new TextEncoder().encode(s);

/** The shortest push of these bytes. */
export function push(b) {
  if (!b.length) return bytes(0);
  if (b.length === 1 && b[0] >= 1 && b[0] <= 16) return bytes(0x50 + b[0]);
  if (b.length === 1 && b[0] === 0x81) return bytes(0x4f);
  if (b.length < 0x4c) return bytes(b.length, b);
  return b.length < 0x100 ? bytes(0x4c, b.length, b) : bytes(0x4d, le(b.length, 2), b);
}

/** A key from 32 bytes. `seed` can be a small number. */
export function keyOf(seed, { compressed = true } = {}) {
  const secret = typeof seed === 'number' ? Uint8Array.from({ length: 32 }, (_, i) => (i === 31 ? seed & 255 : i === 30 ? seed >> 8 : 0)) : seed;
  const ecdh = createECDH('secp256k1');
  ecdh.setPrivateKey(secret);
  const all = ecdh.getPublicKey();
  const b64 = (b) => Buffer.from(b).toString('base64url');
  const signer = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'secp256k1', d: b64(secret), x: b64(all.subarray(1, 33)), y: b64(all.subarray(33)) } });
  const pub = Uint8Array.from(compressed ? ecdh.getPublicKey(null, 'compressed') : all);
  const hash = hash160(pub);
  return { signer, pub, hash, address: addressOf(hash), script: bytes(0x76, 0xa9, 20, hash, 0x88, 0xac) };
}

/** Inputs are `{ txid, vout, script, sequence }`, outputs `{ value (koinu), script }`. */
export const serialize = ({ inputs, outputs, locktime = 0 }) =>
  bytes(le(1, 4), count(inputs.length),
    ...inputs.map((i) => bytes([...fromHex(i.txid)].reverse(), le(i.vout, 4), sized(i.script ?? []), le(i.sequence ?? 0xffffffff, 4))),
    count(outputs.length), ...outputs.map((o) => bytes(le(o.value, 8), sized(o.script))), le(locktime, 4));

/** The signature of input `at` over the script it opens, as Core wants it (DER, low S). `kind` 1 signs everything. */
export function signInput(tx, at, code, key, kind = 1) {
  let inputs = tx.inputs.map((i, n) => ({ ...i, script: n === at ? code : [], ...((kind & 31) !== 1 && n !== at && { sequence: 0 }) }));
  let outputs = tx.outputs;
  if ((kind & 31) === 2) outputs = [];
  if ((kind & 31) === 3) outputs = tx.outputs.slice(0, at + 1).map((o, n) => (n === at ? o : { value: 0xffffffffffffffffn, script: [] }));
  if (kind & 0x80) inputs = [inputs[at]];
  const preimage = bytes(serialize({ ...tx, inputs, outputs }), le(kind, 4));
  // Node hashes once more itself.
  const raw = sign('sha256', sha256(preimage), { key: key.signer, dsaEncoding: 'ieee-p1363' });
  const r = raw.subarray(0, 32);
  let s = BigInt(`0x${raw.subarray(32).toString('hex')}`);
  if (s > N / 2n) s = N - s;
  const der = (b) => {
    let from = 0;
    while (from < b.length - 1 && !b[from]) from++;
    const cut = b.subarray(from);
    return bytes(2, cut.length + (cut[0] >> 7), cut[0] >> 7 ? [0] : [], cut);
  };
  const both = bytes(der(r), der(fromHex(s.toString(16).padStart(64, '0'))));
  return bytes(0x30, both.length, both, kind);
}

/** What an inscription pushes. The body is cut in pieces of 240 bytes, as every Doginals wallet does. */
export function envelope(body, type = 'text/plain') {
  const b = typeof body === 'string' ? utf8(body) : body;
  const pieces = [];
  for (let i = 0; i < b.length || !i; i += 240) pieces.push(b.subarray(i, i + 240));
  return [utf8('ord'), le(pieces.length, 1), utf8(type), ...pieces.flatMap((p, i) => [pieces.length - 1 - i ? le(pieces.length - 1 - i, 1) : [], p])].map((p) => Uint8Array.from(p));
}

/** The older lock, which throws the file away unread. Anybody can put another file of as many pushes in its place. */
export const classicLock = (key, data) => bytes(key.length, key, 0xad, data.map(() => 0x75), 0x51);
export const p2sh = (lock) => bytes(0xa9, 20, hash160(lock), 0x87);

/** The lock of an inscription. Pay `script` to commit. */
export function commitTo(body, key, { committed = true, type } = {}) {
  const data = envelope(body, type);
  const lock = committed ? committedLock(key.pub, data) : classicLock(key.pub, data);
  return { data, lock, script: p2sh(lock), key };
}

/** Spend a commit. `extra` are more inputs, `{ txid, vout, script, key }`, that pay a key's address. */
export function reveal(made, coin, outputs, { extra = [], kind = 1, sequence } = {}) {
  const tx = { inputs: [{ ...coin, sequence }, ...extra.map(({ txid, vout }) => ({ txid, vout }))], outputs };
  const scripts = [bytes(...made.data.map(push), push(signInput(tx, 0, made.lock, made.key, kind)), push(made.lock))];
  extra.forEach(({ key }, i) => scripts.push(bytes(push(signInput(tx, i + 1, key.script, key)), push(key.pub))));
  scripts.forEach((script, i) => (tx.inputs[i].script = script));
  return finish(tx);
}

/** An ordinary payment from coins that pay a key's address. */
export function pay(coins, outputs) {
  const tx = { inputs: coins.map(({ txid, vout }) => ({ txid, vout })), outputs };
  const scripts = coins.map(({ key }, i) => bytes(push(signInput(tx, i, key.script, key)), push(key.pub)));
  scripts.forEach((script, i) => (tx.inputs[i].script = script));
  return finish(tx);
}

/** The same transaction with another file in its reveal: what somebody passing it on can do to the older lock. */
export function swapFile(hex, made, body, type) {
  const { inputs, outputs } = readTx(hex);
  const tail = bytes(...made.data.map(push)).length;
  const script = bytes(...envelope(body, type).map(push), inputs[0].script.subarray(tail));
  const value = (o) => new DataView(o.value.buffer, o.value.byteOffset, 8).getBigUint64(0, true);
  return finish({
    inputs: inputs.map((i, n) => ({ txid: i.txid, vout: i.vout, script: n ? i.script : script, sequence: new DataView(i.sequence.buffer, i.sequence.byteOffset, 4).getUint32(0, true) })),
    outputs: outputs.map((o) => ({ value: value(o), script: o.script })),
  });
}

function finish(tx) {
  const hex = toHex(serialize(tx));
  return { hex, txid: readTx(hex).id };
}
