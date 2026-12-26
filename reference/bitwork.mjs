/** Does `txid` meet a bitwork claim (bitwork.md)? No claim is always met. A claim that is not written right never is. */
export function bitwork(claim, txid) {
  if (claim === undefined) return true;
  const [, prefix, ext] = /^([0-9a-f]{1,64})(?:\.([0-9]|1[0-5]))?$/.exec(claim) ?? [];
  if (!prefix || !txid.startsWith(prefix)) return false;
  return !ext || Number(ext) === 0 || (prefix.length < 64 && parseInt(txid[prefix.length], 16) >= Number(ext));
}
