# 新疆工业学院 · 交互式三维校园（xjut-campus-3d）

基于 **Three.js（WebGL2）+ Vite + TypeScript** 构建的新疆工业学院实时三维校园漫游与交互应用。以 3DGS 实景测绘坐标为基准还原校园建筑、道路、操场与相思湖景观，支持纯前端离线零外部依赖运行，并可选配轻量多人联机后端。

**在线体验**：[https://xjut.ccwu.cc](https://xjut.ccwu.cc) · **QQ 交流群**：[点击加入【交流群】（374099893）](https://qm.qq.com/q/4WYcp430NG)

> [!IMPORTANT]
> **维护状态提醒（无限期暂停更新）**  
> 当前 `v1.1` 为功能完整的稳定版本。因作者个人原因，本项目**即日起无限期暂停更新（不再定期维护）**。全部前端源码与联机后端均已完整开源，非常欢迎校友与开发者 **Fork 二创、提交 PR**，或前往 **QQ 交流群（374099893）** 交流接力！

## QQ 交流群

- **群号**：`374099893`
- **快捷入群**：[点击链接加入群聊【交流群】](https://qm.qq.com/q/4WYcp430NG)

<p align="center">
  <img src="./docs/qq-group-qr.jpg" alt="交流群 QQ 二维码（群号 374099893）" width="260" />
</p>

## 核心特性

- **实景对齐建模**：覆盖北大门（校徽浮雕与行书深红立体校名）、图书馆、励学楼、弘毅楼、榴园食光食堂与锅炉房、宿舍区、东西运动场、体育馆与恒温游泳馆、相思湖景观及周边校外参照区。
- **全天候光影与画质分层**：清晨 / 晴午 / 黄昏 / 星夜昼夜循环、晴空 / 初雪 / 和田沙暴天气、桌面与移动端自动画质档位（低 / 均衡 / 高 / 影视级）、世界空间微表面 PBR 与水面/路面反射。
- **多视角与校园互动**：全景俯瞰 / 旁观飞行 / 第一人称 / 第三人称 / 单车骑行 / 驾车巡游（支持 `E` 上下车、`V` 换车、`Shift` 加速、`M` 缩放传送雷达、投篮踢球、摸校园猫、投喂天鹅）。
- **苹果液态玻璃 UI**：浅色 / 深色主题无缝切换，全面适配桌面宽屏与手机竖屏安全区。
- **纯前端零外部 CDN 依赖**：所有纹理、3D 模型与字体资源全部本地打包；默认关闭联机时零网络请求、零额外 Draw Call。
- **可选零侵入联机模块（v1.1）**：独立 `multiplayer-worker/` 后端基于 Cloudflare Durable Objects WebSocket Hibernation API（免费额度省流），单房上限 12 人，支持公共大厅自动分流与私密房间号。

## 目录结构

```text
.
├── campus-app/           # 前端三维校园应用（Vite + TypeScript + Three.js）
│   ├── src/              # 渲染引擎、建筑、交互、HUD 与可插拔联机客户端
│   ├── public/           # 本地静态资源（模型、贴图、_headers、404.html）
│   └── scripts/          # 轨迹校验与自动化验收脚本
├── multiplayer-worker/   # 可选独立联机后端（Cloudflare Workers + Durable Objects / 局域网中继）
└── docs/                 # 社区与交流群说明资产
```

## 本地启动

### 1. 前端应用（必选）

```bash
cd campus-app
npm install
npm run dev
```

打开终端显示的本地地址（默认 `http://localhost:5173`）即可预览。

### 2. 本地联机演示服务（可选）

```bash
cd multiplayer-worker
# 方式 A：零依赖局域网 Node.js 中继
npm run lan

# 方式 B：Cloudflare Wrangler 本地仿真
npm install
npm run dev
```

## 打包模式说明

在 `campus-app/` 目录下执行：

| 命令 | 说明 |
| :--- | :--- |
| `npm run build:standalone` | **纯单机版**：注入 `VITE_ENABLE_MP=false`，彻底隐藏联机入口与相关网络逻辑，纯静态离线运行。 |
| `npm run build` | **完整联机版（默认）**：包含按需懒加载的联机模块；未点击「联机」按钮前保持零网络请求、零额外开销。 |

打包输出目录均为 `campus-app/dist/`（单文件均 `< 3 MB`，满足 Cloudflare Pages 单文件 `25 MB` 上限）。

## 分开部署步骤

### A. 部署前端至 Cloudflare Pages

1. **方式一（GitHub 自动部署，推荐）**
   - 在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → 连接你的 GitHub 仓库。
   - **Root directory**：`campus-app`
   - **Build command**：`npm run build`（若发布纯单机版则填写 `npm run build:standalone`）
   - **Build output directory**：`dist`
2. **方式二（直接上传静态包）**
   - 本地执行 `npm run build` 后，直接上传 `campus-app/dist/` 文件夹即可（包内已保留 `_headers`、`art/404.html`、`assets/404.html`）。

### B. 部署独立联机后端至 Cloudflare Workers（可选）

```bash
cd multiplayer-worker
npm install
```

1. 打开 `multiplayer-worker/wrangler.jsonc`，在 `vars.ALLOWED_ORIGINS` 中配置你的线上域名（当前已放行 `https://*.pages.dev`、`https://xjut.ccwu.cc`、`http://localhost:*` 与 `http://127.0.0.1:*`）。
2. 登录并部署（使用 WebSocket Hibernation API + SQLite Durable Objects，空闲自动休眠省额）：

```bash
npx wrangler login
npm run deploy
```

3. 部署完成后复制终端输出的 `wss://<your-worker>.workers.dev` 地址，在前端联机面板「自定义服务地址」中填入即可多人同游。

## 许可与致谢

本项目为个人兴趣实践开源项目，欢迎交流学习、Fork 二创与提交 Issue / PR。  
在线体验：<https://xjut.ccwu.cc>  
仓库地址：<https://github.com/TansuoPlayer/xjut-campus-3d>
