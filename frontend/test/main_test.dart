import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_erp_final_frontend/main.dart' as erp_app;

void main() {
  testWidgets('shows a clear startup error when API_BASE_URL is missing', (
    tester,
  ) async {
    await erp_app.main();
    await tester.pumpAndSettle();

    expect(find.text('ERP server configuration error'), findsOneWidget);
    expect(find.textContaining('API_BASE_URL'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
  });
}
