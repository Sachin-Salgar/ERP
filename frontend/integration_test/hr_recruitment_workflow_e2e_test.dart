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
const _unrelatedCandidateNo = 'HR-E2E-RECRUITMENT-CANDIDATE-OTHER-2026-001';
const _candidateEmail = 'hr-recruitment-e2e@example.com';
const _offerNo = 'HR-E2E-RECRUITMENT-OFFER-2026-001';
const _offerDate = '2026-08-01';
const _offerJoiningDate = '2026-09-01';
const _screeningNotes = 'Browser acceptance screening notes';
const _interviewType = 'TECHNICAL';
const _evaluationNotes = 'Browser acceptance evaluation notes';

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
    'HR recruitment and accepted-offer onboarding use live PostgreSQL-backed APIs',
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
      await tester.enterText(fields.at(2), _candidateEmail);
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

      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Add Candidate'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), _unrelatedCandidateNo);
      await tester.enterText(fields.at(1), 'Unrelated Browser Candidate');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Candidate created'));
      await _waitFor(tester, find.text('Unrelated Browser Candidate'));
      final unrelatedCandidate = hrService.data['candidates']!.singleWhere(
        (row) => row['candidate_no'] == _unrelatedCandidateNo,
      );
      final unrelatedCandidateId = unrelatedCandidate['id'].toString();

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

      await _switchSection(tester, 'Screenings');
      await _waitFor(
        tester,
        find.text('No candidateScreenings records found.'),
      );
      final screeningDate = DateTime.now().toIso8601String().substring(0, 10);
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Record Candidate Screening'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), unrelatedCandidateId);
      await tester.enterText(fields.at(1), applicationId);
      await tester.enterText(fields.at(2), screeningDate);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(
        tester,
        find.text('Candidate does not match the referenced application.'),
      );
      await hrService.load('candidateScreenings');
      expect(hrService.data['candidateScreenings'], isEmpty);

      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Record Candidate Screening'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), candidateId);
      await tester.enterText(fields.at(1), applicationId);
      await tester.enterText(fields.at(2), screeningDate);
      await tester.enterText(fields.at(3), _screeningNotes);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Candidate screening recorded'));
      await hrService.load('candidateScreenings');
      expect(hrService.data['candidateScreenings'], hasLength(1));
      final screening = hrService.data['candidateScreenings']!.single;
      expect(screening['candidate_id'], equals(candidateId));
      expect(screening['application_id'], equals(applicationId));
      expect(
        screening['screening_date'].toString().substring(0, 10),
        equals(screeningDate),
      );
      expect(screening['status'], equals('PENDING'));
      expect(screening['notes'], equals(_screeningNotes));

      await _switchSection(tester, 'Interviews');
      await _waitFor(tester, find.text('No interviews records found.'));
      final scheduledAt = DateTime.now()
          .toUtc()
          .add(const Duration(days: 3))
          .toIso8601String();
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Schedule Interview'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), applicationId);
      await tester.enterText(fields.at(1), scheduledAt);
      await tester.enterText(fields.at(2), _interviewType);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Interview scheduled'));
      await _waitFor(tester, find.textContaining(_interviewType));

      final interview = hrService.data['interviews']!.singleWhere(
        (row) => row['application_id'] == applicationId,
      );
      final interviewId = interview['id'].toString();
      expect(interview['interview_type'], equals(_interviewType));
      expect(
        DateTime.parse(interview['scheduled_at'].toString()).toUtc(),
        equals(DateTime.parse(scheduledAt).toUtc()),
      );

      await hrService.load('interviewEvaluations');
      expect(hrService.data['interviewEvaluations'], isEmpty);
      await tester.tap(find.text('Evaluate'));
      await _waitFor(tester, find.text('Record Interview Evaluation'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), 'not-a-number');
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Score must be a finite number.'));
      await hrService.load('interviewEvaluations');
      expect(hrService.data['interviewEvaluations'], isEmpty);

      await tester.tap(find.text('Evaluate'));
      await _waitFor(tester, find.text('Record Interview Evaluation'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), '7.50');
      await tester.enterText(fields.at(2), _evaluationNotes);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Interview evaluation recorded'));
      await hrService.load('interviewEvaluations');
      expect(hrService.data['interviewEvaluations'], hasLength(1));
      final evaluation = hrService.data['interviewEvaluations']!.single;
      expect(evaluation['interview_id'], equals(interviewId));
      expect(double.parse(evaluation['score'].toString()), equals(7.5));
      expect(evaluation['recommendation'], equals('HIRE'));
      expect(evaluation['notes'], equals(_evaluationNotes));

      await hrService.load('interviewEvaluations');
      expect(hrService.data['interviewEvaluations'], hasLength(1));
      expect(
        hrService.data['interviewEvaluations']!.single['interview_id'],
        equals(interviewId),
      );

      await _switchSection(tester, 'Job Offers');
      await _waitFor(tester, find.text('No jobOffers records found.'));
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Job Offer'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), applicationId);
      await tester.enterText(fields.at(1), _offerNo);
      await tester.enterText(fields.at(2), _offerDate);
      await tester.ensureVisible(fields.at(3));
      await tester.enterText(fields.at(3), _offerJoiningDate);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(tester, find.text('Job offer created'));
      await _waitFor(tester, find.textContaining(_offerNo));
      final offer = hrService.data['jobOffers']!.singleWhere(
        (row) => row['offer_no'] == _offerNo,
      );
      final offerId = offer['id'].toString();
      expect(offer['status'], isIn(<String>{'DRAFT', 'OFFERED', 'SENT'}));
      expect(find.text('Accept'), findsOneWidget);
      expect(find.text('Convert to Employee'), findsNothing);

      await expectLater(
        hrService.onboardOffer(offerId),
        throwsA(
          predicate<Exception>(
            (error) => error.toString().contains('Accepted offer not found.'),
          ),
        ),
      );
      await hrService.load('employees');
      expect(
        hrService.employees.where(
          (row) => row['personal_email'] == _candidateEmail,
        ),
        isEmpty,
      );

      await tester.tap(find.text('Accept'));
      await _waitFor(tester, find.text('Offer accepted'));
      await _waitFor(tester, find.text('Convert to Employee'));
      expect(
        hrService.data['jobOffers']!.singleWhere(
          (row) => row['id'] == offerId,
        )['status'],
        equals('ACCEPTED'),
      );
      await tester.ensureVisible(find.text('Convert to Employee'));
      await tester.tap(find.text('Convert to Employee'));
      await _waitFor(
        tester,
        find.text('Candidate converted to employee and onboarding created'),
      );

      final employee = hrService.employees.singleWhere(
        (row) => row['personal_email'] == _candidateEmail,
      );
      final employeeId = employee['id'].toString();
      expect(employee['employment_status'], equals('ACTIVE'));
      expect(employee['branch_id'], equals(_branchId));
      expect(
        employee['joining_date'].toString().substring(0, 10),
        equals(_offerJoiningDate),
      );
      expect(employee['user_id'], isNull);

      final hiredApplication = hrService.data['applications']!.singleWhere(
        (row) => row['id'] == applicationId,
      );
      expect(hiredApplication['status'], equals('HIRED'));
      expect(hiredApplication['hired_employee_id'], equals(employeeId));

      await hrService.load('onboarding', employeeId: employeeId);
      expect(hrService.data['onboarding'], hasLength(1));
      expect(
        hrService.data['onboarding']!.single['employee_id'],
        equals(employeeId),
      );
      expect(hrService.data['onboarding']!.single['status'], equals('OPEN'));
      await hrService.load('employmentHistory', employeeId: employeeId);
      expect(
        hrService.data['employmentHistory']!.map((row) => row['action']),
        contains('JOIN'),
      );

      await tester.tap(find.text('Convert to Employee'));
      await _waitFor(
        tester,
        find.text('Candidate is already converted to an employee.'),
      );
      await hrService.load('employees');
      expect(
        hrService.employees
            .where((row) => row['personal_email'] == _candidateEmail)
            .length,
        1,
      );
      await hrService.load('onboarding', employeeId: employeeId);
      expect(hrService.data['onboarding'], hasLength(1));
      expect(tester.takeException(), isNull);
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );
}
