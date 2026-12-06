import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:integration_test/integration_test.dart';

import 'package:new_erp_final_frontend/app/app.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/routing/route_state.dart';

const _tenantId = '11111111-1111-4111-8111-111111111111';
const _adminEmail = 'e2e@example.com';
const _adminPassword = 'Password123!';

Future<void> _waitFor(
  WidgetTester tester,
  Finder finder, {
  int minimumMatches = 1,
  Duration timeout = const Duration(seconds: 30),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().length >= minimumMatches) return;
  }
  fail(
    'Timed out waiting for at least $minimumMatches matches for finder: $finder',
  );
}

Future<void> _login(WidgetTester tester) async {
  await _waitFor(tester, find.byKey(const ValueKey('login_identifier_field')));
  await tester.enterText(
    find.byKey(const ValueKey('login_identifier_field')),
    _adminEmail,
  );
  await tester.enterText(
    find.byKey(const ValueKey('login_password_field')),
    _adminPassword,
  );
  await tester.tap(find.byKey(const ValueKey('login_submit_button')));
  await tester.pump();
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'admin login goes directly to dashboard with authenticated working context',
    (tester) async {
      await GetIt.instance.reset();
      await App.init();
      await tester.pumpWidget(const App());
      await _login(tester);
      await _waitFor(tester, find.text('Dashboard'), minimumMatches: 2);

      // The authenticated shell intentionally renders "Dashboard" both in the
      // navigation sidebar and as the current page title. Assert the canonical
      // route instead of requiring a unique text widget.
      expect(AppRouteState.currentRoute.value, equals('/dashboard'));
      expect(find.text('Dashboard'), findsNWidgets(2));

      final auth = GetIt.instance.get<AuthService>();
      expect(auth.isAuthenticated, isTrue);
      expect(auth.currentTenantId, equals(_tenantId));
    },
    timeout: const Timeout(Duration(seconds: 90)),
  );
}
