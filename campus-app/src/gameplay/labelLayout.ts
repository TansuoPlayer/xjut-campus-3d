export const HERO_LANDMARK_NAMES = new Set([
  '北大门',
  '昆仑之眼',
  '弘毅楼',
  '图书馆',
  '励学楼',
  '相思湖',
  '体育馆',
]);

export interface LabelCandidate {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  dist: number;
  priority: number;
}

/**
 * Resolves 2D screen-space overlaps among projected building labels (centered horizontally,
 * bottom-anchored via CSS `translate(-50%, -100%)`). Hero landmarks & nearer labels win.
 */
export function resolveLabelCollisions(
  candidates: LabelCandidate[],
  viewportW: number,
  viewportH: number,
  padX = 8,
  padY = 6
): Set<number> {
  const placed: Array<{ minX: number; maxX: number; minY: number; maxY: number }> = [];
  const accepted = new Set<number>();

  const ordered = candidates
    .filter(
      (c) =>
        c.x - c.w * 0.5 >= 6 &&
        c.x + c.w * 0.5 <= viewportW - 6 &&
        c.y - c.h >= 6 &&
        c.y <= viewportH - 6
    )
    .sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.dist - b.dist));

  for (const c of ordered) {
    const minX = c.x - c.w * 0.5 - padX * 0.5;
    const maxX = c.x + c.w * 0.5 + padX * 0.5;
    const minY = c.y - c.h - padY * 0.5;
    const maxY = c.y + padY * 0.5;

    let overlaps = false;
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (minX < p.maxX && maxX > p.minX && minY < p.maxY && maxY > p.minY) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      placed.push({ minX, maxX, minY, maxY });
      accepted.add(c.id);
    }
  }

  return accepted;
}
