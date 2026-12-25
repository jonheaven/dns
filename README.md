# DNS — Dogecoin Names System

A `.doge` name is a Doginals inscription. The first valid inscription wins, and holding that inscription output is owning the name. The carrier is an `ord` inscription (P2SH commit → reveal), not an OP_RETURN.

**Implementing a minter?** Read [IMPLEMENT.md](IMPLEMENT.md) before [spec.md](spec.md). An OP_RETURN `DNS1|reg|<name>|<address>` does not register a name. Explorers call that output “Data Embedded in Transaction with Unknown Protocol.” The name has to be the body of an `ord` inscription (P2SH commit → reveal).

| | |
| ---: | --- |
| **Version** | v1.6 (see the changelog at the end of [spec.md](spec.md)) |
| **Class** | Transferable name object + site records |
| **Payload** | Doginals inscription: plain `label.namespace` or JSON `"p": "dns"` |
| **User-facing name** | ÐNS · Dogecoin Names System · `.doge` names |
| **Protocol / wire identifier** | `p: "dns"` · hero suffix `.doge` |
| **Source of truth** | [spec.md](spec.md), with test cases in [vectors/conformance.json](vectors/conformance.json) |
| **Carrier** | [committed-envelope.md](committed-envelope.md) · [bitwork.md](bitwork.md) (optional) |
| **Rarity** | [rarity.md](rarity.md) — trait → score → tier (`rarity-v1`) |
| **Indexer** | dogex `/api/dns/*` and `/api/doginals/dns/*` |
| **Product** | [doginals.lol/names](https://doginals.lol/names) · mirror `/dns` · gateway `/n/jon.doge` |
| **Wallet** | Wow Local Browser Wallet (`signInscriptionTxs` / `publishDnsOnChain`) |

People have inscribed names on Dogecoin since February 2023. This repo writes down the rules those names follow, and the records a holder can add to one. Names from before this document are valid as they are.

DNS is a **first-come inscription** of a human-readable name (`jon.doge`). The inscription UTXO **is** the name. Transfer the UTXO, transfer the name. Point it at a website, an on-chain HTML inscription, or a Dogecoin address.

It is **not** ÐN05 (Nostr localpart), **not** Ð𝕏 (X handle bind), and **not** an OP_RETURN lease. Those protocols are identity statements. A `.doge` name is a holdable object.

### Put a site on a name

A name’s site is one of its records. Inscribe your pages, then inscribe this from the address that holds the name:

```json
{"p":"dns","op":"config","name":"jon.doge","map":{"/":"<inscription_id>","/about":"<inscription_id>"}}
```

**Building a site tool, arcade, browser or wallet?** You do not need a protocol of your own. Unknown keys are ignored, so your features can ride in the same body, and an existing site manifest becomes a DNS config by changing `p` and adding `op`. See [spec §7.2](spec.md#72-building-on-dns-from-another-tool).

### Open names in your browser, arcade or wallet

Copy [`reference/resolve.mjs`](reference/resolve.mjs). It is one file, has no dependencies, is in the public domain, and works with any index:

```js
import { openName } from './resolve.mjs';

const shown = await openName('jon.doge', '/about', {
  records: async (name) => { /* ask your index; null when nobody holds the name */ },
  content: async (id) => { /* the inscription’s text if it is JSON or plain text, else null */ },
});
// { kind: 'page', name: 'jon.doge', from: 'jon.doge', id: '…i0' }
```

The steps it follows, and what your app has to do to show the result safely, are in [spec §7.3](spec.md#73-what-a-name-opens-normative).

### Naming (informative)

- **Display name:** **ÐNS** (Dogecoin Names System) — *Names*, not Name (SNS-aligned)
- **Product copy:** `.doge` names · `jon.doge`
- **Repository:** [github.com/jonheaven/dns](https://github.com/jonheaven/dns)
- **On-chain marker:** `"p": "dns"` (JSON) or plain-text `label.namespace`
- **Product paths:** `/names` (primary) · `/dns` (mirror) · `/n/:name` (gateway)

## License

CC0 1.0 Universal: public domain. Implement, copy and adapt it without asking. See [LICENSE](LICENSE).
