# 外部系统接入核心 Webhook 接口契约 (`POST /webhook/ring`)

[← 返回接口文档总索引](../../../API_DOCUMENTATION.md) | [← PC 触发器模块文档](../pages/web/响铃模拟触发器.md)

---

## 接口概述

- **接口路径**：`POST /webhook/ring`
- **接口描述**：供 GitHub Actions、Jenkins、Prometheus Alertmanager、Zabbix、自定义定时脚本或 PC 触发器调用的外部统一响铃推送接口。支持 Token 鉴权、1000 条 FIFO 幂等去重以及 WebSocket 全局多端实时广播。
- **宿主服务**：Web + Server 融合服务（默认 Port `3000`；通过 Mobile 服务 Port `3002` 调用时亦会自动代理透传）。

---

## 请求参数说明

| 参数名 | 位置 | 类型 | 必填 | 默认值 | 说明与校验规则 |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `Content-Type` | Header | string | **是** | - | 必须为 `application/json` |
| `X-Webhook-Token` | Header | string | **是** | - | 鉴权令牌，须与服务端 `WEBHOOK_TOKEN`（默认 `"dev-token"`）严格一致 |
| `eventId` | Body | string | **是** | - | 事件幂等唯一键，非空字符串（服务端维护最近 1000 条 FIFO 去重缓存） |
| `message` | Body | string | **是** | - | 响铃告警横幅展示文本，非空字符串 |
| `source` | Body | string | 否 | `"webhook"` | 触发来源标识（如 `"GitHub Actions"`、`"Prometheus"`、`"PC 调度控制台"`） |
| `durationMs` | Body | number | 否 | `5000` | 响铃与横幅持续时间（毫秒）。必须为正数，服务端自动限制在 `1000 ~ 30000` 之间 |
| `sound` | Body | string | 否 | `"ring"` | 提示音效枚举：`"ring"`（经典急促声 `ring.mp3`）、`"focus-end"`（专注完成 `focus-end.mp3`）、`"break-end"`（休息结束 `break-end.mp3`） |
| `mode` | Body | string | 否 | `"ring"` | 播放模式扩展字段 |

---

## 请求参数示例

```bash
curl -X POST http://localhost:3000/webhook/ring \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: dev-token" \
  -d '{
    "eventId": "evt-20261115-001",
    "source": "GitHub Actions",
    "message": "生产环境发布部署完成，请及时验收！",
    "durationMs": 4000,
    "sound": "focus-end",
    "mode": "ring"
  }'
```

---

## 响应字段说明

| 字段名 | 类型 | 必含 | 适用状态 | 说明 |
| :--- | :---: | :---: | :---: | :--- |
| `ok` | boolean | 条件 | `200` | 处理成功固定为 `true` |
| `duplicate` | boolean | 条件 | `200` | 是否触发幂等去重（`false` 为首次广播，`true` 为重复拦截） |
| `eventId` | string | 条件 | `200` | 去重与处理后的事件 `eventId` |
| `message` | string | 条件 | `200` | 操作结果描述文本 |
| `clientsNotified` | number | 条件 | `200` (首次) | 实际下发成功的 WebSocket 客户端数量 |
| `broadcastData` | object | 条件 | `200` (首次) | 下发至 WebSocket 的完整载荷对象 |
| `broadcastData.type` | string | 条件 | `200` (首次) | 固定为 `"ring"` |
| `broadcastData.eventId` | string | 条件 | `200` (首次) | 事件 ID |
| `broadcastData.source` | string | 条件 | `200` (首次) | 来源名称 |
| `broadcastData.message` | string | 条件 | `200` (首次) | 提示正文 |
| `broadcastData.durationMs` | number | 条件 | `200` (首次) | 钳制后的持续毫秒数 |
| `broadcastData.sound` | string | 条件 | `200` (首次) | 音效名称 |
| `broadcastData.mode` | string | 条件 | `200` (首次) | 模式名称 |
| `broadcastData.receivedAt` | number | 条件 | `200` (首次) | 服务端接收毫秒级时间戳 |
| `error` | string | 条件 | `400/401/500` | 错误原因描述 |
| `hint` | string | 条件 | `401` | 鉴权排查指引 |
| `details` | string | 条件 | `500` | 异常详细堆栈信息 |

---

## 响应示例

### 1) 首次接收并广播成功 (`200 OK`, `duplicate: false`)

```json
{
  "ok": true,
  "duplicate": false,
  "eventId": "evt-20261115-001",
  "message": "响铃指令已接收并成功广播",
  "clientsNotified": 2,
  "broadcastData": {
    "type": "ring",
    "eventId": "evt-20261115-001",
    "source": "GitHub Actions",
    "message": "生产环境发布部署完成，请及时验收！",
    "durationMs": 4000,
    "sound": "focus-end",
    "mode": "ring",
    "receivedAt": 1794275011130
  }
}
```

### 2) 相同 `eventId` 重复推送被幂等拦截 (`200 OK`, `duplicate: true`)

```json
{
  "ok": true,
  "duplicate": true,
  "message": "事件已处理（幂等去重生效，不重复广播）",
  "eventId": "evt-20261115-001"
}
```

### 3) Token 校验失败 (`401 Unauthorized`)

```json
{
  "error": "X-Webhook-Token 无效或已过期",
  "hint": "请在请求头携带正确的 X-Webhook-Token"
}
```

### 4) 缺少必填字段 (`400 Bad Request`)

```json
{
  "error": "字段 eventId 必须为非空字符串"
}
```
