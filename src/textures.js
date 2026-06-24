// 程序化生成像素纹理图集 — 精细版 v2
// 每个 tile 16x16，加入法线感明暗、层次更自然

export const TILE = 16;
const COLS = 16;

// 确定性伪随机（基于种子）
function makeRng(seed) {
  let s = seed >>> 0;
  return (mod = 1) => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 4294967296) * mod;
  };
}

// 绘图工具
function px(c, x, y, r, g, b, a = 255) {
  c.fillStyle = `rgba(${r|0},${g|0},${b|0},${a/255})`;
  c.fillRect(x, y, 1, 1);
}
function fill(c, x, y, w, h, r, g, b, a = 255) {
  c.fillStyle = `rgba(${r|0},${g|0},${b|0},${a/255})`;
  c.fillRect(x, y, w, h);
}
// Per-pixel value-noise：用 hash 查表得到平滑的明暗起伏
function valueNoise(rng, size = 16) {
  const grid = [];
  const cells = 4;
  for (let i = 0; i <= cells; i++) {
    grid.push(rng(2) - 1); // -1..1
  }
  return (x, y) => {
    const gx = (x / size) * cells;
    const gy = (y / size) * cells;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const ix = x0 % (cells + 1), iy = y0 % (cells + 1);
    const a = grid[ix + iy * (cells + 1)] || 0;
    const b = grid[(ix + 1) % (cells + 1) + iy * (cells + 1)] || 0;
    const cc = grid[ix + (iy + 1) % (cells + 1) * (cells + 1)] || 0;
    const d = grid[(ix + 1) % (cells + 1) + (iy + 1) % (cells + 1) * (cells + 1)] || 0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    return a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
  };
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function shade(base, d) { return [clamp(base[0]+d,0,255), clamp(base[1]+d,0,255), clamp(base[2]+d,0,255)]; }

// 每个 painter: (ctx, rng) => 绘制 16x16
const PAINTERS = {
  grass_top(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 18 + (r(8) - 4);
      const col = shade([90, 145, 60], d);
      px(c,x,y, ...col);
      // 偶尔的草尖高光
      if (r(1) < 0.06) px(c,x,y, ...shade([120,185,80], 10));
    }
  },
  grass_side(c, r) {
    // 底部泥土
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 16 + (r(8)-4);
      px(c,x,y, ...shade([134,98,66], d));
    }
    // 顶部草层 4px，不规则边缘
    for (let x=0;x<16;x++) {
      const h = 4 + (r(3) < 0.5 ? 1 : 0) - (r(3) < 0.3 ? 1 : 0);
      for (let y=0;y<h;y++) {
        const v = n(x,y);
        const d = v * 20 + (r(8)-4);
        px(c,x,y, ...shade([90,145,60], d));
        if (y === h-1 && r(1) < 0.3) px(c,x,y, ...shade([70,110,45], 0)); // 草边暗
      }
    }
    // 少量草叶垂下
    for (let x=0;x<16;x++) if (r(1) < 0.25) px(c,x,4+r(2), ...shade([80,130,52], 0));
  },
  dirt(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 22 + (r(10)-5);
      px(c,x,y, ...shade([134,98,66], d));
      if (r(1) < 0.08) px(c,x,y, ...shade([110,78,52], 0)); // 暗斑
      if (r(1) < 0.05) px(c,x,y, ...shade([150,112,80], 0)); // 亮斑
    }
  },
  stone(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 20 + (r(8)-4);
      px(c,x,y, ...shade([128,128,128], d));
    }
    // 细裂纹
    for (let i=0;i<3;i++) {
      let x = r(14)|0, y = r(14)|0;
      const len = 2 + (r(3)|0);
      for (let j=0;j<len;j++) { px(c,x,y, ...shade([90,90,90],0)); x += r(2)>1?1:-1; y += r(2)>1?1:0; }
    }
  },
  cobblestone(c, r) {
    // 底色
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) px(c,x,y, ...shade([95,95,95], r(20)-10));
    // 不规则石块
    const blocks = [
      [0,0,6,5],[7,0,8,4],[0,6,5,5],[6,5,4,6],[11,4,4,5],[0,11,7,4],[8,10,7,5]
    ];
    for (const [bx,by,bw,bh] of blocks) {
      const sh = 100 + (r(50)|0);
      for (let y=by;y<by+bh && y<16;y++) for (let x=bx;x<bx+bw && x<16;x++) {
        const edge = (x===bx||x===bx+bw-1||y===by||y===by+bh-1);
        px(c,x,y, sh - (edge?25:0), sh - (edge?25:0), sh - (edge?25:0));
      }
      // 高光
      px(c,bx+1,by+1, sh+20, sh+20, sh+20);
    }
  },
  planks(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) {
      const plankRow = (y / 4) | 0;
      const offset = (plankRow % 2) * 4;
      for (let x=0;x<16;x++) {
        const v = n(x,y);
        let d = v * 14 + (r(8)-4);
        // 板缝
        const seamY = (y % 4 === 3);
        const seamX = ((x + offset) % 8 === 7);
        if (seamY || seamX) d -= 30;
        px(c,x,y, ...shade([164,131,78], d));
      }
    }
    // 木纹
    for (let i=0;i<6;i++) {
      let x = r(14)|0, y = r(14)|0;
      for (let j=0;j<3+r(2);j++) { px(c,x,y, ...shade([140,110,65],0)); x += r(2)>0.5?1:0; }
    }
  },
  log_top(c, r) {
    const cx=7.5, cy=7.5;
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const d = Math.sqrt((x-cx)**2 + (y-cy)**2);
      const ring = Math.sin(d * 1.5) * 0.5 + 0.5;
      const sh = 150 + ring * 35 + (r(10)-5);
      px(c,x,y, sh, sh*0.82, sh*0.52);
    }
    // 中心
    px(c,7,7, ...shade([120,90,55],0));
    px(c,8,8, ...shade([120,90,55],0));
  },
  log_side(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) {
      const colVar = (y % 8 < 1) ? -15 : 0; // 水平树皮纹
      for (let x=0;x<16;x++) {
        const v = n(x*0.3, y);
        const d = v * 25 + colVar + (r(10)-5);
        const base = [105, 78, 48];
        px(c,x,y, ...shade(base, d));
        if (r(1) < 0.05) px(c,x,y, ...shade([75,55,33],0)); // 深树皮沟
      }
    }
  },
  leaves(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      if (r(1) < 0.10) { px(c,x,y,0,0,0,0); continue; } // 透空
      const v = n(x,y);
      const d = v * 35 + (r(20)-10);
      px(c,x,y, ...shade([42, 92, 35], d));
      if (r(1) < 0.08) px(c,x,y, ...shade([70,140,55], 0)); // 高光叶
    }
  },
  sand(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 16 + (r(8)-4);
      px(c,x,y, ...shade([222,210,145], d));
      if (r(1) < 0.04) px(c,x,y, ...shade([200,188,120],0));
    }
    // 风纹
    for (let i=0;i<3;i++) {
      const y = 3 + i*5 + (r(2)|0);
      for (let x=0;x<16;x++) if (r(1)<0.5) px(c,x,y, ...shade([235,224,165],0));
    }
  },
  water(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 14;
      px(c,x,y, ...shade([54,108,210], d), 210);
    }
  },
  bedrock(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 30 + (r(20)-10);
      px(c,x,y, ...shade([72,72,72], d));
      if (r(1) < 0.12) px(c,x,y, ...shade([40,40,40],0));
    }
  },
  coal_ore(c, r) { drawOre(c, r, [30,30,32], [60,60,62]); },
  iron_ore(c, r) { drawOre(c, r, [180,135,95], [220,175,130]); },
  gold_ore(c, r) { drawOre(c, r, [225,195,75], [255,225,120]); },
  diamond_ore(c, r) { drawOre(c, r, [95,220,220], [180,255,250]); },
  glass(c, r) {
    c.clearRect(0,0,16,16);
    // 边框
    for (let i=0;i<16;i++) {
      px(c,i,0, 200,225,235,200); px(c,i,15, 200,225,235,200);
      px(c,0,i, 200,225,235,200); px(c,15,i, 200,225,235,200);
    }
    // 高光斜线
    for (let i=0;i<5;i++) px(c,2+i,2+i, 255,255,255,140);
    for (let i=0;i<4;i++) px(c,10+i,3, 255,255,255,100);
    for (let i=0;i<3;i++) px(c,12,8+i, 255,255,255,90);
  },
  brick(c, r) {
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      px(c,x,y, ...shade([155,65,55], r(16)-8));
    }
    // 灰浆缝
    for (let y=0;y<16;y++) if (y%5===4) for (let x=0;x<16;x++) px(c,x,y, 195,190,185);
    for (let y=0;y<16;y+=5) {
      const off = ((y/5)%2)*4;
      for (let x=(off)%8;x<16;x+=8) for (let yy=0;yy<4;yy++) if (y+yy<16) px(c,x,y+yy, 195,190,185);
    }
  },
  snow(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 10 + (r(6)-3);
      px(c,x,y, ...shade([242,247,253], d));
    }
  },
  gravel(c, r) {
    const n = valueNoise(r, 16);
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const v = n(x,y);
      const d = v * 25 + (r(16)-8);
      px(c,x,y, ...shade([132,122,116], d));
    }
    // 砾石块
    for (let i=0;i<10;i++) {
      const x=r(14)|0, y=r(14)|0, s=1+(r(2)|0);
      const sh = 100 + (r(60)|0);
      for (let dy=0;dy<s;dy++) for (let dx=0;dx<s;dx++) px(c,x+dx,y+dy, sh,sh,sh);
    }
  },
};

function drawOre(c, r, dark, light) {
  // 石头底
  const n = valueNoise(r, 16);
  for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
    const v = n(x,y);
    px(c,x,y, ...shade([128,128,128], v*20 + r(8)-4));
  }
  // 矿物团块
  const blobs = 4 + (r(2)|0);
  for (let i=0;i<blobs;i++) {
    const cx = 2 + (r(12)|0), cy = 2 + (r(12)|0);
    const size = 1 + (r(2)|0);
    for (let dy=-1;dy<=size;dy++) for (let dx=-1;dx<=size;dx++) {
      const x = cx+dx, y = cy+dy;
      if (x<0||x>=16||y<0||y>=16) continue;
      if (r(1) < 0.7) {
        const d = r(20)-10;
        px(c,x,y, ...shade(dark, d));
      }
    }
    // 高光点
    px(c, cx, cy, ...shade(light, 0));
  }
}

// ---- 构建 atlas ----
const tileNames = Object.keys(PAINTERS);
const rows = Math.ceil(tileNames.length / COLS);
const atlasW = COLS * TILE, atlasH = rows * TILE;

export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = atlasW; canvas.height = atlasH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const uv = {};
  tileNames.forEach((name, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const sub = document.createElement('canvas');
    sub.width = TILE; sub.height = TILE;
    const sctx = sub.getContext('2d');
    sctx.imageSmoothingEnabled = false;
    PAINTERS[name](sctx, makeRng(i * 9999 + 7));
    ctx.drawImage(sub, col * TILE, row * TILE);
    const u0 = (col * TILE) / atlasW;
    const u1 = ((col + 1) * TILE) / atlasW;
    const v1 = 1 - (row * TILE) / atlasH;
    const v0 = 1 - ((row + 1) * TILE) / atlasH;
    uv[name] = [u0, v0, u1, v1];
  });
  return { canvas, uv, width: atlasW, height: atlasH };
}
