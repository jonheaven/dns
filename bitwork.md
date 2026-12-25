# Bitwork — optional proof of work on a txid

**Status:** Normative where a protocol references it (ÐNS `bitworkc`/`bitworkr`, Ð:BOX deploy rules). Ported from Atomicals (`electrumx/lib/util_atomicals.py`, `is_valid_bitwork_string`, `is_proof_of_work_prefix_match`).
**Reference:** dogex `src/indexer/bitwork.rs`, Wow `bitwork` miner. **Vectors:** [vectors/bitwork.json](vectors/bitwork.json).

## Grammar

```text
bitwork = prefix [ "." ext ]
prefix  = 1*64 lowercase hex digit
ext     = integer 0..15
```

A txid (64 hex, **display order** — the way explorers and `getrawtransaction` print it) meets `prefix.ext` when it starts with `prefix` and the next hex digit is `>= ext`. `ext = 0` is the same as no extension. Anything else (uppercase, `.16`, two dots, empty) is invalid.

Expected tries: `16^len(prefix) × 16 / (16 − ext)`.

Dogecoin txids are legacy: they hash the scriptSigs, so every try changes a signed field and
re-signs (ECDSA sign + double-SHA256 ≈ 256 µs on one browser thread, measured with
noble-secp256k1). Grind a version-1 transaction's input `nSequence` (BIP68 does not apply to
version 1) with `nLockTime = 0`; outputs and amounts stay the same.

| Rule | Expected tries | One thread | 8 Web Workers |
| --- | --- | --- | --- |
| `000` | 4 096 | ≈ 1 s | < 1 s |
| `0000` | 65 536 | ≈ 17 s | ≈ 2 s |
| `00000` | 1 048 576 | ≈ 4.5 min | ≈ 35 s |
| `000000` | 16 777 216 | ≈ 72 min | ≈ 9 min |

- `bitworkc` (commit txid): the commit is signed by the user's wallet, so only a wallet that
  holds the key in the page (Wow local wallet) can grind it.
- `bitworkr` (reveal txid): the reveal is signed by the one-time reveal key made in the page,
  so any wallet can use it. Grinding the reveal does not change the commit, so it does not
  change commit-first priority.

## Use

- A claim (`"bitworkc":"0000"` in a body) is checked by the indexer against the commit txid. A claim that is not met **voids the operation** (Atomicals rule).
- A requirement (Ð:BOX `bitworkc` / `bitworkr` on deploy) must be met by every claim's commit / reveal txid, whether or not the claim repeats it.
- With no claim, apps MAY show the leading `0` digits of the commit txid as a badge. That is informational only.

Bitwork is verified from the txid alone. No server issues challenges and nobody is paid.
