import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'service.dart';
import 'napcat.dart';
import 'settings.dart';

Future<void> main(List<String> args) async {
  WidgetsFlutterBinding.ensureInitialized();
  if (args.contains('--smoke-test')) {
    await smokeTest();
    exit(0);
  }
  final home = Platform.environment['LOCALAPPDATA']! + r'\QQ2GPT\profile';
  runApp(Console(service: Service(home)));
}

class Console extends StatelessWidget {
  const Console({super.key, required this.service});
  final Service service;
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorSchemeSeed: const Color(0xff135957),
      fontFamily: 'Microsoft YaHei UI',
      scaffoldBackgroundColor: const Color(0xfff3f6f8),
      inputDecorationTheme: const InputDecorationTheme(
        border: OutlineInputBorder(),
      ),
    ),
    home: Dashboard(service: service),
  );
}

class Dashboard extends StatefulWidget {
  final Service service;
  const Dashboard({super.key, required this.service});
  @override
  State<Dashboard> createState() => _DashboardState();
}

class _DashboardState extends State<Dashboard> {
  Service get svc => widget.service;
  Timer? timer;
  int selected = 0;
  final form = GlobalKey<SettingsViewState>();
  Future<void> select(int index) async {
    if (index == selected) return;
    if (form.currentState?.saving == true) return;
    if (form.currentState?.dirty == true &&
        !await confirm(context, '放弃当前页未保存的更改？'))
      return;
    if (!mounted) return;
    setState(() => selected = index);
  }

  bool busy = false, clear = false;
  String error = '';
  Map? status;
  final port = TextEditingController(),
      url = TextEditingController(),
      keyField = TextEditingController();

  @override
  void initState() {
    super.initState();
    svc.onExit = () {
      if (mounted)
        setState(() {
          status = null;
          error = '服务已退出，请检查配置后重新启动。';
        });
    };
    change();
    timer = Timer.periodic(const Duration(seconds: 5), (_) => refresh());
  }

  Future<void> refresh() async {
    if (!svc.running || busy) return;
    final current = svc.child;
    Map? data;
    try {
      data = await svc.request('settings');
    } catch (_) {}
    if (mounted && current == svc.child) setState(() => status = data);
  }

  Future<void> change({bool stop = false, bool save = false}) async {
    if (busy) return;
    final n = int.tryParse(port.text);
    final u = Uri.tryParse(url.text.trim());
    if (save &&
        (n == null ||
            n < 1 ||
            n > 65535 ||
            u == null ||
            !['ws', 'wss'].contains(u.scheme) ||
            u.host.isEmpty ||
            u.userInfo.isNotEmpty)) {
      setState(() => error = '请检查端口（1–65535）和 ws:// 或 wss:// 地址。');
      return;
    }
    setState(() {
      busy = true;
      error = '';
      status = null;
    });
    try {
      if (stop) {
        await svc.stop();
      } else {
        await svc.start(
          save
              ? {
                  'port': n,
                  'url': url.text.trim(),
                  'secret': keyField.text,
                  'clear': clear,
                }
              : {},
        );
        if (mounted && !svc.test) await startNap();
        keyField.clear();
        clear = false;
      }
    } catch (e) {
      error = e.toString().startsWith('Exception: ')
          ? e.toString().substring(11)
          : '启动失败，请检查运行目录和端口。';
    }
    if (!mounted) return;
    if (!stop && (error.isEmpty || port.text.isEmpty)) {
      url.text = svc.url;
      port.text = svc.port.toString();
    }
    setState(() => busy = false);
    await refresh();
  }

  @override
  void dispose() {
    timer?.cancel();
    svc.onExit = null;
    unawaited(svc.stop());
    for (final c in [url, port, keyField]) {
      c.dispose();
    }
    super.dispose();
  }

  Widget indicator(IconData icon, String title, String detail) => SizedBox(
    width: 235,
    child: ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Icon(icon, color: const Color(0xff135957)),
      title: Text(title),
      subtitle: Text(detail),
    ),
  );
  @override
  Widget build(BuildContext context) {
    final active = svc.running;
    final connected = status?['connection']['connected'] == true;
    final wide = MediaQuery.sizeOf(context).width >= 840;
    const pages = [
      (Icons.space_dashboard_outlined, '服务概览'),
      (Icons.hub_outlined, 'Agent 接入'),
      (Icons.admin_panel_settings_outlined, '主人与白名单'),
      (Icons.auto_awesome_outlined, '模型与回复'),
      (Icons.tune, '行为控制'),
      (Icons.verified_user_outlined, '操作权限'),
      (Icons.chat_bubble_outline, '最近消息'),
      (Icons.key_outlined, 'API 管理'),
    ];
    return Scaffold(
      body: SafeArea(
        child: Row(
          children: [
            NavigationRail(
              extended: wide,
              minExtendedWidth: 184,
              minWidth: 64,
              scrollable: true,
              leading: Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.forum_rounded,
                      color: Color(0xff135957),
                      size: 26,
                    ),
                    if (wide)
                      const Text(
                        '  QQ-2-GPT',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 18,
                        ),
                      ),
                  ],
                ),
              ),
              destinations: [
                for (final p in pages)
                  NavigationRailDestination(
                    icon: Tooltip(message: p.$2, child: Icon(p.$1)),
                    label: Text(p.$2),
                  ),
              ],
              selectedIndex: selected,
              onDestinationSelected: select,
            ),
            const VerticalDivider(width: 1),
            Expanded(
              child: selected == 0
                  ? overview(active, connected)
                  : !active
                  ? Center(
                      child: FilledButton(
                        onPressed: () => select(0),
                        child: const Text('返回概览启动服务'),
                      ),
                    )
                  : SettingsView(
                      key: form,
                      index: selected,
                      title: pages[selected].$2,
                      service: svc,
                      refresh: refresh,
                    ),
            ),
          ],
        ),
      ),
    );
  }

  NapCat local = const NapCat();
  bool launching = false;
  String napNote = '';
  Future<void> startNap({bool configure = false}) async {
    if (launching || !mounted) return;
    setState(() => launching = true);
    try {
      local = await NapCat.read(svc.home);
      if (configure && mounted) {
        String dir = local.directory, number = local.account;
        bool auto = local.auto;
        final next = await showDialog<NapCat>(
          context: context,
          builder: (ctx) => StatefulBuilder(
            builder: (ctx, update) => AlertDialog(
              title: const Text('启动本机 NapCat'),
              content: SizedBox(
                width: 470,
                child: SingleChildScrollView(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text(
                        '仅选择自己信任的 NapCat 自包含版目录。保存后将运行其中的 node.exe 和 index.js。关闭桌面服务不会结束外部 QQ 客户端。',
                      ),
                      const SizedBox(height: 18),
                      TextFormField(
                        initialValue: dir,
                        onChanged: (v) => dir = v.trim(),
                        decoration: const InputDecoration(
                          labelText: '包含 napcat.bat 的文件夹',
                        ),
                      ),
                      const SizedBox(height: 14),
                      TextFormField(
                        initialValue: number,
                        obscureText: true,
                        onChanged: (v) => number = v.trim(),
                        decoration: const InputDecoration(
                          labelText: '快捷登录的机器人 QQ（留空扫码）',
                        ),
                      ),
                      SwitchListTile(
                        title: const Text('随桌面服务启动'),
                        contentPadding: EdgeInsets.zero,
                        value: auto,
                        onChanged: (v) => update(() => auto = v),
                      ),
                    ],
                  ),
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: const Text('取消'),
                ),
                TextButton(
                  onPressed: () => Navigator.pop(ctx, const NapCat()),
                  child: const Text('解除联动'),
                ),
                FilledButton(
                  onPressed: () => Navigator.pop(
                    ctx,
                    NapCat(directory: dir, account: number, auto: auto),
                  ),
                  child: const Text('保存并启动'),
                ),
              ],
            ),
          ),
        );
        if (next == null) return;
        await next.save(svc.home);
        local = next;
        if (local.directory.isEmpty) {
          napNote = '已解除 NapCat 联动。';
          return;
        }
      }
      if (configure || local.auto) napNote = await local.start(svc.url);
    } on FormatException catch (e) {
      napNote = e.message;
    } catch (_) {
      napNote = '启动失败，请检查 NapCat 目录、配置文件和运行权限。';
    } finally {
      if (mounted) setState(() => launching = false);
    }
  }

  Future<void> installCatalog() async {
    if (!await confirm(
          context,
          '将从 npm 下载 @snowluma/mcp 2.4.2，校验后仅读取动作目录。适用于个人非商业用途，许可见 github.com/TomyJan/SnowLuma/blob/main/LICENSE。安装后本地服务将重启，请重新连接 Agent。',
        ) ||
        !mounted)
      return;
    setState(() => busy = true);
    bool ok = false;
    try {
      ok = await svc.installCatalog();
    } catch (_) {}
    if (!mounted) return;
    setState(() => busy = false);
    if (ok) {
      await change();
    } else {
      setState(() => error = '扩展目录安装失败，请检查 npm 网络连接。核心功能仍可使用。');
    }
  }

  Future<void> login() async {
    if (status?['connection']['connected'] != true &&
        local.directory.isNotEmpty) {
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('手机 QQ 扫码登录'),
          content: StreamBuilder(
            stream: Stream.periodic(
              const Duration(seconds: 1),
              (i) => i,
            ).asyncMap((_) => local.qr()),
            builder: (context, snapshot) {
              if (status?['connection']['connected'] == true)
                return const Text('OneBot 已连接，可以关闭此窗口。');
              final bytes = snapshot.data;
              if (bytes == null)
                return const Text(
                  '等待 NapCat 生成二维码。若长时间未显示，请检查登录状态、OneBot 端口及密钥。',
                );
              return Image.memory(
                bytes,
                width: 280,
                height: 280,
                gaplessPlayback: true,
                errorBuilder: (_, e, s) => const Text('二维码正在更新…'),
              );
            },
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('关闭'),
            ),
          ],
        ),
      );
      return;
    }
    try {
      final response = await svc.request(
        'call',
        body: {
          'name': 'qq_login',
          'arguments': {'wait': false},
        },
      );
      if (!mounted) return;
      final qr = response['image']?['dataBase64'];
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('QQ 登录'),
          content: qr is String
              ? Image.memory(base64Decode(qr), fit: BoxFit.contain)
              : Text(
                  response['result']?['logged_in'] == true
                      ? '已登录'
                      : '客户端未提供登录画面，请在 OneBot 客户端完成登录。',
                ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('关闭'),
            ),
          ],
        ),
      );
    } catch (_) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('无法读取登录画面，请在 OneBot 客户端登录。')),
        );
    }
  }

  Widget overview(bool active, bool connected) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 980),
        child: ListView(
          padding: const EdgeInsets.all(28),
          children: [
            const Text(
              '服务概览',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 26),
            ),
            const SizedBox(height: 16),
            Container(
              decoration: BoxDecoration(
                color: const Color(0xff134f50),
                borderRadius: BorderRadius.circular(18),
              ),
              padding: const EdgeInsets.all(24),
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 24,
                runSpacing: 16,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        busy
                            ? '正在切换服务…'
                            : active
                            ? '本地服务运行中'
                            : '本地服务已停止',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 22,
                        ),
                      ),
                      Text(
                        svc.base,
                        style: const TextStyle(color: Colors.white70),
                      ),
                    ],
                  ),
                  FilledButton.tonalIcon(
                    onPressed: active && !busy ? () => select(1) : null,
                    icon: const Icon(Icons.hub_outlined),
                    label: const Text('接入其他 Agent'),
                  ),
                ],
              ),
            ),
            Wrap(
              spacing: 16,
              children: [
                indicator(
                  Icons.hub_outlined,
                  'API · MCP',
                  status != null
                      ? '已就绪'
                      : active
                      ? '正在检测'
                      : '未运行',
                ),
                indicator(
                  Icons.forum_outlined,
                  'OneBot',
                  connected ? '已连接' : '未连接',
                ),
                indicator(
                  Icons.auto_awesome_outlined,
                  '自动回复',
                  status == null
                      ? '—'
                      : status!['listener_active']
                      ? 'Agent 接管'
                      : status!['ai']['enabled'] == true
                      ? '已开启'
                      : '已暂停',
                ),
              ],
            ),
            Wrap(
              spacing: 12,
              runSpacing: 8,
              children: [
                FilledButton(
                  onPressed: busy ? null : () => change(),
                  child: Text(active ? '重启服务' : '启动服务'),
                ),
                OutlinedButton(
                  onPressed: busy || !active ? null : () => change(stop: true),
                  child: const Text('停止服务'),
                ),
                OutlinedButton(
                  onPressed: active && !busy && !launching
                      ? () => startNap(configure: true)
                      : null,
                  child: const Text('启动 / 配置 NapCat'),
                ),
                OutlinedButton(
                  onPressed: active && !busy ? login : null,
                  child: const Text('查看登录画面'),
                ),
                TextButton(
                  onPressed: () => Process.start(
                    Platform.environment['SystemRoot']! + '/explorer.exe',
                    [svc.home],
                  ),
                  child: const Text('打开配置与图库目录'),
                ),
              ],
            ),
            if (active)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.extension_outlined),
                title: Text(svc.extended ? '扩展目录已安装' : '扩展工具目录（可选）'),
                subtitle: const Text('主动戳一戳、空间等额外动作依赖扩展目录和客户端支持。'),
                trailing: svc.extended
                    ? null
                    : OutlinedButton(
                        onPressed: busy ? null : installCatalog,
                        child: const Text('安装扩展'),
                      ),
              ),
            if (active && !connected && napNote.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text(napNote),
              ),
            if (error.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(error, style: const TextStyle(color: Colors.red)),
              ),
            const Divider(height: 36),
            const Text(
              '连接设置',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
            ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 16,
              runSpacing: 16,
              children: [
                SizedBox(
                  width: 360,
                  child: TextField(
                    controller: url,
                    enabled: !busy,
                    decoration: const InputDecoration(
                      labelText: 'OneBot WebSocket 地址',
                    ),
                  ),
                ),
                SizedBox(
                  width: 165,
                  child: TextField(
                    controller: port,
                    enabled: !busy,
                    decoration: const InputDecoration(labelText: '本地服务端口'),
                  ),
                ),
                SizedBox(
                  width: 280,
                  child: TextField(
                    controller: keyField,
                    enabled: !busy && !clear,
                    obscureText: true,
                    decoration: InputDecoration(
                      labelText: svc.configured
                          ? '密钥已设置，留空保留'
                          : 'OneBot 密钥（可选）',
                    ),
                  ),
                ),
              ],
            ),
            Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 16,
              children: [
                SizedBox(
                  width: 220,
                  child: CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: clear,
                    onChanged: busy ? null : (v) => setState(() => clear = v!),
                    title: const Text('清除 OneBot 密钥'),
                  ),
                ),
                FilledButton(
                  onPressed: busy ? null : () => change(save: true),
                  child: const Text('保存并重新启动'),
                ),
              ],
            ),
            const SizedBox(height: 18),
            const Text(
              '可配置本机 NapCat 联动，或启动其他 OneBot 客户端登录 QQ。再从左侧设置白名单、模型或 Agent 接入。关闭此窗口会停止本程序启动的服务。',
              style: TextStyle(color: Colors.blueGrey, height: 1.6),
            ),
          ],
        ),
      ),
    );
  }
}
