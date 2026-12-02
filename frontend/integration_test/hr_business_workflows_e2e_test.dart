import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:integration_test/integration_test.dart';

import 'package:new_erp_final_frontend/app/app.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';
import 'package:new_erp_final_frontend/modules/dashboard/dashboard_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';
import 'package:new_erp_final_frontend/modules/auth/login_screen.dart';
import 'package:new_erp_final_frontend/presentation/ui/components/settings_sidebar.dart';
import 'package:new_erp_final_frontend/routing/app_router_delegate.dart';
import 'package:new_erp_final_frontend/widgets/app_shell.dart';

const _tenantId = '11111111-1111-4111-8111-111111111111';
const _branchId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const _adminEmail = 'e2e@example.com';
const _adminPassword = 'Password123!';
const _limitedEmail = 'e2e-limited@example.com';
const _limitedPassword = 'Password123!';
final _runSuffix = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
final _employeeNo = 'HR-E2E-EMPLOYEE-$_runSuffix';

Future<void> _waitFor(WidgetTester tester, Finder finder) async {
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().isNotEmpty) return;
  }
  fail('Timed out waiting for finder: $finder');
}

Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 20; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<void> _login(WidgetTester tester, String email, String password) async {
  await _waitFor(tester, find.byKey(const ValueKey('login_identifier_field')));
  await tester.enterText(
    find.byKey(const ValueKey('login_identifier_field')),
    email,
  );
  await tester.enterText(
    find.byKey(const ValueKey('login_password_field')),
    password,
  );
  FocusManager.instance.primaryFocus?.unfocus();
  await tester.pump();
  await tester.tap(find.byKey(const ValueKey('login_submit_button')));
  await _waitFor(tester, find.byType(DashboardScreen));
}

Future<AppRouterDelegate> _routerDelegate(WidgetTester tester) async {
  Finder contextFinder = find.byType(AppShell);
  if (contextFinder.evaluate().isEmpty) {
    contextFinder = find.byType(DashboardScreen);
  }
  if (contextFinder.evaluate().isEmpty) {
    contextFinder = find.byType(HrScreen);
  }
  if (contextFinder.evaluate().isEmpty) {
    contextFinder = find.byType(SettingsSidebar);
  }
  if (contextFinder.evaluate().isEmpty) {
    contextFinder = find.byType(LoginScreen);
  }
  await _waitFor(tester, contextFinder);
  final context = tester.element(contextFinder.first);
  final delegate = Router.of(context).routerDelegate;
  if (delegate is! AppRouterDelegate) {
    fail('Router delegate is not AppRouterDelegate: ${delegate.runtimeType}');
  }
  return delegate;
}

Future<void> _navigate(
  WidgetTester tester,
  String route,
  Finder content,
) async {
  final delegate = await _routerDelegate(tester);
  delegate.navigate(route);
  await _waitFor(tester, content);
}

Future<void> _submitPunch(
  WidgetTester tester, {
  required String action,
  required String employeeId,
  required String timestamp,
}) async {
  await tester.tap(find.text(action));
  await _waitFor(
    tester,
    find.text(
      action == 'Check In' ? 'Employee Check-In' : 'Employee Check-Out',
    ),
  );
  final fields = find.byType(TextFormField);
  await tester.enterText(fields.at(0), employeeId);
  await tester.enterText(fields.at(1), timestamp);
  await tester.tap(
    find.descendant(of: find.byType(AlertDialog), matching: find.text(action)),
  );
  await _settle(tester);
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'HR employee creation, detail, attendance, and authorization use live PostgreSQL-backed APIs',
    (tester) async {
      web.window.localStorage.clear();
      web.window.sessionStorage.clear();
      await GetIt.instance.reset();
      await App.init();
      await tester.pumpWidget(const App());

      await _login(tester, _adminEmail, _adminPassword);
      final auth = GetIt.instance<AuthService>();
      expect(auth.isAuthenticated, isTrue);
      expect(auth.currentTenantId, equals(_tenantId));

      await _navigate(tester, '/hr', find.text('Add Employee'));
      const firstName = 'Browser';
      await tester.tap(find.text('Add Employee'));
      await _waitFor(tester, find.text('Create Employee'));
      final employeeFields = find.byType(TextFormField);
      await tester.enterText(employeeFields.at(0), _employeeNo);
      await tester.enterText(employeeFields.at(1), firstName);
      await tester.enterText(employeeFields.at(2), 'Acceptance');
      await tester.enterText(employeeFields.at(5), '2026-01-01');
      await tester.tap(find.text('Create Employee'));
      await _waitFor(tester, find.text('Employee created'));
      await _waitFor(tester, find.textContaining(_employeeNo));

      final employeeTile = find
          .ancestor(
            of: find.textContaining(_employeeNo),
            matching: find.byType(ListTile),
          )
          .first;
      await tester.tap(employeeTile);
      await _waitFor(tester, find.text('Employee No: $_employeeNo'));
      expect(find.text('$firstName Acceptance'), findsWidgets);
      expect(find.text('Branch: $_branchId'), findsOneWidget);

      final employee = GetIt.instance<HrService>().employees.singleWhere(
        (row) => row['employee_no'] == _employeeNo,
      );
      final employeeId = employee['id'].toString();
      expect(employee['branch_id'], equals(_branchId));

      await _navigate(tester, '/hr/attendance', find.text('Check In'));
      await _submitPunch(
        tester,
        action: 'Check In',
        employeeId: employeeId,
        timestamp: '2026-01-02T09:00:00.000Z',
      );
      await _waitFor(tester, find.text('Check-in recorded'));

      await _submitPunch(
        tester,
        action: 'Check Out',
        employeeId: employeeId,
        timestamp: '2026-01-02T08:00:00.000Z',
      );
      await _waitFor(
        tester,
        find.text('Check-out timestamp cannot precede check-in.'),
      );

      await _submitPunch(
        tester,
        action: 'Check Out',
        employeeId: employeeId,
        timestamp: '2026-01-02T17:00:00.000Z',
      );
      await _waitFor(tester, find.text('Check-out recorded'));
      final attendance = GetIt.instance<HrService>().data['attendance']!
          .singleWhere((row) => row['employee_id'] == employeeId);
      expect(
        DateTime.parse(attendance['check_in'].toString()).toUtc(),
        DateTime.parse('2026-01-02T09:00:00.000Z'),
      );
      expect(
        DateTime.parse(attendance['check_out'].toString()).toUtc(),
        DateTime.parse('2026-01-02T17:00:00.000Z'),
      );

      final delegate = await _routerDelegate(tester);
      delegate.navigate('/settings');
      await _settle(tester);
      await tester.tap(find.byTooltip('Profile'));
      await _settle(tester);
      await tester.tap(find.text('Logout').last);
      await _waitFor(
        tester,
        find.byKey(const ValueKey('login_identifier_field')),
      );
      await _login(tester, _limitedEmail, _limitedPassword);
      await _navigate(
        tester,
        '/hr',
        find.text('Required permission: hr.employee.read.'),
      );

      final deniedResponse = await GetIt.instance<ApiClient>().get(
        '/api/v1/hr/employees?page=1&page_size=100',
      );
      expect(deniedResponse.statusCode, equals(403));
      expect(deniedResponse.body, contains('HR permission denied'));
    },
    timeout: const Timeout(Duration(minutes: 4)),
  );

  testWidgets(
    'HR compliance expiry sweep persists tasks and rejects unauthorized requests',
    (tester) async {
      web.window.localStorage.clear();
      web.window.sessionStorage.clear();
      await GetIt.instance.reset();
      await App.init();
      await tester.pumpWidget(const App());

      await _login(tester, _adminEmail, _adminPassword);
      final hrService = GetIt.instance<HrService>();
      final employee = await hrService.create('employees', {
        'employee_no': 'HR-E2E-COMPLIANCE-$_runSuffix',
        'first_name': 'Compliance',
        'last_name': 'Acceptance',
        'joining_date': '2020-01-01',
      });
      final expiryDate = DateTime.now()
          .toUtc()
          .add(const Duration(days: 7))
          .toIso8601String()
          .substring(0, 10);
      final document = await hrService.create('employeeDocuments', {
        'employee_id': employee['id'],
        'document_type': 'PASSPORT',
        'document_reference': 'HR-E2E-COMPLIANCE-DOC-$_runSuffix',
        'expiry_date': expiryDate,
      });

      await _navigate(
        tester,
        '/hr/talent-compliance',
        find.text('Compliance Tasks'),
      );
      await tester.tap(find.text('Compliance Tasks'));
      await _waitFor(tester, find.text('Run 30-Day Expiry Sweep'));
      await tester.tap(find.text('Run 30-Day Expiry Sweep'));
      await _waitFor(tester, find.textContaining('Compliance sweep queued'));
      await _waitFor(tester, find.text('DOCUMENT_EXPIRY'));

      final persistedTask = hrService.data['complianceTasks']!.singleWhere(
        (row) =>
            row['employee_id'] == employee['id'] &&
            row['task_type'] == 'DOCUMENT_EXPIRY' &&
            row['details'].toString().contains(document['id'].toString()),
      );
      expect(persistedTask['due_date'].toString().substring(0, 10), expiryDate);

      final delegate = await _routerDelegate(tester);
      delegate.navigate('/settings');
      await _settle(tester);
      await tester.tap(find.byTooltip('Profile'));
      await _settle(tester);
      await tester.tap(find.text('Logout').last);
      await _waitFor(
        tester,
        find.byKey(const ValueKey('login_identifier_field')),
      );
      await _login(tester, _limitedEmail, _limitedPassword);

      final deniedResponse = await GetIt.instance<ApiClient>().post(
        '/api/v1/hr/compliance/sweep',
        body: {'days': 30},
      );
      expect(deniedResponse.statusCode, equals(403));
      expect(deniedResponse.body, contains('HR permission denied'));
    },
    timeout: const Timeout(Duration(minutes: 4)),
  );
}
