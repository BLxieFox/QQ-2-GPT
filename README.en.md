# qq2gpt

[简体中文](README.md) | **English**

Bridge your own QQ account to GPT, Claude or any other AI over **MCP** or a plain **JSON HTTP API**: send and receive text, images, voice, video and files; recognise the owner QQ number; restrict chats with user and group whitelists.

Forked from [zongwei-tang/qq-mcp](https://github.com/zongwei-tang/qq-mcp) (MIT). Additions:

| Feature | Details |
| --- | --- |
| Owner QQ | `QQ_OWNER_QQ` (comma-separated). Every message record carries `sender_qq` and `is_owner`; text lines append `[主人]`; `get_owner` tool + `/policy` endpoint. |
| User whitelist | `QQ_USER_WHITELIST`: QQ numbers allowed in private chat. The owner is always allowed. Empty = owner only. `*` = everyone. |
| Group whitelist | `QQ_GROUP_WHITELIST`: allowed group numbers. Empty = no group. `*` = every group. |
| Two-way enforcement | Inbound events from non-whitelisted chats are dropped (`blocked_events` counter). Every outbound OneBot action is checked by its `group_id` / `user_id` / `target_id` / `friend_id`; `get_msg` and `delete_msg` are verified against the whitelist as well. `find_contact` / `list_contacts` only expose whitelisted contacts. |
| JSON REST API | `/api/<token>/policy`, `/tools` (OpenAI function schemas), `/call`, `/messages` (with long-poll), `/send` (text + image + voice + video + file in one request). |
| OpenAI example | `examples/openai-tools.mjs`: zero-dependency function-calling loop for any OpenAI-compatible `/chat/completions` endpoint. |

Everything else comes from upstream: 260+ MCP tools for messages, groups, files and QQ空间 (Qzone); `send_text`, `send_image`, `send_voice`, `send_video`, `send_file`, `view_image`, `read_chat`, `get_unread`, `wait_for_message`, `onebot_call`, QR login page and re-login watchdog.

## Quick start

Requirements: Node 24.22.1+ on the 24.x line or 26.12.1+ recommended (the pinned @snowluma/mcp catalog is deprecated) and a OneBot v11 WebSocket runtime (SnowLuma / NapCat / LLBot). Voice conversion needs ffmpeg (included in the Docker image).

```bash
npm ci
npm run build
npm run setup             # creates a private .env and random admin token on first use
# Set ONEBOT_WS_URL and ONEBOT_ACCESS_TOKEN in .env for your own runtime.
npm run local             # localhost only, HTTP MCP + REST + WebUI + reply bridge
# In a separate terminal use npm run panel to print the private access link.
# or: node dist/index.js  (MCP over stdio, e.g. Claude Desktop)
```

Open `http://<host>:<port>/login/<MCP_AUTH_TOKEN>/` for the control panel (QR login page: `.../login`, or call the `qq_login` tool).

### WebUI control panel

The WebUI is a single dependency-free HTML page served by `qq2gpt serve` at `/login/<MCP_AUTH_TOKEN>/`:

- **Overview**: OneBot connection, bot QQ, owner QQ, blocked events, whitelist summary, last 20 cached messages, QR-login link.
- **Owner & whitelists**: edit `QQ_OWNER_QQ`, `QQ_USER_WHITELIST`, `QQ_GROUP_WHITELIST`; saved changes apply **immediately** and are written atomically back to `.env`. Invalid entries are rejected.
- **API**: copy MCP URL (`/mcp`), REST base (`/api`), token and ready-made curl examples.
- **AI model**: edit the auto-reply bridge's `AI_PROVIDER`, `OPENAI_BASE_URL`/`OLLAMA_URL`, `AI_MODEL`, `OPENAI_API_KEY`, `AI_VISION`, `AI_TIMEOUT_MS`; “Test connection” probes `GET /models` or `/api/tags`. Restart `npm run bridge` after saving.
- **Codex**: generate and write the `[mcp_servers.qq2gpt]` table into `~/.codex/config.toml` (Streamable HTTP or stdio mode); the existing file is backed up first. Restart Codex afterwards.

Management endpoints (Bearer auth supported): `GET /settings`, `POST /policy`, `POST /ai-config`, `POST /ai-test`, `GET /codex`, `POST /codex/apply`. `QQ2GPT_ENV_FILE` overrides the edited `.env`; `CODEX_CONFIG` / `CODEX_HOME` override the Codex config location.

Codex snippet (`~/.codex/config.toml`):

```toml
[mcp_servers.qq2gpt]
url = "http://127.0.0.1:8000/mcp"
http_headers = { Authorization = "Bearer <MCP_AUTH_TOKEN>" }
```

Docker:

```bash
docker build -t qq2gpt .
docker run -d --name qq2gpt --shm-size=1g \
  -e MCP_AUTH_TOKEN=$(openssl rand -hex 24) \
  -e QQ_OWNER_QQ=123456789 \
  -e QQ_USER_WHITELIST=234567890,345678901 \
  -e QQ_GROUP_WHITELIST=456789012 \
  -p 8000:8000 -v qq2gpt-data:/data qq2gpt
```

- MCP: `http://<host>:8000/mcp/<MCP_AUTH_TOKEN>` or `/mcp` with `Authorization: Bearer <token>`.
- REST: `http://<host>:8000/api/<MCP_AUTH_TOKEN>/...` or `/api/...` with Bearer auth.
- Health: `GET /health`.

## Environment variables

See [.env.example](.env.example).

| Variable | Meaning |
| --- | --- |
| `MCP_AUTH_TOKEN` | Required for `serve`, ≥24 chars; authenticates both MCP and REST |
| `HOST` / `PORT` | HTTP bind address/port (`0.0.0.0` / `8000` default) |
| `ONEBOT_WS_URL` / `ONEBOT_ACCESS_TOKEN` | OneBot v11 WebSocket endpoint/token |
| `QQ_OWNER_QQ` | Owner QQ number(s) |
| `QQ_USER_WHITELIST` | Private-chat QQ whitelist (owner always allowed; empty = owner only; `*` = all) |
| `QQ_GROUP_WHITELIST` | Group whitelist (empty = none; `*` = all) |
| `QQ_TOOLSETS`, `QQ_READ_ONLY`, `QQ_DISABLED_TOOLS` | Restrict exposed tools |
| `QQ_EVENT_BUFFER`, `QQ_MAX_OUTPUT_CHARS`, `QQ_MCP_HOME`, `QQ_DOWNLOAD_DIR` | Buffers and paths |
| `NOTIFY_WEBHOOK`, `PUBLIC_URL`, `QQ_WATCHDOG*` | Upstream login notification/watchdog |

Whitelists are read at process start; restart after changes. QQ/group numbers are matched as exact strings.

## Owner recognition and whitelist semantics

- `isOwnerQQ(qq)` compares against `QQ_OWNER_QQ`. Message records from `read_chat`, `get_unread`, `wait_for_message`, `get_events` and REST `/messages` include `sender_qq` and `is_owner`; text lines become `#id time nick(QQ) [主人]: text`. `get_owner` (or `GET /policy`) shows the rules and, with `qq`, returns `{is_owner, private_allowed}`. Recognition is by configured QQ number, not authentication.
- Private chats: whitelisted users + every owner. With an empty list only owners are reachable in private.
- Groups: only listed groups are reachable; every member's messages in an allowed group are visible and the owner's own messages are flagged `is_owner`.
- Inbound: `eventAllowed()` runs before an event enters the buffer (`group_id` for group events, `target_id`/`user_id` for private messages and notices, `meta_event` always allowed). Dropped events increment `blocked_events`.
- Outbound: `checkActionPolicy()` runs on every `onebot.call`; a `group_id` binds the action to the group whitelist, otherwise `user_id ?? target_id ?? friend_id` must be an allowed private peer. `get_msg` results and `delete_msg` targets are checked with `checkMessagePolicy()`.
- Contact search and listings only return whitelisted entries.
- Kicked from a group: when OneBot sends `notice.group_decrease` with `sub_type=kick_me` (or `user_id` equal to the bot's own QQ), the group is added to `kicked_groups`; every subsequent action carrying that `group_id` is rejected before it reaches QQ with a "removed from the group, rejoin first" message. A `group_increase` for the bot itself or a fresh OneBot connection clears the mark. Runtime send failures such as "你已被移出群聊" are also returned verbatim as tool errors instead of being swallowed. `GET /policy` exposes `kicked_groups`.

## REST API (for OpenAI function calling, curl, n8n…)

Base: `http://<host>:8000/api/<MCP_AUTH_TOKEN>` (Bearer auth also supported at `/api/...`). Success shape `{"ok":true,...}`; errors `{"ok":false,"error":"..."}`.

| Endpoint | Purpose |
| --- | --- |
| `GET /policy` | Owner, whitelists, connection state, `self_qq`, `blocked_events` |
| `GET /tools` | OpenAI function-calling tool list |
| `POST /call` | `{name, arguments}` → run any MCP tool (`{ok:true,result}`, image results as `{ok:true,text,image:{mimeType,dataBase64}}`) |
| `GET /messages?since=&limit=&wait=&include_self=&target=` | Whitelisted messages oldest-first; pass the returned `latest_seq` as `since`; `wait` long-polls up to 60s; `target` may be `group:<id>` or `qq:<id>` (403 if not whitelisted) |
| `POST /send` | `{target, text?, image?, voice?, video?, file?, caption?, reply_to?, mention?, as_sticker?, thumb?, name?, folder_id?}` |

```bash
TOKEN=your_MCP_AUTH_TOKEN
curl "http://127.0.0.1:8000/api/$TOKEN/messages?since=0&limit=50"
curl -X POST "http://127.0.0.1:8000/api/$TOKEN/send" -H "content-type: application/json" \
  -d '{"target":"qq:123456789","text":"task finished"}'
curl -X POST "http://127.0.0.1:8000/api/$TOKEN/send" -H "content-type: application/json" \
  -d '{"target":"group:456789012","image":"C:/data/a.png","caption":"screenshot"}'
```

Function-calling loop:

```bash
export QQ2GPT_URL=http://127.0.0.1:8000 MCP_AUTH_TOKEN=your_token AI_API_KEY=sk-...
# optional: AI_BASE_URL, AI_MODEL
node examples/openai-tools.mjs "Check the unread QQ messages and reply where needed"
```

## Tests

`npm test` builds and runs 20 offline end-to-end tests (fake OneBot WebSocket + real MCP HTTP): auth, tool list, parameter coercion, message segments, ambiguous contacts, owner recognition (`get_owner`, `sender_qq`, `is_owner`, `[主人]`), outbound denial for non-whitelisted users/groups/raw actions, inbound dropping + `blocked_events`, `get_msg` post-check, REST `/tools` `/call` `/send` `/messages` `/policy`, Bearer auth, login-page script validity, the kicked-from-group flow (blocked sends, rejoin clears it, runtime "你已被移出群聊" error surfaced), WebUI page/script validity, `/settings`, live whitelist update + `.env` persistence + invalid input rejection, masked AI config save, idempotent Codex config upsert with backup, and the AI connectivity probe.

## License

MIT, with upstream copyright [zongwei-tang/qq-mcp](https://github.com/zongwei-tang/qq-mcp) contributors. The runtime dependency [SnowLuma](https://github.com/TomyJan/SnowLuma) and the `@snowluma/mcp` action catalog are source-available / non-commercial and are downloaded at build time, not bundled in this repository; obtain permission from the SnowLuma author for commercial use. QQ is Tencent software; this project is not affiliated with Tencent or SnowLuma.
