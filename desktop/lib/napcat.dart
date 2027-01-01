import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

// Local-only preferences. Neither QQ messages nor the REST/MCP server can set a launch path.
class NapCat {
  final String directory;
  final String account;
  final bool auto;
  const NapCat({this.directory = '', this.account = '', this.auto = false});
  static File _file(String home) => File('$home/napcat-launch.json');
  static Future<NapCat> read(String home) async {
    final file = _file(home);
    if (!await file.exists()) return const NapCat();
    final json = jsonDecode(await file.readAsString());
    return NapCat(
      directory: json['directory'],
      account: json['account'] ?? '',
      auto: json['auto'] == true,
    );
  }

  Future<void> save(String home) async {
    if (auto || directory.isNotEmpty) validate();
    final file = _file(home);
    await file.writeAsString(
      jsonEncode({'directory': directory, 'account': account, 'auto': auto}),
      flush: true,
    );
  }

  void validate() {
    if (!RegExp(r'^[A-Za-z]:[\\/]').hasMatch(directory) ||
        ![
          'node.exe',
          'index.js',
          'napcat/napcat.mjs',
        ].every((f) => File('$directory/$f').existsSync())) {
      throw const FormatException(
        '请选择本机自包含版 NapCat 的目录，需包含 node.exe、index.js 和 napcat 子目录。',
      );
    }
    if (account.isNotEmpty &&
        !RegExp(r'^[1-9][0-9]{4,11}$').hasMatch(account)) {
      throw const FormatException('请填写机器人 QQ 号或留空扫码。');
    }
  }

  static Future<bool> listening(int port) async {
    try {
      final socket = await Socket.connect(
        '127.0.0.1',
        port,
        timeout: const Duration(milliseconds: 320),
      );
      socket.destroy();
      return true;
    } on SocketException {
      return false;
    } on Exception {
      return false;
    }
  }

  Future<String> start(String endpoint) async {
    final uri = Uri.parse(endpoint);
    if (!['localhost', '127.0.0.1'].contains(uri.host) || !uri.hasPort) {
      throw const FormatException(
        '本机联动需要填写 127.0.0.1 或 localhost 和 OneBot 端口。',
      );
    }
    if (await listening(uri.port)) return 'OneBot 端口已在使用。若未连接，请核对访问密钥。';
    validate();
    int admin = 6099;
    final web = File('$directory/napcat/config/webui.json');
    if (await web.exists()) {
      final data = jsonDecode(await web.readAsString());
      admin = int.tryParse(data['port'].toString()) ?? 6099;
    }
    if (await listening(admin))
      return 'NapCat 管理端口已开启。请查看登录画面，登录后核对 OneBot 端口。';
    final marker = File('$directory/napcat/cache/qq2gpt-start.lock');
    await marker.parent.create(recursive: true);
    if (await marker.exists()) {
      if (DateTime.now().difference(await marker.lastModified()).inSeconds < 45)
        return '正在启动 NapCat，请稍候。';
      await marker.delete();
    }
    await marker.create(exclusive: true);
    try {
      await Process.start(
        '$directory/node.exe',
        [
          'index.js',
          if (account.isNotEmpty) ...['-q', account],
        ],
        workingDirectory: directory,
        mode: ProcessStartMode.detached,
        runInShell: false,
      );
    } catch (_) {
      await marker.delete();
      rethrow;
    }
    return '已请求启动 NapCat，等待登录。需要扫码时点击「查看登录画面」。';
  }

  Future<Uint8List?> qr() async {
    if (directory.isEmpty) return null;
    final file = File('$directory/napcat/cache/qrcode.png');
    if (!await file.exists()) return null;
    final stat = await file.stat();
    if (stat.size > 2000000 ||
        stat.size == 0 ||
        DateTime.now().difference(stat.modified).inSeconds > 120)
      return null;
    return file.readAsBytes();
  }
}
