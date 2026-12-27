import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SHOT_DIR = process.env.CDP_OUT_DIR || path.join(os.tmpdir(), 'xjut-cdp-verify');

const BROWSER_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const BROWSER_BIN = BROWSER_CANDIDATES.find((p) => fs.existsSync(p));
assert.ok(BROWSER_BIN, 'Could not find Chrome or Edge executable');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.sfx': 'application/octet-stream',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0].split('#')[0];
      const rel = cleanUrl === '/' ? '/index.html' : cleanUrl;
      const abs = path.normalize(path.join(DIST, rel));
      if (!abs.startsWith(DIST) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(abs).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function launchBrowser(profileDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      BROWSER_BIN,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profileDir}`,
        '--use-gl=angle',
        '--use-angle=d3d11',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1440,900',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disable-gpu-vsync',
        'about:blank',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for CDP port. stderr: ${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        clearTimeout(timer);
        resolve({ proc, cdpPort: Number(m[1]) });
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early with ${code}. stderr: ${stderr}`));
    });
  });
}

async function createCdpClient(cdpPort) {
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page') || targets[0];
  assert.ok(page && page.webSocketDebuggerUrl, 'No CDP page target found');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const exceptions = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(JSON.stringify(msg.error)));
      else res(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      if (msg.params.type === 'error' || msg.params.type === 'assert') {
        consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      exceptions.push(msg.params.exceptionDetails?.text || 'Uncaught exception');
    }
  });

  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          rej(new Error(`CDP call timed out after 15s: ${method}`));
        }
      }, 15000);
      pending.set(id, {
        res: (val) => {
          clearTimeout(timer);
          res(val);
        },
        rej: (err) => {
          clearTimeout(timer);
          rej(err);
        },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error(`Eval failed: ${r.exceptionDetails.text || JSON.stringify(r.exceptionDetails)}`);
    }
    return r.result?.value;
  };

  return { ws, send, evalJs, consoleErrors, exceptions };
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(SHOT_DIR, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xjut-cdp-'));
const { server, port } = await startStaticServer();
let browserProc = null;

try {
  const { proc, cdpPort } = await launchBrowser(profileDir);
  browserProc = proc;
  const cdp = await createCdpClient(cdpPort);

  const shots = [
    {
      file: '01-third-male.png',
      hash: '/?v=c1#stats#third',
      waitAvatar: 'male',
      runA11y: true,
    },
    {
      file: '02-third-female.png',
      hash: '/?v=c2#stats#third&female',
      waitAvatar: 'female',
    },
    {
      file: '03-sunset-lake.png',
      hash: '/?v=c3#stats#sunset&lake',
    },
    {
      file: '04-day-lake.png',
      hash: '/?v=c4#stats#day&lake',
    },
    {
      file: '05-sunset-kunlun.png',
      hash: '/?v=c5#stats#sunset&lixue',
    },
    {
      file: '06-day-lixue-front.png',
      hash: '/?v=c6#stats#day&lixue',
      checkLixueWalk: true,
    },
    {
      file: '07-day-lixue-ne.png',
      hash: '/?v=c7#stats#day&lixue-east',
    },
    {
      file: '08-day-lixue-colon.png',
      hash: '/?v=c8#stats#day&lixue-colon',
    },
    {
      file: '09-day-lixue-court.png',
      hash: '/?v=c9#stats#day&lixue-court',
    },
    {
      file: '10-day-lixue-inside.png',
      hash: '/?v=c10#stats#day&lixue-inside',
    },
    {
      file: '11-night-lixue-front.png',
      hash: '/?v=c11#stats#night&lixue',
    },
    {
      file: '12-day-gym-front.png',
      hash: '/?v=w3a1#stats#day&gym-front',
      checkSportsWalk: true,
    },
    {
      file: '13-day-gym-west.png',
      hash: '/?v=w3a2#stats#day&gym-west',
    },
    {
      file: '14-day-field-e.png',
      hash: '/?v=w3a3#stats#day&field-e',
    },
    {
      file: '15-day-field-w.png',
      hash: '/?v=w3a4#stats#day&field-w',
    },
    {
      file: '16-night-sports.png',
      hash: '/?v=w3a5#stats#night&gym-front',
    },
    {
      file: '17-day-dorm-ave.png',
      hash: '/?v=m1#stats#day&dorm-ave',
    },
    {
      file: '18-day-water-west.png',
      hash: '/?v=m2#stats#day&water-west',
    },
    {
      file: '19-day-gate-ne.png',
      hash: '/?v=m3#stats#day&gate-ne',
    },
    {
      file: '20-day-dorm-north.png',
      hash: '/?v=w3b1#stats#day&dorm-north',
      checkDormWalk: true,
    },
    {
      file: '21-day-dorm-south.png',
      hash: '/?v=w3b2#stats#day&dorm-south',
    },
    {
      file: '22-day-dorm-east.png',
      hash: '/?v=w3b3#stats#day&dorm-east',
    },
    {
      file: '23-night-dorm.png',
      hash: '/?v=w3b4#stats#night&dorm-night',
    },
    {
      file: '24-day-dorm-roads.png',
      hash: '/?v=w3c1#stats#day&dorm-roads',
      checkWave3c: true,
    },
    {
      file: '25-day-hongyi-garage.png',
      hash: '/?v=w3c2#stats#day&hongyi-garage',
    },
    {
      file: '26-day-boiler.png',
      hash: '/?v=w3c3#stats#day&boiler',
    },
    {
      file: '27-day-b7.png',
      hash: '/?v=w3c4#stats#day&b7',
    },
    {
      file: '28-day-lake-wall.png',
      hash: '/?v=w3c5#stats#day&lake-wall',
    },
    {
      file: '29-day-lake-detail.png',
      hash: '/?v=w3c6#stats#day&lake-detail',
    },
    {
      file: '30-day-high-alt.png',
      hash: '/?v=w3c7#stats#day&high-altitude',
    },
    {
      file: '31-waveA-dorm-gates.png',
      hash: '/?v=wa1#stats#day&dorm-north',
      snap: [300, -34, 18, 0.22, -0.52],
    },
    {
      file: '32-waveA-east-vomitory.png',
      hash: '/?v=wa2#stats#day&field-e',
      snap: [454, 79, 24, 0.2, Math.PI * 0.56],
    },
    {
      file: '33-waveA-south-road-lake.png',
      hash: '/?v=wa3#stats#day&lixue',
      snap: [-40, 195, 165, 0.48, -0.32],
    },
    {
      file: '34-waveA-roofs-parapets.png',
      hash: '/?v=wa4#stats#day&teaching',
      snap: [-20, -20, 235, 0.64, 0.34],
    },
    {
      file: '35-waveA-ui-author-pan.png',
      hash: '/?v=wa5#stats#sunset&lake',
      checkWaveA: true,
    },
    {
      file: '36-waveB-memorial-canteen.png',
      hash: '/?v=wb1#stats#day#tier=high&lake-wall',
      snap: [176, 128, 36, 0.24, Math.PI * 0.24],
      checkWaveBMemorial: true,
    },
    {
      file: '37-waveB-ne-road-east-garden.png',
      hash: '/?v=wb2#stats#day#tier=high&lixue-east',
      snap: [320, 48, 250, 0.58, 0.18],
      checkWaveBPaths: true,
    },
    {
      file: '38-waveB-kunlun-8sector-people.png',
      hash: '/?v=wb3#stats#day#tier=high&eye',
      snap: [0, -4, 48, 0.46, Math.PI + 0.15],
      checkWaveBPeople: true,
    },
    {
      file: '39-waveB-cars-horizon.png',
      hash: '/?v=wb4#stats#day#tier=high',
      snap: [168, -134, 34, 0.24, 0.35],
    },
    {
      file: '40-waveB-godrays-sunset.png',
      hash: '/?v=wb5#stats#sunset#tier=high',
      snap: [15, -45, 130, 0.2, Math.PI * 0.62],
      checkWaveBShader: true,
    },
    {
      file: '41-waveB-intro-spectator.png',
      hash: '/?v=wb6#stats#sunset#tier=high',
      checkWaveBIntro: true,
    },
    {
      file: '42-v1-glb-cars-disc.png',
      hash: '/?v=v1disc#stats#day#tier=high',
      snap: [192, 48, 1340, 0.40, Math.PI * 0.88],
      checkV1Final: true,
    },
    {
      file: '43-v100-northgate-road-popovers.png',
      hash: '/?v=v100a#stats#day#tier=ultra',
      snap: [0, -116, 48, 0.42, 0.22],
      checkV100UiAndGate: true,
    },
    {
      file: '44-v100-intro-gym-closeup.png',
      hash: '/?v=v100b#stats#sunset#tier=ultra',
      checkV100IntroGym: true,
    },
    {
      file: '45-v100-drive-drag-cam.png',
      hash: '/?v=v100c#stats#day#tier=ultra&drive',
      checkV100DriveDrag: true,
    },
    {
      file: '46-goal-northgate-arc-marble.png',
      hash: '/?v=goala#stats#day#tier=ultra',
      snap: [0, -142, 64, 0.62, Math.PI + 0.22],
      checkGoalRoadLamps: true,
    },
    {
      file: '47-goal-intro-canteen-red.png',
      hash: '/?v=goalb#stats#sunset#tier=ultra',
      checkGoalIntroProgress: 0.485,
    },
    {
      file: '48-goal-intro-hongyi-motto.png',
      hash: '/?v=goalc#stats#sunset#tier=ultra',
      checkGoalIntroProgress: 0.545,
    },
    {
      file: '49-goal-intro-dorms-gym.png',
      hash: '/?v=goald#stats#sunset#tier=ultra',
      checkGoalIntroProgress: 0.602,
    },
    {
      file: '50-goal-intro-panorama.png',
      hash: '/?v=goale#stats#sunset#tier=ultra',
      checkGoalIntroProgress: 0.990,
    },
    {
      file: '51-polish-dorm-preset-nw.png',
      hash: '/?v=pol1#stats#day#tier=ultra',
      checkPolishPresets: true,
    },
    {
      file: '52-polish-lixue-shift-b1b2-green.png',
      hash: '/?v=pol2#stats#day#tier=ultra',
      snap: [0, 128, 138, 0.52, Math.PI + 0.16],
      checkPolishLixueShift: true,
    },
    {
      file: '53-polish-northgate-barriers.png',
      hash: '/?v=pol3#stats#day#tier=ultra&drive',
      checkPolishGateBarriers: true,
    },
    {
      file: '54-polish-tier-ultra-sunset.png',
      hash: '/?v=pol4#stats#sunset#tier=ultra',
      snap: [-5, 10, 95, 0.05, Math.PI * 0.5],
      setSunsetHour: 17.75,
    },
    {
      file: '55-polish-tier-high-sunset.png',
      hash: '/?v=pol5#stats#sunset#tier=high',
      snap: [-5, 10, 95, 0.05, Math.PI * 0.5],
      setSunsetHour: 17.75,
    },
    {
      file: '56-v100-tier-popover-author.png',
      hash: '/?v=pol6#stats#day#tier=ultra',
      snap: [0, -138, 72, 0.24, Math.PI + 0.14],
      checkV100TierAndAuthor: true,
    },
    {
      file: '57-v100-immersive-mode.png',
      hash: '/?v=pol7#stats#day#tier=ultra',
      snap: [0, -10, 145, 0.18, Math.PI + 0.18],
      checkV100Immersive: true,
    },
    {
      file: '58-bugfix-intro-active-popovers.png',
      hash: '/?v=bugfix58',
      fullNavigate: true,
      checkIntroActiveRealClicks: true,
    },
    {
      file: '59-intro-lixue-north-face.png',
      hash: '/?v=route59#stats#sunset#tier=ultra',
      checkGoalIntroProgress: 0.415,
    },
    {
      file: '60-fps-white-crosshair.png',
      hash: '/?v=cross60#stats#day#tier=ultra',
      checkFpsCrosshair: true,
    },
    {
      file: '61-library-4stairs-2f.png',
      hash: '/?v=u61#stats#day#tier=ultra',
      snap: [-222, -55, 92, 0.28, 0.62],
      checkLibrary4Stairs: true,
    },
    {
      file: '62-hongyi-south-gate.png',
      hash: '/?v=u62#stats#day#tier=ultra',
      snap: [185, -38, 25, 0.14, -0.22],
    },
    {
      file: '63-liuyuan13-sw-turnstile.png',
      hash: '/?v=u63#stats#day#tier=ultra',
      snap: [302, -34, 24, 0.22, -0.45],
      checkLiuyuanSwEntry: true,
    },
    {
      file: '64-liuyuan46-west-facade.png',
      hash: '/?v=u64#stats#day#tier=ultra',
      snap: [296, 65, 38, 0.18, -Math.PI * 0.42],
    },
    {
      file: '65-water-xiangsi-50cm-basin.png',
      hash: '/?v=u65#stats#day#tier=ultra',
      snap: [215, 165, 28, 0.30, 0.55],
    },
    {
      file: '66-water-west-ponds-basin.png',
      hash: '/?v=u66#stats#day#tier=ultra',
      snap: [-143, -52, 34, 0.36, 0.48],
    },
    {
      file: '67-realistic-autumn-sunset.png',
      hash: '/?v=u67#stats#sunset#tier=ultra',
      snap: [20, -20, 145, 0.22, Math.PI * 0.72],
    },
    {
      file: '68-mobile-portrait-390x844.png',
      hash: '/?v=mob68#day#tier=medium',
      fullNavigate: true,
      emulateMobile: { width: 390, height: 844, deviceScaleFactor: 2 },
      checkMobilePortrait: true,
    },
    {
      file: '69-mobile-landscape-844x390.png',
      hash: '/?v=mob69#day#tier=medium&drive',
      fullNavigate: true,
      emulateMobile: { width: 844, height: 390, deviceScaleFactor: 2 },
      checkMobileLandscape: true,
    },
    {
      file: '70-zfight-lamps-dorms-shops.png',
      hash: '/?v=u70#stats#day#tier=ultra',
      fullNavigate: true,
      snap: [295, 10, 42, 0.14, Math.PI + 0.12],
      checkUltraV200A: true,
    },
    {
      file: '71-library-teaching-clean.png',
      hash: '/?v=u71#stats#day#tier=ultra',
      snap: [-110, -52, 78, 0.24, 0.55],
    },
    {
      file: '72-dorms-night-shops-audio.png',
      hash: '/?v=u72#stats#night#tier=ultra',
      snap: [295, 10, 38, 0.12, Math.PI + 0.08],
      checkUltraV200Audio: true,
    },
    {
      file: '73-oasis-kunlun-streaming.png',
      hash: '/?v=u73#stats#sunset#tier=ultra',
      snap: [192, -80, 420, 0.22, Math.PI],
      checkUltraV200Zones: true,
    },
    {
      file: '74-v110-northgate-complete.png',
      hash: '/?v=u74#stats#day#tier=ultra',
      snap: [0, -135, 72, 0.22, Math.PI + 0.08],
    },
    {
      file: '75-v110-dorms-real-shops.png',
      hash: '/?v=u75#stats#day#tier=ultra',
      snap: [302, 16, 26, 0.08, Math.PI + 0.14],
    },
    {
      file: '76-v110-author-people-audio.png',
      hash: '/?v=u76#stats#day#tier=ultra',
      snap: [0, 0, 66, 0.38, Math.PI + 0.18],
      checkV110Full: true,
    },
  ];

  const report = [];
  let a11yReport = null;

  for (let si = 0; si < shots.length; si++) {
    const s = shots[si];
    if (s.emulateMobile) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: s.emulateMobile.width,
        height: s.emulateMobile.height,
        deviceScaleFactor: s.emulateMobile.deviceScaleFactor || 2,
        mobile: true,
      });
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    } else if (si > 0 && shots[si - 1].emulateMobile) {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
    }
    if (si < 3 || s.fullNavigate) {
      const url = `http://127.0.0.1:${port}${s.hash}`;
      await cdp.send('Page.navigate', { url });
    } else {
      const nextHash = s.hash.slice(s.hash.indexOf('#'));
      await cdp.evalJs(`window.location.hash = ${JSON.stringify(nextHash)}; true;`);
    }

    // Wait for __campus readiness (+ avatar if testing 3rd person)
    const deadline = Date.now() + 12000;
    let state = null;
    while (Date.now() < deadline) {
      await delay(300);
      state = await cdp.evalJs(`(() => {
        const c = window.__campus;
        if (!c) return null;
        return { probe: c.probe(), avatar: c.avatar() };
      })()`);
      if (state) {
        if (!s.waitAvatar) break;
        if (state.avatar?.ready && state.avatar?.visible && state.avatar?.gender === s.waitAvatar) break;
      }
    }
    assert.ok(state, `Timed out waiting for __campus on ${s.file}`);
    await cdp.evalJs(`new Promise((res) => {
      let n = 0;
      let finished = false;
      const done = () => { if (!finished) { finished = true; clearTimeout(guard); res(true); } };
      const guard = setTimeout(done, 4000);
      function step() {
        if (finished) return;
        n++;
        const ls = document.getElementById('loadScreen');
        const hidden = !ls || ls.style.display === 'none';
        if (n >= 8 && hidden) done();
        else requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    })`);
    await delay(750);

    if (s.snap) {
      await cdp.evalJs(`window.__campus.snap(${s.snap.join(', ')}); true;`);
      await delay(350);
    }
    state = await cdp.evalJs(`({ probe: window.__campus.probe(), avatar: window.__campus.avatar(), gpu: window.__campus.deviceProfile().gpuName })`);
    if (s.checkLixueWalk) {
      const walkCheck = await cdp.evalJs(`({
        eastBridge1F: window.__campus.canStand(52, 171),
        courtyardWalkway: window.__campus.canStand(0, 171),
        westBridge1F: window.__campus.canStand(-52, 171),
        pergolaPlaza: window.__campus.canStand(22, 188),
        lectureHall: window.__campus.canStand(0, 188),
        eastSmallHall: window.__campus.canStand(44, 189)
      })`);
      assert.equal(walkCheck.eastBridge1F.safe, true, 'East 1F suspended bridge should be walkable');
      assert.equal(walkCheck.courtyardWalkway.safe, true, 'North 12m E-W courtyard walkway should be walkable');
      assert.equal(walkCheck.westBridge1F.safe, true, 'West 1F suspended bridge should be walkable');
      assert.equal(walkCheck.pergolaPlaza.safe, true, 'East pergola courtyard plaza should be walkable');
      assert.equal(walkCheck.lectureHall.safe, false, 'Central lecture hall body should block entry');
      assert.equal(walkCheck.eastSmallHall.safe, false, 'East inset 6F small hall block should block entry');
    }
    if (s.checkSportsWalk) {
      const sportsCheck = await cdp.evalJs(`(() => {
        const sq2 = Math.SQRT1_2;
        const sx0 = 618 + (-23.4 - 10.5) * sq2;
        const sz0 = 46 + (23.4 - 10.5) * sq2;
        const climb = [];
        let feet = 0;
        for (let i = 0; i < 16; i++) {
          const d = (i + 0.5) * 0.72;
          const res = window.__campus.canStand(sx0 + d * sq2, sz0 + d * sq2, feet);
          climb.push(res);
          feet = res.ground;
        }
        const vomitory = [];
        let vf = 0;
        for (const vx of [456.6, 456.2, 455.8, 455.4, 455.0, 454.6, 451.5, 448.5, 448.0, 447.6, 447.1, 446.6, 446.1, 445.6, 443.5]) {
          const res = window.__campus.canStand(vx, 79.0, vf);
          vomitory.push({ x: vx, ...res });
          vf = res.ground;
        }
        return {
          gymSouthSafe: window.__campus.canStand(576, 134),
          climb,
          terrace2F: window.__campus.canStand(608, 70, 4.32),
          terraceRailBlocked: window.__campus.canStand(596, 63.1, 4.32),
          vomitory,
          westFieldApron: window.__campus.canStand(-270.5, 102),
          libraryWestFieldGap: window.__campus.canStand(-234, 10),
          gate2Passable: window.__campus.canStand(620, -136.5),
          libraryWestNoLake: window.__campus.canStand(-262, -55),
          waterGardenNorthWet: window.__campus.canStand(-143, -52),
          waterGardenSouthWet: window.__campus.canStand(-143, 56),
        };
      })()`);
      assert.equal(sportsCheck.gymSouthSafe.safe, true, 'Gym south safe spot should stay unobstructed');
      assert.equal(sportsCheck.climb.every((st) => st.safe), true, 'All 16 diagonal grand staircase steps should be walkable');
      assert.equal(sportsCheck.climb[15].ground, 4.32, 'Diagonal top step should reach 2F terrace at y=4.32');
      assert.equal(sportsCheck.terrace2F.ground, 4.32, '2F connecting terrace ground should be y=4.32');
      assert.equal(sportsCheck.terrace2F.safe, true, '2F connecting terrace center should be walkable');
      assert.notEqual(sportsCheck.terraceRailBlocked.block, null, '2F glass balustrade should block walking off edge');
      assert.equal(sportsCheck.vomitory.every((v) => v.safe), true, 'West grandstand vomitory portal should be passable end-to-end');
      assert.equal(sportsCheck.vomitory[6].ground, 1.8, 'Vomitory mid-deck under stone bridge should be at VIP elevation 1.8m');
      assert.equal(sportsCheck.westFieldApron.safe, true, 'West sports field apron should have no erroneous stand');
      assert.equal(sportsCheck.libraryWestFieldGap.safe, true, 'Gap between Library and shifted West field should be walkable');
      assert.equal(sportsCheck.gate2Passable.safe, true, 'A14 Gate 2 portal at (620, -136.5) should be passable');
      assert.equal(sportsCheck.libraryWestNoLake.safe, true, 'Library West lawn should have no lake obstacle');
      assert.equal(sportsCheck.waterGardenNorthWet.safe, false, 'Library East water garden north pond should block walking into water');
      assert.equal(sportsCheck.waterGardenSouthWet.safe, false, 'B1 West water pond should block walking into water');
    }
    if (s.checkDormWalk) {
      const dormCheck = await cdp.evalJs(`({
        northRecessPortal: window.__campus.canStand(325.0, -92.0),
        eastConnPortal: window.__campus.canStand(338.0, -65.0),
        westOuterWingSolid: window.__campus.canStand(302.0, -65.0),
        crossBarWestPassage: window.__campus.canStand(310.0, -65.0),
        crossBarEastSolid: window.__campus.canStand(325.0, -65.0),
        southCenterSolid: window.__campus.canStand(320.0, -35.0),
        swTurnstileNook: window.__campus.canStand(299.6, -32.2),
        northCourtyard: window.__campus.canStand(320.0, -79.0),
        crossAlleyBridge: window.__campus.canStand(292.5, -35.5),
        northSolidWing: window.__campus.canStand(302.0, -82.0),
        eastPergolaNorth: window.__campus.canStand(341.0, 47.88),
        southNorthCourtyard: window.__campus.canStand(328.0, 47.88),
        eastPergolaSouth: window.__campus.canStand(341.0, 82.12),
        southWestSpineWall: window.__campus.canStand(302.5, 65.0),
      })`);
      assert.equal(dormCheck.northRecessPortal.safe, true, 'A6 North 1F iron-mesh gate opening should remain walkable');
      assert.equal(dormCheck.eastConnPortal.safe, true, 'A6 East 1F iron-mesh gate opening should remain walkable');
      assert.equal(dormCheck.westOuterWingSolid.safe, false, 'A6 West outer wing 1F should be solid');
      assert.equal(dormCheck.crossBarWestPassage.safe, true, 'A6 central cross-bar West 1F side should allow N-S passage');
      assert.equal(dormCheck.crossBarEastSolid.safe, false, 'A6 central cross-bar East 1F side should be solid');
      assert.equal(dormCheck.southCenterSolid.safe, false, 'A6 South 1F center should be solid/continuous');
      assert.equal(dormCheck.swTurnstileNook.safe, true, 'A6 SW corner 1F 8-turnstile entrance should be recessed/open');
      assert.equal(dormCheck.northCourtyard.safe, true, 'A6 North courtyard center walkway should be walkable');
      assert.equal(dormCheck.crossAlleyBridge.safe, true, 'A5-A6 1F cross-alley bridge underside should be passable');
      assert.equal(dormCheck.northSolidWing.safe, false, 'A6 West solid wing wall should block entry');
      assert.equal(dormCheck.eastPergolaNorth.safe, true, 'B4 East 1F pergola north opening should be passable');
      assert.equal(dormCheck.southNorthCourtyard.safe, true, 'B4 North courtyard floor should be walkable');
      assert.equal(dormCheck.eastPergolaSouth.safe, true, 'B4 East 1F pergola south opening should be passable');
      assert.equal(dormCheck.southWestSpineWall.safe, false, 'B4 West solid spine wall should block entry');
    }
    if (s.checkWave3c) {
      const w3c = await cdp.evalJs(`({
        dormRoad12: window.__campus.canStand(292.5, -60),
        dormRoad23: window.__campus.canStand(347.5, -60),
        dormRoad65: window.__campus.canStand(292.5, 61.5),
        dormRoad54: window.__campus.canStand(347.5, 61.5),
        dormBridge12: window.__campus.canStand(292.5, -35.5),
        hongyiGarageRamp: window.__campus.canStand(208.5, -95.0),
        eastFlagCenter: window.__campus.canStand(490, 53.63),
        westFlagCenter: window.__campus.canStand(-198.6, 102),
        a11Solid: window.__campus.canStand(212, 65),
        b7Solid: window.__campus.canStand(-234, 200),
        memorialWall: window.__campus.canStand(205, 130),
        neBoardwalk: window.__campus.canStand(358, 164, 0.58),
        neBridgeCrown: window.__campus.canStand(352, 152, 1.38),
        swBridgeCrown: window.__campus.canStand(228, 194, 1.38),
      })`);
      assert.equal(w3c.dormRoad12.safe, true, 'N-S road between A5 and A6 should be clear');
      assert.equal(w3c.dormRoad23.safe, true, 'N-S road between A6 and A7 should be clear');
      assert.equal(w3c.dormRoad65.safe, true, 'N-S road between B3 and B4 should be clear');
      assert.equal(w3c.dormRoad54.safe, true, 'N-S road between B4 and B5 should be clear');
      assert.equal(w3c.dormBridge12.safe, true, 'North 1F cross-alley bridge underside above road should be passable');
      assert.equal(w3c.hongyiGarageRamp.safe, false, 'Hongyi NE North-facing garage portal should have collision');
      assert.equal(w3c.eastFlagCenter.safe, false, 'East field north D-zone flagpole should have collision');
      assert.equal(w3c.westFlagCenter.safe, false, 'West field east-center flagpole should have collision');
      assert.equal(w3c.a11Solid.safe, false, 'A11 Boiler building should block entry');
      assert.equal(w3c.b7Solid.safe, false, 'B7 Logistics building should block entry');
      assert.equal(w3c.memorialWall.safe, false, 'Xiangsi Lake Memorial Wall should block entry');
      assert.equal(w3c.neBoardwalk.safe, true, 'NE timber boardwalk should be walkable over lake edge');
      assert.equal(w3c.neBoardwalk.ground, 0.58, 'NE timber boardwalk deck ground should be y=0.58');
      assert.equal(w3c.neBridgeCrown.safe, true, 'NE stone arch bridge crown should be walkable over water');
      assert.equal(w3c.neBridgeCrown.ground, 1.38, 'NE stone arch bridge crown ground should be y=1.38');
      assert.equal(w3c.swBridgeCrown.safe, true, 'SW stone arch bridge crown should be walkable over water');
      assert.equal(w3c.swBridgeCrown.ground, 1.38, 'SW stone arch bridge crown ground should be y=1.38');
    }
    if (s.checkWaveA) {
      const waChecks = await cdp.evalJs(`(() => {
        const subBefore = window.__campus.getOrbitSubMode();
        if (subBefore !== 'orbit') document.getElementById('btnSpectatorToggle').click();
        const subAfter = window.__campus.getOrbitSubMode();
        const before = window.__campus.player();
        const panBtn = document.getElementById('btnPanTool');
        panBtn.click();
        const panLabel = panBtn.textContent.trim();
        return {
          subBefore,
          subAfter,
          before,
          panLabel,
          southRoadCenter: window.__campus.canStand(0, 240),
          southRoadEast: window.__campus.canStand(285, 240),
          lixueEastLink: window.__campus.canStand(146, 190),
          lixueWestWater: window.__campus.canStand(-112, 186),
          lixueWestDeck: window.__campus.canStand(-78.5, 186, 0.46),
          minimapWidth: document.getElementById('minimapCanvas').width,
        };
      })()`);
      assert.equal(waChecks.subBefore, 'spectator', 'Default orbit sub-mode should be Minecraft spectator');
      assert.equal(waChecks.subAfter, 'orbit', 'Spectator toggle button should switch to orbit overview');
      assert.equal(waChecks.panLabel, '视角: 平移', 'Pan tool button should toggle to pan mode');
      assert.equal(waChecks.southRoadCenter.safe, true, 'New South ring road center should be walkable');
      assert.equal(waChecks.southRoadEast.safe, true, 'New South ring road south of Xiangsi Lake should be walkable');
      assert.equal(waChecks.lixueEastLink.safe, true, 'Continuous N-S road East of Lixue should reach South road');
      assert.equal(waChecks.lixueWestWater.safe, false, 'Lixue West Small Lake center should block walking');
      assert.equal(waChecks.lixueWestDeck.safe, true, 'Lixue West Small Lake viewing deck should be walkable');
      assert.equal(waChecks.minimapWidth, 432, 'Upgraded minimap canvas should use 432x216 full-campus aspect');

      // Simulate real mouse drag in pan mode to verify focus target moves
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 720, y: 450, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 560, y: 360, buttons: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 420, y: 290, buttons: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 420, y: 290, button: 'left', clickCount: 1 });
      await delay(200);
      const afterPan = await cdp.evalJs(`(() => {
        const after = window.__campus.player();
        document.getElementById('btnPanTool').click();
        document.getElementById('btnAuthor').click();
        const dlg = document.getElementById('authorModal');
        const txt = dlg.textContent.replace(/\\s+/g, ' ').trim();
        return {
          after,
          authorOpen: dlg.open === true,
          authorHasName: txt.includes('测绘202502班') && txt.includes('程一峰'),
        };
      })()`);
      const panShift = Math.hypot(afterPan.after.x - waChecks.before.x, afterPan.after.z - waChecks.before.z);
      assert.ok(panShift > 5, `Dragging in pan mode should pan focusTarget (>5m, got ${panShift.toFixed(1)}m)`);
      assert.equal(afterPan.authorOpen, true, 'Clicking Author button should open native authorModal dialog');
      assert.equal(afterPan.authorHasName, true, 'Author modal should show polished Cheng Yifeng credit copy');
      await delay(250);
    }
    if (s.checkWaveBMemorial) {
      const wbMem = await cdp.evalJs(`({
        canteenWestRoad: window.__campus.canStand(146, 18),
        memorialSolid: window.__campus.canStand(205, 130),
        heroStudents: window.__campus.heroStudentsCount(),
      })`);
      assert.equal(wbMem.canteenWestRoad.safe, true, 'A10 Canteen West road at x=146 should remain uncovered and walkable');
      assert.equal(wbMem.memorialSolid.safe, false, 'Flipped Xiangsi Lake Memorial Wall should stay solid');
    }
    if (s.checkWaveBPaths) {
      const wbPaths = await cdp.evalJs(`({
        neStraight: window.__campus.canStand(480, 0),
        neConcave: window.__campus.canStand(595, -62),
        eastGardenWalk: window.__campus.canStand(98, 175),
        pingPongArea: window.__campus.canStand(98, 142),
      })`);
      assert.equal(wbPaths.neStraight.safe, true, 'East Sports Field North straight road at (480, 0) should be walkable');
      assert.equal(wbPaths.neConcave.safe, true, 'NE road concave North bend at (595, -62) should be walkable');
      assert.equal(wbPaths.eastGardenWalk.safe, true, 'Lixue East Garden at (98, 175) should be open & walkable');
      assert.equal(wbPaths.pingPongArea.safe, true, 'Ping-pong plaza at (98, 142) should remain clear');
    }
    if (s.checkWaveBPeople) {
      const heroes = await cdp.evalJs(`window.__campus.heroStudentsCount()`);
      assert.ok(heroes >= 8, `High tier should render >=8 skeletal GLB students (got ${heroes})`);
    }
    if (s.checkWaveBShader) {
      await cdp.evalJs(`window.__campus.setShaderEnhanced(true); true;`);
      await delay(300);
    }
    if (s.checkWaveBIntro) {
      const introStart = await cdp.evalJs(`(() => {
        window.__campus.startIntro(0.08);
        return window.__campus.introState();
      })()`);
      assert.equal(introStart.active, true, 'startIntro(0.08) should activate 55s intro tour');
      assert.equal(introStart.duration, 55, 'Intro duration should be 55s');
      await delay(450);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await delay(120);
      const introAfter = await cdp.evalJs(`(() => {
        const st = window.__campus.introState();
        const hudRoot = document.getElementById('hudRoot');
        const labelsLayer = document.getElementById('labelsLayer');
        const hint = document.getElementById('introHint');
        return {
          elapsed: st.elapsed,
          startElapsed: ${introStart.elapsed},
          introBarExists: document.getElementById('introBar') !== null,
          hudImmersive: hudRoot.classList.contains('immersive-mode') || hudRoot.classList.contains('intro-immersive'),
          labelsImmersive: labelsLayer.classList.contains('immersive-mode') || labelsLayer.classList.contains('intro-immersive'),
          topBarVisible: (document.querySelector('.hud-top')?.getBoundingClientRect().height || 0) > 20,
          paused: st.paused,
          hintText: hint ? hint.textContent.trim() : '',
        };
      })()`);
      assert.ok(introAfter.elapsed > introAfter.startElapsed + 0.1, 'Intro tour elapsed time should advance');
      assert.equal(introAfter.introBarExists, false, '#introBar should remain removed');
      assert.equal(introAfter.hudImmersive, false, 'Cinematic intro must keep HUD visible (not immersive)');
      assert.equal(introAfter.labelsImmersive, false, 'Cinematic intro must keep building labels visible');
      assert.equal(introAfter.topBarVisible, true, 'HUD top bar should remain interactive during intro');
      assert.equal(introAfter.paused, true, 'Pressing Space should pause the intro');
      assert.ok(introAfter.hintText.includes('已暂停'), 'Subtle hint should reflect paused state when paused via Space');
    }
    if (s.checkV1Final) {
      const v1 = await cdp.evalJs(`(async () => {
        const t0 = Date.now();
        while (!window.__campus.vehicleGlbsLoaded() && Date.now() - t0 < 4000) {
          await new Promise((r) => setTimeout(r, 100));
        }
        const labels = window.__campus.labelsList();
        const ppl = window.__campus.peopleList();
        const iconHref = document.querySelector('link[rel="icon"]')?.getAttribute('href') || '';
        const roadX = [-165, 146, 225, 430];
        const roadZ = [-110, 113, 240];
        const onRoadCenter = ppl.filter((p) => {
          const hitX = roadX.some((rx) => Math.abs(p.x - rx) < 3.0) && p.z > -115 && p.z < 233;
          const hitZ = roadZ.some((rz) => Math.abs(p.z - rz) < 3.0) && p.x > -280 && p.x < 660;
          return hitX || hitZ;
        });
        return {
          vehicleGlbsLoaded: window.__campus.vehicleGlbsLoaded(),
          hasPoolZh: labels.includes('游泳馆'),
          hasGymZh: labels.includes('体育馆'),
          hasEngLabel: labels.some((l) => /NATATORIUM|GYMNASIUM/i.test(l)),
          iconHref,
          peopleCount: ppl.length,
          onRoadCount: onRoadCenter.length,
          sampleRoadHits: onRoadCenter.slice(0, 5),
        };
      })()`);
      assert.equal(v1.vehicleGlbsLoaded, true, 'All 5 Kenney CC0 vehicle GLBs must finish loading');
      assert.equal(cdp.consoleErrors.length, 0, `Expected zero console errors, got: ${JSON.stringify(cdp.consoleErrors)}`);
      assert.equal(v1.hasPoolZh, true, 'Floating labels should contain pure Chinese 游泳馆');
      assert.equal(v1.hasGymZh, true, 'Floating labels should contain pure Chinese 体育馆');
      assert.equal(v1.hasEngLabel, false, 'Floating labels must not contain English NATATORIUM/GYMNASIUM');
      assert.equal(v1.iconHref, './favicon.png', 'Page favicon link should point to ./favicon.png');
      assert.equal(v1.onRoadCount, 0, `Zero pedestrians should walk/stand on asphalt road centerlines (found: ${JSON.stringify(v1.sampleRoadHits)})`);
    }
    if (s.checkV100UiAndGate) {
      const uiGate = await cdp.evalJs(`(() => {
        const roadMid = window.__campus.canStand(0, -110);
        const roadEast = window.__campus.canStand(14, -110);
        const btnHelp = document.getElementById('btnHelp');
        const helpModal = document.getElementById('helpModal');
        btnHelp.click();
        const helpOpen = helpModal.open === true;
        helpModal.close();

        const authorBtn = document.getElementById('btnAuthor');
        const authorModal = document.getElementById('authorModal');
        authorBtn.click();
        const authorHasVer = authorModal.textContent.includes('v1.0.0');
        authorModal.close();

        const btnSettings = document.getElementById('btnSettings');
        const popSettings = document.getElementById('popSettings');
        btnSettings.click();
        const sRect = popSettings.getBoundingClientRect();

        const btnPresets = document.getElementById('btnPresets');
        const popPresets = document.getElementById('popPresets');
        btnPresets.click();
        const pRect = popPresets.getBoundingClientRect();
        const settingsDismissed = popSettings.getBoundingClientRect().height === 0;

        return {
          roadMid,
          roadEast,
          helpOpen,
          authorHasVer,
          settingsW: Math.round(sRect.width),
          settingsH: Math.round(sRect.height),
          presetsW: Math.round(pRect.width),
          presetsH: Math.round(pRect.height),
          settingsDismissed,
        };
      })()`);
      assert.equal(uiGate.roadMid.safe, true, 'North Gate south intersection at (0,-110) must stay open');
      assert.equal(uiGate.roadEast.safe, true, 'North Gate south E-W road at (14,-110) must stay clear');
      assert.equal(uiGate.helpOpen, true, 'Top-left #btnHelp must open #helpModal');
      assert.equal(uiGate.authorHasVer, true, '#authorModal must display v1.0.0');
      assert.ok(uiGate.settingsW > 200 && uiGate.settingsH > 180, `Settings popover must render unclipped (got ${uiGate.settingsW}x${uiGate.settingsH})`);
      assert.ok(uiGate.presetsW > 200 && uiGate.presetsH > 120, `Presets popover must render unclipped (got ${uiGate.presetsW}x${uiGate.presetsH})`);
      assert.equal(uiGate.settingsDismissed, true, 'Opening #popPresets should auto-dismiss #popSettings via popover=auto');
    }
    if (s.checkV100IntroGym) {
      const gymIntro = await cdp.evalJs(`(() => {
        window.__campus.startIntro(0.712);
        window.__campus.pauseIntro();
        return window.__campus.introState();
      })()`);
      assert.equal(gymIntro.active, true, 'Act 4 intro should activate cleanly');
      assert.ok(gymIntro.chapterTitle.includes('体育馆'), `Act 4 intro should highlight Gymnasium (got ${gymIntro.chapterTitle})`);
      await delay(250);
    }
    if (s.checkFpsCrosshair) {
      await cdp.evalJs(`window.__campus.setMode('fps'); true;`);
      await delay(250);
      const ch = await cdp.evalJs(`(() => {
        const el = document.getElementById('crosshair');
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const bf = getComputedStyle(el, '::before');
        const af = getComputedStyle(el, '::after');
        return {
          mode: window.__campus.probe().mode,
          display: cs.display,
          w: Math.round(r.width),
          h: Math.round(r.height),
          radius: cs.borderRadius,
          bw: bf.width,
          ah: af.height,
        };
      })()`);
      assert.equal(ch.mode, 'fps', 'Should enter fps first-person mode');
      assert.equal(ch.display, 'block', 'White surveying crosshair must display immediately in fps mode');
      assert.equal(ch.w, 22, 'Crosshair width must be 22px');
      assert.equal(ch.h, 22, 'Crosshair height must be 22px');
      assert.equal(ch.radius, '0px', 'Crosshair must not be a dot');
      assert.equal(ch.bw, '22px', 'Horizontal crosshair wire must span full 22px');
      assert.equal(ch.ah, '22px', 'Vertical crosshair wire must span full 22px');
    }
    if (s.checkGoalRoadLamps) {
      const lampAudit = await cdp.evalJs(`window.__campus.lampsOnRoad()`);
      assert.equal(lampAudit.count, 0, `Zero streetlamps may stand on any campus road (hits: ${JSON.stringify(lampAudit.hits)})`);
    }
    if (typeof s.checkGoalIntroProgress === 'number') {
      await cdp.evalJs(`(() => {
        window.__campus.startIntro(${s.checkGoalIntroProgress});
        window.__campus.pauseIntro();
        return window.__campus.introState();
      })()`);
      await delay(250);
    }
    if (s.checkV100DriveDrag) {
      await delay(300);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 720, y: 450, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 580, y: 425, buttons: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 450, y: 405, buttons: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 450, y: 405, button: 'left', clickCount: 1 });
      await delay(120);
      const dragRes = await cdp.evalJs(`window.__campus.driveCam()`);
      assert.ok(Math.abs(dragRes.yawOff) > 0.35, `Dragging in drive mode must orbit camera (>0.35 rad, got ${dragRes.yawOff})`);
    }
    if (typeof s.setSunsetHour === 'number') {
      await cdp.evalJs(`window.__campus.setTime(${s.setSunsetHour}); true;`);
      await delay(550);
    }
    if (s.checkPolishPresets) {
      const pol = await cdp.evalJs(`(() => {
        const chips = Array.from(document.querySelectorAll('#presetGrid button')).map(b => b.textContent.trim());
        const dormBtn = Array.from(document.querySelectorAll('#presetGrid button')).find(b => b.textContent.trim() === '榴园宿舍');
        dormBtn?.click();
        return {
          chips,
          hasFireworkBtn: document.getElementById('actFirework') !== null,
          helpHasClass: document.getElementById('btnHelp')?.classList.contains('help-btn') ?? false,
          lampsOnRoad: window.__campus.lampsOnRoad().count,
        };
      })()`);
      assert.equal(pol.chips.includes('西运动场'), true, 'Presets must include 西运动场');
      assert.equal(pol.chips.includes('西球场'), false, 'Presets must remove 西球场');
      assert.equal(pol.chips.includes('后勤水系'), false, 'Presets must remove 后勤水系');
      assert.equal(pol.chips.includes('图书水院'), false, 'Presets must remove 图书水院');
      assert.equal(pol.hasFireworkBtn, false, 'Settings must remove #actFirework button');
      assert.equal(pol.helpHasClass, true, '#btnHelp must carry .help-btn accent class');
      assert.equal(pol.lampsOnRoad, 0, 'Zero lamps may stand on any campus road');
      await delay(900);
    }
    if (s.checkPolishLixueShift) {
      const lx = await cdp.evalJs(`({
        roadClear: window.__campus.canStand(0, 113),
        ijutSolid: window.__campus.canStand(0, 126),
        southRoadClear: window.__campus.canStand(0, 240),
        b1PlazaOpen: window.__campus.canStand(-78, 76),
      })`);
      assert.equal(lx.roadClear.safe, true, 'E-W road at z=113 north of Lixue must be completely clear');
      assert.equal(lx.ijutSolid.safe, false, 'I❤XJUT at z=126 must stand cleanly south of z=113 road');
      assert.equal(lx.southRoadClear.safe, true, 'Shifted south ring road at z=240 must be walkable');
      assert.equal(lx.b1PlazaOpen.safe, true, 'Open plaza between B1 south wing and greenery must remain walkable');
    }
    if (s.checkPolishGateBarriers) {
      await cdp.evalJs(`(() => {
        window.__campus.teleport(20, -122);
        window.__campus.setYaw(0);
        return true;
      })()`);
      await delay(750);
      const gb = await cdp.evalJs(`({
        centerRail: window.__campus.canStand(0, -133),
        westLane: window.__campus.canStand(-20, -133),
        eastLane: window.__campus.canStand(20, -133),
        barriers: window.__campus.gateBarriers(),
      })`);
      assert.equal(gb.centerRail.safe, false, 'North Gate center portal railing must block entry');
      assert.equal(gb.westLane.safe, true, 'North Gate west side vehicle lane x=-20 must be passable');
      assert.equal(gb.eastLane.safe, true, 'North Gate east side vehicle lane x=+20 must be passable');
      assert.ok(gb.barriers.some((b) => b.open && b.angle > 0.75), `Nearby vehicle/avatar must trigger gate barrier lift (got ${JSON.stringify(gb.barriers)})`);
    }
    if (s.checkV100TierAndAuthor) {
      const tierRes = await cdp.evalJs(`(() => {
        const btnTier = document.getElementById('btnTier');
        const popTier = document.getElementById('popTier');
        btnTier.click();
        const rect = popTier.getBoundingClientRect();
        popTier.querySelector('[data-tier="high"]').click();
        const afterHigh = window.__campus.probe().tier;
        btnTier.click();
        popTier.querySelector('[data-tier="ultra"]').click();
        const afterUltra = window.__campus.probe().tier;
        btnTier.click();

        const authorText = document.querySelector('#authorModal .author-card')?.textContent.replace(/\\s+/g, ' ').trim() || '';
        const hasBuildDate = authorText.includes('2026/12/6');
        const hasVersion = authorText.includes('v1.1.0');
        const hasUptime = /已安全运行\\s*\\d+\\s*天/.test(authorText);
        const removedOldClassMeta = !authorText.includes('测绘工程 202502 班');
        return {
          rectW: Math.round(rect.width),
          rectH: Math.round(rect.height),
          afterHigh,
          afterUltra,
          hasBuildDate,
          hasVersion,
          hasUptime,
          removedOldClassMeta,
          hasImmersiveBtn: document.getElementById('btnImmersive') !== null,
        };
      })()`);
      assert.ok(tierRes.rectW >= 180 && tierRes.rectH >= 130, `Tier popover must render unclipped (got ${tierRes.rectW}x${tierRes.rectH})`);
      assert.equal(tierRes.afterHigh, 'high', 'Clicking 高画质 option in #popTier must switch tier to high');
      assert.equal(tierRes.afterUltra, 'ultra', 'Clicking 影视 option in #popTier must switch tier to ultra');
      assert.equal(tierRes.hasBuildDate, true, '#authorModal must include build date 2026/12/6');
      assert.equal(tierRes.hasVersion, true, '#authorModal must include v1.1.0');
      assert.equal(tierRes.hasUptime, true, '#authorModal must show 已安全运行 N 天');
      assert.equal(tierRes.removedOldClassMeta, true, 'Author meta chip should replace 测绘工程 202502 班 with 2026/12/6');
      assert.equal(tierRes.hasImmersiveBtn, true, 'Dedicated #btnImmersive button must exist on top-right bar');
      await delay(200);
    }
    if (s.checkV100Immersive) {
      const imm = await cdp.evalJs(`(() => {
        document.getElementById('btnImmersive').click();
        const hudRoot = document.getElementById('hudRoot');
        const labelsLayer = document.getElementById('labelsLayer');
        const exitBtn = document.getElementById('btnExitImmersive');
        const exitRect = exitBtn.getBoundingClientRect();
        return {
          isImmersive: window.__campus.isImmersive(),
          hudClass: hudRoot.classList.contains('immersive-mode'),
          labelsClass: labelsLayer.classList.contains('immersive-mode'),
          exitW: Math.round(exitRect.width),
          exitH: Math.round(exitRect.height),
        };
      })()`);
      assert.equal(imm.isImmersive, true, 'Clicking #btnImmersive must enable immersive mode');
      assert.equal(imm.hudClass, true, '#hudRoot must carry .immersive-mode');
      assert.equal(imm.labelsClass, true, '#labelsLayer must carry .immersive-mode');
      assert.ok(imm.exitW >= 40 && imm.exitH >= 24, `Exit immersive button must remain accessible (got ${imm.exitW}x${imm.exitH})`);
      await delay(550);
    }
    if (s.checkIntroActiveRealClicks) {
      await delay(500);

      const realClickSelector = async (sel) => {
        const box = await cdp.evalJs(`(() => {
          const el = document.querySelector(${JSON.stringify(sel)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
        })()`);
        assert.ok(box && box.w > 4 && box.h > 4, `Element ${sel} must be visible for real mouse click (got ${JSON.stringify(box)})`);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
      };

      const checkOpenAfterFrames = async (btnSel, popSel) => {
        await delay(350);
        return cdp.evalJs(`(() => {
          const btn = document.querySelector(${JSON.stringify(btnSel)});
          const pop = document.querySelector(${JSON.stringify(popSel)});
          const br = btn.getBoundingClientRect();
          const pr = pop.getBoundingClientRect();
          return {
            open: pop.matches(':popover-open') || pop.classList.contains('open'),
            w: Math.round(pr.width),
            h: Math.round(pr.height),
            top: Math.round(pr.top),
            left: Math.round(pr.left),
            right: Math.round(pr.right),
            bottom: Math.round(pr.bottom),
            btnBottom: Math.round(br.bottom),
            btnLeft: Math.round(br.left),
            btnRight: Math.round(br.right),
            introActive: window.__campus.introState().active,
          };
        })()`);
      };

      // Clean load without hash must arrive calmly at North Gate (intro inactive) and ALL top buttons must work via real clicks!
      const cleanEntry = await cdp.evalJs(`({ introActive: window.__campus.introState().active, cam: window.__campus.probe().cam })`);
      assert.equal(cleanEntry.introActive, false, 'Clean no-hash page load must start calmly at North Gate without auto-intro');
      assert.ok(cleanEntry.cam.z < -150, `Clean arrival camera must face North Gate from north side (z=${cleanEntry.cam.z})`);

      // Verify ALL top modal/action buttons open & close cleanly before starting on-demand intro
      await realClickSelector('#btnAuthor');
      await delay(180);
      assert.equal(await cdp.evalJs(`document.getElementById('authorModal').open`), true, 'Real click on #btnAuthor must open #authorModal');
      await realClickSelector('#btnAuthorVer');
      await delay(160);
      assert.equal(await cdp.evalJs(`!document.getElementById('authorChangelog').hidden`), true, 'Real click on #btnAuthorVer must expand #authorChangelog');
      await realClickSelector('#authorClose');
      await delay(150);
      assert.equal(await cdp.evalJs(`document.getElementById('authorModal').open`), false, 'Clicking #authorClose must close #authorModal');

      await realClickSelector('#btnHelp');
      await delay(180);
      assert.equal(await cdp.evalJs(`document.getElementById('helpModal').open`), true, 'Real click on #btnHelp must open #helpModal');
      await realClickSelector('#helpClose');
      await delay(150);
      assert.equal(await cdp.evalJs(`document.getElementById('helpModal').open`), false, 'Clicking #helpClose must close #helpModal');

      await realClickSelector('#btnAudio');
      await delay(120);
      assert.equal(await cdp.evalJs(`window.__campus.audioState().muted`), true, 'Real click on #btnAudio must toggle audio muted');
      await realClickSelector('#btnAudio');
      await delay(120);
      assert.equal(await cdp.evalJs(`window.__campus.audioState().muted`), false, 'Second click on #btnAudio must unmute audio');

      // Start on-demand intro via #btnPresets -> #btnReplayIntro, then confirm popovers stay open across frames during intro
      await realClickSelector('#btnPresets');
      await delay(200);
      await realClickSelector('#btnReplayIntro');
      await delay(250);
      assert.equal(await cdp.evalJs(`window.__campus.introState().active`), true, 'Clicking #btnReplayIntro must start 55s intro on demand');

      // 1. #btnTier -> #popTier during active intro + real option clicks
      await realClickSelector('#btnTier');
      const tierOpen = await checkOpenAfterFrames('#btnTier', '#popTier');
      assert.equal(tierOpen.open, true, '#popTier must remain open after real mouse click while intro runs');
      assert.ok(tierOpen.w >= 180 && tierOpen.h >= 130, `#popTier must render unclipped (got ${tierOpen.w}x${tierOpen.h})`);
      assert.ok(
        tierOpen.top >= tierOpen.btnBottom - 2 && tierOpen.top <= tierOpen.btnBottom + 24,
        `#popTier must open directly beneath #btnTier (top=${tierOpen.top}, btnBottom=${tierOpen.btnBottom})`
      );
      assert.ok(tierOpen.left >= 0 && tierOpen.right <= 1440, `#popTier must stay inside viewport horizontally (left=${tierOpen.left}, right=${tierOpen.right})`);
      assert.equal(tierOpen.introActive, true, 'Opening #popTier must not unexpectedly cancel active intro');

      await realClickSelector('#popTier [data-tier="high"]');
      await delay(150);
      assert.equal(await cdp.evalJs(`window.__campus.probe().tier`), 'high', 'Real click on 高画质 inside #popTier must switch tier to high');
      await realClickSelector('#btnTier');
      await delay(200);
      await realClickSelector('#popTier [data-tier="ultra"]');
      await delay(150);
      assert.equal(await cdp.evalJs(`window.__campus.probe().tier`), 'ultra', 'Real click on 影视 inside #popTier must switch tier back to ultra');

      // 2. #btnSettings -> #popSettings during active intro
      await realClickSelector('#btnSettings');
      const settingsOpen = await checkOpenAfterFrames('#btnSettings', '#popSettings');
      assert.equal(settingsOpen.open, true, '#popSettings must remain open after real mouse click while intro runs');
      assert.ok(settingsOpen.w >= 200 && settingsOpen.h >= 180, `#popSettings must render unclipped (got ${settingsOpen.w}x${settingsOpen.h})`);
      assert.ok(
        settingsOpen.top >= settingsOpen.btnBottom - 2 && settingsOpen.top <= settingsOpen.btnBottom + 24,
        `#popSettings must open directly beneath #btnSettings (top=${settingsOpen.top}, btnBottom=${settingsOpen.btnBottom})`
      );
      assert.ok(settingsOpen.left >= 0 && settingsOpen.right <= 1440, `#popSettings must stay inside viewport horizontally (left=${settingsOpen.left}, right=${settingsOpen.right})`);
      assert.equal(await cdp.evalJs(`document.getElementById('popTier').matches(':popover-open')`), false, 'Opening #popSettings must light-dismiss #popTier');
      assert.equal(settingsOpen.introActive, true, 'Opening #popSettings must not cancel active intro');

      // 3. #btnPresets -> #popPresets during active intro (leave open for screenshot)
      await realClickSelector('#btnPresets');
      const presetsOpen = await checkOpenAfterFrames('#btnPresets', '#popPresets');
      assert.equal(presetsOpen.open, true, '#popPresets must remain open after real mouse click while intro runs');
      assert.ok(presetsOpen.w >= 200 && presetsOpen.h >= 120, `#popPresets must render unclipped (got ${presetsOpen.w}x${presetsOpen.h})`);
      assert.ok(
        presetsOpen.top >= presetsOpen.btnBottom - 2 && presetsOpen.top <= presetsOpen.btnBottom + 24,
        `#popPresets must open directly beneath #btnPresets (top=${presetsOpen.top}, btnBottom=${presetsOpen.btnBottom})`
      );
      assert.ok(presetsOpen.left >= 0 && presetsOpen.right <= 1440, `#popPresets must stay inside viewport horizontally (left=${presetsOpen.left}, right=${presetsOpen.right})`);
      assert.equal(await cdp.evalJs(`document.getElementById('popSettings').matches(':popover-open')`), false, 'Opening #popPresets must light-dismiss #popSettings');
      assert.equal(presetsOpen.introActive, true, 'Opening #popPresets must not cancel active intro');
    }
    if (s.checkLibrary4Stairs) {
      const libCheck = await cdp.evalJs(`(() => {
        const climbLine = (x0, z0, ux, uz, run, n) => {
          let feet = 0;
          const steps = [];
          for (let i = 0; i < n; i++) {
            const dist = (n - 0.5 - i) * run;
            const res = window.__campus.canStand(x0 + ux * dist, z0 + uz * dist, feet);
            steps.push(res);
            feet = res.ground;
          }
          return steps;
        };
        return {
          east: climbLine(-198, -55, 1, 0, 0.72, 20),
          west: climbLine(-246, -55, -1, 0, 0.60, 20),
          north: climbLine(-222, -79, 0, -1, 0.60, 20),
          south: climbLine(-222, -31, 0, 1, 0.60, 20),
          landingE: window.__campus.canStand(-198.8, -55, 4.4),
          landingW: window.__campus.canStand(-245.2, -55, 4.4),
          landingN: window.__campus.canStand(-222, -78.2, 4.4),
          landingS: window.__campus.canStand(-222, -31.8, 4.4),
          railBlockedE: window.__campus.canStand(-198.2, -38, 4.4),
          railBlockedW: window.__campus.canStand(-245.8, -38, 4.4),
          westLawnClear: window.__campus.canStand(-262, -55, 0),
        };
      })()`);
      for (const dir of ['east', 'west', 'north', 'south']) {
        assert.equal(libCheck[dir].every((st) => st.safe), true, `Library ${dir} grand stair must be walkable on all 20 steps`);
        assert.equal(libCheck[dir][19].ground, 4.4, `Library ${dir} grand stair top step must reach 2F terrace y=4.4m`);
      }
      assert.equal(libCheck.landingE.safe && libCheck.landingE.ground === 4.4, true, 'Library East 2F landing must be walkable at y=4.4');
      assert.equal(libCheck.landingW.safe && libCheck.landingW.ground === 4.4, true, 'Library West 2F landing must be walkable at y=4.4');
      assert.equal(libCheck.landingN.safe && libCheck.landingN.ground === 4.4, true, 'Library North 2F landing must be walkable at y=4.4');
      assert.equal(libCheck.landingS.safe && libCheck.landingS.ground === 4.4, true, 'Library South 2F landing must be walkable at y=4.4');
      assert.notEqual(libCheck.railBlockedE.block, null, 'Library East 2F flanking glass guardrail must block walking off edge');
      assert.notEqual(libCheck.railBlockedW.block, null, 'Library West 2F flanking glass guardrail must block walking off edge');
      assert.equal(libCheck.westLawnClear.safe, true, 'Library West lawn at (-262, -55) must remain unobstructed');
    }
    if (s.checkLiuyuanSwEntry) {
      const swCheck = await cdp.evalJs(`(() => {
        const pts = [
          [301.8, -28.0],
          [301.8, -30.9],
          [304.5, -34.0],
          [308.8, -36.5],
          [308.8, -39.5],
          [310.0, -48.0],
          [310.0, -65.0],
          [315.0, -79.0],
        ];
        return {
          path: pts.map(([x, z]) => ({ x, z, ...window.__campus.canStand(x, z, 0) })),
          southCenterSolid: window.__campus.canStand(320.0, -35.0, 0),
          dutyBoothSolid: window.__campus.canStand(299.6, -38.0, 0),
        };
      })()`);
      assert.equal(swCheck.path.every((p) => p.safe), true, `Liuyuan 2 SW turnstile-to-courtyard walkthrough must be open end-to-end (got ${JSON.stringify(swCheck.path)})`);
      assert.equal(swCheck.southCenterSolid.safe, false, 'Liuyuan 2 South 1F center must remain solid');
      assert.equal(swCheck.dutyBoothSolid.safe, false, 'Liuyuan 2 SW NW duty booth must have collision');
    }
    if (s.checkMobilePortrait) {
      const mobP = await cdp.evalJs(`(() => {
        const mm = document.getElementById('minimapCanvas');
        const mmRect = mm.getBoundingClientRect();
        const dockRect = document.querySelector('.dock-bottom').getBoundingClientRect();
        const mmStyle = getComputedStyle(mm);
        const ptrLockStyle = getComputedStyle(document.getElementById('btnPointerLock'));
        const g = mm.getContext('2d');
        const img = g.getImageData(0, 0, mm.width, mm.height).data;
        let nonZero = 0;
        for (let i = 0; i < img.length; i += 16) {
          if (img[i] > 20 || img[i + 1] > 20 || img[i + 2] > 20) nonZero++;
        }
        const bars = Array.from(document.querySelectorAll('.glass-bar')).map((el) => {
          const r = el.getBoundingClientRect();
          return { left: Math.round(r.left), right: Math.round(r.right) };
        });
        const adaptiveBtns = Array.from(document.querySelectorAll('.hud-top button, .dock-bottom button')).filter((b) => b.offsetParent !== null).map((b) => {
          const r = b.getBoundingClientRect();
          return { text: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) };
        });
        return {
          subMode: window.__campus.getOrbitSubMode(),
          ptrLockDisplay: ptrLockStyle.display,
          mmW: Math.round(mmRect.width),
          mmH: Math.round(mmRect.height),
          mmBottom: Math.round(mmRect.bottom),
          dockTop: Math.round(dockRect.top),
          mmBackdrop: mmStyle.backdropFilter,
          mmDrawnPixels: nonZero,
          docScrollW: document.documentElement.scrollWidth,
          bars,
          adaptiveBtns,
        };
      })()`);
      assert.equal(mobP.subMode, 'orbit', 'Touch devices must default to orbit panorama mode');
      assert.equal(mobP.ptrLockDisplay, 'none', '锁定鼠标 button must be hidden on touch devices');
      assert.ok(mobP.mmW >= 120 && mobP.mmH >= 60, `Mobile portrait minimap must be visible (got ${mobP.mmW}x${mobP.mmH})`);
      assert.ok(mobP.mmDrawnPixels > 200, `Mobile minimap canvas must contain drawn content (got ${mobP.mmDrawnPixels})`);
      assert.equal(mobP.mmBackdrop, 'none', 'Minimap <canvas> itself must not carry backdrop-filter');
      assert.ok(mobP.mmBottom <= mobP.dockTop - 2, `Mobile portrait minimap must sit cleanly above dock (mmBottom=${mobP.mmBottom}, dockTop=${mobP.dockTop})`);
      assert.ok(mobP.docScrollW <= 390, `Portrait viewport must have zero horizontal overflow (scrollW=${mobP.docScrollW})`);
      assert.ok(mobP.bars.every((b) => b.left >= -1 && b.right <= 391), `Every .glass-bar must fit inside 390px viewport (got ${JSON.stringify(mobP.bars)})`);
      assert.ok(mobP.adaptiveBtns.every((b) => b.w >= 30 && b.h >= 28 && b.h <= 38), `Adaptive mobile buttons must fit compactly between 28px and 38px height (got ${JSON.stringify(mobP.adaptiveBtns)})`);

      const mobInteractive = await cdp.evalJs(`(async () => {
        window.__campus.setOrbitSubMode('spectator');
        const flightHudVis = document.getElementById('touchFlightHud').classList.contains('visible');
        const joyVis = getComputedStyle(document.getElementById('joyPad')).display === 'block';
        const ovBox = (a, b) => !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
        const mmFlightRect = document.querySelector('.minimap-wrap').getBoundingClientRect();
        const flightHudRect = document.getElementById('touchFlightHud').getBoundingClientRect();
        const topBarRect = document.querySelector('.hud-top').getBoundingClientRect();
        const flightMinimapOverlap = ovBox(mmFlightRect, flightHudRect) || ovBox(mmFlightRect, topBarRect);
        window.__campus.setOrbitSubMode('orbit');

        window.__campus.setMode('third');
        window.__campus.teleport(8.2, -18.5);
        window.__campus.setYaw(0);
        const startP = window.__campus.player();
        const joyEl = document.getElementById('joyPad');
        const jr = joyEl.getBoundingClientRect();
        joyEl.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, clientX: jr.left + jr.width / 2, clientY: jr.top + jr.height * 0.12, pointerType: 'touch', bubbles: true }));
        const deltas = [];
        const walkT0 = performance.now();
        let prevT = walkT0;
        await new Promise((res) => {
          let f = 0;
          function tick() {
            const now = performance.now();
            deltas.push(now - prevT);
            prevT = now;
            f++;
            if (now - walkT0 >= 600 && f >= 24) res();
            else requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        });
        const walkMs = Math.round(performance.now() - walkT0);
        joyEl.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'touch', bubbles: true }));
        const endP = window.__campus.player();
        deltas.sort((a, b) => a - b);
        const medianMs = deltas[Math.floor(deltas.length / 2)];

        window.__campus.setMode('drive');
        const driveHud = document.getElementById('touchDriveHud');
        const driveVis = driveHud.classList.contains('visible');
        const driveBtns = Array.from(driveHud.querySelectorAll('button')).map((b) => {
          const r = b.getBoundingClientRect();
          return { key: b.dataset.vctrl, w: Math.round(r.width), h: Math.round(r.height) };
        });
        const carBefore = window.__campus.player();
        const gasBtn = driveHud.querySelector('[data-vctrl="throttle"]');
        const leftBtn = driveHud.querySelector('[data-vctrl="steerLeft"]');
        const mmDriveRect = document.querySelector('.minimap-wrap').getBoundingClientRect();
        const driveRRect = driveHud.querySelector('.touch-drive-right').getBoundingClientRect();
        const driveMinimapOverlap = ovBox(mmDriveRect, driveRRect) || ovBox(mmDriveRect, topBarRect);
        gasBtn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', bubbles: true }));
        leftBtn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 12, pointerType: 'touch', bubbles: true }));
        await new Promise((r) => setTimeout(r, 700));
        // Switch mode while buttons are still held to verify zero stuck .pressed state!
        const carAfter = window.__campus.player();
        window.__campus.setMode('orbit');
        const stuckAfterSwitch = gasBtn.classList.contains('pressed') || leftBtn.classList.contains('pressed');
        return {
          flightHudVis,
          joyVis,
          flightMinimapOverlap,
          driveMinimapOverlap,
          stuckAfterSwitch,
          logiStreamWet: window.__campus.canStand(-186, 196).safe === false,
          walkMoved: Math.hypot(endP.x - startP.x, endP.z - startP.z),
          walkMs,
          walkFrames: deltas.length,
          medianMs: +medianMs.toFixed(1),
          driveVis,
          driveBtns,
          carMoved: Math.hypot(carAfter.x - carBefore.x, carAfter.z - carBefore.z),
        };
      })()`);
      assert.equal(mobInteractive.flightHudVis, true, 'Switching to spectator on touch must reveal #touchFlightHud');
      assert.equal(mobInteractive.joyVis, true, 'Switching to spectator on touch must reveal left virtual joystick');
      assert.equal(mobInteractive.flightMinimapOverlap, false, 'Mobile portrait minimap must not overlap #touchFlightHud or .hud-top in spectator flight');
      assert.equal(mobInteractive.driveMinimapOverlap, false, 'Mobile portrait minimap must not overlap #touchDriveHud or .hud-top in drive mode');
      assert.equal(mobInteractive.stuckAfterSwitch, false, 'Switching mode while holding touch drive buttons must clear .pressed state');
      assert.equal(mobInteractive.logiStreamWet, true, '7th water body (后勤楼东水系) must block walking into sunken basin');
      assert.ok(mobInteractive.walkMoved > 0.5, `Third-person touch joystick walk must move avatar (>0.5m, got ${mobInteractive.walkMoved.toFixed(2)}m in ${mobInteractive.walkMs}ms / ${mobInteractive.walkFrames} frames)`);
      assert.ok(mobInteractive.medianMs < 55, `Third-person walking median frame time should stay smooth (<55ms, got ${mobInteractive.medianMs}ms)`);
      assert.equal(mobInteractive.driveVis, true, 'Mobile drive mode must reveal #touchDriveHud');
      assert.ok(mobInteractive.driveBtns.length === 6 && mobInteractive.driveBtns.every((b) => b.w >= 42 && b.h >= 42), `All 6 adaptive touch drive buttons must be >=42x42px (got ${JSON.stringify(mobInteractive.driveBtns)})`);
      assert.ok(mobInteractive.carMoved > 0.8, `Multi-touch throttle + steer must drive car forward (>0.8m, got ${mobInteractive.carMoved.toFixed(2)}m)`);
      await delay(250);
    }
    if (s.checkMobileLandscape) {
      const mobL = await cdp.evalJs(`(() => {
        const ovBox = (a, b) => !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
        const mm = document.getElementById('minimapCanvas');
        const mmWrapRect = document.querySelector('.minimap-wrap').getBoundingClientRect();
        const mmRect = mm.getBoundingClientRect();
        const topRect = document.querySelector('.hud-top').getBoundingClientRect();
        const dockRect = document.querySelector('.dock-bottom').getBoundingClientRect();
        const driveHud = document.getElementById('touchDriveHud');
        const driveRect = driveHud.getBoundingClientRect();
        const driveRRect = driveHud.querySelector('.touch-drive-right').getBoundingClientRect();
        const driveMmOverlap = ovBox(mmWrapRect, driveRRect) || ovBox(mmWrapRect, topRect);
        window.__campus.setMode('orbit');
        window.__campus.setOrbitSubMode('spectator');
        const mmFlightRect = document.querySelector('.minimap-wrap').getBoundingClientRect();
        const flightRect = document.getElementById('touchFlightHud').getBoundingClientRect();
        const flightMmOverlap = ovBox(mmFlightRect, flightRect) || ovBox(mmFlightRect, topRect);
        window.__campus.setMode('drive');
        return {
          mmW: Math.round(mmRect.width),
          mmH: Math.round(mmRect.height),
          mmBottom: Math.round(mmRect.bottom),
          dockTop: Math.round(dockRect.top),
          driveVis: driveHud.classList.contains('visible'),
          driveBottom: Math.round(driveRect.bottom),
          driveMmOverlap,
          flightMmOverlap,
          docScrollW: document.documentElement.scrollWidth,
        };
      })()`);
      assert.ok(mobL.mmW >= 110 && mobL.mmH >= 55, `Mobile landscape minimap must remain visible (got ${mobL.mmW}x${mobL.mmH})`);
      assert.ok(mobL.mmBottom <= mobL.dockTop, `Landscape minimap must not overlap bottom dock (mmBottom=${mobL.mmBottom}, dockTop=${mobL.dockTop})`);
      assert.equal(mobL.driveVis, true, 'Landscape drive mode must show touch driving HUD');
      assert.ok(mobL.driveBottom <= mobL.dockTop + 2, `Landscape touch drive HUD must sit cleanly above dock (driveBottom=${mobL.driveBottom}, dockTop=${mobL.dockTop})`);
      assert.equal(mobL.driveMmOverlap, false, 'Landscape minimap must not overlap touch drive HUD or top bar');
      assert.equal(mobL.flightMmOverlap, false, 'Landscape minimap must not overlap touch flight HUD or top bar');
      assert.ok(mobL.docScrollW <= 844, `Landscape viewport must have zero horizontal overflow (scrollW=${mobL.docScrollW})`);
    }
    if (s.checkUltraV200A) {
      await delay(900);
      const u2a = await cdp.evalJs(`(() => {
        const sittersNearEye = window.__campus.peopleList().filter(p => p.mode === 'sit' && Math.hypot(p.x, p.z + 16) < 25);
        return {
          lampsOnRoad: window.__campus.lampsOnRoad().count,
          sittersNearEye: sittersNearEye.length,
          heroes: window.__campus.heroStudentsCount(),
        };
      })()`);
      assert.equal(u2a.lampsOnRoad, 0, `lampsOnRoad must stay 0 (got ${u2a.lampsOnRoad})`);
      assert.equal(u2a.sittersNearEye, 0, `No sitting pedestrian may remain at removed Kunlun Eye north benches (got ${u2a.sittersNearEye})`);
      assert.ok(u2a.heroes >= 30, `Ultra tier frustum-pooled GLB hero count must be >=30 (got ${u2a.heroes})`);
    }
    if (s.checkUltraV200Audio) {
      const aRes = await cdp.evalJs(`(() => {
        const init = window.__campus.audioState();
        const mutedState = window.__campus.setAudioMuted(true);
        const restored = window.__campus.setAudioMuted(false);
        return { init, mutedState, restored };
      })()`);
      assert.equal(typeof aRes.init.volume, 'number', 'audioState() must report numeric volume');
      assert.equal(aRes.mutedState.muted, true, 'setAudioMuted(true) must set muted=true');
      assert.equal(aRes.restored.muted, false, 'setAudioMuted(false) must restore muted=false');
      await cdp.evalJs(`window.__campus.snap(285, 170, 26, 0.25, 0.2); true;`);
      await delay(350);
      const lakeAudio = await cdp.evalJs(`window.__campus.audioState()`);
      assert.ok(lakeAudio.nearestWaterDist < 20, `Snapping near Xiangsi Lake should put nearestWaterDist < 20m (got ${lakeAudio.nearestWaterDist})`);
      assert.ok(lakeAudio.waterGain > 0.05, `Water ambient gain should swell near Xiangsi Lake (got ${lakeAudio.waterGain})`);
      await cdp.evalJs(`window.__campus.snap(295, 10, 38, 0.12, Math.PI + 0.08); true;`);
      await delay(250);
    }
    if (s.checkUltraV200Zones) {
      const zSouth = await cdp.evalJs(`window.__campus.zoneStats()`);
      assert.equal(zSouth.total, 4, `zoneStats().total should equal 4 outer Hotan oasis quadrants (got ${zSouth.total})`);
      assert.ok(zSouth.built >= 1, `zoneStats().built must build visible/nearby zones (got ${zSouth.built})`);
      assert.ok(zSouth.active >= 1, `zoneStats().active must activate visible zones (got ${zSouth.active})`);
      await cdp.evalJs(`window.__campus.snap(192, -80, 420, 0.22, 0.05); true;`);
      await delay(320);
      const zNorth = await cdp.evalJs(`window.__campus.zoneStats()`);
      assert.ok(
        zNorth.activeZones.includes('oasis_nw') || zNorth.activeZones.includes('oasis_ne'),
        `Turning camera north must wake northern Hotan oasis zones (got ${JSON.stringify(zNorth.activeZones)})`
      );
      await cdp.evalJs(`window.__campus.snap(192, -80, 420, 0.22, Math.PI); true;`);
      await delay(250);
    }
    if (s.checkV110Full) {
      // Unlock audio buffers via real user click & sample pedestrians over 1.8s for stuck/overlapping defects
      const audioBtnBox = await cdp.evalJs(`(() => {
        const r = document.getElementById('btnAudio').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: audioBtnBox.x, y: audioBtnBox.y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: audioBtnBox.x, y: audioBtnBox.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: audioBtnBox.x, y: audioBtnBox.y, button: 'left', clickCount: 1 });
      await delay(80);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: audioBtnBox.x, y: audioBtnBox.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: audioBtnBox.x, y: audioBtnBox.y, button: 'left', clickCount: 1 });

      const p0 = await cdp.evalJs(`window.__campus.peopleList()`);
      await delay(1800);
      const p1 = await cdp.evalJs(`window.__campus.peopleList()`);
      const audioInfo = await cdp.evalJs(`window.__campus.audioState()`);

      let stuckZeroCount = 0;
      let movedWalkers = 0;
      let overlapPairs = 0;
      for (let i = 0; i < p0.length && i < p1.length; i++) {
        if (p0[i].mode === 'walk') {
          if (Math.hypot(p1[i].x, p1[i].z) < 1.0) stuckZeroCount++;
          if (Math.hypot(p1[i].x - p0[i].x, p1[i].z - p0[i].z) > 0.4) movedWalkers++;
        }
        if (p1[i].mode === 'sit' || p1[i].mode === 'queue') continue;
        for (let j = i + 1; j < p1.length; j++) {
          if (p1[j].mode === 'sit' || p1[j].mode === 'queue') continue;
          if (Math.hypot(p1[i].x - p1[j].x, p1[i].z - p1[j].z) < 0.35) overlapPairs++;
        }
      }
      assert.equal(stuckZeroCount, 0, `No walker may be stuck near (0,0) (got ${stuckZeroCount})`);
      assert.ok(movedWalkers >= 35, `At least 35 walkers must actively move over 1.8s (got ${movedWalkers})`);
      assert.equal(overlapPairs, 0, `Pedestrian lateral separation must keep 0 pairs overlapping <0.35m (got ${overlapPairs})`);
      assert.ok(audioInfo.buffersLoaded >= 4, `Real local CC0 ambient audio buffers must decode cleanly (got ${audioInfo.buffersLoaded}: ${JSON.stringify(audioInfo.loadedTracks)})`);

      // Open v1.1.0 Author modal & expand changelog for visual screenshot inspection
      const authRes = await cdp.evalJs(`(() => {
        document.getElementById('btnAuthor').click();
        const verBtn = document.getElementById('btnAuthorVer');
        verBtn.click();
        const cl = document.getElementById('authorChangelog');
        const cr = cl.getBoundingClientRect();
        return {
          open: document.getElementById('authorModal').open,
          verText: verBtn.textContent.trim(),
          uptimeText: document.getElementById('authorUptime').textContent.trim(),
          changelogHidden: cl.hidden,
          changelogH: Math.round(cr.height),
          changelogText: cl.textContent.trim(),
        };
      })()`);
      assert.equal(authRes.open, true, '#authorModal must open cleanly');
      assert.ok(authRes.verText.includes('v1.1.0'), `Version button must read v1.1.0 (got ${authRes.verText})`);
      assert.ok(/已安全运行\s*([8-9]|[1-9]\d+)\s*天/.test(authRes.uptimeText), `Uptime must show >= 8 inclusive days since 2026/12/6 (got ${authRes.uptimeText})`);
      assert.equal(authRes.changelogHidden, false, 'Clicking #btnAuthorVer must show #authorChangelog');
      assert.ok(authRes.changelogH >= 40, `Changelog panel must expand visibly (h=${authRes.changelogH})`);
      assert.ok(authRes.changelogText.includes('v1.1.0') && authRes.changelogText.includes('v1.0.0'), 'Changelog must list both v1.1.0 and v1.0.0 entries');
    }
    const shotRes = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const outPath = path.join(SHOT_DIR, s.file);
    fs.writeFileSync(outPath, Buffer.from(shotRes.data, 'base64'));
    if (s.checkV100UiAndGate) {
      const memByTier = await cdp.evalJs(`(() => {
        document.getElementById('popPresets')?.hidePopover?.();
        const out = {};
        for (const t of ['low', 'medium', 'high', 'ultra']) {
          window.__campus.setTier(t);
          out[t] = window.__campus.mem();
        }
        return out;
      })()`);
      assert.ok(memByTier.low.renderW <= 1280, `Low tier renderW should cap <=1280 (got ${memByTier.low.renderW})`);
      assert.ok(memByTier.medium.renderW <= 1600, `Medium tier renderW should cap <=1600 (got ${memByTier.medium.renderW})`);
      assert.ok(memByTier.ultra.renderW <= 2880, `Ultra tier renderW should cap <=2880 (got ${memByTier.ultra.renderW})`);
    }
    if (s.checkV100TierAndAuthor) {
      await cdp.evalJs(`document.getElementById('popTier')?.hidePopover?.(); true;`);
    }
    if (s.checkV100Immersive) {
      const exitRes = await cdp.evalJs(`(() => {
        document.getElementById('btnExitImmersive').click();
        return {
          isImmersive: window.__campus.isImmersive(),
          hudClass: document.getElementById('hudRoot').classList.contains('immersive-mode'),
        };
      })()`);
      assert.equal(exitRes.isImmersive, false, 'Clicking #btnExitImmersive must exit immersive mode cleanly');
      assert.equal(exitRes.hudClass, false, 'Exiting immersive mode must restore HUD classes');
    }
    if (s.checkIntroActiveRealClicks) {
      const dormBox = await cdp.evalJs(`(() => {
        const btn = Array.from(document.querySelectorAll('#presetGrid button')).find(b => b.textContent.trim() === '榴园宿舍');
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
      })()`);
      assert.ok(dormBox && dormBox.w > 10 && dormBox.h > 10, '榴园宿舍 preset chip must be clickable inside open #popPresets');
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dormBox.x, y: dormBox.y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dormBox.x, y: dormBox.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dormBox.x, y: dormBox.y, button: 'left', clickCount: 1 });
      await delay(250);
      const afterPreset = await cdp.evalJs(`({
        open: document.getElementById('popPresets').matches(':popover-open') || document.getElementById('popPresets').classList.contains('open'),
        introActive: window.__campus.introState().active,
      })`);
      assert.equal(afterPreset.open, false, 'Clicking a preset inside #popPresets must close #popPresets');
      assert.equal(afterPreset.introActive, false, 'Clicking a preset during intro must cleanly hand off camera from intro');
    }
    if (s.checkFpsCrosshair) {
      const hiddenDisplay = await cdp.evalJs(`(() => {
        window.__campus.setMode('orbit');
        return getComputedStyle(document.getElementById('crosshair')).display;
      })()`);
      assert.equal(hiddenDisplay, 'none', 'Crosshair must hide after returning to orbit mode without pointer lock');
    }
    if (s.checkV100IntroGym || typeof s.checkGoalIntroProgress === 'number') {
      await cdp.evalJs(`window.__campus.stopIntro(); true;`);
    }
    if (s.checkV100DriveDrag) {
      const beforeDrive = await cdp.evalJs(`window.__campus.driveCam()`);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
      await delay(1950);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
      const afterDriveRes = await cdp.evalJs(`({ cam: window.__campus.driveCam(), wheels: window.__campus.driveWheels() })`);
      const afterDrive = afterDriveRes.cam;
      assert.ok(
        Math.abs(afterDrive.yawOff) < Math.abs(beforeDrive.yawOff) * 0.75,
        `Driving forward >1.5s should smoothly recenter dragged camera (before=${beforeDrive.yawOff}, after=${afterDrive.yawOff})`
      );
      assert.equal(afterDriveRes.wheels.length, 4, 'Drive vehicle should track all 4 GLB wheels');
      assert.equal(afterDriveRes.wheels.every((w) => w.order === 'YXZ'), true, 'All 4 wheels must use YXZ Euler order to prevent rolling wobble');
      assert.equal(afterDriveRes.wheels.every((w) => Math.abs(w.ry) < 0.005), true, 'Driving straight must keep front wheels steady at zero steer wobble');
    }
    if (s.checkWaveA) {
      await cdp.evalJs(`document.getElementById('authorModal').close(); window.__campus.setOrbitSubMode('spectator'); true;`);
    }
    if (s.checkWaveBIntro) {
      const camBefore = await cdp.evalJs(`(() => {
        window.__campus.stopIntro();
        return {
          intro: window.__campus.introState(),
          sub: window.__campus.getOrbitSubMode(),
          hudImmersiveAfter: document.getElementById('hudRoot').classList.contains('intro-immersive'),
          cam: window.__campus.probe().cam,
        };
      })()`);
      assert.equal(camBefore.intro.active, false, 'stopIntro() should end cinematic intro');
      assert.equal(camBefore.hudImmersiveAfter, false, 'Ending intro must restore HUD cleanly');
      assert.equal(camBefore.sub, 'spectator', 'Handoff from intro should enter Minecraft spectator sub-mode');
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await delay(420);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: -120 });
      await delay(150);
      const specAfter = await cdp.evalJs(`({
        cam: window.__campus.probe().cam,
        toastText: document.getElementById('flySpeedToast').textContent.trim(),
      })`);
      const moved = Math.hypot(specAfter.cam.x - camBefore.cam.x, specAfter.cam.z - camBefore.cam.z);
      assert.ok(moved > 3, `Spectator WASD flight should move camera (>3m, got ${moved.toFixed(1)}m)`);
      assert.ok(specAfter.toastText.includes('飞行速度'), 'Scroll wheel in spectator mode should show fly speed toast');
    }

    if (s.runA11y) {
      a11yReport = await cdp.evalJs(`(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const unnamedBtns = btns.filter(b => !(b.getAttribute('aria-label') || b.textContent || '').trim()).map(b => b.id || b.className);
        const inputs = Array.from(document.querySelectorAll('input, select'));
        const unlabeledInputs = inputs.filter(el => !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'))).map(el => el.id || el.tagName);
        const dialog = document.querySelector('dialog, [role="dialog"]');
        const headings = Array.from(document.querySelectorAll('h1,h2,h3')).map(h => h.tagName + ':' + h.textContent.trim());
        const visibleBtns = btns.filter(b => b.offsetParent !== null && !b.closest('dialog:not([open])'));
        const smallTargets = visibleBtns.filter(b => {
          const r = b.getBoundingClientRect();
          return r.height < 24 || r.width < 24;
        }).map(b => ({ id: b.id || b.textContent.trim(), w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) }));
        return {
          buttonCount: btns.length,
          unnamedButtons: unnamedBtns,
          inputCount: inputs.length,
          unlabeledInputs,
          hasDialogRole: !!dialog,
          headings,
          smallVisibleButtons: smallTargets,
        };
      })()`);
    }

    report.push({
      file: outPath,
      ...state.probe,
      avatar: state.avatar,
      gpu: state.gpu,
    });
  }

  console.log('CDP_VERIFY_OK');
  console.log(
    JSON.stringify(
      {
        consoleErrors: cdp.consoleErrors,
        exceptions: cdp.exceptions,
        a11y: a11yReport,
        shots: report,
      },
      null,
      2
    )
  );
  cdp.ws.close();
} finally {
  if (browserProc && !browserProc.killed) {
    browserProc.kill();
  }
  server.close();
  await delay(300);
  try {
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Ignore Windows file lock cleanup race on headless profile exit
  }
}
