export interface TeachingPart {
  name: string;
  floors: number;
  floorH: number;
  w: number;
  d: number;
  h: number;
  x: number;
  z?: number;
  south?: boolean;
  _z?: number;
}

export interface TeachingBuildingDef {
  id: string;
  kind: 'teaching';
  z: number;
  high: TeachingPart;
  low: TeachingPart;
}

export interface StandardBuildingDef {
  id: string;
  kind: 'lixue' | 'library' | 'box' | 'hongyi' | 'dorm' | 'canteen' | 'gym' | 'pool';
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  floors?: number;
  tiers?: number;
  floorH?: number;
  court?: 'RI' | 'E' | 'O';
  neckW?: number;
  neckD?: number;
  diamond?: boolean;
}

export type BuildingDef = TeachingBuildingDef | StandardBuildingDef;

export interface LandmarkDef {
  id: string;
  kind: 'gate' | 'eye' | 'plaza' | 'field' | 'lake' | 'grass';
  name: string;
  x: number;
  z: number;
  w?: number;
  d?: number;
  h?: number;
  r?: number;
  ringR?: number;
  rockH?: number;
}

export interface RoadDef {
  x: number;
  z: number;
  w: number;
  len: number;
  dir: 'h' | 'v';
  lanes?: 2 | 4;
}

export interface WalkPathDef {
  name: string;
  pts: Array<[number, number]>;
}

export interface CameraPreset {
  label: string;
  x: number;
  z: number;
  dist: number;
  pitch: number;
  yaw?: number;
}

/**
 * True native 1:1 metric campus layout derived directly from 0.5 m/px ../LOD/ 3DGS orthophoto & DSM.
 * Origin (0, 0) = Kunlun Eye center (raw pivot [255.94, -1297.83, -15.94], scale = 1.0, rot = [0, 0, 180]).
 * ZERO runInZoneSpace non-uniform scaling is applied anywhere in the campus.
 */
function teachingBlock(
  id: string,
  z: number,
  highX: number,
  highW: number,
  highD: number,
  wingX: number,
  wingZ: number,
  wingW: number,
  wingD: number,
  wingSouth: boolean,
  highName: string,
  lowName: string
): TeachingBuildingDef {
  return {
    id,
    kind: 'teaching',
    z,
    high: { name: highName, floors: 5, floorH: 4.1, w: highW, d: highD, h: 20.5, x: highX, z },
    low: { name: lowName, floors: 2, floorH: 4.5, w: wingW, d: wingD, h: 9.2, x: wingX, z: wingZ, south: wingSouth, _z: wingZ },
  };
}

export const buildings: BuildingDef[] = [
  // 4 Quadrant Academic Blocks (native 1:1 0_0 3DGS exact footprints)
  teachingBlock('A1', -102, -74, 90, 20, -87.5, -55.5, 63, 53, true, '新能源与矿业学院', '自然资源科技学院'),
  teachingBlock('A2', -102, 74, 90, 20, 87.5, -55.5, 63, 53, true, '机电与自动化工程学院', '大数据与信息化工程学院'),
  teachingBlock('B1', 102.5, -74, 90, 21, -87.5, 56.0, 63, 52, false, '建筑与土木工程学院', '水利水电学院'),
  teachingBlock('B2', 102.5, 74, 90, 21, 87.5, 56.0, 63, 52, false, '材料与化学工程学院', '经济与管理学院'),
  // Landmark Central, West & SW Buildings (0_0 3DGS exact)
  { id: 'A3', kind: 'lixue', name: '励学楼', x: 3.75, z: 252.0, w: 111.5, d: 80.0, floors: 6, floorH: 5.75, h: 34.5 },
  { id: 'A4', kind: 'library', name: '图书馆', x: -291.25, z: -88.1, w: 83.5, d: 83.0, tiers: 4, floorH: 7.3, h: 39.8 },
  { id: 'B7', kind: 'box', name: '后勤楼', x: -285.0, z: 260.4, w: 54.4, d: 27.6, floors: 3, floorH: 3.8, h: 11.4 },
  // East Administrative & Dining (0_0 3DGS exact)
  { id: 'HONGYI', kind: 'hongyi', name: '弘毅楼', x: 223.2, z: -101.4, w: 80.5, d: 63.1, floors: 4, floorH: 5.2, h: 20.8 },
  { id: 'A10', kind: 'canteen', name: '榴园食光食堂', x: 216.75, z: 67.5, w: 53.5, d: 78.0, floors: 3, floorH: 5.5, h: 20.5 },
  // 6 Liuyuan Dormitory Courtyards (0_0 3DGS exact with W->E northward Z-step!)
  { id: 'A5', kind: 'dorm', name: '榴园一号', x: 349.8, z: -91.0, w: 74.5, d: 119.0, floors: 5, floorH: 3.8, h: 19.0, court: 'RI' },
  { id: 'A6', kind: 'dorm', name: '榴园二号', x: 458.8, z: -92.3, w: 74.5, d: 119.5, floors: 5, floorH: 3.8, h: 19.0, court: 'RI' },
  { id: 'A7', kind: 'dorm', name: '榴园三号', x: 567.8, z: -93.9, w: 74.5, d: 119.3, floors: 5, floorH: 3.8, h: 19.0, court: 'RI' },
  { id: 'B3', kind: 'dorm', name: '榴园六号', x: 353.0, z: 89.8, w: 77.0, d: 125.5, floors: 5, floorH: 3.85, h: 19.25, court: 'E' },
  { id: 'B4', kind: 'dorm', name: '榴园五号', x: 461.5, z: 88.4, w: 77.0, d: 125.3, floors: 5, floorH: 3.85, h: 19.25, court: 'E' },
  { id: 'B5', kind: 'dorm', name: '榴园四号', x: 570.5, z: 87.3, w: 77.0, d: 125.5, floors: 5, floorH: 3.85, h: 19.25, court: 'E' },
  // East Sports Complex (0_0 3DGS exact: A8 78.5×78 + E annex 39×47, A9 (895.8, 11.0) 59×52.7m 45° rotated)
  { id: 'A8', kind: 'gym', name: '体育馆', x: 825.8, z: 108.0, w: 78.5, d: 78.0, h: 25.4, neckW: 39, neckD: 47 },
  { id: 'A9', kind: 'pool', name: '游泳馆', x: 895.8, z: 11.0, w: 59.0, d: 52.7, h: 16.8, diamond: true },
];

export const landmarks: LandmarkDef[] = [
  { id: 'GATE', kind: 'gate', name: '北大门', x: -2.4, z: -188.0, w: 95.7, d: 12.6, h: 18.5 },
  { id: 'EYE', kind: 'eye', name: '昆仑之眼', x: 0, z: 0, ringR: 5.5, rockH: 6.2 },
  { id: 'PLAZA', kind: 'plaza', name: '昆仑之眼中轴', x: 0, z: 0, r: 52 },
  { id: 'FIELD_W', kind: 'field', name: '西运动场', x: -320, z: 118, w: 108, d: 180 },
  { id: 'FIELD_E', kind: 'field', name: '东运动场', x: 705.5, z: 136.5, w: 90, d: 178 },
  { id: 'LAKE', kind: 'lake', name: '相思湖', x: 430, z: 245, w: 343, d: 96 },
  { id: 'PARK_GRASS', kind: 'grass', name: '东北生态绿地', x: 745, z: -108, w: 180, d: 120 },
];

export const roads: RoadDef[] = [
  // North 4/6-lane divided arterial road (Z[-274..-240], center z=-257, width=34m)
  { x: 250, z: -257, w: 34, len: 1760, dir: 'h', lanes: 4 },
  // Real North opposite cross-streets (0_0 exact: X=-358, -140, -127, and East Divided Avenue X=208)
  { x: -358, z: -338, w: 16, len: 128, dir: 'v' },
  { x: -140, z: -338, w: 14, len: 128, dir: 'v' },
  { x: -127, z: -338, w: 10, len: 128, dir: 'v' },
  { x: 208, z: -338, w: 22, len: 128, dir: 'v' },
  // North Gate twin entrance lanes passing strictly from North Ring (-176) through gate bays (-189) to arc road (-197.5)
  { x: -28, z: -186.5, w: 9, len: 21, dir: 'v' },
  { x: 26, z: -186.5, w: 9, len: 21, dir: 'v' },
  // Campus North Ring Road (z = -176, flush from West Main -388 to East Inner 956)
  { x: 284, z: -176, w: 13, len: 1356, dir: 'h' },
  // Central-West E-W Avenue between A4 Library & FIELD_W (flush -388.. -210)
  { x: -299, z: -2, w: 14, len: 178, dir: 'h' },
  // Central-East & Dorm Divided Avenue (0_0 exact: N carriageway z=-18.5, S carriageway z=12.5, flush 139..619.5)
  { x: 379.25, z: -18.5, w: 12, len: 480.5, dir: 'h' },
  { x: 379.25, z: 12.5, w: 12, len: 480.5, dir: 'h' },
  // Campus South Ring Road (z = 168, flush -210..619.5)
  { x: 204.75, z: 168, w: 12, len: 829.5, dir: 'h' },
  // E-W connector immediately south of FIELD_W (flush from West Main -388 to WEST_SOUTH_CURVE -195)
  { x: -291.5, z: 218, w: 12, len: 193, dir: 'h' },
  // West T-junction E-W road connecting WEST_SOUTH_CURVE (-181) to Lixue west plaza (-62)
  { x: -121.5, z: 254.5, w: 8, len: 119, dir: 'h' },
  // Inner South Perimeter Road (flush between WEST_SOUTH_CURVE -110 and EAST_DORM_SW_CURVE 534)
  { x: 212, z: 314, w: 13, len: 644, dir: 'h' },
  // Major N-S Campus Roads (West Main 0_0 exact w=12 -> X[-394..-382], clear of X=-396 West fence & hedge!)
  { x: -388, z: 57, w: 12, len: 466, dir: 'v' },      // West main (-176..290)
  { x: -281.5, z: 281, w: 10, len: 213, dir: 'h' },   // West Gate entry road (-388 -> WEST_SOUTH_CURVE -175, clear south of B7)
  { x: -210, z: -4, w: 13, len: 344, dir: 'v' },      // Library/Courts east (-176..168 -> WEST_SOUTH_CURVE)
  { x: 139, z: 69, w: 14, len: 490, dir: 'v' },       // Quad east (-176..314)
  { x: 298, z: -4, w: 13, len: 344, dir: 'v' },       // Hongyi/Canteen east (-176..168, clear of lake!)
  { x: 405, z: -4, w: 12, len: 344, dir: 'v' },       // Dorm Alley 1 (0_0 exact center X=405, -176..168)
  { x: 514, z: -97.25, w: 12, len: 157.5, dir: 'v' }, // Dorm Alley 2 North (0_0 exact X=514, -176..-18.5)
  { x: 514, z: 90.25, w: 12, len: 155.5, dir: 'v' },  // Dorm Alley 2 South (0_0 exact X=514, 12.5..168)
  { x: 619.5, z: 19, w: 12, len: 390, dir: 'v' },     // Dorm east (0_0 exact X=619.5, cleanly between B5 609 & East Stand 631.5!)
  { x: 956, z: -28, w: 11, len: 296, dir: 'v' },      // East inner service road (-176..120 -> SE_CURVE)
];

// Smooth continuous single-arc North Gate road (0_0 roi01 exact: apex (-1.5, -197.5), tangent straight approaches to North Arterial -242, ZERO northward kink)
export const NORTH_GATE_ARC_W = 10.5;
export const NORTH_GATE_ARC_PTS: Array<[number, number]> = [
  [-125, -242],
  [-96, -228],
  [-68, -214.5],
  [-44, -205],
  [-22, -199.4],
  [-1.5, -197.5],
  [19, -199.4],
  [41, -205],
  [65, -214.5],
  [93, -228],
  [122, -242],
];

export const WEST_SOUTH_CURVE_W = 12.0;
export const WEST_SOUTH_CURVE_PTS: Array<[number, number]> = [
  [-210, 168],
  [-207, 180],
  [-203, 200],
  [-195, 220],
  [-188, 240],
  [-181, 256],
  [-175, 280],
  [-165, 310],
  [-110, 314],
];

export const EAST_DORM_SW_CURVE_W = 12.0;
export const EAST_DORM_SW_CURVE_PTS: Array<[number, number]> = [
  [619.5, 214],
  [602, 236],
  [582, 260],
  [560, 282],
  [542, 304],
  [534, 314],
];

// 0_0 3DGS exact North Gate 2 S-curve (roi11 -> roi10n -> roi08):
// south beside A9 north parking west edge -> SW past A9 plaza -> straight west along Z=+7 north of East Sports Field!
export const NE_CURVE_W = 12.0;
export const NE_CURVE_PTS: Array<[number, number]> = [
  [619.5, 7.0],
  [670, 7.0],
  [728, 7.0],
  [756, 5.5],
  [778, 1.0],
  [800, -11],
  [822, -26],
  [844, -46],
  [860, -68],
  [871, -98],
  [875, -130],
  [875, -155],
  [872, -186],
  [872, -242],
];

export const SE_CURVE_W = 14.0;
export const SE_CURVE_PTS: Array<[number, number]> = [
  [574, 266],
  [596, 262],
  [615, 259],
  [645, 256],
  [665, 259],
  [685, 264],
  [705, 270],
  [725, 276],
  [745, 280],
  [765, 281],
  [785, 279],
  [805, 274],
  [825, 267],
  [845, 257],
  [865, 244],
  [885, 224],
  [910, 196],
  [935, 160],
  [956, 120],
];

export const EAST_OUTER_ROAD_W = 18.0;
export const EAST_OUTER_ROAD_PTS: Array<[number, number]> = [
  [1108, -240],
  [1106, -200],
  [1100, -160],
  [1091, -120],
  [1080, -80],
  [1073, -40],
  [1064, 0],
  [1053, 40],
  [1042, 80],
  [1029, 120],
  [1017, 160],
  [1005, 200],
  [993, 240],
  [981, 280],
  [974, 305],
];

// East water canal verified DRY bare soil/scrub in 0_0 roi12 (ZERO water)
export const EAST_CANAL_W = 0;
export const EAST_CANAL_PTS: Array<[number, number]> = [];

// North drainage trench verified DRY concrete-lined ditch in 0_0 roi11 (ZERO open blue water)
export const NORTH_CANAL_W = 6.0;
export const NORTH_CANAL_WEST_PTS: Array<[number, number]> = [
  [640, -222],
  [745, -222],
  [852, -222],
];
export const NORTH_CANAL_EAST_PTS: Array<[number, number]> = [
  [892, -222],
  [975, -222],
  [1056, -222],
];

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function isNearPolyline(px: number, pz: number, pts: Array<[number, number]>, halfWidth: number): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    if (distToSegment(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= halfWidth) return true;
  }
  return false;
}

export function isOnAnyRoad(px: number, pz: number, margin = 0.85): boolean {
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    const hw = (r.dir === 'h' ? r.len : r.w) * 0.5 + margin;
    const hd = (r.dir === 'h' ? r.w : r.len) * 0.5 + margin;
    if (Math.abs(px - r.x) < hw && Math.abs(pz - r.z) < hd) return true;
  }
  // A9 north parking lot single NW access driveway (Z=-150, X=874..899)
  if (Math.abs(px - 886.5) < 13.0 + margin && Math.abs(pz - -150) < 4.5 + margin) return true;
  if (isNearPolyline(px, pz, NORTH_GATE_ARC_PTS, NORTH_GATE_ARC_W * 0.5 + margin)) return true;
  if (isNearPolyline(px, pz, WEST_SOUTH_CURVE_PTS, WEST_SOUTH_CURVE_W * 0.5 + margin)) return true;
  if (isNearPolyline(px, pz, EAST_DORM_SW_CURVE_PTS, EAST_DORM_SW_CURVE_W * 0.5 + margin)) return true;
  if (isNearPolyline(px, pz, NE_CURVE_PTS, NE_CURVE_W * 0.5 + margin)) return true;
  if (isNearPolyline(px, pz, SE_CURVE_PTS, SE_CURVE_W * 0.5 + margin)) return true;
  if (isNearPolyline(px, pz, EAST_OUTER_ROAD_PTS, EAST_OUTER_ROAD_W * 0.5 + margin)) return true;
  return false;
}

export const walkPaths: WalkPathDef[] = [
  {
    name: '中轴东侧林荫道',
    pts: [
      [16, -158],
      [16, -54],
      [44.5, -18],
      [46.5, 0],
      [44.5, 18],
      [16, 54],
      [16, 152],
    ],
  },
  {
    name: '中轴西侧林荫道',
    pts: [
      [-16, -158],
      [-16, -54],
      [-44.5, -18],
      [-46.5, 0],
      [-44.5, 18],
      [-16, 54],
      [-16, 152],
    ],
  },
  {
    name: '学院北侧与中轴国旗步道',
    pts: [
      [-132, -156],
      [-64, -156],
      [-22, -156],
      [-22, -122],
      [0, -122],
      [22, -122],
      [22, -156],
      [64, -156],
      [124, -156],
    ],
  },
  {
    name: '学院南侧人行道',
    pts: [
      [-134, 150],
      [-60, 150],
      [0, 150],
      [60, 150],
      [124, 150],
    ],
  },
  {
    name: '昆仑之眼内环步道',
    pts: Array.from({ length: 25 }, (_, i): [number, number] => {
      const a = (i / 24) * Math.PI * 2;
      return [+(Math.cos(a) * 26.5).toFixed(2), +(Math.sin(a) * 26.5).toFixed(2)];
    }),
  },
  {
    name: '昆仑之眼外环步道',
    pts: Array.from({ length: 25 }, (_, i): [number, number] => {
      const a = (i / 24) * Math.PI * 2;
      return [+(Math.cos(a) * 46.5).toFixed(2), +(Math.sin(a) * 46.5).toFixed(2)];
    }),
  },
  {
    name: '图书馆环绕步道',
    pts: [
      [-362, -156],
      [-291, -156],
      [-226, -156],
      [-226, -88],
      [-226, -24],
      [-291, -24],
      [-362, -24],
      [-362, -88],
      [-362, -156],
    ],
  },
  {
    name: '西绿带东步道',
    pts: [
      [-140, -148],
      [-140, -36],
      [-140, 36],
      [-140, 148],
    ],
  },
  {
    name: '西运动场周边步道',
    pts: [
      [-376, 16],
      [-262, 16],
      [-262, 118],
      [-262, 204],
    ],
  },
  {
    name: '弘毅南侧步道',
    pts: [
      [162, -52],
      [223, -52],
      [278, -52],
    ],
  },
  {
    name: '食堂前侧步道',
    pts: [
      [168, 30],
      [176, 30],
      [176, 72],
      [176, 114],
      [196, 134],
      [240, 134],
      [282, 134],
    ],
  },
  {
    name: '宿舍西侧北步道',
    pts: [
      [307, -156],
      [307, -96],
      [307, -34],
    ],
  },
  {
    name: '宿舍西侧南步道',
    pts: [
      [307, 30],
      [307, 94],
      [307, 154],
    ],
  },
  {
    name: '榴园商业街北侧',
    pts: [
      [318, 22.5],
      [394, 22.5],
      [416, 22.5],
      [502, 22.5],
      [525, 22.5],
      [604, 22.5],
    ],
  },
  {
    name: '榴园商业街南侧',
    pts: [
      [318, -28.5],
      [394, -28.5],
      [416, -28.5],
      [502, -28.5],
      [525, -28.5],
      [604, -28.5],
    ],
  },
  {
    name: '相思湖环湖步道',
    pts: [
      [260, 184],
      [315, 184],
      [356, 182],
      [400, 186],
      [448, 190],
      [492, 196],
      [532, 194],
      [570, 202],
      [582, 226],
      [572, 250],
      [548, 274],
      [512, 290],
      [468, 290],
      [420, 292],
      [370, 298],
      [312, 298],
      [278, 294],
    ],
  },
  {
    name: '相思湖西岸干地步道',
    pts: [
      [208, 196],
      [208, 232],
      [208, 268],
      [238, 286],
      [268, 292],
    ],
  },
  {
    name: '励学东园环道',
    pts: [
      [74, 198],
      [124, 198],
      [124, 288],
      [74, 288],
      [74, 198],
    ],
  },
  {
    name: '后勤东步道',
    pts: [
      [-250, 234],
      [-214, 234],
      [-204, 244],
      [-204, 276],
      [-236, 286],
    ],
  },
  {
    name: '东操场西侧北步道',
    pts: [
      [632, -132],
      [632, -78],
      [632, -34],
    ],
  },
  {
    name: '东操场西侧南步道',
    pts: [
      [632, 24],
      [632, 92],
      [632, 162],
    ],
  },
  {
    name: '体育馆北侧步道',
    pts: [
      [768, 42],
      [812, 42],
      [850, 42],
    ],
  },
];

// Full 0_0 3DGS Xiangsi Lake Main Basin + East Neck + East Oval Lobe (strictly disjoint from west-nw & sw-arm!)
export const xiangsiLakePts: Array<[number, number]> = [
  [358, 217],
  [369, 218],
  [385, 218],
  [418, 217],
  [438, 215],
  [462, 213],
  [478, 215],
  [488, 220],
  [503, 218],
  [518, 212],
  [534, 212],
  [550, 215],
  [561, 225],
  [562, 238],
  [553, 250],
  [539, 259],
  [521, 262],
  [504, 259],
  [490, 256],
  [488, 274],
  [478, 275],
  [466, 272],
  [438, 270],
  [412, 273],
  [394, 279],
  [378, 287],
  [365, 287],
  [356, 283],
  [355, 277],
  [358, 267],
  [366, 258],
  [367, 242],
  [365, 226],
];

// Relative alias centered at [448, 238] for modules expecting offsets
export const lakeOutline: Array<[number, number]> = xiangsiLakePts.map(([x, z]) => [x - 448, z - 238]);
export const lakeEastOutline: Array<[number, number]> = [];
export const lixueWestLakeOutline: Array<[number, number]> = [];
export const libraryEastWaterOutline: Array<[number, number]> = [];
export const b1WestPondOutlines: Array<Array<[number, number]>> = [];
export const logisticsStreamOutline: Array<[number, number]> = [];

export const WATER_Y = -0.06;

export interface WaterBodyDef {
  id: string;
  tag: string;
  pts: Array<[number, number]>;
  bedY: number;
  rimY: number;
  rimScale: number;
  center?: [number, number];
}

// 0_0 HD native campus water bodies: full Xiangsi Lake (main + NW/west basin + SW arm) + 4 UNNAMED west basins
export const campusWaterBodies: WaterBodyDef[] = [
  {
    id: 'xiangsi-lake',
    tag: '相思湖',
    pts: xiangsiLakePts,
    bedY: -0.58,
    rimY: 0.08,
    rimScale: 1.02,
    center: [448, 238],
  },
  {
    id: 'xiangsi-lake-west-nw',
    tag: '',
    pts: [
      [250, 200],
      [260, 198],
      [278, 195],
      [300, 196],
      [312, 196],
      [324, 193],
      [336, 191],
      [346, 191],
      [352, 196],
      [354, 207],
      [352, 215],
      [342, 205],
      [334, 200],
      [322, 202],
      [307, 213],
      [296, 216],
      [280, 210],
      [262, 206],
      [256, 210],
      [256, 232],
      [256, 251],
      [246, 252],
      [229, 252],
      [221, 250],
      [229, 244],
      [239, 237],
      [246, 230],
      [246, 210],
    ],
    bedY: -0.54,
    rimY: 0.07,
    rimScale: 1.02,
    center: [280, 224],
  },
  {
    id: 'xiangsi-lake-sw-arm',
    tag: '',
    pts: [
      [258, 256],
      [266, 260],
      [274, 264],
      [288, 276],
      [320, 277],
      [350, 277],
      [350, 283],
      [320, 283],
      [289, 286],
      [276, 275],
      [260, 264],
      [254, 260],
    ],
    bedY: -0.52,
    rimY: 0.07,
    rimScale: 1.02,
    center: [295, 272],
  },
  // 4 unnamed west greenbelt shallow basins (ZERO name labels per user requirement #6)
  {
    id: 'west-basin-1',
    tag: '',
    pts: [
      [-182, -135],
      [-168, -135],
      [-164, -110],
      [-163, -88],
      [-165, -65],
      [-168, -45],
      [-165, -25],
      [-174, -24],
      [-179, -45],
      [-181, -75],
      [-184, -105],
      [-185, -128],
    ],
    bedY: -0.52,
    rimY: 0.06,
    rimScale: 1.03,
    center: [-173, -80],
  },
  {
    id: 'west-basin-2',
    tag: '',
    pts: [
      [-181, 31],
      [-165, 31],
      [-160, 55],
      [-156, 78],
      [-161, 105],
      [-158, 132],
      [-158, 156],
      [-172, 158],
      [-176, 132],
      [-185, 112],
      [-183, 86],
      [-179, 60],
      [-182, 42],
    ],
    bedY: -0.52,
    rimY: 0.06,
    rimScale: 1.03,
    center: [-170, 96],
  },
  {
    id: 'west-basin-3',
    tag: '',
    pts: [
      [-160, 182],
      [-147, 183],
      [-142, 206],
      [-148, 225],
      [-150, 242],
      [-159, 241],
      [-162, 222],
      [-162, 200],
    ],
    bedY: -0.50,
    rimY: 0.06,
    rimScale: 1.03,
    center: [-153, 212],
  },
  {
    id: 'west-basin-4',
    tag: '',
    pts: [
      [-152, 270],
      [-141, 273],
      [-134, 282],
      [-121, 284],
      [-118, 290],
      [-123, 300],
      [-134, 305],
      [-147, 303],
      [-152, 293],
      [-154, 280],
    ],
    bedY: -0.50,
    rimY: 0.06,
    rimScale: 1.03,
    center: [-138, 290],
  },
];

export const emblemCrop = {
  circle: { x: 0.33, y: 0.0, w: 0.34, h: 0.585 },
  text: { x: 0.0, y: 0.615, w: 1.0, h: 0.385 },
};

export const motto = {
  roof: ['为党育人', '为国育才'] as const,
  gate: '新疆工业学院',
  hongyi: '弘毅楼',
  hongyiRoof: '建设具有兵团底色南疆特色的高水平应用型大学',
  library: '圖書館 LIBRARY',
  steps: ['工铸昆仑', '育润万方'] as const,
  lake: '相思湖',
  canteen: '榴园食光',
  gym: '体育馆 GYMNASIUM',
  pool: '游泳馆 NATATORIUM',
};

export const bounds = {
  minX: -620,
  maxX: 1140,
  minZ: -410,
  maxZ: 760,
};

export const cameraPresets: CameraPreset[] = [
  { label: '全景', x: 250, z: 30, dist: 1120, pitch: 0.56, yaw: Math.PI * 0.08 },
  { label: '北门', x: 0, z: -204, dist: 108, pitch: 0.22, yaw: Math.PI + 0.04 },
  { label: '昆仑之眼', x: 0, z: 0, dist: 72, pitch: 0.26, yaw: Math.PI + 0.06 },
  { label: '弘毅楼', x: 223, z: -94, dist: 128, pitch: 0.26, yaw: -0.45 },
  { label: '榴园食光', x: 214, z: 62, dist: 118, pitch: 0.25, yaw: -Math.PI * 0.62 },
  { label: '励学楼', x: 3.75, z: 252, dist: 158, pitch: 0.22, yaw: Math.PI + 0.04 },
  { label: '图书馆', x: -291.25, z: -88.1, dist: 155, pitch: 0.25, yaw: 0.58 },
  { label: '学院中轴', x: 0, z: 0, dist: 210, pitch: 0.30, yaw: Math.PI + 0.04 },
  { label: '相思湖', x: 432, z: 248, dist: 195, pitch: 0.36, yaw: Math.PI * 0.14 },
  { label: '体育馆', x: 855, z: 85, dist: 195, pitch: 0.28, yaw: Math.PI + 0.45 },
  { label: '榴园宿舍', x: 458, z: -4, dist: 315, pitch: 0.48, yaw: -Math.PI * 0.76 },
  { label: '东运动场', x: 705.5, z: 136.5, dist: 225, pitch: 0.42, yaw: 0.45 },
  { label: '西运动场', x: -320, z: 118, dist: 235, pitch: 0.42, yaw: -0.45 },
];
