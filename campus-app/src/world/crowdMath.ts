export const LIMB_EULER_ORDER = 'YXZ' as const;

export interface LegJointResult {
  thighRx: number;
  shinRx: number;
  kx: number;
  ky: number;
  kz: number;
  fx: number;
  fy: number;
  fz: number;
}

/**
 * Computes YXZ-consistent hip/knee/ankle world coordinates and local pitch angles
 * for a vertical downward-pointing limb geometry (extending along -Y in local space).
 * Using rotation order 'YXZ' with rx = -angle aligns limb rotation across all headings.
 */
export function computeLegJoints(
  ox: number,
  oz: number,
  hipY: number,
  ry: number,
  aTh: number,
  kneeAngle: number,
  thighLen: number,
  shinLen: number
): LegJointResult {
  const sry = Math.sin(ry);
  const cry = Math.cos(ry);
  const kx = ox + sry * Math.sin(aTh) * thighLen;
  const kz = oz + cry * Math.sin(aTh) * thighLen;
  const ky = hipY - Math.cos(aTh) * thighLen;

  const fa = aTh - kneeAngle;
  const fx = kx + sry * Math.sin(fa) * shinLen;
  const fz = kz + cry * Math.sin(fa) * shinLen;
  const fy = ky - Math.cos(fa) * shinLen;

  return {
    thighRx: -aTh,
    shinRx: -fa,
    kx,
    ky,
    kz,
    fx,
    fy,
    fz,
  };
}
