import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'service.dart';
import 'agent.dart';

Future<bool> confirm(BuildContext context, String question) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('确认操作'),
        content: Text(question),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: const Text('继续'),
          ),
        ],
      ),
    ) ??
    false;

class SettingsView extends StatefulWidget {
  final int index;
  final String title;
  final Service service;
  final Future<void> Function() refresh;
  const SettingsView({
    super.key,
    required this.index,
    required this.title,
    required this.service,
    required this.refresh,
  });
  @override
  State<SettingsView> createState() => SettingsViewState();
}

class SettingsViewState extends State<SettingsView> {
  bool saving = false, dirty = false, loading = true;
  String error = '', query = '', category = '', testInfo = '';
  Map values = {}, extra = {};
  List items = [];
  Set<String> blocked = {};
  int generation = 0;
  Timer? timer;
  final scroll = ScrollController();
  Service get svc => widget.service;
  AgentSetup get setup => AgentSetup(svc.root);
  int get page => widget.index;

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(SettingsView old) {
    super.didUpdateWidget(old);
    if (page != old.index) {
      if (scroll.hasClients) scroll.jumpTo(0);
      load();
    }
  }

  @override
  void dispose() {
    timer?.cancel();
    scroll.dispose();
    super.dispose();
  }

  Future<void> load() async {
    timer?.cancel();
    final id = ++generation;
    setState(() {
      loading = true;
      dirty = false;
      query = category = error = testInfo = '';
      values = {};
      extra = {};
      items = [];
      blocked = {};
    });
    try {
      final data = await svc.request(switch (page) {
        1 => 'codex',
        4 => 'behaviors',
        6 => 'messages?limit=60&include_self=1&include_pokes=1',
        _ => 'settings',
      });
      if (!mounted || generation != id) return;
      extra = data;
      if (page == 2) {
        for (final k in ['owner_qq', 'user_whitelist', 'group_whitelist']) {
          values[k] = (data['policy'][k] as List).join(', ');
        }
      }
      if (page == 3 || page == 5) values = Map.of(data['ai']);
      if (page == 4) {
        items = data['items'];
        blocked = {
          for (final r in items)
            if (r['blocked'] == true) r['id'] as String,
        };
      }
      if (page == 6) {
        items = (data['messages'] as List).reversed.toList();
        timer = Timer.periodic(const Duration(seconds: 6), (_) async {
          try {
            final d = await svc.request(
              'messages?limit=60&include_self=1&include_pokes=1',
            );
            if (mounted && generation == id)
              setState(() => items = (d['messages'] as List).reversed.toList());
          } catch (_) {
            if (mounted && generation == id) notify('消息刷新失败');
          }
        });
      }
    } catch (_) {
      error = '读取失败，请确认本地服务正在运行。';
    }
    if (mounted && generation == id) setState(() => loading = false);
  }

  void notify(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> copy(String value) async {
    await Clipboard.setData(ClipboardData(text: value));
    notify('已复制到剪贴板');
  }

  Future<void> run(Future<void> Function() action) async {
    if (saving) return;
    setState(() => saving = true);
    try {
      await action();
    } on ApiError catch (e) {
      notify(e.message);
    } catch (_) {
      notify('操作失败，请检查连接或输入后重试。');
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  void update(String key, dynamic value) => setState(() {
    values[key] = value;
    dirty = true;
  });
  Map<String, dynamic> model() {
    final open = values['provider'] == 'openai';
    return {
      for (final k in [
        'provider',
        'model',
        'image_model',
        'persona',
        'group_mode',
        'keywords',
        'enabled',
        'owner_agent',
        'commands',
        'mention_sender',
        'send_images',
        'draw',
        'poke',
        'vision',
      ])
        k: values[k],
      'base_url': values[open ? 'openai_base_url' : 'ollama_url'],
      if (open) 'api_key': values['api_key'] ?? '',
      if (open) 'clear_api_key': values['clear_api_key'] == true,
      for (final k in ['split_size', 'split_delay_ms', 'timeout_ms'])
        k: int.tryParse(values[k].toString()) ?? -1,
    };
  }

  Future<void> save() => run(() async {
    final body = switch (page) {
      2 => values,
      3 => model(),
      4 => {'blocked': blocked.toList()},
      _ => {
        for (final k in [
          'desktop',
          'poke_send',
          'zone_read',
          'zone_post',
          'zone_visibility',
        ])
          k: values[k],
      },
    };
    if (page == 3 &&
        ((body['timeout_ms'] as int) < 1000 ||
            (body['base_url'] as String).trim().isEmpty))
      throw ApiError('请填写接口地址，超时至少为 1000 毫秒。');
    if (page == 2 &&
        values.values.any((e) => e.toString().contains('*')) &&
        !await confirm(context, '通配符将放行全部用户或群聊，确认开放吗？'))
      return;
    await svc.request(
      {2: 'policy', 3: 'ai-config', 4: 'behaviors', 5: 'permissions'}[page]!,
      body: body,
    );
    if (!mounted) return;
    notify(page == 4 || page == 5 ? '已保存，待确认的操作已撤销' : '设置已保存');
    await load();
    await widget.refresh();
  });

  Widget section(String title, List<Widget> children, {String? help}) => Card(
    color: Colors.white,
    elevation: 0,
    margin: const EdgeInsets.only(bottom: 16),
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(16),
      side: const BorderSide(color: Color(0xffdce4e8)),
    ),
    child: Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            title,
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
          ),
          if (help != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                help,
                style: const TextStyle(color: Color(0xff50626a), height: 1.6),
              ),
            ),
          const SizedBox(height: 12),
          ...children,
        ],
      ),
    ),
  );
  Widget field(String k, String title, {int lines = 1, bool secret = false}) =>
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 9),
        child: TextFormField(
          key: ValueKey(k),
          initialValue: values[k]?.toString() ?? '',
          maxLines: lines,
          obscureText: secret,
          enabled: !(secret && values['clear_api_key'] == true),
          decoration: InputDecoration(
            labelText: title,
            alignLabelWithHint: lines > 1,
          ),
          onChanged: (v) => update(k, v),
        ),
      );
  Widget toggle(String k, String label, [String? hint]) => SwitchListTile(
    key: ValueKey(k),
    contentPadding: EdgeInsets.zero,
    title: Text(label),
    subtitle: hint == null ? null : Text(hint),
    value: values[k] == true,
    onChanged: (v) => update(k, v),
  );
  Widget choice<T>(String key, String label, Map<T, String> options) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 9),
    child: DropdownButtonFormField<T>(
      initialValue: values[key],
      isExpanded: true,
      decoration: InputDecoration(labelText: label),
      items: [
        for (final e in options.entries)
          DropdownMenuItem(value: e.key, child: Text(e.value)),
      ],
      onChanged: (v) => update(key, v),
    ),
  );
  Widget actions(List<Widget> buttons) =>
      Wrap(spacing: 10, runSpacing: 10, children: buttons);
  Widget copyButton(String label, String value) => OutlinedButton.icon(
    onPressed: () => copy(value),
    icon: const Icon(Icons.copy, size: 17),
    label: Text(label),
  );

  List<Widget> agent() => [
    section(
      '实时对话',
      [
        actions([
          FilledButton.icon(
            onPressed: () => copy(setup.prompt),
            icon: const Icon(Icons.copy),
            label: const Text('复制接入提示词'),
          ),
        ]),
        ExpansionTile(
          tilePadding: EdgeInsets.zero,
          title: const Text('预览提示词'),
          children: [SelectableText(setup.prompt)],
        ),
      ],
      help:
          '把提示词发给本机的 Codex、Trae 或其他 Agent。它会检查 MCP、配置连接并持续监听。保持桌面服务运行，同一时间只用一个 Agent 接管。',
    ),
    section(
      'MCP 配置',
      [
        actions([
          copyButton('复制 Trae JSON', setup.json),
          copyButton('复制 Codex TOML', extra['stdio_snippet']),
        ]),
        const SizedBox(height: 14),
        actions([
          FilledButton.tonalIcon(
            icon: const Icon(Icons.settings_outlined),
            label: Text(
              extra['configured'] == true ? '更新 Codex 配置' : '写入 Codex 配置',
            ),
            onPressed: () => run(() async {
              if (!await confirm(
                context,
                '将备份原配置，并写入或替换 qq2gpt 服务。请在完成后重新加载 Codex。\n\n' +
                    extra['config_path'],
              ))
                return;
              await svc.request('codex/apply', body: {'mode': 'stdio'});
              if (mounted) {
                notify('已写入，请重新加载 Codex');
                await load();
              }
            }),
          ),
        ]),
        const SizedBox(height: 12),
        SelectableText(
          extra['config_path'],
          style: const TextStyle(color: Colors.blueGrey),
        ),
      ],
      help: '使用本机 STDIO 连接正在运行的服务，无需手填令牌。配置片段含本地路径，只粘贴到本机客户端。更新 EXE 后请重新生成配置。',
    ),
  ];

  List<Widget> policy() => [
    section('会话范围', [
      field('owner_qq', '主人 QQ'),
      field('user_whitelist', '私聊白名单'),
      field('group_whitelist', '群聊白名单'),
      if (extra['policy']['kicked_groups'].isNotEmpty)
        Text('已退出群  ' + extra['policy']['kicked_groups'].join('、')),
    ], help: '多个号码用英文逗号分隔。私聊留空仅允许主人，群聊留空会关闭全部群。星号表示全部放行。'),
  ];

  List<Widget> ai() {
    final open = values['provider'] == 'openai';
    return [
      section('模型服务', [
        choice('provider', '服务类型', {
          'openai': 'OpenAI 兼容接口',
          'ollama': 'Ollama',
        }),
        field(open ? 'openai_base_url' : 'ollama_url', '接口地址'),
        field('model', '模型名称'),
        if (open) ...[
          field(
            'api_key',
            values['api_key_set'] == true
                ? 'API Key（留空保留，更换地址需重新填写）'
                : 'API Key',
            secret: true,
          ),
          toggle('clear_api_key', '清除已保存的密钥'),
        ],
        field('timeout_ms', '超时（毫秒）'),
        actions([
          OutlinedButton(
            onPressed: () => run(() async {
              final a = model();
              final r = await svc.request(
                'ai-test',
                body: {
                  for (final k in [
                    'provider',
                    'base_url',
                    'model',
                    'api_key',
                    'clear_api_key',
                  ])
                    k: a[k],
                },
              );
              if (mounted)
                setState(
                  () => testInfo = r['reachable'] == true
                      ? '连接成功 · ' +
                            r['ms'].toString() +
                            ' ms · ' +
                            (r['model_found'] == true ? '已找到模型' : '列表中未找到指定模型')
                      : '连接失败，请检查地址和密钥。',
                );
            }),
            child: const Text('测试连接'),
          ),
        ]),
        if (testInfo.isNotEmpty) Text(testInfo),
      ]),
      section('人设与回复', [
        field('persona', '人设（留空恢复默认，最多 4000 字符）', lines: 5),
        toggle('enabled', '内置模型自动回复'),
        toggle('owner_agent', '主人私聊交给 Agent'),
        toggle('commands', '主人私聊指令'),
        toggle('poke', '回应戳一戳'),
        field('split_size', '每段字数（30–1200）'),
        field('split_delay_ms', '分段间隔（0–3000 毫秒）'),
      ]),
      section('群聊', [
        choice('group_mode', '回复方式', {
          'off': '关闭',
          'mention': '仅 @',
          'keywords': '关键词或 @',
          'smart': '选择性回复',
          'all': '全部回复',
        }),
        if (values['group_mode'] == 'keywords') field('keywords', '关键词（逗号分隔）'),
        toggle('mention_sender', '首段 @ 发送者'),
      ]),
      section('图片', [
        toggle('vision', '允许模型理解图片'),
        toggle('send_images', '允许回发图片和使用图库'),
        toggle('draw', '主人私聊画图与改图', '需要兼容的图片 API，可能计费。'),
        field('image_model', '图片模型'),
      ]),
    ];
  }

  List<Widget> permissions() => [
    section('操作授权', [
      toggle('desktop', '电脑操作', '仅主人好友私聊可请求预设操作，每次都需主人确认。'),
      toggle('poke_send', '主动戳一戳', '仅限当前消息发送者。'),
      toggle('zone_read', '浏览 QQ 空间动态', '仅在主人私聊中返回。'),
      toggle('zone_post', '发布说说', '仅主人私聊可请求，确认后才会发布。'),
      if (values['zone_post'] == true)
        choice('zone_visibility', '可见范围', {64: '仅自己', 4: '好友可见'}),
      TextButton(
        onPressed: () => setState(() {
          for (final k in ['desktop', 'poke_send', 'zone_read', 'zone_post']) {
            values[k] = false;
          }
          dirty = true;
        }),
        child: const Text('全部关闭'),
      ),
    ], help: '默认关闭。授权后仍受白名单和行为控制约束。修改后点击右上角保存。'),
  ];

  List<Widget> rules() {
    final visible = items
        .where(
          (r) =>
              (category.isEmpty || category == r['group']) &&
              (r['group'] + r['name'] + r['description'])
                  .toString()
                  .toLowerCase()
                  .contains(query),
        )
        .toList();
    final count = items
        .where((r) => !r['locked'] && !blocked.contains(r['id']))
        .length;
    return [
      section('允许 $count / ' + items.length.toString() + ' 项', [
        TextField(
          decoration: const InputDecoration(
            prefixIcon: Icon(Icons.search),
            hintText: '搜索行为或工具',
          ),
          onChanged: (s) => setState(() => query = s.trim().toLowerCase()),
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          initialValue: category,
          isExpanded: true,
          items: [
            const DropdownMenuItem(value: '', child: Text('全部分组')),
            for (final g in items.map((e) => e['group']).toSet())
              DropdownMenuItem(value: g, child: Text(g)),
          ],
          onChanged: (v) => setState(() => category = v ?? ''),
        ),
        const SizedBox(height: 10),
        actions([
          OutlinedButton(
            onPressed: visible.isEmpty
                ? null
                : () async {
                    if (await confirm(
                          context,
                          '关闭当前筛选的 ' +
                              visible.length.toString() +
                              ' 项可能影响回复和 Agent 接入，继续吗？',
                        ) &&
                        mounted) {
                      setState(() {
                        for (final r in visible) {
                          if (!r['locked']) blocked.add(r['id']);
                        }
                        dirty = true;
                      });
                    }
                  },
            child: const Text('关闭筛选结果'),
          ),
        ]),
      ], help: '会话开关影响自动回复和 agent_wait。工具可能有多个入口，关闭工具也可能影响依赖它的功能。环境限制无法从此处解除。'),
      if (visible.isEmpty) const Text('没有匹配的行为'),
      for (final r in visible)
        Card(
          key: ValueKey(r['id']),
          color: Colors.white,
          elevation: 0,
          child: SwitchListTile(
            title: Text(r['name']),
            subtitle: Text(
              [
                r['group'],
                if (r['locked']) '环境限制',
                if (r['description'] != '') r['description'],
              ].join(' · '),
            ),
            value: !r['locked'] && !blocked.contains(r['id']),
            onChanged: r['locked']
                ? null
                : (v) => setState(() {
                    if (v) {
                      blocked.remove(r['id']);
                    } else {
                      blocked.add(r['id']);
                    }
                    dirty = true;
                  }),
          ),
        ),
    ];
  }

  List<Widget> messages() => [
    if (items.isEmpty)
      section('暂时没有消息', [], help: '这里只显示当前服务缓存中白名单内的最近消息，每 6 秒更新。'),
    for (final m in items)
      section([m['from'], m['chat']].whereType<String>().join(' · '), [
        SelectableText(m['text']?.toString() ?? ''),
        if ((m['image_count'] ?? 0) > 0)
          Text('图片 ' + m['image_count'].toString() + ' 张'),
      ]),
  ];

  Future<void> issue(bool revoke) => run(() async {
    if (!await confirm(
      context,
      revoke ? '撤销私聊凭据？原有连接将失效。' : '生成新私聊凭据？旧凭据将失效，新凭据将复制到剪贴板。',
    ))
      return;
    final result = await svc.request('owner-token', body: {'revoke': revoke});
    if (!revoke) await copy(result['token']);
    if (mounted) {
      setState(() => extra['agent_token_set'] = !revoke);
      if (revoke) notify('已撤销');
    }
  });
  List<Widget> api() => [
    section(
      '本地接口',
      [
        SelectableText(svc.base + '/api/'),
        const SizedBox(height: 12),
        actions([
          copyButton('复制 REST 地址', svc.base + '/api/'),
          copyButton('复制 MCP 地址', svc.base + '/mcp'),
          OutlinedButton(
            onPressed: () async {
              if (await confirm(
                context,
                '管理员令牌可控制当前服务，复制后请勿发给其他 Agent 或分享剪贴板。继续吗？',
              ))
                await copy(svc.apiToken);
            },
            child: const Text('复制管理员令牌'),
          ),
        ]),
      ],
      help:
          '仅用于受信任的本机程序。请求头使用 Authorization: Bearer <令牌>。接入聊天 Agent 请优先使用左侧的免填令牌方案。',
    ),
    section('仅主人私聊', [
      SelectableText(svc.base + '/api/owner'),
      const SizedBox(height: 12),
      actions([
        OutlinedButton(
          onPressed: () => issue(false),
          child: const Text('生成并复制私聊凭据'),
        ),
        if (extra['agent_token_set'] == true)
          TextButton(onPressed: () => issue(true), child: const Text('撤销私聊凭据')),
      ]),
    ], help: '受限凭据只用于主人私聊，不支持群聊接管。'),
    section('常用接口', [
      const SelectableText(
        'GET /api/tools   工具列表\nGET /api/messages   最近消息\nPOST /api/call   调用工具\nPOST /api/send   发送消息\nGET /api/policy   白名单\nGET /api/help   接口说明',
        style: TextStyle(height: 2),
      ),
    ]),
  ];
  @override
  Widget build(BuildContext context) {
    final editable = page >= 2 && page <= 5;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(22, 18, 18, 16),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  widget.title,
                  style: const TextStyle(
                    fontSize: 21,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              if (dirty && MediaQuery.sizeOf(context).width > 660)
                const Text('未保存', style: TextStyle(color: Colors.deepOrange)),
              IconButton(
                tooltip: dirty ? '撤销更改' : '刷新',
                onPressed: saving || loading
                    ? null
                    : () async {
                        if (!dirty || await confirm(context, '确认放弃未保存的更改？')) {
                          if (mounted) await load();
                        }
                      },
                icon: Icon(dirty ? Icons.undo : Icons.refresh),
              ),
              if (editable)
                FilledButton(
                  onPressed: dirty && !saving ? save : null,
                  child: const Text('保存'),
                ),
            ],
          ),
        ),
        if (saving) const LinearProgressIndicator(),
        Expanded(
          child: loading
              ? const Center(child: CircularProgressIndicator())
              : error.isNotEmpty
              ? Center(child: Text(error))
              : AbsorbPointer(
                  absorbing: saving,
                  child: ListView(
                    controller: scroll,
                    padding: const EdgeInsets.fromLTRB(20, 0, 20, 30),
                    children: switch (page) {
                      1 => agent(),
                      2 => policy(),
                      3 => ai(),
                      4 => rules(),
                      5 => permissions(),
                      6 => messages(),
                      _ => api(),
                    },
                  ),
                ),
        ),
      ],
    );
  }
}
