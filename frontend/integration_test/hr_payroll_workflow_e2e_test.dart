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
const _adminEmail = 'e2e@example.com';
const _adminPassword = 'Password123!';
final _runSuffix = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
final _employeeNo = 'HR-E2E-PAYROLL-EMPLOYEE-$_runSuffix';
final _structureCode = 'HR-E2E-PAYROLL-STRUCTURE-$_runSuffix';
final _periodCode = 'HR-E2E-PAYROLL-PERIOD-$_runSuffix';
const _salaryEffectiveDate = '2025-01-01';

Future<void> _waitFor(WidgetTester tester, Finder finder) async {
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().isNotEmpty) return;
  }
  fail('Timed out waiting for finder: $finder');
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

Future<void> _switchSection(WidgetTester tester, String label) async {
  final section = find.widgetWithText(ChoiceChip, label);
  await tester.ensureVisible(section);
  await tester.tap(section);
  final service = GetIt.instance<HrService>();
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (!service.loading) {
      if (service.error != null) {
        fail('Payroll section failed to load: ${service.error}');
      }
      return;
    }
  }
  fail('Timed out waiting for payroll section "$label" to load.');
}

Finder _payrollRunCard(String runId) => find
    .ancestor(of: find.text('Payroll Run $runId'), matching: find.byType(Card))
    .first;

Finder _payrollRunAction(String runId, String label) =>
    find.descendant(of: _payrollRunCard(runId), matching: find.text(label));

Finder _payrollRunStatus(String runId, String status) =>
    find.descendant(of: _payrollRunCard(runId), matching: find.text(status));

Future<void> _tapNewEntry(WidgetTester tester) async {
  final button = find.text('New Entry');
  await tester.ensureVisible(button);
  await tester.tap(button);
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'HR payroll calculation, validation, and close use live PostgreSQL-backed APIs',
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
      final addEmployee = find.text('Add Employee');
      await tester.ensureVisible(addEmployee);
      await tester.tap(addEmployee);
      await _waitFor(tester, find.text('Create Employee'));
      var employeeFields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(employeeFields.at(0), _employeeNo);
      await tester.enterText(employeeFields.at(1), 'Payroll');
      await tester.enterText(employeeFields.at(2), 'Acceptance');
      await tester.enterText(employeeFields.at(5), _salaryEffectiveDate);
      await tester.tap(find.text('Create Employee'));
      await _waitFor(tester, find.text('Employee created'));

      final hrService = GetIt.instance<HrService>();
      final employee = hrService.employees.singleWhere(
        (row) => row['employee_no'] == _employeeNo,
      );
      final employeeId = employee['id'].toString();

      await _navigate(tester, '/hr/payroll', find.text('Payroll Runs'));
      await _switchSection(tester, 'Salary Structures');
      await _tapNewEntry(tester);
      await _waitFor(tester, find.text('Create Salary Structure'));
      var fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), _structureCode);
      await tester.enterText(fields.at(1), 'Payroll E2E Salary');
      await tester.enterText(fields.at(2), _salaryEffectiveDate);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Salary structure created'));
      final structure = hrService.data['salaryStructures']!.singleWhere(
        (row) => row['code'] == _structureCode,
      );
      final structureId = structure['id'].toString();

      await _switchSection(tester, 'Employee Salaries');
      await _tapNewEntry(tester);
      await _waitFor(tester, find.text('Assign Employee Salary'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), employeeId);
      await tester.enterText(fields.at(1), structureId);
      await tester.enterText(fields.at(2), _salaryEffectiveDate);
      await tester.enterText(fields.at(3), '5000');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Employee salary assigned'));
      final salary = hrService.data['employeeSalary']!.singleWhere(
        (row) => row['employee_id'] == employeeId,
      );
      expect(salary['salary_structure_id'], equals(structureId));
      expect(num.parse(salary['gross_monthly'].toString()), equals(5000));

      await _switchSection(tester, 'Periods');
      await _tapNewEntry(tester);
      await _waitFor(tester, find.text('Create Payroll Period'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), _periodCode);
      await tester.enterText(fields.at(1), '2026-01-01');
      await tester.enterText(fields.at(2), '2026-01-31');
      await tester.enterText(fields.at(3), '2026-02-05');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Payroll period created'));
      final period = hrService.data['payrollPeriods']!.singleWhere(
        (row) => row['code'] == _periodCode,
      );
      final periodId = period['id'].toString();

      await _switchSection(tester, 'Payroll Runs');
      await _tapNewEntry(tester);
      await _waitFor(tester, find.text('Create Payroll Run'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), periodId);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Payroll run created'));
      var run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['payroll_period_id'] == periodId,
      );
      final runId = run['id'].toString();
      expect(run['status'], equals('DRAFT'));

      var calculate = _payrollRunAction(runId, 'Calculate');
      await _waitFor(tester, calculate);
      await tester.ensureVisible(calculate);
      await tester.tap(calculate);
      await _waitFor(tester, find.text('Payroll calculated'));
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('CALCULATED'));
      expect(run['validation_status'], equals('NOT_RUN'));
      expect(run['employee_count'], equals(1));
      expect(num.parse(run['gross_total'].toString()), equals(5000));
      expect(num.parse(run['deduction_total'].toString()), equals(0));
      expect(num.parse(run['net_total'].toString()), equals(5000));

      final validate = _payrollRunAction(runId, 'Validate');
      await _waitFor(tester, validate);
      await tester.ensureVisible(validate);
      await tester.tap(validate);
      await _waitFor(tester, find.text('Payroll validated'));
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('CALCULATED'));
      expect(run['validation_status'], equals('PASSED'));

      final payslipsButton = _payrollRunAction(runId, 'View Payslips');
      await _waitFor(tester, payslipsButton);
      await tester.ensureVisible(payslipsButton);
      await tester.tap(payslipsButton);
      await _waitFor(tester, find.text('Employee $employeeId'));
      final payslip = hrService.data['payslips']!.singleWhere(
        (row) => row['employee_id'] == employeeId,
      );
      expect(payslip['payroll_run_id'], equals(runId));
      expect(payslip['status'], equals('DRAFT'));
      expect(num.parse(payslip['gross'].toString()), equals(5000));
      expect(num.parse(payslip['deductions'].toString()), equals(0));
      expect(num.parse(payslip['net'].toString()), equals(5000));

      await expectLater(
        hrService.closePayroll(runId),
        throwsA(
          isA<Exception>().having(
            (error) => error.toString(),
            'message',
            contains('Payroll run must be APPROVED before closing.'),
          ),
        ),
      );
      await hrService.load('payrollRuns');
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('CALCULATED'));

      await _switchSection(tester, 'Payroll Runs');
      final submitApproval = _payrollRunAction(runId, 'Submit Approval');
      await _waitFor(tester, submitApproval);
      await tester.tap(submitApproval);
      await _waitFor(tester, _payrollRunStatus(runId, 'APPROVED'));
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('APPROVED'));

      final closePayroll = _payrollRunAction(runId, 'Close Payroll');
      await tester.ensureVisible(closePayroll);
      await tester.tap(closePayroll);
      await _waitFor(tester, _payrollRunStatus(runId, 'CLOSED'));
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('CLOSED'));
      expect(closePayroll, findsNothing);

      final finalizedPayslipsButton = _payrollRunAction(runId, 'View Payslips');
      await tester.ensureVisible(finalizedPayslipsButton);
      await tester.tap(finalizedPayslipsButton);
      await _waitFor(tester, find.text('FINALIZED'));
      final finalizedPayslip = hrService.data['payslips']!.singleWhere(
        (row) => row['employee_id'] == employeeId,
      );
      expect(finalizedPayslip['status'], equals('FINALIZED'));

      await tester.tap(find.text('Release Policy'));
      await _waitFor(tester, find.text('Save Policy'));
      await tester.tap(find.text('No SoD'));
      await tester.tap(find.text('Save Policy'));
      await _waitFor(tester, find.text('Payslip release policy updated'));

      final payslipCard = find
          .ancestor(
            of: find.text('Employee $employeeId'),
            matching: find.byType(Card),
          )
          .first;
      final releasePayslip = find.descendant(
        of: payslipCard,
        matching: find.text('Release'),
      );
      await tester.ensureVisible(releasePayslip);
      await tester.tap(releasePayslip);
      await _waitFor(tester, find.text('Release Payslip?'));
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Release'),
        ),
      );
      await _waitFor(tester, find.text('Payslip released'));
      await _waitFor(tester, find.text('Versions & Corrections'));
      var releasedPayslip = hrService.data['payslips']!.singleWhere(
        (row) => row['employee_id'] == employeeId,
      );
      expect(releasedPayslip['status'], equals('RELEASED'));

      await tester.tap(find.text('Versions & Corrections'));
      await _waitFor(tester, find.text('Payslip versions'));
      expect(find.text('Current employee-visible version: 1'), findsOneWidget);
      expect(find.text('Release history (1)'), findsOneWidget);
      await tester.tap(find.text('Create display correction'));
      await _waitFor(tester, find.text('Correct payslip display details'));
      fields = find.byType(TextFormField);
      await tester.enterText(fields.at(0), 'Correct employee display details');
      await tester.enterText(fields.at(4), 'Updated payroll statement details');
      await tester.tap(find.text('Create correction'));
      await _waitFor(tester, find.text('Current employee-visible version: 1'));
      expect(find.text('Version 1'), findsOneWidget);
      expect(find.text('Version 2'), findsOneWidget);
      expect(find.text('PENDING_RELEASE'), findsOneWidget);
      expect(find.text('Release history (1)'), findsOneWidget);
      releasedPayslip = hrService.data['payslips']!.singleWhere(
        (row) => row['employee_id'] == employeeId,
      );
      expect(num.parse(releasedPayslip['gross'].toString()), equals(5000));
      expect(num.parse(releasedPayslip['net'].toString()), equals(5000));

      await tester.tap(find.text('Release v2'));
      await _waitFor(tester, find.text('Release payslip version 2?'));
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Release'),
        ),
      );
      await _waitFor(tester, find.text('Current employee-visible version: 2'));
      expect(find.text('Version 1'), findsOneWidget);
      expect(find.text('Version 2'), findsOneWidget);
      expect(find.text('Release history (2)'), findsOneWidget);
      expect(find.text('PENDING_RELEASE'), findsNothing);
      expect(find.text('RELEASED'), findsWidgets);

      await _switchSection(tester, 'Periods');
      await _waitFor(tester, find.text(_periodCode));
      final closedPeriod = hrService.data['payrollPeriods']!.singleWhere(
        (row) => row['id'] == periodId,
      );
      expect(closedPeriod['status'], equals('CLOSED'));
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );
}
