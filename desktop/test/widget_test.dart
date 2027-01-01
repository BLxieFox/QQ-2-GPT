import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qq2gpt_desktop/main.dart';
import 'package:qq2gpt_desktop/service.dart';

class Offline extends Service {
  Offline() : super('unused', test: true);
  @override
  Future<void> start([Map<String, dynamic> config = const {}]) async {}
}

void main() {
  testWidgets('offline settings remain editable and invalid port is rejected', (
    tester,
  ) async {
    await tester.pumpWidget(Console(service: Offline()));
    await tester.pumpAndSettle();
    expect(find.text('本地服务已停止'), findsOneWidget);
    await tester.enterText(find.byType(EditableText).at(1), '0');
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView), const Offset(0, -420));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('保存并重新启动'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('保存并重新启动'));
    await tester.pump();
    expect(find.textContaining('请检查端口'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
