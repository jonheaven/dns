// Run: node --test reference/verify.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  checkRecordWriter, claimsName, committedLock, dnsBody, fromHex, hash160, paysAddress, readInscription, readTx, sha256, toHex,
} from './verify.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const { record, txs } = read('../browser/fixtures/wizard.dog.json');
const tx = (id) => readTx(txs[id.slice(0, 64)]);
const words = (bytes) => new TextDecoder().decode(bytes);
const flip = (hex, at) => hex.slice(0, at) + (hex[at] === '0' ? '1' : '0') + hex.slice(at + 1);

describe('hashes', () => {
  it('match Node for every length around a block', () => {
    for (const n of [0, 1, 3, 54, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 7) & 255);
      const want = createHash('sha256').update(bytes).digest('hex');
      assert.equal(toHex(sha256(bytes)), want, `sha256 of ${n}`);
      let ripe;
      try {
        ripe = createHash('ripemd160').update(fromHex(want)).digest('hex');
      } catch {
        continue; // This Node was built without RIPEMD-160; the vectors below still cover it.
      }
      assert.equal(toHex(hash160(bytes)), ripe, `hash160 of ${n}`);
    }
  });

  it('build the committed lock of the spec’s vectors', () => {
    const { vectors } = read('../vectors/committed-envelope.json');
    let checked = 0;
    for (const v of vectors) {
      const key = v.pubkey ?? v.pubkey_hex;
      const pushes = v.pushes ?? v.pushes_hex;
      const redeem = v.redeem ?? v.redeem_hex;
      if (!key || !pushes || !redeem) continue;
      const lock = committedLock(fromHex(key), pushes.map(fromHex));
      assert.equal(toHex(lock), redeem);
      checked++;
    }
    assert.ok(checked > 0);
  });
});

describe('wizard.dog, from its real transactions', () => {
  it('every transaction hashes to its own id', () => {
    for (const id of Object.keys(txs)) assert.equal(tx(id).id, id);
  });

  it('claims the name, and the coin is the holder’s', () => {
    const claim = tx(record.inscription_id);
    const file = readInscription(claim);
    assert.deepEqual([file.type, words(file.body), file.left], ['text/plain', 'wizard.dog', 0]);
    assert.ok(claimsName(words(file.body), 'wizard.dog'));
    assert.ok(!claimsName(words(file.body), 'wizard.doge'));
    const [txid, vout] = record.satpoint.split(':');
    assert.ok(paysAddress(tx(txid), Number(vout), record.owner));
    assert.ok(!paysAddress(tx(txid), Number(vout), 'D8mZsgKwmSQWYRPEMCcm8KzNFj1JVF5UpA'));
  });

  it('the holder’s key signed the record that names its site', () => {
    const reveal = tx(record.config_inscription_id);
    const commit = tx(reveal.inputs[0].txid);
    assert.equal(checkRecordWriter(reveal, commit, record.owner).signed, true);
    assert.equal(checkRecordWriter(reveal, commit, 'D8mZsgKwmSQWYRPEMCcm8KzNFj1JVF5UpA').signed, false);
    const body = dnsBody(words(readInscription(reveal).body));
    assert.deepEqual([body.name, body.op, body.site], ['wizard.dog', 'config', record.records.site]);
  });

  it('refuses a changed payment, a changed signature and another commit', () => {
    const id = record.config_inscription_id.slice(0, 64);
    const commit = tx(tx(id).inputs[0].txid);
    const hex = txs[id];
    const lastOutput = readTx(flip(hex, hex.length - 20));
    assert.notEqual(lastOutput.id, id);
    assert.equal(checkRecordWriter(lastOutput, commit, record.owner).signed, false);
    const sig = hex.indexOf('4730440220') + 40;
    assert.equal(checkRecordWriter(readTx(flip(hex, sig)), commit, record.owner).signed, false);
    assert.equal(checkRecordWriter(tx(id), tx(record.inscription_id), record.owner).signed, false);
  });

  it('reads the start of a file that runs over several transactions', () => {
    const file = readInscription(tx(record.records.site));
    assert.equal(file.type, 'image/png');
    assert.ok(file.left > 0);
    assert.equal(toHex(file.body.subarray(0, 8)), '89504e470d0a1a0a');
  });
});
