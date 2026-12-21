# WebSocket 实时推送协议规范 (`/ws`)

[← 返回接口文档总索引](../../../API_DOCUMENTATION.md)

---

## 一、唯一共用连接端点

Web 前端与独立 Mobile 前端**共用同一个后端 WebSocket 服务（`/ws`）**，不存在重复或桥接的第二个 WebSocket 后端：

| 访问方式 | 连接协议地址 | 说明 |
| :--- | :--- | :--- |
| **直连共用后端** | `ws://<backend-host>:3000/ws` (`wss://<backend-host>/ws`) | Web 控制台同源直连；独立 Mobile 前端配置 `VITE_API_BASE_URL` / `VITE_WS_URL` 时亦直接连入此处 |
| **经开发代理/反代透传** | `ws://localhost:3002/ws` | Mobile 前端开发态通过 `mobile/vite.config.js` 的 `proxy['/ws'] (ws: true)` 透传至 `ws://localhost:3000/ws`，后端仍直接识别真实移动端设备与 `User-Agent` |

---

## 二、协议报文结构与示例

| 消息方向 | `type` 类型 | 说明 | JSON 报文示例 |
| :--- | :--- | :--- | :--- |
| 服务端 -> 客户端 | `connected` | 握手成功欢迎事件 | `{"type":"connected","server":"Web-Backend-Server","message":"成功连接到「后端 + Web 控制台」核心服务","timestamp":1794275011130,"clientsOnline":2}` |
| 服务端 -> 客户端 | `ring` | Webhook 触发的全量响铃指令 | `{"type":"ring","eventId":"evt-20261115-001","source":"GitHub Actions","message":"生产环境发布部署完成，请及时验收！","durationMs":4000,"sound":"focus-end","mode":"ring","receivedAt":1794275011130}` |
| 双向心跳 | `ping` | 心跳探测包（控制台手动触发或客户端保活） | `{"type":"ping","timestamp":1794275011130,"source":"PC 控制台"}` |
| 双向心跳 | `pong` | 心跳应答包 | `{"type":"pong","timestamp":1794275011135}` |

---

## 三、断线重连策略

- 客户端（Web 控制台 & Mobile 前端）由 `src/services/websocket.js` 统一管理，断开后采用指数退避重连机制：`1s -> 2s -> 4s -> 8s -> 10s`（最大退避间隔 10 秒）。
