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

## 🖼️ 界面一览

| 🌙 深色主题 | ✨ 一句话搜索 |
| :---: | :---: |
| ![深色主题首页](design-screenshots/v16/readme-home-dark.png) | ![自然语言搜索结果](design-screenshots/v16/readme-ai-search.png) |

| 📋 曲目菜单与播放队列 | 📱 移动端 |
| :---: | :---: |
| ![曲目菜单](design-screenshots/v16/menu.png) | <img src="design-screenshots/v16/readme-mobile.png" alt="移动端首页" width="240"> |

<sub>截图取自 v16 版本，另有 [完整验收截图集](design-screenshots/v16) 可查阅。</sub>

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
