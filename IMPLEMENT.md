# Implement a Dogecoin name mint

Plain text and JSON are both valid inscription bodies.

Read this, then [spec.md](spec.md). If they disagree, spec.md wins. [rarity.md](rarity.md) is a display score. It is not part of minting.

You are here because a minter wrote a name into an OP_RETURN and the explorer said **Data Embedded in Transaction with Unknown Protocol**. That transaction did not register a domain.

## The bug

This is not a Dogecoin name:

```text
DNS1|reg|example.doge|D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn
```

Hex of that prefix is `444e53317c7265677c` (`DNS1|reg|`). It sits in a nulldata output (`OP_RETURN`, script starting `6a`). Explorers that do not know the prefix file it as unknown embedded data. There is no inscription, so there is no `text/plain` body and no `application/json` body.

Delete that codec. Do not rename `DNS1` to something else and keep the OP_RETURN. Do not wrap the same string in JSON and put *that* in an OP_RETURN.

## What Bitcoin sats names do, and what you do on Dogecoin

Sats names are an `ord` inscription. The name is the inscription **content**. The first one wins. Whoever holds that output owns the name.

Dogecoin is the same object with a different carrier. The name is still inscription content, in plain text or in JSON (`p:"dns"`). Dogecoin Core rejects the Bitcoin witness script (`OP_FALSE OP_IF … OP_ENDIF`) when it is placed in a legacy `scriptSig` (`scriptsig-not-pushonly` / CLEANSTACK). The inscription Dogecoin will relay, and that indexers read, is a **P2SH commit → reveal**:

1. Commit transaction pays a P2SH output.
2. Reveal transaction spends it. The name is pushes inside `vin[0].scriptSig`.
3. One reveal, one name. Inscription id = `<reveal-txid>i0`.
4. The address paid by the reveal’s inscription output owns the name. Spending that output transfers the name. There is no `transfer` opcode.

`vin[0].scriptSig` is push-only. The bytes `6f7264` (`ord`) appear there, not in an OP_RETURN.

## Body (pick one)

**Normal mint.** Content type `text/plain`. Body is the name and nothing else:

```text
example.doge
```

**Mint that also sets records.** Content type `application/json`. Body is one JSON object, UTF-8, no `DNS1`, no pipes:

```json
{"p":"dns","op":"register","name":"example.doge","url":"https://example.com"}
```

`op` may be `register` or `reg`. `p` is the three letters `dns`, lowercase.

**Later record change.** A second inscription, same envelope, content type `application/json`, from the current holder:

```json
{"p":"dns","op":"config","name":"example.doge","url":"https://example.com"}
```

`update` and `upd` mean config. A config is not a second claim of the name. Omitted keys stay as they were. `""` clears a scalar key. `addresses: []` clears extra pay-tos. `txt: null` clears the TXT map. Keys you do not know are ignored.

**Records need the holder’s signature.** Lock a config, a primary, or a JSON register that sets records with the key of the address that holds the name, use the **committed** redeem below, sign with `SIGHASH_ALL`, and reveal within 30 blocks of the commit (spec §5.8). From block 6,550,000 the older `OP_DROP` redeem no longer counts for records. A body that is too big for the committed redeem must be refused, not sent with the older one. A one-time key is fine for a plain name and useless for records: they are ignored, and the fee is spent. Anyone can inscribe to the holder’s address, so landing there proves nothing.

**One transaction.** The whole body has to fit one reveal, about 1,270 bytes (spec §5.0). A DNS body split over several transactions is ignored.

**A site.** `map` says which inscription answers which path, and the config that carries it is the site:

```json
{"p":"dns","op":"config","name":"example.doge","map":{"/":"<inscription_id>","/about":"<inscription_id>"}}
```

If the map is too big for one transaction, inscribe `{"map":{…}}` as a JSON file of its own and send `"site":"<that id>"`. Coming from another site format, read spec §7.2: it is a change of two keys.

**One page changed.** List only that page and point `"/*"` at the map you already have. Always point at the full map, not at the last small one, so readers open two maps however often the site is edited:

```json
{"p":"dns","op":"config","name":"example.doge","map":{"/about":"<new id>","/*":"<id of the full map>"}}
```

A removed page needs a new full map. `/404` is the site’s own error page. [tools/site.mjs](tools/site.mjs) does all of this from a folder.

Optional record keys, all ignored when omitted: `nostr` (64 hex or `npub1…`), `lightning` (`user@host` or `lnurl1…`), `addresses` (up to 8 extra Dogecoin pay-tos), `txt` (short free-form keys).

**A subname.** From block 6,550,000 the holder of `jon.doge` can write `pay.jon.doge` with the same config (spec §5.9):

```json
{"p":"dns","op":"config","name":"pay.jon.doge","address":"D..."}
```

The parent’s holder signs it. It is not a name: nobody claims it, sells it or wears it. Selling `jon.doge` ends all of its subnames, and it can have 100 at a time. To remove one, clear the records it has with `""`. **If you pay names:** a subname pays its own `address` or nobody. Never use the parent’s address or holder instead.

**A pay-to needs a correct checksum.** `address` and every entry of `addresses` is a mainnet address that starts with `D`, `9` or `A` and passes Base58Check. A mistyped one is ignored by every indexer, so check it before you inscribe. `isDogecoinAddress` in [reference/verify.mjs](reference/verify.mjs) does it.

**Write each key once.** If a key is there twice, the last one counts. Use `address`, not `rev` as well.

Two claims of the same name in one block: the earlier transaction wins. A config is judged after the spends in its own transaction, so a config that rides along with a transfer sticks only when its output pays the buyer and the buyer’s key signed it.

Records belong to the holder. Sell or move the name to another address and every record resets, including any set by a JSON register. The new holder inscribes their own config. A move to the same address keeps them.

The Dogecoin address that holds the **register** inscription is the owner. JSON `address` (alias `rev`) is only a pay-to record. It can differ from the holder. It does not mint the name to that address. To mint to someone else, pay the reveal’s inscription output to them.

**Chosen name.** Holding many names does not pick one. The holder inscribes `{"p":"dns","op":"primary","name":"jon.xdg"}` from the address that holds `jon.xdg`. The latest valid one wins. `name: ""` clears it. Sending the name away drops it. Indexers ignore a primary whose owner does not hold that name.

## If you open names

A browser, gateway or arcade follows spec §7.3: the name’s own `site`, then its own `url`, then one step through `cname`, then a page drawn from its records. [reference/resolve.mjs](reference/resolve.mjs) does it with any index; copy it. Never take a pay-to from an alias, show both names when a site came from one, and sandbox every inscribed page.

To check what an index tells you, use [reference/verify.mjs](reference/verify.mjs) with raw transactions from any explorer. [browser/](browser) shows both files at work, with words you can reuse for what is proved and what is not.

## If you publish a folder

A person picks a folder, sees a price, and approves once. No protocol of its own is needed: the files are ordinary inscriptions, and the site is one `config` with a `map` (spec §7.1). This was yourfirstname’s idea, and ARCADE’s app did it first, paying only for what changed.

1. **Pay for a file once.** Hash every file. If an inscription with the same bytes and the same content type exists, use its id, whoever made it. Read it and compare: an index can be wrong. Put equal files in the folder on chain once.
2. **Sign everything as one chain, with the name’s record last.** Pay for each inscription with the change of the one before it. A transaction can’t be in a block before the one it spends, so Dogecoin itself keeps the record from landing before the files. No server has to be trusted with the order. `regtest/scenarios.mjs` plays this.
3. **Lock the record to its file** (spec §5.8) and sign it with the key that holds the name. Never spend the coin that holds the name.
4. **After the first time, write only what changed,** with `"/*"` pointing at the full map. When that no longer fits in a record, inscribe the full map as a file and point `site` at it.
5. **Keep the signed transactions and the new ids before you send the first one.** Then a closed window costs nothing, and a file that is on its way but not indexed yet is not paid for twice.
6. **Pay enough.** Every transaction needs 0.01 Ð per kB, and 0.01 Ð more for each output under 0.01 Ð. Nodes pass on at most 25 unconfirmed transactions in a chain, so send the rest as blocks come in.
7. **Refuse keys and passwords.** Everything is public for good. `privateReason` in [tools/site.mjs](tools/site.mjs) is a start.
8. **Links that start with `/`** leave the site in some gateways. Make them relative in what you inscribe, and say so.

To go back to an older version, write `{"site": "<the id of the older map>"}`. The files never left.

## Envelope bytes

For one short chunk, the pushes **before** the signature are:

```text
PUSH("ord")
OP_1
PUSH(content-type)
OP_0
PUSH(body)
```

Plain `example.doge`:

```text
036f7264
51
0a746578742f706c61696e
00
0c6578616d706c652e646f6765
```

Redeem script. Use the **committed** one. It checks each push, so nobody who relays the reveal can swap the name or a pay-to, and the name ranks by its commit:

```text
<33-byte compressed pubkey> OP_CHECKSIGVERIFY
for each push above, last one first:
    <push> OP_EQUALVERIFY                      if it is 0..20 bytes
    OP_HASH160 <HASH160(push)> OP_EQUALVERIFY  if it is longer
OP_TRUE
```

Exact encoding and test cases: [committed-envelope.md](committed-envelope.md). Older mints use `OP_DROP×n` in place of the checks. Those still count as names, but they rank by the reveal and their content can be changed in flight. From block 6,550,000 they write no records.

Full reveal `scriptSig`:

```text
<pushes above>
<DER signature || 0x01>
<redeem script>
```

Commit output script:

```text
OP_HASH160 <HASH160(redeem script)> OP_EQUAL
```

Reference wallets put the inscription on reveal vout 0 and pay it 100000 koinu (0.001 DOGE). The name sits on the first koinu of the outputs. A fee to a registrar is not required.

Broadcast the commit to Dogecoin Core. Wait for one confirmation, then broadcast the reveal: until the reveal is public nobody can learn the name, and after that nobody can get an earlier commit. The reveal’s input 0 spends the commit output. A public HTTP “push” API that returns a txid which `getrawtransaction` cannot see did not mint anything.

## Name check before you sign

Accept the name only when all of these hold:

- Exactly one `.`. Left part is the label, right part is the namespace.
- ASCII in each part is `[a-z0-9-]` after lowercasing. No underscore, no leading or trailing hyphen.
- No space, `/ ? # @ :`, or a second dot (`a.b.doge` is never a name; in a config it can be a subname, spec §5.9).
- Each part is 1–63 Unicode scalars.
- Non-ASCII scalars are letters, numbers, combining marks, or emoji. Emoji means Unicode 18.0 `Extended_Pictographic`, plus skin-tone modifiers and regional indicators. `⭐.doge` is valid. ASCII `#` and `*` are not.
- Namespace is not `bitmap` and does not start with `dogemap`.
- Hero suffix for a product UI is `.doge`. Other suffixes are still valid names (`jon.eth` is a different name from `jon.doge`).

Store and inscribe the lowercased form (`Jon.Doge` → `jon.doge`). Lowercase only `A-Z`: `Ð` and `ð` are different letters here, and most `toLowerCase()` functions merge them. Write the rest in NFC (`text.normalize('NFC')`).

**Look for a twin.** `❤️.doge` can be typed two ways that look the same, and they are two names (spec §6.1). When the index answers with `twins`, tell the person before they pay for the claim. A wallet does the same before it sends to a name. `lookKey` in [reference/verify.mjs](reference/verify.mjs) makes the key they share.

## Done when

All of these are true on the reveal transaction Core accepted:

- `getrawtransaction <reveal-txid> true` returns the transaction.
- `vin[0].scriptSig` hex contains `036f7264` (`PUSH "ord"`).
- The body push is `example.doge` or the JSON object. It is not `DNS1|`.
- You can point at inscription id `<reveal-txid>i0`.
- The owner is the address holding that output, not a trailing address in an OP_RETURN.

If the only new output is nulldata and the explorer says unknown protocol, the mint failed. Fix the carrier and mint again. The failed transaction did not reserve the name.

## If you index names

- Start from [reference/names.mjs](reference/names.mjs) (reads a body) and [reference/replay.mjs](reference/replay.mjs) (applies every rule to blocks). They are short, and written from the spec alone, so they are a fair opponent for your index.
- Feed your index the blocks in `vectors/chain.json`. They are real transactions: copied names, swapped files, sales, shared coins, fees, burns, stolen signatures. Each one lists the names, holders and records that must come out.
- Know the value of every coin that is spent in front of a name (spec §5.4). In a sale the name is seldom input 0. If you do not know where it went, answer with no owner. Never keep the seller.
- Read only what spec §5.0 says to read, and only `text/plain` and `application/json`. Plain text is anything that does not start with `{`: `1.5` is a name, and a JSON parser makes a number of it.
- Return `status` and `final_after_height` (spec §5.7). A pending name can be sold and still be lost.
- Rank every register with the spec §5.7 key (`W = 30`), live or replaying. A replay keeps the last 30 blocks of P2SH outputs so a committed reveal ranks by its commit, and it voids a JSON register whose `bitworkc` / `bitworkr` claim fails. Ranking a replay by reveal height alone disagrees with a live indexer.
- Count a config, a primary, or records in a JSON register only when the holder’s key signed the reveal (spec §5.8). Without the transaction in hand, do not apply records.
- Ignore a DNS body that was finished by a later transaction (spec §5.0).
- When the register output moves to a different owner, reset every record. A move to the same address keeps them (spec §5.3).
- Check the checksum and version byte of every `address`, not its length (spec §7). Look again at the ones you stored before v1.8.
- Return `twins` with a name: the other registered names with the same look key (spec §6.1). Keep only the names that differ from their own look key in a list; there are few.
- Check yourself against `vectors/conformance.json`: `vectors` for bodies (`sets` is the records one writes), `look_keys` for twins, `sequences` for ownership and records over several blocks, `vectors/chain.json` for the same with real transactions, `site_lookups` for paths in a site map, `site_folders` for maps that build on other maps, `opens` for what a name shows.

## If you sell names

Do not list a name, or take money for it, while its `status` is `pending` (spec §5.7). The seller can have an earlier commit for the same name, and take it back after the sale. It is over after 30 blocks, about half an hour.

## Leave these alone

- Do not register with `dns gift …` or `dns offer …`. Those are optional memos (80 bytes, value 0) on a reveal that **already** has the inscription. `dns gift <message>` is a note. `dns offer <name> <amount> [note]` is a bid ping. Neither moves the name.
- Do not put several names in one inscription body. Extra text after the first token is ignored, not extra mints.
- Do not implement `transfer` or `renew`. Transfer by spending the name UTXO.
- Do not require a yearly payment. Holding the output is ownership.
