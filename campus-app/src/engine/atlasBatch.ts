import * as THREE from 'three';

export interface AtlasTile {
  x: number;
  y: number;
  w: number;
  h: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  mapUv: (geo: THREE.BufferGeometry) => THREE.BufferGeometry;
}

/**
 * Dynamic 2048x2048 texture atlas packer (adapted from mediastorm/game/kit.js tile()):
 * Merges campus signboards, bulletin boards, plaques and posters onto ONE CanvasTexture
 * so dozens of distinct signs render in a SINGLE DrawCall with zero mip bleed.
 */
export class AtlasBatcher {
  public readonly size: number;
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  private cursorX = 2;
  private cursorY = 2;
  private rowH = 0;
  private readonly pad = 3;
  private readonly tiles = new Map<string, AtlasTile>();

  constructor(size = 2048, anisotropy = 8) {
    this.size = size;
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size;
    const g = this.canvas.getContext('2d');
    if (!g) throw new Error('Failed to allocate 2D atlas canvas context');
    this.ctx = g;
    this.ctx.fillStyle = '#183f33';
    this.ctx.fillRect(0, 0, size, size);

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = anisotropy;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
  }

  public pack(
    key: string,
    w: number,
    h: number,
    draw: (g: CanvasRenderingContext2D, w: number, h: number) => void
  ): AtlasTile {
    const hit = this.tiles.get(key);
    if (hit) return hit;

    const tw = Math.min(this.size - this.pad * 2, Math.max(8, Math.round(w)));
    const th = Math.min(this.size - this.pad * 2, Math.max(8, Math.round(h)));

    if (this.cursorX + tw + this.pad > this.size) {
      this.cursorX = this.pad;
      this.cursorY += this.rowH + this.pad;
      this.rowH = 0;
    }
    if (this.cursorY + th + this.pad > this.size) {
      console.warn(`[AtlasBatcher] overflow packing ${key} (${tw}x${th}); reusing slot (0,0)`);
      const fallback = this.makeTile(0, 0, tw, th);
      this.tiles.set(key, fallback);
      return fallback;
    }

    const tx = this.cursorX;
    const ty = this.cursorY;
    this.cursorX += tw + this.pad;
    if (th > this.rowH) this.rowH = th;

    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.rect(tx, ty, tw, th);
    this.ctx.clip();
    this.ctx.translate(tx, ty);
    draw(this.ctx, tw, th);
    this.ctx.restore();

    // Extrude 1px edge gutter to prevent bilinear/mip bleed across adjacent signs
    this.ctx.drawImage(this.canvas, tx, ty, tw, 1, tx, ty - 1, tw, 1);
    this.ctx.drawImage(this.canvas, tx, ty + th - 1, tw, 1, tx, ty + th, tw, 1);

    this.texture.needsUpdate = true;
    const tile = this.makeTile(tx, ty, tw, th);
    this.tiles.set(key, tile);
    return tile;
  }

  private makeTile(x: number, y: number, w: number, h: number): AtlasTile {
    const s = this.size;
    // Flip Y to match Three.js CanvasTexture flipY = true
    const u0 = x / s;
    const u1 = (x + w) / s;
    const v1 = 1 - y / s;
    const v0 = 1 - (y + h) / s;
    return {
      x,
      y,
      w,
      h,
      u0,
      v0,
      u1,
      v1,
      mapUv: (geo: THREE.BufferGeometry) => {
        const uv = geo.getAttribute('uv');
        if (uv) {
          for (let i = 0; i < uv.count; i++) {
            const u = uv.getX(i);
            const v = uv.getY(i);
            uv.setXY(i, u0 + u * (u1 - u0), v0 + v * (v1 - v0));
          }
          uv.needsUpdate = true;
        }
        return geo;
      },
    };
  }

  public dispose(): void {
    this.texture.dispose();
    this.tiles.clear();
  }
}
