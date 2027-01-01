import 'dart:async';
import 'dart:convert';
import 'dart:io';

class Service {
  final String home;
  final bool test;
  Service(this.home, {this.test = false});
  final root = File(Platform.resolvedExecutable).parent.path + r'\runtime';
  Process? child;
  int port = 8000;
  String url = 'ws://127.0.0.1:3001/';
  String _token = '';
  bool configured = false;
  bool extended = false;
  Future<bool> installCatalog() async {
    final r = await Process.run('$root/node.exe', [
      'scripts/install-catalog.mjs',
      home,
    ], workingDirectory: root);
    return r.exitCode == 0;
  }

  bool get running => child != null && _token.isNotEmpty;
  String get base => 'http://127.0.0.1:$port';
  void Function()? onExit;

  Future<void> start([Map<String, dynamic> config = const {}]) async {
    await stop();
    await Directory('$home/ai-images').create(recursive: true);
    final catalog = '$home/catalog-2.4.2.json';
    extended = await File(catalog).exists();
    final env = Platform.environment;
    final p = await Process.start(
      '$root/node.exe',
      ['scripts/desktop.mjs'],
      workingDirectory: root,
      includeParentEnvironment: false,
      environment: {
        for (final k in [
          'SystemRoot',
          'WINDIR',
          'PATH',
          'TEMP',
          'TMP',
          'USERPROFILE',
          'LOCALAPPDATA',
          'APPDATA',
          'HOME',
          'SystemDrive',
          'COMSPEC',
          'CODEX_HOME',
          'CODEX_CONFIG',
        ])
          if (env[k] != null) k: env[k]!,
        if (extended) 'QQ_CATALOG_FILE': catalog,
        'QQ2GPT_ENV_FILE': '$home/.env',
        'QQ2GPT_IMAGE_DIR': '$home/ai-images',
        'QQ2GPT_DESKTOP': '1',
        if (test) 'QQ_WATCHDOG_INTERVAL': '0',
      },
    );
    child = p;
    final ready = Completer<void>();
    var failure = '服务启动失败，请检查配置或运行文件。';
    p.stderr.transform(utf8.decoder).listen((line) {
      if (line.contains('EADDRINUSE')) failure = '端口已占用，请换一个端口后重试。';
      if (line.contains('Invalid token')) failure = 'OneBot 密钥包含不支持的字符。';
    });
    p.stdout.transform(utf8.decoder).transform(const LineSplitter()).listen((
      line,
    ) {
      if (child != p) return;
      if (line.startsWith('CONFIG ')) {
        final a = jsonDecode(line.substring(7));
        port = a['port'] ?? 8000;
        url = a['url'] ?? url;
        configured = a['configured'];
      }
      if (line.startsWith('READY ') && !ready.isCompleted) {
        final a = jsonDecode(line.substring(6));
        _token = a['token'];
        port = a['port'];
        ready.complete();
      }
    });
    p.exitCode.then((_) {
      if (!ready.isCompleted) ready.completeError(Exception(failure));
      if (child == p) {
        child = null;
        _token = '';
        onExit?.call();
      }
    });
    p.stdin.encoding = utf8;
    p.stdin.writeln(jsonEncode(config));
    try {
      await ready.future.timeout(const Duration(seconds: 20));
    } catch (_) {
      await stop();
      rethrow;
    }
  }

  Future<void> stop() async {
    final p = child;
    child = null;
    _token = '';
    if (p == null) return;
    await p.stdin.close();
    await p.exitCode.timeout(
      const Duration(seconds: 3),
      onTimeout: () {
        p.kill();
        return p.exitCode;
      },
    );
  }

  Future<dynamic> request(
    String path, {
    Object? body,
    bool auth = true,
    bool checkPage = false,
  }) async {
    if (!running) throw StateError('offline');
    final client = HttpClient()..findProxy = (_) => 'DIRECT';
    try {
      final uri = Uri.parse(
        base +
            (checkPage
                ? '/login/' + Uri.encodeComponent(_token) + '/'
                : '/api/' + path),
      );
      final req = await client.openUrl(body == null ? 'GET' : 'POST', uri);
      req.followRedirects = false;
      if (auth) req.headers.set('Authorization', 'Bearer ' + _token);
      if (body != null) {
        req.headers.contentType = ContentType.json;
        req.add(utf8.encode(jsonEncode(body)));
      }
      final response = await req.close().timeout(
        Duration(seconds: path == "ai-test" ? 15 : 6),
      );
      final data = await utf8.decodeStream(response);
      if (!auth || checkPage) return response.statusCode;
      final result = jsonDecode(data);
      if (response.statusCode != 200 || result['ok'] == false) {
        throw ApiError(result['error']?.toString() ?? '请求失败');
      }
      return result;
    } finally {
      client.close(force: true);
    }
  }

  String get apiToken => _token;
}

class ApiError implements Exception {
  final String message;
  ApiError(this.message);
}

Future<void> smokeTest() async {
  final temp = await Directory.systemTemp.createTemp('QQ2GPT test ');
  final service = Service(temp.path, test: true);
  final report = File(Platform.environment['QQ2GPT_REPORT']!);
  var stage = 'start';
  try {
    final socket = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    final port = socket.port;
    await socket.close();
    await service.start({'port': port, 'url': 'ws://127.0.0.1:1/'});
    stage = 'auth';
    if (await service.request('settings', auth: false) != 401)
      throw StateError(stage);
    stage = 'no browser panel';
    if (await service.request('', checkPage: true) != 404)
      throw StateError(stage);
    stage = 'MCP setup';
    final snippet = (await service.request('codex'))['stdio_snippet'] as String;
    if (!snippet.contains('mcp-desktop.mjs') ||
        snippet.contains(service.apiToken))
      throw StateError(stage);
    stage = 'settings';
    if ((await service.request('settings'))['ai']['enabled'] != false)
      throw StateError(stage);
    stage = 'tools';
    final count = (await service.request('tools'))['tools'].length;
    if (count < 20) throw StateError(stage);
    stage = 'save';
    await service.request(
      'behaviors',
      body: {
        'blocked': ['tool:send_text', 'ai:群聊'],
      },
    );
    stage = 'restart';
    await service.start();
    stage = 'tool count';
    final remaining = (await service.request('tools'))['tools'] as List;
    if (remaining.length != count - 1 ||
        remaining.any((e) => e['function']['name'] == 'send_text'))
      throw StateError(stage);
    stage = 'behavior persistence';
    final items = (await service.request('behaviors'))['items'] as List;
    final blocked = items
        .where((e) => e['blocked'] == true)
        .map((e) => e['id'])
        .toSet();
    if (blocked.length != 2 ||
        !blocked.containsAll(['tool:send_text', 'ai:群聊']))
      throw StateError(stage);
    stage = 'stop';
    await service.stop();
    await report.writeAsString(
      'PASS native / MCP setup / API / auth / $count tools / settings / restart / stop',
    );
  } catch (e) {
    await report.writeAsString('FAIL $stage ${e.runtimeType}');
  } finally {
    await service.stop();
    await temp.delete(recursive: true);
  }
}
