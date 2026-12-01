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
const _employeeNo = 'HR-E2E-PAYROLL-EMPLOYEE-2026-001';
const _structureCode = 'HR-E2E-PAYROLL-STRUCTURE-2026-001';
const _periodCode = 'HR-E2E-PAYROLL-PERIOD-2026-01';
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

Future<void> _switchSection(
  WidgetTester tester,
  String label,
  String emptyMessage,
) async {
  final section = find.text(label);
  await tester.ensureVisible(section);
  await tester.tap(section);
  await _waitFor(tester, find.text(emptyMessage));
}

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
      await _switchSection(
        tester,
        'Salary Structures',
        'No salaryStructures records found.',
      );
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

      await _switchSection(
        tester,
        'Employee Salaries',
        'No employeeSalary records found.',
      );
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

      await _switchSection(
        tester,
        'Periods',
        'No payrollPeriods records found.',
      );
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

      await _switchSection(
        tester,
        'Payroll Runs',
        'No payrollRuns records found.',
      );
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
      var run = hrService.data['payrollRuns']!.single;
      final runId = run['id'].toString();
      expect(run['status'], equals('DRAFT'));

      var calculate = find.text('Calculate');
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

      final validate = find.text('Validate');
      await tester.ensureVisible(validate);
      await tester.tap(validate);
      await _waitFor(tester, find.text('Payroll validated'));
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('CALCULATED'));
      expect(run['validation_status'], equals('PASSED'));

      final payslipsButton = find.text('View Payslips');
      await tester.ensureVisible(payslipsButton);
      await tester.tap(payslipsButton);
      await _waitFor(tester, find.text('Employee $employeeId'));
      final payslip = hrService.data['payslips']!.singleWhere(
        (row) => row['employee_id'] == employeeId,
      );
      expect(payslip['payroll_run_id'], equals(runId));
      expect(payslip['status'], equals('CALCULATED'));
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

      final payrollRunsChip = find.widgetWithText(ChoiceChip, 'Payroll Runs');
      await tester.ensureVisible(payrollRunsChip);
      await tester.tap(payrollRunsChip);
      await _waitFor(tester, find.text('Submit Approval'));
      await tester.tap(find.text('Submit Approval'));
      await _waitFor(
        tester,
        find.text('Payroll submitted for workflow approval'),
      );
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('APPROVED'));

      final closePayroll = find.text('Close Payroll');
      await tester.ensureVisible(closePayroll);
      await tester.tap(closePayroll);
      await _waitFor(tester, find.text('Payroll run closed'));
      run = hrService.data['payrollRuns']!.singleWhere(
        (row) => row['id'] == runId,
      );
      expect(run['status'], equals('CLOSED'));
      expect(find.text('Close Payroll'), findsNothing);

      final finalizedPayslipsButton = find.text('View Payslips');
      await tester.ensureVisible(finalizedPayslipsButton);
      await tester.tap(finalizedPayslipsButton);
      await _waitFor(tester, find.text('FINALIZED'));
      final finalizedPayslip = hrService.data['payslips']!.singleWhere(
        (row) => row['employee_id'] == employeeId,
      );
      expect(finalizedPayslip['status'], equals('FINALIZED'));

      final periodsChip = find.widgetWithText(ChoiceChip, 'Periods');
      await tester.ensureVisible(periodsChip);
      await tester.tap(periodsChip);
      await _waitFor(tester, find.text(_periodCode));
      final closedPeriod = hrService.data['payrollPeriods']!.singleWhere(
        (row) => row['id'] == periodId,
      );
      expect(closedPeriod['status'], equals('CLOSED'));
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );
}
