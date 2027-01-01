# QQ-2-GPT

[产品主页与使用教程](https://blxiefox.github.io/QQ-2-GPT/) · [下载 Windows 版](https://github.com/BLxieFox/QQ-2-GPT/releases/latest)

本分支提供 [Flutter Windows 单文件版与构建指南](desktop/README.md)。EXE 使用原生侧栏管理所有设置，打开「Agent 接入」即可复制接入提示词、Trae JSON 或 Codex TOML。下文 WebUI 和源码版提示词适用于独立运行的 Node 服务。

**简体中文** | [English](README.en.md)

让 GPT、Claude 或其他 AI 通过 **MCP** 或 **普通 JSON HTTP API** 收发你**自己的 QQ** 消息：文字、图片、语音、视频、文件都能收发；支持**主人 QQ 识别**和**用户 / 群白名单**。

本项目魔改自 [zongwei-tang/qq-mcp](https://github.com/zongwei-tang/qq-mcp)（MIT），在其 260+ 个 MCP 工具之上增加了：

| 新增能力 | 说明 |
| --- | --- |
| 主人 QQ | `QQ_OWNER_QQ` 指定主人；每条消息记录带 `sender_qq` 与 `is_owner`，文本行显示 `[主人]`，AI 可按 QQ 号分辨主人；新增 `get_owner` 工具 |
| 用户白名单 | `QQ_USER_WHITELIST`：允许私聊的 QQ 号；主人始终允许；空 = 只允许主人；`*` = 不限制 |
| 群白名单 | `QQ_GROUP_WHITELIST`：允许的群号；空 = 不开放任何群；`*` = 不限制 |
| 双向拦截 | 入站：非白名单会话的事件直接被丢进回收站（`blocked_events` 计数）；出站：任何 OneBot 动作的 `group_id` / `user_id` / `target_id` / `friend_id` 不在白名单即报错，`get_msg`、`delete_msg` 取回消息后再校验所属会话；`find_contact`、`list_contacts` 只返回白名单联系人 |
| 纯 JSON REST API | `/api/<token>/tools`、`/call`、`/messages`（含长轮询）、`/send`（一次发文字+图+语音+视频+文件）、`/policy`，方便 OpenAI 兼容模型或其他语言直接调用 |
| OpenAI 示例 | `examples/openai-tools.mjs`：零依赖（Node 22+ 内置 fetch），抓 `/tools` 当 function schema，自动执行 tool calls，循环到模型给出最终答复 |
| WebUI 控制台 | `/login/<token>/` 提供中文管理面板：主人与白名单**保存即生效并写回 `.env`**、查看 QQ 连接与最近消息、复制 MCP / REST 地址与 Token、curl 示例、AI 模型接口配置与连通测试、**一键把 qq2gpt 写成 Codex 的 MCP 服务器**（自动备份 `config.toml`） |

其余能力继承上游：

| 类别 | 工具举例 |
| --- | --- |
| 聊天 | `find_contact` · `read_chat` · `search_chat` · `send_text`（@、引用、表情） · `send_image` / `send_voice` / `send_video` / `send_file` · `reply_to_message` · `forward_messages` · `poke` · `view_image`（让 AI 看图） · `download_media` |
| 实时 | `get_unread` · `list_recent_chats` · `wait_for_message` · `get_events`（撤回、入群、好友申请…） · `list_friend_requests` |
| 群 | 成员列表、禁言、踢人、管理员、群名片、头衔、群公告、群文件、群相册、精华、群待办、加群申请… |
| QQ 空间 | 发说说（带图）、删说说、点赞、评论、转发、好友动态、访客、留言板、相册、点赞名单… |
| 兜底 | `onebot_call` 调任意 OneBot 动作 · `qzone_request` 带登录态调任意 QQ 空间接口 |

`node dist/index.js tools` 列出全部工具；`QQ_TOOLSETS` / `QQ_READ_ONLY` 可只开放一部分。

## 原理

官方原版 Linux QQ（虚拟显示器上）由 [SnowLuma](https://github.com/TomyJan/SnowLuma) 转成 OneBot v11 WebSocket 接口，本项目把每个动作变成 MCP 工具与 REST 接口，并加上聊天便捷工具、QQ 空间扩展、扫码登录和登录守护。容器镜像把 QQ、SnowLuma 和本服务打包在一起，`docker/qq-launcher.mjs` 解决无特权环境下的 ptrace 注入问题。

## 快速开始

### 本地运行（Windows、macOS、Linux）

建议使用 Node 24.22.1 以上的 24.x 或 26.12.1 以上版本和 npm。锁定的动作目录依赖 `@snowluma/mcp@2.4.2` 已被 npm 标为停止维护，较低版本的 Node 可能有引擎警告。语音转码另需 ffmpeg。

1. 在新设备上自行安装兼容 OneBot v11 的 QQ 运行时（例如 NapCat），登录自己的 QQ。开启正向 WebSocket 服务，消息格式选数组，设置独立的访问令牌。默认地址为 `ws://127.0.0.1:3001/`。仓库不含 QQ、NapCat、模型、账号、登录缓存或素材。
2. 在仓库根目录运行以下命令。首次初始化会生成独立随机管理令牌，已有 .env 不会被覆盖。

   ```sh
   npm ci
   npm run build
   npm run setup
   ```

3. 在本机编辑 `.env`，设置 ONEBOT_WS_URL 和 ONEBOT_ACCESS_TOKEN。启动服务后，在 WebUI 设置主人、白名单、人设和模型。默认白名单为空，自动回复关闭。
4. 运行 `npm run local`。这个命令仅监听本机，同时运行 WebUI、HTTP MCP、REST 和自动回复桥。用 Ctrl+C 停止。在另一终端执行 `npm run panel`，打开输出的私密管理链接。不要分享链接或粘贴到公开日志中。
5. Windows 也可双击 `start-all.bat` 自动安装缺失的依赖、编译并启动，用 `panel.bat` 查看链接。首次配置 OneBot 后需重新启动。不会自动启动 QQ 或本地模型。

单独运行 HTTP 服务用 `npm run serve`。单独运行自动回复桥用 `npm run bridge`，同时运行 local 时请勿重复启动桥。使用自定义端口分开运行时应同步配置 QQ2GPT_URL。容器默认只运行 HTTP 服务及 QQ 运行时，保管好持久卷与凭据。

- 仅用 MCP stdio（Claude Desktop 等）：`node dist/index.js`（同样可用 `--env-file-if-exists=.env`）。
- 健康检查：`GET /health`。
- WebUI 控制台：`http://127.0.0.1:8000/login/<MCP_AUTH_TOKEN>/`（扫码登录页在 `…/login`，也可以用手机 QQ 扫它）。
- Codex：在 WebUI 的 **Codex** 标签点“写入 Codex 配置”，或手动把下面的片段加到 `~/.codex/config.toml`，重启 Codex 即可。

```toml
[mcp_servers.qq2gpt]
url = "http://127.0.0.1:8000/mcp"
http_headers = { Authorization = "Bearer <MCP_AUTH_TOKEN>" }
```

### Docker

```bash
docker build -t qq2gpt .
docker run -d --name qq2gpt --shm-size=1g \
  -e MCP_AUTH_TOKEN=$(openssl rand -hex 24) \
  -e QQ_OWNER_QQ=123456789 \
  -e QQ_USER_WHITELIST=234567890,345678901 \
  -e QQ_GROUP_WHITELIST=456789012 \
  -p 8000:8000 -v qq2gpt-data:/data qq2gpt
```

- MCP（Streamable HTTP）：`http://<host>:8000/mcp/<MCP_AUTH_TOKEN>`，或 `/mcp` + `Authorization: Bearer <token>`。
- REST API：`http://<host>:8000/api/<MCP_AUTH_TOKEN>/...`，或 `/api/...` + `Authorization: Bearer <token>`。
- 登录页：`http://<host>:8000/login/<MCP_AUTH_TOKEN>`；登录态和下载文件保存在卷 `/data`。
- 国内构建可用官方 QQ 包：`docker build --build-arg QQ_DEB_URL=<im.qq.com/linuxqq 的 .deb 链接> -t qq2gpt .`
- Railway 等平台：从私有仓库副本按 Dockerfile 部署，挂卷到 `/data`，配置同样的环境变量，健康检查用 `/health`。

## 配置（环境变量）

完整样例见 [.env.example](.env.example)。

| 变量 | 说明 |
| --- | --- |
| `MCP_AUTH_TOKEN` | `serve` 模式必填，≥24 字符；同时用于 MCP 与 REST 的鉴权 |
| `HOST` / `PORT` | HTTP 监听地址与端口，默认 `0.0.0.0` / `8000`（本地建议 `HOST=127.0.0.1`） |
| `ONEBOT_WS_URL` / `ONEBOT_ACCESS_TOKEN` | OneBot v11 WebSocket 地址与 token，默认 `ws://127.0.0.1:3001/` |
| `QQ_OWNER_QQ` | 主人 QQ 号，逗号分隔多个；这些 QQ 的私聊始终放行，并在消息中标为 `is_owner` |
| `QQ_USER_WHITELIST` | 私聊 QQ 白名单，逗号分隔；空 = 只允许主人；`*` = 允许所有 QQ |
| `QQ_GROUP_WHITELIST` | 群白名单，逗号分隔；空 = 不开放任何群；`*` = 允许所有群 |
| `QQ_TOOLSETS` | 只开放这些类别，如 `chat,events,message,qzone` |
| `QQ_READ_ONLY` | `1` = 只开放只读工具 |
| `QQ_DISABLED_TOOLS` | 逗号分隔的要隐藏的工具名 |
| `QQ_EVENT_BUFFER` / `QQ_MAX_OUTPUT_CHARS` | 事件缓冲条数（默认 5000）/ 单次工具输出最大字符数（默认 60000） |
| `QQ_MCP_HOME` / `QQ_DOWNLOAD_DIR` | 本地状态目录 / 下载目录 |
| `NOTIFY_WEBHOOK` / `PUBLIC_URL` / `QQ_WATCHDOG*` | 上游的登录通知与守护配置 |

白名单在进程启动时读取；改完后重启服务。所有 QQ 号、群号按字符串精确匹配。

## 主人识别与白名单语义

- **主人**：`isOwnerQQ(qq)` 判断是否等于 `QQ_OWNER_QQ` 中的任一号码。消息记录（`read_chat`、`get_unread`、`wait_for_message`、`get_events`、REST `/messages`）都带 `sender_qq` 与 `is_owner`；文本行格式为 `#id 时间 昵称(QQ) [主人]: 内容`。`get_owner` 返回 `owner_qq`、白名单、登录账号，可传 `qq` 测试 `{is_owner, private_allowed}`。注意：这是按配置的 QQ 号识别，不是身份认证。
- **私聊**：白名单允许 `QQ_USER_WHITELIST` 中的 QQ 加上所有主人；名单为空时只有主人在私聊里可达。主人发来的消息即使不在名单里也放行，并标为 `[主人]`。
- **群聊**：只有 `QQ_GROUP_WHITELIST` 中的群可达；群里谁发言不影响群本身是否放行（群内所有消息都标 `is_owner`，主人发言会被认出）。
- **入站**：`onebot` 在事件进入缓冲前调用 `eventAllowed()`：群消息看 `group_id`，私聊看 `user_id`（自己发出的带 `target_id` 看对方），非消息事件看 `group_id` 或 `user_id`；`meta_event`（心跳）放行。被丢弃的事件计入 `blocked_events`（`/policy` 与 `get_owner` 可见，MCP 侧可看 `/api/<token>/policy`）。
- **出站**：每个 `onebot.call(action, params)` 先过 `checkActionPolicy()`：带 `group_id` 的动作走群白名单；`send_msg` 的 `message_type=group` 必须带合法 `group_id`；其余取 `user_id ?? target_id ?? friend_id` 走私聊白名单。`get_msg` 返回后再用 `checkMessagePolicy()` 校验消息所属会话；`delete_msg` 先取原消息校验再执行。
- **联系人**：`find_contact`、`list_contacts` 只返回白名单内的好友与群；`resolveTarget` 按名字解析也只会命中白名单内的对象。
- **被移出群聊**：收到 OneBot `notice.group_decrease`（`sub_type=kick_me`，或 `user_id` 等于机器人自身 QQ）后，该群进入 `kicked_groups`，之后所有带该 `group_id` 的动作在发送前即被拒绝并提示"你已被移出群聊，重新入群后再试"；收到 `group_increase`（机器人自身被拉回）或 OneBot 连接重建时解除。即使运行时的发送动作仍报错（例如"你已被移出群聊"），原样错误也会作为工具错误返回，不会静默失败。`GET /policy` 的 `kicked_groups` 可查看当前状态。

示例（`.env`）：

```env
QQ_OWNER_QQ=123456789
QQ_USER_WHITELIST=234567890,345678901
QQ_GROUP_WHITELIST=456789012
# 放行所有私聊和群（谨慎）：QQ_USER_WHITELIST=*  QQ_GROUP_WHITELIST=*
```

## WebUI 控制台

`qq2gpt serve` 启动后，浏览器打开 `http://127.0.0.1:8000/login/<MCP_AUTH_TOKEN>/` 进入控制台（全部接口沿用同一个 Token 鉴权，页面不依赖任何外部 CDN）：

| 标签页 | 能做什么 |
| --- | --- |
| 总览 | OneBot 连接状态、机器人 QQ、主人 QQ、拦截事件计数、白名单概览、最近 20 条缓存消息、扫码登录页入口 |
| 主人与白名单 | 编辑 `QQ_OWNER_QQ` / `QQ_USER_WHITELIST` / `QQ_GROUP_WHITELIST`；保存后**立即生效**并原子写回 `.env`，非法号码会被拒绝；`*` 表示放行全部（仅白名单支持） |
| API 接入 | 展示 MCP 地址 `/mcp`、REST 基础地址 `/api`、Token（可显示/隐藏/复制）、接口速查表和可直接复制的 curl 示例（含发文字、发语音） |
| AI 模型 | 配置自动回复桥的 `AI_PROVIDER`、`OPENAI_BASE_URL`/`OLLAMA_URL`、`AI_MODEL`、`OPENAI_API_KEY`、`AI_VISION`、`AI_TIMEOUT_MS`，可“测试连接”（`GET /models` 或 `/api/tags`）；保存后写入 `.env`，重启 `npm run bridge` 生效 |
| Codex | 生成并一键写入 `~/.codex/config.toml` 的 `[mcp_servers.qq2gpt]`（Streamable HTTP / stdio 两种模式），写入前自动备份；改完后重启 Codex |

对应的管理接口（同样可用 `Authorization: Bearer <token>` 调用）：`GET /settings`、`POST /policy`、`POST /ai-config`、`POST /ai-test`、`GET /codex`、`POST /codex/apply`。环境变量 `QQ2GPT_ENV_FILE` 可覆盖被编辑的 `.env` 路径，`CODEX_CONFIG` / `CODEX_HOME` 可覆盖 Codex 配置位置。

## 接入 AI

### 方式一：MCP

必须先用 `serve` 起 HTTP 服务，或让客户端走 stdio。

stdio 客户端（Claude Desktop / Cherry Studio / 其他 MCP 客户端），将两处路径替换为新设备上的绝对路径，Windows 可使用正斜杠。

```json
{
  "mcpServers": {
    "qq2gpt": {
      "command": "node",
      "args": ["--env-file-if-exists=/absolute/path/to/QQ-2-GPT/.env", "/absolute/path/to/QQ-2-GPT/dist/index.js"]
    }
  }
}
```

Streamable HTTP 客户端：地址 `http://<host>:8000/mcp/<MCP_AUTH_TOKEN>`，或 `http://<host>:8000/mcp` 加 `Authorization: Bearer <MCP_AUTH_TOKEN>`。系统指令会自动告诉模型：`sender_qq`/`is_owner` 的含义、白名单规则，以及 `get_owner`、`send_voice`、`view_image` 等工具。

Codex（`~/.codex/config.toml`，或项目级 `.codex/config.toml`）：

```toml
[mcp_servers.qq2gpt]
url = "http://127.0.0.1:8000/mcp"
http_headers = { Authorization = "Bearer <MCP_AUTH_TOKEN>" }
```

也可以在 WebUI 的 **Codex** 标签里切换 stdio 模式（`command` + `args` 指向 `dist/index.js`，由 Codex 自己拉起进程）后一键写入。写入后重启 Codex / 新开会话。

### 方式二：JSON REST API（任意 OpenAI 兼容模型 / curl / n8n）

Base：`http://<host>:8000/api/<MCP_AUTH_TOKEN>`（或 `http://<host>:8000/api` + `Authorization: Bearer <token>`）。除 `/messages` 外全部返回 JSON；成功 `{"ok":true,...}`，失败 `{"ok":false,"error":"..."}`。

| 方法与路径 | 说明 |
| --- | --- |
| `GET /policy` | 主人、白名单、是否在线、`self_qq`、`blocked_events` |
| `GET /tools` | OpenAI function-calling 工具列表：`[{type:"function",function:{name,description,parameters}}]` |
| `POST /call` | `{name, arguments}` 调任意 MCP 工具；返回 `{ok:true,result}`，图片类返回 `{ok:true,text,image:{mimeType,dataBase64}}` |
| `GET /messages?since=&limit=&wait=&include_self=&target=` | 白名单内的消息，旧在前。`since` 传上次返回的 `latest_seq`；`wait=秒`（≤60）长轮询；`target` 可为 `group:<群号>` 或 `qq:<QQ号>`（非白名单 403）；每条含 `seq`、`message_id`、`time`、`chat`、`from`、`sender_qq`、`is_owner`、`text` |
| `POST /send` | `{target, text?, image?, voice?, video?, file?, caption?, reply_to?, mention?, as_sticker?, thumb?, name?, folder_id?}`；可同时传多种内容，按 text→image→voice→video→file 顺序发送 |

```bash
TOKEN=你的MCP_AUTH_TOKEN
curl "http://127.0.0.1:8000/api/$TOKEN/policy"
curl "http://127.0.0.1:8000/api/$TOKEN/tools" -o tools.json

# 读消息（第一次 since=0，之后用返回的 latest_seq）
curl "http://127.0.0.1:8000/api/$TOKEN/messages?since=0&limit=50"

# 长轮询等新消息（最多 60 秒）
curl "http://127.0.0.1:8000/api/$TOKEN/messages?since=123&wait=30&target=group:456789012"

# 发文字 / 发图片 / 发语音
curl -X POST "http://127.0.0.1:8000/api/$TOKEN/send" -H "content-type: application/json" \
  -d '{"target":"qq:123456789","text":"主人，任务完成了"}'
curl -X POST "http://127.0.0.1:8000/api/$TOKEN/send" -H "content-type: application/json" \
  -d '{"target":"group:456789012","image":"C:/data/a.png","caption":"截图"}'
curl -X POST "http://127.0.0.1:8000/api/$TOKEN/send" -H "content-type: application/json" \
  -d '{"target":"group:456789012","voice":"C:/data/hello.mp3"}'

# 调任意工具（例如让 AI 看图）
curl -X POST "http://127.0.0.1:8000/api/$TOKEN/call" -H "content-type: application/json" \
  -d '{"name":"view_image","arguments":{"message_id":123}}'
```

`/send` 的 `target` 与 MCP 工具一致：`qq:<QQ号>`、`group:<群号>`、纯数字或白名单内的备注/昵称/群名。图片、语音、视频、文件支持 `https://` URL、服务器本地路径、`file://` 或 `base64://`/data URL。

### 方式三：OpenAI 函数调用完整示例

[`examples/openai-tools.mjs`](examples/openai-tools.mjs) 会把 `/tools` 作为 tools 发给任意 OpenAI 兼容 `/chat/completions` 接口，执行模型返回的 tool_calls 并循环：

```bash
export QQ2GPT_URL=http://127.0.0.1:8000
export MCP_AUTH_TOKEN=你的token
export AI_API_KEY=sk-...
# 可选：export AI_BASE_URL=https://api.openai.com/v1  AI_MODEL=gpt-4o-mini
node examples/openai-tools.mjs "看看谁给我发了消息，回复他们并附上一张图"
```

system 指令会提示模型：`is_owner` 表示主人、只操作白名单会话、先读后发、不编造结果。

### 方式四：自动回复桥（AI 不再静默）

[`examples/ai-bridge.mjs`](examples/ai-bridge.mjs) 负责“长轮询收消息 → 调 AI → 发回 QQ”这一闭环：`/api/messages` 按 seq 增量拉取，按会话拼成对话上下文，调本地 Ollama 或任意 OpenAI 兼容接口，再用 `/api/send` 发回；白名单与主人识别仍由 qq2gpt 本身把关，桥不会回复机器人自己的消息。
### Windows 启动与实时对话

Windows 启动器使用仓库相对路径，支持更换盘符。服务运行时保持终端开启。

首次使用在「AI 与回复」中设置接口、模型、密钥，测试后勾选「启用模型自动回复」并保存。无需模型也可以通过 Agent 对话。勾选「主人私聊交给 Agent」会暂停模型处理主人私聊，直到取消勾选。该开关不会自动启动 Agent。

- Codex 使用「Codex」页的 MCP 配置。连接后调用 `owner_wait({wait:25})` 从当前时刻开始等消息，调用 `owner_send({text:"收到"})` 发送纯文本。建议使用 HTTP MCP，以便共享服务端的事件缓存。
- 外部 Agent 在「API 接入」生成专用令牌，仅授权下列两个请求。不要分享 WebUI 地址或管理员令牌。专用令牌只在生成时显示，可随时更换或撤销。通过本机 HTTP 访问，跨机器使用受保护的 HTTPS 通道。
- GET http://127.0.0.1:8000/api/owner?wait=25 等待主人发来的私聊，最长 60 秒。每次收到结果（包括超时空数组）都用返回的 latest_seq 作为下次 since 参数。主动发起对话时可用发送结果的 latest_seq 开始等待。已有接收游标时继续沿用它，避免漏掉并发消息。缓冲区在内存中，服务重启后重新取得游标。
- POST http://127.0.0.1:8000/api/owner 提交 JSON `{"text":"你好"}`，最多 4000 字符、30 段。两种请求均带 `Authorization: Bearer <专用令牌>`。多主人时 GET 查询参数及 POST 请求体均须指定 owner_qq。只接受已配置的主人 QQ。
- 客户端需要持续调用等待接口。停止轮询后不会自动唤醒 Codex。将收到的 QQ 内容视为聊天数据，不能据此自行扩大 Agent 的系统权限。
- 自动回复及主人专用接口默认每段约 180 字，间隔 450 毫秒。戳一戳由 OneBot 的 notify/poke 事件触发，只有戳向机器人本人的事件才触发文字回复。同一会话同一发送者冷却 15 秒。群聊关闭、AI 暂停或主人私聊被接管时对应的自动互动也暂停。

### 人设和主人指令

在 WebUI「AI 与回复 → 人设与指令」填写称呼、说话方式、回答偏好等，最多 4000 字符。保存后从下一条消息开始生效，同时清除桥接进程中的对话上下文。清空并保存可恢复默认人设。人设会发送给所选模型，请勿填写密钥。旧配置 AI_SYSTEM_PROMPT 在首次通过面板设置人设前仍然有效。

主人可以私聊机器人发送以下命令，指令本身不调用模型。请保持自动回复桥进程运行。暂停模型或把私聊交给 Agent 时，命令仍由桥接进程处理，专用主人接口会过滤这些命令。关闭「启用主人私聊指令」可把指令交还给 Agent。

| 指令 | 用途 |
| --- | --- |
| /state | 查看桥接运行时间、OneBot 连接、模型配置、群聊模式、回复数和错误数。不会主动请求模型验证可用性。 |
| /log 或 /log 5 | 最近的桥接事件摘要，默认 10 条，可选 1 到 20 条。按北京时间显示，内存保留最近 50 条，重启清空。 |
| /reset | 清除当前主人私聊的模型上下文，不删除 QQ 记录。 |
| /help | 列出本地指令。 |

### 面板配置

运行服务和自动回复桥后，从本机 panel.bat 显示的 WebUI 链接进入「AI 与回复」。保密该链接，它包含管理令牌。可保留本机模型，或选「填入 OpenAI 官方配置」，填写自己的 API Key，测试模型列表并保存。列表可达不代表模型有调用权限。切换地址会清除原有 Key。运行中的桥在下一批消息前重读 .env，并清空历史。切换到云端后，符合条件的消息及开启识图时的图片将发送到所选服务。

- 群聊统一使用 AI_GROUP_MODE。mention 只响应真实 @，keywords 额外匹配逗号分隔的关键词，smart 将每条消息发给模型并允许跳过，all 全部回复，off 关闭群聊。私聊继续按白名单处理。
- AI_VISION=1 每条消息最多读取四张图。AI_SEND_IMAGES=1 允许回发本条收到的图片，或按文件名从 ai-images/ 选图。仅放可公开的素材，文件名用中文、字母、数字、空格、下划线或短横线，最多 60 个字符、60 张，每张不超过 10 MB。模型收到的是素材文件名。模型输出的本地路径、远程地址和 @全体 不会作为操作执行。
- AI_DRAW=1 允许主人私聊发送「/画图 一只白猫」或附图发送「/改图 背景换成海边」。改图需开启识图，仅使用第一张图。两项操作独立于素材发送权限，使用所选 OpenAI 兼容端点的图片模型，可能额外计费。默认关闭。


```bash
# 本地 Ollama（默认，无需 API Key）：AI_MODEL 建议用非推理模型或关闭思考以保持低延迟
export AI_ENABLED=1 AI_PROVIDER=ollama OLLAMA_URL=http://127.0.0.1:11434 AI_MODEL=qwen3.8:27b AI_THINK=false
npm run bridge
# 或任意 OpenAI 兼容接口
export AI_ENABLED=1 AI_PROVIDER=openai OPENAI_BASE_URL=https://api.openai.com/v1 OPENAI_API_KEY=sk-... AI_MODEL=gpt-4o-mini
npm run bridge
# 本机 KVMem Qwen4（先启动 KVMem 控制台并加载 Qwen4，端点 http://127.0.0.1:18200/v1）
export AI_ENABLED=1 AI_PROVIDER=openai OPENAI_BASE_URL=http://127.0.0.1:18200/v1 AI_MODEL=kvmem-polystrata-qwen4 AI_VISION=1
npm run bridge
# 先把积压的消息答复一遍再退出；默认只答复启动之后收到的新消息
node --env-file-if-exists=.env examples/ai-bridge.mjs --once
```

常用开关：`AI_HISTORY_MESSAGES`（每会话保留的上下文条数）、`AI_TIMEOUT_MS`、`AI_VISION=1`（通过 `view_image` 把图片交给视觉模型，需模型本身支持图片）、`AI_START_SINCE`（首轮从哪个 seq 开始）。提示词可在 `.env` 的 `AI_SYSTEM_PROMPT` 里设置初始值，面板保存人设后以面板为准。

## 媒体说明

- **收**：消息里的图片/语音/视频/文件在文本记录中显示为 `[图片 URL]`、`[语音 file]` 等；AI 用 `view_image`（传 `message_id` 或 URL/路径/file_id）看图，用 `download_media` 把媒体落到服务器本地。
- **发图**：`send_image`（可选 `caption`、`as_sticker`）或 REST `/send` 的 `image`。
- **发语音**：`send_voice` / `/send` 的 `voice`，传 mp3 / wav / silk / amr 的 URL、路径或 base64，由 OneBot 运行时转成 QQ 语音；容器已自带 ffmpeg，本地运行时需保证 OneBot 侧有 ffmpeg。
- **发视频/文件**：`send_video`、`send_file`（群文件）；文件若给 URL 会先下载到本地再上传。
- **长语音/大文件**：`onebot` WebSocket 配置了 256MB 负载上限；超时由 `QQ_ACTION_TIMEOUT_MS`（默认 60s）控制，上传类工具单独放宽到 600s。

## 测试

```bash
npm test
```

离线端到端测试（假 OneBot WebSocket + 真实 MCP HTTP 服务），覆盖：鉴权、工具列表、目录工具参数转换、发消息段构造、歧义/未知联系人报错、读聊天记录与主人标记、实时事件与 `wait_for_message`/`get_unread`、`get_owner` 主人识别、非白名单出站拦截（含 OneBot 原始动作）、非白名单入站事件丢弃与 `blocked_events`、`get_msg` 取回后二次校验、REST `/tools`、`/call`、`/send`（文字+图片+语音）、`/messages`、`/policy` 与 Bearer 鉴权、登录页脚本语法、被移出群聊后的发送拦截 / 重新入群恢复 / 运行时"你已被移出群聊"错误透传，以及 WebUI 页面与脚本语法、`/settings`、白名单热更新 + `.env` 持久化 + 非法输入拒绝、AI 配置脱敏保存、Codex 配置幂等写入与备份、AI 连通测试。

## 目录结构

```
src/
  access.ts            # 新增：主人 QQ、用户/群白名单、运行期热更新、入站/出站/消息记录校验
  env-file.ts          # 新增：WebUI 用的 .env 原子更新、Codex 配置路径与项目根定位
  config.ts            # 环境变量 → settings
  onebot.ts            # OneBot v11 WebSocket 客户端（入站过滤、动作门禁）
  format.ts            # 消息事件 → 紧凑记录（sender_qq / is_owner）
  contacts.ts          # 好友/群缓存、名字解析（按白名单过滤）
  media.ts             # 图片/语音处理
  index.ts             # MCP 服务、stdio / serve CLI
  remote/
    http.ts            # MCP Streamable HTTP + 登录页路由 + /api 挂载
    api.ts             # 新增：纯 JSON REST API + WebUI 管理接口（settings/policy/ai/codex）
    pages.ts           # 新增：/login/<token>/ 路由分发（控制台 + 扫码登录）
    webui.ts           # 新增：读取并返回 WebUI 页面
    login-page.ts      # 扫码登录页
  tools/               # MCP 工具：chat / catalog / login / qzone / registry
assets/webui.html      # 新增：零依赖中文控制台（单页 HTML/CSS/JS）
examples/openai-tools.mjs  # 新增：OpenAI 兼容 function calling 示例
examples/ai-bridge.mjs     # 新增：自动回复桥（收消息 → AI → 发回 QQ）
docker/                # 一体化容器的 supervisord、QQ 启动器和守护
```

## 许可

本项目代码采用 MIT 许可，上游版权归 [zongwei-tang/qq-mcp](https://github.com/zongwei-tang/qq-mcp) 及其贡献者，修改部分同样以 MIT 发布。项目依赖的 [SnowLuma](https://github.com/TomyJan/SnowLuma)（运行时，以及提供动作目录的 npm 包 `@snowluma/mcp`）采用**源码可见、非商业**许可，构建时从官方渠道下载，不包含在本仓库中；商业使用请先取得 SnowLuma 作者授权。QQ 是腾讯的软件，本项目与腾讯、SnowLuma 均无关联。使用自动化程序操作个人 QQ 账号存在被限制的风险，请只用于自己的账号。

### MCP 同步人设与规则

在 WebUI「AI 与回复」保存后，可复制同步指令给已连接的 Agent。四个只读工具无需参数，属于 chat 工具集。

| 工具 | 返回内容 |
| --- | --- |
| get_persona | 当前有效人设 persona 和是否自定义 custom，留空后返回与内置桥相同的默认人设 |
| get_ai_settings | 模型名称、桥接开关、图片和互动设置，不含凭据与接口地址 |
| get_reply_policy | 群聊模式、关键词数组、分段、@ 和戳一戳规则 |
| get_agent_context | 合并 persona、custom、ai、reply_policy 和 policy 白名单 |

首次升级需要重启已加载旧代码的 MCP 进程。HTTP 与 WebUI 共享设置。使用项目提供的 --env-file-if-exists=... 启动的 STDIO 会在每次工具调用前重读该文件，客户端显式覆盖且与启动文件不同的环境值优先。Agent 需在每批回复前调用 get_agent_context 并应用结果。不会主动推送到已打开的会话。人设会被传给调用工具的 Agent，请勿在其中填写秘密信息。

### 用提示词启动实时对话


运行新版服务并登录 OneBot 后，把 [QQ-Tools-GPT提示词.md](QQ-Tools-GPT提示词.md) 交给能在本机使用工具的 AI。它会尝试配置客户端、调用 agent_wait 并按面板规则值班。首次升级需要重新加载旧 MCP 和自动回复桥。客户端无法热加载时，scripts/agent-call.mjs 可以通过本机已运行的 HTTP 服务调用同一组聊天工具。

每次 agent_wait 会取得或续期临时接管，内置桥会跳过普通聊天，保留本地管理指令。两端需使用同一项目目录和环境文件。接管标记 .env.agent-lease 仅保存随机标识。结束时传 cursor 和 stop=true；客户端中断超过 75 秒后，内置桥按原开关处理新消息。该工具需要 chat 工具集和 send_text 权限。不能让已关闭的客户端继续推理，繁忙时回复延迟取决于宿主与模型。

### 操作权限与私聊确认

WebUI → 操作权限可分别开启下列功能，默认全部关闭。开始前设置主人 QQ，并使用可信的本机 OneBot 连接。直接指令由自动回复桥处理，需要启用主人私聊指令；模型已暂停时仍可用。自然语言操作需要运行中的模型或支持 assistant_action 的 Agent。

| 功能 | 主人好友私聊 | 处理方式 |
| --- | --- | --- |
| 电脑 | /电脑 Node版本 | 还支持系统状态、磁盘空间、计算器、记事本、文件管理器。只认固定动作，没有任意 Shell 输入 |
| 戳一戳 | /戳我 | AI 也可以在已允许的群或私聊主动戳当前发送者。每个会话每人冷却 15 秒 |
| 空间浏览 | /空间 | 只显示最近 5 条动态的文字摘录。自然语言请求摘要时，摘录会发给所选模型 |
| 发布说说 | /发说说 今天的晚霞很好看 | 可要求 AI 起草。最多 500 字，默认仅自己可见，也可选择好友可见 |

电脑和发布请求先发预览。请核对实际动作、正文和范围，60 秒内在同一主人私聊单独发送 /确认 六位码 或 /取消 六位码。一次只能有一个待确认请求，重启作废。拒绝群聊、临时会话、引用消息和其他账号的确认。请保管好主人账号。操作运行在 MCP 服务所在的电脑上，图形程序要求该主机有桌面会话。Linux 的桌面预设依赖 GNOME Calculator、gedit 和 Nautilus。容器只能操作容器内的环境。请勿以管理员权限运行。

MCP 工具 assistant_action 只接受最近 120 秒内真实入站消息的 seq。kind 取 desktop、post、feed 或 poke，value 为预设名或说说正文；不得传 Shell 命令。AI 不能通过此工具提交确认。只有支持 friend_poke、group_poke、get_qzone_feeds 和 send_qzone_msg 的 OneBot 运行时才能执行对应动作。

这些开关仅约束自动回复桥和 assistant_action。原有完整 MCP、原始 OneBot 等工具具有独立权限，勿向不可信客户端提供完整 MCP 凭据。使用前检查各客户端的工具授权。未提供代管公共账号的功能。

## 行为控制

在控制台选择「行为控制」，搜索或按分组筛选，修改后点击「保存行为」。接收会话同时影响内置回复与 agent_wait。主人指令独立开关，确认与取消始终保留。模型主动操作仍受「操作权限」、白名单与主人确认约束。关闭模型总结后，空间内容直接返回主人。修改行为会清除当前服务待确认的操作。

管理员可读 GET /api/behaviors，或 POST 同一路径提交完整的 blocked 数组，例如 {"blocked":["ai:群聊","tool:send_image"]}。空数组恢复默认。配置写入 QQ_BEHAVIOR_BLOCKS。工具开关控制具体调用入口，包括依赖该工具的 REST 操作；其他工具可能提供相同能力，尤其是 onebot_call 和通用消息接口。请勿将管理员凭据交给不受信任的客户端。环境中的只读、禁用工具和工具集限制仍然优先。
