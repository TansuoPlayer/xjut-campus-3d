import * as THREE from 'three';
import { canvasTex, createRoofTextTex, createVSignTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import type { StandardBuildingDef } from '../layout';
import type { CampusContext } from '../types';
import {
  addMergedMesh,
  addParapetRoof,
  box,
  buildBeveledFrame,
  buildContactAOApron,
  buildRecessedWindowWall,
  buildVerticalFins,
  type InstTransform,
  registerBuilding,
  type StylePalette,
} from './architecturalKit';
import type { SharedMaterials } from '../buildings';

function createGarageSignTex(): THREE.CanvasTexture {
  return canvasTex(256, 80, (g) => {
    g.fillStyle = '#154d96';
    g.fillRect(0, 0, 256, 80);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 4;
    g.strokeRect(4, 4, 248, 72);
    g.fillStyle = '#ffffff';
    g.font = 'bold 42px "Microsoft YaHei", sans-serif';
    g.textBaseline = 'middle';
    g.fillText('P', 24, 42);
    g.font = 'bold 30px "Microsoft YaHei", sans-serif';
    g.fillText('地下车库', 74, 42);
  });
}

function createCanopySignTex(text: string): THREE.CanvasTexture {
  return canvasTex(512, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#c4261d';
    g.font = 'bold 88px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2);
  });
}

export function buildHongyiBuilding(
  ctx: CampusContext,
  group: THREE.Object3D,
  b: StandardBuildingDef,
  P: StylePalette,
  M: SharedMaterials
) {
  const cx = 223.25;
  const wS = 79.1;
  const dS = 25.8;
  const hS = b.h || 20.8;
  const zS = -82.8; // South 4F wing bounds: X[183.7..262.8], Z[-95.7..-69.9]

  const wN = 81.5;
  const dN = 21.6;
  const hN = 13.4;
  const zN = -122.2; // North 3F wing bounds: X[182.5..264.0], Z[-133.0..-111.4]
  const nCx = 223.05;

  const whitePanelGeos: THREE.BufferGeometry[] = [];
  const concreteGeos: THREE.BufferGeometry[] = [];
  const stoneGeos: THREE.BufferGeometry[] = [];
  const slateGeos: THREE.BufferGeometry[] = [];
  const darkGlassGeos: THREE.BufferGeometry[] = [];
  const glowGlassGeos: THREE.BufferGeometry[] = [];
  const mullionGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];
  const hedgeGeos: THREE.BufferGeometry[] = [];
  const copingGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];

  // 1. South 4F Main Block — solid core inset 0.85m on all faces, with 1F center lobby genuinely recessed to sFront - 2.4!
  const sFront = zS + dS / 2;
  const sBack = zS - dS / 2;
  const sWest = cx - wS / 2;
  const sEast = cx + wS / 2;
  const atriumW = 16.4;
  const lobbyH = 4.35;
  const coreW = wS - 1.7;
  const coreD = dS - 1.7;
  const flankW = (coreW - atriumW) / 2;

  // Upper 2F–4F core (clickable primary mesh)
  const mainBody = new THREE.Mesh(
    box(coreW, hS - 0.15 - lobbyH, coreD, cx, lobbyH + (hS - 0.15 - lobbyH) / 2, zS),
    P.whitePanel
  );
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  group.add(mainBody);
  // 1F flanking West & East cores + 1F recessed back core behind vestibule (backing wall at sFront - 2.4)
  whitePanelGeos.push(box(flankW, lobbyH, coreD, cx - atriumW / 2 - flankW / 2, lobbyH / 2, zS));
  whitePanelGeos.push(box(flankW, lobbyH, coreD, cx + atriumW / 2 + flankW / 2, lobbyH / 2, zS));
  const backCoreD = (sFront - 2.4) - (sBack + 0.85);
  whitePanelGeos.push(box(atriumW, lobbyH, backCoreD, cx, lobbyH / 2, sBack + 0.85 + backCoreD / 2));

  // Roof slab cap spanning full wS x dS
  whitePanelGeos.push(box(wS, 0.65, dS, cx, hS - 0.325, zS));
  // Four solid architectural corner piers wrapping around the recessed faces cleanly
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      whitePanelGeos.push(box(2.2, hS, 2.2, cx + sx * (wS / 2 - 1.1), hS / 2, zS + sz * (dS / 2 - 1.1)));
    }
  }

  // Deep South picture-frame surround (facing +Z South) — open across the 1F center portal so doors reach the floor!
  whitePanelGeos.push(box(2.2, hS, 0.85, sWest + 1.1, hS / 2, sFront - 0.425));
  whitePanelGeos.push(box(2.2, hS, 0.85, sEast - 1.1, hS / 2, sFront - 0.425));
  whitePanelGeos.push(box(wS - 4.4, 1.9, 0.85, cx, hS - 0.95, sFront - 0.425));
  // Low window sill plinths strictly under left & right flanking wings (never crossing the central atrium entrance)
  const flankSillW = (wS - 4.4 - atriumW) / 2;
  whitePanelGeos.push(box(flankSillW, 0.38, 0.85, cx - atriumW / 2 - flankSillW / 2, 0.19, sFront - 0.425));
  whitePanelGeos.push(box(flankSillW, 0.38, 0.85, cx + atriumW / 2 + flankSillW / 2, 0.19, sFront - 0.425));

  // Recessed dark charcoal spandrel slabs & recessed window curtain across South 4F front
  const recW = wS - 4.4;
  for (let fl = 0; fl < 4; fl++) {
    if (fl > 0) {
      slateGeos.push(box(recW, 0.95, 0.26, cx, fl * 4.2 + 0.15, sFront - 0.52));
    }
  }
  // Left (9 bays) & Right (10 bays) vertical fin window zones
  const leftZoneW = (recW - atriumW) / 2;
  const leftCx = cx - atriumW / 2 - leftZoneW / 2;
  const rightCx = cx + atriumW / 2 + leftZoneW / 2;

  for (const [zoneCx, zoneW, panes] of [
    [leftCx, leftZoneW, 9],
    [rightCx, leftZoneW, 10],
  ] as const) {
    buildRecessedWindowWall(
      {
        cx: zoneCx,
        cz: sFront,
        normal: 'S',
        spanW: zoneW,
        y0: 0.35,
        y1: hS - 2.0,
        bays: panes,
        recess: 0.65,
        mullionW: 0.08,
      },
      { glass: glowGlassGeos, mullion: mullionGeos }
    );
  }

  // Central flush 2F-4F atrium glazing (no protruding stone fins) + dark horizontal transoms
  buildRecessedWindowWall(
    {
      cx,
      cz: sFront,
      normal: 'S',
      spanW: atriumW,
      y0: 4.9,
      y1: hS - 2.0,
      bays: 9,
      recess: 0.52,
      mullionW: 0.09,
    },
    { glass: glowGlassGeos, mullion: mullionGeos }
  );

  // Central 1F Real Recessed Main Entrance Portico: dark vestibule backing at sFront - 2.4,
  // 6-bay dark-framed glass curtain wall + central double automatic glass doors cleanly visible in front!
  slateGeos.push(box(atriumW - 0.4, lobbyH - 0.1, 0.18, cx, lobbyH / 2, sFront - 2.34));
  // Dark vestibule side returns & ceiling soffit
  slateGeos.push(box(0.24, lobbyH, 1.55, cx - atriumW / 2 + 0.12, lobbyH / 2, sFront - 1.62));
  slateGeos.push(box(0.24, lobbyH, 1.55, cx + atriumW / 2 - 0.12, lobbyH / 2, sFront - 1.62));
  slateGeos.push(box(atriumW, 0.22, 1.6, cx, lobbyH - 0.11, sFront - 1.62));

  // 6-bay dark-framed glass curtain wall at z = sFront - 1.05 (standing clearly 1.3m in front of dark vestibule!)
  const curtainW = atriumW - 1.2; // 15.2m -> 6 bays × ~2.53m
  buildRecessedWindowWall(
    {
      cx,
      cz: sFront - 0.85,
      normal: 'S',
      spanW: curtainW,
      y0: 0.22,
      y1: 4.08,
      bays: 6,
      recess: 0.28,
      mullionW: 0.12,
    },
    { glass: glowGlassGeos, mullion: mullionGeos }
  );
  // Central double automatic glass entrance doors (dark brushed-metal portal frame, transom sensor bar, stainless handles)
  const doorW = 4.6;
  const doorH = 2.82;
  const doorZ = sFront - 1.02;
  mullionGeos.push(box(doorW + 0.36, 0.24, 0.34, cx, doorH + 0.12, doorZ)); // Automatic door sensor header
  mullionGeos.push(box(0.18, doorH, 0.32, cx - doorW / 2 - 0.09, doorH / 2 + 0.18, doorZ));
  mullionGeos.push(box(0.18, doorH, 0.32, cx + doorW / 2 + 0.09, doorH / 2 + 0.18, doorZ));
  mullionGeos.push(box(0.08, doorH - 0.08, 0.16, cx, doorH / 2 + 0.18, doorZ + 0.06)); // Center meeting stile
  mullionGeos.push(box(doorW, 0.16, 0.16, cx, 0.28, doorZ + 0.06)); // Bottom kickplate
  // Brushed stainless vertical pull bars on both automatic door leaves
  copingGeos.push(box(0.06, 0.95, 0.12, cx - 0.24, 1.35, doorZ + 0.14));
  copingGeos.push(box(0.06, 0.95, 0.12, cx + 0.24, 1.35, doorZ + 0.14));
  // Subtle warm interior foyer wall glow inside the vestibule
  const foyerLed = new THREE.Mesh(box(6.4, 0.12, 0.14, cx, 3.85, sFront - 2.15), P.warmLedStrip);
  group.add(foyerLed);
  // Granite entry threshold & welcome steps leading cleanly up to the double doors
  stoneGeos.push(box(16.0, 0.22, 3.6, cx, 0.11, sFront + 0.4));
  stoneGeos.push(box(16.6, 0.12, 4.4, cx, 0.06, sFront + 0.8));

  // Instanced 3D white vertical sun-shading fins across South left & right zones
  const finTrs: InstTransform[] = [];
  for (let i = 0; i <= 9; i++) {
    const fx = leftCx - leftZoneW / 2 + (i * leftZoneW) / 9;
    finTrs.push([fx, 7.9, sFront - 0.36, 0, 0, 0, 0.22, 15.1, 0.64]);
  }
  for (let i = 0; i <= 10; i++) {
    const fx = rightCx - leftZoneW / 2 + (i * leftZoneW) / 10;
    finTrs.push([fx, 7.9, sFront - 0.36, 0, 0, 0, 0.22, 15.1, 0.64]);
  }
  group.add(buildVerticalFins(P.whitePanel, finTrs));

  // Cantilevered South entrance canopy (0_0 exact Z[-69.9..-65.1], back at sFront - 0.95, front fascia at sFront + 4.75)
  stoneGeos.push(box(20.0, 0.92, 5.70, cx, 4.58, sFront + 1.90));
  // Chamfered stone soffit trim & flanking stone piers with stepped inner jambs
  stoneGeos.push(box(19.4, 0.16, 5.30, cx, 4.08, sFront + 1.85));
  stoneGeos.push(box(2.0, 4.58, 5.50, cx - 9.0, 2.29, sFront + 1.80));
  stoneGeos.push(box(2.0, 4.58, 5.50, cx + 9.0, 2.29, sFront + 1.80));
  // Chamfered inner jamb reveals framing the portico opening
  stoneGeos.push(box(0.32, 4.10, 4.80, cx - 7.85, 2.05, sFront + 1.65));
  stoneGeos.push(box(0.32, 4.10, 4.80, cx + 7.85, 2.05, sFront + 1.65));
  slateGeos.push(box(15.3, 0.06, 5.10, cx, 3.96, sFront + 1.75)); // Recessed dark soffit ceiling cleanly below stone trim
  // Subtle underside soffit LED strips
  const canopyLed = new THREE.Mesh(box(15.2, 0.08, 0.14, cx, 3.89, sFront + 3.85), P.warmLedStrip);
  group.add(canopyLed);

  const canopyTex = createCanopySignTex('弘毅楼');
  const canopySignMat = new THREE.MeshStandardMaterial({
    map: canopyTex,
    transparent: true,
    alphaTest: 0.1,
    roughness: 0.45,
    emissive: new THREE.Color(0xe63b28),
    emissiveMap: canopyTex,
    emissiveIntensity: 0,
  });
  ctx.nightMats.push({ mat: canopySignMat, night: 1.0 });
  // Mounted flush on the canopy beam fascia (z = sFront + 4.78, y = 4.60)
  const canopySign = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.86), canopySignMat);
  canopySign.position.set(cx, 4.60, sFront + 4.78);
  group.add(canopySign);

  // South Wing East & West Gables: Chamfered frame + 3 ribbon tiers + 1F gallery + vertical blue sign
  for (const [gx, side, signZOff] of [
    [sWest, 'W', -dS / 2 + 2.1], // West gable near NW corner
    [sEast, 'E', dS / 2 - 2.1],  // East gable near SE corner
  ] as const) {
    const sg = side === 'E' ? 1 : -1;
    const gFrame = buildBeveledFrame(dS, hS, 2.0, 1.9, 0.72, 0.22);
    gFrame.rotateY(sg * (Math.PI / 2));
    gFrame.translate(gx - sg * 0.72, hS / 2, zS);
    whitePanelGeos.push(gFrame);

    for (let fl = 0; fl < 4; fl++) {
      buildRecessedWindowWall(
        {
          cx: gx,
          cz: zS + (side === 'W' ? 1.1 : -1.1),
          normal: side,
          spanW: dS - 5.2,
          y0: fl * 4.2 + 0.35,
          y1: fl * 4.2 + (fl === 0 ? 3.9 : 3.2),
          bays: 8,
          recess: 0.52,
          mullionW: 0.09,
        },
        { glass: glowGlassGeos, mullion: mullionGeos }
      );
    }

    // Vertical cobalt-blue wall lettering 弘毅楼
    const vt = createVSignTex('弘毅楼');
    const vMat = new THREE.MeshStandardMaterial({
      map: vt,
      emissive: new THREE.Color(0x52b6ff),
      emissiveMap: vt,
      emissiveIntensity: 0,
      roughness: 0.5,
    });
    ctx.nightMats.push({ mat: vMat, night: 1.25 });
    const vm = new THREE.Mesh(new THREE.PlaneGeometry(1.7, (1.7 * vt.image.height) / vt.image.width), vMat);
    vm.rotation.y = sg * (Math.PI / 2);
    vm.position.set(gx + sg * 0.08, hS - 5.0, zS + signZOff);
    group.add(vm);
  }

  // North side of South 4F wing (facing courtyard): articulated horizontal spandrels + recessed glazing
  for (let fl = 0; fl < 4; fl++) {
    whitePanelGeos.push(box(wS - 4.0, 1.05, 0.72, cx, fl * 4.2 + 0.52, sBack + 0.36));
    buildRecessedWindowWall(
      { cx, cz: sBack, normal: 'N', spanW: wS - 6.0, y0: fl * 4.2 + 1.05, y1: fl * 4.2 + 3.9, bays: 16, recess: 0.52, mullionW: 0.1 },
      { glass: glowGlassGeos, mullion: mullionGeos }
    );
  }
  addParapetRoof(cx, zS, wS, dS, hS, { parapet: whitePanelGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.88, overhang: 0.1 });
  whitePanelGeos.push(box(12, 2.2, 6, cx + 8, hS + 1.1, zS));
  roofGeos.push(box(11.8, 0.12, 5.8, cx + 8, hS + 2.26, zS));
  copingGeos.push(box(12.24, 0.14, 6.24, cx + 8, hS + 2.34, zS));
  mullionGeos.push(box(6.0, 0.9, 0.14, cx + 8, hS + 1.15, zS + 3.04));
  // Paired rooftop chiller / exhaust housings on South 4F wing roof
  for (const ux of [cx - 18, cx - 12]) {
    slateGeos.push(box(3.2, 1.35, 2.2, ux, hS + 0.74, zS - 3.5));
    copingGeos.push(box(3.4, 0.16, 2.4, ux, hS + 1.48, zS - 3.5));
    mullionGeos.push(box(2.2, 0.78, 0.12, ux, hS + 0.74, zS - 2.38));
  }
  // Subtle granite plinth trim grounding South 4F wing outer flanks
  stoneGeos.push(box(wS + 0.14, 0.36, 0.18, cx, 0.18, sBack - 0.06));
  stoneGeos.push(box(0.18, 0.36, dS + 0.14, sWest - 0.06, 0.18, zS));
  stoneGeos.push(box(0.18, 0.36, dS + 0.14, sEast + 0.06, 0.18, zS));

  // Rooftop 3D Crimson Motto: 建设具有兵团底色南疆特色的高水平应用型大学
  const roofMotto = '建设具有兵团底色南疆特色的高水平应用型大学';
  const mottoTex = createRoofTextTex(roofMotto, '#d42c22');
  const mottoMat = new THREE.MeshStandardMaterial({
    map: mottoTex,
    alphaTest: 0.45,
    transparent: false,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: mottoTex,
    emissiveIntensity: 0,
    roughness: 0.58,
    side: THREE.FrontSide,
  });
  ctx.nightMats.push({ mat: mottoMat, night: 0.46 });
  const mottoW = 43.0;
  const mottoH = (mottoW * mottoTex.image.height) / mottoTex.image.width;
  const mottoMesh = new THREE.Mesh(new THREE.PlaneGeometry(mottoW, mottoH), mottoMat);
  mottoMesh.position.set(cx, hS + 1.08 + mottoH / 2, sFront - 0.25);
  group.add(mottoMesh);
  // Subtle light-grey truss rail behind letter bases so it never clutters letter strokes
  stoneGeos.push(box(mottoW - 2.0, 0.12, 0.1, cx, hS + 1.24, sFront - 0.52));
  for (let s = 0; s < 10; s++) {
    stoneGeos.push(box(0.06, 1.35, 0.06, cx - 19 + s * (38 / 9), hS + 0.68, sFront - 0.52));
  }

  // 2. North 3F Wing (0_0 exact X[182.3..263.8], Z[-133.0..-111.4], h=13.4m) — inset core 1.5m so recessed N/E/W glazing is 100% visible!
  whitePanelGeos.push(box(wN - 1.5, hN - 0.15, dN - 1.5, nCx, (hN - 0.15) / 2, zN));
  whitePanelGeos.push(box(wN, 0.7, dN, nCx, hN - 0.35, zN)); // Full-width roof slab
  // Corner blind piers + 2F/3F floor spandrel bands on North wing
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      whitePanelGeos.push(box(2.4, hN, 2.4, nCx + sx * (wN / 2 - 1.2), hN / 2, zN + sz * (dN / 2 - 1.2)));
    }
  }
  whitePanelGeos.push(box(wN - 0.4, 0.9, dN - 0.4, nCx, 4.5, zN));
  whitePanelGeos.push(box(wN - 0.4, 0.82, dN - 0.4, nCx, 8.9, zN));
  addParapetRoof(nCx, zN, wN, dN, hN, { parapet: whitePanelGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.78, overhang: 0.1 });
  whitePanelGeos.push(box(9, 1.8, 5, nCx - 6, hN + 0.9, zN));
  roofGeos.push(box(8.8, 0.12, 4.8, nCx - 6, hN + 1.86, zN));
  copingGeos.push(box(9.22, 0.14, 5.22, nCx - 6, hN + 1.94, zN));
  mullionGeos.push(box(4.8, 0.78, 0.14, nCx - 6, hN + 0.92, zN - 2.54));
  // Subtle granite plinth trim around North 3F wing
  stoneGeos.push(box(wN + 0.14, 0.34, dN + 0.14, nCx, 0.17, zN));

  // North face of North 3F wing: beveled surround + entrance canopy + tall 3F glass
  const nFace = zN - dN / 2;
  const northFrame = buildBeveledFrame(wN, hN, 2.2, 1.4, 0.68, 0.2);
  northFrame.rotateY(Math.PI);
  northFrame.translate(nCx, hN / 2, nFace + 0.68);
  whitePanelGeos.push(northFrame);

  buildRecessedWindowWall(
    { cx: nCx, cz: nFace, normal: 'N', spanW: wN - 5.2, y0: 0.35, y1: hN - 1.5, bays: 16, recess: 0.52, mullionW: 0.1 },
    { glass: glowGlassGeos, mullion: mullionGeos }
  );
  // North entrance projecting canopy (0_0 exact X[213.5..233.5], Z[-135.5..-133.0]) + coping fascia, soffit trim & double door frame
  stoneGeos.push(box(20.0, 0.65, 2.5, 223.5, 4.3, nFace - 1.25));
  copingGeos.push(box(20.24, 0.16, 2.72, 223.5, 4.70, nFace - 1.25));
  slateGeos.push(box(17.2, 0.08, 2.15, 223.5, 3.94, nFace - 1.15));
  stoneGeos.push(box(1.1, 4.3, 2.3, 223.5 - 9.2, 2.15, nFace - 1.15));
  stoneGeos.push(box(1.1, 4.3, 2.3, 223.5 + 9.2, 2.15, nFace - 1.15));
  mullionGeos.push(box(5.0, 0.18, 0.28, 223.5, 2.95, nFace - 0.12));
  mullionGeos.push(box(0.14, 2.9, 0.24, 223.5, 1.45, nFace - 0.12));
  copingGeos.push(box(0.06, 0.82, 0.12, 223.26, 1.25, nFace - 0.22));
  copingGeos.push(box(0.06, 0.82, 0.12, 223.74, 1.25, nFace - 0.22));

  // East & West gables of North 3F wing (with tall glazing + angled corner overhang)
  for (const side of ['W', 'E'] as const) {
    const sg = side === 'E' ? 1 : -1;
    const nxG = nCx + sg * (wN / 2);
    buildRecessedWindowWall(
      { cx: nxG, cz: zN, normal: side, spanW: dN - 4.4, y0: 0.35, y1: hN - 1.4, bays: 6, recess: 0.48, mullionW: 0.09 },
      { glass: glowGlassGeos, mullion: mullionGeos }
    );
    whitePanelGeos.push(box(1.8, 0.9, dN * 0.52, nxG + sg * 0.7, hN - 0.55, zN - dN * 0.16));
  }

  // 3. Twin Asymmetric Courtyard Connectors flanking Open Central Court (X[214.0..235.5], Z[-111.4..-95.7])
  const gapD = sBack - (zN + dN / 2); // 15.7m
  const gapZ = (sBack + zN + dN / 2) / 2; // -103.55
  const connectors: Array<{ cxc: number; wc: number; y1: number; tag: string }> = [
    { cxc: 207.75, wc: 12.5, y1: 9.0, tag: '弘毅楼西连廊柱' },  // West 2F connector X[201.5..214.0]
    { cxc: 240.15, wc: 9.3, y1: 13.4, tag: '弘毅楼东连廊柱' },  // East 3F connector X[235.5..244.8]
  ];
  for (const conn of connectors) {
    const brY0 = 4.4;
    const brY1 = conn.y1;
    whitePanelGeos.push(box(conn.wc, 0.55, gapD + 0.6, conn.cxc, brY0 + 0.275, gapZ));
    whitePanelGeos.push(box(conn.wc, 0.65, gapD + 0.6, conn.cxc, brY1 - 0.325, gapZ));
    addParapetRoof(conn.cxc, gapZ, conn.wc, gapD + 0.6, brY1, { parapet: whitePanelGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.56, parapetT: 0.36, overhang: 0.08 });
    for (const side of ['W', 'E'] as const) {
      const sg = side === 'E' ? 1 : -1;
      buildRecessedWindowWall(
        {
          cx: conn.cxc + sg * (conn.wc / 2),
          cz: gapZ,
          normal: side,
          spanW: gapD - 0.8,
          y0: brY0 + 0.55,
          y1: brY1 - 0.65,
          bays: 8,
          recess: 0.25,
          mullionW: 0.1,
        },
        { glass: glowGlassGeos, mullion: mullionGeos }
      );
    }
    for (const px of [-conn.wc / 2 + 0.85, conn.wc / 2 - 0.85]) {
      for (const pz of [-gapD * 0.24, gapD * 0.24]) {
        concreteGeos.push(box(0.85, brY0 + 0.1, 0.85, conn.cxc + px, (brY0 + 0.1) / 2, gapZ + pz));
        ctx.collide.addAABB(conn.cxc + px - 0.45, conn.cxc + px + 0.45, gapZ + pz - 0.45, gapZ + pz + 0.45, brY0, conn.tag);
      }
    }
  }

  // Central courtyard paving (E-W pass-through walkway) & North/South Plazas
  plazaGeos.push(box(wS + 14, 0.12, gapD + 2, cx, 0.06, gapZ)); // E–W pass-through court
  plazaGeos.push(box(wS + 12, 0.14, 21, cx, 0.07, sFront + 10.5)); // South plaza to road
  plazaGeos.push(box(wN + 10, 0.14, 14, nCx, 0.07, nFace - 7)); // North plaza to perimeter road
  // Flanking stone-curbed low lawn beds + decorative shrubs at South approach
  for (const sx of [-18, 18]) {
    stoneGeos.push(box(14.8, 0.22, 6.8, cx + sx, 0.14, sFront + 11.5));
    hedgeGeos.push(box(14.0, 0.24, 6.0, cx + sx, 0.16, sFront + 11.5));
    for (let k = -2; k <= 2; k++) {
      const sp = new THREE.SphereGeometry(0.62, 7, 5);
      sp.scale(1.15, 0.62, 1.15);
      sp.translate(cx + sx + k * 2.6, 0.55, sFront + 11.5);
      hedgeGeos.push(sp);
    }
  }

  // 4. NE Corner Underground Parking Garage Ramp & Translucent Glass Canopy (0_0 exact X[269..277], Z[-142..-124], descending N->S)
  const gx0 = 273.0;
  const gzN = -142.0;
  const gzS = -124.0;
  const gLen = gzS - gzN; // 18.0m
  const gzMid = (gzN + gzS) * 0.5; // -133.0
  // Approach asphalt driveway connecting North Ring Road (Z=-176, south edge -169.5) flush to ramp mouth (-142.0)
  const gDriveTex = canvasTex(256, 512, (g2) => {
    g2.fillStyle = '#383d45';
    g2.fillRect(0, 0, 256, 512);
    g2.fillStyle = '#c8c4b8';
    g2.fillRect(10, 0, 8, 512);
    g2.fillRect(238, 0, 8, 512);
    g2.fillStyle = '#e5b832';
    g2.fillRect(122, 0, 5, 512);
    g2.fillRect(130, 0, 5, 512);
    g2.fillStyle = 'rgba(242,245,248,0.88)';
    for (const ay of [165, 390]) {
      // West lane heading South (into garage, toward +Z = canvas bottom)
      g2.beginPath();
      g2.moveTo(64, ay + 54); g2.lineTo(42, ay + 14); g2.lineTo(56, ay + 14);
      g2.lineTo(56, ay - 36); g2.lineTo(72, ay - 36); g2.lineTo(72, ay + 14);
      g2.lineTo(86, ay + 14); g2.closePath(); g2.fill();
      // East lane heading North (out of garage, toward -Z = canvas top)
      g2.beginPath();
      g2.moveTo(192, ay - 54); g2.lineTo(170, ay - 14); g2.lineTo(184, ay - 14);
      g2.lineTo(184, ay + 36); g2.lineTo(200, ay + 36); g2.lineTo(200, ay - 14);
      g2.lineTo(214, ay - 14); g2.closePath(); g2.fill();
    }
  });
  gDriveTex.colorSpace = THREE.SRGBColorSpace;
  const gDriveMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ map: gDriveTex, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    { preset: 'paver', tierGroup: 'core', worldScale: 0.42, normalStrength: 0.30, roughStrength: 0.22, albedoStrength: 0.10 }
  );
  const gDrive = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 28.0), gDriveMat);
  gDrive.rotation.x = -Math.PI / 2;
  gDrive.position.set(gx0, 0.21, -156.0);
  gDrive.receiveShadow = true;
  group.add(gDrive);

  // Sloped sunken concrete ramp inside paveShape hole (N +0.14 -> S -1.26)
  const rampSlopeAng = Math.atan2(1.4, gLen - 0.8);
  const rampGeo = new THREE.PlaneGeometry(6.8, gLen);
  rampGeo.rotateX(-Math.PI / 2 + rampSlopeAng);
  rampGeo.translate(gx0, -0.56, gzMid);
  const rampMesh = new THREE.Mesh(rampGeo, gDriveMat);
  rampMesh.receiveShadow = true;
  group.add(rampMesh);

  // Flanking concrete retaining walls & dark south tunnel mouth
  slateGeos.push(box(0.55, 2.25, gLen + 0.6, 269.18, -0.1, gzMid));
  slateGeos.push(box(0.55, 2.25, gLen + 0.6, 276.82, -0.1, gzMid));
  stoneGeos.push(box(0.68, 0.22, gLen + 0.8, 269.18, 1.05, gzMid));
  stoneGeos.push(box(0.68, 0.22, gLen + 0.8, 276.82, 1.05, gzMid));
  slateGeos.push(box(8.1, 3.6, 1.4, gx0, 0.55, gzS - 0.4));
  darkGlassGeos.push(box(6.6, 2.9, 0.28, gx0, 0.35, gzS - 1.15));

  // 5 transverse steel portal ribs + slender side columns sloping canopy y=2.6 (N) -> 3.2 (S)
  for (let i = 0; i < 5; i++) {
    const rz = gzN + i * 4.5;
    const ry = 2.6 + (i / 4) * 0.6;
    copingGeos.push(box(0.22, ry - 0.95, 0.22, 269.18, 0.95 + (ry - 0.95) * 0.5, rz));
    copingGeos.push(box(0.22, ry - 0.95, 0.22, 276.82, 0.95 + (ry - 0.95) * 0.5, rz));
    copingGeos.push(box(8.1, 0.22, 0.24, gx0, ry, rz));
  }
  const railAng = -Math.atan2(0.6, gLen);
  copingGeos.push(box(0.22, 0.2, gLen + 0.6).rotateX(railAng).translate(269.18, 2.95, gzMid));
  copingGeos.push(box(0.22, 0.2, gLen + 0.6).rotateX(railAng).translate(276.82, 2.95, gzMid));
  const canGlassGeo = box(8.3, 0.08, gLen + 0.8);
  canGlassGeo.rotateX(-Math.atan2(0.6, gLen));
  canGlassGeo.translate(gx0, 2.98, gzMid);
  const canGlassMesh = new THREE.Mesh(
    canGlassGeo,
    new THREE.MeshStandardMaterial({
      color: 0x7da7c4,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.42,
      envMapIntensity: 0.62,
      side: THREE.DoubleSide,
    })
  );
  canGlassMesh.receiveShadow = true;
  group.add(canGlassMesh);

  // Blue P 地下车库 sign facing North (-Z) on portal header
  const pSignMat = new THREE.MeshStandardMaterial({ map: createGarageSignTex(), roughness: 0.45 });
  const pSign = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, 0.18), pSignMat);
  pSign.position.set(gx0, 3.35, gzN - 0.15);
  group.add(pSign);
  ctx.collide.addAABB(268.8, 269.5, gzN, gzS, 3.4, '弘毅东北车库西墙');
  ctx.collide.addAABB(276.5, 277.2, gzN, gzS, 3.4, '弘毅东北车库东墙');
  ctx.collide.addAABB(268.8, 277.2, gzS - 1.2, gzS + 0.6, 3.4, '弘毅东北车库南墙');

  // NW parking guard kiosk (0_0 exact X[198.0..206.5], Z[-148.0..-144.5], h=3.4m) + plinth, door frame & rooftop AC unit
  whitePanelGeos.push(box(8.5, 3.4, 3.5, 202.25, 1.7, -146.25));
  stoneGeos.push(box(8.7, 0.28, 3.7, 202.25, 0.14, -146.25));
  copingGeos.push(box(8.9, 0.22, 3.9, 202.25, 3.51, -146.25));
  darkGlassGeos.push(box(6.6, 1.35, 0.24, 202.25, 1.9, -148.02));
  darkGlassGeos.push(box(6.6, 1.35, 0.24, 202.25, 1.9, -144.48));
  mullionGeos.push(box(6.8, 0.1, 0.28, 202.25, 1.22, -148.02));
  mullionGeos.push(box(6.8, 0.1, 0.28, 202.25, 1.22, -144.48));
  mullionGeos.push(box(0.20, 2.25, 1.1, 206.54, 1.18, -146.25));
  slateGeos.push(box(0.92, 0.68, 0.44, 199.4, 3.96, -145.6));
  copingGeos.push(box(0.98, 0.08, 0.5, 199.4, 4.32, -145.6));
  ctx.collide.addAABB(198.0, 206.5, -148.0, -144.5, 3.4, '弘毅楼西北岗亭');

  // Merge static batches cleanly
  addMergedMesh(group, whitePanelGeos, P.whitePanel, true);
  addMergedMesh(group, concreteGeos, P.whiteConcrete, true);
  addMergedMesh(group, stoneGeos, P.lightGranite, true);
  addMergedMesh(group, slateGeos, P.slateGrey, true);
  addMergedMesh(group, darkGlassGeos, P.darkGlass, false);
  addMergedMesh(group, glowGlassGeos, P.nightWindowGlass, false);
  addMergedMesh(group, mullionGeos, P.mullion, false);
  addMergedMesh(group, plazaGeos, P.plazaStone, false);
  addMergedMesh(group, hedgeGeos, P.hedgeGreen, true);
  addMergedMesh(group, copingGeos, P.metalCoping, true);
  addMergedMesh(group, roofGeos, P.roofMembrane, false);
  group.add(buildContactAOApron(wS + 4, dS + 4, 1.2, cx, zS, P.aoSkirt, 0.035));
  group.add(buildContactAOApron(wN + 4, dN + 4, 1.0, cx, zN, P.aoSkirt, 0.035));

  // Collision boxes ONLY for wings so E–W central courtyard is walkable!
  ctx.collide.addAABB(sWest, sEast, sBack, sFront, hS, b.name);
  ctx.collide.addAABB(nCx - wN / 2, nCx + wN / 2, zN - dN / 2, zN + dN / 2, hN, `${b.name}北翼`);
  ctx.collide.addAABB(cx - 10.0, cx - 8.0, sFront - 0.2, sFront + 4.55, 4.6, '弘毅雨棚柱');
  ctx.collide.addAABB(cx + 8.0, cx + 10.0, sFront - 0.2, sFront + 4.55, 4.6, '弘毅雨棚柱');

  registerBuilding(
    ctx,
    group,
    mainBody,
    {
      name: b.name,
      tag: '4F+3F · 行政综合枢纽',
      desc: '行政办公与会议中心，屋顶设校旨标语。',
    },
    b.x,
    b.z,
    wS,
    b.d || 63.1,
    hS,
    hS + 4.5,
    true
  );

  // Clean decorative facade band reference
  void M;
}
