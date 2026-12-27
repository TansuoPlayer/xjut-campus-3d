import * as THREE from 'three';
import { canvasTex } from '../engine/stylizedTextures';
import type { CampusContext } from './types';

export interface CampusSportsApi {
  shootBasketball: (px: number, py: number, pz: number, yaw: number) => string;
  kickSoccerBall: (px: number, py: number, pz: number, yaw: number) => string;
  update: (dt: number, player?: { x: number; z: number; yaw: number; feet: number; active: boolean }) => void;
}

interface PhysicsBall {
  kind: 'basketball' | 'soccer';
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  launchPos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  restitution: number;
  home: THREE.Vector3;
  active: boolean;
  delayLaunch: number;
  scoreCd: number;
  dribbleCd: number;
  pendingLaunch?: {
    origin: THREE.Vector3;
    vel: THREE.Vector3;
    angVel: THREE.Vector3;
  };
}

interface GoalDef {
  x: number;
  frontZ: number;
  sd: 1 | -1;
  halfW: number;
  height: number;
  name: string;
}

// 严格对齐 sportsFields.ts 东西足球场 4 座真实球门（宽 7.32m，高 2.5m）
const SOCCER_GOALS: GoalDef[] = [
  { x: -320, frontZ: 63.78, sd: -1, halfW: 3.66, height: 2.52, name: '西场北门' },
  { x: -320, frontZ: 172.22, sd: 1, halfW: 3.66, height: 2.52, name: '西场南门' },
  { x: 705.5, frontZ: 78.33, sd: -1, halfW: 3.66, height: 2.52, name: '东场北门' },
  { x: 705.5, frontZ: 194.67, sd: 1, halfW: 3.66, height: 2.52, name: '东场南门' },
];

// 校园真实篮筐坐标（严格对齐 sportsFields.ts 西球场 Cluster A 20 只篮筐 + 东球场 Cluster B 篮筐）
const HOOP_TARGETS: Array<[number, number, number]> = (() => {
  const arr: Array<[number, number, number]> = [];
  const rowZs = [78.95, 109.0, 138.95, 169.25, 199.15];
  rowZs.forEach((cz, row) => {
    const xs = row * 0.35;
    for (const bx0 of [-246.4, -229.3]) {
      const cx = bx0 + xs;
      arr.push([cx, 3.05, cz - 12.91], [cx, 3.05, cz + 12.91]);
    }
  });
  arr.push([788, 3.05, 180], [828, 3.05, 180], [788, 3.05, 212], [828, 3.05, 212]);
  return arr;
})();

function createBasketballTex(): THREE.CanvasTexture {
  const tex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#d4621e';
    g.fillRect(0, 0, w, h);
    // 细微颗粒纹理
    g.fillStyle = 'rgba(90, 32, 6, 0.14)';
    for (let y = 0; y < h; y += 4) {
      for (let x = (y % 8 === 0 ? 0 : 2); x < w; x += 6) {
        g.fillRect(x, y, 2, 2);
      }
    }
    // 经典黑色筋线
    g.strokeStyle = '#1b1614';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, h * 0.5);
    g.lineTo(w, h * 0.5);
    g.moveTo(w * 0.25, 0);
    g.lineTo(w * 0.25, h);
    g.moveTo(w * 0.75, 0);
    g.lineTo(w * 0.75, h);
    g.stroke();
    g.beginPath();
    g.arc(w * 0.5, h * 0.5, h * 0.42, 0, Math.PI * 2);
    g.stroke();
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoccerTex(): THREE.CanvasTexture {
  const tex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#f3f5f8';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b2029';
    const drawPent = (cx: number, cy: number, r: number) => {
      g.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI * 0.5 + (i * Math.PI * 2) / 5;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
    };
    for (let gx = 24; gx < w; gx += 52) {
      drawPent(gx, 32, 13);
      drawPent(gx + 26, 94, 13);
    }
    g.strokeStyle = 'rgba(30, 36, 48, 0.25)';
    g.lineWidth = 1.5;
    g.strokeRect(0, 0, w, h);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildCampusSports(ctx: CampusContext): CampusSportsApi {
  const grp = new THREE.Group();
  grp.name = 'CampusSports';
  ctx.scene.add(grp);
  ctx.roadHideList?.push(grp);

  const bballGeo = new THREE.SphereGeometry(0.125, 20, 16);
  const soccerGeo = new THREE.SphereGeometry(0.115, 20, 16);
  const bballMat = new THREE.MeshStandardMaterial({ map: createBasketballTex(), roughness: 0.72, metalness: 0.04 });
  const soccerMat = new THREE.MeshStandardMaterial({ map: createSoccerTex(), roughness: 0.56, metalness: 0.06 });

  const balls: PhysicsBall[] = [];
  const spawnBall = (kind: 'basketball' | 'soccer', x: number, z: number) => {
    const r = kind === 'basketball' ? 0.125 : 0.115;
    const mesh = new THREE.Mesh(kind === 'basketball' ? bballGeo : soccerGeo, kind === 'basketball' ? bballMat : soccerMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const gy = ctx.collide.ground(x, z, 0) + r;
    mesh.position.set(x, gy, z);
    grp.add(mesh);
    balls.push({
      kind,
      mesh,
      pos: new THREE.Vector3(x, gy, z),
      prevPos: new THREE.Vector3(x, gy, z),
      launchPos: new THREE.Vector3(x, gy, z),
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      radius: r,
      restitution: kind === 'basketball' ? 0.68 : 0.56,
      home: new THREE.Vector3(x, gy, z),
      active: false,
      delayLaunch: 0,
      scoreCd: 0,
      dribbleCd: 0,
    });
  };

  // 西篮球场 Cluster A & 东篮球场 Cluster B 放置实景篮球
  spawnBall('basketball', -237, 95);
  spawnBall('basketball', -237, 155);
  spawnBall('basketball', 808, 180);
  spawnBall('basketball', 808, 212);
  // 东运动场 & 西运动场放置实景足球
  spawnBall('soccer', 704, 135);
  spawnBall('soccer', -320, 118);
  // 随身互动专用球（初始隐藏在北门广场旁草坪，随时响应投篮/踢球）
  spawnBall('basketball', 6, -162);
  spawnBall('soccer', -6, -162);

  const pickBall = (kind: 'basketball' | 'soccer', px: number, pz: number): PhysicsBall => {
    let best: PhysicsBall | null = null;
    let bestD = Infinity;
    for (const b of balls) {
      if (b.kind !== kind) continue;
      const d = Math.hypot(b.pos.x - px, b.pos.z - pz);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best!;
  };

  const shootBasketball = (px: number, py: number, pz: number, yaw: number): string => {
    const ball = pickBall('basketball', px, pz);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    // 出手点位于人物右前方头顶上方（匹配跳投动作 t=0.28s 释放帧）
    const origin = new THREE.Vector3(px + fx * 0.42 + fz * 0.14, py + 2.08, pz + fz * 0.42 - fx * 0.14);

    // 若 16m 内有校园篮筐且大致朝向篮筐方向，自动计算精准抛物线入筐速度
    let nearestHoop: [number, number, number] | null = null;
    let bestDist = 16.5;
    for (const h of HOOP_TARGETS) {
      const dx = h[0] - origin.x;
      const dz = h[2] - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist < bestDist && dist > 1.5) {
        const align = (dx * fx + dz * fz) / dist;
        if (align > 0.35) {
          bestDist = dist;
          nearestHoop = h;
        }
      }
    }

    const vel = new THREE.Vector3();
    let msg = '🏀 跳投出手！';
    if (nearestHoop) {
      const dx = nearestHoop[0] - origin.x;
      const dy = nearestHoop[1] - origin.y;
      const dz = nearestHoop[2] - origin.z;
      const flightT = THREE.MathUtils.clamp(bestDist / 7.2, 0.72, 1.35);
      vel.set(dx / flightT, (dy + 0.5 * 9.8 * flightT * flightT) / flightT, dz / flightT);
      msg = `🏀 瞄准篮筐跳投 (${bestDist.toFixed(1)}m)`;
    } else {
      const spd = 8.8;
      const elev = 0.92; // ~52.7° 经典高弧度投篮角
      vel.set(fx * spd * Math.cos(elev), spd * Math.sin(elev), fz * spd * Math.cos(elev));
    }

    // 柔和后旋（backspin）
    const angVel = new THREE.Vector3(-fz * 12, 0, fx * 12);
    ball.pos.copy(origin);
    ball.prevPos.copy(origin);
    ball.launchPos.copy(origin);
    ball.mesh.position.copy(origin);
    ball.vel.set(0, 0, 0);
    ball.active = true;
    ball.delayLaunch = 0.26;
    ball.pendingLaunch = { origin, vel, angVel };
    return msg;
  };

  const kickSoccerBall = (px: number, py: number, pz: number, yaw: number): string => {
    const ball = pickBall('soccer', px, pz);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const origin = new THREE.Vector3(px + fx * 0.58, py + ball.radius + 0.04, pz + fz * 0.58);
    // 正脚背大力抽射，略带弧线与上扬
    const horiz = 16.5;
    const loft = 5.4;
    const vel = new THREE.Vector3(fx * horiz, loft, fz * horiz);
    const angVel = new THREE.Vector3(fz * 16, 5.5, -fx * 16);
    ball.pos.copy(origin);
    ball.prevPos.copy(origin);
    ball.launchPos.copy(origin);
    ball.mesh.position.copy(origin);
    ball.vel.set(0, 0, 0);
    ball.active = true;
    ball.delayLaunch = 0.24;
    ball.dribbleCd = 0.65;
    ball.pendingLaunch = { origin, vel, angVel };
    return '⚽ 大力抽射！';
  };

  const rotAxis = new THREE.Vector3();
  const update = (dt: number, player?: { x: number; z: number; yaw: number; feet: number; active: boolean }) => {
    const step = Math.min(dt, 0.04);
    for (const b of balls) {
      if (b.scoreCd > 0) b.scoreCd -= step;
      if (b.dribbleCd > 0) b.dribbleCd -= step;

      // 足球自动贴身带球盘带（玩家走近 <1.35m 自动轻推足球向前滚动）
      if (
        b.kind === 'soccer' &&
        player?.active &&
        b.delayLaunch <= 0 &&
        b.dribbleCd <= 0 &&
        b.pos.y <= player.feet + 0.72
      ) {
        const dx = b.pos.x - player.x;
        const dz = b.pos.z - player.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.35) {
          const fx = -Math.sin(player.yaw);
          const fz = -Math.cos(player.yaw);
          b.vel.x = fx * 5.2 + (Math.random() - 0.5) * 0.2;
          b.vel.z = fz * 5.2 + (Math.random() - 0.5) * 0.2;
          b.vel.y = Math.max(b.vel.y, 0.6);
          b.angVel.set(b.vel.z / b.radius, 0, -b.vel.x / b.radius);
          b.active = true;
          b.dribbleCd = 0.24;
        }
      }

      if (!b.active) continue;
      if (b.delayLaunch > 0) {
        b.delayLaunch -= step;
        if (b.delayLaunch <= 0 && b.pendingLaunch) {
          b.pos.copy(b.pendingLaunch.origin);
          b.prevPos.copy(b.pendingLaunch.origin);
          b.launchPos.copy(b.pendingLaunch.origin);
          b.vel.copy(b.pendingLaunch.vel);
          b.angVel.copy(b.pendingLaunch.angVel);
          b.pendingLaunch = undefined;
        }
        continue;
      }

      b.prevPos.copy(b.pos);

      // 重力 + 空气阻力
      b.vel.y -= 9.8 * step;
      const airDrag = Math.exp(-0.22 * step);
      b.vel.x *= airDrag;
      b.vel.z *= airDrag;

      const nx = b.pos.x + b.vel.x * step;
      const nz = b.pos.z + b.vel.z * step;
      const ny = b.pos.y + b.vel.y * step;

      // 建筑碰撞反弹
      if (ctx.collide.blocked(nx, nz, b.radius, Math.max(0, ny - b.radius))) {
        b.vel.x *= -0.55;
        b.vel.z *= -0.55;
      } else {
        b.pos.x = nx;
        b.pos.z = nz;
      }
      b.pos.y = ny;

      const groundY = ctx.collide.ground(b.pos.x, b.pos.z, Math.max(0, b.pos.y - b.radius)) + b.radius;
      if (b.pos.y <= groundY) {
        b.pos.y = groundY;
        if (b.vel.y < -1.2) {
          b.vel.y = -b.vel.y * b.restitution;
          b.vel.x *= 0.86;
          b.vel.z *= 0.86;
        } else {
          b.vel.y = 0;
          const rollFric = Math.exp(-1.9 * step);
          b.vel.x *= rollFric;
          b.vel.z *= rollFric;
          b.angVel.set(b.vel.z / b.radius, 0, -b.vel.x / b.radius);
        }
      }

      // 进球 / 入筐实时检测
      if (b.scoreCd <= 0) {
        if (b.kind === 'soccer') {
          for (const gDef of SOCCER_GOALS) {
            const prevSide = (b.prevPos.z - gDef.frontZ) * gDef.sd;
            const curSide = (b.pos.z - gDef.frontZ) * gDef.sd;
            if (prevSide <= 0 && curSide > 0 && Math.abs(b.pos.x - gDef.x) <= gDef.halfW && b.pos.y <= gDef.height) {
              b.scoreCd = 2.6;
              b.vel.multiplyScalar(0.32);
              ctx.onScoreEvent?.(`⚽ 破门得分！${gDef.name} (+1)`);
              break;
            }
          }
        } else if (b.prevPos.y >= 3.05 && b.pos.y < 3.05 && b.vel.y < -0.5) {
          for (const h of HOOP_TARGETS) {
            if (Math.hypot(b.pos.x - h[0], b.pos.z - h[2]) < 0.62) {
              b.scoreCd = 2.2;
              const shotDist = Math.hypot(b.launchPos.x - h[0], b.launchPos.z - h[2]);
              const pts = shotDist >= 6.75 ? 3 : 2;
              ctx.onScoreEvent?.(pts === 3 ? `🏀 远投三分命中！(+3)` : `🏀 精准命中！(+2)`);
              break;
            }
          }
        }
      }

      b.mesh.position.copy(b.pos);
      const angSpd = b.angVel.length();
      if (angSpd > 0.01) {
        rotAxis.copy(b.angVel).divideScalar(angSpd);
        b.mesh.rotateOnWorldAxis(rotAxis, angSpd * step);
      }

      if (b.vel.lengthSq() < 0.0025 && b.pos.y <= groundY + 0.02) {
        b.vel.set(0, 0, 0);
        b.angVel.set(0, 0, 0);
        b.active = false;
      }
    }
  };

  return { shootBasketball, kickSoccerBall, update };
}
