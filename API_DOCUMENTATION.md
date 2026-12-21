# 🍅 番茄响铃器 - 按页面及页面模块划分 REST API 接口文档目录

本文档已按照**「Web+后端一体项目 + Mobile 独立纯前端项目（共用同一后端） + 页面及页面模块」**进行目录结构化拆分，与工程代码中的 `src/pages/` 及各端页面模块保持 **1:1 目录映射**。每个模块文档均包含完整的**请求参数说明、请求参数示例、响应字段说明、响应示例**。

---

## 一、接口文档目录结构

```text
API_DOCUMENTATION.md                              # 接口文档总索引（当前文件）
└── docs/api/
    ├── 00-global-conventions.md                  # 全局约定：双项目拓扑、Headers、HTTP 状态码、公共 User 模型
    │
    ├── pages/                                    # 📂 按前端页面及页面模块目录划分
    │   ├── web/                                  # 💻 页面一：PC Web 控制台 (src/pages/web/index.jsx，与后端同项目 Port 3000)
    │   │   ├── 页面总览.md                       # Web 控制台页面模块映射总览
    │   │   ├── 控制台顶栏与健康探活.md           # 模块 WebHeader.jsx (GET /health)
    │   │   ├── 客户端监控面板.md                 # 模块 ClientsPanel.jsx (GET /api/webhook/status, POST /api/webhook/ping-clients)
    │   │   ├── 响铃模拟触发器.md                 # 模块 TriggerPanel.jsx (POST /webhook/ring, POST /api/webhook/test-trigger)
    │   │   ├── 调用与审计日志面板.md             # 模块 LogsPanel.jsx (recentLogs, DELETE /api/webhook/logs)
    │   │   ├── 外部对接代码生成器.md             # 模块 CodeGenPanel.jsx (多语言示例生成规范)
    │   │   └── 个人中心与凭证管理.md             # 模块 WebProfilePanel.jsx (GET /api/auth/me, update-profile, logout)
    │   │
    │   ├── mobile/                               # 📱 页面二：独立 Mobile 前端项目 (mobile/ -> src/pages/mobile/index.jsx，Port 3002，共用 Port 3000 后端)
    │   │   ├── 页面总览.md                       # Mobile 前端页面模块与共用后端对接总览
    │   │   ├── 移动端顶栏与调试面板.md           # 模块 MobileHeader.jsx & DevPanel.jsx (直连/代理共用后端 GET /health, WS /ws)
    │   │   ├── 我的个人中心与数据同步.md         # 模块 UserProfile.jsx (直连/代理共用后端 /api/auth/*)
    │   │   ├── 全局响铃浮层.md                   # 模块 RingBanner.jsx (WebSocket type=ring 与静音穿透)
    │   │   └── 本地纯前端计时与工具模块.md       # 本地计时与工具模块边界说明
    │   │
    │   └── AuthModal/                            # 🔐 页面三：双端共用认证页面 (src/pages/AuthModal/index.jsx)
    │       ├── 页面总览.md                       # AuthModal 四大认证 Tab 总览
    │       ├── 账号密码登录.md                   # Tab 1：POST /api/auth/login
    │       ├── 免密验证码快捷登录.md             # Tab 2：POST /api/auth/send-code, login-with-code
    │       ├── 新用户邮箱注册.md                 # Tab 3：POST /api/auth/register
    │       └── 找回与重置密码.md                 # Tab 4：POST /api/auth/forgot-password, reset-password
    │
    └── shared/                                   # 🔌 跨端共用核心推送协议
        ├── webhook-ring.md                       # 外部系统接入核心 Webhook 接口契约 (POST /webhook/ring)
        └── websocket-protocol.md                 # WebSocket 实时推送协议规范 (/ws)
```

---

## 二、全局基础约定（必读）

- 📖 [全局约定与公共 User 数据模型](./docs/api/00-global-conventions.md)
  - 双项目共用后端拓扑：**【项目一】Web 前端 + 共用后端**（同一个项目，`server/server-web.js`，Port `3000`）vs **【项目二】Mobile 独立纯前端项目**（`mobile/`，Port `3002`，无独立后端，通过 `VITE_API_BASE_URL` 直连或开发代理共用同一后端）
  - 通用请求头（`Content-Type`、`Authorization`、`X-Webhook-Token`）与 HTTP 状态码约定
  - 公共 `User` 对象、`settings` 偏好、`stats` 统计数据完整字段表

---

## 三、按页面与页面模块快速导航

### 1. 页面一：PC Web 控制台 (`src/pages/web/index.jsx`) — 项目一：Web+后端一体 (`Port 3000`)

| 页面模块 | 职责说明 | 对应接口 | 详细文档 |
| :--- | :--- | :--- | :--- |
| 目录总览 | Web 控制台 6 大模块接口总表 | - | [docs/api/pages/web/页面总览.md](./docs/api/pages/web/页面总览.md) |
| `WebHeader.jsx` | 控制台顶栏健康探活与在线数徽标 | `GET /health` | [docs/api/pages/web/控制台顶栏与健康探活.md](./docs/api/pages/web/控制台顶栏与健康探活.md) |
| `ClientsPanel.jsx` | 实时已连接设备列表与广播 Ping | `GET /api/webhook/status`<br>`POST /api/webhook/ping-clients` | [docs/api/pages/web/客户端监控面板.md](./docs/api/pages/web/客户端监控面板.md) |
| `TriggerPanel.jsx` | 带 Token 与免 Token 模拟响铃触发 | `POST /webhook/ring`<br>`POST /api/webhook/test-trigger` | [docs/api/pages/web/响铃模拟触发器.md](./docs/api/pages/web/响铃模拟触发器.md) |
| `LogsPanel.jsx` | Webhook 调用审计历史与清空 | `recentLogs[]` 约定<br>`DELETE /api/webhook/logs` (`POST /api/webhook/clear-logs`) | [docs/api/pages/web/调用与审计日志面板.md](./docs/api/pages/web/调用与审计日志面板.md) |
| `CodeGenPanel.jsx` | cURL / JS / Python / Go 代码生成 | 纯前端模板生成 | [docs/api/pages/web/外部对接代码生成器.md](./docs/api/pages/web/外部对接代码生成器.md) |
| `WebProfilePanel.jsx` | PC 端个人资料、头像更换与凭证管理 | `GET /api/auth/me`<br>`POST /api/auth/update-profile`<br>`POST /api/auth/logout` | [docs/api/pages/web/个人中心与凭证管理.md](./docs/api/pages/web/个人中心与凭证管理.md) |

---

### 2. 页面二：独立移动端前端 (`mobile/` -> `src/pages/mobile/index.jsx`) — 项目二：纯前端 (`Port 3002`)

| 页面模块 | 职责说明 | 共用后端链路 | 详细文档 |
| :--- | :--- | :--- | :--- |
| 目录总览 | Mobile 独立前端模块与共用后端对接总表 | - | [docs/api/pages/mobile/页面总览.md](./docs/api/pages/mobile/页面总览.md) |
| `MobileHeader.jsx` & `DevPanel.jsx` | 共用后端健康探活、调试说明、WS 地址配置 | 直连/代理后端 `GET /health`、`WebSocket /ws` | [docs/api/pages/mobile/移动端顶栏与调试面板.md](./docs/api/pages/mobile/移动端顶栏与调试面板.md) |
| `UserProfile.jsx` | 移动端「我的」资料与数据同步 | 直连/代理共用后端 `/api/auth/me`、`update-profile`、`logout` | [docs/api/pages/mobile/我的个人中心与数据同步.md](./docs/api/pages/mobile/我的个人中心与数据同步.md) |
| `RingBanner.jsx` | 全局红色脉冲横幅与静音穿透响铃 | 共用后端 `WebSocket (type: "ring")` | [docs/api/pages/mobile/全局响铃浮层.md](./docs/api/pages/mobile/全局响铃浮层.md) |
| 本地工具模块 | 番茄钟、自定义闹钟、打卡、骑行热量、历史 | 本地 `localStorage` + `stats` 同步 | [docs/api/pages/mobile/本地纯前端计时与工具模块.md](./docs/api/pages/mobile/本地纯前端计时与工具模块.md) |

---

### 3. 页面三：双端共用认证弹窗 (`src/pages/AuthModal/index.jsx`)

| Tab 模块 | 交互场景 | 对应接口 | 详细文档 |
| :--- | :--- | :--- | :--- |
| 目录总览 | AuthModal 四大认证模式映射表 | - | [docs/api/pages/AuthModal/页面总览.md](./docs/api/pages/AuthModal/页面总览.md) |
| Tab 1：`login` | 邮箱密码登录 + 一键体验账户 | `POST /api/auth/login` | [docs/api/pages/AuthModal/账号密码登录.md](./docs/api/pages/AuthModal/账号密码登录.md) |
| Tab 2：`code-login` | 免密验证码发送与快捷登录 | `POST /api/auth/send-code`<br>`POST /api/auth/login-with-code` | [docs/api/pages/AuthModal/免密验证码快捷登录.md](./docs/api/pages/AuthModal/免密验证码快捷登录.md) |
| Tab 3：`register` | 新用户邮箱注册与头像预设 | `POST /api/auth/register` | [docs/api/pages/AuthModal/新用户邮箱注册.md](./docs/api/pages/AuthModal/新用户邮箱注册.md) |
| Tab 4：`forgot` | 找回密码验证码与重置密码 | `POST /api/auth/forgot-password`<br>`POST /api/auth/reset-password` | [docs/api/pages/AuthModal/找回与重置密码.md](./docs/api/pages/AuthModal/找回与重置密码.md) |

---

### 4. 跨端共用协议与外部接入

| 协议 / 入口 | 说明 | 详细文档 |
| :--- | :--- | :--- |
| `POST /webhook/ring` | 外部 CI/CD、监控告警、脚本推送响铃核心契约（含 1000 条幂等去重） | [docs/api/shared/webhook-ring.md](./docs/api/shared/webhook-ring.md) |
| `WebSocket /ws` | Web 前端与独立 Mobile 前端共同连接的唯一后端 `/ws` 实时推送规范 | [docs/api/shared/websocket-protocol.md](./docs/api/shared/websocket-protocol.md) |
