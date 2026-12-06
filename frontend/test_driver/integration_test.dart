import 'dart:convert';
import 'dart:io';

import 'package:integration_test/integration_test_driver_extended.dart';

Future<void> main() => integrationDriver(
  onScreenshot: (name, image, [args]) async {
    final safeName = name.replaceAll(RegExp(r'[^A-Za-z0-9._-]'), '_');
    final file = File('test-results/screenshots/$safeName.png');
    await file.parent.create(recursive: true);
    await file.writeAsBytes(image, flush: true);
    return true;
  },
  responseDataCallback: (data) async {
    final file = File('test-results/integration-response.json');
    await file.parent.create(recursive: true);
    await file.writeAsString(const JsonEncoder.withIndent('  ').convert(data));
  },
  writeResponseOnFailure: true,
);
