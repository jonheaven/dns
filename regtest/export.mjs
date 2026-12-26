/**
 * Writes `vectors/chain.json`: the scenarios as real transactions in blocks, with the names that must come out of them.
 * An index in any language can read it, so nobody has to take our word for a rule. Run: node regtest/export.mjs
 */
import { writeFileSync } from 'node:fs';
import { Chain } from './chain.mjs';
import { scenarios } from './scenarios.mjs';
import { COMMITTED_RECORDS_FROM, SUBNAMES_FROM } from '../reference/replay.mjs';

const BASE = COMMITTED_RECORDS_FROM + 50_000;
/** This one starts just before the block it is about: its first subname is in the last block that ignores them. */
const AT_THE_START = SUBNAMES_FROM - 6;
const out = [];
for (const [title, run] of Object.entries(scenarios)) {
  // The answer after a reorg depends only on the last branch, so it says nothing that the others do not.
  if (/reorg/.test(title)) continue;
  const base = /start at their block/.test(title) ? AT_THE_START : BASE;
  const chain = new Chain({ base, subsidy: () => 1_000_000_000_000n });
  await chain.start(0);
  await run(chain);
  const index = await chain.index({ recordsFrom: COMMITTED_RECORDS_FROM, subnamesFrom: SUBNAMES_FROM });
  const names = [...index.names.keys()].sort().map((n) => {
    const { name, id, owner, records, configured, status, key, subnames } = index.name(n);
    return { name, id, owner, records, configured, status, key: [key.height, key.tx, key.vout], subnames };
  });
  const missing = [...new Set(index.log.filter((l) => l.op === 'register' && !index.names.has(l.name)).map((l) => l.name))];
  out.push({ title, first: base + 1, blocks: chain.blocks, names, missing, primaries: Object.fromEntries(index.wears) });
}
const notes = 'Blocks of raw transactions, made by regtest/scenarios.mjs. The first transaction of a block is its coinbase; a block makes 10,000 DOGE. ' +
  '`first` is the height of the first block. `names` is every name afterwards: `key` is the priority key of spec 5.7, `owner` null means nobody. ' +
  '`subnames` is what §5.9 keeps under the name, by its first part: the records, and the config that wrote them last. ' +
  '`missing` was claimed and is not a name. `primaries` maps an address to the name it wears. Scripts are not run by the tests: every signature is real anyway.';
const file = new URL('../vectors/chain.json', import.meta.url);
writeFileSync(file, `${JSON.stringify({ protocol: 'dns', version: '1.11', notes, scenarios: out }, null, 1)}\n`);
console.log(`vectors/chain.json: ${out.length} scenarios, ${out.reduce((n, s) => n + s.blocks.length, 0)} blocks`);
