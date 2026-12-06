import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:integration_test/integration_test.dart';

import 'package:new_erp_final_frontend/app/app.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/modules/dashboard/dashboard_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';
import 'package:new_erp_final_frontend/widgets/app_shell.dart';
import 'package:new_erp_final_frontend/routing/app_router_delegate.dart';

const _tenantId = '11111111-1111-4111-8111-111111111111';
const _branchId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const _adminEmail = 'e2e@example.com';
const _adminPassword = 'Password123!';
final _runSuffix = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
final _employeeNo = 'HR-LEAVE-E2E-EMPLOYEE-$_runSuffix';
DateTime _nextFutureMonday() {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  var daysUntilMonday = (DateTime.monday - today.weekday + 7) % 7;
  if (daysUntilMonday == 0) daysUntilMonday = 7;
  return today.add(Duration(days: daysUntilMonday));
}

final _leaveDate = _nextFutureMonday().toIso8601String().substring(0, 10);
final _leaveYear = DateTime.parse(_leaveDate).year;
const _joiningDate = '2025-01-01';

Future<void> _waitFor(WidgetTester tester, Finder finder) async {
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().isNotEmpty) return;
  }
  fail('Timed out waiting for finder: $finder');
}

Future<AppRouterDelegate> _routerDelegate(WidgetTester tester) async {
  final shell = find.byType(AppShell);
  await _waitFor(tester, shell);
  final delegate = Router.of(tester.element(shell.first)).routerDelegate;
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
  (await _routerDelegate(tester)).navigate(route);
  await _waitFor(tester, content);
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'HR leave request UI persists balances and rejects overlapping dates',
    (tester) async {
      addTearDown(() async {
        await binding.takeScreenshot('hr-leave-workflow-final');
      });
      web.window.localStorage.clear();
      web.window.sessionStorage.clear();
      await GetIt.instance.reset();
      await App.init();
      await tester.pumpWidget(const App());

      await _waitFor(
        tester,
        find.byKey(const ValueKey('login_identifier_field')),
      );
      await tester.enterText(
        find.byKey(const ValueKey('login_identifier_field')),
        _adminEmail,
      );
      await tester.enterText(
        find.byKey(const ValueKey('login_password_field')),
        _adminPassword,
      );
      await tester.tap(find.byKey(const ValueKey('login_submit_button')));
      await _waitFor(tester, find.byType(DashboardScreen));

      final auth = GetIt.instance<AuthService>();
      expect(auth.isAuthenticated, isTrue);
      expect(auth.currentTenantId, equals(_tenantId));

      final year = _leaveYear;
      await _navigate(tester, '/hr', find.text('Add Employee'));
      await tester.tap(find.text('Add Employee'));
      await _waitFor(tester, find.text('Create Employee'));
      final employeeFields = find.byType(TextFormField);
      await tester.enterText(employeeFields.at(0), _employeeNo);
      await tester.enterText(employeeFields.at(1), 'Leave');
      await tester.enterText(employeeFields.at(2), 'Acceptance');
      await tester.enterText(employeeFields.at(5), _joiningDate);
      await tester.tap(find.text('Create Employee'));
      await _waitFor(tester, find.text('Employee created'));

      final hrService = GetIt.instance<HrService>();
      final employee = hrService.employees.singleWhere(
        (row) => row['employee_no'] == _employeeNo,
      );
      final employeeId = employee['id'].toString();
      expect(employee['branch_id'], equals(_branchId));

      await _navigate(tester, '/hr/leave', find.text('Apply Leave'));
      await tester.tap(find.text('Leave Types'));
      await _waitFor(tester, find.text('New Leave Type'));
      await tester.tap(find.text('New Leave Type'));
      await _waitFor(tester, find.text('Create Leave Type'));
      final leaveTypeFields = find.byType(TextFormField);
      final leaveTypeCode = 'HR-E2E-ANNUAL-$year-$_runSuffix';
      final leaveTypeName = 'HR E2E Annual Leave $year $_runSuffix';
      await tester.enterText(leaveTypeFields.at(0), leaveTypeCode);
      await tester.enterText(leaveTypeFields.at(1), leaveTypeName);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('$leaveTypeCode — $leaveTypeName'));
      final leaveType = hrService.data['leaveTypes']!.singleWhere(
        (row) => row['code'] == leaveTypeCode,
      );
      final leaveTypeId = leaveType['id'].toString();

      await tester.tap(find.text('Leave Balances'));
      await _waitFor(tester, find.text('Initialize Balances'));
      await tester.tap(find.text('Initialize Balances'));
      await _waitFor(tester, find.text('Initialize Employee Leave Balances'));
      final balanceFields = find.byType(TextFormField);
      await tester.enterText(balanceFields.at(0), employeeId);
      await tester.enterText(balanceFields.at(1), '$_leaveYear');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Initialize'),
        ),
      );
      await _waitFor(tester, find.textContaining('Accrued: 12'));
      final balance = hrService.data['leaveBalances']!.singleWhere(
        (row) =>
            row['employee_id'] == employeeId &&
            row['leave_type_id'] == leaveTypeId &&
            int.parse(row['year'].toString()) == year,
      );
      expect(double.parse(balance['accrued'].toString()), 12);
      expect(double.parse(balance['used'].toString()), 0);

      await tester.tap(find.text('Leave Requests'));
      await _waitFor(tester, find.text('Apply Leave'));
      await tester.tap(find.text('Apply Leave'));
      await _waitFor(tester, find.text('Apply for Leave'));
      final requestFields = find.byType(TextFormField);
      await tester.enterText(requestFields.at(0), employeeId);
      await tester.enterText(requestFields.at(1), leaveTypeId);
      await tester.enterText(requestFields.at(2), _leaveDate);
      await tester.enterText(requestFields.at(3), _leaveDate);
      await tester.enterText(requestFields.at(4), '1');
      await tester.enterText(requestFields.at(5), 'Browser leave acceptance');
      await tester.tap(find.text('Create Request'));
      await _waitFor(tester, find.textContaining('Browser leave acceptance'));

      var requests = hrService.data['leaveRequests']!
          .where((row) => row['employee_id'] == employeeId)
          .toList();
      expect(requests, hasLength(1));
      expect(requests.single['leave_type_id'], equals(leaveTypeId));
      final requestCard = find.ancestor(
        of: find.textContaining('Employee: $employeeId'),
        matching: find.byType(Card),
      );
      expect(
        find.descendant(of: requestCard, matching: find.text('PENDING')),
        findsOneWidget,
      );

      await tester.tap(find.text('Apply Leave'));
      await _waitFor(tester, find.text('Apply for Leave'));
      final overlappingFields = find.byType(TextFormField);
      await tester.enterText(overlappingFields.at(0), employeeId);
      await tester.enterText(overlappingFields.at(1), leaveTypeId);
      await tester.enterText(overlappingFields.at(2), _leaveDate);
      await tester.enterText(overlappingFields.at(3), _leaveDate);
      await tester.enterText(overlappingFields.at(4), '1');
      await tester.enterText(overlappingFields.at(5), 'Overlapping request');
      await tester.tap(find.text('Create Request'));
      await _waitFor(
        tester,
        find.text('Overlapping leave request already exists for these dates.'),
      );

      await hrService.load('leaveRequests');
      requests = hrService.data['leaveRequests']!
          .where((row) => row['employee_id'] == employeeId)
          .toList();
      expect(requests, hasLength(1));
      expect(tester.takeException(), isNull);
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );
}
