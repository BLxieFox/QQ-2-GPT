import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:qq2gpt_desktop/napcat.dart';

void main() {
  test('default off, never launch a duplicate or a remote endpoint', () async {
    final dir = await Directory.systemTemp.createTemp('qq-test');
    final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    final listener = server.listen((s) => s.destroy());
    try {
      final prefs = await NapCat.read(dir.path);
      expect(prefs.auto, isFalse);
      expect(
        await prefs.start('ws://127.0.0.1:${server.port}/'),
        contains('已在使用'),
      );
      await expectLater(
        prefs.start('ws://example.invalid:3001/'),
        throwsFormatException,
      );
      await expectLater(
        const NapCat(directory: 'relative', auto: true).save(dir.path),
        throwsFormatException,
      );
      expect(await prefs.qr(), isNull);
    } finally {
      await listener.cancel();
      await server.close();
      await dir.delete(recursive: true);
    }
  });
}
