# DNS — Dogecoin Names System

**Version:** v1.11 — from block 6,550,000 a name can have subnames such as `pay.jon.doge` (§5.9), and records need the lock that fixes them (§5.8)  
**Ordering:** commit-first (§5.7) — one rule, no activation height  
**Status:** Live — names on chain since February 2023; registration carrier is normative  
**Last Updated:** 2026-12-26  
**Chain:** Dogecoin  
**Protocol Marker:** `p: "dns"` (JSON) or plain `label.namespace`  
**Hero namespace:** `.doge`  
**Public copy:** <https://github.com/jonheaven/dns>

---

## 1. Introduction

DNS maps a human-readable name such as `jon.doge` to records the owner publishes: a Dogecoin address, an HTTPS site, an on-chain HTML inscription, an avatar, and free-form text.

**The names are older than this document.** People have inscribed plain-text names on Dogecoin since the first weeks of Doginals, the way Sats Names did on Bitcoin. The oldest `.doge` names in dogex are from 2023-02-27, and it counts over 1.2 million names, across all endings, inscribed by the end of 2024. `elon.doge`, for example, is inscription [`44501eef…88i0`](https://thedoginalsexplorer.com/inscription/44501eef2b310ac4a3308551c20460fc3f88cd9308325c552f3dd158bd7a0e88i0) from 2023-03-16, block 4,637,029. This document did not create them. It writes down the rules they follow, so that every indexer names the same owner, and defines the records a holder can add. Records came into use later, once there were tools to write them.

Names are **Doginals inscriptions**. The first valid inscription of a given name wins. The product mint is plain text, so the tradeable inscription stays the name itself. The current holder of that inscription UTXO is the owner. Moving the UTXO transfers the name. A later `op:"config"` inscription from that holder updates the site and bio. It does not replace the name.

The mint follows Bitcoin’s Sats Names System: any `name.namespace` can be a name, and plain text is the name inscription. Dogecoin adds `op:"config"` so records can change without rewriting that inscription. The marker is `p:"dns"`. `.doge` is the hero suffix, not a gate. A pay-to address inside JSON is not the owner. JSON `{"p":"dns","op":"register"|"reg",...}` and a later `{"p":"dns","op":"config"|"update"|"upd",...}` are valid inscription bodies.

Optional. Orthogonal to ÐN05, Ð𝕏, ÐPFP, and @ handles. Product UIs MAY show a `.doge` name next to those binds.

`@jon` is not a DNS name. §6 rejects `@`. A holdable handle is its own inscription ([github.com/jonheaven/at](https://github.com/jonheaven/at)): plain text `@jon`, marker `p:"at"`. `jon.at` remains an ordinary open-namespace DNS name and does not create `@jon`.

### If your mint is an OP_RETURN, it did not register

This payload is **not** DNS. Indexers MUST ignore it. It does not create a name, an owner, or an inscription:

```text
DNS1|reg|example.doge|D6jAsjkrEUmi6YPZF29D4vHouqNvThX6Dn
```

UTF-8 hex begins `444e53317c7265677c` (`DNS1|reg|`). Block explorers that do not recognize the prefix label the output **Data Embedded in Transaction with Unknown Protocol**. That label means “nulldata we do not know.” It is not a content type, not a witness, and not a Doginal.

`DNS1` is not a protocol id. `|` is not a field separator. The address at the end is not the owner. The same string is still invalid if it is pasted into an inscription body: `|` cannot appear in a label, and the text is not `label.namespace`.

Bitcoin sats names put the name in an `ord` **witness** inscription. Dogecoin names are that same object — inscription content, first one wins, the UTXO is the name — carried the way Dogecoin Core will actually relay. See §5.

---

## 2. Status and Scope

- **Status:** Live. Names are on chain since February 2023; the rules for records are newer (§16)
- **In scope:** Name grammar, FCFS, plain-text register, JSON config updates by the holder, transfer-by-UTXO, indexer APIs, product gateway
- **Out of scope:** ICANN, UDRP, a public CA, a required desktop TLS helper, yearly rent, OP_RETURN names, the pipe codec `DNS1|reg|…`
- **Compatibility:** Plain-text `label.namespace` inscriptions made before this document are valid registrations, from the first Doginals on. They need no update and no new mint. A JSON register is valid only when it is the first inscription of that name.

---

## 3. Terminology

- **Name:** lowercase `label.namespace` (example `jon.doge`).
- **Label:** the left part (`jon`).
- **Namespace:** the right part (`doge`). Hero product is `.doge`.
- **Subname:** `pay.jon.doge`, a part of `jon.doge` with records of its own (§5.9). Its **parent** is `jon.doge`. It is not a name: nobody can hold or sell it on its own.
- **Register inscription:** the FCFS inscription that created the name. Its UTXO **is** the name.
- **Owner:** P2PKH/P2SH address currently holding the register inscription UTXO.
- **Config:** a later inscription from the current holder. It updates records. It is not the name.
- **Site:** an HTTPS URL (`url`) and/or an inscription id of `text/html` content (`site`).
- **Gateway:** an HTTPS path on a Doginals host (`/n/jon.doge`) that opens the `site` inscription, else shows where `url` goes. Not ICANN DNS.

---

## 4. Design Goals

### Goals

- Names you can hold, sell, and gift — like a Doginal.
- Cheap FCFS from chain data; no registrar account.
- Point a name at a website or an on-chain HTML inscription (`jon.doge` as a site).
- Honor names already inscribed as plain `label.namespace`.
- Deterministic indexers. This document and its vectors decide; dogex is one implementation of them.

### Non-Goals

- OP_RETURN names, including `DNS1|reg|<name>|<address>`. Nulldata cannot be transferred as a Doginal. Gift and offer memos in §13 are the only OP_RETURN this protocol defines, and neither one registers a name.
- Yearly leases / protocol rent (PepeNet). Ownership is the UTXO, not a calendar.
- Making `.doge` resolve in every browser without a helper or gateway. Product MAY ship a local helper later; v1 is the HTTPS gateway.
- Trademark protection.

---

## 5. Envelope format

A registration exists only when the name is the **body of an `ord` inscription**. The content type is `text/plain` or `application/json`: take the part before the first `;`, without white space around it, and compare it without looking at case. With any other content type the inscription is not a DNS body, so a page or a script that starts with `example.com` claims nothing. The lab `dog` marker is for other protocols — DNS MUST use `ord`.

### 5.0 Carrier (normative) — P2SH commit, then reveal

Dogecoin Core rejects a Bitcoin tapscript envelope in a legacy scriptSig (`OP_FALSE OP_IF … OP_ENDIF` → `scriptsig-not-pushonly` / CLEANSTACK). Do not copy that script into `scriptSig`. Do not put the name in an OP_RETURN.

The mint that creates the inscription is two transactions:

1. **Commit.** One output pays a P2SH: `OP_HASH160 <HASH160(redeemScript)> OP_EQUAL`. With the reference redeem below that hash commits to the reveal **key only**, not to the inscription pushes (see the warning after the redeem). With the committed redeem from [committed-envelope.md](committed-envelope.md) it commits to the exact pushes.
2. **Reveal.** Spend that output. `vin[0].scriptSig` is **push-only**. Dogecoin historical indexers read **`vin[0].scriptSig` only**, so one reveal carries one name. The inscription id is `<reveal-txid>i0`. The address that receives the reveal’s inscription output (reference wallets use vout 0) is the owner.

Reference redeem script for the partial that holds the envelope pushes (`n` = how many pushes are in that partial, not how many bytes are in the name):

```text
<33-byte compressed pubkey> OP_CHECKSIGVERIFY OP_DROP×n OP_TRUE
```

> **This redeem does not bind the name.** `OP_DROP` discards every push and a legacy signature never covers a scriptSig, so whoever relays or mines the reveal can swap the envelope pushes (same count) and the transaction stays valid. A config's records can be rewritten in flight this way, and from block 6,550,000 records in such a reveal do not count (§5.8). Wallets MUST use the **committed redeem** for records and SHOULD use it for every name (one `<literal> OP_EQUALVERIFY` or `OP_HASH160 <h> OP_EQUALVERIFY` per push, [committed-envelope.md](committed-envelope.md)). The scriptSig layout is the same, so every indexer that reads this section reads both. Only committed reveals rank by their commit (§5.7); a classic reveal ranks by its reveal.

Reveal `scriptSig`, in order:

```text
<envelope pushes…>
<DER signature || SIGHASH_ALL (0x01)>
<redeem script>
```

**Envelope pushes implementers MUST produce** (doginals.js multipart; this is what the reference indexer tries first). For a body that fits in one chunk:

```text
PUSH("ord")
OP_1                         # parts count = 1
PUSH(content-type)           # "text/plain" or "application/json"
OP_0                         # countdown = 0
PUSH(body)                   # UTF-8 name, or UTF-8 JSON
```

Worked plain-text registration of `example.doge` (`text/plain`). These bytes are the envelope only — the signature and redeem script follow them:

```text
03 6f7264
51
0a 746578742f706c61696e
00
0c 6578616d706c652e646f6765
```

That is `ord`, parts `1`, `text/plain`, countdown `0`, body `example.doge`. A name is registered when a Core-accepted reveal’s `vin[0].scriptSig` contains this envelope and the body parses as §5.1 or §5.2. It is not registered when the only payload is nulldata.

A body in more pieces has a parts count `N`, the content type, then `N` pairs of a descending countdown and a data push (the countdown starts at `N-1` and ends at `0`). A short name is one piece. Wallets cut pieces of 240 bytes.

**What an indexer looks at (v1.9).** Exactly one place in a transaction can hold a DNS inscription. All of these MUST be true, and nothing else in the transaction is looked at:

1. The transaction is not a coinbase.
2. `vin[0].scriptSig` is made only of `OP_0`, pushes of 1 to 75 bytes, `OP_PUSHDATA1` and `OP_1`…`OP_16`. With an `OP_PUSHDATA2` or `OP_PUSHDATA4` anywhere in it there is no inscription. The first Doginals indexer measures those pushes wrongly, so no index that follows it has ever listed one, and no wallet needs them.
3. Its first push is `ord`, and the parts count is at least 1. A number is little-endian and at most 8 bytes.
4. The countdown runs to `0` in this same script.

A `dog` marker, a witness, another input or a later transaction is not looked at. A pointer or any other tag of modern `ord` changes nothing. It does not matter whether the coin already held an inscription: a wallet that happens to spend an old doginal to pay for a name does not lose the name.

Earlier versions of this document also asked for a form without a parts count (`ord`, content type, `0`, body). No Doginals index reads that as an inscription, so nobody could ever hold or sell one. It is not a name.

**One inscription, one transaction.** Doginals can also spread one large body over a chain of transactions. A DNS inscription MUST NOT: a register, config or primary counts only when its whole body is in the `vin[0].scriptSig` of one reveal. Indexers MUST ignore one that is finished by a later transaction. An indexer can then judge every body from a single transaction, and a replay agrees with a live indexer. About 1,270 bytes of body fit with the committed redeem, which is room for every normal record and a site map of roughly 15 pages. A larger map is a file of its own (§7.1), and that file may span as many transactions as it needs.

Broadcast **commit, then reveal**, to Dogecoin Core (`sendrawtransaction` or a proxy that forwards to Core). Wait until Core returns the commit txid before broadcasting the reveal — the reveal spends the commit. A txid from a public relay that never appears in `getrawtransaction` is not a mint.

The reference inscription output value is 100000 koinu (0.001 DOGE) to a standard address. Core does not relay an output below that. When a miner includes one anyway, it is an output like any other. A studio registrar fee on the reveal is product-only (§13) and MUST NOT be required for validity.

A tapscript witness envelope is not a DNS inscription. Dogecoin has no witness.

### 5.1 Plain-text register (normal mint)

Body is valid UTF-8. Take the white space (Unicode `White_Space`) off both ends. If the first character is `{`, it is §5.2. **Anything else is plain text**, also when it happens to be valid JSON: `1.5` is a name and not a number. Indexers MUST take the first word, up to the next white space, and ignore the rest of the inscription. A byte order mark is not white space, so a body that starts with one is not a name.

```text
jon.doge
```

Indexers MUST treat this as a register with empty records. No config fields.

Minters SHOULD claim this way, and write records in a config afterwards (§5.3). The inscription that is the name can never change, and it goes to every later owner. In plain text it is only the name. A JSON register (§5.2) carries its first records in it forever, also after they are replaced or the name is sold. Both are valid.

### 5.2 JSON register (advanced mint)

```json
{
  "p": "dns",
  "op": "register",
  "name": "jon.doge",
  "address": "D...",
  "url": "https://example.com",
  "site": "<inscription_id>",
  "avatar": "<inscription_id>",
  "content": "hello from chain",
  "cname": "jonsite.doge"
}
```

The records in a JSON register count only when the owner signed the reveal (§5.8). A JSON register minted to somebody else still registers the name, with no records.

Required: `p` = `"dns"`, `op` = `"register"` or `"reg"`, `name` a valid name. All record fields are optional. Omit `address` unless the minter is setting a pay-to that can differ from the holder.

`rev` is an alias of `address` (pay-to, not owner). `relay` is an alias of `site`. `website` is an alias of `url`. `insc` / `html` are aliases of `site`. A trailing comma before `}` or `]` is accepted (below).

**One reading of every body.** Two indexers that read the same bytes MUST store the same records:

- **One object.** The whole body is one JSON object, with nothing before or after it. Read it as it is. If that fails, take out every comma that has only JSON white space (space, tab, CR, LF) between it and a closing `}` or `]`, and read it once more. Commas inside a text stay.
- **Limits.** More than 127 levels of objects and lists, or a number too big for a 64-bit float, is not JSON here.
- **`p` and `op`** are compared without looking at the case of ASCII letters. An `op` that is there and is not text, or is not one this document defines, makes the body nothing.
- **`p`, `op`, `name`, `bitworkc` and `bitworkr`** are read at the top level only. `name` is read as it is written: a space in front of it makes it not a name.

- **The same key twice.** The last one counts, at every level: `p`, `op`, `name`, a record, a path in `map`. Indexers MUST NOT refuse a body for it. `{"p":"dns","p":"at",…}` is not a DNS body.
- **A record under two of its names.** Look at the name in the §7 table first, then its aliases in this order: `address`, `rev` · `url`, `website` · `site`, `relay`, `insc`, `html` · `lightning`, `lud16`. The first one whose value is a string is the one that counts. When its value is not valid, the record is ignored. The next name is not tried.
- **The `config` object of §5.3** is merged first, key by key, with the top level winning. Aliases are read after that.
- **Text.** The body is valid UTF-8. JSON with half of a surrogate pair in a `\u` escape (`"\ud83d"` alone) is not JSON here, so the body is ignored.

Indexers MUST ignore keys they do not know. That is how a tool adds its own data without a new protocol (§7.2).

### 5.3 JSON config (update records)

```json
{
  "p": "dns",
  "op": "config",
  "name": "jon.doge",
  "url": "https://example.com",
  "content": "updated bio"
}
```

`op` MAY be `"update"` or `"upd"`. The config inscription is not the name. It does not transfer.

Record fields MAY also sit inside a `config` object. Indexers MUST read that object as the same fields. A top-level key wins when both are present. A body with `p:"dns"`, a valid `name` and no `op` is a config when it writes at least one valid record (a clear counts), and nothing when it does not. It is never a registration.

Dogecoin inscriptions split a large body across 520-byte pushes. Indexers MUST concatenate every body push before parsing. A config that does not fit in one push is still one JSON document. Dropping the last short chunk, or keeping only the last chunk, is non-compliant.

A config counts only when the name already exists and the config inscription’s owner is the holder of the name **after every spend in that same transaction has been applied**. A config in the transaction that gives the name away does not stick to the new owner. The new owner may publish their own config in that transaction (their config output and the name output both pay them) or in a later one. The holder MUST also have signed it (§5.8).

**Records belong to a holding, not to the name.** When the register output moves and the address that can spend it changes (a sale, a gift, a move to another address in the same wallet, or a burn), every record resets to empty, including records set by a JSON register (§5.2), and the name counts as never configured. A move that pays the same address keeps them. A name that is registered and moved in one block starts empty at its new owner too. The reset happens when the spend is applied, so a config in that same transaction that pays the new owner (above) is the new holder’s first config. The old holder’s primary is already dropped (§5.6). This keeps a seller’s `address` record from receiving the buyer’s payments.

Omitted keys do not clear existing values. Set a scalar field to `""` to clear it. Set `addresses` to `[]` to clear extra pay-tos. Set `txt` to `null` to clear the whole TXT map. A TXT value of `""` deletes that one key.

**Order.** Inscriptions are applied in block order: lower height, then lower transaction index, then lower inscription index in the transaction. Registers rank by the §5.7 priority key; a register whose commit does not qualify ranks by this order (so when two such registers share a block, the earlier one wins and the later one is a missed claim). Configs use this order. The last valid config from the current holder wins. An older config replayed after a newer one is ignored. Indexers MUST see earlier writes from the same block before they judge a later one (a write batch that is still uncommitted is not a reason to miss the earlier name).

### 5.4 Transfer

There is no `op:"transfer"`. Spend the register inscription UTXO to the new owner. Indexers MUST resolve owner from the inscription location, not from a protocol opcode. A transfer to a different owner resets the records (§5.3).

**Where a name is (normative, v1.9).** A name sits on one koinu, and that koinu moves the way ordinals do on any chain: first in, first out.

- A new inscription sits on the **first koinu of the outputs** of its reveal, in the first output with a value above 0.
- When its coin is spent, add the values of all inputs before that one to its place in the coin. That is its place in the outputs, counted from the first. So a sale with other coins in front needs the **values of those coins**. An indexer MUST look them up. If it cannot, it MUST NOT keep the last owner: that is the seller, and payments to the name would go on reaching them. It answers with no owner until it knows.
- A place past the last output is in the fee, and goes to the miner **when the block ends**. The coinbase takes the block’s subsidy first, then the fees in the order of the transactions. If the miner claimed less than there was, the name is in no output.
- Two names can come to sit in one coin. Each keeps its own place.
- **The owner** is the address of the output: P2PKH or P2SH. In any other output, or in none, the name has **no owner**. It stays taken, nobody can write its records, and clients MUST NOT pay it. If it later moves to an address again, that address is the owner.
- A P2SH address can hold and sell a name. It cannot write records, because §5.8 asks for the signature of one key.

`op:"renew"` is **not** defined. Ignore it.

### 5.5 Invalid carriers (normative)

Indexers MUST NOT create a name from any of the following:

| What was broadcast | Why it is not a name |
| --- | --- |
| OP_RETURN / nulldata `DNS1\|reg\|<name>\|<address>` | Unrecognized embedded data. No inscription body, no content type, no inscription id. |
| OP_RETURN of the JSON object in §5.2 or §5.3 | Same. JSON counts only as inscription content. |
| `OP_FALSE OP_IF "ord" … OP_ENDIF` inside a legacy scriptSig | Core rejects the input. Nothing is indexed. |
| Inscription body `DNS1\|reg\|…` | Not `label.namespace` and not `p:"dns"` JSON. |
| Pipe fields, `DNS1`, `op:"transfer"`, `op:"renew"` | Undefined. Ignore. |

The only OP_RETURN strings this protocol defines are the memos in §13 (`dns gift …`, `dns offer …`). They ride **beside** a real inscription. They never replace it.

### 5.6 Primary (the name this address wears)

SNS `rev` is a pay-to record on a name. It does not choose which of several names an address displays. Bitcoin’s later `.btc` drafts call that choice `primary-name`. Dogecoin uses one inscription:

```json
{
  "p": "dns",
  "op": "primary",
  "name": "jon.xdg"
}
```

`name` is required and MUST be a valid `label.namespace`, or exactly `""` to clear. When it is missing or is anything else, the body is ignored. This inscription is not a registration and does not transfer the name.

It counts only when all of these are true:

1. `name` is already registered (first inscription won).
2. The primary inscription’s owner is the current holder of that name, and that holder signed it (§5.8).
3. It is the latest such inscription from that holder (higher block, then later in the block). A later valid primary replaces the earlier one.

`{"p":"dns","op":"primary","name":""}` clears the choice. Sending the name away clears it for the previous holder. The new holder does not inherit it, and it does not come back when the name does. A primary from someone who does not hold the name is ignored, so a wallet cannot wear a name it does not own.

One address has at most one primary. A wallet that holds many names wears only the one it set.

---

### 5.7 Priority: commit first (normative)

This is the one ordering rule for every register, from genesis. Pure reveal order would let anyone who sees a reveal in the mempool copy the name into their own commit and reveal and win if they are mined first. So a register ranks by its **commit** position when the reveal proves the commit fixed its content, and by its reveal position otherwise.

**Priority key** of a register, compared as a tuple, lower first:

- `(commit_height, commit_tx_index, commit_vout)` when the reveal is a single-transaction inscription, `vin[0]` is a committed reveal ([committed-envelope.md](committed-envelope.md) §3), and the output it spends confirmed at most **W = 30** blocks before the reveal;
- otherwise `(reveal_height, reveal_tx_index, 0)`.

**Committed reveal (clarified 2026-11-30).** `vin[0]` counts as a committed reveal only when (a) its redeem is the committed lock with a **compressed 33-byte key** (`02`/`03`), and (b) the output it spends is exactly `OP_HASH160 <HASH160(redeem)> OP_EQUAL`. Rule (b) never changes a result in practice (only P2SH commits are looked up, and spending P2SH forces the redeem to hash to the commit), but indexers MUST check it explicitly. Rule (a) is new: a register whose lock used an uncompressed key now ranks by its reveal. Existing rows are not rewritten until an indexer reindexes. The same lock rules apply to Ðatomicals ([jonheaven/datomicals](https://github.com/jonheaven/datomicals) spec §4).

**Rule.** A register for a free name wins. For a taken name, it wins (and the existing register becomes a missed claim) only when its key is lower than the existing row's key and the tip has not passed `existing_key_height + W` (the row is still **pending**). Once a row is past that height it is **final**: no later reveal could still out-rank it, because a commit older than `W` blocks no longer gives priority. Final rows are never displaced. A register with no qualifying commit simply carries its reveal key, so reveal order still decides between such registers.

**Pending means it can still be lost (v1.9).** Until a name is final, somebody with an earlier commit can still reveal and take it. That can be the seller: commit the same name twice, reveal the later one, sell it, then reveal the earlier one. The buyer has paid and the name is gone. No rule can stop this without giving up the protection against copied names, and it is over after 30 blocks, about half an hour. So:

- Indexers MUST return `status`, and `final_after_height` with a pending name.
- Marketplaces and wallets MUST show that a name is pending, and SHOULD NOT let anybody list, buy or pay one until it is final.

**Bitwork.** A JSON register MAY carry `"bitworkc"` (commit txid) and/or `"bitworkr"` (reveal txid), [bitwork.md](bitwork.md). A claim the txid does not meet, or that is not written right, voids the register (logged, not a name). One that is not text is an unknown key and is ignored. Apps MAY show the commit txid's leading zeros as a badge.

**Wallets** SHOULD broadcast the commit, wait for one confirmation, then broadcast the reveal. Before the reveal is public nobody can learn the name; after the commit confirms nobody can get an earlier commit.

**Reorgs** undo displacement: the pre-block row, its inscription→name map and owner index come back.

**API.** `GET /api/dns/name/:name` adds `status` (`pending` | `final`) and `priority { key, from_commit, bound, commit_txid, bitworkc, bitworkr, commit_zeros, final_after_height }`. `key` is the tuple above.

**Indexers built before this rule** stored names in reveal order with no priority key. Such a row is treated as final and never displaced until the indexer reindexes from genesis under this rule.

**One key for every indexer.** An indexer that replays history (a catch-up lane, a second implementation, a rebuild) MUST compute this same key. It keeps the P2SH outputs of the last `W` blocks so a committed reveal ranks by its commit, exactly as a live indexer does. Ranking a replay by reveal height alone is not conformant: it disagrees with a live indexer whenever a committed reveal wins inside the window.

When a replay meets a row that a live indexer wrote from a **later** block, it applies the rule in block order: the earlier reveal is the incumbent, and the later row keeps the name only if its key could have displaced that earlier reveal under the rule above.

A JSON register whose `bitworkc` or `bitworkr` claim the txid does not meet is void everywhere, including in a replay. It is not even a missed claim.

| Vector | Setup | Winner |
| --- | --- | --- |
| Mempool copy | A commits `alice.doge` (committed) at h=1; B copies it with a classic reveal at h=2; A reveals at h=3 | A (key 1 < 2); B becomes a missed claim |
| Late commit | A commits+reveals at h=1; B commits+reveals at h=2 | A |
| Slow reveal | A commits at h=1, reveals at h=33 (> W); B reveals at h=2 | B (A ranks by its reveal) |
| Classic vs classic | A reveals `bob.doge` (classic) at h=1; B reveals it (classic) at h=2 | A (reveal order) |
| Same block | A and B both commit at h=1 (A at tx 1, B at tx 2) and reveal at h=2 | A (lower commit tx index) |
| Window edge | A commits at h=1 and reveals at h=31 (31 − 1 = W) | A ranks by its commit (key height 1); revealed at h=32 it ranks by its reveal |
| Bitwork | `{"p":"dns","op":"reg","name":"erin.doge","bitworkc":"0"}`, commit txid starts `0` | valid; same with `"0000000000"` → void |
| Replay, committed | A commits `carol.doge` (committed) at h=99 and reveals at h=110; B reveals it (classic) at h=100; an indexer replays both | A, the same as a live indexer |
| Replay meets a later row | A live indexer stored B (classic) from h=6,000,000; a replay then reaches A (classic) at h=4,700,000 | A; B becomes a missed claim |

### 5.8 Who may write records (normative)

Anyone can inscribe to anyone’s address, so where a config lands proves nothing about who wrote it. A config, a primary, and the records inside a JSON register count only when the **holder’s own key signed the reveal**. All of these MUST hold:

1. The last push of `vin[0].scriptSig` (the redeem) starts `<pubkey> OP_CHECKSIGVERIFY`, where the key is 33 or 65 bytes. Both §5.0 locks have this form. The push before it (the signature) ends in `0x01`, `SIGHASH_ALL`. Any other kind leaves a part of the transaction open for somebody else to change.
2. `HASH160(pubkey)` is the address hash the inscription belongs to after the transaction.
3. The output `vin[0]` spends is exactly `OP_HASH160 <HASH160(redeem)> OP_EQUAL`, and it confirmed at most **W = 30** blocks before the reveal (the §5.7 window).

4. **From block 6,550,000 (v1.9):** the redeem is the committed lock, byte for byte ([committed-envelope.md](committed-envelope.md) §2 and §3).

Rule 3 is what makes rule 1 true: a confirmed spend of that output had to pass the `OP_CHECKSIGVERIFY`.

**Why rule 4.** With the older lock the holder’s signature covers the transaction and not the file in it. Whoever passes the reveal on, a miner included, can put another file of as many pushes in its place: the holder’s own config, with somebody else’s `address`. The result is a valid transaction with the holder’s real signature, and no indexer can see the difference. The committed lock makes Core refuse it. The date gives wallets time to change. Records written with the older lock before that block keep counting, and rule 4 never decides who owns a name.

Paying for the commit is not a signature. A stranger can ask for a payment to a P2SH address that is really the commit of a record. An ordinary input of the holder’s elsewhere in the transaction is not one either: listing signatures can be reused in a transaction the holder never saw.

A write that fails this is ignored. It does not clear or change anything. A plain-text register has no records, so this rule never decides who owns a name.

An indexer that has only the inscription body, and not its transaction, MUST NOT apply records from it.

**Wallets** MUST lock record inscriptions with the holder’s key, not a one-time key, use the committed redeem, and reveal within 30 blocks of the commit. When a body is too big for it, the wallet MUST refuse it and not fall back to the older lock.

### 5.9 Subnames (normative, from block 6,550,000)

The holder of `jon.doge` can give parts of it records of their own. Each part is one ordinary config that names it:

```json
{
  "p": "dns",
  "op": "config",
  "name": "pay.jon.doge",
  "address": "D..."
}
```

`pay.jon.doge` is a **subname** and `jon.doge` is its **parent**.

1. **Form.** Exactly three parts with a `.` between them. Each part follows §6 on its own, and the last two together are a valid name. `a.b.jon.doge` is nothing.
2. **Who writes.** The parent is registered, and its holder made the config: §5.3 and §5.8 apply with the parent in place of the name. Nobody else can create, change or remove a subname.
3. **Only a config.** A subname in a register, in a primary or as plain text is nothing. It cannot be claimed, held, listed or sold.
4. **It exists while it has a record.** Records are the ones in §7, and a later config changes only the keys it has. Clear the last one and the subname is gone. It takes nothing from its parent: a record it does not have is empty.
5. **It goes when the parent’s records go.** A new owner (§5.3), or another claim that takes the parent while it is pending (§5.7), ends every subname. A move that pays the same address keeps them. Nothing brings the old ones back; the new holder writes their own.
6. **At most 100 at a time.** A config that would make one more is ignored, until another is removed.
7. **From block 6,550,000.** Before it, a config that names a subname is ignored, and it does not start to count later.

A config for a subname does not change its parent, and does not make the parent count as configured.

**Paying one.** A subname pays its own `address` and nothing else. When it has none, a wallet MUST refuse. It MUST NOT pay the parent’s `address`, the parent’s holder, or an alias. Somebody who types `pay.jon.doge` means that one, and a guess can send money to the wrong person.

**Showing one.** An app that shows a subname MUST show its parent, and MUST NOT show it as something its user owns. The parent’s holder can change or remove `alice.club.doge` at any time, and it ends when `club.doge` is sold. An app that lets a holder give one to somebody else MUST say so to both.

**What a subname opens** is §7.3, from its own records. A `cname` can name the parent or any other name, and never a subname.

**Why this way.** It is one more use of a config, so there is no new operation, no new signature and nothing extra to trust. One inscription for each subname means that changing one does not rewrite the others, and that a list never outgrows its transaction. A sale resets them for the reason it resets `address`: `pay.jon.doge` must not go on paying the seller. The limit keeps one name from making every index do endless work.

---

## 6. Name rules

Indexers MUST:

1. Lowercase the name (ASCII).
2. Split on the first `.` into exactly two parts: `label` and `namespace`.
3. Reject (ignore) anything else — no `a.b.doge`, no leading/trailing dots. `a.b.doge` is never a name; in a config it can be a subname (§5.9).

**Label** and **namespace** follow Bitcoin SNS spirit with DNS-like ASCII hygiene:

- **Non-ASCII** is a letter, a number, a combining mark (`M`), or an emoji. ASCII punctuation is not a name character.
- **Emoji** means Unicode `Extended_Pictographic` (UTS #51 emoji-data, Unicode 18.0, 2026-01-30), plus `Emoji_Modifier` (skin tone) and `Regional_Indicator` (flags). Joiners have one place each: ZWJ (U+200D) stands between two emoji (a U+FE0F may stand in front of it); U+FE0E and U+FE0F stand after an emoji, or between a digit and U+20E3, the keycap. A hand-listed block range is not conformant: it drops emoji that live outside those blocks. `⭐` (U+2B50) is a name character. `⭐.doge` is a valid registration.
- Do **not** substitute the binary property `Emoji=Yes`. That property also marks ASCII `#`, `*`, and digits, which stay outside the name character set.
- **ASCII** only `[a-z0-9-]` after **fullwidth ASCII fold** (U+FF01..FF5E → ASCII). Letters indexed lowercase. **No underscore** (avoids `self.total_supply`). **No apostrophe** — straight `'`, curly `’` `‘`, or modifier `ʼ`. Hyphen ok mid-label (`doge-labs`), not leading/trailing.
- No `/ ? # @ :` or path strings like `d.gg/invite`. A leading `@` and no dot is the @ handle protocol, not a label. Indexers MUST keep rejecting it here.
- Reject whitespace, controls, and every character that draws nothing: Unicode `Default_Ignorable_Code_Point`, apart from the joiners above in their place.
- Reject the 31 characters that read as a dot or a slash, listed in [`data/dot-slash-lookalikes.txt`](data/dot-slash-lookalikes.txt), and U+FF0E, the fullwidth full stop. U+FF0E is refused, not folded into a dot.
- **Unicode version.** The character data is Unicode 18.0. Many libraries still have 17.0. They give the same answer for every character that 17.0 knows, and refuse the ones it does not. An indexer SHOULD say which version it runs, and MUST judge the affected names again when it moves to 18.0.
- Cap each part at **63 Unicode scalars**.
- Stored form is folded + lowercased so `Ｊｏｎ.doge` and `jon.doge` are one name.
- **One script per part, with the East Asian sets.** Take every letter and every non-ASCII number in the part (ASCII `a-z` is Latin) and look up its Unicode 18.0 Script_Extensions. Digits, hyphen, combining marks, and emoji are ignored. The part is accepted when all of them fit one script, or Latin + Han + Hiragana + Katakana, or Latin + Han + Bopomofo, or Latin + Han + Hangul. This is the UTS #39 “Highly Restrictive” profile and it is the same rule as the @ spec §6 item 7. `犬かぼす.doge`, `東京tower.doge`, `ラーメン.doge`, and `김치.doge` are names. A part that mixes Latin `j` with Cyrillic `о` is rejected. This is the homoglyph control. Do not fold Cyrillic or Greek onto ASCII — that would let a lookalike squat the Latin name.
- A name that is entirely an ASCII lookalike in another script (Cyrillic `сорех.doge`) is still a distinct name. Indexers MUST set `confusable: true` on it. The lookalike table is `data/ascii-lookalikes.txt` in this repo, one list for DNS and for @ handles; the label never rejects. Product UIs SHOULD show a lookalike warning and SHOULD prefer ASCII in search suggestions. The stored key does not change.

### 6.1 Twins: names that look exactly the same (v1.8)

Unicode can write one picture in more than one way. `café.doge` can end in `é` (U+00E9), or in `e` and a separate accent (U+0065 U+0301). `❤️.doge` can be U+2764, or U+2764 U+FE0F, which is what phones type. On a screen nobody can tell them apart, and under the rules above they are different names that can have different holders.

**The look key** of a name is the name after these three steps, in this order:

1. Remove every U+FE0E and U+FE0F.
2. Convert to Unicode Normalization Form C (NFC).
3. Lowercase ASCII letters.

Two registered names with the same look key are **twins**.

**Twins never change who owns what.** Each one is still its own name, and its first valid register still wins. Merging them now would take a name away from somebody who paid for it, so the answer is to say it out loud instead:

- Indexers SHOULD return `twins` with a name: every other registered name with the same look key. They SHOULD return it for a name nobody holds too, so a mint page can say so before anybody pays.
- Wallets SHOULD warn before paying a name that has a twin, and show the address. Mint pages SHOULD warn before claiming one.
- Clients MUST look up the exact name they were given. They MAY offer a twin. They MUST NOT pay or open one on their own.
- Wallets SHOULD write new names in NFC, and leave emoji the way the keyboard typed them.

`confusable` is something else: letters of another alphabet that resemble ASCII. A name can be both. Names in plain `a-z`, `0-9` and `-` are their own look key. The one character that can still give them a twin is `K` (U+212A, the Kelvin sign), which NFC turns into the letter K. `vectors/conformance.json` has `look_keys`.

Open namespaces mean SNS-style leftovers like `readme.md`, `1.dogimap`, and doge-speak `such.123` can mint — intentional FCFS. No reserved-label list.

**Carve-outs (Dogecoin-native only):** `bitmap` and `dogemap` / `dogemap*` (ÐMaps). Do **not** denylist other `*map` or digit suffixes — that fights reverse names and open SNS.

Product UIs SHOULD default new registrations to `.doge`, and MAY feature **doge-speak** names (`such.jon`, `very.cool`, `doge.you`) where the meme word is the **left** label. That is the same `label.namespace` grammar — not a second protocol. `such.jon` and `jon.such` are different names.

Indexers MAY expose `GET /api/dns/list?prefix=such` (match on the left label) so product browse does not treat every right-hand word as a first-class TLD in the UI. Suffix `namespace` indexing is unchanged.

---

## 7. Records

Values are text unless the table says otherwise. White space is taken off both ends first. `""` clears. A length counts **characters** (Unicode scalars), not bytes, so an emoji is not four letters. A value that is not valid is ignored: it is not repaired, and it does not clear what was there. An **inscription id** is 64 hex characters, `i`, and a number of at most 10 digits with no leading zeros; it is stored in lowercase. A **link** has no white space and no control characters, and something other than `/` after its `//`.

| Field | Meaning | Validation |
| --- | --- | --- |
| `address` | Pay-to. SNS calls this `rev`. Not the owner, and not the name the address displays. Resets when the name changes owner (§5.3). | A Dogecoin address with a correct checksum (below) |
| `url` | Off-chain website | Starts with `http://` or `https://`, max 512 chars. Without one the value is ignored, not repaired. Wallets SHOULD add `https://` to `example.com` before they inscribe |
| `site` | On-chain site. SNS calls this `relay`. | Inscription id `txid` + `i` + index |
| `avatar` | Image inscription or URL | Inscription id or `https://` URL, max 128 chars |
| `content` | Bio / text | UTF-8, max 280 chars |
| `banner` | Profile background image | Inscription id or `https://` URL, max 128 chars. Same rules as `avatar` |
| `featured` | Pieces the holder shows first on a profile | Array. The first 6 different valid inscription ids count, in display order. None valid: ignored. `[]` clears. An id the address no longer holds is still a valid record; clients SHOULD skip it when drawing |
| `cname` | Alias: the name whose site this one shows when it has none of its own (§7.3) | Valid name, stored as §6 says. This same name is ignored |
| `nostr` | Nostr pubkey | 64 hex characters, or `npub1…` of 63 characters whose bech32 checksum matches. Stored in lowercase |
| `lightning` | Lightning address | `user@host`: the user is 1 to 64 of `a-z0-9._+-`, the host at most 128 with a dot in it. Or `lnurl1…` whose bech32 checksum matches, up to 1024 characters. Stored in lowercase. Alias `lud16` |
| `addresses` | Extra pay-tos | Array. The first 8 different valid addresses count, each checked like `address`. `address` stays the primary. When none is valid the record is ignored. `[]` clears |
| `txt` | Free-form notes | Object of at most 8 keys. With more than 8 the whole record is ignored, because which 8 come first depends on the reader. Key is `[a-z0-9-]{1,32}`, exactly. Value max 280 characters. Later configs overlay per key. `null` clears the map |
| `tlsa` | **Reserved.** Optional DANE certificate pins | Array of up to 4 strings `"<usage> <selector> <matching> <hex>"`: usage `2` or `3`, selector `0` or `1`, matching `1` (64 hex) or `2` (128 hex), lowercase. `[]` clears |

Every record is the current holder’s. All of them reset to empty when the name changes owner (§5.3). After a sale, a wallet that resolves `jon.doge` pays the owner address until the buyer writes a config. It never pays the seller’s old `address`.

**A valid address (v1.8).** After taking off spaces around it, the value decodes as Base58Check to 21 bytes: version `0x1e` (starts with `D`) or `0x16` (starts with `9` or `A`), then the 20-byte hash. The four checksum bytes MUST match. Anything else, such as one wrong letter, a Bitcoin address or a testnet address, is ignored like any other invalid value. It does not clear or replace the `address` that was there. Before v1.8 only the length was checked, so a typo became a pay-to that nobody could spend from. An indexer that stored records under that rule MUST check them again. Wallets MUST check the checksum themselves before paying, whatever the index says.

`url` is the PepeNet-style “point your name at a website.” `site` is “put a site on chain” (HTML Doginal). A name MAY have both. Then `site` opens, and the client offers `url` beside it (§7.3).

### 7.1 Sites with more than one page

A site map is a JSON inscription with a `map` object: which inscription answers which path.

```json
{
  "p": "dns",
  "op": "config",
  "name": "jon.doge",
  "map": {
    "/": "<inscription_id>",
    "/about": "<inscription_id>",
    "/style.css": "<inscription_id>"
  }
}
```

- `map` has 1 to 2,000 entries. Every key starts with `/`, is at most 256 UTF-8 bytes, and has no whitespace, control character, `?`, `#`, `\`, or `.` / `..` segment. Every value is an inscription id. One bad entry voids the whole map.
- A config or JSON register with a valid `map` and no `site` key sets the `site` record to **its own inscription id**. If `site`, or one of its other names, is there as text, it decides, also when it is not valid, and `"site":""` clears.
- `site` MAY also point at a JSON inscription with a valid `map`, such as `{"map":{…}}`. A large map is inscribed as a file of its own and `site` points at it.
- A reader takes the map from a DNS body exactly as an indexer does: the trailing commas of §5.2 are fine, and a `map` inside the `config` object of §5.3 counts when there is none at the top level.
- When `site` names an inscription with no valid map, that inscription is the site, as before.

**Lookup.** For `/`: `map["/"]`, then the path in the body’s optional `entry` string (a missing leading `/` is added), then `/index.html`. For any other path: the exact path, the path without a trailing `/`, that plus `.html`, that plus `/index.html`. Otherwise not found.

**Folders.** A key that ends in `/*` is a folder, and its value is another inscription with a map. A path that the map does not answer by the lookup above is answered by the **longest** folder it is in: the reader takes the folder’s name off the path and looks the rest up in that map, by these same rules.

```json
{
  "p": "dns",
  "op": "config",
  "name": "jon.doge",
  "map": {
    "/about.html": "<the new page>",
    "/games/*": "<a map of its own>",
    "/*": "<the map you had before>"
  }
}
```

- **Pay only for what changed.** `"/*"` pointing at the last map keeps every page it has. This config replaces one page of a site of any size, in one small inscription.
- **Share files.** Many sites can use one folder of pictures, fonts or code that is already on chain.
- `/games` and `/games/` are both the front page of `/games/*`.
- The longest folder decides alone. When its map has no such page, the page is not found, so a new folder fully replaces an old one.
- A folder whose inscription has no valid map is one page that answers every path in it, the way a `site` without a map is one page.
- A reader opens at most **8** maps for one path, counting the first. Past that the path is not found. Maps cannot loop: an id is the hash of its transaction, so an inscription can only name ones made before it.
- To take a page away, publish a map that does not use `/*`.

Indexers do nothing for folders. `"/games/*"` is a valid key like any other, and an indexer that knows only the rules before v1.7 stores the same records.

**The site’s own error page.** When a path is not found, the answer to `/404` is shown in its place, if the site has one. A gateway sends it with status 404.

`vectors/conformance.json` has these lookups as `site_lookups` and `site_folders`.

An inscription never changes, so a map is one finished version of a site. Changing a page is a new inscription and a new map. Going back is pointing `site` at the old map. After a sale the `site` record resets like every other (§5.3); the buyer may point at the old map again.

A gateway SHOULD serve a map from a path that ends in `/`, so relative links between the site’s own files work. Links that start with `/` leave the site unless the gateway gives each name its own host.

`tlsa` is optional. It carries DANE TLSA associations (RFC 6698 / RFC 7671 presentation form) for the
HTTPS server behind `url`, or for a local TLS helper that serves `https://<name>` (§10, §15). A client
that supports it MUST NOT accept a certificate that matches none of the entries; a client that does not
support it ignores it (dogex does not store it yet). It is a record like the others: it changes nothing about who owns the name, and an
invalid value is ignored like any other invalid record field. Example:
`"tlsa":["3 1 1 0c72ac70b745ac19998811b131d662c9ac69dbdbe7cb23e5b514b56664c5d3d6"]`.

`subdomains` and its alias `merkle`, which v1.8 to v1.10 reserved, are no longer records. They are unknown keys, and indexers ignore them. Subnames are §5.9.

### 7.2 Building on DNS from another tool

A site builder, arcade, browser or wallet can put its own features on a name without a new protocol.

**`p` names the protocol. `op` names the action.** Sats Names writes `{"p":"sns","op":"reg"}` and DRC-20 writes `{"p":"drc-20","op":"deploy"}`. One look at `p` tells an indexer whether a body is its business. An action in `p`, such as `"p":"deploy"`, says what to do but not whose rules apply, and any protocol that deploys something could claim it. A site for a DNS name is a record of that name, so it is `"p":"dns","op":"config"`.

Keeping the site in the name’s own records also means one answer to each question. The same signature rule covers the site and the pay-to (§5.8). The same sale resets both (§5.3). The newest config wins, with no second list to compare it to.

**From a site manifest to a DNS config.** A manifest that already has `name` and `map` needs two changes: `p` becomes `dns`, and `op` is `config`.

```json
{
  "p": "dns",
  "op": "config",
  "name": "jon.doge",
  "v": 2,
  "entry": "/index.html",
  "map": {
    "/index.html": "<inscription_id>",
    "/about.html": "<inscription_id>"
  },
  "sha256": { "/index.html": "<hex>" }
}
```

| Manifest key | In DNS |
| --- | --- |
| `name`, `map`, `entry` | Read as they are (§7.1) |
| `v`, `sha256`, any other key | Ignored by indexers, free for the tool’s own use. An inscription id already fixes the bytes of a file |
| `mount` (another manifest under a path) | A folder: `"/lib/*": "<id of a map>"` (§7.1) |
| “Adopt the old site” after a sale | `{"p":"dns","op":"config","name":"jon.doge","site":"<id of the old map>"}` |
| Pages as text inside the record | Inscribe each page and list it in `map` |

The other rules are the ones every config follows: the holder’s key signs the reveal (§5.8) and the body fits one transaction (§5.0).

**New keys.** Pick a key another tool will not pick, such as `mytool_theme`. For a small value that every DNS indexer should store and return, use `txt`. A key that other software must understand belongs in this document: open an issue at <https://github.com/jonheaven/dns/issues>.

### 7.3 What a name opens (normative)

Every browser, gateway and wallet that opens a name does this, in order, so the same name opens the same thing everywhere:

1. **Its own `site`.** The site map’s answer for the path (§7.1), or the one inscription.
2. **Its own `url`.** Show the visitor where it goes. They continue; the client does not jump blind.
3. **Its alias.** When it has neither, and `cname` is another registered name of the same kind, use that name’s `site`, else its `url`.
4. **Its own records.** Otherwise draw a page from them, or say the name has no site.

**Why the site comes first (v1.10).** What is on chain can be checked by anybody and stays the way the holder signed it. An ordinary website can change, go away, or watch who visits. A name should not send people there when it has a site of its own. Until v1.9 `url` came first. A holder who wants visitors to go to the website clears `site` with `""`.

**When a name has both,** the site opens and the client SHOULD offer the `url` of the same name next to it, saying that it is an ordinary website. When `site` came from an alias, that is the alias’s `url`. A path the site does not have is a page that is not found; it does not fall back to `url`.

**Why an alias.** It lets somebody else run your site without holding your name. A valuable name can stay in cold storage. Its holder signs once: `{"p":"dns","op":"config","name":"jon.doge","cname":"jonsite.doge"}`. From then on they update `jonsite.doge` from an everyday wallet. Whoever takes over that wallet can change the site, and cannot touch `jon.doge` or its payments.

**An alias lends its `site` and `url` and nothing else.**

- **One step.** The alias’s own `cname` is never followed, so names cannot loop.
- **No payments.** A wallet MUST NOT follow `cname` to find where to pay. `jon.doge` pays its own `address`, else its holder.
- **No other records.** Bio, avatar, links and the rest stay the name’s own.
- A `cname` that names itself, a name nobody holds, or a name with neither `url` nor `site` is the same as no alias.

**A subname** (§5.9) opens by the same steps, from its own records. `www.jon.doge` can have `"cname":"jon.doge"`. When nobody wrote the subname, say that `jon.doge` has no such subname. A client MUST NOT open the parent in its place, and MUST NOT offer it as a free name to claim.

**What a client must do.**

- Show the name on screen in a place the page cannot draw over. When the site came from an alias, show both names: its content is the other holder’s.
- Run inscribed pages in a sandbox with no access to the client’s own origin, storage or wallet (§11).
- Never load a `url` inside that sandbox, or under a mark that says a page was checked against the chain. It is another website: open it as one, apart from the inscribed pages.
- Where a holder sets an alias, say that whoever holds the other name decides what visitors see, also after that name is sold.

[`reference/resolve.mjs`](reference/resolve.mjs) is these steps in one file with no dependencies, in the public domain. It works with any index. `vectors/conformance.json` has them as `opens`.

---

## 8. Indexer state

For each name:

- `name`, `namespace`
- `inscription_id` (register)
- `sequence_number`, `inscription_number`, `height`, `timestamp` of the register
- `records` from the winning register, then any later config from the current holder; empty again after every change of owner (§5.3)
- `owner` from the register inscription’s current `owner_hash160` / satpoint
- `subnames`: up to 100, each with records of its own; empty again whenever `records` is (§5.9)
- `primary` for an address: the latest valid §5.6 inscription, cleared when that address no longer holds the name
- `twins`: the other registered names with its look key (§6.1). Worked out from the names alone, so it can be built at any time without a replay
- `supply` for that namespace and label length: how many names of each charset are taken, plus the finite ASCII pool (`26^n` letters, `10^n` digits, `36^n` letters-and-digits) for lengths 1–6. Emoji and 7+ have no cap. This is remaining supply, not a price rank.

**FCFS:** the register with the lower §5.7 priority key wins — its commit position when bound and committed within 30 blocks, else its reveal position. A later register does not change the owner. Indexers keep that later inscription as a missed claim (`dns_lost`) so a name page can show how many copies lost the race. Two registers in one block are not a tie the later write may overwrite.

**Reorg:** delete names created in the rolled-back block, and restore any row a rolled-back register displaced (§5.7).

A pending row (§5.7) can be displaced by a lower key; a final row cannot.

Indexers MUST NOT treat a config inscription as a second name.

---

## 9. HTTP (dogex)

Chain truth:

| Method | Path |
| --- | --- |
| GET | `/api/dns/status` |
| GET | `/api/dns/list?namespace=doge&offset=&limit=&hasContent=&pattern=&market=&signals=` |
| GET | `/api/dns/recent?limit=` — newest registrations (activity feed) |
| GET | `/api/dns/stats/audit` — holders, patterns, lengths, market counts, missed FCFS |
| GET | `/api/dns/offers?limit=` — names with on-chain bids, busiest first |
| GET | `/api/dns/name/:name` |
| GET | `/api/dns/name/:name/claims` — later registers that lost FCFS |
| GET | `/api/dns/address/:address` |
| GET | `/api/dns/primary/:address` — chosen name, or `name: null` |
| GET | `/api/dns/resolve/:name` |

`/api/doginals/dns/name/:name`, `/namespace/:ns`, `/stats` remain; they MUST return the same record object plus owner/records (additive).

`name/:name` answers a subname too (§5.9): `{ name, parent, subname: true, records, payAddress, parentOwner, config_inscription_id, … }`. `payAddress` is its own `address` or `null`, and `owner` is always `null`, so an app that would pay the holder finds nobody to pay. A subname without records is a 404. For a name, `subnames` lists the labels it has.

`resolve` is an alias of `name` with `ok` / `available` for product clients. `available` is never `true` for a subname. An available name still includes `supply` for that length so a mint screen can show how many are left before the claim. Both carry `twins`, an array of names that look exactly the same (§6.1), empty when there are none.

---

## 10. Product (command.dog + doginals.lol)

command.dog MAY probe `url` (HEAD/GET, short timeout, no private IPs) and attach `live: true|false` to a directory. That probe is **not** chain truth.

Storefront ([doginals.lol](https://doginals.lol)):

- `/names` — search, register, recent claim feed, explore, my names (primary)
- `/names/stats` — holder, pattern, and missed-FCFS audit
- `/names/:name` — name profile + point-at-site. The name is shown as the same domain card as the inscription page, including how many later claims missed FCFS
- `/dns` · `/dns/:name` — same product (tech mirror)
- `/n/:name` and `/n/:name/<path>` — gateway: show where `url` goes before following it, or frame the `site` inscription or site map; with neither, a page drawn from the records
- `/names/page?name=:name` — the holder edits that page or builds a site; saving is a config inscription (§5.3)

A local TLS helper that makes `https://jon.doge` open in the address bar is **optional product**, not protocol. v1 MUST work with the HTTPS gateway alone.

Wallet: Wow Local Browser Wallet. Sign with `signInscriptionTxs` (P2SH commit → reveal). Broadcast command.dog → Core. Never public relays.

---

## 11. Security

- FCFS is economic (fee + squat). There is no UDRP.
- Mempool copying: a classic reveal can be copied and out-raced. Use a committed reveal and wait for the commit to confirm (§5.7).
- In-flight rewriting: the classic redeem (§5.0) lets a relayer swap envelope pushes. The committed redeem prevents it, and from block 6,550,000 records need it (§5.8).
- A name can be sold and then taken back while it is pending (§5.7). Wait until it is final.
- An index that does not know the values of a sale’s inputs would keep the seller as owner (§5.4). No answer is better than that one.
- One signature that covers less than the whole transaction does not write records (§5.8).
- Stolen keys transfer the name. Same as any Doginal.
- Anyone can inscribe to the holder. Only the holder’s signature writes records (§5.8). Without that rule a gift could replace a name’s `address` and take its payments.
- A sale resets the records (§5.3). A seller cannot leave an `address` record behind to catch the buyer’s payments.
- Two names can look exactly the same on screen (§6.1). Whoever holds the second one can wait for payments meant for the first. Clients warn; the address on the approval screen is what is really paid.
- A pay-to with one wrong letter would lose every payment sent to it. The checksum catches it (§7).
- A subname looks like somebody’s own name and is not. The parent’s holder can change where `alice.club.doge` pays at any time, and a sale of the parent ends it. Apps say so, and refuse to pay one with no `address` (§5.9).
- `url` / `site` can phish. The gateway MUST show where a `url` goes and let the visitor continue (§7.3). It MUST NOT redirect on its own, and MUST sandbox on-chain HTML (`iframe` sandbox).
- Live probes MUST block loopback, RFC1918, link-local, and metadata IPs (SSRF).
- A site map runs inscribed HTML. Every file of it MUST get the same sandbox as a single-page `site`.
- Config from a non-owner is ignored (not an error that forks the name).

---

## 12. Examples

See [`examples/`](examples/) and [`vectors/conformance.json`](vectors/conformance.json).

---

## 13. Product notes (not protocol)

Studio mint UIs (`/names`, mirror `/dns`) MAY attach a registrar fee on the register reveal
(e.g. 1 DOGE to an operator house address). That fee is **product-only**. Indexers MUST
NOT require it for a valid FCFS register. DIY / CLI mints without the fee remain valid.

A checkout of several names is one or more commit transactions, each with one P2SH
output per name, then one reveal per name. One commit carries at most 20 names.
Dogecoin Core rejects a mempool package past 25 transactions, and 20 leaves room
when the funding coin is still unconfirmed. A larger cart is several of those
payments in one wallet approval. Each payment spends a different confirmed coin,
so a single fat coin has to be split and that split has to confirm before the
payments are signed. The mint page accepts a pasted list (spaces, commas, or lines). Taken
and invalid names are dropped before they enter the cart. A word with no dot is claimed in
the `.doge` namespace. Dogecoin historical indexers read `vin[0].scriptSig` only, so one reveal
carries one inscription. Extra lines in a plain-text body are not extra registrations.

A gift message is a value-0 OP_RETURN on the reveal: `dns gift <message>` (80-byte cap,
message clipped). It is not part of the name. The gift inscription body is the plain name
only. Site, bio, and other records are a JSON register the minter keeps, or a later
`config` from the holder. Indexers MUST ignore the OP_RETURN for FCFS. A list of
other `label.namespace` tokens in an inscription body is not a gift message and not a mint.

**`.doge` on other systems (not protocol).** DogeNet, the Dogecoin deployment of PepeNet, keeps its
own name registry, and it can also hold `.doge` names. The same label can have different holders in
DNS and in DogeNet. DNS ownership is decided only by this spec (permanent names, commit-first priority,
§5.7); a DogeNet registration never changes a DNS name, and DNS never reads DogeNet state. Products that
show both SHOULD label the source of every record and MUST NOT merge records across the two systems. A
user who wants one name in both registers it in both. A DANE-aware DogeNet browser can use a DNS name's
`tlsa` record when that browser resolves the name through DNS.

Offers are product attention signals: a micro DOGE payment to the current owner plus an
OP_RETURN that states the bid the buyer is willing to pay. The bid amount is not sent as
the payment. They do not transfer the name and are not indexed as DNS ownership ops.

---

## 14. Name rarity (product overlay)

Deterministic trait → score → tier → clubs for every `label.namespace`.
Works on unminted names. Not an on-chain field. See [`rarity.md`](rarity.md)
(`rarity-v1`). Tier names match Rare Koinu: mythic → … → common.

## 15. Deferred

- Wildcard ICANN-style `*.doge.dogecoin.dog` host
- Desktop TLS helper (PepeNet-desktop analogue)
- ÐMP name market UI (the inscription is already listable)
- Subnames that somebody else can hold or sell. The ones of §5.9 always belong to the parent’s holder
- Escrow / atomic accept-offer settlement
- Empirical `#rank / supply` sort among taken names (dogex publishes remaining ASCII supply per namespace and length; it does not order one name ahead of another)

## 16. Changelog

- **2026-12-26, no rule change.** New §17: whose ideas these are. Several parts of v1.5 to v1.11 follow work the ARCADE team did first, and this document had not said so.

- **v1.11 (2026-12-26).** §5.9: subnames. From block **6,550,000** the holder of `jon.doge` can give `pay.jon.doge` its own records, with the config they already use. The same rules decide who may write and when it resets, and no name, owner or record of a name changes. An indexer that does not follow it still agrees on every name. The reserved `subdomains` key is gone. New vectors: bodies that name a subname, and chain scenarios.

- **v1.10 (2026-12-25).** §7.3: a name with both opens its on-chain `site` first, and the client offers its `url` beside it. Before, `url` opened first. The same order holds for an alias. A client opens a `url` apart from inscribed pages, never in their sandbox. Nothing changes for indexers: the same bodies are valid, and names, owners and stored records are the same. Names with only one of the two open as before.

- **v1.9 (2026-12-25).** We tried to break every rule, and closed what we found. No name changes hands by a new rule. An index that did not follow an older one can still give another answer after its replay. (1) §5.8: from block **6,550,000** records need the committed lock, and the signature must be `SIGHASH_ALL`. With the older lock anybody who passes a config on can change the pay-to in it. (2) §5.4: how a name moves, written out: coin values, fees, shared coins, outputs without an address. An indexer that does not know where a name went answers with no owner, not with the seller. (3) §5.7: a pending name can still be lost after it is sold, so markets wait until it is final. (4) §5.0: exactly one place in a transaction can hold a name. The form without a parts count, which no index reads, is gone. (5) §5.1, §5.2, §7: one reading of every body, down to commas, white space, characters and lengths. `1.5` is a name. (6) §6: the characters that read as a dot or a slash are a published list. `tlsa` is marked reserved. New: `vectors/chain.json`, 20 attacks as real transactions with the names that must come out; 67 more bodies; `reference/names.mjs` and `reference/replay.mjs`, a small index written from this text alone; `regtest/`, the same attacks on two Dogecoin Core nodes. Indexers MUST replay names once.

- **v1.8 (2026-12-25).** Four gaps closed. No name and no owner changes. (1) §6.1: names that look exactly the same are **twins**. Indexers report them, wallets and mint pages warn, and nobody loses a name. (2) §7: `address` and `addresses` need a correct checksum and a Dogecoin mainnet version byte; a mistyped one is ignored. The example address in this document was itself mistyped, and is fixed. Indexers MUST check stored addresses again. (3) §5.2: the last of two equal keys counts, and aliases have an order. Every indexer we know of already did this; now it is written down. (4) §7: `subdomains` is marked reserved. Nothing may be resolved from it until the proof is defined. New vectors: `look_keys`, and `sets` on the bodies that test records.
- **2026-12-25, no rule change.** §1 and §2 say how old the names are. The status said “launch draft” for names that have been on chain since February 2023. §7 says out loud that a `url` with no `http://` or `https://` is ignored, with a test case. §5.1 says why plain text is the normal mint. §11 now matches §7.3: no automatic redirect. The §5.2 example no longer names itself as its alias.

- **v1.7 (2026-12-25).** §7.1: folders. A map can build on another map, so changing one page of a site is one small inscription, and sites can share files. A site can have its own error page at `/404`. New vectors `site_folders`; `reference/resolve.mjs` implements both. Nothing changes for indexers: the same bodies are valid and the same records are stored. A reader that knows only v1.6 still opens every page a map lists itself.
- **v1.6 (2026-12-24).** §7.3: what a name opens, in order, the same in every client. It gives `cname` a defined meaning (it was a hint) and keeps payments out of it. `reference/resolve.mjs` implements it. Nothing changes for indexers: names, owners and stored records are the same.

- **v1.5.1 (2026-12-24).** Clarifies; no new record and no new operation. §5.0: a DNS inscription counts only when its whole body is in one reveal transaction. The text already said not to split a name; replays never read split bodies, and dogex’s live indexer did. §5.2: unknown keys are ignored. §7.1: how a reader takes a map from a DNS body. New §7.2 for other tools, with the change from a site manifest to a config. `committed-envelope.md` and `bitwork.md`, which this text depends on, are now in this repo with their vectors.

- **v1.5 (2026-12-24).** Two changes. (1) §5.8: configs, primaries and the records in a JSON register count only when the holder’s own key signed the reveal. Before this, a config counted if it landed at the holder’s address, whoever made it. Which names exist and who owns them does not change. Indexers MUST replay to drop records that nobody signed. (2) §7.1: `map`, for a site of many inscriptions on one name. `vectors/conformance.json`: `buyer-config-in-the-transfer-sticks` is replaced by four sequences that cover the signature rule.

- **v1.4 (2026-12-14).** Two profile records: `banner` (background image, same form as `avatar`) and `featured` (up to 6 inscription ids shown first). Additive only: no name, owner or primary changes, and an indexer that ignores them still agrees on every registration.
- **v1.3.2 (2026-12-11).** §6 script rule admits the East Asian sets (Latin with Han and Hiragana, Katakana, Bopomofo or Hangul), so Japanese, Korean, and Chinese names register. It only admits names the old rule rejected, so no registered name changes. The lookalike table is published as `data/ascii-lookalikes.txt` (the union of the dogex and storefront lists) and is shared with the @ spec.
- **v1.3.1 (2026-11-30).** A committed reveal needs a compressed key and a commit that paid P2SH of its redeem (§5.7). dogex `e08fa62`.
- **v1.3 (2026-11-24).** Records belong to a holding: they reset when the owner changes (§5.3, §7). Replays MUST rank with the §5.7 key, keep the last `W` blocks of P2SH outputs, and honor bitwork (§5.7). `vectors/conformance.json` gains `sequences`.
- **2026-11-20.** Commit-first priority (§5.7) became the one ordering rule, with no activation height.
- **v1.2 (2026-10-18).** Records, lookalike rules, and same-block ordering.

## 17. Whose ideas these are

**[Sats Names](https://docs.satsnames.org/), on Bitcoin.** A name is an inscription, the first one wins, and whoever holds it owns the name. DNS is that idea on Dogecoin, down to `p` and `op`. The people who inscribed plain-text names from February 2023 brought it here, before this document existed.

**This project.** Records on a Dogecoin name, written with `"p":"dns","op":"config"`, and a name that opens an inscription as its site. `wizard.dog` got its `site` that way on 14 October 2026, in block 6,414,508 (inscription `2b57d071b64766900ff8f901091dc5533f74a2eab36a88aa596a6825ee5fe3a1i0`), and this spec was published the next day with both in it.

**[ARCADE](https://arcade-nodes.com/).** Ideas have gone both ways. ARCADE’s index has read names by this spec since October 2026. In December ARCADE took sites further than one inscription for a name: **yourfirstname** had the idea of deploying a whole folder, with one inscription that lists its pages. We read their work while writing v1.5 to v1.11, and these parts follow it:

| In this spec | What ARCADE did first |
| --- | --- |
| §7.1, a site of many pages (v1.5) | One inscription that lists which inscription answers which path, with a start page. Our lookup of `.html` and `/index.html` is theirs too |
| §5.8, checking the holder’s signature (v1.5) | That only the holder’s records count has been in this spec since its first public version, in October 2026. But it went by the address a record landed at, and anybody can inscribe to your address. ARCADE checked whose key had signed it. We took that check and applied it to every record |
| §7.1, folders (v1.7) | A site could already place another site’s files under a path |
| §7.3, letting somebody else run your site (v1.6) | They let a holder approve a second key for it, so the name can stay in cold storage. We wanted the same result and got there with `cname` |
| §5.9, subnames (v1.11) | Subnames that only the parent’s holder can make, each with a site of its own, that stop counting when the parent changes hands |
| [Publishing a folder](IMPLEMENT.md#if-you-publish-a-folder) | yourfirstname’s idea: an app that takes a folder and inscribes only the files that changed |

The rules here differ from theirs in places, and any mistake in them is ours.

**The rest of the internet.** `cname`, `txt` and `tlsa` are borrowed from the domain name system, and do roughly what they do there.

If something here started with you and we missed it, open an issue at <https://github.com/jonheaven/dns/issues> and we will add it.
