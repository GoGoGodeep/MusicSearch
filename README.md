<div align="center">
  <h1>🎧 Echo · 个性化音乐推荐引擎</h1>
  <p><strong>一句话描述想听的，剩下的交给本地推荐引擎。</strong></p>
  <p>
    <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-18.3-61DAFB?logo=react&amp;logoColor=white" alt="React 18"></a>
    <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript 5.7"></a>
    <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&amp;logoColor=white" alt="Vite 6"></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node-%E2%89%A520-339933?logo=node.js&amp;logoColor=white" alt="Node 20+"></a>
    <a href="data/library.json"><img src="https://img.shields.io/badge/Tracks-4906-ff4f8b" alt="4906 首曲目"></a>
    <a href="design-screenshots/v16/qa-v16.json"><img src="https://img.shields.io/badge/QA%20v16-10%2F10-brightgreen" alt="QA 10/10"></a>
    <a href="https://echo-taste.app.workbuddy.host/?sharecode=RGRTB7J2KY"><img src="https://img.shields.io/badge/Live-Demo-ff4f8b?logo=safari&amp;logoColor=white" alt="在线体验"></a>
  </p>
</div>

Echo 是一个可自托管的音乐发现与播放 Web 应用：搜索全网曲目、生成个性化推荐与每日歌单、查看歌词、管理播放队列，并可与 macOS 本机「音乐」App 的歌单双向打通。🌐 **[在线体验](https://echo-taste.app.workbuddy.host/?sharecode=RGRTB7J2KY)**

曲库与试听来自 iTunes 公开接口（无需任何密钥），推荐完全在浏览器本地计算，听歌偏好不向服务端上报。自然语言解析默认在本地完成；只有显式选择「云端模型」且服务端配置了密钥时，才会把那一句话发送出去。🔒

<p align="center">
  <img src="design-screenshots/v16/readme-home-light.png" alt="Echo 推荐首页 · 浅色主题">
</p>

<p align="center"><sub>推荐首页：主视觉、为你推荐、相似音乐货架 · 1440 × 900</sub></p>

## 🗂️ 目录

- [界面一览](#-界面一览)
- [功能特性](#-功能特性)
- [技术栈](#-技术栈)
- [快速开始](#-快速开始)
- [常用脚本](#-常用脚本)
- [环境变量](#-环境变量)
- [接口一览](#-接口一览)
- [Apple Music 本机桥接](#-apple-music-本机桥接)
- [推荐引擎简述](#-推荐引擎简述)
- [下一轮接口约定](#-下一轮接口约定)
- [项目结构](#-项目结构)
- [数据与隐私](#-数据与隐私)
- [已知限制](#-已知限制)
- [致谢与数据来源](#-致谢与数据来源)

## 🖼️ 界面一览

| 🌙 深色主题 | ✨ 一句话搜索 |
| :---: | :---: |
| ![深色主题首页](design-screenshots/v16/readme-home-dark.png) | ![自然语言搜索结果](design-screenshots/v16/readme-ai-search.png) |

| 📋 曲目菜单与播放队列 | 📱 移动端 |
| :---: | :---: |
| ![曲目菜单](design-screenshots/v16/menu.png) | <img src="design-screenshots/v16/readme-mobile.png" alt="移动端首页" width="240"> |

<sub>截图取自 v16 版本，另有 [完整验收截图集](design-screenshots/v16) 可查阅。</sub>

## ✨ 功能特性

- **首次访问**：欢迎页三个入口——「开始探索」直接进首页、「定制我的音乐偏好」进入分步向导、「导入已有歌单」走 Apple Music 授权路径。不填任何偏好也能立刻播放第一首。
- **偏好向导**：流派、歌手、歌曲、语言地区四步，每步可跳过、可返回，选择保存在同一份状态里；歌手与歌曲用真实封面、支持搜索与多选。
- **推荐首页（只有一个入口：为你推荐）**：封面主色驱动的 240–320px 主视觉（问候、人格、真实推荐理由、播放/换一批/收藏、可切换封面），宽屏每行 6 张的推荐卡（「为什么推荐」可展开依据），以及由空闲回调生成的两组歌单货架（相似音乐 / 编辑精选）。推荐批次「一批到底」：只有点「换一批」、切换曲库或改动屏蔽名单才重算，播放、收藏、跳过不会让列表重排。
- **全局搜索**：顶栏 `/` 或 ⌘K 唤起浮层，覆盖歌曲、歌手、专辑、流派，带联想、搜索历史与分类结果页；曲库匹配不足时可显式触发 iTunes 实时搜索并标注来源。
- **AI 搜索**：一句话 → 结构化条件 → 真实曲库检索 → 画像排序 → 可播放歌单。解析流派、情绪强度、场景、语言、年代、编制、节奏、参考曲目/艺人、探索倾向与排除项；条件以可删除的筛选项展示，支持「再安静一点 / 换成纯音乐 / 多一些吉他 / 不要重复歌手 / 再冷门一点」这类追问，可撤销与重置。无模型密钥时走本地词典与规则，结果完全一致可用；配置模型后只把这句话发给服务端，不上传画像与播放历史。参考曲目必须能在本地目录解析，找不到就明确提示而不是编造相似结果；「无人声」等无法逐曲核对的条件会标注元数据边界并给出放宽项。
- **智能电台**：只保留两条队列——「以此曲为起点」与「我的口味电台」，卡片标注起点与曲目数，队列播完按相似度自动续播。
- **音乐库**：收藏、歌单、听感画像各自独立成页；推荐歌单集合移入首页货架。
- **歌单推荐**：首页两组货架——相似音乐与编辑精选（实时热榜精选 / 新发行 / 低频好曲），歌单页只保留「我的歌单」；卡片带推荐理由，收藏走封面左下角圆钮，生成歌单均有独立详情页。
- **听感画像**：八种音乐人格（深海静默、城市夜行者、浪漫主义者、灵魂漫游者、失真主义者、声音探索者、古典收藏家、节奏追逐者），每种有独立主色、插画、描述与关键特征，样本不足标「初步画像」；近 7 天 / 30 天 / 全部时间三档窗口，展示四轴雷达、流派、语言、年代、歌手排行、收听时段、探索比例与播放收藏趋势；带时间与算法版本的画像快照可比较新增流派、变化最大的流派、新歌手与人格变化，并生成 1080×1440 的可下载人格海报（不含身份信息与逐条记录）。另有「求新 / 主流 / 宽容度」三参数调节，预览使用固定批次种子，确认后锁定。
- **我的（个人中心）**：移动端底部四栏（首页 / 智能电台 / 歌单 / 我的）下，画像、收藏、歌单、设置与平台连接都收敛到这里；桌面侧栏仍可直达各页。
- **歌单详情**：来源、曲目数、总时长、贴合度，列表下方「基于这个歌单，继续发现音乐」给出相近曲目、相似歌单与相关专辑。
- **全屏播放器**：大封面、渐变、歌词 / 相似歌曲 / 歌曲详情三栏，以及喜欢 / 不喜欢 / 不再推荐该歌手 / 相似歌曲 / 生成电台，全部写入推荐反馈链路；收藏、不喜欢、屏蔽歌手与「减少此类推荐」都会弹出可撤销提示，且不打断正在播放的音频。
- **歌词**：服务端代理 LRCLIB；整曲都在试听范围内时按原时间轴同步。片段起点未知时关闭自动高亮与跳转，提供「以当前进度对齐」的一次性校准，偏移量按曲目存在本机。
- **混合推荐引擎**：六路召回（长期偏好 / 声学近邻 / 当前场景 / 近期兴趣 / 新鲜歌曲 / 探索候选）→ 六项 0–1 归一化特征加权（缺失项从分子分母同时剔除）→ 硬过滤 → MMR 重排；统一歌手别名、合作艺人与歌曲版本标识，跨模块去重；未知声学特征的曲目不会被编造听感依据。
- **交互动效**：内容错峰入场、卡片悬停抬升与封面缓推、点击水波、滑块拖动反馈、弹层与面板滑入；全部尊重系统「减少动态效果」设置。
- **播放体验**：30 秒试听明确标注，空格播放/暂停、←→ 快进快退、↑↓ 音量；随机/循环、进度与音量控制、拖拽排序队列。
- **Apple Music 链接**（仅 macOS）：读取本机「音乐」App 歌单并匹配到曲库参与推荐，也可把曲目写回本机资料库；线上部署用「本机桥接 + 公网隧道」打通。
- **本地优先**：偏好、歌单、设置存于 localStorage，并以 IndexedDB 作镜像（容量更大、可回填）；曲库同样缓存到 IndexedDB，启动时缓存与网络并行，缓存先到先渲染。
- **隐私模式**：开启后不记录播放 / 跳过 / 搜索 / 推荐历史与画像快照，退出时丢弃本次会话；显式收藏与加入歌单会先提示「会保存」。关闭后从当下重新记录，不补写历史。
- **备份与迁移**：单个 JSON 包含画像、歌单、收藏、屏蔽与搜索历史，带 `format` 与版本号，剔除令牌、桥接地址与头像；导入先校验、预览重叠与同名冲突，支持合并去重或替换，失败自动回滚，兼容旧版「仅口味档案」。
- **移动端手势**：迷你播放器点击或上滑进入全屏、左右滑动切歌，边缘 24px 内不抢系统返回手势，所有手势都有按钮替代入口；适配安全区、软键盘、横竖屏与长标题。
- **加载与性能**：导航/播放器/骨架先渲染，曲库与目录异步就绪后替换；长列表分页；请求合并与过期查询丢弃；实测对比见 `perf/v13-report.md`。
- **曲库自动保鲜**：曲库超过 24 小时未更新时，服务端后台自动重采。

## 🛠️ 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 18 + TypeScript + Vite 6，纯 CSS（无 UI 框架） |
| 服务端 | Node.js ≥ 20 + Express，单端口同时提供接口与静态资源 |
| 数据 | iTunes Search API（曲库 / 搜索 / 试听）、LRCLIB（歌词）、AppleScript（Apple Music） |
| 本地存储 | localStorage + IndexedDB |

## 🚀 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 开发模式：前端 http://localhost:5173（/api 代理到 3000）+ 接口 http://localhost:3000
npm run dev

# 3. 生产模式：构建前端到 webroot/，由服务端单端口托管
npm run serve        # 等价于 npm run build && node server/index.js
```

仓库已附带一份曲库（`data/library.json`，4906 首），开箱即可运行；如需重新采集：

```bash
npm run collect      # 采集 + 精炼，产出 data/library.json
```

## 📜 常用脚本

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
| `npm run test:engine` | 推荐引擎验收（28 项，固定候选集与种子，含前后对照报告） |
| `npm run qa:ui` | 当前 UI 回归（v16，10 项：编辑精选收敛、歌单卡宽度、菜单落点与侧栏 Dock） |
| `npm run qa:ui:v12` | 第二轮 UI 与交互回归（24 项） |
| `npm run qa:ui:v13` | 第三轮回归（71 项：AI 搜索四组查询与追问、375/390/768/1440、手势、歌词/队列/收藏、隐私、导出导入、懒加载页面） |
| `npm run test:nlq` | 自然语言解析与检索验收（50 项，固定曲库与种子） |
| `npm run perf:v13` | 冷启动 / 缓存 / 换一批 / 首搜 / 首播计时（`--label`、`--json` 可指定标签与输出） |
| `npm run qa:ui:v11` | 第一轮 UI 回归（37 项，历史基线） |
| `npm run qa:ui:legacy` | 旧版六页回归脚本（历史基线，仅作对照） |
| `npm run shots:v12` | 生成第二轮设计截图（1440 / 390、深浅主题） |
| `npm run shots:v14` | 生成 v14 截图基线（桌面深浅主题 / 移动端首页与我的） |
| `npm run shots:v16` | 生成 v16 视觉核对截图（首页 / 货架 / 侧栏 / 曲目菜单） |
| `npm run shots:readme` | 重拍 README 配图（桌面浅深色 / AI 搜索 / 移动端） |

`scripts/` 下另有 `probe*.mjs`、`qa-*.mjs`、`smoke*.mjs`、`design-shots.mjs` 等调试与回归脚本（基于 puppeteer-core），属于开发辅助工具。

## ⚙️ 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 主服务监听端口 |
| `ECHO_AUTO_COLLECT` | 启用 | 设为 `0` 关闭曲库 24 小时自动重采 |
| `ECHO_LLM_KEY` | 空 | 自然语言解析的模型密钥；**缺失即禁用云端解析，本地规则照常可用** |
| `ECHO_LLM_BASE` | `https://api.openai.com/v1` | 兼容 OpenAI Chat Completions 的服务地址 |
| `ECHO_LLM_MODEL` | `gpt-4o-mini` | 解析用模型；只返回受校验的结构化条件 |
| `ECHO_LLM_TIMEOUT` | `6000` | 模型解析超时（毫秒），超时后客户端回退本地解析 |
| `ECHO_BRIDGE_PORT` | `3101` | 桥接服务端口 |
| `ECHO_BRIDGE_TOKEN` | 自动生成 | 桥接访问令牌；未设置时写入 `data/bridge-token.txt`（权限 600） |
| `ECHO_BRIDGE_ORIGINS` | 内置白名单 | 桥接允许的来源，支持 `*` 通配 |
| `ECHO_BRIDGE_VERBOSE` | 关闭 | 设为 `1` 打印桥接请求日志 |
| `ECHO_TUNNEL` | `localhost.run` | 隧道方式，可选 `cloudflared` / `none` |
| `CLOUDFLARED_PATH` | `tools/cloudflared` | cloudflared 二进制路径 |

## 🔌 接口一览

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/library` | 下发曲库（gzip + ETag + 缓存） |
| `GET /api/search?q=&limit=&country=` | 代理 iTunes 实时搜索 |
| `GET /api/lyrics` | 代理 LRCLIB 歌词 |
| `GET /api/health` | 健康检查（曲库数量、构建时间、运行时长） |
| `GET /api/nlparse` | 解析能力探测（是否配置模型、模型名、是否发送画像=false） |
| `POST /api/nlparse` | 只接收 `{text}`，返回受白名单校验的结构化条件；无密钥 503 / 超时 504 / 非法输出 502 |
| `GET /api/capabilities` | 能力清单（模型 / 歌词 / Apple Music 可用范围） |
| `GET /api/applemusic/status` | 本机「音乐」App 连接状态（仅回环地址） |
| `GET /api/applemusic/playlists` | 读取本机歌单 |
| `POST /api/applemusic/tracks` | 读取指定歌单的曲目 |
| `POST /api/applemusic/match` | 将本机曲目匹配到 Echo 曲库 |
| `POST /api/applemusic/add` | 把曲目写入本机资料库 |
| `POST /api/applemusic/open` | 在本机「音乐」App 中打开曲目 |

## 🍎 Apple Music 本机桥接

Apple Music 能力依赖 AppleScript 读写本机「音乐」App，只能在 macOS 上执行：

- **本机使用**：页面来自回环地址时同源调用，无需配置；主服务对 `/api/applemusic/*` 只放行 `127.0.0.1`。
- **线上使用**：在本机运行 `npm run bridge`，它会启动 `server/bridge.js`（默认 `127.0.0.1:3101`，Bearer 令牌 + Origin 白名单）并拉起隧道（默认 localhost.run，可切 cloudflared）。把终端打印的「地址 + 令牌」填到线上 **设置 → Apple Music → 云端连接本机** 即可。隧道地址变化时需在设置里更新一次。

## 🧠 推荐引擎简述

排序由六项归一化到 0–1 的特征加权（`src/lib/engine.ts`）：

| 特征 | 权重 | 缺失条件 |
| --- | ---: | --- |
| 长期兴趣（流派 / 歌手 / 年代 / 地区） | 0.30 | 首次勾选与行为都为空 |
| 声学相似（四轴高斯核） | 0.20 | 曲目缺四轴，或用户还没有口味中心 |
| 当前场景（目标听感距离） | 0.15 | 场景为「为你推荐」且未选心情 |
| 近期兴趣（14 天、72 小时半衰期） | 0.15 | 近 14 天没有正向行为 |
| 新鲜度（发行年份） | 0.10 | 年份未知 |
| 探索价值（陌生艺人 / 未涉足流派 / 未播放） | 0.10 | 不会缺失 |

缺失特征从分子与分母同时剔除，权重重新归一；六项全缺时回退为多样化推荐。召回
分六路，各自有可核对条件，最后用 MMR 重排：同一艺人上限、同专辑上限、同曲目
版本收敛、流派期望占比，并在候选不足时按四档逐级放宽（屏蔽名单永不放开）。

探索控件把「探索项」定义为「流派权重 < 0.2」或「陌生艺人 + 非核心流派」，
熟悉 / 均衡 / 探索分别向 10% / 30% / 60% 的目标占比靠拢，随机档扩大候选到全库
后打乱，仍执行过滤。场景与心情只影响本次排序，不改写长期画像。

行为分值集中在 `src/lib/behaviour.ts`：主动收藏 +5、加入歌单 +4、主动重播与
搜索后播放各 +3、试听完成与相似点击各 +1、5 秒内主动跳过 −2、明确不喜欢 −5 并
过滤、屏蔽歌手强制过滤。自动续播与循环不计主动重播，网络失败不计跳过，30 秒
试听结束只称「试听完成」。同曲同行为 60 秒内去重，单曲每小时正负累计设上限。

文案由 `src/lib/reason.ts` 生成：按「证据强度 × 该特征在本次排序中的贡献」排序，
只说可验证的事（首次勾选、收藏、播放次数、近期行为、元数据），短句不超过 20 个
汉字，同屏去重，没有证据时直接隐藏。原声度高只说明编制偏原声，带 vocal 标签的
曲目不会被写成「原声器乐」（Frank Sinatra《Send In the Clowns》的回归点）。

## 🔗 下一轮接口约定

第三轮（场景排序、自然语言搜索）可直接复用以下既有接口，不需要改动存储格式：

- **歌曲 ID**：`Track.id`（iTunes 数字 ID）在全链路唯一，收藏、歌单、队列与反馈事件都以它为主键；`Track` 同时携带归一化流派 `cg`、四轴 `e/v/a/d`、主流度 `pop`、语义标签 `tags` 与采集区域 `r`。
- **场景状态**：`src/lib/session.ts` 的 `SessionState { scene, mood, reroll }`，写入 `sessionStore.setScene / setMood / reroll`，只存 sessionStorage。场景定义、候选池与目标向量在 `src/lib/scenes.ts`（`SCENES` / `scenePool` / `sceneTaste` / `sceneRecommend`）。
- **播放事件**：`src/lib/audio.ts` 的 `player` 通过 `setFeedbackHandler` 派发 `complete | skip`（附带 `ms` 与 `auto`），`src/lib/playback.ts` 的 `playTrack(track, queue, src)` 记录 `open | replay | search | similar`；事件结构为 `FeedbackEvent { id, kind, trackId, ratio, at, src?, sid?, auto?, ms?, preview? }`（最多 600 条）。分值函数 `eventPoints` / `effectivePoints` 在 `src/lib/behaviour.ts`，撤销走 `profileStore.undoLast()`。
- **推荐理由**：`src/lib/reason.ts` 的 `buildReason({ item, taste, ctx, used })` 返回 `{ text, detail, basis, evidence }`；`reco.detailedReason` 取短句，`reco.reasonBasisOf` 取展开依据。`ScoredTrack.parts` 是六项特征值，`weights` 是归一化后的实际权重，`recall` 标记召回来源。
- **搜索入口**：`src/lib/catalog.ts` 的 `searchCatalog(cat, q, playlists)` 返回 `{ tracks, albums, artists, playlists, genres }`，自然语言解析可在调用前把查询转成结构化条件。
- **偏好种子**：`StoredProfile.seedPrefs`（流派 / 歌手 / 歌曲 ID / 语言地区 / 场景）与 `src/lib/seedPreferences.ts` 的 `buildSeedTaste`；探索档位在 `SessionState.explore`（`sessionStore.setExplore`），画像快照在 `src/lib/snapshots.ts`（`ENGINE_VERSION = echo-reco-2.0`）。

## 📁 项目结构

```
├── index.html              # Vite 入口
├── src/
│   ├── App.tsx             # 应用外壳、路由分发、全局键盘、首次访问门禁
│   ├── views/              # Home / Explore / Radio / Liked / Recent / Artists /
│   │                       # Playlists / PlaylistDetail / Profile / Persona / Settings
│   ├── components/         # Onboarding（欢迎页与偏好向导）、Search（浮层与结果页）、
│   │                       # Cards（PickCard 等）、Lists（紧凑列表与列表操作）、
│   │                       # Chrome、PlayerBar、NowPlaying、Lyrics、Queue、Menus…
│   ├── lib/                # engine（六特征打分 / 召回 / MMR）、behaviour（行为分值与聚合）、
│   │                       # reason（可信文案）、normalize（艺人别名与版本）、
│   │                       # personas（八种人格）、snapshots（画像快照）、reco（服务层）、
│   │                       # scenes（场景与候选池）、session（会话心情/场景/探索档位）、
│   │                       # modules（首页数据模块）、profile、userstore…
│   └── styles/app.css
├── server/                 # 与旧版一致：主服务、采集、精炼、流派语义、歌词、Apple Music、桥接
├── scripts/                # qa-v16（当前验收）、qa-v11（第一轮基线）、桥接与调试脚本
├── data/                   # library.json（曲库）、library.raw.json.gz（原始备份）
├── webroot/                # 前端构建产物（由 npm run build 生成）
└── design-screenshots/     # 界面截图（v16 为当前基线，含 README 配图）
```

## 🔒 数据与隐私

- 听歌偏好、歌单、收藏、设置全部保存在浏览器本地（localStorage + IndexedDB），不向服务端上报；换设备用设置里的 JSON 导出/导入迁移。
- 曲库 `data/library.json` 与试听链接来自 iTunes 公开接口；试听为约 30 秒片段，不提供完整歌曲。
- 歌词来自 LRCLIB 公开库；试听片段起点未知时不猜测对齐：整曲都在 45 秒内才自动同步，否则需用户校准一次，校准前关闭自动高亮与跳转。
- 桥接令牌（`data/bridge-token.txt`）与隧道地址（`data/bridge-url.txt`）已被 `.gitignore` 排除，不会进入版本库。

## ⚠️ 已知限制

- 播放内容为 30 秒试听片段，非完整曲目；界面只称「试听完成」，不宣称整曲听完。
- 探索比例在「全部时间」窗口无法区分首次与复访，改用近 30 天口径并在界面注明。
- 曲库的听感四轴来自流派语义映射，不是真实音频分析；因此文案只使用可核对的相对描述。
- Apple Music 链接与桥接仅支持 macOS。
- 曲库依赖 iTunes 公开接口的可用性与返回字段，接口变动时需相应调整采集器。

## 🙏 致谢与数据来源

- 曲目元数据与 30 秒试听：[iTunes Search API](https://performance-partners.apple.com/search-api)
- 歌词：[LRCLIB](https://lrclib.org/)
- 推荐、画像与偏好档案均在浏览器本地计算，不依赖第三方分析服务。

<sub>本项目仅用于学习与自托管演示；曲目版权归各权利人所有。</sub>
