// 玩家：第一人称视角 + AABB 碰撞 + 重力/跳跃 + 飞行模式
import * as THREE from 'three';
import { World, CHUNK_SIZE, WORLD_HEIGHT } from './world.js';
import { isSolid, isLiquid } from './blocks.js';

const PLAYER_W = 0.6, PLAYER_H = 1.8, EYE = 1.62;
const GRAVITY = 26, JUMP = 8.5, WALK = 4.3, SPRINT = 6.8, FLY = 9, FLY_FAST = 18;
const TERMINAL = 55;

export class Player {
  constructor(world, camera) {
    this.world = world;
    this.camera = camera;
    this.pos = new THREE.Vector3(8, 40, 8);
    this.vel = new THREE.Vector3();
    this.yaw = 0;    // 绕 Y
    this.pitch = 0;  // 绕 X
    this.onGround = false;
    this.flying = false;
    this.inWater = false;
  }

  spawn() {
    // 找到出生点上方的地面
    const x = 8, z = 8;
    for (let y = WORLD_HEIGHT - 1; y > 0; y--) {
      if (isSolid(this.world.getBlock(x, y, z))) {
        this.pos.set(x + 0.5, y + 1.001, z + 0.5);
        return;
      }
    }
    this.pos.set(x + 0.5, 40, z + 0.5);
  }

  // 输入：移动方向（基于按键），dt
  update(input, dt) {
    // 朝向
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // 前向（水平面）
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    let mx = 0, mz = 0;
    // 触摸摇杆：连续值（moveX 右, moveY 下为正 → 转成前后左右）
    if (input.moveX !== undefined || input.moveY !== undefined) {
      const jx = input.moveX || 0, jy = input.moveY || 0;
      mx += forward.x * (-jy) + right.x * jx;
      mz += forward.z * (-jy) + right.z * jx;
    } else {
      if (input.forward) { mx += forward.x; mz += forward.z; }
      if (input.back)    { mx -= forward.x; mz -= forward.z; }
      if (input.left)    { mx -= right.x; mz -= right.z; }
      if (input.right)   { mx += right.x; mz += right.z; }
    }

    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }

    // 检测在水里
    const feetBlock = this.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.2), Math.floor(this.pos.z));
    this.inWater = isLiquid(feetBlock);

    if (this.flying) {
      const speed = input.sprint ? FLY_FAST : FLY;
      this.vel.x = mx * speed;
      this.vel.z = mz * speed;
      this.vel.y = 0;
      if (input.jump) this.vel.y = FLY;
      if (input.sneak) this.vel.y = -FLY;
    } else {
      const speed = input.sprint ? SPRINT : WALK;
      const factor = this.inWater ? 0.5 : 1;
      this.vel.x = mx * speed * factor;
      this.vel.z = mz * speed * factor;
      // 重力
      if (this.inWater) {
        this.vel.y -= GRAVITY * 0.25 * dt;
        if (this.vel.y < -3) this.vel.y = -3;
        if (input.jump) this.vel.y = 4; // 浮上
      } else {
        this.vel.y -= GRAVITY * dt;
        if (this.vel.y < -TERMINAL) this.vel.y = -TERMINAL;
        if (input.jump && this.onGround) { this.vel.y = JUMP; this.onGround = false; }
      }
    }

    // 移动 + 碰撞（分轴）
    this.onGround = false;
    this.moveAxis(this.vel.x * dt, 0, 0);
    this.moveAxis(0, this.vel.y * dt, 0);
    this.moveAxis(0, 0, this.vel.z * dt);

    // 同步相机到眼睛位置
    this.camera.position.set(this.pos.x, this.pos.y + EYE, this.pos.z);

    // 掉出世界保护
    if (this.pos.y < -10) {
      this.pos.y = WORLD_HEIGHT + 2;
      this.vel.set(0, 0, 0);
    }
  }

  // 沿单轴移动，遇到实心方块停下
  moveAxis(dx, dy, dz) {
    if (dx === 0 && dy === 0 && dz === 0) return;
    const p = this.pos;
    const half = PLAYER_W / 2;
    // 尝试移动
    const nx = p.x + dx, ny = p.y + dy, nz = p.z + dz;

    // 玩家 AABB
    const minX = nx - half, maxX = nx + half;
    const minY = ny, maxY = ny + PLAYER_H;
    const minZ = nz - half, maxZ = nz + half;

    if (this.collides(minX, minY, minZ, maxX, maxY, maxZ)) {
      // 碰撞：回退到接触面
      if (dx !== 0) {
        // 找到最近的可放置 x
        if (dx > 0) {
          const bx = Math.floor(maxX);
          p.x = bx - half - 1e-3;
        } else {
          const bx = Math.floor(minX);
          p.x = bx + 1 + half + 1e-3;
        }
        this.vel.x = 0;
      }
      if (dz !== 0) {
        if (dz > 0) {
          const bz = Math.floor(maxZ);
          p.z = bz - half - 1e-3;
        } else {
          const bz = Math.floor(minZ);
          p.z = bz + 1 + half + 1e-3;
        }
        this.vel.z = 0;
      }
      if (dy !== 0) {
        if (dy > 0) {
          const by = Math.floor(maxY);
          p.y = by - PLAYER_H - 1e-3;
        } else {
          const by = Math.floor(minY);
          p.y = by + 1 + 1e-3;
          this.onGround = true;
        }
        this.vel.y = 0;
      }
    } else {
      p.x = nx; p.y = ny; p.z = nz;
    }
  }

  collides(minX, minY, minZ, maxX, maxY, maxZ) {
    const x0 = Math.floor(minX), x1 = Math.floor(maxX);
    const y0 = Math.floor(minY), y1 = Math.floor(maxY);
    const z0 = Math.floor(minZ), z1 = Math.floor(maxZ);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++)
          if (isSolid(this.world.getBlock(x, y, z))) return true;
    return false;
  }
}

// ---- Voxel DDA 射线投射，返回命中方块坐标与法线 ----
export function raycast(world, origin, dir, maxDist = 6) {
  let x = Math.floor(origin.x), y = Math.floor(origin.y), z = Math.floor(origin.z);
  const stepX = Math.sign(dir.x), stepY = Math.sign(dir.y), stepZ = Math.sign(dir.z);
  const tDeltaX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
  const tDeltaY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
  const tDeltaZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;
  let tMaxX = dir.x !== 0 ? (stepX > 0 ? (x + 1 - origin.x) / dir.x : (origin.x - x) / -dir.x) : Infinity;
  let tMaxY = dir.y !== 0 ? (stepY > 0 ? (y + 1 - origin.y) / dir.y : (origin.y - y) / -dir.y) : Infinity;
  let tMaxZ = dir.z !== 0 ? (stepZ > 0 ? (z + 1 - origin.z) / dir.z : (origin.z - z) / -dir.z) : Infinity;

  let face = [0, 0, 0];
  let dist = 0;
  while (dist <= maxDist) {
    const b = world.getBlock(x, y, z);
    if (b !== 0 && !isLiquid(b)) {
      return { x, y, z, nx: face[0], ny: face[1], nz: face[2], dist };
    }
    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) { x += stepX; dist = tMaxX; tMaxX += tDeltaX; face = [-stepX, 0, 0]; }
      else { z += stepZ; dist = tMaxZ; tMaxZ += tDeltaZ; face = [0, 0, -stepZ]; }
    } else {
      if (tMaxY < tMaxZ) { y += stepY; dist = tMaxY; tMaxY += tDeltaY; face = [0, -stepY, 0]; }
      else { z += stepZ; dist = tMaxZ; tMaxZ += tDeltaZ; face = [0, 0, -stepZ]; }
    }
  }
  return null;
}
