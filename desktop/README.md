# Flutter 桌面版 · Windows x64

运行 QQ-2-GPT.exe。第一次运行会把 Flutter、Node.js 和项目服务解压到本地应用数据目录，后续启动复用已解压的版本。无需另装 Node、Flutter 或 npm。桌面窗口负责启动、停止和重启，关闭窗口后子进程通过标准输入管道断开退出。

1. 启动已登录的 OneBot v11 客户端。使用 NapCat 自包含版时，可在「服务概览 → 启动 / 配置 NapCat」填写本机可信目录（内含 node.exe、index.js 和 napcat 子目录），按需填写机器人 QQ 快捷登录，或留空后点击「查看登录画面」扫描新二维码。勾选随桌面服务启动即可在下次启动时联动，选择「解除联动」可关闭。配置保存在本机 profile/napcat-launch.json。NapCat 独立运行，关闭窗口不会强退 QQ。在桌面窗口填写 WebSocket 地址和访问密钥，保存并重启。如果 8000 已占用，改用空闲端口。请勿同时为同一账号运行两份自动回复。
2. 在软件左侧配置主人、白名单、模型 API、人设、行为和权限。所有页面由 Flutter 原生绘制，打包版关闭 WebUI 路由。首次安装不启用自动回复，也不启动本地模型。
3. 点击「Agent 接入 → 复制接入提示词」，粘贴给同一台 Windows 电脑上的 Agent。提示词只包含安装版本标识、环境变量和规则，不包含真实用户名、QQ 号、人设正文或任何密钥。Agent 应检查工具、配置 MCP 并使用 agent_wait 循环接收私聊和允许的群聊。保持桌面服务和客户端运行。客户端能否持续调用工具、写入配置或热加载取决于其权限与功能。
4. 如需手动配置，复制 Trae JSON 或 Codex TOML 到本机 MCP 设置。也可直接选择「写入 Codex 配置」，核对路径后确认。软件会备份已存在的配置。STDIO 通过内置 Node 连接本地服务，共用监听游标和行为限制。更新 EXE 后重新生成配置并重连，避免引用旧版本目录。若客户端暂不支持热加载，提示词包含通过内置调用器继续本轮对话的步骤。
5. 只把配置交给可信客户端。免手填令牌的连接仍能调用已开放的 MCP 工具。请先设置白名单和权限，避免公开包含本地路径的配置片段。

## 数据与升级

- 配置和图库在 %LOCALAPPDATA%\QQ2GPT\profile 下的 .env 与 ai-images。新安装独立于源码目录。要迁移旧配置，先停止旧服务和桌面服务，备份后复制这两项，再启动桌面版。请保护配置目录，不要分享 API 管理页中的管理员令牌。
- 解压目录为 %LOCALAPPDATA%\QQ2GPT\versions。程序不自动删除旧版，避免影响正在运行的 stdio 客户端。
- EXE 包含原生面板、HTTP MCP、stdio 接入器、REST、工具目录和自动回复桥。QQ 客户端、第三方 OneBot 服务、外部模型和个人账号数据需另行提供。实际 QQ 空间、戳一戳等能力取决于客户端支持，依赖 Linux 显示环境的登录辅助工具不适用于原生 Windows。

## 从仓库构建

在 Windows x64 上安装 Flutter stable（Dart 3.13）、Visual Studio C++ 桌面开发组件、.NET Framework 4.8 和 Node.js 24。项目根目录执行以下 PowerShell 命令。

```powershell
npm.cmd ci
.\scripts\build-windows.ps1
```

脚本使用独立临时目录以支持含中文的源码路径。临时路径包含非 ASCII 字符时，传入 -Work 指定一个尚不存在的英文绝对目录。构建需要访问 npm、Flutter 缓存源和 Node.js 许可文件。脚本保留暂存目录供排障。打包时只复制指定资源与生产依赖，不复制工作目录中的 .env 或 QQ 数据。请在再分发前核对第三方依赖的许可。

通过 Dart 静态分析、Flutter 组件测试、服务端测试和隔离启动检查后，输出 desktop/build/QQ-2-GPT.exe。启动检查使用随机本地端口、临时配置和无效的 OneBot 地址，不连接真实 QQ。
