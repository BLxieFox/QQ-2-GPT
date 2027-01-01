import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qq2gpt_desktop/main.dart';
import 'package:qq2gpt_desktop/service.dart';

class MockService extends Service {
  MockService() : super('unused', test: true);
  @override
  String get root =>
      'D:/Private User/QQ2GPT/versions/0123456789ABCDEF01234567/runtime';
  @override
  bool get running => true;
  final saved = <String, dynamic>{};
  @override
  Future<void> start([Map<String, dynamic> config = const {}]) async {}
  @override
  Future<dynamic> request(
    String path, {
    Object? body,
    bool auth = true,
    bool checkPage = false,
  }) async {
    if (body != null) saved[path] = body;
    if (path == 'codex')
      return {
        'configured': false,
        'config_path': 'config.toml',
        'stdio_snippet': '[mcp_servers.qq2gpt]',
      };
    if (path == 'behaviors')
      return {
        'items': [
          {
            'id': 'ai:群聊',
            'name': '群聊',
            'group': '接收会话',
            'description': '',
            'locked': false,
            'blocked': false,
          },
        ],
      };
    if (path.startsWith('messages')) return {'messages': []};
    return {
      'connection': {'connected': false},
      'listener_active': false,
      'ai': {
        'provider': 'openai',
        'model': 'mock',
        'openai_base_url': 'http://localhost',
        'timeout_ms': 10000,
        'group_mode': 'mention',
        'enabled': false,
        'zone_visibility': 64,
      },
      'policy': {
        'owner_qq': [],
        'user_whitelist': [],
        'group_whitelist': [],
        'kicked_groups': [],
      },
    };
  }
}

void main() {
  testWidgets('native navigation, clipboard and policy editing', (t) async {
    t.view.physicalSize = const Size(1080, 800);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.resetPhysicalSize);
    addTearDown(t.view.resetDevicePixelRatio);
    final svc = MockService();
    String copied = '';
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') copied = call.arguments['text'];
        return null;
      },
    );
    await t.pumpWidget(Console(service: svc));
    await t.pumpAndSettle();
    Future<void> tap(String text) async {
      final target = find.text(text).first;
      await t.ensureVisible(target);
      await t.tap(target);
      if (text == '写入 Codex 配置') {
        await t.pump();
        await t.pump(const Duration(milliseconds: 400));
      } else {
        await t.pumpAndSettle();
      }
    }

    await tap('接入其他 Agent');
    await tap('复制接入提示词');
    expect(copied, contains('agent_wait'));
    expect(
      copied,
      contains('%LOCALAPPDATA%/QQ2GPT/versions/0123456789ABCDEF01234567'),
    );
    expect(copied, isNot(contains('Private User')));
    await tap('复制 Trae JSON');
    expect(
      jsonDecode(copied)['mcpServers']['qq2gpt']['command'],
      svc.root + '/node.exe',
    );
    await tap('复制 Codex TOML');
    expect(copied, contains('mcp_servers.qq2gpt'));
    await tap('写入 Codex 配置');
    await tap('继续');
    expect(svc.saved['codex/apply']['mode'], 'stdio');
    await tap('主人与白名单');
    await t.enterText(find.byKey(const ValueKey('owner_qq')), '12345');
    await t.pumpAndSettle();
    await tap('保存');
    expect(svc.saved['policy']['owner_qq'], '12345');
    await tap('模型与回复');
    await t.enterText(find.byKey(const ValueKey('model')), 'new-model');
    await t.pumpAndSettle();
    await tap('保存');
    expect(svc.saved['ai-config']['model'], 'new-model');
    await tap('操作权限');
    await tap('电脑操作');
    await tap('保存');
    expect(svc.saved['permissions']['desktop'], true);
    await tap('行为控制');
    await tap('群聊');
    await tap('保存');
    expect(svc.saved['behaviors']['blocked'], ['ai:群聊']);
    await tap('最近消息');
    await tap('API 管理');
    expect(find.text('本地接口'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
  });
}
