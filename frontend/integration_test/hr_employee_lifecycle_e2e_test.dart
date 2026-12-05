import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:integration_test/integration_test.dart';

import 'package:new_erp_final_frontend/app/app.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/modules/dashboard/dashboard_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';
import 'package:new_erp_final_frontend/routing/app_router_delegate.dart';
import 'package:new_erp_final_frontend/widgets/app_shell.dart';

const _tenantId = '11111111-1111-4111-8111-111111111111';
const _branchId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const _adminEmail = 'e2e@example.com';
const _adminPassword = 'Password123!';
final _runSuffix = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
final _sourceDepartmentCode = 'HR-E2E-LIFECYCLE-DEPT-A-$_runSuffix';
final _targetDepartmentCode = 'HR-E2E-LIFECYCLE-DEPT-B-$_runSuffix';
final _employeeFirstName = 'Lifecycle$_runSuffix';
const _joiningDate = '2025-01-01';
const _transferDate = '2026-01-02';
const _exitDate = '2026-01-10';
const _rejoiningDate = '2026-01-11';

Future<void> _waitFor(WidgetTester tester, Finder finder) async {
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().isNotEmpty) return;
  }
  fail('Timed out waiting for finder: $finder');
}

void _expectNoFlutterException(WidgetTester tester, String phase) {
  final exception = tester.takeException();
  if (exception is FlutterError) {
    tester.printToConsole(
      'Unexpected Flutter exception after $phase (${exception.runtimeType})',
    );
    for (final diagnostic in exception.diagnostics) {
      tester.printToConsole(diagnostic.toString());
    }
  }
  expect(
    exception,
    isNull,
    reason: 'Unexpected Flutter exception after $phase',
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
  FocusManager.instance.primaryFocus?.unfocus();
  await tester.tap(find.byKey(const ValueKey('login_submit_button')));
  await _waitFor(tester, find.byType(DashboardScreen));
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

Future<void> _createDepartment(
  WidgetTester tester, {
  required String code,
  required String name,
  String? parentLabel,
}) async {
  await tester.tap(find.text('New Departments'));
  await _waitFor(tester, find.text('Create departments Record'));
  if (parentLabel != null) {
    await tester.tap(find.byType(DropdownButtonFormField<String>).first);
    await tester.pumpAndSettle();
    await tester.tap(find.text(parentLabel).last);
    await tester.pumpAndSettle();
  }
  final fields = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.byType(TextFormField),
  );
  await tester.enterText(fields.at(0), code);
  await tester.enterText(fields.at(1), name);
  await tester.tap(
    find.descendant(of: find.byType(AlertDialog), matching: find.text('Save')),
  );
  await _waitFor(tester, find.text('Organization record created'));
  await _waitFor(tester, find.text(name));
}

Future<void> _createPosition(
  WidgetTester tester, {
  required String code,
  required String title,
  required String departmentLabel,
  String? reportsToLabel,
}) async {
  await tester.tap(find.text('New Positions'));
  await _waitFor(tester, find.text('Create positions Record'));

  final dropdowns = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.byType(DropdownButtonFormField<String>),
  );
  await tester.tap(dropdowns.at(0));
  await tester.pumpAndSettle();
  await tester.tap(find.text(departmentLabel).last);
  await tester.pumpAndSettle();
  if (reportsToLabel != null) {
    await tester.tap(dropdowns.at(1));
    await tester.pumpAndSettle();
    await tester.tap(find.text(reportsToLabel).last);
    await tester.pumpAndSettle();
  }

  final fields = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.byType(TextFormField),
  );
  await tester.enterText(fields.at(0), code);
  await tester.enterText(fields.at(1), title);
  await tester.tap(
    find.descendant(of: find.byType(AlertDialog), matching: find.text('Save')),
  );
  await _waitFor(tester, find.text('Organization record created'));
  await _waitFor(tester, find.text(title));
}

Future<void> _fillExitForm(
  WidgetTester tester, {
  required String exitDate,
}) async {
  await tester.tap(find.text('Record Exit'));
  await _waitFor(tester, find.text('Record Employee Exit'));
  final fields = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.byType(TextFormField),
  );
  await tester.enterText(fields.at(0), exitDate);
  await tester.enterText(fields.at(1), 'RESIGNATION');
  await tester.enterText(fields.at(2), 'Browser lifecycle acceptance');
  await tester.tap(
    find.descendant(
      of: find.byType(AlertDialog),
      matching: find.text('Record Exit'),
    ),
  );
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'HR employee transfer, exit, and rejoin preserve organization and history',
    (tester) async {
      web.window.localStorage.clear();
      web.window.sessionStorage.clear();
      await GetIt.instance.reset();
      await App.init();
      await tester.pumpWidget(const App());
      await _login(tester);

      final auth = GetIt.instance<AuthService>();
      expect(auth.isAuthenticated, isTrue);
      expect(auth.currentTenantId, equals(_tenantId));

      await _navigate(tester, '/hr', find.text('Add Employee'));
      _expectNoFlutterException(tester, 'opening HR');
      await tester.tap(find.widgetWithText(ChoiceChip, 'Organization'));
      await _waitFor(tester, find.text('New Departments'));
      _expectNoFlutterException(tester, 'opening organization');
      final hrService = GetIt.instance<HrService>();

      await _createDepartment(
        tester,
        code: _sourceDepartmentCode,
        name: 'HR E2E Lifecycle Source $_runSuffix',
      );
      _expectNoFlutterException(tester, 'creating the source department');
      await _createDepartment(
        tester,
        code: _targetDepartmentCode,
        name: 'HR E2E Lifecycle Target $_runSuffix',
        parentLabel:
            'HR E2E Lifecycle Source $_runSuffix — $_sourceDepartmentCode',
      );
      _expectNoFlutterException(tester, 'creating the target department');
      final sourceDepartment = hrService.data['departments']!.singleWhere(
        (row) => row['code'] == _sourceDepartmentCode,
      );
      final targetDepartment = hrService.data['departments']!.singleWhere(
        (row) => row['code'] == _targetDepartmentCode,
      );
      final sourceDepartmentId = sourceDepartment['id'].toString();
      final targetDepartmentId = targetDepartment['id'].toString();
      final sourceDepartmentName = 'HR E2E Lifecycle Source $_runSuffix';
      final targetDepartmentName = 'HR E2E Lifecycle Target $_runSuffix';
      expect(sourceDepartment['branch_id'], equals(_branchId));
      expect(targetDepartment['branch_id'], equals(_branchId));
      expect(targetDepartment['parent_id'], equals(sourceDepartmentId));

      await tester.tap(find.text('Departments hierarchy'));
      await _waitFor(
        tester,
        find.text('$_sourceDepartmentCode — $sourceDepartmentName'),
      );
      final targetDepartmentNode = find.byKey(
        ValueKey('hr-org-node-indent-$targetDepartmentId'),
      );
      expect(
        tester.widget<Padding>(targetDepartmentNode).padding,
        const EdgeInsets.only(left: 24),
      );
      _expectNoFlutterException(tester, 'rendering department hierarchy');
      await tester.tap(find.text('Flat list'));
      await _waitFor(tester, find.text('New Departments'));

      await tester.tap(find.text('Positions'));
      await _waitFor(tester, find.text('New Positions'));
      final sourcePositionCode = 'HR-E2E-LIFECYCLE-POS-A-$_runSuffix';
      final targetPositionCode = 'HR-E2E-LIFECYCLE-POS-B-$_runSuffix';
      final sourcePositionTitle = 'HR E2E Lifecycle Manager $_runSuffix';
      final targetPositionTitle = 'HR E2E Lifecycle Analyst $_runSuffix';
      await _createPosition(
        tester,
        code: sourcePositionCode,
        title: sourcePositionTitle,
        departmentLabel: '$sourceDepartmentName — $_sourceDepartmentCode',
      );
      await _createPosition(
        tester,
        code: targetPositionCode,
        title: targetPositionTitle,
        departmentLabel: '$targetDepartmentName — $_targetDepartmentCode',
        reportsToLabel: '$sourcePositionTitle — $sourcePositionCode',
      );
      final sourcePosition = hrService.data['positions']!.singleWhere(
        (row) => row['code'] == sourcePositionCode,
      );
      final targetPosition = hrService.data['positions']!.singleWhere(
        (row) => row['code'] == targetPositionCode,
      );
      final sourcePositionId = sourcePosition['id'].toString();
      final targetPositionId = targetPosition['id'].toString();
      expect(
        targetPosition['reports_to_position_id'],
        equals(sourcePositionId),
      );

      await tester.tap(find.text('Positions hierarchy'));
      await _waitFor(
        tester,
        find.text('$sourcePositionCode — $sourcePositionTitle'),
      );
      final targetPositionNode = find.byKey(
        ValueKey('hr-org-node-indent-$targetPositionId'),
      );
      expect(
        tester.widget<Padding>(targetPositionNode).padding,
        const EdgeInsets.only(left: 24),
      );
      _expectNoFlutterException(tester, 'rendering position hierarchy');

      await tester.tap(find.widgetWithText(ChoiceChip, 'Employees'));
      await _waitFor(tester, find.text('Add Employee'));
      _expectNoFlutterException(tester, 'opening employee list');
      await tester.tap(find.text('Add Employee'));
      await _waitFor(tester, find.text('Create Employee'));
      var fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(1), _employeeFirstName);
      await tester.enterText(fields.at(2), 'Acceptance');
      await tester.enterText(fields.at(5), _joiningDate);
      await tester.ensureVisible(fields.at(7));
      await tester.enterText(fields.at(7), 'ACTIVE');
      final employeeDropdowns = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(DropdownButtonFormField<String>),
      );
      await tester.tap(employeeDropdowns.at(0));
      await tester.pumpAndSettle();
      await tester.tap(
        find.text('$sourceDepartmentName — $_sourceDepartmentCode').last,
      );
      await tester.pumpAndSettle();
      await tester.tap(employeeDropdowns.at(1));
      await tester.pumpAndSettle();
      await tester.tap(
        find.text('$sourcePositionTitle — $sourcePositionCode').last,
      );
      await tester.pumpAndSettle();
      final createEmployeeButton = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Create Employee'),
      );
      await tester.ensureVisible(createEmployeeButton);
      await tester.tap(createEmployeeButton);
      await _waitFor(tester, find.text('Employee created'));
      await _waitFor(tester, find.textContaining(_employeeFirstName));
      _expectNoFlutterException(tester, 'creating the employee');
      final employee = hrService.employees.singleWhere(
        (row) =>
            row['first_name'] == _employeeFirstName &&
            row['last_name'] == 'Acceptance',
      );
      final employeeId = employee['id'].toString();
      final employeeNo = employee['employee_no']?.toString() ?? '';
      expect(employeeNo, isNotEmpty);
      expect(
        hrService.employees.where((row) => row['employee_no'] == employeeNo),
        hasLength(1),
      );
      expect(employee['department_id'], equals(sourceDepartmentId));
      expect(employee['position_id'], equals(sourcePositionId));
      expect(employee['branch_id'], equals(_branchId));

      await tester.tap(find.text('Add Employee'));
      await _waitFor(tester, find.text('Create Employee'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), employeeNo);
      await tester.enterText(fields.at(1), 'Duplicate$_runSuffix');
      await tester.enterText(fields.at(5), _joiningDate);
      final duplicateSubmit = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Create Employee'),
      );
      await tester.ensureVisible(duplicateSubmit);
      await tester.tap(duplicateSubmit);
      await _waitFor(
        tester,
        find.text('Employee number already exists in this tenant.'),
      );
      await hrService.loadAllEmployees();
      expect(
        hrService.employees.where((row) => row['employee_no'] == employeeNo),
        hasLength(1),
      );
      expect(
        hrService.employees.where(
          (row) => row['first_name'] == 'Duplicate$_runSuffix',
        ),
        isEmpty,
      );
      _expectNoFlutterException(
        tester,
        'rejecting a duplicate employee number',
      );

      final employeeTile = find
          .ancestor(
            of: find.textContaining(employeeNo),
            matching: find.byType(ListTile),
          )
          .first;
      await tester.tap(employeeTile);
      await _waitFor(tester, find.text('Employee No: $employeeNo'));
      _expectNoFlutterException(tester, 'opening employee details');
      expect(find.text('Department: $sourceDepartmentId'), findsOneWidget);

      await tester.tap(find.text('Transfer'));
      await _waitFor(tester, find.text('Transfer Employee'));
      final transferDropdowns = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(DropdownButtonFormField<String>),
      );
      await tester.tap(transferDropdowns.at(0));
      await tester.pumpAndSettle();
      await tester.tap(
        find.text('$targetDepartmentName — $_targetDepartmentCode').last,
      );
      await tester.pumpAndSettle();
      await tester.tap(transferDropdowns.at(1));
      await tester.pumpAndSettle();
      await tester.tap(
        find.text('$targetPositionTitle — $targetPositionCode').last,
      );
      await tester.pumpAndSettle();
      final transferFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(transferFields.at(0), 'E2E-GRADE-2');
      await tester.enterText(transferFields.at(1), _transferDate);
      await tester.enterText(
        transferFields.at(2),
        'Browser lifecycle acceptance',
      );
      final transferButton = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Transfer'),
      );
      await tester.ensureVisible(transferButton);
      await tester.tap(transferButton);
      await _waitFor(tester, find.text('Employee transferred'));
      await _waitFor(tester, find.text('Department: $targetDepartmentId'));
      _expectNoFlutterException(tester, 'transferring the employee');
      final transferredEmployee = await hrService.getRecord(
        'employees',
        employeeId,
      );
      expect(transferredEmployee['department_id'], equals(targetDepartmentId));
      expect(transferredEmployee['position_id'], equals(targetPositionId));
      await hrService.load('employmentHistory', employeeId: employeeId);
      expect(
        hrService.data['employmentHistory']!
            .map((row) => row['action'])
            .contains('TRANSFER'),
        isTrue,
      );

      await _fillExitForm(tester, exitDate: '2024-12-31');
      await _waitFor(
        tester,
        find.text('Exit date cannot be before joining date.'),
      );
      _expectNoFlutterException(tester, 'rejecting an invalid exit date');
      final activeEmployee = await hrService.getRecord('employees', employeeId);
      expect(activeEmployee['employment_status'], equals('ACTIVE'));
      await hrService.load('employmentHistory', employeeId: employeeId);
      expect(
        hrService.data['employmentHistory']!
            .map((row) => row['action'])
            .contains('RESIGNATION'),
        isFalse,
      );

      await _fillExitForm(tester, exitDate: _exitDate);
      await _waitFor(tester, find.text('Employee exit recorded'));
      await _waitFor(tester, find.text('Rejoin'));
      _expectNoFlutterException(tester, 'recording the employee exit');
      final resignedEmployee = await hrService.getRecord(
        'employees',
        employeeId,
      );
      expect(resignedEmployee['employment_status'], equals('RESIGNED'));

      await tester.tap(find.text('Rejoin'));
      await _waitFor(tester, find.text('Rejoin Employee'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), _rejoiningDate);
      await tester.enterText(fields.at(1), 'Browser lifecycle acceptance');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Rejoin'),
        ),
      );
      await _waitFor(tester, find.text('Employee rejoined as ACTIVE'));
      _expectNoFlutterException(tester, 'rejoining the employee');

      final rejoinedEmployee = await hrService.getRecord(
        'employees',
        employeeId,
      );
      expect(rejoinedEmployee['employment_status'], equals('ACTIVE'));
      expect(
        rejoinedEmployee['joining_date'].toString().substring(0, 10),
        equals(_rejoiningDate),
      );
      expect(rejoinedEmployee['department_id'], equals(targetDepartmentId));
      expect(rejoinedEmployee['user_id'], isNull);
      expect(find.text('Branch: $_branchId'), findsOneWidget);

      final historyActions = hrService.data['employmentHistory']!
          .map((row) => row['action'])
          .toSet();
      expect(
        historyActions,
        containsAll(<String>{'TRANSFER', 'RESIGNATION', 'REJOIN'}),
      );
      expect(tester.takeException(), isNull);
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );
}
