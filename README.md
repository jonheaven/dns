# ÐNS: names and websites on Dogecoin

Own `jon.doge` the way you own a coin. Put a website on it that nobody can delete. Change it whenever you like, with the same key that holds the name.

People have inscribed names on Dogecoin since February 2023. This repo holds the rules those names follow, a tool that puts a site on one, a browser that opens them, and code to copy into your own app. All of it is public domain.

**See one:** `wizard.dog` has opened an on-chain picture since October 2026: [doginals.lol/n/wizard.dog](https://doginals.lol/n/wizard.dog).

## Put a site on your name

**The easy way.** Drop the folder on [doginals.lol/names/page](https://doginals.lol/names/page). It shows what is new and what it costs, you approve once, and the name changes after every file is on the chain. A page that did not change is never paid for again, and going back to an older version is one small record. What it writes is the plain format below, so nothing about your site depends on that website. Any app can do the same: [how](IMPLEMENT.md#if-you-publish-a-folder).

**With any wallet you like.** You need [Node](https://nodejs.org) and this repo. The tool never asks for a key. It writes files, and you inscribe them with any wallet you like.

```
node tools/site.mjs new my-site          a small starter site, 1.4 KB
node tools/site.mjs preview my-site      look at it on your computer
node tools/site.mjs status my-site       what to inscribe, and what would break
node tools/site.mjs add my-site about.html <its inscription id>
node tools/site.mjs build my-site jon.doge
```

The last step writes one small record. Inscribe it from the address that holds the name, and the site is live:

```json
{"p":"dns","op":"config","name":"jon.doge","map":{"/":"<inscription id>","/about.html":"<inscription id>"}}
```

**Changing a page costs one page.** After the first time, the record only lists what changed and builds on the map you already have:

```json
{"p":"dns","op":"config","name":"jon.doge","map":{"/about.html":"<new id>","/*":"<id of your first map>"}}
```

**Want somebody else to run the site?** Keep the name in a cold wallet and set `"cname": "jon-site.doge"` on it once. Whoever holds `jon-site.doge` can then change the site, and can never touch `jon.doge`.

**Want more than one address or site?** From block 6,550,000 the holder of `jon.doge` can write `pay.jon.doge` or `blog.jon.doge` with the same kind of record: `{"p":"dns","op":"config","name":"pay.jon.doge","address":"D…"}`. They cost no name of their own and always belong to whoever holds `jon.doge`. Sell it and they are gone, so an old `pay.jon.doge` never goes on paying the seller. [The rules](spec.md#59-subnames-normative-from-block-6550000).

Already have a record? `node tools/site.mjs check record.json` says in plain words whether it is right.

## Open names without trusting anybody

[`browser/doge-browser.html`](browser/doge-browser.html) is a web browser in one 148 KB file. Open it from your disk or inscribe it: it needs no app and no server of its own. Type a name and the site fills the window. Press the padlock to see what was proved, on your own device:

- **The files are the chain’s.** An inscription’s id is a hash of its bytes, so a host can’t swap one.
- **The holder set the site.** It checks the signature on the record against the address that holds the name.
- **The holder holds the name.** It checks who the coin was paid to, and asks an explorer that is not the index whether it has moved since.

If one of those is false, it stops and says so.

**What it can’t prove alone:** that nobody claimed the name earlier, or that no newer record or sale exists. One index could hide that. So it asks as many indexes as you give it and tells you when they disagree. One honest index is enough to expose the others. Running your own node is still the strongest check, and then you can point the browser at that.

**What else is in it:** tabs, favorites, history, suggestions, zoom, full screen, find any `@handle` or inscription by its id, a pay sheet with a QR code that says whether the address is proved, sharing, saving a page, its source, a list of a site’s pages, light and dark, phones, backups, private tabs, a voice that reads a page to you.

- **Every old version.** The menu lists the sites a name had before, and Share can copy a link to exactly this version. An inscription can’t change, so that link never breaks.
- **Without a connection,** names and files you opened before open again, and it says how old the answer is. It never shows an address to pay from an old answer.
- **3D models and MIDI files** play. Their libraries (three.js, Tone.js) load from the chain when they are needed.
- **Add-ons** open other kinds of files. An add-on is an inscribed page, started as `<its id>?open=/content/<file id>`, which reads the file with `fetch`. It runs in the same closed box as a site.

**For people who make sites:**

- Drop a folder on it to see your site the way visitors will, before you inscribe anything.
- Paths work the way they do on a server: modules, `import()`, `import.meta.url`, stylesheets, `srcset`, `fetch`, `XMLHttpRequest`, `new Audio`, `new Worker`, search forms, and whatever a script writes into the page. `localStorage` works too. What a site saves stays on the visitor’s device, apart from every other site, and a new holder of the name starts empty.
- A name can have a site on the chain and an ordinary website. The site opens, and a button in the bar offers the website, which always opens apart from it.
- `<a href="doge://wizard.dog/about">` opens another name. `/content/<inscription id>` loads an inscription, checked like every other file. `/r/blockheight` and its family work, and the padlock then says that part is the index’s word.
- `window.dogeSite` has `name`, `path` and `query`. Use it, or a `#` router: `location.pathname` is not your path in here.
- “Problems on this page” in the menu lists errors and files that did not load.
- A site map opens by its id, so you can look at a whole site before you point a name at it.

**Run an index the browser can ask.** Answer `GET <your address>/{name}` with this, allow every origin (`Access-Control-Allow-Origin: *`), and send status 404 when nobody holds the name:

```json
{
  "name": "jon.doge",
  "inscription_id": "<the claim>",
  "owner": "<address that holds it>",
  "satpoint": "<txid>:<vout>:<offset>",
  "config_inscription_id": "<newest record, or null>",
  "config_height": 6550001,
  "records": { "site": "<inscription id>", "address": "D…" },
  "status": "final",
  "twins": []
}
```

An `@handle` index answers the same, with `handle` in place of `name`. Anybody can add it under Settings, and when two indexes disagree the visitor sees both answers. A lie about the holder or the site record fails the check on the visitor’s own device. For old versions, answer `GET <your address>/{name}/history` with `{ "events": [{ "type": "config", "inscriptionId": "…", "height": 1, "timestamp": 1 }] }`, oldest first.

**Inscription viewers may lock it in.** Most let an inscription load other inscriptions and nothing else, so it can’t ask about names there. It says so, and points to a copy that works.

**It is made to be inscribed once.** News, such as places to visit, another index, an add-on, a search site or a newer version, comes from a name, and counts only when the holder that this file knows signed it. Nothing is ever replaced by itself: a copy you have keeps working, and you choose whether to save a new one.

## Add names to your app

You don’t need a protocol of your own for sites. Copy these files. Neither has dependencies, and both work with any index.

| File | What it does |
| --- | --- |
| [`reference/resolve.mjs`](reference/resolve.mjs) | A name and a path in, the thing to show out |
| [`reference/verify.mjs`](reference/verify.mjs) | Checks files, records and holders from raw transactions |
| [`reference/names.mjs`](reference/names.mjs) | Reads an inscription exactly as the spec says |
| [`reference/replay.mjs`](reference/replay.mjs) | A small index: blocks in, names, holders and records out |
| [`vectors/`](vectors) | Test cases for your own version, also as real transactions |

```js
import { openName } from './resolve.mjs';

const shown = await openName('jon.doge', '/about', {
  records: async (name) => { /* ask your index; null when nobody holds the name */ },
  content: async (id) => { /* the inscription’s text if it is JSON or plain text, else null */ },
});
// { kind: 'page', name: 'jon.doge', from: 'jon.doge', id: '…i0' }
```

Keys the spec doesn’t know are ignored, so your own features can ride in the same record: [spec §7.2](spec.md#72-building-on-dns-from-another-tool). How to show a site safely: [spec §7.3](spec.md#73-what-a-name-opens-normative).

**Registering names or running an index?** Start with [IMPLEMENT.md](IMPLEMENT.md).

## The rules in short

- A name is a Doginals inscription: `jon.doge` as plain text, or JSON with `"p": "dns"`. The first valid one wins.
- Whoever holds that inscription’s coin holds the name. Send the coin and the name goes with it.
- Records count only when the holder’s key signed them.
- An OP_RETURN does not register a name. Neither does a file that merely mentions one.

| | |
| --- | --- |
| [spec.md](spec.md) | The full rules, now v1.11, with a changelog at the end |
| [committed-envelope.md](committed-envelope.md) | How a name is inscribed so nobody can change it on the way |
| [bitwork.md](bitwork.md), [rarity.md](rarity.md) | Optional extras: vanity ids, rarity tiers |
| [examples/](examples), [schemas/](schemas) | Records to copy, and JSON schemas |
| Where it runs today | [doginals.lol/names](https://doginals.lol/names), the Wow wallet, and the dogex index |

## Try to break it

[`regtest/scenarios.mjs`](regtest/scenarios.mjs) is a list of attacks: a name copied out of the mempool, a file swapped on the way, a name sold and taken back, a signature reused, a coin with two names in it. Each one is played out in real transactions, and the rules have to hold.

```
node --test                      in memory, a few seconds
node regtest/run.mjs             the same on two private Dogecoin Core nodes
```

Found one we did not think of? Open an issue, or better, add a scenario.

Names here are not Nostr names, X handles or leases. A name is an object you hold.

Run every test: `node --test`

## Whose ideas these are

Names as inscriptions come from Bitcoin’s [Sats Names](https://docs.satsnames.org/). Records on a Dogecoin name, and a name that opens an on-chain site, started here in October 2026 with `wizard.dog`. Deploying a whole folder as a site was the idea of yourfirstname, from ARCADE. Sites of many pages, checking a site by the key that signed it, folders, subnames and publishing only the files that changed were built first by the [ARCADE](https://arcade-nodes.com/) team, and we learned from their work. [Which part came from where](spec.md#17-whose-ideas-these-are).

## License

CC0 1.0 Universal: public domain. Implement, copy and adapt it without asking. See [LICENSE](LICENSE).
