// 主程序：渲染循环、输入、区块加载、方块交互、HUD、昼夜、存档
import * as THREE from 'three';
import { World, CHUNK_SIZE, WORLD_HEIGHT } from './world.js';
import { buildAtlas } from './textures.js';
import { BLOCK, BLOCKS, PLACEABLE, isSolid, isLiquid } from './blocks.js';
import { Player, raycast } from './player.js';

// ---- 渲染器 / 场景 / 相机 ----
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 38, 88);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);

// ---- 光照 ----
const sunLight = new THREE.DirectionalLight(0xffffff, 1.0);
sunLight.position.set(50, 80, 30);
scene.add(sunLight);
const ambient = new THREE.AmbientLight(0xffffff, 0.55);
scene.add(ambient);
const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x556644, 0.4);
scene.add(hemi);

// ---- 天空：渐变天穹 + 太阳 + 月亮 + 星星 + 云 ----
const skyGeo = new THREE.SphereGeometry(500, 32, 16);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: {
    topColor: { value: new THREE.Color(0x4a90d9) },
    bottomColor: { value: new THREE.Color(0xc6e8ff) },
    offset: { value: 33 },
    exponent: { value: 0.6 },
  },
  vertexShader: `
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: `
    uniform vec3 topColor; uniform vec3 bottomColor;
    uniform float offset; uniform float exponent;
    varying vec3 vWorldPos;
    void main() {
      float h = normalize(vWorldPos + vec3(0.0, offset, 0.0)).y;
      float t = max(pow(max(h, 0.0), exponent), 0.0);
      gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
    }`,
});
const sky = new THREE.Mesh(skyGeo, skyMat);
scene.add(sky);

// 太阳（发光球 + 光晕）
const sunMesh = new THREE.Mesh(
  new THREE.SphereGeometry(12, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0xfff4cc, fog: false })
);
scene.add(sunMesh);
const sunGlow = new THREE.Mesh(
  new THREE.SphereGeometry(18, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0xfff4cc, transparent: true, opacity: 0.25, fog: false })
);
scene.add(sunGlow);

// 月亮
const moonMesh = new THREE.Mesh(
  new THREE.SphereGeometry(8, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0xeaeef5, fog: false })
);
scene.add(moonMesh);

// 星星（夜晚显示）
const starGeo = new THREE.BufferGeometry();
const starCount = 400;
const starPos = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i++) {
  // 随机分布在半球
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(Math.random()); // 0..pi/2，只在上半球
  const r = 450;
  starPos[i*3] = r * Math.sin(phi) * Math.cos(theta);
  starPos[i*3+1] = r * Math.cos(phi);
  starPos[i*3+2] = r * Math.sin(phi) * Math.sin(theta);
}
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0, fog: false });
const stars = new THREE.Points(starGeo, starMat);
scene.add(stars);

// 云层：一片半透明白色平面，缓慢飘动
const cloudCanvas = document.createElement('canvas');
cloudCanvas.width = 256; cloudCanvas.height = 256;
{
  const cctx = cloudCanvas.getContext('2d');
  cctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * 256, y = Math.random() * 256, r = 15 + Math.random() * 30;
    const g = cctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    cctx.fillStyle = g;
    cctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
const cloudTex = new THREE.CanvasTexture(cloudCanvas);
const cloudGeo = new THREE.PlaneGeometry(400, 400);
const cloudMat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, opacity: 0.6, depthWrite: false, fog: false });
const clouds = new THREE.Mesh(cloudGeo, cloudMat);
clouds.rotation.x = -Math.PI / 2;
clouds.position.y = WORLD_HEIGHT + 20;
scene.add(clouds);

// ---- 纹理图集 ----
const atlas = buildAtlas();
const tex = new THREE.CanvasTexture(atlas.canvas);
tex.magFilter = THREE.NearestFilter;
tex.minFilter = THREE.NearestFilter;
tex.colorSpace = THREE.SRGBColorSpace;
tex.generateMipmaps = false;

const opaqueMat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
const transMat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
// 水：自定义着色器，顶面顶点随时间正弦波动 + UV 流动
const waterMat = new THREE.ShaderMaterial({
  uniforms: {
    map: { value: tex },
    time: { value: 0 },
    fogColor: { value: new THREE.Color(0xc6e8ff) },
    fogNear: { value: 38 },
    fogFar: { value: 88 },
  },
  transparent: true,
  depthWrite: false,
  vertexColors: true,
  vertexShader: `
    uniform float time;
    varying vec2 vUv;
    varying vec3 vColor;
    varying float vFogDepth;
    void main() {
      vUv = uv;
      vColor = color;
      vec3 p = position;
      // 只对顶面（法线 y>0）的顶点做波动
      if (normal.y > 0.5) {
        p.y += sin(p.x * 2.5 + time * 1.8) * 0.06 + cos(p.z * 2.2 + time * 1.5) * 0.06;
      }
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vFogDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform sampler2D map;
    uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
    varying vec2 vUv; varying vec3 vColor; varying float vFogDepth;
    void main() {
      vec4 tex = texture2D(map, vUv);
      vec3 c = tex.rgb * vColor;
      float fog = smoothstep(fogNear, fogFar, vFogDepth);
      c = mix(c, fogColor, fog);
      gl_FragColor = vec4(c, 0.72);
    }`,
});

// ---- 世界 ----
let world = loadWorld() || new World((Math.random() * 1e9) | 0);
const player = new Player(world, camera);
player.spawn();

// ---- 区块网格管理 ----
const chunkMeshes = new Map(); // key → { opaque, transparent }
const RENDER_DIST = 5;

function ensureChunkMesh(cx, cz) {
  const k = cx + ',' + cz;
  const ch = world.ensureChunk(cx, cz);
  if (!chunkMeshes.has(k) || ch.dirty) {
    rebuildChunk(cx, cz);
  }
}

function rebuildChunk(cx, cz) {
  const k = cx + ',' + cz;
  const ch = world.ensureChunk(cx, cz);
  let entry = chunkMeshes.get(k);
  if (!entry) {
    entry = { opaque: null, transparent: null, water: null };
    chunkMeshes.set(k, entry);
  }
  // 移除旧 mesh
  for (const m of [entry.opaque, entry.transparent, entry.water]) {
    if (m) { scene.remove(m); m.geometry.dispose(); }
  }
  const geom = world.buildChunkGeometry(ch, atlas.uv);
  entry.opaque = geom.opaque.count ? new THREE.Mesh(makeBufferGeometry(geom.opaque), opaqueMat) : null;
  entry.transparent = geom.transparent.count ? new THREE.Mesh(makeBufferGeometry(geom.transparent), transMat) : null;
  entry.water = geom.water.count ? new THREE.Mesh(makeBufferGeometry(geom.water), waterMat) : null;
  if (entry.opaque) scene.add(entry.opaque);
  if (entry.transparent) scene.add(entry.transparent);
  if (entry.water) scene.add(entry.water);
  ch.dirty = false;
}

function makeBufferGeometry(g) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(g.normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(g.color, 3));
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  return geo;
}

function updateChunks() {
  const pcx = Math.floor(player.pos.x / CHUNK_SIZE);
  const pcz = Math.floor(player.pos.z / CHUNK_SIZE);
  // 加载
  for (let dz = -RENDER_DIST; dz <= RENDER_DIST; dz++) {
    for (let dx = -RENDER_DIST; dx <= RENDER_DIST; dx++) {
      if (dx * dx + dz * dz > (RENDER_DIST + 0.5) ** 2) continue;
      ensureChunkMesh(pcx + dx, pcz + dz);
    }
  }
  // 卸载远处
  for (const k of chunkMeshes.keys()) {
    const [cx, cz] = k.split(',').map(Number);
    if (Math.abs(cx - pcx) > RENDER_DIST + 2 || Math.abs(cz - pcz) > RENDER_DIST + 2) {
      const entry = chunkMeshes.get(k);
      for (const m of [entry.opaque, entry.transparent, entry.water]) {
        if (m) { scene.remove(m); m.geometry.dispose(); }
      }
      chunkMeshes.delete(k);
      world.chunks.delete(k);
    }
  }
}

// ---- 输入 ----
const input = { forward: false, back: false, left: false, right: false, jump: false, sneak: false, sprint: false };
let locked = false;
let selectedSlot = 0;
const hotbar = PLACEABLE.slice(0, 9);

const overlay = document.getElementById('overlay');
const playBtn = document.getElementById('playBtn');
const crosshair = document.getElementById('crosshair');
const hotbarEl = document.getElementById('hotbar');
const debugEl = document.getElementById('debug');
const toastEl = document.getElementById('toast');
const mobileUI = document.getElementById('mobileUI');

// 触摸设备检测
const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

playBtn.addEventListener('click', () => {
  startGame();
});

function startGame() {
  locked = true;
  overlay.classList.add('hidden');
  crosshair.style.display = 'block';
  hotbarEl.style.display = 'flex';
  debugEl.style.display = isTouch ? 'none' : 'block'; // 手机端隐藏调试
  if (isTouch) mobileUI.classList.add('active');
}

// 桌面端 pointer lock
if (!isTouch) {
  document.addEventListener('pointerlockchange', () => {
    locked = (document.pointerLockElement === canvas);
    overlay.classList.toggle('hidden', locked);
    crosshair.style.display = locked ? 'block' : 'none';
    hotbarEl.style.display = locked ? 'flex' : 'none';
    debugEl.style.display = locked ? 'block' : 'none';
  });
}

document.addEventListener('mousemove', (e) => {
  if (!locked) return;
  const s = 0.0022;
  player.yaw -= e.movementX * s;
  player.pitch -= e.movementY * s;
  const lim = Math.PI / 2 - 0.01;
  player.pitch = Math.max(-lim, Math.min(lim, player.pitch));
});

// ---- 触摸控制 ----
if (isTouch) {
  const joystick = document.getElementById('moveJoystick');
  const knob = document.getElementById('joystickKnob');
  const lookArea = document.getElementById('lookArea');
  const btnJump = document.getElementById('btnJump');
  const btnFly = document.getElementById('btnFly');
  const btnBreak = document.getElementById('btnBreak');
  const btnPlace = document.getElementById('btnPlace');

  // 摇杆移动
  let joyId = null, joyCenter = null;
  const joyVec = { x: 0, y: 0 };
  joystick.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    joyId = t.identifier;
    const r = joystick.getBoundingClientRect();
    joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, { passive: false });
  joystick.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== joyId) continue;
      let dx = t.clientX - joyCenter.x;
      let dy = t.clientY - joyCenter.y;
      const max = 50;
      const dist = Math.hypot(dx, dy);
      if (dist > max) { dx = dx / dist * max; dy = dy / dist * max; }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      joyVec.x = dx / max;
      joyVec.y = dy / max;
    }
  }, { passive: false });
  joystick.addEventListener('touchend', (e) => {
    e.preventDefault();
    joyId = null; joyVec.x = 0; joyVec.y = 0;
    knob.style.transform = 'translate(-50%, -50%)';
  }, { passive: false });

  // 摇杆 → input（在主循环读取 joyVec）
  window.__joy = joyVec;

  // 拖拽视角
  let lookId = null, lookLast = null;
  lookArea.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    lookId = t.identifier;
    lookLast = { x: t.clientX, y: t.clientY };
  }, { passive: false });
  lookArea.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== lookId) continue;
      const dx = t.clientX - lookLast.x;
      const dy = t.clientY - lookLast.y;
      lookLast = { x: t.clientX, y: t.clientY };
      const s = 0.005;
      player.yaw -= dx * s;
      player.pitch -= dy * s;
      const lim = Math.PI / 2 - 0.01;
      player.pitch = Math.max(-lim, Math.min(lim, player.pitch));
    }
  }, { passive: false });
  lookArea.addEventListener('touchend', (e) => { e.preventDefault(); lookId = null; }, { passive: false });

  // 跳跃按钮
  btnJump.addEventListener('touchstart', (e) => { e.preventDefault(); input.jump = true; btnJump.classList.add('held'); }, { passive: false });
  btnJump.addEventListener('touchend', (e) => { e.preventDefault(); input.jump = false; btnJump.classList.remove('held'); }, { passive: false });

  // 飞行按钮
  btnFly.addEventListener('touchstart', (e) => {
    e.preventDefault();
    player.flying = !player.flying; player.vel.y = 0;
    toast(player.flying ? '飞行模式 ON' : '飞行模式 OFF');
  }, { passive: false });

  // 挖掘按钮：按住持续破坏
  let touchBreakTimer = null;
  btnBreak.addEventListener('touchstart', (e) => {
    e.preventDefault();
    btnBreak.classList.add('held');
    mouseDown = 1;
    // 持续触发破坏
    const doBreak = () => {
      if (mouseDown !== 1) return;
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      const hit = raycast(world, camera.position, dir, 6);
      if (hit) {
        const id = world.getBlock(hit.x, hit.y, hit.z);
        if (id !== BLOCK.AIR && id !== BLOCK.BEDROCK) {
          spawnBreakParticles(hit.x, hit.y, hit.z, id);
          world.setBlock(hit.x, hit.y, hit.z, BLOCK.AIR);
          rebuildAround(hit.x, hit.z);
        }
      }
    };
    doBreak();
    touchBreakTimer = setInterval(doBreak, 500);
  }, { passive: false });
  btnBreak.addEventListener('touchend', (e) => {
    e.preventDefault();
    btnBreak.classList.remove('held');
    mouseDown = 0;
    if (touchBreakTimer) { clearInterval(touchBreakTimer); touchBreakTimer = null; }
  }, { passive: false });

  // 放置按钮
  btnPlace.addEventListener('touchstart', (e) => {
    e.preventDefault();
    btnPlace.classList.add('held');
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const hit = raycast(world, camera.position, dir, 6);
    if (hit) {
      const px = hit.x + hit.nx, py = hit.y + hit.ny, pz = hit.z + hit.nz;
      if (!overlapsPlayer(px, py, pz)) {
        if (world.getBlock(px, py, pz) === BLOCK.AIR || isLiquid(world.getBlock(px, py, pz))) {
          world.setBlock(px, py, pz, hotbar[selectedSlot]);
          rebuildAround(px, pz);
        }
      }
    }
  }, { passive: false });
  btnPlace.addEventListener('touchend', (e) => { e.preventDefault(); btnPlace.classList.remove('held'); }, { passive: false });

  // 手机端快捷栏点选
  hotbarEl.addEventListener('touchstart', (e) => {
    if (e.target.closest('.slot')) {
      const idx = [...hotbarEl.children].indexOf(e.target.closest('.slot'));
      if (idx >= 0) { selectedSlot = idx; updateHotbarUI(); }
    }
  }, { passive: true });
}

document.addEventListener('keydown', (e) => {
  if (!locked) return;
  switch (e.code) {
    case 'KeyW': input.forward = true; break;
    case 'KeyS': input.back = true; break;
    case 'KeyA': input.left = true; break;
    case 'KeyD': input.right = true; break;
    case 'Space': input.jump = true; e.preventDefault(); break;
    case 'ShiftLeft': input.sneak = true; break;
    case 'ShiftRight': input.sneak = true; break;
    case 'ControlLeft': input.sprint = true; break;
    case 'KeyF': player.flying = !player.flying; player.vel.y = 0; toast(player.flying ? '飞行模式 ON' : '飞行模式 OFF'); break;
    case 'KeyR': regenerate(); break;
    case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5':
    case 'Digit6': case 'Digit7': case 'Digit8': case 'Digit9':
      selectedSlot = +e.code.slice(5) - 1; updateHotbarUI(); break;
  }
});
document.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW': input.forward = false; break;
    case 'KeyS': input.back = false; break;
    case 'KeyA': input.left = false; break;
    case 'KeyD': input.right = false; break;
    case 'Space': input.jump = false; break;
    case 'ShiftLeft': input.sneak = false; break;
    case 'ShiftRight': input.sneak = false; break;
    case 'ControlLeft': input.sprint = false; break;
  }
});

// 滚轮切换
document.addEventListener('wheel', (e) => {
  if (!locked) return;
  if (e.deltaY > 0) selectedSlot = (selectedSlot + 1) % hotbar.length;
  else selectedSlot = (selectedSlot - 1 + hotbar.length) % hotbar.length;
  updateHotbarUI();
});

// 鼠标：左键持续破坏，右键放置
let mouseDown = 0; // 0 无, 1 左, 2 右
let breakTarget = null; // {x,y,z, progress}
const BREAK_TIME = 0.35; // 秒，破坏一个方块所需

document.addEventListener('mousedown', (e) => {
  if (!locked) return;
  if (e.button === 0) mouseDown = 1;
  else if (e.button === 2) {
    mouseDown = 2;
    // 放置（即时）
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const hit = raycast(world, camera.position, dir, 6);
    if (hit) {
      const px = hit.x + hit.nx, py = hit.y + hit.ny, pz = hit.z + hit.nz;
      if (!overlapsPlayer(px, py, pz)) {
        if (world.getBlock(px, py, pz) === BLOCK.AIR || isLiquid(world.getBlock(px, py, pz))) {
          world.setBlock(px, py, pz, hotbar[selectedSlot]);
          rebuildAround(px, pz);
        }
      }
    }
  }
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) { mouseDown = 0; breakTarget = null; highlight.scale.set(1,1,1); }
  else if (e.button === 2) mouseDown = 0;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());

// 持续破坏逻辑（在主循环调用）
function tickBreaking(dt) {
  if (mouseDown !== 1) { breakTarget = null; highlight.scale.set(1,1,1); return; }
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const hit = raycast(world, camera.position, dir, 6);
  if (!hit) { breakTarget = null; highlight.scale.set(1,1,1); return; }
  // 切换目标时重置进度
  if (!breakTarget || breakTarget.x !== hit.x || breakTarget.y !== hit.y || breakTarget.z !== hit.z) {
    breakTarget = { x: hit.x, y: hit.y, z: hit.z, progress: 0 };
  }
  const id = world.getBlock(hit.x, hit.y, hit.z);
  if (id === BLOCK.AIR || id === BLOCK.BEDROCK) return;
  breakTarget.progress += dt / BREAK_TIME;
  // 高亮框脉动表示破坏进度
  const s = 1 + Math.sin(breakTarget.progress * 10) * 0.02 * breakTarget.progress;
  highlight.scale.set(s, s, s);
  if (breakTarget.progress >= 1) {
    // 破坏！生成粒子
    spawnBreakParticles(hit.x, hit.y, hit.z, id);
    world.setBlock(hit.x, hit.y, hit.z, BLOCK.AIR);
    rebuildAround(hit.x, hit.z);
    breakTarget = null;
    highlight.scale.set(1,1,1);
  }
}

// ---- 破坏粒子 ----
const particles = []; // {mesh, vel, life}
const particleGeo = new THREE.BoxGeometry(0.15, 0.15, 0.15);
function spawnBreakParticles(x, y, z, blockId) {
  const def = BLOCKS[blockId];
  if (!def) return;
  const texName = def.faces[2] || def.faces[0];
  const uv = atlas.uv[texName];
  // 用纯色小方块（取纹理中心像素颜色）
  const color = sampleTexColor(uv);
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshBasicMaterial({ color, fog: true });
    const m = new THREE.Mesh(particleGeo, mat);
    m.position.set(x + 0.5 + (Math.random()-0.5)*0.6, y + 0.5 + (Math.random()-0.5)*0.6, z + 0.5 + (Math.random()-0.5)*0.6);
    scene.add(m);
    particles.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random()-0.5)*4, Math.random()*4+2, (Math.random()-0.5)*4),
      life: 0.8,
    });
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      p.mesh.material.dispose();
      particles.splice(i, 1);
      continue;
    }
    p.vel.y -= 20 * dt;
    p.mesh.position.x += p.vel.x * dt;
    p.mesh.position.y += p.vel.y * dt;
    p.mesh.position.z += p.vel.z * dt;
    p.mesh.rotation.x += dt * 5;
    p.mesh.rotation.y += dt * 5;
    p.mesh.scale.setScalar(Math.max(0.1, p.life / 0.8));
  }
}
function sampleTexColor(uv) {
  // 从 atlas canvas 采样中心像素
  const [u0, v0, u1, v1] = uv;
  const cx = ((u0 + u1) / 2) * atlas.width;
  const cy = ((1 - (v0 + v1) / 2)) * atlas.height;
  const data = atlas.canvas.getContext('2d').getImageData(cx|0, cy|0, 1, 1).data;
  return new THREE.Color(data[0]/255, data[1]/255, data[2]/255);
}

function rebuildAround(x, z) {
  const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
  rebuildChunk(cx, cz);
  // 边界
  const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
  if (lx === 0) rebuildChunk(cx - 1, cz);
  if (lx === CHUNK_SIZE - 1) rebuildChunk(cx + 1, cz);
  if (lz === 0) rebuildChunk(cx, cz - 1);
  if (lz === CHUNK_SIZE - 1) rebuildChunk(cx, cz + 1);
  saveWorld();
}

function overlapsPlayer(x, y, z) {
  const half = 0.3, H = 1.8;
  const minX = x, maxX = x + 1, minY = y, maxY = y + 1, minZ = z, maxZ = z + 1;
  const pMinX = player.pos.x - half, pMaxX = player.pos.x + half;
  const pMinY = player.pos.y, pMaxY = player.pos.y + H;
  const pMinZ = player.pos.z - half, pMaxZ = player.pos.z + half;
  return minX < pMaxX && maxX > pMinX && minY < pMaxY && maxY > pMinY && minZ < pMaxZ && maxZ > pMinZ;
}

// ---- 快捷栏 UI ----
function buildHotbarUI() {
  hotbarEl.innerHTML = '';
  hotbar.forEach((id, i) => {
    const slot = document.createElement('div');
    slot.className = 'slot' + (i === selectedSlot ? ' active' : '');
    slot.dataset.idx = i;
    const name = BLOCKS[id].name;
    slot.innerHTML = `<span class="num">${i + 1}</span><canvas width="40" height="40"></canvas><span class="name">${name}</span>`;
    const cv = slot.querySelector('canvas');
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    // 画一个该方块的等距小图：取顶面 + 两个侧面
    drawBlockIcon(ctx, id);
    slot.addEventListener('click', () => { selectedSlot = i; updateHotbarUI(); });
    hotbarEl.appendChild(slot);
  });
}
function updateHotbarUI() {
  [...hotbarEl.children].forEach((el, i) => el.classList.toggle('active', i === selectedSlot));
}

// 用 atlas 里的纹理拼一个伪 3D 方块图标
const iconCache = {};
function drawBlockIcon(ctx, id) {
  if (iconCache[id]) { ctx.drawImage(iconCache[id], 0, 0); return; }
  const off = document.createElement('canvas');
  off.width = 40; off.height = 40;
  const c = off.getContext('2d');
  c.imageSmoothingEnabled = false;
  const def = BLOCKS[id];
  const top = atlas.uv[def.faces[2]] || atlas.uv['stone'];
  const side = atlas.uv[def.faces[0]] || atlas.uv['stone'];
  // 顶面菱形
  drawTileDiamond(c, atlas.canvas, top, 20, 4, 16, 16, 1.0);
  // 左侧面
  drawTileParallelogram(c, atlas.canvas, side, 4, 20, 16, 16, 'left', 0.78);
  // 右侧面
  drawTileParallelogram(c, atlas.canvas, side, 20, 20, 16, 16, 'right', 0.62);
  iconCache[id] = off;
  ctx.drawImage(off, 0, 0);
}
function uvToSrc(uv) {
  const [u0, v0, u1, v1] = uv;
  return [u0 * atlas.width, (1 - v1) * atlas.height, (u1 - u0) * atlas.width, (v1 - v0) * atlas.height];
}
// 顶面菱形（等距）
function drawTileDiamond(c, src, uv, cx, cy, w, h, light) {
  const [sx, sy, sw, sh] = uvToSrc(uv);
  // 用 4 个三角形近似菱形采样：简化为直接 drawImage 到菱形区域用裁剪
  c.save();
  c.beginPath();
  c.moveTo(cx, cy);
  c.lineTo(cx + w / 2, cy + h / 4);
  c.lineTo(cx, cy + h / 2);
  c.lineTo(cx - w / 2, cy + h / 4);
  c.closePath();
  c.clip();
  c.drawImage(src, sx, sy, sw, sh, cx - w / 2, cy, w, h / 2);
  c.restore();
  if (light < 1) { c.save(); c.globalAlpha = (1 - light) * 0.8; c.fillStyle = '#000'; c.fill(); c.restore(); }
}
function drawTileParallelogram(c, src, uv, x, y, w, h, side, light) {
  const [sx, sy, sw, sh] = uvToSrc(uv);
  c.save();
  c.beginPath();
  if (side === 'left') {
    c.moveTo(x, y);
    c.lineTo(x + w / 2, y - h / 4);
    c.lineTo(x + w / 2, y + h - h / 4);
    c.lineTo(x, y + h);
  } else {
    c.moveTo(x + w / 2, y - h / 4);
    c.lineTo(x + w, y);
    c.lineTo(x + w, y + h);
    c.lineTo(x + w / 2, y + h - h / 4);
  }
  c.closePath();
  c.clip();
  c.drawImage(src, sx, sy, sw, sh, x, y - h / 4, w, h + h / 4);
  c.restore();
  if (light < 1) { c.save(); c.globalAlpha = (1 - light); c.fillStyle = '#000'; c.fill(); c.restore(); }
}

// ---- 选中方块高亮框 ----
const highlightGeo = new THREE.BoxGeometry(1.002, 1.002, 1.002);
const highlightMat = new THREE.MeshBasicMaterial({ color: 0x000000, wireframe: true, transparent: true, opacity: 0.4 });
const highlight = new THREE.Mesh(highlightGeo, highlightMat);
highlight.visible = false;
scene.add(highlight);

// ---- 昼夜 ----
const dayLength = 240; // 秒
let timeOfDay = 0.3; // 0=日出, 0.25=正午, 0.5=日落, 0.75=午夜

function updateSky(dt) {
  if (locked) timeOfDay = (timeOfDay + dt / dayLength) % 1;
  const ang = timeOfDay * Math.PI * 2 - Math.PI / 2;
  const sunY = Math.sin(ang);
  const sunX = Math.cos(ang);
  // 太阳与月亮位置（天穹半径 400）
  const R = 400;
  sunMesh.position.set(sunX * R, sunY * R, 40);
  sunGlow.position.copy(sunMesh.position);
  moonMesh.position.set(-sunX * R, -sunY * R, 40);
  sunLight.position.set(sunX * 200, Math.max(sunY, -0.1) * 200 + 10, 40).normalize().multiplyScalar(100);

  // 天空始终跟随相机（天穹球体）
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
  // 星空随相机旋转感（不旋转，但位置跟随）
  sunMesh.position.add(camera.position);
  sunGlow.position.add(camera.position);
  moonMesh.position.add(camera.position);

  // 云层跟随 + 飘动
  clouds.position.x = camera.position.x + Math.sin(performance.now() * 0.00002) * 30;
  clouds.position.z = camera.position.z + Math.cos(performance.now() * 0.00002) * 30;
  clouds.position.y = camera.position.y + 60;

  // 昼夜色彩
  const day = Math.max(0, sunY);            // 白天度 0..1
  const night = Math.max(0, -sunY);          // 夜晚度 0..1
  const dusk = 1 - Math.abs(sunY) * 2;       // 黎明/黄昏度（地平线附近）
  const duskClamp = Math.max(0, Math.min(1, dusk)) * (Math.abs(sunY) < 0.3 ? 1 : 0);

  // 天空顶/底色
  const dayTop = new THREE.Color(0x4a90d9);
  const dayBot = new THREE.Color(0xc6e8ff);
  const nightTop = new THREE.Color(0x05071a);
  const nightBot = new THREE.Color(0x1a2440);
  const duskTop = new THREE.Color(0x2a3a6a);
  const duskBot = new THREE.Color(0xff8855);

  const topC = dayTop.clone().lerp(nightTop, night).lerp(duskTop, duskClamp * 0.5);
  const botC = dayBot.clone().lerp(nightBot, night).lerp(duskBot, duskClamp * 0.7);
  skyMat.uniforms.topColor.value.copy(topC);
  skyMat.uniforms.bottomColor.value.copy(botC);

  // 背景/雾色用底色
  scene.background = botC.clone();
  scene.fog.color = botC.clone();

  // 光照强度
  sunLight.intensity = 0.15 + day * 0.95;
  sunLight.color.setHex(duskClamp > 0.3 ? 0xffaa66 : 0xffffff);
  ambient.intensity = 0.18 + day * 0.42 + night * 0.1;
  hemi.intensity = 0.2 + day * 0.3;
  hemi.color.copy(dayBot).lerp(nightBot, night);

  // 太阳/月亮可见性
  sunMesh.visible = sunY > -0.2;
  sunGlow.visible = sunY > -0.2;
  moonMesh.visible = sunY < 0.2;
  // 星星淡入淡出
  starMat.opacity = Math.max(0, night - 0.1) * 1.2;
  // 云层只在白天明显
  cloudMat.opacity = day * 0.6;
  // 水材质 fog 跟随
  waterMat.uniforms.fogColor.value.copy(botC);
  waterMat.uniforms.fogNear.value = scene.fog.near;
  waterMat.uniforms.fogFar.value = scene.fog.far;
}

// ---- toast ----
let toastTimer = 0;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  toastTimer = 1.6;
}

// ---- 存档 ----
const SAVE_KEY = 'minicraft_save';
function saveWorld() {
  try { localStorage.setItem(SAVE_KEY, world.serialize()); } catch (e) { console.warn('存档失败', e); }
}
function loadWorld() {
  try {
    const s = localStorage.getItem(SAVE_KEY);
    if (s) return World.deserialize(s);
  } catch (e) { console.warn('读档失败', e); }
  return null;
}
function regenerate() {
  localStorage.removeItem(SAVE_KEY);
  // 清理旧 mesh
  for (const [, entry] of chunkMeshes) {
    for (const m of [entry.opaque, entry.transparent, entry.water]) {
      if (m) { scene.remove(m); m.geometry.dispose(); }
    }
  }
  chunkMeshes.clear();
  world = new World((Math.random() * 1e9) | 0);
  player.world = world;
  player.spawn();
  player.vel.set(0, 0, 0);
  toast('已重新生成世界');
}

// 自动存档
setInterval(() => { if (locked) saveWorld(); }, 10000);

// ---- 窗口缩放 ----
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- 第一人称手持方块视图 ----
// 用一个独立的小场景/相机叠加渲染，附着在屏幕右下，随移动摆动
const handScene = new THREE.Scene();
const handCamera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.01, 10);
handCamera.position.set(0, 0, 0);
handCamera.rotation.set(0, 0, 0);
const handLight = new THREE.DirectionalLight(0xffffff, 1.2);
handLight.position.set(0.5, 1, 0.8);
handScene.add(handLight);
handScene.add(new THREE.AmbientLight(0xffffff, 0.6));

// 手持方块 mesh（用方块 6 面构造一个小立方体）
let handMesh = null;
function buildHandMesh(blockId) {
  if (handMesh) { handScene.remove(handMesh); handMesh.geometry.dispose(); handMesh.material.forEach(m=>m.dispose()); }
  const def = BLOCKS[blockId];
  if (!def) return;
  const geo = new THREE.BoxGeometry(0.4, 0.4, 0.4); // 缩小，避免挡视线
  // 6 面材质，每面用 atlas 对应 tile
  const mats = def.faces.map(name => {
    const uv = atlas.uv[name] || atlas.uv['stone'];
    return new THREE.MeshLambertMaterial({ map: makeTileTexture(uv), vertexColors: false });
  });
  handMesh = new THREE.Mesh(geo, mats);
  handScene.add(handMesh);
}
// 从 atlas 裁出单个 tile 做独立纹理（避免 UV 重算）
function makeTileTexture(uv) {
  const [u0, v0, u1, v1] = uv;
  const sx = (u0 * atlas.width) | 0;
  const sy = ((1 - v1) * atlas.height) | 0;
  const sw = ((u1 - u0) * atlas.width) | 0;
  const sh = ((v1 - v0) * atlas.height) | 0;
  const c = document.createElement('canvas');
  c.width = sw; c.height = sh;
  c.getContext('2d').drawImage(atlas.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let lastHandBlock = -1;
function updateHandView(dt) {
  if (!locked) { if (handMesh) handMesh.visible = false; return; }
  const id = hotbar[selectedSlot];
  if (id !== lastHandBlock) { buildHandMesh(id); lastHandBlock = id; }
  if (!handMesh) return;
  handMesh.visible = true;
  // 基础位置：右下角，靠边且远，不挡视野
  handMesh.position.set(0.32, -0.26, -0.6);
  handMesh.rotation.set(-0.25, -0.6, 0.08);
  // 走路摆动（基于水平速度）
  const speed = Math.hypot(player.vel.x, player.vel.z);
  const t = performance.now() * 0.008;
  const swing = speed > 0.1 ? Math.sin(t) * 0.03 * Math.min(speed / 5, 1.5) : 0;
  const bob = speed > 0.1 ? Math.abs(Math.sin(t)) * 0.015 : 0;
  // 破坏时下挥动画
  const breakAnim = (mouseDown === 1) ? Math.sin(performance.now() * 0.02) * 0.08 - 0.05 : 0;
  handMesh.position.y += bob + breakAnim;
  handMesh.position.x += swing * 0.5;
  handMesh.rotation.z += swing + breakAnim;
}

// ---- 主循环 ----
let last = performance.now();
let frameCount = 0, fpsTime = 0, fps = 0;

function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (locked) {
    // 触摸摇杆同步到 input
    if (isTouch && window.__joy) { input.moveX = window.__joy.x; input.moveY = window.__joy.y; }
    player.update(input, dt);
    updateChunks();
    tickBreaking(dt);
    updateParticles(dt);

    // 选中高亮
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const hit = raycast(world, camera.position, dir, 6);
    if (hit) {
      highlight.visible = true;
      highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    } else { highlight.visible = false; breakTarget = null; }
  }

  updateSky(dt);
  updateHandView(dt);
  waterMat.uniforms.time.value = now * 0.001;

  // toast 计时
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) toastEl.classList.remove('show'); }

  renderer.render(scene, camera);
  // 叠加手持视图（清深度缓冲）
  if (handMesh && handMesh.visible) {
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(handScene, handCamera);
    renderer.autoClear = true;
  }

  // FPS / 调试
  frameCount++; fpsTime += dt;
  if (fpsTime >= 0.5) { fps = Math.round(frameCount / fpsTime); frameCount = 0; fpsTime = 0; }
  if (locked) {
    const pcx = Math.floor(player.pos.x / CHUNK_SIZE), pcz = Math.floor(player.pos.z / CHUNK_SIZE);
    const tod = (timeOfDay * 24).toFixed(1);
    debugEl.textContent =
      `FPS ${fps}\n` +
      `XYZ ${player.pos.x.toFixed(1)} ${player.pos.y.toFixed(1)} ${player.pos.z.toFixed(1)}\n` +
      `Chunk ${pcx},${pcz}  已加载 ${chunkMeshes.size}\n` +
      `时间 ${tod}时  飞行 ${player.flying ? 'ON' : 'off'}  ${player.inWater ? '水中' : ''}\n` +
      `方块 ${BLOCKS[hotbar[selectedSlot]].name}`;
  }

  requestAnimationFrame(loop);
}

buildHotbarUI();
// 预加载出生点区块
updateChunks();
requestAnimationFrame(loop);
