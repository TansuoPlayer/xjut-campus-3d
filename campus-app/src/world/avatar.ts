import * as THREE from 'three';
import type { AvatarAction, AvatarApi, AvatarGender, CampusContext, ControlsProbeHost } from './types';
import { applyCastMaterialProps, loadMediastormCharacters, PLAYER_PRESETS } from './xjutCast';

/** Minimal compat export for any callers checking character material tuning. */
export function enhanceCharacterMaterial(mat: THREE.MeshStandardMaterial, _key = '') {
  mat.envMapIntensity = 0.28;
  mat.roughness = Math.max(mat.roughness, 0.56);
}

const ACTION_DUR: Record<AvatarAction, number> = {
  shoot: 0.92,
  kick: 0.72,
};

const _fpsEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export function buildCampusAvatar(ctx: CampusContext): AvatarApi {
  const grp = new THREE.Group();
  grp.name = 'PlayerAvatar';
  grp.visible = false;
  ctx.scene.add(grp);
  ctx.roadHideList?.push(grp);

  let currentGender: AvatarGender = 'male';
  let activeAction: AvatarAction | null = null;
  let actionTime = 0;
  let gait = 0;
  let idleT = 0;
  let failed: string | null = null;
  let lastX = 0;
  let lastZ = 0;
  let haveLast = false;
  let rideLean = 0;
  let radPerM: (sp: number) => number = (sp) => (sp > 3.8 ? 3.87 : 4.74);

  const actors: Partial<Record<AvatarGender, any>> = {};
  const isCompact = /Mobile|Android|iPhone|iPad/i.test(navigator.userAgent);
  let ready = false;

  const initActors = () => {
    loadMediastormCharacters(ctx.quality.tier, isCompact)
      .then((rt) => {
        radPerM = rt.radiansPerMetre;
        (['male', 'female', 'athlete'] as AvatarGender[]).forEach((g) => {
          const p = PLAYER_PRESETS[g];
          const actor = rt.createActor({
            id: p.id,
            name: p.name,
            job: p.job,
            style: p.style,
            coat: p.coat,
            f: p.f,
            cap: p.cap,
            pony: p.pony,
            hair: p.hair,
            height: p.height,
            seed: p.seed,
          });
          rt.detailLevels(actor);
          applyCastMaterialProps(actor.group);
          actor.group.visible = g === currentGender;
          // Crisp contact shadow raised cleanly above asphalt road height (`0.202` vs `BASE_G=0.16`)
          actor.shadow.position.y = 0.048;
          if (actor.feet) {
            actor.feet.forEach((f: THREE.Mesh) => {
              f.position.y = 0.049;
            });
          }
          grp.add(actor.group);
          actors[g] = actor;
        });
        ready = true;
        ctx.onMaterialsAdded?.(grp);
      })
      .catch((e) => {
        failed = String(e);
        console.warn('[avatar] failed to load mediastorm actor:', e);
      });
  };
  initActors();

  const getActive = () => actors[currentGender] || actors.male || actors.female || actors.athlete || null;

  const syncVisible = () => {
    (['male', 'female', 'athlete'] as AvatarGender[]).forEach((g) => {
      if (actors[g]) actors[g].group.visible = g === currentGender;
    });
  };

  // Optional tiny wristwatch mesh mounted onto the real mediastorm left wrist bone (`hand-1`)
  const watchAdded = new WeakSet<object>();
  function ensureWatch(actor: any) {
    const wrist = actor?.b?.['hand-1'];
    if (!wrist || watchAdded.has(wrist)) return;
    watchAdded.add(wrist);
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.022, 16),
      new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.42, metalness: 0.25 })
    );
    band.position.set(0, 0.022, 0);
    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.008, 16),
      new THREE.MeshStandardMaterial({
        color: 0x101925,
        emissive: new THREE.Color(0x28629a),
        emissiveIntensity: 0.45,
        roughness: 0.16,
        metalness: 0.65,
      })
    );
    dial.position.set(-0.028, 0.022, 0.01);
    dial.rotation.z = Math.PI / 2;
    wrist.add(band, dial);
  }

  const api: AvatarApi = {
    group: grp,
    yaw: Math.PI,
    get ready() {
      return ready;
    },
    get failed() {
      return failed;
    },
    get action() {
      return activeAction || 'idle';
    },
    getGender: () => currentGender,
    setGender: (g: AvatarGender) => {
      currentGender = g;
      syncVisible();
    },
    triggerAction: (action: AvatarAction) => {
      activeAction = action;
      actionTime = 0;
      api.onActionTrigger?.(action);
    },
    update: () => {},
    info: () => ({
      ready,
      failed,
      visible: grp.visible,
      gender: currentGender,
      action: activeAction || 'idle',
      yaw: +api.yaw.toFixed(2),
      x: +grp.position.x.toFixed(2),
      y: +grp.position.y.toFixed(2),
      z: +grp.position.z.toFixed(2),
    }),
  };

  api.update = (dt: number, controls: ControlsProbeHost) => {
    const isFps = controls.mode === 'fps';
    const isThird = controls.mode === 'third';
    const actor = getActive();
    grp.visible = (isFps || isThird) && !!actor;
    if (!actor || (!isFps && !isThird)) {
      haveLast = false;
      return;
    }

    ensureWatch(actor);
    const p = controls.playerRaw();
    idleT += dt;

    if (haveLast) {
      const moved = Math.hypot(p.x - lastX, p.z - lastZ);
      if (moved < 2.5 && p.onGround && !p.sitting) {
        gait += moved * radPerM(p.spd);
      }
    }
    lastX = p.x;
    lastZ = p.z;
    haveLast = true;

    let shootHopY = 0;
    if (activeAction) {
      actionTime += dt;
      if (activeAction === 'shoot') {
        const hopT = THREE.MathUtils.clamp((actionTime - 0.16) / 0.44, 0, 1);
        shootHopY = Math.sin(hopT * Math.PI) * 0.34;
      }
      if (actionTime >= ACTION_DUR[activeAction]) {
        activeAction = null;
        actionTime = 0;
      }
    }

    const ridingBike = !!p.ridingBike;
    const sitting = !!p.sitting;
    const air = p.onGround ? 0 : 1;
    const runFactor = THREE.MathUtils.smoothstep(p.spd, 3.8, 6.8);
    const isSprinting = !!(p.sprinting || (!ridingBike && !sitting && p.spd > 5.0));

    if (ridingBike) {
      const targetLean = THREE.MathUtils.clamp(-(p.bikeSteer || 0) * Math.min(1, Math.abs(p.spd) / 6) * 0.28, -0.24, 0.24);
      rideLean += (targetLean - rideLean) * (1 - Math.exp(-10 * dt));
    } else {
      rideLean = 0;
    }

    // Position the seamless single-mesh actor.
    // In FPS mode, shift body further back when pitching down OR sprinting so camera clears collar/chest/shoulders with zero flicker.
    const forwardX = -Math.sin(p.yaw);
    const forwardZ = -Math.cos(p.yaw);
    const tall = actor.mesh?.scale?.y || 1;
    const bikeY = ctx.bikeGroundY ?? Math.max(p.feet, 0.202) + 0.026;
    const activeBikeLean = ridingBike ? (ctx.bikeLean ?? rideLean) : 0;
    const saddleBack = isFps ? 0.24 : 0.21;
    const rideYBase = bikeY + 1.005 - 0.184 * tall + (isFps ? -0.02 : 0.0);
    if (isFps) {
      _fpsEuler.setFromQuaternion(ctx.camera.quaternion, 'YXZ');
      const downAmt = THREE.MathUtils.smoothstep(-_fpsEuler.x, 0.25, 1.0);
      const backDist = ridingBike ? saddleBack : 0.28 + downAmt * 0.22 + runFactor * 0.16;
      const yBase = ridingBike ? rideYBase : p.feet + shootHopY - (sitting ? 0.24 : 0);
      grp.position.set(p.x - forwardX * backDist, yBase, p.z - forwardZ * backDist);
      api.yaw = p.yaw + Math.PI;
    } else {
      const yBase = ridingBike ? rideYBase : p.feet + shootHopY - (sitting ? 0.22 : 0);
      grp.position.set(p.x - forwardX * (ridingBike ? saddleBack : 0), yBase, p.z - forwardZ * (ridingBike ? saddleBack : 0));
      api.yaw = p.yaw + Math.PI;
    }
    grp.rotation.order = 'YXZ';
    grp.rotation.set(0, api.yaw, ridingBike ? -activeBikeLean : 0);

    // Hide ground contact shadow & floating foot blobs when riding elevated saddle or sitting
    actor.shadow.visible = p.onGround && !ridingBike;
    if (actor.feet) {
      actor.feet.forEach((f: THREE.Mesh) => {
        f.visible = !ridingBike && p.onGround && !sitting;
      });
    }

    actor.pose(idleT, gait, sitting ? 0 : p.spd, 0, 0, {
      handsFree: true,
      air,
      sit: ridingBike || sitting ? 1 : 0,
      lookDown: 0,
    });

    // Zero forward root/spine pitch in FPS so sprint lean never clips chest/collar into near plane
    if (isFps) {
      if (actor.b.root) actor.b.root.rotation.x = 0;
      if (actor.b.spine) actor.b.spine.rotation.x = 0;
    } else if (isThird && !ridingBike && !sitting && p.onGround && p.spd > 3.6) {
      // Energetic athletic run/sprint posture (strong forward lean, bent pumping elbows, high knee drive)
      const spAmt = isSprinting ? Math.min(1, 0.65 + (p.spd - 5.0) * 0.18) : THREE.MathUtils.smoothstep(p.spd, 3.6, 5.2) * 0.6;
      const ph = gait;
      const stride = Math.sin(ph);
      if (actor.b.root) actor.b.root.rotation.x += 0.12 * spAmt;
      if (actor.b.spine) actor.b.spine.rotation.x += 0.24 * spAmt;
      const aL = actor.b['arm-1'];
      const aR = actor.b['arm1'];
      const eL = actor.b['elbow-1'];
      const eR = actor.b['elbow1'];
      if (aL && aR && eL && eR) {
        aL.rotation.x = THREE.MathUtils.lerp(aL.rotation.x, -stride * 0.92 - 0.18, spAmt);
        aR.rotation.x = THREE.MathUtils.lerp(aR.rotation.x, stride * 0.92 - 0.18, spAmt);
        eL.rotation.x = THREE.MathUtils.lerp(eL.rotation.x, -1.52, spAmt);
        eR.rotation.x = THREE.MathUtils.lerp(eR.rotation.x, -1.52, spAmt);
      }
      const hL = actor.b['hip-1'];
      const hR = actor.b['hip1'];
      const kL = actor.b['knee-1'];
      const kR = actor.b['knee1'];
      if (hL && hR && kL && kR) {
        const kneeLiftL = Math.max(0, stride);
        const kneeLiftR = Math.max(0, -stride);
        hL.rotation.x -= kneeLiftL * 0.36 * spAmt;
        hR.rotation.x -= kneeLiftR * 0.36 * spAmt;
        kL.rotation.x += kneeLiftL * 0.58 * spAmt;
        kR.rotation.x += kneeLiftR * 0.58 * spAmt;
      }
    }

    const headBone = actor.b.head;
    if (headBone) {
      if (headBone.userData.baseY === undefined) headBone.userData.baseY = headBone.position.y;
      headBone.scale.setScalar(isFps ? 0.0001 : 1);
      headBone.position.y = isFps ? -100 : (headBone.userData.baseY as number);
    }

    const armL = actor.b['arm-1'];
    const armR = actor.b['arm1'];
    const elbL = actor.b['elbow-1'];
    const elbR = actor.b['elbow1'];
    const handL = actor.b['hand-1'];
    const handR = actor.b['hand1'];

    if (isFps && armL && armR && elbL && elbR) {
      const lookPitch = THREE.MathUtils.clamp(_fpsEuler.x, -1.35, 0.9);
      const lookDownFade = THREE.MathUtils.smoothstep(-lookPitch, 0.30, 0.92);
      const swing = Math.sin(gait) * THREE.MathUtils.clamp(p.spd / 4.2, 0, 1) * 0.22;
      const idleB = Math.sin(idleT * 1.9) * 0.018;
      // Natural resting sides when looking down so sleeves hang cleanly beside hips & NEVER sleepwalk/block feet
      const raise = THREE.MathUtils.lerp(-0.56, 0.06, lookDownFade);
      const elbowBend = THREE.MathUtils.lerp(-0.92, -0.34, lookDownFade);
      armL.rotation.set(raise + swing + idleB, 0.14, -0.22);
      elbL.rotation.set(elbowBend - Math.max(0, swing * 0.35), 0.06, 0.04);
      armR.rotation.set(raise - swing - idleB, -0.14, 0.22);
      elbR.rotation.set(elbowBend - Math.max(0, -swing * 0.35), -0.06, -0.04);
      if (handL) handL.rotation.set(0.08, -0.16, -0.02);
      if (handR) handR.rotation.set(0.08, 0.16, 0.02);
      actor.shadow.visible = p.onGround && !ridingBike;
    }

    if (ridingBike && armL && armR && elbL && elbR) {
      // Exact 2-bone analytical IK locking hands onto steered grips & soles onto synchronized crank pedals
      const pedal = ctx.bikePedalPhase ?? (p.bikePedal || 0);
      const forkYaw = (p.bikeSteer || 0) * 0.45;
      const yOff = rideYBase - bikeY;
      const rootPitch = isFps ? 0.0 : 0.26;
      const spinePitch = isFps ? 0.0 : 0.28;
      const torsoPitch = rootPitch + spinePitch;

      if (actor.b.root) actor.b.root.rotation.set(rootPitch, 0, 0);
      if (actor.b.spine) actor.b.spine.rotation.set(spinePitch, 0, 0);
      if (actor.b.head && !isFps) {
        actor.b.head.rotation.set(-torsoPitch * 0.68, -(p.bikeSteer || 0) * 0.28, 0);
      }

      const shY = 0.184 + 0.117 * Math.cos(rootPitch) + 0.392 * Math.cos(torsoPitch);
      const shZ = 0.117 * Math.sin(rootPitch) + 0.392 * Math.sin(torsoPitch);
      const shXBase = Math.abs(actor.b['arm1']?.position?.x || 0.197);
      const hipXBase = Math.abs(actor.b['hip1']?.position?.x || 0.096);
      const armL1 = 0.309;
      const armL2 = 0.253;
      const legL1 = 0.411;
      const legL2 = 0.412;

      for (const s of [-1, 1] as const) {
        // Arms -> steered handlebar grip (`fork` pivot at (0, 0.80, -0.38), grip local (-s*0.24, 0.25, 0.05))
        const gxL = -s * 0.24;
        const gzL = 0.05;
        const gxB = gxL * Math.cos(forkYaw) + gzL * Math.sin(forkYaw);
        const gyB = 1.078;
        const gzB = -0.38 - gxL * Math.sin(forkYaw) + gzL * Math.cos(forkYaw) + 0.055;
        const tx = -gxB / tall;
        const ty = (gyB - yOff) / tall;
        const tz = (saddleBack - gzB) / tall;

        const aDy = Math.max(0.05, shY - ty);
        const aDz = tz - shZ;
        const aDxOut = (tx - s * shXBase) * s;
        const aDist = THREE.MathUtils.clamp(Math.hypot(aDz, aDy), 0.14, (armL1 + armL2) * 0.992);
        const aBase = Math.atan2(aDz, aDy);
        const aAlpha = Math.acos(THREE.MathUtils.clamp((armL1 * armL1 + aDist * aDist - armL2 * armL2) / (2 * armL1 * aDist), -1, 1));
        const aBeta = Math.PI - Math.acos(THREE.MathUtils.clamp((armL1 * armL1 + armL2 * armL2 - aDist * aDist) / (2 * armL1 * armL2), -1, 1));
        const thetaArm = aBase - aAlpha;

        const arm = actor.b['arm' + s];
        const elb = actor.b['elbow' + s];
        const hnd = actor.b['hand' + s];
        if (arm) arm.rotation.set(-thetaArm - torsoPitch, 0, s * THREE.MathUtils.clamp(Math.atan2(aDxOut, Math.max(0.22, aDist)), -0.35, 0.45));
        if (elb) elb.rotation.set(-aBeta, 0, 0);
        if (hnd) hnd.rotation.set(0.46, 0, 0);

        // Legs -> synchronized crank pedal (`crank` pivot at (0, 0.30, 0.02), radius 0.16, crank.rotation.x = pedal)
        const pxB = -s * 0.11;
        const pyB = 0.30 + s * 0.16 * Math.cos(pedal) + 0.012;
        const pzB = 0.02 + s * 0.16 * Math.sin(pedal);
        const ax = -pxB / tall;
        const ay = (pyB - yOff) / tall + 0.093;
        const az = (saddleBack - pzB) / tall;

        const lDy = Math.max(0.08, 0.184 - ay);
        const lDz = az;
        const lDxOut = (ax - s * hipXBase) * s;
        const lDist = THREE.MathUtils.clamp(Math.hypot(lDz, lDy), 0.20, (legL1 + legL2) * 0.992);
        const lBase = Math.atan2(lDz, lDy);
        const lAlpha = Math.acos(THREE.MathUtils.clamp((legL1 * legL1 + lDist * lDist - legL2 * legL2) / (2 * legL1 * lDist), -1, 1));
        const lBeta = Math.PI - Math.acos(THREE.MathUtils.clamp((legL1 * legL1 + legL2 * legL2 - lDist * lDist) / (2 * legL1 * legL2), -1, 1));
        const thetaThigh = lBase + lAlpha;

        const hip = actor.b['hip' + s];
        const knee = actor.b['knee' + s];
        const ankle = actor.b['ankle' + s];
        if (hip) hip.rotation.set(-thetaThigh - rootPitch, 0, s * THREE.MathUtils.clamp(Math.atan2(lDxOut, Math.max(0.3, lDist)) + 0.04, -0.18, 0.25));
        if (knee) knee.rotation.set(lBeta, 0, 0);
        if (ankle) ankle.rotation.set(thetaThigh - lBeta, 0, 0);
      }
    }

    if (activeAction === 'shoot' && armL && armR && elbL && elbR) {
      const t = actionTime / ACTION_DUR.shoot;
      const k = t < 0.48 ? THREE.MathUtils.smoothstep(t / 0.48, 0, 1) : 1 - THREE.MathUtils.smoothstep((t - 0.48) / 0.52, 0, 1);
      armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, -2.05, k);
      armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, -2.28, k);
      elbL.rotation.x = THREE.MathUtils.lerp(elbL.rotation.x, -0.58, k);
      elbR.rotation.x = THREE.MathUtils.lerp(elbR.rotation.x, -0.36, k);
      if (handR) handR.rotation.x = THREE.MathUtils.lerp(handR.rotation.x, -0.82, k);
    } else if (activeAction === 'kick' && actor.b['hip1'] && actor.b['knee1']) {
      const t = actionTime / ACTION_DUR.kick;
      const swing = t < 0.32 ? -0.62 * (t / 0.32) : t < 0.62 ? THREE.MathUtils.lerp(-0.62, 1.18, (t - 0.32) / 0.30) : THREE.MathUtils.lerp(1.18, 0, (t - 0.62) / 0.38);
      actor.b['hip1'].rotation.x = -swing;
      actor.b['knee1'].rotation.x = t < 0.42 ? 0.72 : 0.14;
    }
  };

  return api;
}
