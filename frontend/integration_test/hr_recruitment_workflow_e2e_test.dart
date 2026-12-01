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
const _requisitionNo = 'HR-E2E-RECRUITMENT-REQ-2026-001';
const _draftRequisitionNo = 'HR-E2E-RECRUITMENT-DRAFT-2026-001';
const _openingCode = 'HR-E2E-RECRUITMENT-OPENING-2026-001';
const _candidateNo = 'HR-E2E-RECRUITMENT-CANDIDATE-2026-001';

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

Future<void> _createRequisition(
  WidgetTester tester, {
  required String number,
  required String title,
}) async {
  await tester.tap(find.text('New Record'));
  await _waitFor(tester, find.text('Create Recruitment Requisition'));
  final fields = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.byType(TextFormField),
  );
  await tester.enterText(fields.at(0), number);
  await tester.enterText(fields.at(1), title);
  await tester.enterText(fields.at(4), '1');
  await tester.enterText(fields.at(5), 'Browser recruitment acceptance');
  await tester.tap(
    find.descendant(of: find.byType(AlertDialog), matching: find.text('Save')),
  );
  await _waitFor(tester, find.text('Requisition created'));
  await _waitFor(tester, find.textContaining('$number — $title'));
}

Future<void> _switchSection(WidgetTester tester, String label) async {
  await tester.tap(find.text(label));
  await tester.pump(const Duration(milliseconds: 100));
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'HR recruitment requisition, candidate, and application workflow uses live PostgreSQL-backed APIs',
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

      await _navigate(tester, '/hr/recruitment', find.text('New Record'));
      final hrService = GetIt.instance<HrService>();

      await _createRequisition(
        tester,
        number: _requisitionNo,
        title: 'Recruitment acceptance role',
      );
      final requisition = hrService.data['requisitions']!.singleWhere(
        (row) => row['requisition_no'] == _requisitionNo,
      );
      final requisitionId = requisition['id'].toString();
      expect(requisition['branch_id'], equals(_branchId));

      await tester.tap(find.byTooltip('Submit requisition for approval'));
      await _waitFor(tester, find.text('Requisition submitted for approval'));
      await _waitFor(tester, find.text('APPROVED'));
      expect(
        hrService.data['requisitions']!.singleWhere(
          (row) => row['id'] == requisitionId,
        )['status'],
        equals('APPROVED'),
      );

      await _createRequisition(
        tester,
        number: _draftRequisitionNo,
        title: 'Unapproved recruitment acceptance role',
      );
      final draftRequisition = hrService.data['requisitions']!.singleWhere(
        (row) => row['requisition_no'] == _draftRequisitionNo,
      );
      final draftRequisitionId = draftRequisition['id'].toString();
      expect(draftRequisition['status'], equals('DRAFT'));

      await _switchSection(tester, 'Job Openings');
      await _waitFor(tester, find.text('No jobOpenings records found.'));
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Job Opening'));
      var fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), _openingCode);
      await tester.enterText(fields.at(1), 'Recruitment acceptance role');
      await tester.enterText(fields.at(2), draftRequisitionId);
      await tester.enterText(fields.at(3), '1');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(
        tester,
        find.text('Job openings require an APPROVED recruitment requisition.'),
      );
      await hrService.load('jobOpenings');
      expect(hrService.data['jobOpenings'], isEmpty);

      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Job Opening'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), _openingCode);
      await tester.enterText(fields.at(1), 'Recruitment acceptance role');
      await tester.enterText(fields.at(2), requisitionId);
      await tester.enterText(fields.at(3), '1');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Job opening created'));
      await _waitFor(tester, find.textContaining(_openingCode));
      final opening = hrService.data['jobOpenings']!.singleWhere(
        (row) => row['opening_code'] == _openingCode,
      );
      expect(opening['requisition_id'], equals(requisitionId));

      await _switchSection(tester, 'Candidates');
      await _waitFor(tester, find.text('No candidates records found.'));
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Add Candidate'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), _candidateNo);
      await tester.enterText(fields.at(1), 'Recruitment Browser Candidate');
      await tester.enterText(fields.at(2), 'hr-recruitment-e2e@example.com');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Candidate created'));
      await _waitFor(tester, find.text('Recruitment Browser Candidate'));
      final candidate = hrService.data['candidates']!.singleWhere(
        (row) => row['candidate_no'] == _candidateNo,
      );
      final candidateId = candidate['id'].toString();

      await _switchSection(tester, 'Applications');
      await _waitFor(tester, find.text('No applications records found.'));
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Application'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), candidateId);
      await tester.enterText(fields.at(1), draftRequisitionId);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(
        tester,
        find.text(
          'Applications can only be submitted against an APPROVED requisition.',
        ),
      );
      await hrService.load('applications');
      expect(hrService.data['applications'], isEmpty);

      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Application'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), candidateId);
      await tester.enterText(fields.at(1), requisitionId);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Application created'));
      final application = hrService.data['applications']!.singleWhere(
        (row) =>
            row['candidate_id'] == candidateId &&
            row['requisition_id'] == requisitionId,
      );
      expect(application['status'], equals('APPLIED'));
      final applicationId = application['id'].toString();
      await _waitFor(tester, find.text('Application $applicationId'));

      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Application'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), candidateId);
      await tester.enterText(fields.at(1), requisitionId);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(
        tester,
        find.text(
          'Candidate already has an active application for this requisition.',
        ),
      );
      await hrService.load('applications');
      expect(
        hrService.data['applications']!
            .where(
              (row) =>
                  row['candidate_id'] == candidateId &&
                  row['requisition_id'] == requisitionId,
            )
            .length,
        1,
      );
      expect(tester.takeException(), isNull);
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );
}
