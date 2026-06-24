// 世界：区块化存储 + 程序化地形 + 区块网格构建（面剔除）
import { Noise } from './noise.js';
import { BLOCK, BLOCKS, isTransparent, isLiquid } from './blocks.js';

export const CHUNK_SIZE = 16;   // x, z
export const WORLD_HEIGHT = 64; // y

// 6 个面定义：法线 + 4 顶点(相对方块原点) + tangent/bitangent(AO 用)
// 顶点顺序使外法线朝外（右手系），CCW 为正面
// faces 数组顺序索引: 0:+X 1:-X 2:+Y 3:-Y 4:+Z 5:-Z
const FACES = [
  { // +X
    n: [1, 0, 0],
    v: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]],
    tangent: [0, 0, 1], bitangent: [0, 1, 0],
  },
  { // -X
    n: [-1, 0, 0],
    v: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]],
    tangent: [0, 0, -1], bitangent: [0, 1, 0],
  },
  { // +Y (顶)
    n: [0, 1, 0],
    v: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]],
    tangent: [1, 0, 0], bitangent: [0, 0, -1],
  },
  { // -Y (底)
    n: [0, -1, 0],
    v: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]],
    tangent: [1, 0, 0], bitangent: [0, 0, 1],
  },
  { // +Z
    n: [0, 0, 1],
    v: [[1,0,1],[1,1,1],[0,1,1],[0,0,1]],
    tangent: [-1, 0, 0], bitangent: [0, 1, 0],
  },
  { // -Z
    n: [0, 0, -1],
    v: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]],
    tangent: [1, 0, 0], bitangent: [0, 1, 0],
  },
];
// 每个面 4 顶点的 UV（左下、右下、右上、左上 → 0,1 / 1,1 / 1,0 / 0,0 之类，与顶点顺序匹配）
// 顶点顺序 v[0..3] 对应 uv：
const FACE_UV = [
  [[1,1],[1,0],[0,0],[0,1]], // +X
  [[1,1],[1,0],[0,0],[0,1]], // -X
  [[0,1],[1,1],[1,0],[0,0]], // +Y
  [[0,1],[1,1],[1,0],[0,0]], // -Y
  [[1,1],[1,0],[0,0],[0,1]], // +Z
  [[1,1],[1,0],[0,0],[0,1]], // -Z
];
// 面环境光（顶面最亮，底面最暗，侧面居中）
const FACE_LIGHT = [0.78, 0.78, 1.0, 0.55, 0.88, 0.88];

export class World {
  constructor(seed = 12345) {
    this.seed = seed >>> 0;
    this.noise = new Noise(this.seed);
    this.noise2 = new Noise(this.seed + 777);
    this.chunks = new Map(); // "cx,cz" → { blocks, dirty, cx, cz }
    this.baseLevel = 24;
    this.modifications = new Map(); // "x,y,z" → id
  }

  key(cx, cz) { return cx + ',' + cz; }
  idx(x, y, z) { return (y * CHUNK_SIZE) * CHUNK_SIZE + z * CHUNK_SIZE + x; }

  getBlock(x, y, z) {
    if (y < 0 || y >= WORLD_HEIGHT) return BLOCK.AIR;
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const ch = this.chunks.get(this.key(cx, cz));
    if (!ch) return BLOCK.AIR;
    const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
    return ch.blocks[this.idx(lx, y, lz)];
  }

  setBlock(x, y, z, id, record = true) {
    if (y < 0 || y >= WORLD_HEIGHT) return false;
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    this.ensureChunk(cx, cz);
    const ch = this.chunks.get(this.key(cx, cz));
    const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
    ch.blocks[this.idx(lx, y, lz)] = id;
    ch.dirty = true;
    if (record) this.modifications.set(x + ',' + y + ',' + z, id);
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markDirty(cx, cz + 1);
    return true;
  }

  markDirty(cx, cz) {
    const ch = this.chunks.get(this.key(cx, cz));
    if (ch) ch.dirty = true;
  }

  ensureChunk(cx, cz) {
    const k = this.key(cx, cz);
    if (this.chunks.has(k)) return this.chunks.get(k);
    const ch = { blocks: new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE), dirty: true, cx, cz };
    this.chunks.set(k, ch);
    this.generate(ch);
    return ch;
  }

  generate(ch) {
    const { cx, cz } = ch;
    const n = this.noise, n2 = this.noise2;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = cx * CHUNK_SIZE + lx, wz = cz * CHUNK_SIZE + lz;
        const e = n.fbm2D(wx * 0.008, wz * 0.008, 4, 2, 0.5);
        const m = n.fbm2D(wx * 0.03 + 100, wz * 0.03 + 100, 3, 2, 0.5);
        let h = this.baseLevel + e * 14 + m * 4;
        h = Math.floor(h);
        const mtn = Math.pow(Math.max(0, n.fbm2D(wx * 0.004 + 500, wz * 0.004 + 500, 2) + 0.2), 2) * 18;
        h += Math.floor(mtn);
        if (h < 2) h = 2;
        if (h > WORLD_HEIGHT - 6) h = WORLD_HEIGHT - 6;

        const temp = n2.noise2D(wx * 0.01 + 999, wz * 0.01 + 999);

        for (let y = 0; y < WORLD_HEIGHT; y++) {
          let id = BLOCK.AIR;
          if (y === 0) id = BLOCK.BEDROCK;
          else if (y < h - 4) id = BLOCK.STONE;
          else if (y < h - 1) id = BLOCK.STONE;
          else if (y < h) id = BLOCK.DIRT;
          else if (y === h) {
            if (h <= this.baseLevel + 1) id = BLOCK.SAND;
            else if (temp < -0.45 && h > this.baseLevel + 8) id = BLOCK.SNOW;
            else if (temp > 0.45) id = BLOCK.SAND;
            else id = BLOCK.GRASS;
          } else if (y <= this.baseLevel) {
            id = BLOCK.WATER;
          }
          if (id === BLOCK.STONE) {
            const ore = this.oreAt(wx, y, wz);
            if (ore) id = ore;
          }
          ch.blocks[this.idx(lx, y, lz)] = id;
        }

        if (h > this.baseLevel && h < WORLD_HEIGHT - 8 && temp > -0.4 && temp < 0.45) {
          const treeR = n2.noise2D(wx * 7.3 + 13, wz * 7.3 + 31);
          if (treeR > 0.93 && ((wx * 31 + wz * 17) & 7) === 0) {
            this.placeTree(ch, lx, h + 1, lz);
          }
        }
      }
    }

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = cx * CHUNK_SIZE + lx, wz = cz * CHUNK_SIZE + lz;
        for (let y = 0; y < WORLD_HEIGHT; y++) {
          const m = this.modifications.get(wx + ',' + y + ',' + wz);
          if (m !== undefined) ch.blocks[this.idx(lx, y, lz)] = m;
        }
      }
    }
  }

  oreAt(x, y, z) {
    const r = this.noise2.noise3D(x * 0.5, y * 0.5, z * 0.5);
    if (y < 12 && r > 0.80) return BLOCK.DIAMOND_ORE;
    if (y < 20 && r > 0.76) return BLOCK.GOLD_ORE;
    if (y < 40 && r > 0.73) return BLOCK.IRON_ORE;
    if (r > 0.70) return BLOCK.COAL_ORE;
    return null;
  }

  placeTree(ch, lx, y, lz) {
    const trunk = 4 + (Math.floor(this.noise2.noise2D(lx * 13 + y, lz * 7)) & 1);
    for (let i = 0; i < trunk; i++) {
      if (y + i < WORLD_HEIGHT) ch.blocks[this.idx(lx, y + i, lz)] = BLOCK.LOG;
    }
    const topY = y + trunk;
    for (let dy = -1; dy <= 1; dy++) {
      const r = dy === 1 ? 1 : 2;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (dx === 0 && dz === 0 && dy < 1) continue;
          if (Math.abs(dx) === r && Math.abs(dz) === r && ((dx + dz + dy) & 1)) continue;
          const xx = lx + dx, yy = topY + dy, zz = lz + dz;
          if (xx < 0 || xx >= CHUNK_SIZE || zz < 0 || zz >= CHUNK_SIZE) continue;
          if (yy < 0 || yy >= WORLD_HEIGHT) continue;
          if (ch.blocks[this.idx(xx, yy, zz)] === BLOCK.AIR) ch.blocks[this.idx(xx, yy, zz)] = BLOCK.LEAVES;
        }
      }
    }
  }

  // 构建区块几何：opaque + transparent + water 三组（带索引）+ 顶点 AO
  buildChunkGeometry(ch, atlasUV) {
    const opaque = newBuf();
    const trans = newBuf();
    const water = newBuf();
    const { cx, cz } = ch;
    const ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE;

    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          const id = ch.blocks[this.idx(x, y, z)];
          if (id === BLOCK.AIR) continue;
          const def = BLOCKS[id];
          const liquid = isLiquid(id);
          const transparent = !!def.transparent;
          const buf = liquid ? water : (transparent ? trans : opaque);

          for (let f = 0; f < 6; f++) {
            const F = FACES[f];
            const nwx = ox + x + F.n[0], nwy = y + F.n[1], nwz = oz + z + F.n[2];
            const neighbor = this.getBlock(nwx, nwy, nwz);

            if (liquid) {
              if (f === 2) {
                if (neighbor !== BLOCK.AIR && isTransparent(neighbor) && !isLiquid(neighbor)) continue;
              } else {
                if (neighbor !== BLOCK.AIR && !isLiquid(neighbor)) continue;
                if (isLiquid(neighbor)) continue;
              }
            } else {
              if (!isTransparent(neighbor)) continue;
              if (transparent && neighbor === id) continue;
            }

            const texName = def.faces[f];
            const uv = atlasUV[texName] || atlasUV['stone'];
            const faceLight = FACE_LIGHT[f];
            const yOff = (liquid && f === 2) ? -0.12 : 0;

            // 计算 4 个顶点的 AO（水不做 AO）
            const aos = liquid ? [3, 3, 3, 3] : computeFaceAO(this, ox + x, y, oz + z, f);
            addFaceAO(buf, x + ox, y, z + oz, F, FACE_UV[f], uv, faceLight, aos, yOff, liquid);
          }
        }
      }
    }
    return { opaque: finalize(opaque), transparent: finalize(trans), water: finalize(water) };
  }

  serialize() {
    return JSON.stringify({ seed: this.seed, mods: Array.from(this.modifications.entries()) });
  }
  static deserialize(str) {
    const o = JSON.parse(str);
    const w = new World(o.seed);
    for (const [k, v] of o.mods) w.modifications.set(k, v);
    return w;
  }
}

function newBuf() {
  return { pos: [], nor: [], uv: [], col: [], idx: [] };
}

// 计算某面 4 顶点的 AO 值（0=最暗 .. 3=最亮）
// 对每个顶点，检查其邻接的 side1、side2、corner 三个方块是否遮挡
function computeFaceAO(world, x, y, z, faceIdx) {
  const F = FACES[faceIdx];
  const n = F.n;
  // 面所在的法线方向上的"前面"那一层
  const fx = x + n[0], fy = y + n[1], fz = z + n[2];
  // 切线两轴 u,v（与法线正交）
  const [ux, uy, uz] = F.tangent;
  const [vx, vy, vz] = F.bitangent;

  const ao = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const c = F.v[i];
    // 顶点相对方块原点的偏移在 u,v 平面的符号 (-1 或 +1)
    const su = Math.sign(c[0] * ux + c[1] * uy + c[2] * uz) || 1;
    const sv = Math.sign(c[0] * vx + c[1] * vy + c[2] * vz) || 1;
    // 三个邻居方块的世界坐标
    const s1x = fx + ux * su, s1y = fy + uy * su, s1z = fz + uz * su;
    const s2x = fx + vx * sv, s2y = fy + vy * sv, s2z = fz + vz * sv;
    const corx = fx + ux * su + vx * sv, cory = fy + uy * su + vy * sv, corz = fz + uz * su + vz * sv;

    const side1 = isOpaqueForAO(world.getBlock(s1x, s1y, s1z));
    const side2 = isOpaqueForAO(world.getBlock(s2x, s2y, s2z));
    const corner = isOpaqueForAO(world.getBlock(corx, cory, corz));
    // 经典 AO 公式：若 side1 和 side2 都挡，corner 不计
    let occ = 0;
    if (side1 && side2) occ = 3;
    else occ = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
    ao[i] = 3 - occ; // 0..3
  }
  return ao;
}

// AO 只考虑不透明方块（透明方块如玻璃/树叶不投 AO，避免洞内过暗）
function isOpaqueForAO(id) {
  if (id === BLOCK.AIR) return false;
  const b = BLOCKS[id];
  return b && b.solid && !b.transparent;
}

// 带 AO 的 addFace：翻转对角线避免接缝
function addFaceAO(buf, x, y, z, F, faceUV, atlasUV, faceLight, aos, yOff, liquid) {
  const [u0, v0, u1, v1] = atlasUV;
  const start = buf.pos.length / 3;
  // AO → 亮度乘数（0.45 .. 1.0）
  const aoMul = [aos[0] / 3, aos[1] / 3, aos[2] / 3, aos[3] / 3];
  const light = aoMul.map(m => faceLight * (0.45 + 0.55 * m));

  for (let i = 0; i < 4; i++) {
    const c = F.v[i];
    buf.pos.push(x + c[0], y + c[1] + (c[1] === 1 ? 0 : yOff), z + c[2]);
    buf.nor.push(F.n[0], F.n[1], F.n[2]);
    buf.col.push(light[i], light[i], light[i]);
    const fu = faceUV[i][0] ? u1 : u0;
    const fv = faceUV[i][1] ? v1 : v0;
    buf.uv.push(fu, fv);
  }
  // 翻转对角线：当 ao[0]+ao[2] > ao[1]+ao[3] 时用 (0,2,3)(0,3,1) 否则 (0,1,2)(0,2,3)
  // 这样 AO 相邻顶点不会形成暗带
  if (aos[0] + aos[2] > aos[1] + aos[3]) {
    buf.idx.push(start, start + 2, start + 3, start, start + 3, start + 1);
  } else {
    buf.idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
}

function finalize(buf) {
  return {
    position: new Float32Array(buf.pos),
    normal: new Float32Array(buf.nor),
    uv: new Float32Array(buf.uv),
    color: new Float32Array(buf.col),
    index: new Uint32Array(buf.idx),
    count: buf.idx.length,
  };
}
