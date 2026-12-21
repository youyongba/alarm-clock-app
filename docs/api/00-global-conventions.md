# 全局架构与公共数据模型约定

[← 返回接口文档总索引](../../API_DOCUMENTATION.md)

---

## 一、双项目共用后端拓扑：Web+后端一体 vs Mobile 独立纯前端

系统划分为**两个独立前端工程，共用同一个后端服务**：

| 项目角色 | 入口文件 & 启动脚本 | 默认端口 | Base URL | 职责边界 |
| :--- | :--- | :---: | :--- | :--- |
| **【项目一】Web 前端 + 共用后端**<br>(同一个项目：Web 控制台 + 全部后端 API & WS) | `server/server-web.js`<br>`npm run dev:web-backend` / `npm run start:web-backend` | `3000` | `http://localhost:3000` | 1. 托管 Web / PC 控制台前端 (`web.html` -> `src/pages/web/index.jsx`)<br>2. 提供全部 REST API (`/health`, `/webhook/ring`, `/api/webhook/*`, `/api/auth/*`)，已开启 CORS<br>3. 维护唯一全局 WebSocket 广播池 (`/ws`) |
| **【项目二】Mobile 独立纯前端**<br>(独立前端项目 `mobile/`，无独立后端) | `mobile/vite.config.js` (`mobile/index.html`)<br>`npm run dev:mobile` / `npm run build:mobile` | `3002` | `http://localhost:3002` | 1. 独立开发、打包与部署移动端 UI (`mobile/src/main.jsx` -> `src/pages/mobile/index.jsx`)<br>2. **无独立后端**：通过 `VITE_API_BASE_URL` / `VITE_WS_URL` 跨源直连，或通过 Vite / Nginx / `server-app.js` 代理直连项目一的共用后端 (`http://localhost:3000`) |

---

## 二、通用请求头约定 (Headers)

| Header 名称 | 必填 | 适用范围 | 示例值 | 说明 |
| :--- | :---: | :--- | :--- | :--- |
| `Content-Type` | 是 | 所有带 JSON 请求体的 `POST` 接口 | `application/json` | 声明请求体为 UTF-8 JSON 格式 |
| `Authorization` | 条件 | 需登录态的接口 (`/api/auth/me`, `/api/auth/update-profile`, `/api/auth/logout`) | `Bearer 9a8b7c6d5e4f...` | 登录后获取的 48 位 Hex 会话令牌，需带 `Bearer ` 前缀 |
| `X-Webhook-Token` | 条件 | Webhook 推送入口 (`POST /webhook/ring`) | `dev-token` | 服务端默认校验值 `process.env.WEBHOOK_TOKEN \|\| 'dev-token'` |

---

## 三、通用错误响应与 HTTP 状态码约定

| HTTP 状态码 | 语义 | 典型业务场景 |
| :---: | :--- | :--- |
| `200 OK` | 请求成功 | 查询成功、广播下发成功、幂等去重命中 (`duplicate: true`) |
| `400 Bad Request` | 入参校验失败 | 缺少必填字段、邮箱格式不合法、密码不足 6 位或超 64 位、验证码错误或过期 |
| `401 Unauthorized` | 身份鉴权失败 | `X-Webhook-Token` 缺失/无效、`Authorization` Token 缺失/已登出、登录密码错误 |
| `404 Not Found` | 目标资源不存在 | 找回密码/重置密码时邮箱未注册、会话对应用户不存在 |
| `409 Conflict` | 资源冲突 | 邮箱注册时该邮箱已存在 |
| `429 Too Many Requests` | 触发防刷限流 | 同一邮箱 60 秒内重复请求发送验证码 |
| `500 Internal Server Error` | 服务端异常 | 未预期的运行时异常 |
| `502 Bad Gateway` | 跨服务代理不可达 | Mobile 服务 (`3002`) 无法连接 Web+Server 核心服务 (`BACKEND_URL`) |

---

## 四、公共数据模型：用户对象 (`User`) 完整字段表

以下结构在 `/api/auth/*`（`register`、`login`、`login-with-code`、`reset-password`、`me`、`update-profile`）的响应 `user` 字段中统一返回：

| 字段名 | 类型 | 必含 | 示例值 | 说明 |
| :--- | :---: | :---: | :--- | :--- |
| `uid` | string | 是 | `"user_mwa01_abc123"` | 全局唯一用户 ID |
| `email` | string | 是 | `"qihong1222@gmail.com"` | 标准化小写邮箱地址 |
| `nickname` | string | 是 | `"番茄主理人"` | 用户昵称（最长 30 字符） |
| `avatar` | string | 是 | `"🍅"` | 用户头像 Emoji 字符 |
| `avatarId` | string | 是 | `"tomato_1"` | 预设头像标识符 |
| `webhookToken` | string | 是 | `"dev-token"` | 用户的专属 Webhook 凭证 |
| `createdAt` | number | 是 | `1794274000000` | 账户创建毫秒级 Unix 时间戳 |
| `lastLoginAt` | number | 是 | `1794275011130` | 最近登录毫秒级 Unix 时间戳 |
| `settings` | object | 是 | 见下表 | 个性化响铃与屏幕偏好设置 |
| `settings.defaultRingDurationMs` | number | 是 | `3000` | 默认响铃持续时长（毫秒） |
| `settings.soundType` | string | 是 | `"ring"` | 默认音效标识（`ring` / `focus-end` / `break-end`） |
| `settings.obeyMuteSwitch` | boolean | 是 | `false` | iOS 是否遵循静音开关（`false` 表示强制穿透发声） |
| `settings.keepScreenOn` | boolean | 是 | `true` | 计时期间是否保持屏幕常亮 |
| `stats` | object | 是 | 见下表 | 跨端同步的专注与运动统计数据 |
| `stats.totalFocusMinutes` | number | 是 | `125` | 累计专注总时长（分钟） |
| `stats.totalCompletedPomodoros` | number | 是 | `5` | 累计完成番茄钟个数 |
| `stats.totalWebhookRings` | number | 是 | `12` | 累计接收 Webhook 响铃次数 |
| `stats.totalCyclingKm` | number | 是 | `18.5` | 累计骑行公里数（km） |
| `stats.totalCaloriesKcal` | number | 是 | `420` | 累计消耗卡路里（kcal） |
