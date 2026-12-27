import * as THREE from 'three';
import { attachPbrSet } from '../../engine/pbrLibrary';
import { getNorthGateGranitePbr, getNorthGateMarblePbr } from '../../engine/realMaterials';
import { canvasTex, createMarbleTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import type { LandmarkDef } from '../layout';
import type { CampusContext } from '../types';
import { addMergedMesh, box, instG, type InstTransform, type StylePalette } from './architecturalKit';
import type { SharedMaterials } from '../buildings';

function loadGateCalligraphyTex(): THREE.Texture {
  const tex = new THREE.TextureLoader().load('./assets/north-gate-title.png');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

export function buildNorthGate(
  ctx: CampusContext,
  group: THREE.Object3D,
  gate: LandmarkDef,
  P: StylePalette,
  _M: SharedMaterials
) {
  const gx = gate.x; // -2.4
  const gz = -188.0; // apex of southward-bowing arc, cleanly clear of North Ring (-176) and North Fork (-204)
  const outerX = 44.8; // terminal pier centers (E-W width 6.2m -> outer edges at ±47.9 welding directly to north fence!)
  const arcSpan = 48.0;
  const innerX = 15.1;

  // Shallow concave southward-bowing curve matching daytime photos & 0_0 roi01 (`-50.3` / `+45.4` fence weld)
  const arcZ = (xOff: number) => gz - 6.0 * Math.pow(xOff / arcSpan, 2);
  const arcYaw = (xOff: number) => Math.atan((12.0 * xOff) / (arcSpan * arcSpan));

  const boxArc = (w: number, h: number, d: number, xOff: number, y: number, zDelta = 0): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateY(arcYaw(xOff));
    g.translate(gx + xOff, y, arcZ(xOff) + zDelta);
    return g;
  };

  const graniteGeos: THREE.BufferGeometry[] = [];
  const plinthGeos: THREE.BufferGeometry[] = [];
  const capGeos: THREE.BufferGeometry[] = [];
  const marbleGeos: THREE.BufferGeometry[] = [];
  const coolLedGeos: THREE.BufferGeometry[] = [];
  const warmLedGeos: THREE.BufferGeometry[] = [];
  const metalGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];
  const accentGeos: THREE.BufferGeometry[] = [];
  const hedgeGeos: THREE.BufferGeometry[] = [];
  const turfGeos: THREE.BufferGeometry[] = [];
  const picketTrs: InstTransform[] = [];

  // 1. Four Monumental Piers (H = 14.2m): inner 5.0m E-W, outermost terminal piers lengthened E-W to 6.2m (same 4.2m depth)
  [-innerX, innerX].forEach((px) => {
    graniteGeos.push(boxArc(5.0, 14.2, 4.2, px, 7.1));
    plinthGeos.push(boxArc(5.28, 0.56, 4.48, px, 0.28));
    marbleGeos.push(boxArc(5.8, 0.72, 5.0, px, 14.56));
    marbleGeos.push(boxArc(5.35, 0.22, 4.55, px, 15.01));
    coolLedGeos.push(boxArc(5.5, 0.08, 0.14, px, 14.18, -2.35));
    warmLedGeos.push(boxArc(3.6, 0.08, 0.14, px, 0.2, -2.32));
  });
  [-outerX, outerX].forEach((px) => {
    graniteGeos.push(boxArc(6.2, 14.2, 4.2, px, 7.1));
    plinthGeos.push(boxArc(6.48, 0.56, 4.48, px, 0.28));
    marbleGeos.push(boxArc(7.0, 0.72, 5.0, px, 14.56));
    marbleGeos.push(boxArc(6.55, 0.22, 4.55, px, 15.01));
    coolLedGeos.push(boxArc(6.6, 0.08, 0.14, px, 14.18, -2.35));
    warmLedGeos.push(boxArc(4.8, 0.08, 0.14, px, 0.2, -2.32));
  });

  // 2. Continuous Marble Parapet Top Line (H = 12.2m), Side Bay Lintels & Long Solid Outer Wing Walls
  // Central Lintel (25.2m clear span between inner piers [±12.6], soffit y = 8.2m -> beam H = 4.0m)
  graniteGeos.push(boxArc(25.2, 4.0, 3.6, 0, 10.2));
  marbleGeos.push(boxArc(25.2, 0.24, 3.82, 0, 12.32));
  coolLedGeos.push(boxArc(25.0, 0.08, 0.12, 0, 12.05, -1.85));
  for (let d = 0; d < 9; d++) {
    warmLedGeos.push(boxArc(0.45, 0.06, 0.45, -10.0 + d * 2.5, 8.16));
  }

  for (const sg of [-1, 1]) {
    // Side bay lintels spanning clear opening ±17.6..±30.1 (12.5m clear width, matching central soffit y = 8.2m)
    graniteGeos.push(boxArc(12.6, 4.0, 3.4, sg * 23.85, 10.2));
    marbleGeos.push(boxArc(12.6, 0.24, 3.64, sg * 23.85, 12.32));
    coolLedGeos.push(boxArc(12.4, 0.08, 0.12, sg * 23.85, 12.05, -1.75));

    // Long solid full-height outer wing wall spanning ±30.1..±42.1 (12.0m E-W, integrated guard/duty room inside!)
    graniteGeos.push(boxArc(12.0, 12.2, 3.4, sg * 36.1, 6.1));
    marbleGeos.push(boxArc(12.2, 0.24, 3.64, sg * 36.1, 12.32));
    coolLedGeos.push(boxArc(11.8, 0.08, 0.12, sg * 36.1, 12.05, -1.75));
    // Recessed duty-room window on interior reveal facing side bay
    metalGeos.push(boxArc(0.16, 1.5, 2.2, sg * 30.12, 2.1));
  }

  // 3. Calligraphy Sign: 新疆工業學院 (exact emblem brush calligraphy extracted from 校徽_2.png)
  // Deep crimson satin/acrylic channel letters matching daytime reference photos (`#B41041` / `#A61C28`), zero gold trim, dark charcoal-maroon 3D side returns!
  const calTex = loadGateCalligraphyTex();
  const calMat = new THREE.MeshStandardMaterial({
    map: calTex,
    color: 0xc21e2e,
    roughness: 0.34,
    metalness: 0.14,
    envMapIntensity: 1.4,
    transparent: true,
    alphaTest: 0.06,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    emissive: new THREE.Color(0x981522),
    emissiveMap: calTex,
    emissiveIntensity: 0.28,
  });
  const calDepthMat = new THREE.MeshStandardMaterial({
    map: calTex,
    color: 0x261216,
    roughness: 0.62,
    metalness: 0.28,
    transparent: true,
    opacity: 0.88,
    alphaTest: 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const calW = 14.0;
  const calH = 2.94;
  // North face (-Z) with 2 stacked dark side-return depth slices behind crimson face
  for (const [zOff, yOff] of [
    [-1.835, -0.025],
    [-1.862, -0.012],
  ] as const) {
    const dN = new THREE.Mesh(new THREE.PlaneGeometry(calW, calH), calDepthMat);
    dN.rotation.y = Math.PI;
    dN.position.set(gx, 10.24 + yOff, gz + zOff);
    group.add(dN);
  }
  const calN = new THREE.Mesh(new THREE.PlaneGeometry(calW, calH), calMat);
  calN.rotation.y = Math.PI;
  calN.position.set(gx, 10.24, gz - 1.895);
  group.add(calN);
  // South face (+Z) with 2 stacked dark side-return depth slices behind crimson face
  for (const [zOff, yOff] of [
    [1.835, -0.025],
    [1.862, -0.012],
  ] as const) {
    const dS = new THREE.Mesh(new THREE.PlaneGeometry(calW, calH), calDepthMat);
    dS.position.set(gx, 10.24 + yOff, gz + zOff);
    group.add(dS);
  }
  const calS = new THREE.Mesh(new THREE.PlaneGeometry(calW, calH), calMat);
  calS.position.set(gx, 10.24, gz + 1.895);
  group.add(calS);

  // 4. Center Portal: FULL Continuous Metal Picket Railing (`x ∈ [-12.6, +12.6]`)
  //    Side Bays: Open Vehicle In/Out Lanes with Motorized Liftable Red-White Boom Barriers + Guard Kiosks
  metalGeos.push(boxArc(25.2, 0.09, 0.1, 0, 1.38));
  metalGeos.push(boxArc(25.2, 0.09, 0.1, 0, 0.16));
  for (let bi = 0; bi < 48; bi++) {
    const lx = -12.1 + (bi * 24.2) / 47;
    picketTrs.push([gx + lx, 0.78, arcZ(lx), 0, arcYaw(lx), 0, 0.06, 1.32, 0.06]);
  }
  ctx.collide.addAABB(gx - 12.6, gx + 12.6, gz - 1.2, gz + 1.2, 2.0, '北门中洞栅栏');

  interface GateBarrierRig {
    side: string;
    sg: number;
    laneX: number;
    laneZ: number;
    pivot: THREE.Group;
    ledMat: THREE.MeshStandardMaterial;
    angle: number;
  }
  const barrierRigs: GateBarrierRig[] = [];
  const cabinetMat = new THREE.MeshStandardMaterial({ color: 0xeba11c, roughness: 0.42, metalness: 0.35 });
  const barRedMat = new THREE.MeshStandardMaterial({ color: 0xd92924, roughness: 0.38, metalness: 0.18 });
  const barWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.35, metalness: 0.15 });

  // Dedicated brushed stainless-steel pedestrian turnstiles (H = 0.88m, dark card reader top + green status LED + wing flaps)
  const turnSteelGeos: THREE.BufferGeometry[] = [];
  const turnGlassGeos: THREE.BufferGeometry[] = [];
  const turnLedGeos: THREE.BufferGeometry[] = [];
  for (const sg of [-1, 1]) {
    // 3 brushed stainless turnstile pedestals tucked along the solid outer wing wall reveal
    for (const tx of [26.8, 28.0, 29.2]) {
      const cxOff = sg * tx;
      // Low wide brushed-steel pedestal body (chamfered top plinth + base flange)
      turnSteelGeos.push(boxArc(0.28, 0.04, 1.22, cxOff, 0.02));
      turnSteelGeos.push(boxArc(0.23, 0.78, 1.12, cxOff, 0.43));
      turnSteelGeos.push(boxArc(0.24, 0.04, 1.16, cxOff, 0.84));
      // Recessed dark smoked-glass card reader & QR scanner top plate
      turnGlassGeos.push(boxArc(0.18, 0.025, 0.46, cxOff, 0.87));
      // Crisp cyan-green pass-status LED indicator strips on both north & south front noses
      turnLedGeos.push(boxArc(0.14, 0.035, 0.03, cxOff, 0.76, -0.57));
      turnLedGeos.push(boxArc(0.14, 0.035, 0.03, cxOff, 0.76, 0.57));
      // Brushed swing flap fins spanning into the adjacent pedestrian lane
      if (tx < 29.0) {
        turnGlassGeos.push(boxArc(0.42, 0.58, 0.03, sg * (tx + 0.34), 0.48));
        turnGlassGeos.push(boxArc(0.42, 0.58, 0.03, sg * (tx + 0.86), 0.48));
      }
    }

    // Motorized liftable vehicle boom barrier anchored beside inner pier spanning side vehicle lane (NO detached guard kiosk!)
    const bxOff = sg * 18.2;
    const bz = arcZ(bxOff) + 0.15;
    const gateUnit = new THREE.Group();
    gateUnit.position.set(gx + bxOff, 0, bz);
    gateUnit.rotation.y = arcYaw(bxOff);
    group.add(gateUnit);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.18, 0.48), cabinetMat);
    cab.position.set(0, 0.59, 0);
    cab.castShadow = true;
    gateUnit.add(cab);
    ctx.collide.addAABB(gx + bxOff - 0.4, gx + bxOff + 0.4, bz - 0.4, bz + 0.4, 1.3, '北门道闸箱体');

    const cabBase = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.58), P.darkGranite);
    cabBase.position.set(0, 0.07, 0);
    gateUnit.add(cabBase);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xff3b2f,
      emissive: new THREE.Color(0xff3b2f),
      emissiveIntensity: 1.4,
      roughness: 0.3,
    });
    const ledCap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.40), ledMat);
    ledCap.position.set(0, 1.22, 0);
    gateUnit.add(ledCap);

    const pivot = new THREE.Group();
    pivot.position.set(0, 1.0, 0);
    gateUnit.add(pivot);

    const segCount = 8;
    const segLen = 0.78;
    for (let si = 0; si < segCount; si++) {
      const segMesh = new THREE.Mesh(
        new THREE.BoxGeometry(segLen, 0.11, 0.08),
        si % 2 === 0 ? barRedMat : barWhiteMat
      );
      segMesh.position.set(sg * (0.45 + (si + 0.5) * segLen), 0, 0);
      segMesh.castShadow = true;
      pivot.add(segMesh);
    }
    const hingeHub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12), P.mullion);
    hingeHub.rotation.x = Math.PI / 2;
    pivot.add(hingeHub);

    barrierRigs.push({
      side: sg < 0 ? 'west' : 'east',
      sg,
      laneX: gx + sg * 22.2,
      laneZ: arcZ(sg * 22.2),
      pivot,
      ledMat,
      angle: 0,
    });
  }

  ctx.gateBarrierUpdate = (dt, targets) => {
    for (let i = 0; i < barrierRigs.length; i++) {
      const rig = barrierRigs[i];
      let open = false;
      for (let ti = 0; ti < targets.length; ti++) {
        const tp = targets[ti];
        if (Math.hypot(tp.x - rig.laneX, tp.z - rig.laneZ) < 15.5) {
          open = true;
          break;
        }
      }
      const targetAngle = open ? 1.36 : 0; // 78 deg lift
      const k = 1 - Math.exp(-dt * 7.5);
      rig.angle += (targetAngle - rig.angle) * k;
      rig.pivot.rotation.z = rig.sg * rig.angle;
      const col = open ? 0x26e66b : 0xff3b2f;
      rig.ledMat.color.setHex(col);
      rig.ledMat.emissive.setHex(col);
    }
  };
  ctx.gateBarriersState = () =>
    barrierRigs.map((r) => ({ side: r.side, angle: +r.angle.toFixed(2), open: r.angle > 0.6 }));

  // Register colliders strictly for solid wing walls & piers (leaving both 12.3m side vehicle/pedestrian bays completely clear!)
  [
    [-48.0, -30.0],
    [-17.7, -12.5],
    [12.5, 17.7],
    [30.0, 48.0],
  ].forEach(([x0, x1]) => {
    const midZ = arcZ((x0 + x1) / 2);
    ctx.blockers.push({ minX: gx + x0, maxX: gx + x1, minZ: midZ - 2.6, maxZ: midZ + 2.6, h: 19.0 });
    ctx.collide.addAABB(gx + x0, gx + x1, midZ - 2.6, midZ + 2.6, 19.0, '北大门');
  });
  ctx.labels.push({ name: gate.name, x: gx, y: 18.8, z: gz });
  // Raised label-only occluder matching North Gate curved lintel beam (never blocks pedestrians/cars passing underneath!)
  ctx.labelOccluders = ctx.labelOccluders || [];
  ctx.labelOccluders.push({ minX: gx - 48, maxX: gx + 48, minZ: gz - 3.8, maxZ: gz + 3.8, base: 7.4, h: 15.2 });

  // 5. Smooth Continuous Single-Arc North Gate Paving + Emblem (-1.5, -211.0) + Symmetric Straight-Topped Lawn Islands (0_0 roi01 exact, ZERO northward kink!)
  const embX = -1.5;
  const medZ = -211.0;
  const medR = 4.6;

  // Smooth curve matching NORTH_GATE_ARC_PTS centerline (apex at embX, -197.5; linear tangents outside |dx| > 55)
  const arcRoadZ = (x: number): number => {
    const dx = Math.abs(x - embX);
    if (dx <= 55) return -197.5 - 12.2 * Math.pow(dx / 55, 2);
    return Math.max(-242.0, -209.7 - 0.443 * (dx - 55));
  };

  // Single continuous stone paving apron between north edge of arc road and straight E-W north walkway (Z = -233)
  const apronShape = new THREE.Shape();
  apronShape.moveTo(-118, 233);
  apronShape.lineTo(115, 233);
  for (let i = 0; i <= 48; i++) {
    const ax = 115 - (233 * i) / 48;
    apronShape.lineTo(ax, -(arcRoadZ(ax) - 5.15));
  }
  apronShape.closePath();
  const apronExtrude = new THREE.ExtrudeGeometry(apronShape, { depth: 0.125, bevelEnabled: false });
  apronExtrude.rotateX(-Math.PI / 2);
  plazaGeos.push(apronExtrude);
  // Straight axial ceremonial opening north from E-W walkway (-233) to North Arterial south curb (-242) — zero overlap with apronExtrude
  plazaGeos.push(box(25.0, 0.125, 9.0, embX, 0.0625, -237.5));
  // Gate threshold paving band south of arc road
  plazaGeos.push(box(96.0, 0.122, 11.0, gx, 0.061, -189.0));
  // Subtle circular stone collar beneath emblem drum (removed non-existent twin white flank strips)
  const apronRing = new THREE.CylinderGeometry(6.2, 6.5, 0.14, 48);
  apronRing.translate(embX, 0.07, medZ);
  plazaGeos.push(apronRing);

  // Two symmetric fenced lawn islands (West X[-72..-23], East X[+20..+69]): straight north edge Z=-222, straight inner edge, concentric arc south edge!
  const buildFencedLawn = (poly: Array<[number, number]>) => {
    const shape = new THREE.Shape();
    let cx = 0;
    let cz = 0;
    poly.forEach(([px, pz], idx) => {
      cx += px;
      cz += pz;
      if (idx === 0) shape.moveTo(px, -pz);
      else shape.lineTo(px, -pz);
    });
    shape.closePath();
    cx /= Math.max(1, poly.length);
    cz /= Math.max(1, poly.length);
    const curbGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false });
    curbGeo.rotateX(-Math.PI / 2);
    capGeos.push(curbGeo);
    // Inset turf slightly inward from curb outer edge so side walls NEVER Z-fight!
    const innerShape = new THREE.Shape();
    poly.forEach(([px, pz], idx) => {
      const dx = cx - px;
      const dz = cz - pz;
      const d = Math.hypot(dx, dz) || 1;
      const ix = px + (dx / d) * Math.min(0.28, d * 0.25);
      const iz = pz + (dz / d) * Math.min(0.28, d * 0.25);
      if (idx === 0) innerShape.moveTo(ix, -iz);
      else innerShape.lineTo(ix, -iz);
    });
    innerShape.closePath();
    const turfGeo = new THREE.ExtrudeGeometry(innerShape, { depth: 0.268, bevelEnabled: false });
    turfGeo.rotateX(-Math.PI / 2);
    turfGeos.push(turfGeo);
    // Low ornamental perimeter fence railing along all edges of each small lawn
    for (let i = 0; i < poly.length; i++) {
      const [x0, z0] = poly[i];
      const [x1, z1] = poly[(i + 1) % poly.length];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.2) continue;
      const ang = -Math.atan2(z1 - z0, x1 - x0);
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      const topRail = box(len, 0.09, 0.09);
      topRail.rotateY(ang);
      topRail.translate(mx, 1.05, mz);
      metalGeos.push(topRail);
      const midRail = box(len, 0.07, 0.07);
      midRail.rotateY(ang);
      midRail.translate(mx, 0.62, mz);
      metalGeos.push(midRail);
      const posts = Math.max(2, Math.floor(len / 2.2));
      for (let p = 0; p <= posts; p++) {
        const u = p / posts;
        picketTrs.push([x0 + (x1 - x0) * u, 0.64, z0 + (z1 - z0) * u, 0, 0, 0, 0.08, 0.90, 0.08]);
      }
    }
  };

  const buildSymmetricLawnPts = (side: -1 | 1): Array<[number, number]> => {
    const innerX = side === -1 ? -23.0 : 20.0;
    const outerX = side === -1 ? -72.0 : 69.0;
    const pts: Array<[number, number]> = [];
    // Straight north edge at Z = -222.0 from inner corner to outer corner
    pts.push([innerX, -222.0]);
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      const tx = innerX + ((outerX - innerX) * i) / steps;
      const northLimit = -222.0;
      const arcLimit = arcRoadZ(tx) - 8.5;
      // Keep lawn strictly between straight north line (-222) and concentric arc sidewalk (arcRoadZ - 8.5)
      if (arcLimit > northLimit + 0.8) pts.push([tx, northLimit]);
    }
    // Outer point back along the smooth concentric arc edge toward inner corner
    for (let i = steps; i >= 0; i--) {
      const tx = innerX + ((outerX - innerX) * i) / steps;
      const sz = Math.max(-222.0 + 0.6, arcRoadZ(tx) - 8.5);
      pts.push([tx, sz]);
    }
    return side === 1 ? pts.reverse() : pts;
  };
  buildFencedLawn(buildSymmetricLawnPts(-1));
  buildFencedLawn(buildSymmetricLawnPts(1));
  // Outer sweeping lawn trees (clear of arc road)
  for (const sg of [-1, 1]) {
    ctx.extraTrees.push([gx + sg * 86, -206.0, 1.05]);
    ctx.extraTrees.push([gx + sg * 102, -216.0, 1.08]);
  }

  // Tilted 1:1 circular emblem stone drum & boxwood collar at (-1.5, -211.0)
  const outerCurb = new THREE.CylinderGeometry(medR + 0.65, medR + 0.72, 0.28, 48);
  outerCurb.translate(embX, 0.26, medZ);
  accentGeos.push(outerCurb);

  const shrubCollar = new THREE.TorusGeometry(medR + 0.35, 0.26, 8, 48);
  shrubCollar.rotateX(Math.PI / 2);
  shrubCollar.translate(embX, 0.39, medZ);
  hedgeGeos.push(shrubCollar);

  const tiltAng = Math.atan2(0.85, medR * 2);
  const emblemGroup = new THREE.Group();
  // Lift tilted stone drum cleanly above outer curb (0.40m) & boxwood collar (0.65m) so north lowest rim sits at y ≈ +0.86m (zero ground clipping!)
  emblemGroup.position.set(embX, 0.92, medZ);
  emblemGroup.rotation.x = -tiltAng;
  group.add(emblemGroup);

  const drumMesh = new THREE.Mesh(new THREE.CylinderGeometry(medR, medR + 0.14, 1.56, 48), P.canopyStone);
  drumMesh.position.y = -0.41; // top stays at y_local = +0.37, base extends cleanly into ground (-1.19) with zero gap
  drumMesh.castShadow = true;
  drumMesh.receiveShadow = true;
  emblemGroup.add(drumMesh);

  // 3D Multi-Layered Sculpted Rose-Gold School Emblem (新疆工业学院 · 2024) on tilted stone drum at (-1.5, -211.0)
  {
    const R = medR * 0.94;
    const reliefGrp = new THREE.Group();
    reliefGrp.position.set(0, 0.37, 0);
    // Rotate Y by PI so 2D Shape (+x right, +y top) maps to (-X right, +Z high/top) when viewed from North looking South!
    reliefGrp.rotation.y = Math.PI;
    emblemGroup.add(reliefGrp);

    const marbleBackMat = attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({
        color: 0xf5f1e8,
        roughness: 0.52,
        metalness: 0.04,
      }),
      { preset: 'granite', tierGroup: 'full', worldScale: 0.55, normalStrength: 0.16, roughStrength: 0.18, albedoStrength: 0.08 }
    );
    const roseGoldMat = new THREE.MeshStandardMaterial({
      color: 0xd88456,
      roughness: 0.25,
      metalness: 0.84,
      envMapIntensity: 1.55,
    });
    const roseGoldBrightMat = new THREE.MeshStandardMaterial({
      color: 0xe69c74,
      roughness: 0.20,
      metalness: 0.88,
      envMapIntensity: 1.75,
    });

    // Helper: extrude a 2D shape upward (+Y) with crisp bevelled rose-gold edges
    const addExtrudedRelief = (
      shape: THREE.Shape,
      depth: number,
      bevel: number,
      mat: THREE.Material,
      yOffset = 0.035
    ) => {
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel * 0.85,
        bevelSegments: 3,
        curveSegments: 48,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, yOffset, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      reliefGrp.add(mesh);
    };

    // Layer 0: Honed warm-white marble backing disc
    const backDisc = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.005, R * 1.015, 0.04, 64), marbleBackMat);
    backDisc.position.y = 0.02;
    backDisc.receiveShadow = true;
    reliefGrp.add(backDisc);

    // Layer 1a: Outer sculpted rose-gold ring (r ∈ [0.935R, 1.000R], raised 0.11m)
    const outerRing = new THREE.Shape();
    outerRing.absarc(0, 0, R, 0, Math.PI * 2, false);
    const outerHole = new THREE.Path();
    outerHole.absarc(0, 0, R * 0.935, 0, Math.PI * 2, true);
    outerRing.holes.push(outerHole);
    addExtrudedRelief(outerRing, 0.11, 0.022, roseGoldBrightMat);

    // Layer 1b: Inner sculpted rose-gold ring (r ∈ [0.652R, 0.692R], raised 0.095m)
    const innerRing = new THREE.Shape();
    innerRing.absarc(0, 0, R * 0.692, 0, Math.PI * 2, false);
    const innerHole = new THREE.Path();
    innerHole.absarc(0, 0, R * 0.652, 0, Math.PI * 2, true);
    innerRing.holes.push(innerHole);
    addExtrudedRelief(innerRing, 0.095, 0.016, roseGoldBrightMat);

    // Layer 2: Upper 10-tooth industrial gear arch (r_in = 0.455R, r_root = 0.555R, r_tip = 0.635R)
    const gearShape = new THREE.Shape();
    const numTeeth = 10;
    const startAng = -0.10;
    const endAng = Math.PI + 0.10;
    const step = (endAng - startAng) / numTeeth;
    const rIn = R * 0.455;
    const rRoot = R * 0.555;
    const rTip = R * 0.635;
    gearShape.moveTo(Math.cos(startAng) * rIn, Math.sin(startAng) * rIn);
    gearShape.lineTo(Math.cos(startAng) * rRoot, Math.sin(startAng) * rRoot);
    for (let i = 0; i < numTeeth; i++) {
      const a0 = startAng + i * step;
      const a1 = a0 + step * 0.22;
      const a2 = a0 + step * 0.34;
      const a3 = a0 + step * 0.66;
      const a4 = a0 + step * 0.78;
      const a5 = a0 + step;
      gearShape.lineTo(Math.cos(a1) * rRoot, Math.sin(a1) * rRoot);
      gearShape.lineTo(Math.cos(a2) * rTip, Math.sin(a2) * rTip);
      gearShape.lineTo(Math.cos(a3) * rTip, Math.sin(a3) * rTip);
      gearShape.lineTo(Math.cos(a4) * rRoot, Math.sin(a4) * rRoot);
      gearShape.lineTo(Math.cos(a5) * rRoot, Math.sin(a5) * rRoot);
    }
    gearShape.lineTo(Math.cos(endAng) * rIn, Math.sin(endAng) * rIn);
    for (let s = 32; s >= 0; s--) {
      const a = startAng + (endAng - startAng) * (s / 32);
      gearShape.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    }
    gearShape.closePath();
    addExtrudedRelief(gearShape, 0.088, 0.015, roseGoldMat);

    // Layer 3: Three Kunlun Mountain peaks (highest central relief layer, 0.12m tall!)
    const peaks = new THREE.Shape();
    peaks.moveTo(-0.49 * R, -0.04 * R);
    peaks.lineTo(-0.26 * R, 0.26 * R);
    peaks.lineTo(-0.15 * R, 0.14 * R);
    peaks.lineTo(0.0, 0.43 * R);
    peaks.lineTo(0.15 * R, 0.14 * R);
    peaks.lineTo(0.26 * R, 0.26 * R);
    peaks.lineTo(0.49 * R, -0.04 * R);
    peaks.lineTo(0.38 * R, -0.04 * R);
    peaks.lineTo(0.25 * R, 0.14 * R);
    peaks.lineTo(0.14 * R, 0.04 * R);
    peaks.lineTo(0.0, 0.29 * R);
    peaks.lineTo(-0.14 * R, 0.04 * R);
    peaks.lineTo(-0.25 * R, 0.14 * R);
    peaks.lineTo(-0.38 * R, -0.04 * R);
    peaks.closePath();
    addExtrudedRelief(peaks, 0.12, 0.02, roseGoldBrightMat);

    // Layer 4: Open-book sweeping pages + center spine (raised 0.09m)
    const bookWing = new THREE.Shape();
    bookWing.moveTo(-0.62 * R, -0.04 * R);
    bookWing.quadraticCurveTo(-0.26 * R, -0.02 * R, -0.04 * R, -0.14 * R);
    bookWing.lineTo(-0.04 * R, -0.25 * R);
    bookWing.quadraticCurveTo(-0.26 * R, -0.13 * R, -0.60 * R, -0.13 * R);
    bookWing.closePath();
    addExtrudedRelief(bookWing, 0.09, 0.014, roseGoldMat);

    const bookWingR = new THREE.Shape();
    bookWingR.moveTo(0.62 * R, -0.04 * R);
    bookWingR.quadraticCurveTo(0.26 * R, -0.02 * R, 0.04 * R, -0.14 * R);
    bookWingR.lineTo(0.04 * R, -0.25 * R);
    bookWingR.quadraticCurveTo(0.26 * R, -0.13 * R, 0.60 * R, -0.13 * R);
    bookWingR.closePath();
    addExtrudedRelief(bookWingR, 0.09, 0.014, roseGoldMat);

    // Center book spine column
    const spine = new THREE.Shape();
    spine.moveTo(-0.045 * R, -0.08 * R);
    spine.lineTo(0.045 * R, -0.08 * R);
    spine.lineTo(0.045 * R, -0.34 * R);
    spine.lineTo(-0.045 * R, -0.34 * R);
    spine.closePath();
    addExtrudedRelief(spine, 0.095, 0.014, roseGoldBrightMat);

    // Layer 5: Lower rose-gold semicircular shield (y < -0.22R inside inner ring)
    const shield = new THREE.Shape();
    const sAng0 = -Math.PI + 0.38;
    const sAng1 = -0.38;
    const rShield = R * 0.63;
    shield.moveTo(Math.cos(sAng0) * rShield, Math.sin(sAng0) * rShield);
    shield.quadraticCurveTo(-0.24 * R, -0.18 * R, 0, -0.28 * R);
    shield.quadraticCurveTo(0.24 * R, -0.18 * R, Math.cos(sAng1) * rShield, Math.sin(sAng1) * rShield);
    for (let s = 28; s >= 0; s--) {
      const a = sAng0 + (sAng1 - sAng0) * (s / 28);
      shield.lineTo(Math.cos(a) * rShield, Math.sin(a) * rShield);
    }
    shield.closePath();
    addExtrudedRelief(shield, 0.078, 0.014, roseGoldMat);

    // Layer 6: High-res embossed Rose-Gold Calligraphy Ring ("新疆工业学院" + "XinJiang Polytechnic Institute") + Crisp "2024"
    const buildTextTextures = () => {
      const sz = 1024;
      const cxT = sz / 2;
      const cyT = sz / 2;
      const drawArcText = (
        g: CanvasRenderingContext2D,
        text: string,
        radius: number,
        startDeg: number,
        endDeg: number,
        font: string,
        fill: string,
        bottomArc: boolean
      ) => {
        g.save();
        g.font = font;
        g.fillStyle = fill;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const chars = Array.from(text);
        const span = ((endDeg - startDeg) * Math.PI) / 180;
        const stepA = chars.length > 1 ? span / (chars.length - 1) : 0;
        for (let i = 0; i < chars.length; i++) {
          const ang = (startDeg * Math.PI) / 180 + i * stepA;
          g.save();
          g.translate(cxT + Math.cos(ang) * radius, cyT + Math.sin(ang) * radius);
          g.rotate(bottomArc ? ang - Math.PI / 2 : ang + Math.PI / 2);
          g.fillText(chars[i], 0, 0);
          g.restore();
        }
        g.restore();
      };

      const albedo = canvasTex(sz, sz, (g) => {
        g.clearRect(0, 0, sz, sz);
        // Subtle rose-gold metallic gradient
        const grad = g.createLinearGradient(0, 0, sz, sz);
        grad.addColorStop(0, '#eaa47b');
        grad.addColorStop(0.5, '#d88456');
        grad.addColorStop(1, '#c46f43');
        g.shadowColor = 'rgba(72, 34, 16, 0.42)';
        g.shadowBlur = 7;
        g.shadowOffsetX = 3;
        g.shadowOffsetY = 4;
        // Top Chinese calligraphy arc: 新疆工业学院
        drawArcText(g, '新疆工业学院', sz * 0.412, -154, -26, 'bold 92px "STXingkai", "KaiTi", "STKaiti", serif', grad as unknown as string, false);
        // Bottom English serif arc: XinJiang Polytechnic Institute
        drawArcText(g, 'XinJiang Polytechnic Institute', sz * 0.412, 170, 10, '600 54px Georgia, "Times New Roman", serif', grad as unknown as string, true);
      });
      albedo.colorSpace = THREE.SRGBColorSpace;
      albedo.anisotropy = 8;

      const bump = canvasTex(sz, sz, (g) => {
        g.fillStyle = '#000000';
        g.fillRect(0, 0, sz, sz);
        drawArcText(g, '新疆工业学院', sz * 0.412, -154, -26, 'bold 92px "STXingkai", "KaiTi", "STKaiti", serif', '#ffffff', false);
        drawArcText(g, 'XinJiang Polytechnic Institute', sz * 0.412, 170, 10, '600 54px Georgia, "Times New Roman", serif', '#ffffff', true);
      });

      const yearTex = canvasTex(512, 256, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.font = 'bold 142px Georgia, "Times New Roman", serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.shadowColor = 'rgba(60, 26, 10, 0.35)';
        g.shadowBlur = 6;
        g.shadowOffsetY = 3;
        g.fillStyle = '#faf6ee';
        g.fillText('2024', w / 2, h / 2);
      });
      yearTex.colorSpace = THREE.SRGBColorSpace;
      yearTex.anisotropy = 8;
      return { albedo, bump, yearTex };
    };

    const { albedo, bump, yearTex } = buildTextTextures();
    const textDisc = new THREE.Mesh(
      new THREE.CircleGeometry(R * 0.94, 64),
      new THREE.MeshStandardMaterial({
        map: albedo,
        bumpMap: bump,
        bumpScale: 0.08,
        transparent: true,
        roughness: 0.24,
        metalness: 0.82,
        envMapIntensity: 1.6,
        depthWrite: false,
      })
    );
    textDisc.rotation.x = -Math.PI / 2;
    textDisc.position.y = 0.055; // crisp embossed metal letters sitting cleanly above marble backing
    reliefGrp.add(textDisc);

    // "2024" raised crisp lettering seated atop the lower rose-gold shield
    const yearPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(R * 0.56, R * 0.28),
      new THREE.MeshStandardMaterial({
        map: yearTex,
        transparent: true,
        roughness: 0.38,
        metalness: 0.12,
        depthWrite: false,
      })
    );
    yearPlate.rotation.x = -Math.PI / 2;
    yearPlate.position.set(0, 0.132, 0.43 * R); // +Z in reliefGrp is bottom (-sy in 2D shape)
    reliefGrp.add(yearPlate);
  }
  ctx.collide.addAABB(embX - 5.8, embX + 5.8, medZ - 5.8, medZ + 5.8, 1.2, '北门校徽地雕');

  // 6. Central Axis Walkway & Split North/South Median Beds + Exact 0_0 Flagpole Podium at (-1.16, -109.5)
  //    (NOT centered in the lawn bed! Sits at the NORTH edge of the South lawn bed facing the Z[-131..-112] transverse plaza!)
  const axisX = -1.16;
  plazaGeos.push(box(52, 0.11, 102.0, axisX, 0.055, -118.0));
  for (const [mz0, mz1] of [
    [-164.0, -131.0], // North median lawn bed (33m)
    [-106.0, -70.0],  // South median lawn bed behind flagpole podium (36m)
  ] as const) {
    const ml = mz1 - mz0;
    const mc = (mz0 + mz1) / 2;
    capGeos.push(box(23.2, 0.24, ml + 0.6, axisX, 0.14, mc));
    turfGeos.push(box(21.8, 0.26, ml - 0.5, axisX, 0.15, mc));
  }
  for (let tz = -161; tz <= -133; tz += 9.2) {
    ctx.extraTrees.push([axisX - 9.4, tz, 0.88]);
    ctx.extraTrees.push([axisX + 9.2, tz, 0.88]);
  }
  // Exact 0_0 3DGS square stepped stone flagpole podium at (-1.16, -109.5)
  const flagZ = -109.5;
  capGeos.push(box(6.0, 0.36, 6.0, axisX, 0.28, flagZ));
  capGeos.push(box(4.2, 0.62, 4.2, axisX, 0.46, flagZ));
  capGeos.push(box(2.2, 0.88, 2.2, axisX, 0.62, flagZ));
  ctx.collide.addAABB(axisX - 3.0, axisX + 3.0, flagZ - 3.0, flagZ + 3.0, 1.2, '国旗台基座');

  // Merge & attach all geometry batches cleanly (dedicated North Gate materials wired to Real Materials toggle!)
  const ngGraniteMat = attachWorldDetailPbr(
    (P.lightGranite as THREE.MeshStandardMaterial).clone(),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.52, roughStrength: 0.28, albedoStrength: 0.20 }
  );
  const ngGraniteSet = getNorthGateGranitePbr();
  ctx.realMat?.registerSwap(ngGraniteMat, {
    map: ngGraniteSet.map,
    normalMap: ngGraniteSet.normalMap,
    roughnessMap: ngGraniteSet.roughnessMap,
    normalScale: 0.72,
    roughness: 0.88,
    color: 0xe6e8eb,
  });

  const marbleTex = createMarbleTex('#aab0b5', 'rgba(92, 98, 104, 0.24)');
  const marbleMat = attachWorldDetailPbr(
    attachPbrSet(
      new THREE.MeshStandardMaterial({
        color: 0xa6acb1,
        map: marbleTex,
        roughness: 0.52,
        metalness: 0.04,
        envMapIntensity: 0.72,
      }),
      'marble',
      { repeatX: 2, repeatY: 2, useDiff: true, colorTint: 0xa6acb1, normalScale: 0.32, roughness: 0.52 }
    ),
    { preset: 'granite', tierGroup: 'full', worldScale: 0.40, normalStrength: 0.24, roughStrength: 0.22, albedoStrength: 0.10 }
  );
  const ngMarbleSet = getNorthGateMarblePbr();
  ctx.realMat?.registerSwap(marbleMat, {
    map: ngMarbleSet.map,
    normalMap: ngMarbleSet.normalMap,
    roughnessMap: ngMarbleSet.roughnessMap,
    normalScale: 0.45,
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.72,
    color: 0xb6bcc2,
  });
  ctx.realMat?.registerReflective(marbleMat, 0.76);

  const ngCapMat = attachWorldDetailPbr(
    (P.canopyStone as THREE.MeshStandardMaterial).clone(),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.36, normalStrength: 0.46, roughStrength: 0.26, albedoStrength: 0.16 }
  );
  ngCapMat.color.setHex(0xb4babf);
  ngCapMat.roughness = 0.62;
  ngCapMat.envMapIntensity = 0.68;

  addMergedMesh(group, graniteGeos, ngGraniteMat, true);
  addMergedMesh(group, plinthGeos, P.darkGranite, true);
  addMergedMesh(group, capGeos, ngCapMat, true);
  addMergedMesh(group, marbleGeos, marbleMat, true);
  addMergedMesh(group, coolLedGeos, P.coolLedStrip, false);
  addMergedMesh(group, warmLedGeos, P.warmLedStrip, false);
  addMergedMesh(group, metalGeos, P.mullion, true);
  addMergedMesh(group, plazaGeos, P.plazaStone, false);
  addMergedMesh(group, accentGeos, P.plazaAccent, false);
  addMergedMesh(group, hedgeGeos, P.hedgeGreen, true);
  addMergedMesh(group, turfGeos, P.turfGreen, false);
  const stainlessMat = new THREE.MeshStandardMaterial({
    color: 0xd4dbe2,
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 1.35,
  });
  ctx.realMat?.registerReflective(stainlessMat, 1.35);
  const turnGlassMat = new THREE.MeshStandardMaterial({
    color: 0x182634,
    roughness: 0.09,
    metalness: 0.28,
    envMapIntensity: 1.08,
    transparent: true,
    opacity: 0.86,
  });
  const turnLedMat = new THREE.MeshStandardMaterial({
    color: 0x34e89e,
    emissive: new THREE.Color(0x34e89e),
    emissiveIntensity: 0.9,
    roughness: 0.28,
  });
  addMergedMesh(group, turnSteelGeos, stainlessMat, true);
  addMergedMesh(group, turnGlassGeos, turnGlassMat, false);
  addMergedMesh(group, turnLedGeos, turnLedMat, false);
  group.add(instG(box(1, 1, 1, 0, 0, 0), P.mullion, picketTrs));
}
