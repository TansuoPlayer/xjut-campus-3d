import type * as THREE from 'three';

export interface XjutCastMember {
  id: string;
  name: string;
  job: string;
  style: number;
  coat: number;
  f: boolean;
  glasses?: boolean;
  cap?: boolean;
  pony?: boolean;
  hair?: number;
  height: number;
  seed: number;
  skinHex: number;
  hairHex: number;
  pantsHex: number;
}

/**
 * 18 distinct XJUT students & teachers mapped to mediastorm seamless single-mesh rigs.
 * Each pedestrian is permanently locked to one castId at spawn -> ZERO skin/gender/clothes swaps on approach!
 */
export const XJUT_CAST: XjutCastMember[] = [
  { id: 's01', name: '阿依努尔', job: '测绘工程', style: 6, coat: 0x3f5e7d, f: true, glasses: true, height: 1.66, seed: 1, skinHex: 0xefbe9b, hairHex: 0x262423, pantsHex: 0x384452 },
  { id: 's02', name: '张明轩', job: '计算机', style: 1, coat: 0x2b3e58, f: false, glasses: false, height: 1.79, seed: 2, skinHex: 0xdea27e, hairHex: 0x2b2727, pantsHex: 0x303133 },
  { id: 's03', name: '热依拉', job: '土木工程', style: 5, coat: 0x9c555f, f: true, pony: true, height: 1.64, seed: 3, skinHex: 0xcb9678, hairHex: 0x1e1d1c, pantsHex: 0x343d48 },
  { id: 's04', name: '李宇航', job: '新能源', style: 2, coat: 0x345b52, f: false, cap: true, height: 1.77, seed: 4, skinHex: 0xe0a882, hairHex: 0x3e2e24, pantsHex: 0x454a52 },
  { id: 's05', name: '林知意', job: '材料化学', style: 7, coat: 0xd9cbb4, f: true, height: 1.63, seed: 5, skinHex: 0xebb69a, hairHex: 0x3e302c, pantsHex: 0x495669 },
  { id: 's06', name: '陈思远', job: '机电工程', style: 4, coat: 0x4b5c73, f: false, height: 1.76, seed: 6, skinHex: 0xebb592, hairHex: 0x231d1d, pantsHex: 0x303438 },
  { id: 's07', name: '古丽米热', job: '矿业工程', style: 0, coat: 0x736270, f: true, glasses: true, height: 1.67, seed: 7, skinHex: 0xedbe9c, hairHex: 0x342422, pantsHex: 0x383439 },
  { id: 's08', name: '王博文', job: '信息工程', style: 3, coat: 0x5c6452, f: false, glasses: true, height: 1.74, seed: 8, skinHex: 0xcf9978, hairHex: 0x38373a, pantsHex: 0x4b463d },
  { id: 's09', name: '苏菲娅', job: '经济管理', style: 6, coat: 0x526e82, f: true, pony: true, height: 1.65, seed: 9, skinHex: 0xe8ae8f, hairHex: 0x272322, pantsHex: 0x343d48 },
  { id: 's10', name: '艾克拜尔', job: '自动化', style: 1, coat: 0x3b444f, f: false, height: 1.81, seed: 10, skinHex: 0xe0ac91, hairHex: 0x30282a, pantsHex: 0x303133 },
  { id: 's11', name: '周佳怡', job: '建筑学', style: 5, coat: 0x4c6862, f: true, height: 1.68, seed: 11, skinHex: 0xd19b77, hairHex: 0x242223, pantsHex: 0x384452 },
  { id: 's12', name: '刘子豪', job: '安全工程', style: 2, coat: 0x8d4a3a, f: false, height: 1.78, seed: 0, skinHex: 0xdca583, hairHex: 0x211e1c, pantsHex: 0x44484c },
  { id: 's13', name: '迪丽娜扎', job: '教师', style: 0, coat: 0x2d435a, f: true, glasses: true, height: 1.69, seed: 3, skinHex: 0xcb9678, hairHex: 0x1e1d1c, pantsHex: 0x303133 },
  { id: 's14', name: '马志强', job: '测绘工程', style: 3, coat: 0x625344, f: false, glasses: true, height: 1.75, seed: 6, skinHex: 0xebb592, hairHex: 0x231d1d, pantsHex: 0x4b463d },
  { id: 's15', name: '杨雨婷', job: '应用物理', style: 7, coat: 0xc27b72, f: true, pony: true, height: 1.64, seed: 9, skinHex: 0xe8ae8f, hairHex: 0x272322, pantsHex: 0x495669 },
  { id: 's16', name: '买买提', job: '体育学院', style: 4, coat: 0x224c78, f: false, cap: false, height: 1.82, seed: 1, skinHex: 0xefbe9b, hairHex: 0x262423, pantsHex: 0x303438 },
  { id: 's17', name: '徐若涵', job: '环境工程', style: 6, coat: 0x4d6b56, f: true, height: 1.65, seed: 5, skinHex: 0xebb69a, hairHex: 0x3e302c, pantsHex: 0x384452 },
  { id: 's18', name: '赵天宇', job: '教师', style: 1, coat: 0x353b42, f: false, glasses: true, height: 1.77, seed: 8, skinHex: 0xcf9978, hairHex: 0x38373a, pantsHex: 0x303133 },
  { id: 's19', name: '古丽娜尔', job: '数据科学', style: 7, coat: 0x5c7fa6, f: true, pony: true, height: 1.66, seed: 4, skinHex: 0xefbe9b, hairHex: 0x262423, pantsHex: 0x343d48 },
  { id: 's20', name: '周昊然', job: '土木工程', style: 2, coat: 0x485866, f: false, cap: true, height: 1.80, seed: 7, skinHex: 0xdea27e, hairHex: 0x2b2727, pantsHex: 0x303438 },
  { id: 's21', name: '米热古丽', job: '软件工程', style: 5, coat: 0xb67d8a, f: true, glasses: true, height: 1.63, seed: 2, skinHex: 0xcb9678, hairHex: 0x1e1d1c, pantsHex: 0x495669 },
  { id: 's22', name: '孙嘉诚', job: '矿业工程', style: 3, coat: 0x52614f, f: false, height: 1.76, seed: 10, skinHex: 0xe0a882, hairHex: 0x3e2e24, pantsHex: 0x454a52 },
  { id: 's23', name: '陈雨薇', job: '建筑学', style: 0, coat: 0xd0bca2, f: true, height: 1.67, seed: 6, skinHex: 0xebb69a, hairHex: 0x3e302c, pantsHex: 0x384452 },
  { id: 's24', name: '木拉提', job: '体育学院', style: 4, coat: 0x2a5b8a, f: false, height: 1.83, seed: 11, skinHex: 0xdca583, hairHex: 0x211e1c, pantsHex: 0x303133 },
];

export const PLAYER_PRESETS: Record<'athlete' | 'male' | 'female', XjutCastMember> = {
  athlete: { id: 'p_ath', name: '校队同学', job: '新工院', style: 4, coat: 0x214975, f: false, cap: false, height: 1.78, seed: 2, skinHex: 0xdea27e, hairHex: 0x231d1d, pantsHex: 0x2a3340 },
  male: { id: 'p_m', name: '男生同学', job: '测绘工程', style: 1, coat: 0x315475, f: false, cap: false, height: 1.77, seed: 4, skinHex: 0xe0a882, hairHex: 0x262423, pantsHex: 0x303846 },
  female: { id: 'p_f', name: '女生同学', job: '新工院', style: 6, coat: 0xb9687c, f: true, pony: true, height: 1.66, seed: 1, skinHex: 0xefbe9b, hairHex: 0x272322, pantsHex: 0x384452 },
};

let runtimePromise: Promise<{
  createActor: (desc: any) => any;
  detailLevels: (actor: any) => void;
  sizeSkin: (q: number, compact: boolean) => void;
  radiansPerMetre: (speed: number) => number;
}> | null = null;

export async function loadMediastormCharacters(qualityTier: string, isMobile: boolean) {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const { loadMediastormArt } = await import('./mediastorm/artStore.js');
      await loadMediastormArt('./art');
      const [actorsMod, surfMod, lodMod, strideMod] = await Promise.all([
        import('./mediastorm/actors.js'),
        import('./mediastorm/surface.js'),
        import('./mediastorm/detail-level.js'),
        import('./mediastorm/stride.js'),
      ]);
      await surfMod.prepareSkin();
      const qIdx = qualityTier === 'ultra' ? 2 : qualityTier === 'high' ? 1 : 0;
      surfMod.sizeSkin(qIdx, isMobile);
      return {
        createActor: actorsMod.createActor,
        detailLevels: lodMod.detailLevels,
        sizeSkin: surfMod.sizeSkin,
        radiansPerMetre: strideMod.radiansPerMetre,
      };
    })();
  }
  return runtimePromise;
}

export function castQualityIndex(tier: string): number {
  return tier === 'ultra' ? 2 : tier === 'high' ? 1 : 0;
}

export function applyCastMaterialProps(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
    }
  });
}
