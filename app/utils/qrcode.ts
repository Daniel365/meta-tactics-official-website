/**
 * 自研 QR Code 编码器（字节模式、纠错等级 M、版本 1–10）。
 *
 * 为什么不引包：管理端依赖里没有二维码库，为一个 otpauth 链接新增
 * 依赖不划算；传递依赖里虽有 uqr，但 pnpm 严格模式下引用未声明的
 * 传递依赖会在干净安装时直接断掉。
 *
 * 实现按 QR 规范（ISO/IEC 18004）：GF(256) Reed-Solomon、块交织、
 * 8 种掩码逐个试并按罚分规则选最优。
 *
 * 版本上限 20（V20-M 字节容量 666）。原本只做到 V10（213 字节），
 * 但 otpauth 链接里的中文 issuer 会被 URL 编码膨胀三倍，「元弈 · 元弈共创」
 * 那种就 321 字节了，V10 装不下。输入超长直接抛错，由页面回落到手动密钥。
 */

// 纠错等级 M：每块纠错码字数 / 纠错块数（版本 1–20，下标 0 占位）
//
// 块数按规范的分组表来（V12 起单组会超过 255 个纠错码字，必须拆成两组）。
// 之前 V12–V20 是按递增趋势估的，块数偏少，码字交错直接错位——V12 以上全是坏码。
const ECC_PER_BLOCK_M = [
  -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26,
  30, 22, 22, 24, 24, 28, 28, 26, 26, 26,
];
const NUM_BLOCKS_M = [
  -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5,
  5, 8, 9, 9, 10, 10, 11, 13, 14, 16,
];
const ALIGNMENT_POS: Record<number, number[]> = {
  2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
  11: [6, 30, 54], 12: [6, 32, 58], 13: [6, 34, 62], 14: [6, 26, 46, 66],
  15: [6, 26, 48, 70], 16: [6, 26, 50, 74], 17: [6, 30, 54, 78],
  18: [6, 30, 56, 82], 19: [6, 30, 58, 86], 20: [6, 34, 62, 90],
};
// 版本信息位（V7 起需要，18 位 BCH）
const VERSION_BITS: Record<number, number> = {
  7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3,
  11: 0x0bbf6, 12: 0x0c762, 13: 0x0d847, 14: 0x0e60d, 15: 0x0f928,
  16: 0x10b78, 17: 0x1145d, 18: 0x12a17, 19: 0x13532, 20: 0x149a6,
};

const MAX_VERSION = 20;

function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function dataCodewords(version: number): number {
  return Math.floor(rawDataModules(version) / 8)
    - ECC_PER_BLOCK_M[version] * NUM_BLOCKS_M[version];
}

function byteCapacity(version: number): number {
  const lengthBits = version <= 9 ? 8 : 16;
  return Math.floor((dataCodewords(version) * 8 - 4 - lengthBits) / 8);
}

// ------------------------------------------------------------ GF(256) / RS

const GF_EXP = new Array<number>(512);
const GF_LOG = new Array<number>(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  return a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift()!;
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] ^= gfMul(coef, factor);
    });
  }
  return result;
}

// ------------------------------------------------------------ 数据编码

class BitBuffer {
  bits: number[] = [];
  append(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }
}

function encodeDataCodewords(bytes: Uint8Array, version: number): number[] {
  const capacityBits = dataCodewords(version) * 8;
  const bb = new BitBuffer();
  bb.append(0b0100, 4); // 字节模式
  bb.append(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) bb.append(b, 8);

  // 终止符 + 字节对齐 + 填充字节 0xEC/0x11 交替
  bb.append(0, Math.min(4, capacityBits - bb.bits.length));
  bb.append(0, (8 - (bb.bits.length % 8)) % 8);
  for (let pad = 0xec; bb.bits.length < capacityBits; pad ^= 0xec ^ 0x11) {
    bb.append(pad, 8);
  }

  const out: number[] = [];
  for (let i = 0; i < bb.bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bb.bits[i + j];
    out.push(byte);
  }
  return out;
}

/** 分块、算纠错、交织（短块在前，长块多 1 个数据码字） */
function addEccAndInterleave(data: number[], version: number): number[] {
  const numBlocks = NUM_BLOCKS_M[version];
  const eccLen = ECC_PER_BLOCK_M[version];
  const totalCodewords = Math.floor(rawDataModules(version) / 8);
  const shortBlockLen = Math.floor(totalCodewords / numBlocks);
  const longBlocks = totalCodewords % numBlocks;
  const divisor = rsDivisor(eccLen);

  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let k = 0;
  for (let i = 0; i < numBlocks; i++) {
    const dataLen = shortBlockLen - eccLen + (i >= numBlocks - longBlocks ? 1 : 0);
    const block = data.slice(k, k + dataLen);
    k += dataLen;
    dataBlocks.push(block);
    eccBlocks.push(rsRemainder(block, divisor));
  }

  // 交织分两段：先数据码字（短块少一轮）、再纠错码字（各块等长）。
  // 混成一段交织会让短块的纠错段错位一格，扫码器直接判坏码。
  const out: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]);
    }
  }
  for (let i = 0; i < eccLen; i++) {
    for (const block of eccBlocks) out.push(block[i]);
  }
  return out;
}

// ------------------------------------------------------------ 矩阵绘制

type Cell = boolean | null; // null = 未定（数据区）

function drawFunctionModules(version: number): Cell[][] {
  const size = version * 4 + 17;
  const m: Cell[][] = Array.from({ length: size }, () => new Array<Cell>(size).fill(null));
  const set = (x: number, y: number, v: boolean) => {
    if (0 <= x && x < size && 0 <= y && y < size) m[y][x] = v;
  };

  // 时序图案
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // 定位图案（含分隔带）
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);

  // 校正图案（跳过与定位图案重叠的三处）
  const pos = ALIGNMENT_POS[version] ?? [];
  for (const cy of pos) {
    for (const cx of pos) {
      const overlapsFinder =
        (cx === pos[0] && cy === pos[0])
        || (cx === pos[pos.length - 1] && cy === pos[0])
        || (cx === pos[0] && cy === pos[pos.length - 1]);
      if (overlapsFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  // 格式信息占位（先占位防数据写入，掩码选定后回填真值）
  for (let i = 0; i <= 5; i++) set(8, i, true);
  set(8, 7, true);
  set(8, 8, true);
  set(7, 8, true);
  for (let i = 9; i < 15; i++) set(14 - i, 8, true);
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, true);
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, true);
  set(8, size - 8, true); // 固定暗模块

  // 版本信息（V7+）
  if (version >= 7) {
    const bits = VERSION_BITS[version];
    for (let i = 0; i < 18; i++) {
      const v = ((bits >>> i) & 1) !== 0;
      set(size - 11 + (i % 3), Math.floor(i / 3), v);
      set(Math.floor(i / 3), size - 11 + (i % 3), v);
    }
  }
  return m;
}

function drawCodewords(m: Cell[][], data: number[]): void {
  const size = m.length;
  let i = 0; // 位序号
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // 跳过竖时序列
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (m[y][x] === null) {
          m[y][x] = i < data.length * 8
            ? ((data[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0
            : false; // 余数位填 0
          i++;
        }
      }
    }
  }
}

function applyMask(m: Cell[][], mask: number): boolean[][] {
  const size = m.length;
  const isFunction = drawFunctionModules(Math.floor((size - 17) / 4));
  return m.map((row, y) => row.map((cell, x) => {
    let v = cell ?? false;
    if (isFunction[y][x] === null) {
      const invert = [
        (x + y) % 2 === 0,
        y % 2 === 0,
        x % 3 === 0,
        (x + y) % 3 === 0,
        (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
        ((x * y) % 2) + ((x * y) % 3) === 0,
        (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
        (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
      ][mask];
      if (invert) v = !v;
    }
    return v;
  }));
}

function drawFormatBits(m: boolean[][], mask: number): void {
  const size = m.length;
  // 纠错等级 M 的格式指示位 = 00；5 位数据 + 10 位 BCH，异或掩码 0x5412
  const data = mask; // (0b00 << 3) | mask
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) !== 0;

  for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
  m[7][8] = bit(6);
  m[8][8] = bit(7);
  m[8][7] = bit(8);
  for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) m[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) m[size - 15 + i][8] = bit(i);
  m[size - 8][8] = true;
}

// ------------------------------------------------------------ 掩码罚分

function penalty(m: boolean[][]): number {
  const size = m.length;
  let score = 0;

  // 规则 1：行/列同色连跑 ≥5
  const runPenalty = (line: boolean[]): number => {
    let s = 0;
    let run = 1;
    for (let i = 1; i <= line.length; i++) {
      if (i < line.length && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) s += 3 + (run - 5);
        run = 1;
      }
    }
    return s;
  };
  for (let y = 0; y < size; y++) {
    score += runPenalty(m[y]);
    score += runPenalty(m.map((row) => row[y]));
  }

  // 规则 2：2×2 同色块
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) {
        score += 3;
      }
    }
  }

  // 规则 3：类定位图案 1011101 前后带 4 格空白
  const pattern = [true, false, true, true, true, false, true];
  const hasPattern = (line: boolean[], at: number): boolean => {
    const before = at >= 4 && line.slice(at - 4, at).every((v) => !v);
    const after = at + 11 <= line.length && line.slice(at + 7, at + 11).every((v) => !v);
    return (before || after) && pattern.every((v, i) => line[at + i] === v);
  };
  for (let y = 0; y < size; y++) {
    const col = m.map((row) => row[y]);
    for (let i = 0; i + 7 <= size; i++) {
      if (hasPattern(m[y], i)) score += 40;
      if (hasPattern(col, i)) score += 40;
    }
  }

  // 规则 4：深色占比偏离 50%
  const dark = m.flat().filter(Boolean).length;
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

// ------------------------------------------------------------ 入口

/**
 * 文本 → QR 模块矩阵（true = 深色），不含静区，渲染时自行加 4 格。
 * 超过 V20-M 容量（666 字节）抛错。
 */
export function encodeQr(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= MAX_VERSION && bytes.length > byteCapacity(version)) version++;
  if (version > MAX_VERSION) {
    throw new Error(`内容过长，超出二维码容量（${bytes.length} 字节）`);
  }

  const data = encodeDataCodewords(bytes, version);
  const codewords = addEccAndInterleave(data, version);
  const base = drawFunctionModules(version);
  drawCodewords(base, codewords);

  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMask(base, mask);
    drawFormatBits(candidate, mask);
    const s = penalty(candidate);
    if (s < bestScore) {
      bestScore = s;
      best = candidate;
    }
  }
  return best!;
}
