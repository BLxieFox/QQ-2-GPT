# Flutter 桌面版 · Windows x64

运行 QQ-2-GPT.exe。第一次运行会把 Flutter、Node.js 和项目服务解压到本地应用数据目录，后续启动复用已解压的版本。无需另装 Node、Flutter 或 npm。桌面窗口负责启动、停止和重启，关闭窗口后子进程通过标准输入管道断开退出。

1. 启动已登录的 OneBot v11 客户端。在桌面窗口填写 WebSocket 地址和访问密钥，保存并重启。如果 8000 已占用，改用空闲端口。请勿同时为同一账号运行两份自动回复。
2. 点击「打开完整控制台」，在默认浏览器中配置主人、白名单、模型 API、人设和行为。首次安装不启用自动回复，也不启动本地模型。
3. 使用 Codex 时建议选择 HTTP MCP。stdio 使用当前版本的内置 Node 和共享配置，版本升级后可在控制台重新生成路径。

## 数据与升级

- 配置和图库在 %LOCALAPPDATA%\QQ2GPT\profile 下的 .env 与 ai-images。新安装独立于源码目录。要迁移旧配置，先停止旧服务和桌面服务，备份后复制这两项，再启动桌面版。请保护配置目录、控制台链接与浏览器历史中的管理员令牌。
- 解压目录为 %LOCALAPPDATA%\QQ2GPT\versions。程序不自动删除旧版，避免影响正在运行的 stdio 客户端。
- EXE 包含同一份 WebUI、HTTP MCP、stdio 入口、REST、工具目录和自动回复桥。QQ 客户端、第三方 OneBot 服务、外部模型和个人账号数据需另行提供。实际 QQ 空间、戳一戳等能力取决于客户端支持，依赖 Linux 显示环境的登录辅助工具不适用于原生 Windows。

## 从仓库构建

在 Windows x64 上安装 Flutter stable（Dart 3.13）、Visual Studio C++ 桌面开发组件、.NET Framework 4.8 和 Node.js 24。项目根目录执行以下 PowerShell 命令。

```powershell
npm.cmd ci
.\scripts\build-windows.ps1
```

脚本使用独立临时目录以支持含中文的源码路径。临时路径包含非 ASCII 字符时，传入 -Work 指定一个尚不存在的英文绝对目录。构建需要访问 npm、Flutter 缓存源和 Node.js 许可文件。脚本保留暂存目录供排障。打包时只复制指定资源与生产依赖，不复制工作目录中的 .env 或 QQ 数据。请在再分发前核对第三方依赖的许可。

通过 Dart 静态分析、Flutter 组件测试、服务端测试和隔离启动检查后，输出 desktop/build/QQ-2-GPT.exe。启动检查使用随机本地端口、临时配置和无效的 OneBot 地址，不连接真实 QQ。
