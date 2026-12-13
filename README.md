# Echo · 个性化音乐推荐引擎

Echo 是一个可自托管的音乐发现与播放 Web 应用：搜索全网曲目、生成个性化推荐与每日歌单、查看歌词、管理播放队列，并可与 macOS 本机「音乐」App 的歌单双向打通。

曲库与试听来自 iTunes 公开接口（无需任何密钥），推荐完全在浏览器本地计算，听歌偏好不向服务端上报。

## 功能特性

- **个性化推荐**：冷启动引导（选流派与氛围）→ 持续学习（播放、收藏、跳过、不喜欢），首页给出每日推荐、每日 Mix 与趋势榜。
- **混合推荐引擎**：听感邻近度、流派亲和度、语义标签、年代地区、主流匹配五路信号加权，叠加新颖度奖励与已听惩罚，最后用 MMR 重排避免单一歌手刷屏。
- **搜索发现**：服务端代理 iTunes 搜索，曲库之外的曲目也能即搜即听。
- **播放体验**：30 秒试听、播放队列、随机/循环、进度与音量控制、Now Playing 视图。
- **歌词**：服务端代理 LRCLIB 公开歌词库，命中缓存 7 天。
- **歌单与资料库**：自建歌单、收藏、关注歌手、搜索历史，支持 JSON 导出/导入迁移。
- **Apple Music 链接**（仅 macOS）：通过 AppleScript 读取本机「音乐」App 的歌单与曲目，匹配到 Echo 曲库后参与推荐，也可把曲目写回本机资料库；线上部署时用「本机桥接 + 公网隧道」打通。
- **口味画像**：可视化你的听感坐标（能量 / 明亮 / 原声 / 律动）与流派分布，生成人格描述。
- **本地优先**：偏好、歌单、设置存于 localStorage，并以 IndexedDB 作镜像（容量更大、可回填）。
- **曲库自动保鲜**：曲库超过 24 小时未更新时，服务端后台自动重采。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 18 + TypeScript + Vite 6，纯 CSS（无 UI 框架） |
| 服务端 | Node.js ≥ 20 + Express，单端口同时提供接口与静态资源 |
| 数据 | iTunes Search API（曲库 / 搜索 / 试听）、LRCLIB（歌词）、AppleScript（Apple Music） |
| 本地存储 | localStorage + IndexedDB |

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 开发模式：前端 http://localhost:5173（/api 代理到 3000）+ 接口 http://localhost:3000
npm run dev

# 3. 生产模式：构建前端到 webroot/，由服务端单端口托管
npm run serve        # 等价于 npm run build && node server/index.js
```

仓库已附带一份曲库（`data/library.json`，约 4800 首），开箱即可运行；如需重新采集：

```bash
npm run collect      # 采集 + 精炼，产出 data/library.json
```

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 并行启动前端与接口（开发） |
| `npm run dev:web` / `npm run dev:api` | 单独启动前端 / 接口 |
| `npm run build` | 构建前端到 `webroot/` |
| `npm run serve` | 构建并以生产模式启动（默认端口 3000） |
| `npm start` | 仅启动服务端（使用已有 `webroot/`） |
| `npm run collect` | 重新采集并精炼曲库 |
| `npm run bridge` | 启动本机桥接服务并拉起公网隧道（macOS） |
| `npm run typecheck` | TypeScript 类型检查 |

`scripts/` 下另有 `probe*.mjs`、`qa-*.mjs`、`smoke*.mjs`、`design-shots.mjs` 等调试与回归脚本（基于 puppeteer-core），属于开发辅助工具。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 主服务监听端口 |
| `ECHO_AUTO_COLLECT` | 启用 | 设为 `0` 关闭曲库 24 小时自动重采 |
| `ECHO_BRIDGE_PORT` | `3101` | 桥接服务端口 |
| `ECHO_BRIDGE_TOKEN` | 自动生成 | 桥接访问令牌；未设置时写入 `data/bridge-token.txt`（权限 600） |
| `ECHO_BRIDGE_ORIGINS` | 内置白名单 | 桥接允许的来源，支持 `*` 通配 |
| `ECHO_BRIDGE_VERBOSE` | 关闭 | 设为 `1` 打印桥接请求日志 |
| `ECHO_TUNNEL` | `localhost.run` | 隧道方式，可选 `cloudflared` / `none` |
| `CLOUDFLARED_PATH` | `tools/cloudflared` | cloudflared 二进制路径 |

## 接口一览

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/library` | 下发曲库（gzip + ETag + 缓存） |
| `GET /api/search?q=&limit=&country=` | 代理 iTunes 实时搜索 |
| `GET /api/lyrics` | 代理 LRCLIB 歌词 |
| `GET /api/health` | 健康检查（曲库数量、构建时间、运行时长） |
| `GET /api/applemusic/status` | 本机「音乐」App 连接状态（仅回环地址） |
| `GET /api/applemusic/playlists` | 读取本机歌单 |
| `POST /api/applemusic/tracks` | 读取指定歌单的曲目 |
| `POST /api/applemusic/match` | 将本机曲目匹配到 Echo 曲库 |
| `POST /api/applemusic/add` | 把曲目写入本机资料库 |
| `POST /api/applemusic/open` | 在本机「音乐」App 中打开曲目 |

## Apple Music 本机桥接

Apple Music 能力依赖 AppleScript 读写本机「音乐」App，只能在 macOS 上执行：

- **本机使用**：页面来自回环地址时同源调用，无需配置；主服务对 `/api/applemusic/*` 只放行 `127.0.0.1`。
- **线上使用**：在本机运行 `npm run bridge`，它会启动 `server/bridge.js`（默认 `127.0.0.1:3101`，Bearer 令牌 + Origin 白名单）并拉起隧道（默认 localhost.run，可切 cloudflared）。把终端打印的「地址 + 令牌」填到线上 **设置 → Apple Music → 云端连接本机** 即可。隧道地址变化时需在设置里更新一次。

## 推荐引擎简述

`src/lib/engine.ts` 的打分由五个正交信号加权：

1. **听感邻近度**：曲目四轴坐标（能量 / 明亮 / 原声 / 律动）与口味中心的高斯核距离
2. **流派亲和度**：显式偏好 + 播放行为隐式累计
3. **语义标签**：捕捉流派名之外的语义（lofi、orchestral 等）
4. **年代与地区**：避免推荐与口味时代严重错位的曲目
5. **主流匹配**：偏好热门还是小众

再叠加新颖度奖励与已听惩罚，最后经 MMR 重排保证列表内艺人与流派不重复。

服务端 `server/taxonomy.js` 用「流派语义 → 四维情绪向量」的映射重建听感空间（iTunes 公开接口不提供 BPM / 能量等高阶特征）。

## 项目结构

```
├── index.html              # Vite 入口
├── src/
│   ├── App.tsx             # 应用外壳与路由
│   ├── views/              # Home / Playlists / PlaylistDetail / Profile / Persona / Settings
│   ├── components/         # PlayerBar、NowPlaying、Lyrics、Queue、TrackList、Onboarding 等
│   ├── lib/                # engine（推荐）、catalog、profile、userstore、localdb、audio、api、bridge…
│   └── styles/app.css
├── server/
│   ├── index.js            # 主服务：曲库分发、实时搜索、静态托管、自动保鲜
│   ├── build-library.js    # 曲库采集器（iTunes 公开接口）
│   ├── refine.js           # 曲库精炼：补采 K-Pop、按流派配额均衡
│   ├── taxonomy.js         # 流派语义 → 情绪向量
│   ├── lyrics.js           # LRCLIB 代理与缓存
│   ├── applemusic.js       # AppleScript 读写本机「音乐」App
│   └── bridge.js           # 本机桥接服务（令牌保护）
├── scripts/                # 桥接启动、调试与 QA 脚本
├── data/                   # library.json（曲库）、library.raw.json.gz（原始备份）
├── webroot/                # 前端构建产物（由 npm run build 生成）
└── design-screenshots/     # 界面截图
```

## 数据与隐私

- 听歌偏好、歌单、收藏、设置全部保存在浏览器本地（localStorage + IndexedDB），不向服务端上报；换设备用设置里的 JSON 导出/导入迁移。
- 曲库 `data/library.json` 与试听链接来自 iTunes 公开接口；试听为约 30 秒片段，不提供完整歌曲。
- 歌词来自 LRCLIB 公开库；试听起点未知，因此歌词完整展示但不做逐行时间同步。
- 桥接令牌（`data/bridge-token.txt`）与隧道地址（`data/bridge-url.txt`）已被 `.gitignore` 排除，不会进入版本库。

## 已知限制

- 播放内容为 30 秒试听片段，非完整曲目。
- Apple Music 链接与桥接仅支持 macOS。
- 曲库依赖 iTunes 公开接口的可用性与返回字段，接口变动时需相应调整采集器。
