import * as THREE from 'three';
import {
  buildSplineLoftHull,
  makeVehicleClearcoat,
  makeVehicleGlass,
} from '../engine/vehicleFinish';
import { mergeGeos } from '../world/buildings';
import { applyCastMaterialProps, loadMediastormCharacters, PLAYER_PRESETS } from '../world/xjutCast';
import {
  angleDelta,
  modeStatusLabel,
  MpAction,
  MpGender,
  MpMode,
  type MultiplayerHost,
  type PeerSnapshot,
} from './protocol';

const VEHICLE_TINTS = [0x3d6e9c, 0xc93b3b, 0x2f7d57, 0xd99b26, 0xe8edf2];
const COAT_TINTS = [0x2f5f8a, 0x3b7a62, 0x9c4d5b, 0x5c687a, 0x7b5e8f, 0xc27b4b, 0x2c4b6e, 0x4f7c4a];
const TELEPORT_SNAP_SQ = 15 * 15;
const LABEL_MAX_DIST_SQ = 160 * 160;
const LOW_TIER_CULL_SQ = 60 * 60;
const BUBBLE_TTL_MS = 5000;

interface SharedProxyGeos {
  carBody: THREE.BufferGeometry;
  carGlass: THREE.BufferGeometry;
  carTrim: THREE.BufferGeometry;
  carTire: THREE.BufferGeometry;
  carAlloy: THREE.BufferGeometry;
  carHeadlight: THREE.BufferGeometry;
  carTaillight: THREE.BufferGeometry;
  carShadowGeo: THREE.PlaneGeometry;
  carShadowTex: THREE.CanvasTexture;
  carShadowMat: THREE.MeshBasicMaterial;
  bikeFrame: THREE.BufferGeometry;
  bikeMetal: THREE.BufferGeometry;
  bikeDark: THREE.BufferGeometry;
  darkMat: THREE.MeshStandardMaterial;
  alloyMat: THREE.MeshStandardMaterial;
  bikeFrameMat: THREE.MeshPhysicalMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  lampMat: THREE.MeshBasicMaterial;
  tailLampMat: THREE.MeshBasicMaterial;
  wheelMat: THREE.MeshStandardMaterial;
}

function mkProxyBox(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

function mkProxyTube(a: [number, number, number], b: [number, number, number], r: number, segs = 6): THREE.BufferGeometry {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const cyl = new THREE.CylinderGeometry(r, r, len, segs);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  cyl.applyQuaternion(q);
  const mid = va.addScaledVector(dir, len * 0.5);
  cyl.translate(mid.x, mid.y, mid.z);
  return cyl;
}

interface RemotePeer {
  id: string;
  nick: string;
  g: number;
  m: number;
  a: number;
  v: number;
  // Target network state
  tx: number;
  ty: number;
  tz: number;
  tr: number;
  ts: number;
  // Smoothed display state
  x: number;
  y: number;
  z: number;
  r: number;
  s: number;
  idleT: number;
  gait: number;
  actionTimer: number;
  activeEvent: number;
  // Scene meshes
  group: THREE.Group;
  actor: any | null;
  actorGender: number;
  carGroup: THREE.Group;
  carBodyMat: THREE.MeshStandardMaterial;
  bikeGroup: THREE.Group;
  // DOM nameplate + bubble (strictly textContent, zero innerHTML)
  tagEl: HTMLDivElement;
  bubbleEl: HTMLSpanElement;
  nameEl: HTMLSpanElement;
  bubbleText: string;
  bubbleUntil: number;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class RemoteEntitiesManager {
  private host: MultiplayerHost;
  private root: THREE.Group | null = null;
  private labelLayer: HTMLDivElement | null = null;
  private shared: SharedProxyGeos | null = null;
  private peers = new Map<string, RemotePeer>();
  private castRt: Awaited<ReturnType<typeof loadMediastormCharacters>> | null = null;
  private castLoading = false;
  private projTmp = new THREE.Vector3();
  private frameCounter = 0;

  constructor(host: MultiplayerHost) {
    this.host = host;
  }

  private ensureRoot() {
    if (this.root) return;
    const g = new THREE.Group();
    g.name = 'multiplayer_remote_root';
    this.host.scene.add(g);
    this.host.roadHideList?.push(g);
    this.root = g;

    const layer = document.createElement('div');
    layer.className = 'mp-label-layer';
    layer.setAttribute('aria-hidden', 'true');
    this.host.hudRoot.appendChild(layer);
    this.labelLayer = layer;

    // Sculpted low-poly sedan hull (-Z forward matching remoteEntities yaw + lamp positions)
    const carBodyHull = buildSplineLoftHull(
      [
        { z: -2.26, yBot: 0.25, yBelt: 0.56, yTop: 0.66, wBot: 0.74, wBelt: 0.83, wTop: 0.72 },
        { z: -1.78, yBot: 0.22, yBelt: 0.76, yTop: 0.84, wBot: 0.88, wBelt: 0.94, wTop: 0.85 },
        { z: -1.12, yBot: 0.21, yBelt: 0.87, yTop: 0.93, wBot: 0.91, wBelt: 0.96, wTop: 0.87 },
        { z: 0.05,  yBot: 0.21, yBelt: 0.89, yTop: 0.94, wBot: 0.91, wBelt: 0.96, wTop: 0.88 },
        { z: 1.32,  yBot: 0.22, yBelt: 0.91, yTop: 0.97, wBot: 0.91, wBelt: 0.96, wTop: 0.85 },
        { z: 2.02,  yBot: 0.27, yBelt: 0.85, yTop: 0.93, wBot: 0.85, wBelt: 0.90, wTop: 0.79 },
        { z: 2.26,  yBot: 0.33, yBelt: 0.75, yTop: 0.84, wBot: 0.77, wBelt: 0.83, wTop: 0.71 },
      ],
      12
    );
    const carBody = mergeGeos([
      carBodyHull,
      mkProxyBox(1.24, 0.045, 0.90, 0, 1.355, 0.02),
      mkProxyBox(1.44, 0.04, 0.12, 0, 0.93, 2.13),
      mkProxyBox(0.20, 0.095, 0.14, -0.96, 0.95, -0.72),
      mkProxyBox(0.20, 0.095, 0.14, 0.96, 0.95, -0.72),
    ]);
    const carGlass = buildSplineLoftHull(
      [
        { z: -1.14, yBot: 0.90, yBelt: 0.94, yTop: 0.97, wBot: 0.80, wBelt: 0.78, wTop: 0.72 },
        { z: -0.44, yBot: 0.92, yBelt: 1.15, yTop: 1.35, wBot: 0.82, wBelt: 0.76, wTop: 0.65 },
        { z: 0.44,  yBot: 0.92, yBelt: 1.15, yTop: 1.35, wBot: 0.82, wBelt: 0.76, wTop: 0.64 },
        { z: 1.24,  yBot: 0.93, yBelt: 1.05, yTop: 1.12, wBot: 0.79, wBelt: 0.73, wTop: 0.63 },
        { z: 1.60,  yBot: 0.93, yBelt: 0.96, yTop: 0.98, wBot: 0.75, wBelt: 0.71, wTop: 0.65 },
      ],
      10
    );
    const carTrim = mergeGeos([
      mkProxyBox(1.80, 0.11, 3.74, 0, 0.25, 0),
      mkProxyBox(1.26, 0.14, 0.07, 0, 0.44, -2.255),
      mkProxyBox(1.48, 0.13, 0.08, 0, 0.34, 2.25),
      mkProxyBox(1.62, 0.10, 0.05, 0, 0.78, 2.26),
      mkProxyBox(0.14, 0.04, 0.06, -0.86, 0.92, -0.72),
      mkProxyBox(0.14, 0.04, 0.06, 0.86, 0.92, -0.72),
      mkProxyBox(0.03, 0.36, 0.08, -0.78, 1.16, 0.05),
      mkProxyBox(0.03, 0.36, 0.08, 0.78, 1.16, 0.05),
    ]);
    const wheelPositions: Array<[number, number]> = [
      [-0.86, -1.32],
      [0.86, -1.32],
      [-0.86, 1.32],
      [0.86, 1.32],
    ];
    const tireGeos: THREE.BufferGeometry[] = [];
    const alloyGeos: THREE.BufferGeometry[] = [];
    for (const [wx, wz] of wheelPositions) {
      const side = wx < 0 ? -1 : 1;
      tireGeos.push(new THREE.CylinderGeometry(0.33, 0.33, 0.23, 12).rotateZ(Math.PI / 2).translate(wx, 0.33, wz));
      alloyGeos.push(
        new THREE.TorusGeometry(0.20, 0.022, 5, 12).rotateY(Math.PI / 2).translate(wx + side * 0.105, 0.33, wz),
        new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8).rotateZ(Math.PI / 2).translate(wx, 0.33, wz)
      );
      for (let sp = 0; sp < 5; sp++) {
        const sb = new THREE.BoxGeometry(0.028, 0.38, 0.036);
        sb.rotateX((sp / 5) * Math.PI);
        sb.translate(wx + side * 0.10, 0.33, wz);
        alloyGeos.push(sb);
      }
    }
    const carTire = mergeGeos(tireGeos);
    const carAlloy = mergeGeos(alloyGeos);
    const carHeadlight = mergeGeos([
      mkProxyBox(0.38, 0.075, 0.06, -0.58, 0.61, -2.265),
      mkProxyBox(0.38, 0.075, 0.06, 0.58, 0.61, -2.265),
    ]);
    const carTaillight = mergeGeos([
      mkProxyBox(0.36, 0.065, 0.05, -0.58, 0.78, 2.288),
      mkProxyBox(0.68, 0.042, 0.05, 0, 0.78, 2.288),
      mkProxyBox(0.36, 0.065, 0.05, 0.58, 0.78, 2.288),
    ]);

    // Feathered elliptical contact AO pad matching targaAdapter.ts
    const carShadowGeo = new THREE.PlaneGeometry(2.26, 4.92);
    carShadowGeo.rotateX(-Math.PI / 2);
    const sCanvas = document.createElement('canvas');
    sCanvas.width = 128;
    sCanvas.height = 256;
    const sg = sCanvas.getContext('2d')!;
    const grad = sg.createRadialGradient(64, 128, 12, 64, 128, 108);
    grad.addColorStop(0, 'rgba(2, 4, 8, 0.62)');
    grad.addColorStop(0.56, 'rgba(2, 4, 8, 0.30)');
    grad.addColorStop(1, 'rgba(2, 4, 8, 0)');
    sg.fillStyle = grad;
    sg.fillRect(0, 0, 128, 256);
    const carShadowTex = new THREE.CanvasTexture(sCanvas);
    const carShadowMat = new THREE.MeshBasicMaterial({
      map: carShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    // Multi-part commuter proxy bike (merged into 3 materials: frame, metal/rim, dark rubber/saddle)
    const bikeFrame = mergeGeos([
      mkProxyTube([0, 0.74, -0.32], [0, 0.69, 0.20], 0.022), // top tube
      mkProxyTube([0, 0.62, -0.35], [0, 0.29, 0.08], 0.024), // down tube
      mkProxyTube([0, 0.29, 0.08], [0, 0.72, 0.22], 0.024),  // seat tube
      mkProxyTube([0, 0.60, -0.36], [0, 0.78, -0.30], 0.026), // head tube
      mkProxyTube([-0.032, 0.29, 0.08], [-0.052, 0.31, 0.50], 0.015), // chainstays
      mkProxyTube([0.032, 0.29, 0.08], [0.052, 0.31, 0.50], 0.015),
      mkProxyTube([-0.026, 0.69, 0.20], [-0.052, 0.31, 0.50], 0.014), // seatstays
      mkProxyTube([0.026, 0.69, 0.20], [0.052, 0.31, 0.50], 0.014),
      new THREE.TorusGeometry(0.325, 0.022, 4, 10, Math.PI * 0.85).rotateY(Math.PI / 2).rotateX(-0.08).translate(0, 0.31, 0.50),
      new THREE.TorusGeometry(0.325, 0.022, 4, 10, Math.PI * 0.85).rotateY(Math.PI / 2).rotateX(-0.08).translate(0, 0.31, -0.50),
    ]);
    const bikeMetalGeos: THREE.BufferGeometry[] = [
      mkProxyTube([-0.04, 0.60, -0.36], [-0.048, 0.31, -0.50], 0.016), // fork blades
      mkProxyTube([0.04, 0.60, -0.36], [0.048, 0.31, -0.50], 0.016),
      mkProxyTube([0, 0.78, -0.30], [0, 0.94, -0.32], 0.018), // stem
      mkProxyTube([0, 0.94, -0.32], [-0.20, 0.95, -0.28], 0.015), // swept bars
      mkProxyTube([0, 0.94, -0.32], [0.20, 0.95, -0.28], 0.015),
      mkProxyTube([0, 0.72, 0.22], [0, 0.86, 0.26], 0.016), // seatpost
      mkProxyTube([-0.04, 0.29, 0.08], [-0.15, 0.02, 0.14], 0.010), // kickstand
    ];
    for (const wz of [-0.50, 0.50]) {
      bikeMetalGeos.push(
        new THREE.TorusGeometry(0.265, 0.013, 5, 12).rotateY(Math.PI / 2).translate(0, 0.31, wz),
        new THREE.CylinderGeometry(0.028, 0.028, 0.10, 6).rotateZ(Math.PI / 2).translate(0, 0.31, wz)
      );
      for (let sp = 0; sp < 3; sp++) {
        bikeMetalGeos.push(new THREE.BoxGeometry(0.009, 0.52, 0.009).rotateX((sp / 3) * Math.PI).translate(0, 0.31, wz));
      }
    }
    const bikeMetal = mergeGeos(bikeMetalGeos);
    const bikeDark = mergeGeos([
      new THREE.TorusGeometry(0.295, 0.028, 6, 12).rotateY(Math.PI / 2).translate(0, 0.31, -0.50),
      new THREE.TorusGeometry(0.295, 0.028, 6, 12).rotateY(Math.PI / 2).translate(0, 0.31, 0.50),
      mkProxyTube([-0.20, 0.95, -0.28], [-0.28, 0.94, -0.24], 0.020), // grips
      mkProxyTube([0.20, 0.95, -0.28], [0.28, 0.94, -0.24], 0.020),
      // Contoured saddle (wider back + narrow nose)
      mkProxyBox(0.14, 0.05, 0.14, 0, 0.87, 0.30),
      mkProxyBox(0.075, 0.045, 0.14, 0, 0.875, 0.19, 0.06),
    ]);

    this.shared = {
      carBody,
      carGlass,
      carTrim,
      carTire,
      carAlloy,
      carHeadlight,
      carTaillight,
      carShadowGeo,
      carShadowTex,
      carShadowMat,
      bikeFrame,
      bikeMetal,
      bikeDark,
      darkMat: new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.48, metalness: 0.38 }),
      alloyMat: new THREE.MeshStandardMaterial({ color: 0xd4dce6, roughness: 0.22, metalness: 0.88 }),
      bikeFrameMat: makeVehicleClearcoat(0x2d7cc2, 0.22, 0.48, 0.02),
      glassMat: makeVehicleGlass(),
      lampMat: new THREE.MeshBasicMaterial({ color: 0xfff0c8 }),
      tailLampMat: new THREE.MeshBasicMaterial({ color: 0xe11d48 }),
      wheelMat: new THREE.MeshStandardMaterial({ color: 0x171a1f, roughness: 0.88 }),
    };

    if (!this.castRt && !this.castLoading) {
      this.castLoading = true;
      loadMediastormCharacters(this.host.qualityTier, this.host.isMobile)
        .then((rt) => {
          this.castRt = rt;
          this.castLoading = false;
          for (const peer of this.peers.values()) {
            this.attachActorIfReady(peer);
          }
        })
        .catch((err) => {
          this.castLoading = false;
          console.warn('[mp] character runtime load skipped:', err);
        });
    }
  }

  private buildProxyCar(tintHex: number): { group: THREE.Group; bodyMat: THREE.MeshStandardMaterial } {
    const s = this.shared!;
    const cg = new THREE.Group();
    cg.visible = false;
    const bodyMat = makeVehicleClearcoat(tintHex, 0.14, 0.48, 0.032);

    const body = new THREE.Mesh(s.carBody, bodyMat);
    const glass = new THREE.Mesh(s.carGlass, s.glassMat);
    const trim = new THREE.Mesh(s.carTrim, s.darkMat);
    const tire = new THREE.Mesh(s.carTire, s.wheelMat);
    const alloy = new THREE.Mesh(s.carAlloy, s.alloyMat);
    const lamp = new THREE.Mesh(s.carHeadlight, s.lampMat);
    const tailLamp = new THREE.Mesh(s.carTaillight, s.tailLampMat);
    const contactShadow = new THREE.Mesh(s.carShadowGeo, s.carShadowMat);
    contactShadow.position.set(0, 0.04, 0);

    cg.add(contactShadow, body, glass, trim, tire, alloy, lamp, tailLamp);
    cg.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    return { group: cg, bodyMat };
  }

  private buildProxyBike(): THREE.Group {
    const s = this.shared!;
    const bg = new THREE.Group();
    bg.visible = false;
    const frame = new THREE.Mesh(s.bikeFrame, s.bikeFrameMat);
    const metal = new THREE.Mesh(s.bikeMetal, s.alloyMat);
    const dark = new THREE.Mesh(s.bikeDark, s.wheelMat);
    bg.add(frame, metal, dark);
    bg.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    return bg;
  }

  private attachActorIfReady(peer: RemotePeer) {
    if (!this.castRt) return;
    if (peer.actor && peer.actorGender === peer.g) return;
    if (peer.actor) {
      peer.group.remove(peer.actor.group);
      peer.actor = null;
    }
    const gKey = peer.g === MpGender.Female ? 'female' : peer.g === MpGender.Athlete ? 'athlete' : 'male';
    const preset = PLAYER_PRESETS[gKey];
    const h = hashStr(peer.id);
    const actor = this.castRt.createActor({
      id: `mp_${peer.id}`,
      name: peer.nick,
      job: '校园访客',
      style: preset.style,
      coat: COAT_TINTS[h % COAT_TINTS.length],
      f: preset.f,
      cap: preset.cap,
      pony: preset.pony,
      hair: preset.hair,
      height: preset.height,
      seed: h % 12,
    });
    this.castRt.detailLevels(actor);
    applyCastMaterialProps(actor.group);
    actor.group.traverse((o: THREE.Object3D) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    actor.shadow.position.y = 0.048;
    peer.actor = actor;
    peer.actorGender = peer.g;
    peer.group.add(actor.group);
  }

  private updateTagText(peer: RemotePeer) {
    const icon = peer.m === MpMode.Drive ? '🚗 ' : peer.m === MpMode.Bike ? '🚲 ' : '';
    peer.nameEl.textContent = `${icon}${peer.nick}`;
  }

  upsert(snap: PeerSnapshot) {
    this.ensureRoot();
    let peer = this.peers.get(snap.id);
    if (!peer) {
      const group = new THREE.Group();
      group.name = `mp_peer_${snap.id}`;
      const car = this.buildProxyCar(VEHICLE_TINTS[snap.v % VEHICLE_TINTS.length]);
      const bike = this.buildProxyBike();
      group.add(car.group, bike);
      this.root!.add(group);

      const tagEl = document.createElement('div');
      tagEl.className = 'mp-peer-tag';
      tagEl.style.display = 'none';
      const bubbleEl = document.createElement('span');
      bubbleEl.className = 'mp-peer-bubble';
      bubbleEl.style.display = 'none';
      const nameEl = document.createElement('span');
      nameEl.className = 'mp-peer-name';
      tagEl.append(bubbleEl, nameEl);
      this.labelLayer!.appendChild(tagEl);

      peer = {
        id: snap.id,
        nick: snap.nick,
        g: snap.g,
        m: snap.m,
        a: snap.a,
        v: snap.v,
        tx: snap.x,
        ty: snap.y,
        tz: snap.z,
        tr: snap.r,
        ts: snap.s,
        x: snap.x,
        y: snap.y,
        z: snap.z,
        r: snap.r,
        s: snap.s,
        idleT: (hashStr(snap.id) % 100) * 0.06,
        gait: 0,
        actionTimer: 0,
        activeEvent: MpAction.Idle,
        group,
        actor: null,
        actorGender: -1,
        carGroup: car.group,
        carBodyMat: car.bodyMat,
        bikeGroup: bike,
        tagEl,
        bubbleEl,
        nameEl,
        bubbleText: '',
        bubbleUntil: 0,
      };
      this.peers.set(snap.id, peer);
      this.updateTagText(peer);
      this.attachActorIfReady(peer);
    } else {
      peer.nick = snap.nick;
      peer.m = snap.m;
      peer.a = snap.a;
      peer.v = snap.v;
      peer.tx = snap.x;
      peer.ty = snap.y;
      peer.tz = snap.z;
      peer.tr = snap.r;
      peer.ts = snap.s;
      if (snap.g !== peer.g) {
        peer.g = snap.g;
        this.attachActorIfReady(peer);
      }
      peer.carBodyMat.color.setHex(VEHICLE_TINTS[snap.v % VEHICLE_TINTS.length]);
      this.updateTagText(peer);
    }
  }

  applyState(id: string, x: number, y: number, z: number, r: number, s: number, m: number, a: number, g: number, v: number) {
    const peer = this.peers.get(id);
    if (!peer) return;
    const dx = x - peer.x;
    const dz = z - peer.z;
    if (dx * dx + dz * dz > TELEPORT_SNAP_SQ || (peer.m === MpMode.Orbit && m !== MpMode.Orbit)) {
      peer.x = x;
      peer.y = y;
      peer.z = z;
      peer.r = r;
    }
    peer.tx = x;
    peer.ty = y;
    peer.tz = z;
    peer.tr = r;
    peer.ts = s;
    peer.m = m;
    peer.a = a;
    if (v !== peer.v) {
      peer.v = v;
      peer.carBodyMat.color.setHex(VEHICLE_TINTS[v % VEHICLE_TINTS.length]);
    }
    if (g !== peer.g) {
      peer.g = g;
      this.attachActorIfReady(peer);
    }
    this.updateTagText(peer);
  }

  rename(id: string, nick: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.nick = nick;
    this.updateTagText(peer);
  }

  showBubble(id: string, text: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.bubbleText = text;
    peer.bubbleUntil = Date.now() + BUBBLE_TTL_MS;
    // Strictly plain textContent — zero HTML injection risk
    peer.bubbleEl.textContent = text;
    peer.bubbleEl.style.display = '';
  }

  triggerEvent(id: string, act: number) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.activeEvent = act;
    peer.actionTimer = act === MpAction.Wave ? 1.8 : 0.7;
  }

  remove(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.root?.remove(peer.group);
    peer.carBodyMat.dispose();
    peer.tagEl.remove();
    this.peers.delete(id);
  }

  getList(): Array<{ id: string; nick: string; m: number; modeLabel: string }> {
    return Array.from(this.peers.values()).map((p) => ({
      id: p.id,
      nick: p.nick,
      m: p.m,
      modeLabel: modeStatusLabel(p.m),
    }));
  }

  count(): number {
    return this.peers.size;
  }

  update(dt: number, _elapsed: number) {
    if (!this.root || this.peers.size === 0) return;
    const cam = this.host.camera;
    const isLowMobile = this.host.isMobile && this.host.qualityTier === 'low';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const now = Date.now();
    const posAlpha = 1 - Math.exp(-11 * dt);
    const yawAlpha = 1 - Math.exp(-12 * dt);
    const updateLabelsThisFrame = (++this.frameCounter & 1) === 0;

    for (const peer of this.peers.values()) {
      const isOrbit = peer.m === MpMode.Orbit;
      peer.idleT += dt;
      peer.x += (peer.tx - peer.x) * posAlpha;
      peer.y += (peer.ty - peer.y) * posAlpha;
      peer.z += (peer.tz - peer.z) * posAlpha;
      peer.r += angleDelta(peer.r, peer.tr) * yawAlpha;
      peer.s += (peer.ts - peer.s) * posAlpha;

      const cdx = peer.x - cam.position.x;
      const cdz = peer.z - cam.position.z;
      const distSq = cdx * cdx + cdz * cdz;
      const culled = isOrbit || (isLowMobile && distSq > LOW_TIER_CULL_SQ);

      peer.group.visible = !culled;
      if (!culled) {
        const isDrive = peer.m === MpMode.Drive;
        const isBike = peer.m === MpMode.Bike;
        const isSit = peer.m === MpMode.Sit;

        peer.group.position.set(peer.x, peer.y, peer.z);
        peer.group.rotation.set(0, peer.r + Math.PI, 0);

        peer.carGroup.visible = isDrive;
        peer.bikeGroup.visible = isBike;

        if (peer.actor) {
          peer.actor.group.visible = !isDrive;
          if (!isDrive) {
            peer.actor.group.position.set(0, isBike ? 0.80 : isSit ? -0.22 : 0, isBike ? 0.14 : 0);
            const spd = isSit ? 0 : peer.s;
            if (spd > 0.15) {
              const radPerM = spd > 3.8 ? 3.87 : 4.74;
              peer.gait += spd * dt * radPerM;
            }
            peer.actor.pose(peer.idleT, peer.gait, spd, 0, 0, {
              handsFree: true,
              air: peer.a === MpAction.Jump ? 1 : 0,
              sit: isBike || isSit ? 1 : 0,
              lookDown: 0,
            });
            peer.actor.shadow.visible = !isBike && peer.a !== MpAction.Jump;
            if (peer.actionTimer > 0) {
              peer.actionTimer = Math.max(0, peer.actionTimer - dt);
              const armR = peer.actor.b?.arm1;
              if (armR && peer.activeEvent === MpAction.Wave) {
                armR.rotation.z = 2.15 + Math.sin(peer.idleT * 10) * 0.25;
                armR.rotation.x = -0.3;
              } else if (armR && peer.activeEvent === MpAction.Shoot) {
                armR.rotation.x = -2.1;
              } else if (peer.actor.b?.hip1 && peer.activeEvent === MpAction.Kick) {
                peer.actor.b.hip1.rotation.x = -0.85;
              }
            }
          }
        }
      }

      // Expired chat bubble cleanup
      if (peer.bubbleText && now > peer.bubbleUntil) {
        peer.bubbleText = '';
        peer.bubbleEl.textContent = '';
        peer.bubbleEl.style.display = 'none';
      }

      if (updateLabelsThisFrame) {
        if (culled || distSq > LABEL_MAX_DIST_SQ) {
          peer.tagEl.style.display = 'none';
        } else {
          const headY = peer.y + (peer.m === MpMode.Drive ? 2.1 : peer.m === MpMode.Bike ? 2.35 : 2.15);
          this.projTmp.set(peer.x, headY, peer.z).project(cam);
          if (this.projTmp.z > 1 || this.projTmp.z < -1) {
            peer.tagEl.style.display = 'none';
          } else {
            const sx = (this.projTmp.x * 0.5 + 0.5) * vw;
            const sy = (-this.projTmp.y * 0.5 + 0.5) * vh;
            if (sx < -60 || sx > vw + 60 || sy < -40 || sy > vh + 40) {
              peer.tagEl.style.display = 'none';
            } else {
              peer.tagEl.style.display = '';
              peer.tagEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            }
          }
        }
      }
    }
  }

  getDebugInfo() {
    const out: Array<{
      id: string;
      nick: string;
      m: number;
      modeLabel: string;
      x: number;
      y: number;
      z: number;
      avatarVisible: boolean;
      vehicleVisible: boolean;
      bikeVisible: boolean;
      castShadowAny: boolean;
      inRoadHideList: boolean;
      bubbleText: string;
    }> = [];
    const inHide = Boolean(this.root && this.host.roadHideList?.includes(this.root));
    for (const p of this.peers.values()) {
      let castShadowAny = false;
      p.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.castShadow) castShadowAny = true;
      });
      out.push({
        id: p.id,
        nick: p.nick,
        m: p.m,
        modeLabel: modeStatusLabel(p.m),
        x: +p.x.toFixed(2),
        y: +p.y.toFixed(2),
        z: +p.z.toFixed(2),
        avatarVisible: Boolean(p.group.visible && p.actor && p.actor.group.visible),
        vehicleVisible: Boolean(p.group.visible && p.carGroup.visible),
        bikeVisible: Boolean(p.group.visible && p.bikeGroup.visible),
        castShadowAny,
        inRoadHideList: inHide,
        bubbleText: p.bubbleText,
      });
    }
    return { hasRoot: Boolean(this.root), peers: out };
  }

  clearAll() {
    for (const id of Array.from(this.peers.keys())) {
      this.remove(id);
    }
    if (this.root) {
      this.host.scene.remove(this.root);
      if (this.host.roadHideList) {
        const idx = this.host.roadHideList.indexOf(this.root);
        if (idx >= 0) this.host.roadHideList.splice(idx, 1);
      }
      this.root = null;
    }
    if (this.labelLayer) {
      this.labelLayer.remove();
      this.labelLayer = null;
    }
    if (this.shared) {
      this.shared.carBody.dispose();
      this.shared.carGlass.dispose();
      this.shared.carTrim.dispose();
      this.shared.carTire.dispose();
      this.shared.carAlloy.dispose();
      this.shared.carHeadlight.dispose();
      this.shared.carTaillight.dispose();
      this.shared.carShadowGeo.dispose();
      this.shared.carShadowMat.dispose();
      this.shared.carShadowTex.dispose();
      this.shared.bikeFrame.dispose();
      this.shared.bikeMetal.dispose();
      this.shared.bikeDark.dispose();
      this.shared.darkMat.dispose();
      this.shared.alloyMat.dispose();
      this.shared.bikeFrameMat.dispose();
      this.shared.glassMat.dispose();
      this.shared.lampMat.dispose();
      this.shared.tailLampMat.dispose();
      this.shared.wheelMat.dispose();
      this.shared = null;
    }
  }

  dispose() {
    this.clearAll();
  }
}
