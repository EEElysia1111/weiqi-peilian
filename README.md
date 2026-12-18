# 围棋陪练 M1

> 打开就能下，下完能问一句。手机上随手下一盘 9 / 13 路，AI 本地算；想听讲解，就接一个大模型。

在线版（推荐手机用）：**https://eeelysia1111.github.io/weiqi-peilian/**
源码仓库：https://github.com/EEElysia1111/weiqi-peilian

## 现在能做什么

- **对弈**：9 / 13 路；执黑或执白；三档思考速度（快 / 正常 / 慢）；悔棋、停一手、认输、数子；落子二次确认、落子音效、坐标开关。
- **AI**：离线 MCTS 真算，约 15 级（9 路）/ 20 级（13 路），每手 0.3～1 秒。19 路入口保留但锁定，等 M2 接电脑 KataGo。
- **提示**：一键出 3 个候选点 + 胜率 + 一句话；点「完整讲解」看四段（为什么 / 接下来 / 风险 / 练什么）。
- **AI 教练**：接 **OpenAI 兼容接口**（DeepSeek / Kimi / 通义 / 智谱 / OpenAI / 本地 Ollama / 自定义），流式对话，能看到当前局面与提示；Key 只存在本机浏览器。
- **记录**：自动存档（最多 80 局）；继续未完对局；复盘逐手回放；SGF 导入导出。
- **PWA**：添加到主屏幕，断网也能打开。

## 怎么打开

### 电脑

双击 `围棋/打开对弈.bat`，或手动：

```powershell
cd 围棋
node tools/serve.js 8137 app 0.0.0.0
```

打开 <http://127.0.0.1:8137/>。

### 手机（同一 WiFi）

手机浏览器打开脚本打印的 `http://<电脑局域网IP>:8137/`。Chrome 菜单 →「添加到主屏幕」。局域网 http 地址装不了 PWA 时，直接用在线版。

### 在线版

打开 <https://eeelysia1111.github.io/weiqi-peilian/>，Chrome 菜单 →「添加到主屏幕」。

## 接 AI 教练（DeepSeek 等）

1. 底部「我的」→「模型与 Key」。
2. 选模型服务。默认 **DeepSeek**：Base URL `https://api.deepseek.com`，模型 `deepseek-flash`（想更强可改成 `deepseek-v4-pro`）。
3. 填 API Key（在 DeepSeek 开放平台创建）。
4. 点「测试连接」，通了再「保存」。

接好之后：「完整讲解」会自动让模型展开讲；「问教练」和教练页可以自由提问；复盘里也能问。

说明：

- **大模型只负责讲，不负责算棋**。候选点、胜率来自本地 MCTS；prompt 里带上当前局面、候选点、胜率、上一手。
- 请求由浏览器直连模型服务，Key 不经过任何中转；但存在浏览器 `localStorage` 里，共用设备时注意。
- 其他模型：预设里有 Kimi、通义、智谱、OpenAI、本地 Ollama；任何 OpenAI 兼容接口用「自定义」填 Base URL + 模型名即可。
- 如果模型服务不允许浏览器跨域（CORS），「测试连接」会报错；换服务商或走自己的代理。

## 数据与隐私

- 设置、棋谱、当前对局都存在本机 `localStorage`（`weiqi.settings.v1` / `weiqi.games.v1` / `weiqi.current.v1`）；清浏览器数据会清掉，重要棋谱请导出 SGF。
- 无账号、无自建后端、无统计埋点。
- 公开仓库里没有任何 Key。

## 已知限制（M1）

- 19 路未开放，M2 接电脑 KataGo 后开放；手机和电脑的浏览器数据不互通，用 SGF 搬棋谱。
- 离线 AI 只是「陪你随手走一盘」的棋力；想认真练，等 M2 的电脑桥。
- 复盘 = 逐手回放 + SGF 导入导出，没有逐手胜率评分 / 失误标注。
- 手机性能差异大；觉得 AI 慢可在「我的 → AI 思考速度」调「快」。
- 局域网 http 下部分 Chrome 不弹安装提示；用 HTTPS 在线版或直接当网页用。

## 自测

```powershell
cd 围棋
node tools/e2e.js
```

42 项端到端检查（对弈 / 提示 / 讲解 / 教练流式 / 存档 / 复盘 / SGF / PWA 缓存等），需要本机 Chrome；自带 mock 模型服务，不花钱、不联网。规则引擎另有 18 项单元测试（完整工程目录里的 `prototype/test-board.js`）。

## 目录

```
app/
  index.html   css/app.css
  js/board.js（规则）  js/mcts.js + mcts-worker.js（离线 AI）
  js/sgf.js（棋谱）  js/store.js（本地存储）
  js/coach.js（提示理由 + 大模型接口）  js/app.js（界面与流程）
  sw.js  manifest.webmanifest  icons/
tools/
  serve.js（本地静态服务）  e2e.js（端到端测试）
  mock-llm.js（假模型，仅测试用）  cdp-ws.js（测试用 CDP）
```

## 给开发者的说明

- 纯静态、无构建步骤；经典 `<script>` 加载（`file://` 也能跑，但 PWA 需要 http/https）。
- MCTS 在 Web Worker 里跑；规则引擎与原型共用同一份。
- 重新生成图标：`python app/tools/make_icons.py`。
- 部署：把 `app/` 推到 GitHub 仓库根目录，仓库 Settings → Pages → main / root。
