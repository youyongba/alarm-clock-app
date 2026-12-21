# 🍅 番茄风格 Webhook 响铃器 (Pomodoro Webhook Ring Demo)

这是一个基于 **Taro 4 + React + 纯 JavaScript** 实现的番茄钟 Web 应用，并配套轻量 **Node.js (Express + ws)** 服务端。
支持外部系统通过 **Webhook (HTTP POST)** 触发响铃，服务端通过 **WebSocket** 广播给活跃的前端客户端，并在 iPhone 开启硬件静音拨片时强制发声。

> 📖 **完整工程架构、起动与部署指南详见**：[**DEPLOYMENT.md (完整部署与启动手册)**](./DEPLOYMENT.md)  
> 🔌 **按页面及页面模块划分的接口文档目录详见**：[**API_DOCUMENTATION.md (接口总索引)**](./API_DOCUMENTATION.md) / [`docs/api/`](./docs/api/)

---

## 目录结构（规范分层：assets、components、pages/<Feature>/index.jsx）
```text
├── mobile/                      # 📱 项目二：独立 Mobile 纯前端项目（无独立后端，与 Web 共用同一个后端）
│   ├── package.json             # 独立前端项目脚本 (dev / build / preview)
│   ├── vite.config.js           # Vite 配置（Port 3002，开发态代理 /api、/webhook、/ws 至共用后端）
│   ├── .env.example             # VITE_BACKEND_URL / VITE_API_BASE_URL / VITE_WS_URL 配置说明
│   ├── index.html               # Mobile 独立 HTML 入口
│   └── src/main.jsx             # Mobile 独立挂载入口
│
├── index.html                   # 统一自适应预览入口
├── mobile.html                  # 移动端预览宿主页
├── web.html                     # PC Web 控制台宿主页
├── DEPLOYMENT.md                # 部署、起动与目录结构完整技术文档
├── API_DOCUMENTATION.md         # 接口文档总索引（对应 docs/api/ 按页面与模块拆分）
├── docs/api/                    # 📂 按页面(web/mobile/AuthModal)及页面模块划分的 REST API 文档
├── vite.config.js               # 根项目打包与别名配置 (含 assets, components, pages 别名)
├── server.js                    # 全功能主服务（Port 3000）
├── server/                      # 🛠️ 共用后端服务（与 Web 前端同属项目一）
│   ├── server-web.js            # 【项目一】Web 前端 + 共用后端一体化服务（Port 3000）
│   ├── index.js                 # 无头后端服务（Port 3001）
│   ├── server-app.js            # Mobile 生产静态产物纯托管 + 透传代理辅助脚本（无独立后端）
│   ├── webhook.js               # Webhook 核心路由与广播
│   ├── webhook-logic.js         # 1000条 FIFO 内存幂等去重与校验算法
│   └── auth.js                  # 账户注册、登录与密码找回 API
│
├── src/
│   ├── assets/                  # 🎨 静态媒体资源库
│   │   └── audio/               # 🔔 3种高保真立体声音频（ring.mp3、focus-end.mp3、break-end.mp3）
│   │
│   ├── components/              # 🧩 跨端共享通用 UI 组件
│   │   ├── PomodoroTimer.jsx    # 番茄钟 SVG 动态进度环与倒计时控制
│   │   ├── CurrentClock.jsx     # 实时数字时钟与日期显示
│   │   ├── CustomTimer.jsx      # 定点闹钟与快速倒计时
│   │   ├── TallyCounter.jsx     # 多目标打卡计数器
│   │   ├── CyclingCalculator.jsx# 骑行燃脂卡路里与 BMI 计算器
│   │   ├── RingHistory.jsx      # 历史响铃与触发事件记录
│   │   ├── RingBanner.jsx       # 顶部全屏红色脉冲高优先级响铃浮层
│   │   ├── UserProfile.jsx      # 移动端“我的”用户中心
│   │   └── AuthModal.jsx        # 兼容性包装重导出至 pages/AuthModal/index.jsx
│   │
│   ├── pages/                   # 📄 页面标准目录（遵循 pages/<Name>/index.jsx 组织规范）
│   │   ├── AuthModal/           # 🔐 认证模态页面模块（规范路径）
│   │   │   ├── index.jsx        # 登录、免密验证码、注册与重置密码
│   │   │   └── index.scss       # 弹窗动效与专属渐变样式
│   │   ├── index/               # 🏠 双端自适应总入口页面
│   │   │   ├── index.jsx
│   │   │   └── index.scss
│   │   ├── mobile/              # 📱 移动端独立页面入口
│   │   │   └── index.jsx
│   │   └── web/                 # 💻 PC 控制台独立页面入口
│   │       └── index.jsx
│   │
│   ├── mobile/                  # 📱 移动端专属子组件
│   │   ├── MobileApp.jsx        # 移动端主界面
│   │   └── components/
│   │       ├── MobileHeader.jsx # 移动端顶栏
│   │       ├── MobileNav.jsx    # 核心功能胶囊导航条
│   │       ├── QuickActions.jsx # 静音穿透与常亮控制
│   │       └── DevPanel.jsx     # 开发者调试与 WSS 诊断折叠卡片
│   │
│   ├── web/                     # 💻 Web / PC 控制台专属子组件
│   │   ├── WebApp.jsx           # PC 控制台主界面
│   │   └── components/
│   │       ├── WebHeader.jsx    # 控制台顶栏与登录入口
│   │       ├── ClientsPanel.jsx # 实时在线客户端监控表格
│   │       ├── TriggerPanel.jsx # Webhook 模拟与即时触发器
│   │       ├── LogsPanel.jsx    # 服务端调用审计历史与搜索
│   │       ├── CodeGenPanel.jsx # cURL / JS / Python / Go 代码生成器
│   │       └── WebProfilePanel.jsx # 账户凭证与专属 Token 管理
│   │
│   ├── services/                # 🔌 基础服务层 (音频、WebSocket、认证、Taro 垫片)
│   └── utils/                   # 🧮 纯业务逻辑函数与单元测试集
└── README.md
```

---

## 双项目工程结构与共用后端起动指南

系统明确划分为 **两个前端项目 + 一个共用后端**：

### 1. 【项目一】Web 前端 + 共用后端（根目录，同一个项目）
包含 Web PC 控制台前端以及全量后端核心服务（RESTful API、Webhook 接收、唯一全局 WebSocket 广播池），Web 前端与 Mobile 前端均连接此后端。
```bash
# 开发环境启动（Web 控制台 + 共用后端 API + 全局 WebSocket，默认端口 3000）
npm run dev:web-backend
# 或
npm run dev:web

# 生产环境打包构建
npm run build:web

# 生产环境运行部署
npm run start:web-backend
```
- **Web PC 控制台界面**：`http://localhost:3000/web`
- **Webhook 接收接口**：`POST http://localhost:3000/webhook/ring`
- **唯一共用 WebSocket 通道**：`ws://localhost:3000/ws`
- **用户登录注册 API**：`http://localhost:3000/api/auth/*`

---

### 2. 【项目二】Mobile 独立纯前端项目（`mobile/` 目录，无独立后端）
独立的移动端纯前端工程，**不运行任何独立后端或独立 WebSocketServer**，与 Web 前端共用项目一的后端接口与 `/ws` 长连接通道：
- **开发态**：Vite (`mobile/vite.config.js`，Port `3002`) 自动将 `/api/*`、`/webhook/*`、`/health` 与 `/ws` 代理至共用后端 `http://localhost:3000`；
- **生产态**：可构建静态产物 `mobile/dist/` 直接托管至 CDN / Nginx，并通过 `VITE_API_BASE_URL` / `VITE_WS_URL` 跨源直连共用后端（后端已开启 CORS）。
```bash
# 开发环境启动独立 Mobile 前端（端口 3002，也可进入 mobile/ 目录执行 npm run dev）
npm run dev:mobile
# 或
npm run dev:app

# 独立打包构建 Mobile 前端产物到 mobile/dist/
npm run build:mobile
# 或
npm run build:app

# 可选：Node 静态托管 mobile/dist/ 并透传代理至共用后端
npm run start:app
```
- **独立 Mobile 前端地址**：`http://localhost:3002`
- **共用后端配置**：见 `mobile/.env.example`（`VITE_BACKEND_URL`、`VITE_API_BASE_URL`、`VITE_WS_URL`）。

---

### 3. 本地全端一键体验启动
```bash
npm run dev
# 或
npm start
```
- 统一在 `http://localhost:3000` 监听，根据用户屏幕尺寸智能分发，并在顶栏提供「PC 控制台 ⇄ 移动 APP」无缝切换按钮。

---

### 4. 独立后端服务（Headless API & WebSocket 服务）
适用于前后端分离架构，前端静态托管至 CDN/Nginx，后端独立运行在云服务器或 Docker：
```bash
npm run server
# 或直接运行：node server/index.js
```
- 默认监听端口：`http://0.0.0.0:3001`
- 健康检查：`GET http://localhost:3001/health`
- Webhook 触发：`POST http://localhost:3001/webhook/ring`
- WebSocket 广播：`ws://localhost:3001/ws`

---

### 5. 运行自动化单元测试
```bash
npm test
```
覆盖 41 项纯函数与逻辑单元测试（包含路由判断、独立部署服务器导出、Webhook 幂等去重、用户鉴权等）。

---

## 环境变量说明

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `WEBHOOK_TOKEN` | `dev-token` | 外部调用 Webhook 时必须在请求头 `X-Webhook-Token` 中携带的密钥 |
| `PORT` | `3000` (主服务) / `3001` (独立服务) | HTTP 与 WebSocket 监听端口 |

---

## Webhook 接口规范与 curl 测试命令

### 1. 发送响铃请求 (POST /webhook/ring)

```bash
curl -X POST http://localhost:3001/webhook/ring \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: dev-token" \
  -d '{
    "eventId": "test-001",
    "source": "curl",
    "message": "喝水提醒",
    "durationMs": 3000,
    "sound": "ring",
    "mode": "ring"
  }'
```

**成功返回示例 (200 OK):**
```json
{
  "ok": true,
  "duplicate": false,
  "eventId": "test-001",
  "message": "响铃指令已接收并成功广播",
  "clientsNotified": 1,
  "broadcastData": {
    "type": "ring",
    "eventId": "test-001",
    "source": "curl",
    "message": "喝水提醒",
    "durationMs": 3000,
    "sound": "ring",
    "mode": "ring",
    "receivedAt": 1730765400000
  }
}
```

### 2. 幂等去重测试 (重复发送相同 eventId)
再次执行相同 `eventId` 的请求：
```bash
curl -X POST http://localhost:3001/webhook/ring \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: dev-token" \
  -d '{"eventId":"test-001","source":"curl","message":"喝水提醒","durationMs":3000}'
```
**返回结果：** 服务端识别到重复事件，返回 `duplicate: true` 且**不重复向前端广播**：
```json
{
  "ok": true,
  "duplicate": true,
  "message": "事件已处理（幂等去重生效，不重复广播）",
  "eventId": "test-001"
}
```

### 3. 错误处理与鉴权校验测试
- **Token 错误或缺失：**
  ```bash
  curl -X POST http://localhost:3001/webhook/ring \
    -H "Content-Type: application/json" \
    -H "X-Webhook-Token: invalid-token" \
    -d '{"eventId":"test-002","message":"测试"}'
  ```
  返回 `401 Unauthorized`。

- **参数缺失或类型不匹配：**
  ```bash
  curl -X POST http://localhost:3001/webhook/ring \
    -H "Content-Type: application/json" \
    -H "X-Webhook-Token: dev-token" \
    -d '{"message":"缺少 eventId"}'
  ```
  返回 `400 Bad Request`。

### 4. 服务健康检查
```bash
curl http://localhost:3001/health
```
返回 `{ "ok": true, "wsClientsCount": 1 }`。

---

## 关键技术实现：iOS 与 Android 跨平台专属适配

### 1. 🍎 iOS (iPhone/iPad) 专属适配
- **静音拨片穿透**：应用启动及每次播放前均调用 `Taro.setInnerAudioOption({ obeyMuteSwitch: false })`，配合 Web Audio API 解码输出，在 iPhone 开启侧边物理静音开关时依然强制通过外放扬声器响铃。
- **安全区与视口**：适配 Safari 底部 Home Indicator 与顶部刘海屏安全区（`env(safe-area-inset-*)`）。
- **PWA 主屏幕启动**：包含 `apple-mobile-web-app-capable` 独立全屏模式。

### 2. 🤖 Android (安卓手机/平板) 专属适配
- **扬声器优先**：配置 `speakerOn: true`，优先调用 Android 设备外放扬声器发声。
- **硬件震动反馈 (Vibration API)**：响铃时同步联动安卓设备马达触发交替节奏强震（`[200, 100, 200, 100, 400]`），按钮点击提供轻微触觉反馈。
- **屏幕常亮唤醒锁 (Wake Lock API)**：通过 `Taro.setKeepScreenOn`，在专注与倒计时期间保持屏幕不熄屏，防止安卓系统息屏休眠中断计时。

### 3. 双端通用前台活跃约束说明（重要）
- **仅限前台活跃**：iOS 与 Android 系统均有严格的功耗管理，**只有在应用处于前台且当前页面活跃时能可靠响铃**。
- **后台与锁屏限制**：锁屏、切至其他 App 或浏览器标签页挂起时，移动端系统会暂停 WebSocket 与定时器。
- **降级建议**：若有硬性锁屏强提醒需求，建议引导用户结合系统日历或 APNs / FCM 官方系统级推送通知。
