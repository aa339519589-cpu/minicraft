// 方块定义：每个方块 ID 对应 6 个面的纹理名（[px,nx,py,ny,pz,nz]）+ 属性
// 纹理名见 textures.js

export const BLOCK = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  COBBLESTONE: 4,
  PLANKS: 5,
  LOG: 6,
  LEAVES: 7,
  SAND: 8,
  WATER: 9,
  BEDROCK: 10,
  COAL_ORE: 11,
  IRON_ORE: 12,
  GOLD_ORE: 13,
  DIAMOND_ORE: 14,
  GLASS: 15,
  BRICK: 16,
  SNOW: 17,
  GRAVEL: 18,
};

// id → { name, faces:[px,nx,py,ny,pz,nz], transparent, solid, liquid }
export const BLOCKS = {
  [BLOCK.AIR]:         { name: '空气', solid: false, transparent: true },
  [BLOCK.GRASS]:       { name: '草方块', faces: ['grass_side','grass_side','grass_top','dirt','grass_side','grass_side'], solid: true },
  [BLOCK.DIRT]:        { name: '泥土', faces: ['dirt','dirt','dirt','dirt','dirt','dirt'], solid: true },
  [BLOCK.STONE]:       { name: '石头', faces: ['stone','stone','stone','stone','stone','stone'], solid: true },
  [BLOCK.COBBLESTONE]: { name: '圆石', faces: ['cobblestone','cobblestone','cobblestone','cobblestone','cobblestone','cobblestone'], solid: true },
  [BLOCK.PLANKS]:      { name: '木板', faces: ['planks','planks','planks','planks','planks','planks'], solid: true },
  [BLOCK.LOG]:         { name: '原木', faces: ['log_side','log_side','log_top','log_top','log_side','log_side'], solid: true },
  [BLOCK.LEAVES]:      { name: '树叶', faces: ['leaves','leaves','leaves','leaves','leaves','leaves'], solid: true, transparent: true },
  [BLOCK.SAND]:        { name: '沙子', faces: ['sand','sand','sand','sand','sand','sand'], solid: true },
  [BLOCK.WATER]:       { name: '水', faces: ['water','water','water','water','water','water'], solid: false, transparent: true, liquid: true },
  [BLOCK.BEDROCK]:     { name: '基岩', faces: ['bedrock','bedrock','bedrock','bedrock','bedrock','bedrock'], solid: true },
  [BLOCK.COAL_ORE]:    { name: '煤矿石', faces: ['coal_ore','coal_ore','coal_ore','coal_ore','coal_ore','coal_ore'], solid: true },
  [BLOCK.IRON_ORE]:    { name: '铁矿石', faces: ['iron_ore','iron_ore','iron_ore','iron_ore','iron_ore','iron_ore'], solid: true },
  [BLOCK.GOLD_ORE]:    { name: '金矿石', faces: ['gold_ore','gold_ore','gold_ore','gold_ore','gold_ore','gold_ore'], solid: true },
  [BLOCK.DIAMOND_ORE]: { name: '钻石矿石', faces: ['diamond_ore','diamond_ore','diamond_ore','diamond_ore','diamond_ore','diamond_ore'], solid: true },
  [BLOCK.GLASS]:       { name: '玻璃', faces: ['glass','glass','glass','glass','glass','glass'], solid: true, transparent: true },
  [BLOCK.BRICK]:       { name: '砖块', faces: ['brick','brick','brick','brick','brick','brick'], solid: true },
  [BLOCK.SNOW]:        { name: '雪', faces: ['snow','snow','snow','snow','snow','snow'], solid: true },
  [BLOCK.GRAVEL]:      { name: '沙砾', faces: ['gravel','gravel','gravel','gravel','gravel','gravel'], solid: true },
};

// 玩家可放在快捷栏的方块
export const PLACEABLE = [
  BLOCK.GRASS, BLOCK.DIRT, BLOCK.STONE, BLOCK.COBBLESTONE, BLOCK.PLANKS,
  BLOCK.LOG, BLOCK.LEAVES, BLOCK.SAND, BLOCK.GLASS, BLOCK.BRICK,
  BLOCK.SNOW, BLOCK.GRAVEL, BLOCK.COAL_ORE, BLOCK.IRON_ORE, BLOCK.GOLD_ORE, BLOCK.DIAMOND_ORE,
];

export function isSolid(id) {
  const b = BLOCKS[id];
  return b && b.solid;
}
export function isTransparent(id) {
  if (id === BLOCK.AIR) return true;
  const b = BLOCKS[id];
  return b ? !!b.transparent : false;
}
export function isLiquid(id) {
  const b = BLOCKS[id];
  return b ? !!b.liquid : false;
}
