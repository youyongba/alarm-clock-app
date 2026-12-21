# 🍅 番茄响铃器 (Pomodoro Webhook) 架构、目录结构与部署起动指南

本文档详细说明了番茄风格 Webhook 响铃器项目的**解耦目录结构**、**本地开发启动**以及**生产环境多种部署方案**（单端口全功能部署、多端口物理隔离独立部署、PM2 守护与 Nginx 反代配置）。

---

## 目录索引

- [一、项目架构与解耦设计](#一项目架构与解耦设计)
- [二、完整工程目录结构说明](#二完整工程目录结构说明)
- [三、本地起动指南 (Development)](#三本地起动指南-development)
  - [1. 安装依赖](#1-安装依赖)
  - [2. 快捷启动命令](#2-快捷启动命令)
  - [3. 自动化测试](#3-自动化测试)
- [四、生产构建指南 (Build)](#四生产构建指南-build)
- [五、生产部署方案 (Deployment)](#五生产部署方案-deployment)
  - [方案 A：单实例融合部署 (推荐，极简运维)](#方案-a单实例融合部署-推荐极简运维)
  - [方案 B：移动端与 Web 端物理隔离独立部署](#方案-b移动端与-web-端物理隔离独立部署)
  - [方案 C：PM2 进程守护配置](#方案-cpm2-进程守护配置)
  - [方案 D：Nginx 反向代理与 SSL 配置](#方案-dnginx-反向代理与-ssl-配置)
  - [方案 E：Docker 容器化部署](#方案-edocker-容器化部署)
- [六、环境变量与网络端口一览表](#六环境变量与网络端口一览表)
- [七、Webhook 对接与排错说明](#七webhook-对接与排错说明)

---

## 一、项目架构与解耦设计：双项目工程，共用同一个后端

本项目明确拆分为 **两个前端项目 + 一个共用后端**：

1. **【项目一：Web 前端 + 共用后端】（根目录工程）**
   - **项目定位**：Web PC 控制台前端与核心后端处于**同一个项目**中，统一部署运维。
   - **共用后端能力**：提供全套 REST API（`POST /webhook/ring`、`GET /health`、`/api/webhook/*`、`/api/auth/*`）以及唯一的全局 WebSocket 广播服务（`/ws`），同时服务于 Web 前端和 Mobile 前端（已开启 CORS 支持跨源直连）。
   - **Web 前端界面**：同项目内直接托管 PC 端管理控制台（`web.html` / `src/pages/web/`）。
   - **服务入口文件**：`server/server-web.js`（别名 `server/server-web-backend.js`），默认监听端口：`3000`。
   - **启动命令**：开发环境 `npm run dev:web-backend`，生产环境 `npm run start:web-backend`。

2. **【项目二：Mobile 独立纯前端项目】（`mobile/` 目录工程）**
   - **项目定位**：独立的移动端纯前端工程（包含独立 `mobile/package.json`、`mobile/vite.config.js`、`mobile/index.html`、`mobile/src/main.jsx`），**无任何独立后端**，面向手机浏览器与移动容器独立开发、打包与发布。
   - **共用后端连接方式**（通过 `src/services/api.js` 与 `src/utils/endpoint-logic.js`）：
     1. **开发态 / 同域反代模式**：`mobile/vite.config.js` 运行于端口 `3002`，自动将 `/api/*`、`/webhook/*`、`/health` 与 `/ws`（`ws: true`）代理至共用后端 `VITE_BACKEND_URL`（默认 `http://localhost:3000`）。
     2. **跨源静态托管模式**：构建产物 `mobile/dist/` 可直接上传 CDN / OSS / Nginx，通过配置 `VITE_API_BASE_URL`（与可选 `VITE_WS_URL`）让手机浏览器直连项目一的后端，Mobile 客户端直接注册在后端同一条 `/ws` 连接池中，PC 控制台可直接看到真实手机端设备在线状态。
   - **启动与构建命令**：开发环境 `npm run dev:mobile`（或 `cd mobile && npm run dev`），生产打包 `npm run build:mobile`（输出至 `mobile/dist/`）。

3. **容器预览全栈合一入口**：
   - `server.js` 保留端口 `3000` 一站式预览支持（同时提供 `/web` 与 `/mobile` 路由及 3001 Webhook 兼容端口）。

---

## 二、完整工程目录结构说明

```text
├── mobile/                      # 📱 【项目二】独立 Mobile 纯前端项目（无独立后端）
│   ├── package.json             # 独立项目清单与 scripts (dev / build / preview)
│   ├── vite.config.js           # Vite 独立配置（Port 3002，开发代理到共用后端）
│   ├── .env.example             # VITE_BACKEND_URL / VITE_API_BASE_URL / VITE_WS_URL
│   ├── index.html               # Mobile 独立宿主 HTML
│   ├── src/main.jsx             # Mobile 独立入口，挂载 src/pages/mobile/index.jsx
│   └── dist/                    # Mobile 独立生产构建产物 (npm run build:mobile 生成)
│
├── index.html                   # 统一全功能预览入口 HTML
├── mobile.html                  # 移动端集成预览 HTML
├── web.html                     # Web / PC 控制台宿主 HTML
├── vite.config.js               # 根项目 Vite 构建与 Taro 别名配置
├── package.json                 # 根项目依赖与启动/构建脚本
├── server.js                    # 一体化预览服务入口（Port 3000）
│
├── server/                      # 🛠️ 共用后端服务与 API 实现（与 Web 前端同属项目一）
│   ├── server-web.js            # 【项目一】Web 前端 + 共用后端一体化 Express + WS 实例
│   ├── server-web-backend.js    # 语义化重导出至 server-web.js
│   ├── index.js                 # 独立无头后端 API + WebSocket 服务（默认端口 3001）
│   ├── server-app.js            # 可选：Mobile 生产静态页托管与 HTTP/WS 透传代理脚本
│   ├── webhook.js               # Webhook 核心路由 (POST /webhook/ring)
│   ├── webhook-logic.js         # 纯逻辑：内存幂等去重 (FIFO 1000条)、格式校验
│   ├── webhook-logic.test.js    # Webhook 路由与去重算法单元测试
│   ├── auth.js                  # 账户服务 (注册、登录、修改资料、密码找回验证码)
│   ├── auth.test.js             # 账户与会话管理单元测试
│   └── server-deployment.test.js# 服务导出与架构隔离单元测试
│
├── src/
│   ├── assets/                  # 🎨 静态多媒体资源库
│   │   └── audio/               # 🔔 三种不同音色铃声（ring.mp3、focus-end.mp3、break-end.mp3）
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
│   ├── pages/                   # 📄 页面目录规范（按 pages/<Feature>/index.jsx 规范组织）
│   │   ├── AuthModal/           # 🔐 认证模态独立页面（按用户指定 pages/AuthModal/index.jsx 规范）
│   │   │   ├── index.jsx        # 登录、免密验证码、注册与重置密码多模态视图
│   │   │   └── index.scss       # 模态弹窗渐变与平滑展开样式
│   │   ├── index/               # 🏠 双端自适应总入口页面
│   │   │   ├── index.jsx
│   │   │   └── index.scss
│   │   ├── mobile/              # 📱 移动端 App 独立页面入口
│   │   │   └── index.jsx
│   │   └── web/                 # 💻 PC Web 控制台独立页面入口
│   │       └── index.jsx
│   │
│   ├── mobile/                  # 📱 移动端专属子组件
│   │   ├── MobileApp.jsx        # 移动端主界面（六大功能聚合、全局响铃监听）
│   │   └── components/
│   │       ├── MobileHeader.jsx # 移动端顶栏（状态徽标、已连接台数、登录与切换 PC）
│   │       ├── MobileNav.jsx    # 功能导航栏（番茄钟/闹钟/打卡/骑行/记录/我的）
│   │       ├── QuickActions.jsx # 快捷操作条（静音穿透发声测试、屏幕常亮保持）
│   │       └── DevPanel.jsx     # 开发者调试与 WSS 诊断折叠卡片
│   │
│   ├── web/                     # 💻 Web / PC 控制台专属子组件
│   │   ├── WebApp.jsx           # PC 控制台主界面（选项卡切换、音频试听、状态轮询）
│   │   └── components/
│   │       ├── WebHeader.jsx    # 控制台顶栏（服务健康指标、登录/注册、切换移动端）
│   │       ├── ClientsPanel.jsx # [TAB 1] 实时在线 WebSocket 客户端列表与心跳 Ping
│   │       ├── TriggerPanel.jsx # [TAB 2] Webhook 模拟触发器（预设文案、即时响铃测试）
│   │       ├── LogsPanel.jsx    # [TAB 3] 审计日志面板（状态筛选、关键词搜索、清空日志）
│   │       ├── CodeGenPanel.jsx # [TAB 4] 接口对接代码生成器 (cURL, Node.js, Python, Go)
│   │       └── WebProfilePanel.jsx # [TAB 5] 账户管理（双端同步统计、专属 Token 复制管理）
│   │
│   ├── services/                # 🔌 基础服务层
│   │   ├── audio.js             # Web Audio + HTML5 Audio 静音穿透发声引擎 (3组高品质音频)
│   │   ├── websocket.js         # WebSocket 连接池、指数退避重连与消息订阅
│   │   ├── auth.js              # 用户认证、Token 保存与会话订阅
│   │   └── taro-shim.js         # 跨平台 Taro API Web 垫片
│   │
│   ├── utils/                   # 🧮 纯业务逻辑与单测
│   │   ├── routing-logic.js     # 路由模式解析纯函数（解析 pathname / query / env）
│   │   ├── routing-logic.test.js# 路由决策单元测试
│   │   ├── timer-logic.js       # 番茄钟倒计时与阶段推进逻辑
│   │   ├── auth-logic.js        # 邮箱验证、验证码校验与用户预设
│   │   ├── cycling-logic.js     # MET 标准骑行卡路里计算算法
│   │   ├── history-logic.js     # 响铃历史记录过滤与格式化
│   │   └── counter-logic.js     # 计数器防负数算法与进度统计
│   │
│   └── assets/
│       └── audio/               # 🔔 本地内置音频文件 (ring.mp3, focus-end.mp3, break-end.mp3)
```

---

## 三、本地起动指南 (Development)

### 1. 安装依赖

进入项目根目录执行：

```bash
npm install
```

### 2. 快捷启动命令

在 `package.json` 中配置了契合双服务架构的清晰起动命令：

| 命令 | 对应项目 | 默认监听端口 | 访问地址与功能职责 |
| :--- | :--- | :--- | :--- |
| **`npm run dev:web-backend`**<br>(或 `npm run dev:web`) | **【项目一：Web 前端 + 共用后端】** | `3000` | Web 控制台: `http://localhost:3000/web`<br>Webhook 接收: `POST http://localhost:3000/webhook/ring`<br>唯一 WebSocket: `ws://localhost:3000/ws`<br>认证 API: `http://localhost:3000/api/auth/*` |
| **`npm run dev:mobile`**<br>(或 `cd mobile && npm run dev`) | **【项目二：Mobile 独立纯前端】** | `3002` | Mobile 首页: `http://localhost:3002`<br>Vite 自动代理 `/api`、`/webhook`、`/ws` 到 `http://localhost:3000`（无独立后端） |
| **`npm run dev`** 或 **`npm start`** | **根目录一体化预览模式** | `3000` | 访问 `http://localhost:3000` 智能分发，支持顶栏一键切换 Web 与 Mobile |

### 3. 自动化测试

项目内包含 41 项完备的单元测试，涵盖路由分发、认证状态、计时器循环、骑行计算与去重机制：

```bash
npm test
```

---

## 四、生产构建指南 (Build)

运行构建命令将生成多页面静态包到 `dist/` 目录：

```bash
npm run build
```

构建产物结构：
```text
dist/
├── index.html           # 统一自适应页面
├── mobile.html          # 移动端独立静态页
├── web.html             # Web 控制台独立静态页
└── assets/              # 编译后的 CSS、JS 与音频资源
```

此外，如仅需构建单端产物：
- 构建移动端：`npm run build:mobile`
- 构建 Web 端：`npm run build:web`

---

## 五、生产部署方案 (Deployment)

### 方案 A：单实例融合部署 (推荐，极简运维)

最简单、资源开销最小的部署方式。一个 Node.js 进程即可同时处理前端静态资源路由、WebSocket 实时长连接以及外部 Webhook 调用。

1. **构建生产包**：
   ```bash
   npm run build
   ```
2. **启动生产服务**：
   ```bash
   PORT=3000 NODE_ENV=production node server.js
   ```
3. 服务将自动代理静态资源并处理单页刷新重定向：
   - 访问 `http://your-server-ip:3000/` 自动路由
   - 访问 `http://your-server-ip:3000/mobile` 访问移动端
   - 访问 `http://your-server-ip:3000/web` 访问 PC 控制台
   - 外部调用 `POST http://your-server-ip:3000/webhook/ring` 推送响铃

---

### 方案 B：双项目分离部署（Web+后端项目，Mobile 独立纯前端共用该后端）

1. **部署【项目一：Web 前端 + 共用后端】（端口 3000）**：
   ```bash
   npm run build:web
   PORT=3000 NODE_ENV=production node server/server-web.js
   # 或 npm run start:web-backend
   ```
   - 提供 Web 控制台 (`http://your-server-ip:3000/web`)、全部 REST API (`/api/*`、`/webhook/ring`) 与唯一共用 WebSocket (`/ws`)。

2. **部署【项目二：Mobile 独立纯前端】（二选一）**：
   - **方式 1（推荐：纯静态托管 / CDN / Nginx + 跨源直连后端）**：
     ```bash
     # 编译时指定共用后端域名（如 https://api.yourdomain.com）
     VITE_API_BASE_URL=https://api.yourdomain.com npm run build:mobile
     # 将 mobile/dist/ 上传至任意静态托管或 Nginx 站点即可，无需 Node 进程
     ```
   - **方式 2（Node 静态托管 + 同源反代）**：
     ```bash
     npm run build:mobile
     APP_PORT=3002 BACKEND_URL=http://your-server-ip:3000 NODE_ENV=production node server/server-app.js
     ```
     - 访问地址：`http://your-server-ip:3002`，所有 `/api/*`、`/webhook/*` 与 `/ws` 升级直接透传到共用后端（无重复后端逻辑）。

---

### 方案 C：PM2 双服务进程守护配置

在生产环境中推荐使用 **PM2** 进行双服务的开机自启、奔溃自动重启和进程监控。

在项目根目录下创建 `ecosystem.config.cjs`：

```javascript
module.exports = {
  apps: [
    {
      name: 'service-1-backend-web',
      script: 'server/server-web.js',
      instances: 1,
      autorestart: true,
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        WEBHOOK_TOKEN: 'dev-token',
      },
    },
    {
      name: 'service-2-mobile-app',
      script: 'server/server-app.js',
      instances: 1,
      autorestart: true,
      env: {
        NODE_ENV: 'production',
        APP_PORT: 3002,
        BACKEND_URL: 'http://localhost:3000',
      },
    },
  ],
};
```

管理命令：
```bash
# 启动应用
pm2 start ecosystem.config.cjs

# 查看日志与运行状态
pm2 status
pm2 logs pomodoro-fullstack

# 保存配置以便开机自启
pm2 save
pm2 startup
```

---

### 方案 D：Nginx 反向代理与 SSL 配置

如果使用 Nginx 作为网关并开启 HTTPS/WSS 加密，配置范例如下：

```nginx
# HTTP 自动重定向到 HTTPS
server {
    listen 80;
    server_name pomodoro.yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name pomodoro.yourdomain.com;

    ssl_certificate /etc/nginx/ssl/pomodoro.crt;
    ssl_certificate_key /etc/nginx/ssl/pomodoro.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    # 1. 静态与主站代理
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # 2. WebSocket 长连接升级配置 (必须)
    location /ws {
        proxy_pass http://127.0.0.1:3000/ws;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400s; # 保持长连接避免被超时切断
    }

    # 3. Webhook 接口反代
    location /webhook/ {
        proxy_pass http://127.0.0.1:3000/webhook/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Webhook-Token $http_x_webhook_token;
    }
}
```

---

### 方案 E：Docker 容器化部署

创建 `Dockerfile`：

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY package*.json ./
RUN npm install --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server
COPY --from=builder /app/server.js ./server.js

EXPOSE 3000
CMD ["node", "server.js"]
```

运行 Docker 容器：
```bash
# 构建镜像
docker build -t pomodoro-webhook:latest .

# 启动容器
docker run -d \
  --name pomodoro-app \
  -p 3000:3000 \
  -e PORT=3000 \
  -e DEFAULT_WEBHOOK_TOKEN=your-custom-token \
  --restart unless-stopped \
  pomodoro-webhook:latest
```

---

## 六、环境变量与网络端口一览表

| 变量名 | 默认值 | 作用说明 |
| :--- | :--- | :--- |
| `PORT` | `3000` | 主服务或独立部署时监听的 HTTP & WebSocket 端口 |
| `NODE_ENV` | `development` | 运行环境，设为 `production` 时自动启用压缩和静态分发优化 |
| `DEFAULT_WEBHOOK_TOKEN` | `dev-token` | 默认未绑定用户时的全局 Webhook 鉴权 Token |
| `VITE_APP_MODE` | `""` | 可设为 `app` 或 `pc`，强制指定前端编译或启动模式 |

---

## 七、Webhook 对接与排错说明

外部系统可通过标准 HTTP POST 调用触发各在线设备的广播响铃。

### 1. 快速调用示例 (cURL)

```bash
curl -X POST http://localhost:3000/webhook/ring \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Token: dev-token" \
  -d '{
    "eventId": "deploy-success-9901",
    "source": "GitLab CI",
    "message": "生产镜像打包上线成功！",
    "durationMs": 4000,
    "sound": "ring"
  }'
```

### 2. 常见调用结果说明

- **HTTP 200 `{"ok": true, "clientsNotified": 2}`**：广播成功，已有 2 台在线设备成功触发响铃。
- **HTTP 200 `{"ok": true, "duplicate": true}`**：幂等去重命中（相同的 `eventId` 在过去 1000 次内已被消费），避免重复响铃。
- **HTTP 401 `{"error": "Unauthorized"}`**：请求头中未附带 `X-Webhook-Token` 或 Token 错误。
- **HTTP 400 `{"error": "Missing message"}`**：缺少必需的 `message` 提醒文本。
