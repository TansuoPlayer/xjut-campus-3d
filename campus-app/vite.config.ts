import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_DIR = path.resolve(__dirname, '../splat-staging');
const LOD_DIR = path.resolve(__dirname, '../LOD');

const MOUNT_POINTS: Array<{ prefix: string; dir: string; cacheWebp: boolean }> = [
  { prefix: '/local-splats/', dir: STAGING_DIR, cacheWebp: false },
  { prefix: '/local-lod/', dir: LOD_DIR, cacheWebp: true },
];

const MIME_BY_EXT: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.sog': 'application/octet-stream',
  '.ply': 'application/octet-stream',
  '.spz': 'application/octet-stream',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function packDirToStoredZip(dirPath: string): Promise<Buffer> {
  const dirents = await fs.promises.readdir(dirPath, { withFileTypes: true });
  const names = dirents.filter((d) => d.isFile()).map((d) => d.name).sort();
  const chunks: Buffer[] = [];
  const cdChunks: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const data = await fs.promises.readFile(path.join(dirPath, name));
    const nameBuf = Buffer.from(name, 'utf8');
    const sum = crc32(data);
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(0, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0, 12);
    lfh.writeUInt32LE(sum, 14);
    lfh.writeUInt32LE(data.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    chunks.push(lfh, nameBuf, data);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(0, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(sum, 16);
    cdh.writeUInt32LE(data.length, 20);
    cdh.writeUInt32LE(data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);
    cdChunks.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(cdChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

function createLocalSplatMiddleware() {
  const mounts = MOUNT_POINTS.map((m) => ({
    ...m,
    rootPrefix: m.dir.endsWith(path.sep) ? m.dir : `${m.dir}${path.sep}`,
  }));
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?', 1)[0];
    const mount = mounts.find((m) => pathname.startsWith(m.prefix));
    if (!mount) {
      next();
      return;
    }
    let relPath: string;
    try {
      relPath = decodeURIComponent(pathname.slice(mount.prefix.length));
    } catch {
      res.statusCode = 400;
      res.end('Bad Request');
      return;
    }
    if (!relPath || relPath.includes('\0')) {
      res.statusCode = 400;
      res.end('Bad Request');
      return;
    }
    const fullPath = path.resolve(mount.dir, relPath);
    if (fullPath !== mount.dir && !fullPath.startsWith(mount.rootPrefix)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }
    // Zero-copy on-the-fly ZIP_STORED .sog packer for unpacked PlayCanvas SOG v2 tile directories
    if (mount.prefix === '/local-lod/' && fullPath.toLowerCase().endsWith('.sog')) {
      const tileDir = fullPath.slice(0, -4);
      if (!tileDir.startsWith(mount.rootPrefix)) {
        res.statusCode = 403;
        res.end('Forbidden');
        return;
      }
      fs.stat(path.join(tileDir, 'meta.json'), (err, stat) => {
        if (err || !stat.isFile()) {
          next();
          return;
        }
        packDirToStoredZip(tileDir)
          .then((buf) => {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Length', buf.length);
            res.setHeader('Cache-Control', 'public, max-age=3600');
            res.setHeader('Access-Control-Allow-Origin', '*');
            if (req.method === 'HEAD') {
              res.end();
              return;
            }
            res.end(buf);
          })
          .catch(() => {
            if (!res.headersSent) res.statusCode = 500;
            res.end();
          });
      });
      return;
    }
    fs.stat(fullPath, (err, stat) => {
      if (err || !stat.isFile()) {
        next();
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream');
      res.setHeader('Content-Length', stat.size);
      res.setHeader('Cache-Control', mount.cacheWebp && ext === '.webp' ? 'public, max-age=3600' : 'no-cache');
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(fullPath);
      stream.on('error', () => {
        if (!res.headersSent) res.statusCode = 500;
        res.end();
      });
      stream.pipe(res);
    });
  };
}

function localSplatStagingPlugin(): Plugin {
  return {
    name: 'local-splat-staging',
    configureServer(server) {
      server.middlewares.use(createLocalSplatMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createLocalSplatMiddleware());
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [localSplatStagingPlugin()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three-vendor';
          }
          return undefined;
        }
      }
    }
  },
  server: {
    host: true,
    port: 5173,
    watch: {
      ignored: ['**/.tmp_inspect/**', '**/*.npy']
    }
  }
});
