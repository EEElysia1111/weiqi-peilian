# 围棋陪练 · 应用说明（M4）

手机上随手下一盘，想认真一点就打开电脑上的 KataGo；想听「为什么」，就接一个大模型。

- **在线版（手机直接用，9 / 13 路 + AI 教练）**：<https://eeelysia1111.github.io/weiqi-peilian/>
- **安卓 APK（M4，0.22 MB）**：<https://eeelysia1111.github.io/weiqi-peilian/weiqi-peilian-m4.apk>（装到手机；9 / 13 路离线，19 路连电脑上的 KataGo）
- **源码仓库**：<https://github.com/EEElysia1111/weiqi-peilian>（只含 `app/` 本身；电脑桥、KataGo、APK 工程在本地项目目录 `围棋/`，不随仓库分发）
- **电脑本地打开**：双击本地项目根目录 `打开对弈.bat`
- **19 路（需要电脑）**：双击本地项目根目录 `启动引擎.bat`，手机扫它给出的二维码 / 打开它给出的地址；APK 用户在配对页复制带 `?t=` 的地址，粘到 App 的「连接电脑 KataGo」里

纯静态网页（PWA），没有构建步骤，也没有后端依赖；数据都存在本机浏览器里。

## 功能

| 功能 | 说明 |
| --- | --- |
| 对弈 | 9 / 13 路离线；19 路走电脑上的 KataGo。执黑/执白、悔棋、停一手、认输、数子、落子二次确认、音效 |
| 本地 AI | 9 路约 15 级、13 路约 20 级，三档思考速度；**三档难度：入门 / 简单 / 标准**（入门每手 45% 概率随手下一合法点，简单 30%，标准正常算）；纯离线 MCTS，打发时间够用 |
| 电脑 AI（19 路） | KataGo 人类棋风模型（`rank_20k`…`rank_9d`），像该段位的人陪你下；可选 **10 档**：25/20/15/12/9/6/3/1 级、1 段、3 段（25/20 级在 `rank_20k` 上加了随手率，让最弱档真的能赢） |
| 提示 | 3 个候选点 + 胜率 + 一句话理由；19 路还带目差与参考变化（PV），完整讲解四段式 |
| 讲解 | 本地模板离线可用；配置大模型后自动展开更细，可追问；也可以到「教练」页聊天问棋 |
| AI 教练 | 任何 OpenAI 兼容接口：DeepSeek / Kimi / 通义 / 智谱 / OpenAI / 本地 Ollama / 自定义。Key 只存在这台设备的浏览器里 |
| 记录 | 自动存档（最多 80 局）、续下、复盘回放、SGF 导入导出 |
| 复盘增强（M3） | 逐手胜率曲线（黑棋视角）、失误手 / 好手提示与一键跳转、每手胜率变化与 AI 更推荐的一手；19 路由电脑 KataGo 逐手分析，9 / 13 路离线本地估算；曲线摘要会交给 AI 教练 |
| 健壮性（M3） | 电脑桥断线自动巡检与重连；引擎不可用 / 请求失败时显示原因并支持「重试这一手」；引擎恢复后自动续下 |
| PWA | 手机浏览器「添加到主屏幕」；在线版支持断网打开缓存过的应用壳 |
| 安卓 APK（M4） | 原生 WebView 壳（不依赖 Gradle / androidx），内置网页本体；隐藏「安装到手机」、不注册 SW；19 路在 App 内粘贴配对地址（带 `?t=`）连接电脑 KataGo |

### 三种「AI」分别干什么

- **本地 MCTS（9 / 13 路）**：在手机里算，负责陪你下、给候选点。棋力是娱乐级，不是教学引擎。
- **KataGo（19 路，跑在电脑上）**：负责算——对弈、胜率/目差、提示与参考变化；人类棋风模型负责「像人」。
- **大模型（DeepSeek 等，云端）**：只负责**讲**——把引擎给出的候选与胜率翻译成人话、回答你的追问；它不负责算棋，也不会替你落子。

## 接 AI 教练（你自己的 Key）

1. 底部「我的」→「模型与 Key」。
2. 选「DeepSeek」（默认模型 `deepseek-flash`，便宜够用；想要更强可改 `deepseek-v4-pro`），或换 Kimi / 通义 / 智谱 / OpenAI / Ollama / 自定义。
3. 填 API Key（Ollama 本地可留空）→「测试连接」→「保存」。
4. 回到对弈页：提示后会多一个「问 AI 教练」/「完整讲解」按钮；教练页也可以直接问。

说明：这是**浏览器直连模型厂商**，所以 Key 存在 `localStorage`，不会上传到任何第三方；模型厂商若不允许浏览器跨域（CORS），需要改用支持 CORS 的接口或本地代理。`app/` 里没有内置任何 Key。

### 预设

| 预设 | Base URL | 默认模型 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` |
| Kimi | `https://api.moonshot.cn/v1` | `kimi-k2-0905-preview` |
| 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| 智谱 | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| Ollama（本机） | `http://127.0.0.1:11434/v1` | `qwen2.5:7b` |

（以厂商当时的模型名为准，界面里可以直接改。）

## 19 路与电脑桥

19 路需要**同一 Wi‑Fi 下、开着电脑**：手机页面由电脑上的桥服务托管，桥再调用本机 KataGo。

1. 第一次：确认 `engine-opencl/katago.exe` 与 `engine/models/` 里两个模型文件在（见根目录 README 的「电脑引擎」）。
2. 双击 `启动引擎.bat`（等价于 `node bridge\server.js`）。
3. 黑窗里会打印「手机扫码 / 手机打开」的地址；页面也有配对二维码。手机连同一个 Wi‑Fi，扫码或用浏览器打开地址即可。
4. 第一次启动会调优（OpenCL 内核），要等几十秒到几分钟；之后再启动约 10 秒。Windows 可能弹防火墙，允许「专用网络」。
5. 黑窗保持开着；关掉它 19 路就不可用，手机上的 9 / 13 路与记录不受影响。

**用 APK 连电脑（M4）**：

1. 装好 APK，手机与电脑连同一个 Wi‑Fi。
2. 电脑上双击 `启动引擎.bat`，等配对页出现（`http://<电脑IP>:8787/pair`）且状态变成「KataGo 已就绪」。
3. 在配对页复制那行带 `?t=` 的地址（整条复制）。
4. APK 里：点「更多」→「新对局」→ 点 **19 路**（显示「需电脑引擎」），会弹出「连接电脑 KataGo」；或在「我的」→「电脑 KataGo」。
5. 把整条地址粘到「电脑地址」——会自动拆出地址和令牌；点「测试连接」→ 出现绿色「连接成功」→ 点「保存」。之后 19 路解锁，可选 25 级～3 段。
6. 如果电脑 IP 变了，重新复制配对页地址再填一次即可（令牌不变）。

为什么 APK 页面不能自动连：APK 的页面来自本机 `https://appassets.androidplatform.net`，去请求局域网 `http://<电脑IP>:8787` 属于跨域 + 明文 HTTP，需要你显式填地址并保存；桥已允许跨域与明文，安卓 `targetSdk 30` 也放开了明文流量。在线版（HTTPS）同理不能直连局域网桥，所以在线版不提供 19 路。

为什么不在在线版（https）里直接用 19 路：浏览器不允许 HTTPS 页面去请求局域网里的 `http://` 服务（混合内容），而局域网 `http://` 又注册不了 PWA / 不能离线装。所以：

- **在线版**：9 / 13 路 + AI 教练（可用自己的 Key），可装到主屏幕，离线可下。
- **电脑桥页面**（`http://<电脑IP>:8787/?t=<token>`）：多出 19 路 + KataGo 提示/讲解；同一个页面也能用 AI 教练。

桥的接口（同源，不需要额外配置 CORS）：

- `GET /api/ping` — 引擎状态（是否就绪、是否加载人类模型、版本）
- `POST /api/analyze` — 给局面，返回胜率/目差/候选/参考变化（`maxVisits` 可调）
- `POST /api/move` — 按档位用人类棋风模型采样一手（`rank_20k`…`rank_9d`）
- `POST /api/review` — 逐手复盘分析：给整盘棋谱，返回各手局面胜率 / 目差 / 推荐手（`visits`、`maxPoints` 可调）
- 写操作需要 `X-Bridge-Token`（`bridge/token.txt`，或环境变量 `WEIQI_TOKEN`）；页面 URL 里的 `?t=` 读取后会被清掉

## 数据与隐私

- 全部在浏览器本机：`localStorage` 里的 `weiqi.settings.v1`、`weiqi.games.v1`、`weiqi.current.v1`；AI 对话随页面存放，刷新仍在（同一浏览器）。
- 棋谱可在「记录」导出 SGF，换设备用 SGF 搬；没有账号、没有云同步。
- 电脑桥只监听你的局域网（默认 `0.0.0.0:8787`），不连接外网；模型推理是本机的。

## 自测

需要 Node 18+ 与 Chrome（无头 CDP）。

```powershell
cd 围棋
node tools/e2e.js            # 离线 53 项：9/13 对弈、三档难度、提示、讲解、教练、记录、复盘+曲线、SGF、PWA、刷新持久化
# 先让电脑桥跑着（另开一个窗口：node bridge\server.js）
node tools/e2e-bridge.js     # 电脑桥 33 项：19 路、KataGo 应手/提示/讲解、人类棋风档位、复盘+曲线、记录
node tools/e2e-apk.js        # APK 模式 22 项：模拟 WebView 注入 __WEIQI_APK__，验证难度/19 路配置/连接/复盘/教练
node tools/test-review-bridge.js   # /api/review 单独自测 31 项（自动起临时桥，不动 8787 上的实例）
node tools/build-apk.js      # 重新构建 APK（JDK 8 + Android SDK 30；产物 dist/weiqi-peilian-m4.apk）
```

截图输出在 `shots-m1/`（01–16 离线，20–31 电脑桥，32–36 APK 模拟）。

## 目录

在线仓库（GitHub Pages）根目录 = 下面 `app/` 里的内容（`index.html`、`css/`、`js/`、`icons/`、`manifest.webmanifest`、`sw.js`、`README.md`）。本地项目目录 `围棋/` 里另有两块不属于仓库：

```
app/                       ← 仓库内容，也是网页本体
  index.html              页面骨架（对弈 / 记录 / 教练 / 我的）
  manifest.webmanifest    PWA 清单
  sw.js                   离线缓存（版本号 weiqi-m4-v2，更新时改它；APK 里不注册）
  weiqi-peilian-m4.apk    安卓安装包下载副本（0.22 MB，M4）
  css/app.css             全部样式
  js/
    board.js              围棋规则（UMD，Node 里也能 require）
    mcts.js               本地 MCTS（含子树复用）
    mcts-worker.js        给本地 MCTS 用的 Worker 包装
    store.js              localStorage 读写 + 默认设置
    sgf.js                SGF 读写
    coach.js              讲解模板 / 提示词 / OpenAI 兼容流式调用
    review.js             复盘胜率曲线：纯计算 + Canvas 绘制
    app.js                界面与流程
  icons/                  PWA 图标
apk/                       ← 本地 APK 工程（不在仓库里）
  AndroidManifest.xml     package com.weiqi.peilian，versionCode 5 / 1.0.5，minSdk 21 / target 30
  java/com/weiqi/peilian/MainActivity.java   WebView 壳：appassets 拦截、注入 __WEIQI_APK__、外链、返回键
  res/values/strings.xml、res/drawable/ic_launcher.png
  weiqi.keystore          签名密钥（口令 weiqi-peilian，alias weiqi；后续升级必须用同一密钥）
bridge/                    ← 本地电脑桥（不在仓库里）
  server.js               静态托管 app + /api/ping /api/analyze /api/move /api/review + 配对页 /pair
  katago.js               KataGo analysis 子进程管理（JSON 行协议）
  analysis.cfg            analysis 配置（visits、线程、透视 = 黑棋）
  test-engine.js          引擎冒烟测试
  bench.js / persp.js     性能与视角测试脚本
  vendor/qrcode.js        二维码生成（qrcode-generator 1.4.4，MIT）
tools/
  build-apk.js            一键构建 APK（aapt2 → javac → D8 → zipalign → apksigner）
  e2e.js / e2e-bridge.js / e2e-apk.js / test-review-bridge.js   自测
engine-opencl/             ← 本地 KataGo（OpenCL 构建，v1.19.0），不随仓库分发
engine/models/             ← 普通模型 + 人类棋风模型（约 190 MB），不随仓库分发
```

## 已知限制

- 19 路只在同一 Wi‑Fi / 局域网；桥目前只跑 Windows（OpenCL 构建；无 NVIDIA CUDA 运行库时用它，32 线程约 800 visits/s）。
- 离线 9 / 13 路 AI 约 15 / 20 级，不保证强度；19 路才有 KataGo 的人类棋风与真正的胜率/目差。
- **真机实测**：Redmi K80（Android 17 / API 37，WebView 150，1440×3200）上安装并跑通 9/13 路离线对弈、提示、讲解、三档难度、19 路电脑桥对弈/提示/讲解、AI 教练配置与流式对话、认输结算、复盘曲线与问教练复盘。**注意**：手机开着 VPN 时局域网桥会被路由进 tun0 连不上，先关掉 VPN（或把局域网排除）；`adb reverse` 只用于 USB 测试。APK 模式另用 `tools/e2e-apk.js` 在无头 Chrome 模拟 WebView 跑通 22 项。
- 19 路「25 级 / 20 级」是在 `rank_20k` 基础上加随手率（25 级 45%、20 级 30% 概率随机下一合法点），不是官方档位；「像人」程度有限，但最弱档真的能赢。
- APK 与在线版/浏览器版数据互相独立（不同 WebView 存储）；换设备用 SGF 搬棋谱，设置要重填。
- 手机浏览器在后台时 19 路请求可能被挂起，回到前台会继续。
- 9 / 13 路的复盘曲线是本地 AI 逐手粗估，单点会有波动，只适合看趋势；19 路曲线来自 KataGo，较准但耗时约 1～2 分钟。
- 19 路复盘曲线逐手分析期间如果关掉桥或网络断开，会显示失败并可点「重试」。
- 数据在 localStorage，清浏览器数据会丢；跨设备用 SGF。

## 版本

- **M1**：9 / 13 路 + 本地 AI + 记录/复盘 + AI 教练 + PWA（已上线）。
- **M2**：19 路 + 电脑桥 + KataGo 人类棋风 / 真提示 / 真讲解 + 8 档棋力（已上线）。
- **M3**：复盘逐手胜率曲线 + 失误手 / 好手与跳转 + 曲线进 AI 教练上下文 + 断线重连 / 失败重试（已上线）。
- **M4**：安卓 APK（WebView 壳，内嵌网页）+ 本地 AI 三档难度（入门 / 简单 / 标准，默认入门）+ 19 路 25 级 / 20 级两档 + APK 内连接电脑 KataGo 的配置弹层（自动拆 `?t=` 链接）+ 桥断线自动重连 / 一键重试（当前）。
