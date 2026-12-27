import * as THREE from 'three';

export interface TargaRoadsterBuild {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  headlightsMat: THREE.MeshBasicMaterial;
}

/**
 * Loads the hand-sculpted red convertible Targa roadster from mediastorm-campus (MIT)
 * with curved glass windshield, tan leather seats, steering wheel, recessed dual-ring
 * projector headlights, vents, louvers, and multi-spoke rims + rotors.
 * Normalized so its nose points toward -Z (matching campus driving controls).
 */
export async function buildMediastormTargaRoadster(plateTex: THREE.Texture): Promise<TargaRoadsterBuild> {
  const [bodyMod, cabMod, lampsMod, wheelsMod, kitMod] = await Promise.all([
    import('./mediastorm/targa-body.js' as string),
    import('./mediastorm/targa-cab.js' as string),
    import('./mediastorm/targa-lamps.js' as string),
    import('./mediastorm/targa-wheels.js' as string),
    import('./mediastorm/targa-kit.js' as string),
  ]);

  const g = new kitMod.Sheet();
  const glass = new kitMod.Sheet();
  const on = new kitMod.Sheet();

  // Stub minimal `b` batch interface for targaWheels (we skip showroom shadow quads since outdoor sun casts real shadows!)
  const stubBatch = {
    mesh: () => null,
    add: () => {},
    shade: () => {},
  };

  bodyMod.shellParts(g);
  lampsMod.badges(g, glass, on);
  wheelsMod.targaWheels(g, stubBatch);
  cabMod.targaCab(g, glass);

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  // Inner model oriented with nose +Z inside mediastorm -> rotate Y by PI so nose faces -Z (controls.ts forward!)
  const bodyWrap = new THREE.Group();
  bodyWrap.rotation.y = Math.PI;
  // Slight scale match (1.06x) so roadster feels commanding on wide Xinjiang avenues
  bodyWrap.scale.setScalar(1.06);

  const bodyMat = kitMod.createOutdoorTargaMaterial(false);
  bodyMat.shadowSide = THREE.DoubleSide;
  const glassMat = kitMod.createOutdoorTargaMaterial(true);
  const onMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  onMat.color.setScalar(1.35);

  if (g.size > 0) {
    const bodyMesh = new THREE.Mesh(g.geometry(), bodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyWrap.add(bodyMesh);
  }
  if (glass.size > 0) {
    const glassMesh = new THREE.Mesh(glass.geometry(), glassMat);
    glassMesh.castShadow = false;
    glassMesh.receiveShadow = true;
    bodyWrap.add(glassMesh);
  }
  if (on.size > 0) {
    const litMesh = new THREE.Mesh(on.geometry(), onMat);
    bodyWrap.add(litMesh);
  }

  // Crisp green EV license plates mounted front & rear (`新R·D02502`), matte tone-mapped so bloom never blows out text
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.08 });
  const plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.13), plateMat);
  plateR.position.set(0, 0.498, -1.988);
  plateR.rotation.y = Math.PI;
  const plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.13), plateMat);
  plateF.position.set(0, 0.34, 1.948);
  bodyWrap.add(plateR, plateF);

  // Soft feathered elliptical under-car & 4-wheel grounded AO contact shadow pads
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 128;
  aoCanvas.height = 256;
  const ag = aoCanvas.getContext('2d')!;
  const grad = ag.createRadialGradient(64, 128, 12, 64, 128, 108);
  grad.addColorStop(0, 'rgba(2, 4, 8, 0.62)');
  grad.addColorStop(0.56, 'rgba(2, 4, 8, 0.30)');
  grad.addColorStop(1, 'rgba(2, 4, 8, 0)');
  ag.fillStyle = grad;
  ag.fillRect(0, 0, 128, 256);
  const aoTex = new THREE.CanvasTexture(aoCanvas);
  const aoMat = new THREE.MeshBasicMaterial({
    map: aoTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const aoPad = new THREE.Mesh(new THREE.PlaneGeometry(2.12, 4.45).rotateX(-Math.PI / 2), aoMat);
  aoPad.position.set(0, 0.048, 0);
  const wheelPadGeo = new THREE.PlaneGeometry(0.52, 0.88).rotateX(-Math.PI / 2);
  const wheelPads = new THREE.Group();
  for (const [wx, wz] of [[-0.78, 1.18], [0.78, 1.18], [-0.79, -1.32], [0.79, -1.32]] as const) {
    const wp = new THREE.Mesh(wheelPadGeo, aoMat);
    wp.position.set(wx, 0.052, wz);
    wheelPads.add(wp);
  }
  bodyWrap.add(wheelPads);

  root.add(bodyWrap, aoPad);

  return { group: root, wheels: [], headlightsMat: onMat };
}
