/** A QR code as rows of true and false: byte mode, error level M, up to version 10 (213 bytes). */
const PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

const gfTimes = (a, b) => {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = (z << 1) ^ ((z >>> 7) * 0x11d) ^ (((b >>> i) & 1) * a);
  return z;
};
/** Reed-Solomon check bytes. */
function checkBytes(data, degree) {
  const divisor = Array(degree).fill(0);
  divisor[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = gfTimes(root, 2)) {
    for (let j = 0; j < degree; j++) divisor[j] = gfTimes(divisor[j], root) ^ (divisor[j + 1] ?? 0);
  }
  const rest = Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ rest.shift();
    rest.push(0);
    divisor.forEach((d, i) => (rest[i] ^= gfTimes(d, factor)));
  }
  return rest;
}

const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];

/** `only` asks for one mask; without it the best one is picked. */
export function qrCode(text, only) {
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  let room = 0;
  let total = 0;
  do {
    if (++version > 10) throw new Error('too long for a QR code');
    const aligned = version > 1 ? Math.floor(version / 7) + 2 : 0;
    const free = (16 * version + 128) * version + 64 - (aligned ? (25 * aligned - 10) * aligned - 55 : 0) - (version > 6 ? 36 : 0);
    total = Math.floor(free / 8);
    room = total - PER_BLOCK[version - 1] * BLOCKS[version - 1];
  } while (bytes.length + (version > 9 ? 3 : 2) > room);

  // The data, then what fills it up.
  const bits = [];
  const add = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  add(4, 4);
  add(bytes.length, version > 9 ? 16 : 8);
  for (const b of bytes) add(b, 8);
  add(0, Math.min(4, room * 8 - bits.length));
  add(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < room * 8; pad ^= 0xec ^ 0x11) add(pad, 8);
  const data = Array.from({ length: room }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((n, b) => n * 2 + b, 0));

  const count = BLOCKS[version - 1];
  const check = PER_BLOCK[version - 1];
  const short = Math.floor(total / count) - check;
  const shorts = count - (total % count);
  const blocks = [];
  for (let i = 0, at = 0; i < count; i++) {
    const size = short + (i < shorts ? 0 : 1);
    const part = data.slice(at, (at += size));
    blocks.push({ part, ecc: checkBytes(part, check) });
  }
  const stream = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.part.length) stream.push(b.part[i]);
  for (let i = 0; i < check; i++) for (const b of blocks) stream.push(b.ecc[i]);

  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = grid.map((row) => row.slice());
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    grid[y][x] = Boolean(dark);
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const square = (cx, cy, reach, dark) => {
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) set(cx + x, cy + y, dark(Math.max(Math.abs(x), Math.abs(y))));
  };
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, (d) => d !== 2 && d !== 4);
  if (version > 1) {
    const n = Math.floor(version / 7) + 2;
    const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
    const spots = [6, ...Array.from({ length: n - 1 }, (_, i) => size - 7 - step * (n - 2 - i))];
    for (const x of spots) for (const y of spots) {
      if ((x === 6 && y === 6) || (x === 6 && y === size - 7) || (y === 6 && x === size - 7)) continue;
      square(x, y, 2, (d) => d !== 1);
    }
  }
  const format = (mask) => {
    let rest = mask;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const word = ((mask << 10) | rest) ^ 0x5412;
    const bit = (i) => (word >>> i) & 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (version > 6) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const word = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const [a, b] = [size - 11 + (i % 3), Math.floor(i / 3)];
      set(a, b, (word >>> i) & 1);
      set(b, a, (word >>> i) & 1);
    }
  }
  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) {
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
        if (!fixed[y][x] && at < stream.length * 8) {
          grid[y][x] = Boolean((stream[at >>> 3] >>> (7 - (at & 7))) & 1);
          at++;
        }
      }
    }
  }
  const flip = (mask) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y) === 0) grid[y][x] = !grid[y][x];
  };
  // The mask that is easiest for a camera.
  let best = [Infinity, 0];
  for (const mask of only === undefined ? MASKS.keys() : [only]) {
    flip(mask);
    format(mask);
    best = [[ugly(grid), mask], best].reduce((a, b) => (b[0] <= a[0] ? b : a));
    flip(mask);
  }
  flip(best[1]);
  format(best[1]);
  return grid;
}

function ugly(grid) {
  const size = grid.length;
  let score = 0;
  let dark = 0;
  for (const rows of [grid, grid.map((_, x) => grid.map((row) => row[x]))]) {
    for (const row of rows) {
      const line = row.map((d) => (d ? '1' : '0')).join('');
      for (const run of line.match(/1{5,}|0{5,}/g) ?? []) score += run.length - 2;
      const wide = `0000${line}0000`;
      for (let i = 0; i + 11 <= wide.length; i++) {
        const part = wide.slice(i, i + 11);
        if (part === '00001011101' || part === '10111010000') score += 40;
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (grid[y][x]) dark++;
      if (x && y && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y - 1][x - 1]) score += 3;
    }
  }
  return score + Math.max(0, Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1) * 10;
}
