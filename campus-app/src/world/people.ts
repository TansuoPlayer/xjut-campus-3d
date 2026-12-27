import * as THREE from 'three';
import { computeLegJoints, LIMB_EULER_ORDER } from './crowdMath';
import { campusWaterBodies, walkPaths } from './layout';
import type { CampusContext, PeopleApi } from './types';
import { applyCastMaterialProps, castQualityIndex, loadMediastormCharacters, XJUT_CAST } from './xjutCast';

const REACH = 0.29;
const STRIDE = (2 * REACH) / Math.PI;
const CYCLE = STRIDE * 4;
const STEP = CYCLE / 2;
const HIP = 0.92;
const THIGH = 0.45;
const SHIN = 0.45;
const LIFT = 0.07;

interface ResampledPath {
  pts: Array<[number, number]>;
  total: number;
  closed: boolean;
}

function resample(pts: Array<[number, number]>, step: number): ResampledPath {
  const out: Array<[number, number]> = [];
  const cum = [0];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    total += Math.hypot(bx - ax, bz - az);
    cum.push(total);
  }
  for (let d = 0; d < total; d += step) {
    let seg = 0;
    while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
    const t = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    out.push([
      pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * t,
      pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * t,
    ]);
  }
  out.push(pts[pts.length - 1]);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const closed = pts.length >= 4 && Math.hypot(last[0] - first[0], last[1] - first[1]) < 1.5;
  return { pts: out, total, closed };
}

interface PersonState {
  castId: number;
  stu: boolean;
  path: ResampledPath;
  s: number;
  dir: number;
  laneOff: number;
  sepX: number;
  sepZ: number;
  speed: number;
  idle: number;
  idleAt: number;
  phaseOff: number;
  color: number;
  skin: number;
  hair: number;
  pack: number;
  pants: number;
  x: number;
  z: number;
  hx: number;
  hz: number;
  curYaw: number;
  bank: number;
  dist: number;
  mode: string;
  bench?: [number, number];
  q?: number;
  cx?: number;
  cz?: number;
  partner?: number;
  waveTimer?: number;
}

const XJUT_GREET_LINES = [
  '你好！欢迎来到新疆工业学院！',
  '刚从图书馆出来，清晨的光线真不错。',
  '去榴园食光尝尝抓饭和烤包子吧！',
  '相思湖早上水面特别平，倒影超级好看。',
  '昆仑山今天雪顶好清晰啊！',
  '听说北门那边停了一辆红色敞篷跑车，快去看看！',
  '东运动场升旗台那边风很舒服，适合散步。',
  '期末加油，测绘工程的同学都在努力呢！',
  '学校里的流浪小猫最喜欢晒太阳啦，可以去摸摸它们～',
];

export function buildCampusPeople(ctx: CampusContext): PeopleApi {
  const peopleRoot = new THREE.Group();
  peopleRoot.name = 'campus_people_root';
  ctx.scene.add(peopleRoot);
  ctx.roadHideList?.push(peopleRoot);

  // 100% seamless articulated mediastorm actors — ZERO legacy capsule/sphere stick figures!
  const N_STU = XJUT_CAST.length - 2;
  const N = XJUT_CAST.length;
  const paths = walkPaths.map((p) => resample(p.pts, 1.0));
  const people: PersonState[] = [];

  const pathCount = paths.length;
  const pathSlots = new Array<number>(pathCount).fill(0);
  const perPathTotal = Math.ceil(N / pathCount);

  for (let i = 0; i < N; i++) {
    const stu = i < N_STU;
    const castId = i % XJUT_CAST.length;
    const member = XJUT_CAST[castId];
    const pIdx = i % pathCount;
    const path = paths[pIdx];
    const slot = pathSlots[pIdx]++;
    const maxS = Math.max(2, path.pts.length - 2);
    const sInit = 0.5 + ((slot + 0.5) / Math.max(1, perPathTotal)) * (maxS - 0.5);
    const idx0 = Math.min(path.pts.length - 2, Math.max(0, Math.floor(sInit)));
    const a0 = path.pts[idx0];
    const b0 = path.pts[idx0 + 1];
    let fx0 = b0[0] - a0[0];
    let fz0 = b0[1] - a0[1];
    const fl0 = Math.hypot(fx0, fz0) || 1;
    fx0 /= fl0;
    fz0 /= fl0;
    const dir = slot % 2 === 0 ? 1 : -1;
    const laneOff = 0.65 + (slot % 3) * 0.24;
    const latX0 = -fz0 * dir;
    const latZ0 = fx0 * dir;
    // Locked permanently to member's exact skin, hair, coat & pants palette -> ZERO swaps on approach!
    people.push({
      castId,
      stu: stu && member.job !== '教师',
      path,
      s: sInit,
      dir,
      laneOff,
      sepX: 0,
      sepZ: 0,
      speed: stu ? 1.15 + ((i * 7) % 10) * 0.045 : 0.96 + ((i * 5) % 8) * 0.035,
      idle: 0,
      idleAt: 55 + ((i * 19) % 110),
      phaseOff: (i * 0.137) % 1,
      color: member.coat,
      skin: member.skinHex,
      hair: member.hairHex,
      pack: XJUT_CAST[(castId + 5) % XJUT_CAST.length].coat,
      pants: member.pantsHex,
      x: a0[0] + (b0[0] - a0[0]) * (sInit - idx0) + latX0 * laneOff,
      z: a0[1] + (b0[1] - a0[1]) * (sInit - idx0) + latZ0 * laneOff,
      hx: fx0 * dir,
      hz: fz0 * dir,
      curYaw: Math.atan2(fx0 * dir, fz0 * dir),
      bank: 0,
      dist: 0,
      mode: 'walk',
    });
  }

  const benches: Array<[number, number]> = [
    [395, 192],
    [412, 192],
    [472, 286],
    [-196, 253],
    [212, 248],
  ];

  people.forEach((p, i) => {
    p.mode = 'walk';
    if (i >= N - 4) {
      p.mode = 'sit';
      p.bench = benches[(i - (N - 4)) % benches.length];
    } else if (i >= N - 10) {
      p.mode = 'queue';
      p.q = i - (N - 10);
    } else if (i >= N - 14) {
      p.mode = 'sport';
      p.cx = i % 2 === 0 ? -320 : 705;
      p.cz = i % 2 === 0 ? 118 : 136.5;
    } else if (i % 9 === 4 && i + 1 < N - 14) {
      p.mode = 'chat';
      p.partner = i + 1;
      people[i + 1].mode = 'chat';
      people[i + 1].partner = i;
      people[i + 1].path = p.path;
      people[i + 1].s = Math.min(p.path.pts.length - 1.5, p.s + 1.05);
      people[i + 1].dir = p.dir;
      people[i + 1].laneOff = p.laneOff;
    }
  });

  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.01, envMapIntensity: 0.18 });
  function mk(geo: THREE.BufferGeometry, count: number) {
    const m = new THREE.InstancedMesh(geo, crowdMat, count);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = true;
    peopleRoot.add(m);
    return m;
  }

  const headG = new THREE.SphereGeometry(0.125, 10, 8);
  headG.translate(0, 0.12, 0);
  const hairG = new THREE.SphereGeometry(0.135, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
  hairG.translate(0, 0.135, 0);
  const torsoG = new THREE.CapsuleGeometry(0.145, 0.30, 4, 8);
  torsoG.scale(1.18, 1.0, 0.72);
  torsoG.translate(0, 0.28, 0);
  const armG = new THREE.CapsuleGeometry(0.046, 0.44, 3, 6);
  armG.translate(0, -0.27, 0);
  const thighG = new THREE.CapsuleGeometry(0.06, THIGH - 0.10, 3, 6);
  thighG.translate(0, -THIGH / 2, 0);
  const shinG = new THREE.CapsuleGeometry(0.05, SHIN - 0.08, 3, 6);
  shinG.translate(0, -SHIN / 2, 0);
  const footG = new THREE.BoxGeometry(0.11, 0.07, 0.24);
  footG.translate(0, -0.035, 0.06);
  const packG = new THREE.BoxGeometry(0.26, 0.34, 0.12);
  packG.translate(0, 0.3, -0.16);
  const clipG = new THREE.BoxGeometry(0.22, 0.3, 0.03);
  clipG.translate(0, 0.15, 0.14);

  // Dedicated seamless mediastorm actor per castId (1 DrawCall/person, ZERO identity swapping!)
  const CAST_MAX = XJUT_CAST.length;
  interface CastSlot {
    actor: any;
    castId: number;
    owner: number;
    radPerM: (sp: number) => number;
  }
  const castSlots: Array<CastSlot | null> = new Array(CAST_MAX).fill(null);
  const personCastSlot = new Int16Array(N).fill(-1);
  const heroGroup = new THREE.Group();
  heroGroup.name = 'mediastorm_cast_group';
  peopleRoot.add(heroGroup);
  let loadedActors = 0;
  let loadStarted = false;
  let sizeSkinFn: ((q: number, compact: boolean) => void) | null = null;
  const isCompact = /Mobile|Android|iPhone|iPad/i.test(navigator.userAgent);

  const loadCastIfNeeded = (limit: number) => {
    if (limit <= 0 || loadStarted) return;
    loadStarted = true;
    loadMediastormCharacters(ctx.quality.tier, isCompact)
      .then((rt) => {
        sizeSkinFn = rt.sizeSkin;
        for (let cid = 0; cid < CAST_MAX; cid++) {
          const m = XJUT_CAST[cid];
          const actor = rt.createActor({
            id: m.id,
            name: m.name,
            job: m.job,
            style: m.style,
            coat: m.coat,
            f: m.f,
            glasses: m.glasses,
            cap: m.cap,
            pony: m.pony,
            hair: m.hair,
            height: m.height,
            seed: m.seed,
          });
          rt.detailLevels(actor);
          applyCastMaterialProps(actor.group);
          actor.group.visible = false;
          heroGroup.add(actor.group);
          castSlots[cid] = {
            actor,
            castId: cid,
            owner: -1,
            radPerM: rt.radiansPerMetre,
          };
          loadedActors++;
        }
        lastPoolSyncT = -1;
        ctx.onMaterialsAdded?.(heroGroup);
      })
      .catch((err) => {
        console.warn('[people] mediastorm cast load fallback to instanced crowd:', err);
      });
  };
  loadCastIfNeeded(ctx.quality.heroLimit);

  const head = mk(headG, N);
  const hair = mk(hairG, N);
  const torso = mk(torsoG, N);
  const arm = mk(armG, N * 2);
  const thigh = mk(thighG, N * 2);
  const shin = mk(shinG, N * 2);
  const foot = mk(footG, N * 2);
  const pack = mk(packG, N);
  const clip = mk(clipG, N);
  const meshes = [head, hair, torso, arm, thigh, shin, foot, pack, clip];
  // Legacy stick-figure meshes permanently hidden so 100% of campus people use seamless mediastorm actors!
  meshes.forEach((m) => {
    m.visible = false;
  });

  const cTmp = new THREE.Color();
  people.forEach((p, i) => {
    head.setColorAt(i, cTmp.setHex(p.skin));
    hair.setColorAt(i, cTmp.setHex(p.hair));
    torso.setColorAt(i, cTmp.setHex(p.color));
    pack.setColorAt(i, cTmp.setHex(p.pack));
    clip.setColorAt(i, cTmp.setHex(0x8f6234));
    for (let k = 0; k < 2; k++) {
      arm.setColorAt(i * 2 + k, cTmp.setHex(p.color));
      thigh.setColorAt(i * 2 + k, cTmp.setHex(p.pants));
      shin.setColorAt(i * 2 + k, cTmp.setHex(p.pants));
      foot.setColorAt(i * 2 + k, cTmp.setHex(p.stu ? 0xe6e4dc : 0x303238));
    }
  });
  meshes.forEach((m) => {
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });

  const dummy = new THREE.Object3D();
  dummy.rotation.order = LIMB_EULER_ORDER;
  function setAt(m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, ry: number, rx = 0, s = 1, rz = 0) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
  }

  function pointInWaterPoly(px: number, pz: number, pts: Array<[number, number]>): boolean {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, zi] = pts[i];
      const [xj, zj] = pts[j];
      const hit = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
      if (hit) inside = !inside;
    }
    return inside;
  }

  function blocked(x: number, z: number): boolean {
    for (let i = 0; i < ctx.blockers.length; i++) {
      const b = ctx.blockers[i];
      if (x > b.minX - 0.38 && x < b.maxX + 0.38 && z > b.minZ - 0.38 && z < b.maxZ + 0.38) return true;
    }
    for (let w = 0; w < campusWaterBodies.length; w++) {
      if (pointInWaterPoly(x, z, campusWaterBodies[w].pts)) return true;
    }
    const rr = Math.hypot(x, z);
    return rr < 23.6 || (rr > 29.8 && rr < 40.2);
  }

  function hourFactor(h: number): number {
    if (h < 6 || h >= 23) return 0.14;
    if (h < 7) return 0.32;
    if (h < 9) return 1;
    if (h < 11.5) return 0.58;
    if (h < 13.5) return 0.95;
    if (h < 17) return 0.58;
    if (h < 19) return 1;
    if (h < 22) return 0.62;
    return 0.32;
  }

  let lastActive = N;
  let lastPoolSyncT = -1;
  const lastCamSnap = new THREE.Vector3(1e9, 1e9, 1e9);

  // Sticky identity-locked claim: each pedestrian can ONLY claim the actor slot matching its OWN castId!
  // Zero rank-sorting swaps -> IMPOSSIBLE for skin/hair/gender/clothing to flicker when walking closer!
  function syncCastPool(activeN: number, t: number) {
    if (loadedActors === 0) return;
    const camPos = ctx.camera.position;
    const camJumped = camPos.distanceToSquared(lastCamSnap) > 100;
    if (!camJumped && t - lastPoolSyncT < 0.25) return;
    lastPoolSyncT = t;
    lastCamSnap.copy(camPos);

    const heroCap = CAST_MAX;
    const CLAIM_SQ = 360 * 360;
    const RELEASE_SQ = 420 * 420;
    let activeActors = 0;

    // 1. Keep valid sticky owners inside RELEASE_SQ
    for (let cid = 0; cid < CAST_MAX; cid++) {
      const slot = castSlots[cid];
      if (!slot) continue;
      if (slot.owner >= 0) {
        const op = people[slot.owner];
        const dSq = (op.x - camPos.x) ** 2 + (op.z - camPos.z) ** 2;
        if (slot.owner >= activeN || activeActors >= heroCap || dSq > RELEASE_SQ) {
          personCastSlot[slot.owner] = -1;
          slot.owner = -1;
          slot.actor.group.visible = false;
        } else {
          activeActors++;
        }
      }
    }

    // 2. For any free castId slot, pick the closest active pedestrian with that EXACT castId inside CLAIM_SQ
    for (let cid = 0; cid < CAST_MAX; cid++) {
      if (activeActors >= heroCap) break;
      const slot = castSlots[cid];
      if (!slot || slot.owner >= 0) continue;
      let bestIdx = -1;
      let bestDistSq = CLAIM_SQ;
      for (let i = cid; i < activeN; i += CAST_MAX) {
        const p = people[i];
        if (p.mode === 'sit') continue;
        const dSq = (p.x - camPos.x) ** 2 + (p.z - camPos.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        slot.owner = bestIdx;
        personCastSlot[bestIdx] = cid;
        activeActors++;
      }
    }
  }

  function update(dt: number, t: number) {
    const hf = hourFactor(ctx.hour);
    const activeN = Math.max(
      6,
      Math.min(N, Math.round(N * hf * ctx.density * ctx.quality.crowdScale))
    );
    lastActive = activeN;
    head.count = hair.count = torso.count = pack.count = clip.count = activeN;
    arm.count = thigh.count = shin.count = foot.count = activeN * 2;

    for (let i = 0; i < activeN; i++) {
      const p = people[i];
      if (p.waveTimer && p.waveTimer > 0) {
        p.waveTimer = Math.max(0, p.waveTimer - dt);
        p.idle = Math.max(p.idle, 0.2);
        continue;
      }
      if (p.mode === 'sit' && p.bench) {
        p.x = p.bench[0];
        p.z = p.bench[1];
        continue;
      }
      if (p.mode === 'queue') {
        p.x = 184.8;
        p.z = 66 + (p.q || 0) * 1.45;
        p.hx = 1;
        p.hz = 0;
        p.idle = 1;
        continue;
      }
      if (p.mode === 'sport') {
        const sa = t * 0.9 + i * 0.8;
        p.x = (p.cx ?? -320) + Math.cos(sa) * 12;
        p.z = (p.cz ?? 118) + Math.sin(sa) * 12;
        p.hx = -Math.sin(sa);
        p.hz = Math.cos(sa);
        p.idle = 0;
        p.dist += 2.2 * dt;
        continue;
      }

      const maxPathS = Math.max(2, p.path.pts.length - 2);
      if (p.idle > 0) {
        p.idle -= dt;
      } else {
        p.s += p.speed * dt * p.dir;
        if (p.path.closed) {
          if (p.s >= maxPathS) p.s -= maxPathS;
          else if (p.s < 0) p.s += maxPathS;
        } else {
          if (p.s >= maxPathS) {
            p.dir = -1;
            p.s = maxPathS - 0.05;
          } else if (p.s <= 0.5) {
            p.dir = 1;
            p.s = 0.55;
          }
        }
        p.idleAt -= p.speed * dt;
        if (p.idleAt <= 0) {
          p.idle = 1.6 + Math.random() * 2.8;
          p.idleAt = 75 + Math.random() * 140;
          if (p.mode === 'chat' && p.partner !== undefined && people[p.partner]) {
            people[p.partner].idle = p.idle;
          }
        }
      }

      const idx = Math.min(p.path.pts.length - 2, Math.max(0, Math.floor(p.s)));
      const a = p.path.pts[idx];
      const b2 = p.path.pts[idx + 1];
      let fx = b2[0] - a[0];
      let fz = b2[1] - a[1];
      const fl = Math.hypot(fx, fz) || 1;
      fx /= fl;
      fz /= fl;
      if (p.dir < 0) {
        fx = -fx;
        fz = -fz;
      }
      const rightX = -fz;
      const rightZ = fx;
      const baseX = a[0] + (b2[0] - a[0]) * (p.s - idx) + rightX * p.laneOff;
      const baseZ = a[1] + (b2[1] - a[1]) * (p.s - idx) + rightZ * p.laneOff;
      if (blocked(baseX, baseZ)) {
        p.s += p.dir * 1.4;
        if (!blocked(a[0], a[1])) {
          p.x = a[0];
          p.z = a[1];
        }
      } else {
        p.x = baseX;
        p.z = baseZ;
      }
      p.hx = fx;
      p.hz = fz;
      if (p.mode === 'chat' && p.idle > 0 && p.partner !== undefined && people[p.partner]) {
        const pt = people[p.partner];
        const cx2 = pt.x - p.x;
        const cz2 = pt.z - p.z;
        const cl = Math.hypot(cx2, cz2) || 1;
        p.hx = cx2 / cl;
        p.hz = cz2 / cl;
      }
    }

    const minSep = 1.15;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < activeN; i++) {
        const pi = people[i];
        if (pi.mode === 'sit' || pi.mode === 'queue') continue;
        for (let j = i + 1; j < activeN; j++) {
          const pj = people[j];
          if (pj.mode === 'sit' || pj.mode === 'queue') continue;
          const dx = pj.x - pi.x;
          const dz = pj.z - pi.z;
          const dSq = dx * dx + dz * dz;
          if (dSq >= minSep * minSep) continue;
          const dist = Math.sqrt(dSq);
          const ux = dist > 0.001 ? dx / dist : (i % 2 === 0 ? 1 : -1);
          const uz = dist > 0.001 ? dz / dist : 0;
          const push = (minSep - dist) * 0.55;
          const nxI = pi.x - ux * push;
          const nzI = pi.z - uz * push;
          const nxJ = pj.x + ux * push;
          const nzJ = pj.z + uz * push;
          if (!blocked(nxI, nzI)) { pi.x = nxI; pi.z = nzI; }
          if (!blocked(nxJ, nzJ)) { pj.x = nxJ; pj.z = nzJ; }
        }
      }
    }

    syncCastPool(activeN, t);

    for (let i = 0; i < activeN; i++) {
      const p = people[i];
      if (p.mode === 'sit' && p.bench) {
        const bn = p.bench;
        const hipS = 0.16 + 0.52;
        const ryS = Math.PI;
        setAt(torso, i, bn[0], hipS, bn[1] + 0.05, ryS, 0);
        setAt(head, i, bn[0], hipS + 0.55, bn[1] + 0.05, ryS);
        setAt(hair, i, bn[0], hipS + 0.55, bn[1] + 0.05, ryS);
        setAt(pack, i, bn[0], hipS, bn[1], ryS, 0, 0.0001);
        setAt(clip, i, bn[0], hipS + 0.12, bn[1], ryS, -0.5, p.stu ? 0.0001 : 1);
        for (let ks = 0; ks < 2; ks++) {
          const sd = ks ? 1 : -1;
          const ox = bn[0] + 0.1 * sd;
          const oz = bn[1] + 0.05;
          const sitJ = computeLegJoints(ox, oz, hipS, ryS, 1.35, 1.35, THIGH, SHIN);
          setAt(thigh, i * 2 + ks, ox, hipS, oz, ryS, sitJ.thighRx);
          setAt(shin, i * 2 + ks, sitJ.kx, sitJ.ky, sitJ.kz, ryS, sitJ.shinRx);
          setAt(foot, i * 2 + ks, sitJ.fx, sitJ.fy + 0.04, sitJ.fz, ryS, 0);
          setAt(arm, i * 2 + ks, bn[0] + 0.21 * sd, hipS + 0.5, bn[1] + 0.05, ryS, -0.25 + Math.sin(t * 1.4 + i) * 0.02);
        }
        continue;
      }

      const moving = p.idle <= 0;
      if (moving) p.dist += p.speed * dt;
      const targetYaw = Math.atan2(p.hx, p.hz);
      let dYaw = targetYaw - p.curYaw;
      while (dYaw > Math.PI) dYaw -= 2 * Math.PI;
      while (dYaw < -Math.PI) dYaw += 2 * Math.PI;
      const yawStep = dYaw * Math.min(1, dt * 8.5);
      p.curYaw += yawStep;
      const ry = p.curYaw;

      const slotCid = personCastSlot[i];
      const slot = slotCid >= 0 ? castSlots[slotCid] : null;
      if (slot && slot.owner === i) {
        const actor = slot.actor;
        actor.group.visible = true;
        actor.group.position.set(p.x, 0.16, p.z);
        actor.group.rotation.y = ry;
        const speedVal = moving ? p.speed : 0;
        const gait = p.dist * slot.radPerM(speedVal) + p.phaseOff * Math.PI * 2;
        const isChat = p.mode === 'chat' && !moving ? 1 : 0;
        const isWave = p.waveTimer && p.waveTimer > 0 ? 1 : 0;
        actor.pose(t + p.phaseOff * 6.0, gait, speedVal, 0, isChat, { handsFree: true, wave: isWave });
        setAt(torso, i, p.x, -50, p.z, 0, 0, 0.0001);
        setAt(head, i, p.x, -50, p.z, 0, 0, 0.0001);
        setAt(hair, i, p.x, -50, p.z, 0, 0, 0.0001);
        setAt(pack, i, p.x, -50, p.z, 0, 0, 0.0001);
        setAt(clip, i, p.x, -50, p.z, 0, 0, 0.0001);
        for (let k = 0; k < 2; k++) {
          setAt(thigh, i * 2 + k, p.x, -50, p.z, 0, 0, 0.0001);
          setAt(shin, i * 2 + k, p.x, -50, p.z, 0, 0, 0.0001);
          setAt(foot, i * 2 + k, p.x, -50, p.z, 0, 0, 0.0001);
          setAt(arm, i * 2 + k, p.x, -50, p.z, 0, 0, 0.0001);
        }
        continue;
      }

      const ph = (p.dist / CYCLE + p.phaseOff) % 1;
      const breath = Math.sin(t * 1.9 + i * 1.13);
      const bob = moving ? Math.abs(Math.sin(ph * Math.PI * 2)) * 0.03 : breath * 0.011;
      const targetBank = moving ? Math.max(-0.08, Math.min(0.08, (-yawStep / Math.max(dt, 0.016)) * 0.035)) : breath * 0.012;
      p.bank += (targetBank - p.bank) * Math.min(1, dt * 8);
      const hipY = 0.16 + HIP + bob;
      const torsoPitch = moving ? -0.04 + Math.sin(ph * Math.PI * 2) * 0.025 : breath * 0.015;

      setAt(torso, i, p.x, hipY, p.z, ry, torsoPitch, 1, p.bank);
      setAt(head, i, p.x, hipY + 0.55, p.z, ry, moving ? 0 : breath * 0.02, 1, p.bank * 0.6);
      setAt(hair, i, p.x, hipY + 0.55, p.z, ry, moving ? 0 : breath * 0.02, 1, p.bank * 0.6);
      setAt(pack, i, p.x, hipY, p.z, ry, torsoPitch, p.stu ? 1 : 0.0001, p.bank);
      setAt(clip, i, p.x, hipY + 0.12, p.z, ry, -0.5, p.stu ? 0.0001 : 1, p.bank);

      const latX = Math.cos(ry);
      const latZ = -Math.sin(ry);
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1;
        const lp = (ph + (k ? 0.5 : 0)) % 1;
        let rel = 0;
        let lift = 0;
        if (moving) {
          if (lp < 0.6) {
            rel = STEP / 2 - (lp / 0.6) * STEP;
          } else {
            const u = (lp - 0.6) / 0.4;
            rel = -STEP / 2 + u * STEP;
            lift = Math.sin(u * Math.PI) * LIFT;
          }
        }
        const ox = p.x + latX * 0.1 * side;
        const oz = p.z + latZ * 0.1 * side;
        const dAlong = rel;
        const dDown = hipY - lift;
        const D = Math.min(Math.hypot(dAlong, dDown), THIGH + SHIN - 0.02);
        const aTh =
          Math.atan2(dAlong, dDown) +
          Math.acos(Math.min(1, Math.max(-1, (THIGH * THIGH + D * D - SHIN * SHIN) / (2 * THIGH * D))));
        const knee =
          Math.PI -
          Math.acos(Math.min(1, Math.max(-1, (THIGH * THIGH + SHIN * SHIN - D * D) / (2 * THIGH * SHIN))));

        const j = computeLegJoints(ox, oz, hipY, ry, aTh, knee, THIGH, SHIN);
        setAt(thigh, i * 2 + k, ox, hipY, oz, ry, j.thighRx, 1, p.bank * 0.4);
        setAt(shin, i * 2 + k, j.kx, j.ky, j.kz, ry, j.shinRx, 1, p.bank * 0.4);
        setAt(foot, i * 2 + k, j.fx, j.fy + 0.04, j.fz, ry, 0, 1, p.bank * 0.3);
        const isWavingInst = !!(p.waveTimer && p.waveTimer > 0);
        const aSw = isWavingInst && k === 1
          ? -2.3 + Math.sin(t * 9.5) * 0.35
          : moving
            ? -Math.sin((ph + (k ? 0.5 : 0)) * Math.PI * 2) * 0.34
            : Math.sin(t * 1.9 + i + (k ? 0.6 : 0)) * 0.035;
        setAt(arm, i * 2 + k, p.x + latX * 0.21 * side, hipY + 0.5, p.z + latZ * 0.21 * side, ry, -aSw, 1, p.bank * 0.8 + side * 0.04);
      }
    }

    meshes.forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
    });
  }

  return {
    update,
    count: N,
    active: () => lastActive,
    list: people,
    info: (i: number) => {
      const p = people[i];
      const m = XJUT_CAST[p.castId];
      const st =
        p.mode === 'sit'
          ? '长椅休息'
          : p.mode === 'queue'
            ? '食堂排队'
            : p.mode === 'sport'
              ? '球场活动'
              : p.mode === 'chat'
                ? '驻足交谈'
                : p.idle > 0
                  ? '驻足'
                  : '步行';
      return {
        name: `${m.name}（${m.job}）`,
        tag: st,
        desc: `步速 ${p.speed.toFixed(2)} m/s · 已走 ${p.dist.toFixed(0)} m（可跟随观察）`,
      };
    },
    probe: () => {
      const p = people[0];
      return {
        x: +p.x.toFixed(2),
        z: +p.z.toFixed(2),
        dist: +p.dist.toFixed(2),
        idle: p.idle > 0,
        active: lastActive,
      };
    },
    heroCount: () => {
      let c = 0;
      for (let i = 0; i < CAST_MAX; i++) {
        const s = castSlots[i];
        if (s && s.owner >= 0) c++;
      }
      return c;
    },
    setVisible: (visible: boolean) => {
      peopleRoot.visible = visible;
    },
    applyQuality: (cfg) => {
      loadCastIfNeeded(cfg.heroLimit);
      sizeSkinFn?.(castQualityIndex(cfg.tier), isCompact);
      lastPoolSyncT = -1;
    },
    waveAt: (idx: number, px: number, pz: number) => {
      const p = people[idx];
      if (!p) return null;
      const dx = px - p.x;
      const dz = pz - p.z;
      const len = Math.hypot(dx, dz) || 1;
      p.hx = dx / len;
      p.hz = dz / len;
      p.waveTimer = 3.6;
      p.idle = Math.max(p.idle, 3.8);
      const m = XJUT_CAST[p.castId];
      const line = XJUT_GREET_LINES[(idx * 3 + Math.floor(Math.random() * XJUT_GREET_LINES.length)) % XJUT_GREET_LINES.length];
      return { name: m.name, line };
    },
  };
}
