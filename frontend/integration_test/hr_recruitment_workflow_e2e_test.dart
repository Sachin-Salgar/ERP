import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:integration_test/integration_test.dart';

import 'package:new_erp_final_frontend/app/app.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';
import 'package:new_erp_final_frontend/modules/dashboard/dashboard_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';
import 'package:new_erp_final_frontend/routing/app_router_delegate.dart';
import 'package:new_erp_final_frontend/widgets/app_shell.dart';

const _tenantId = '11111111-1111-4111-8111-111111111111';
const _branchId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const _financialYearId = '77777777-7777-4777-8777-777777777777';
const _adminEmail = 'e2e@example.com';
const _adminPassword = 'Password123!';
final _runSuffix = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
final _requisitionNo = 'HR-E2E-RECRUITMENT-REQ-$_runSuffix';
final _draftRequisitionNo = 'HR-E2E-RECRUITMENT-DRAFT-$_runSuffix';
final _openingCode = 'HR-E2E-RECRUITMENT-OPENING-$_runSuffix';
final _candidateNo = 'HR-E2E-RECRUITMENT-CANDIDATE-$_runSuffix';
final _unrelatedCandidateNo = 'HR-E2E-RECRUITMENT-CANDIDATE-OTHER-$_runSuffix';
final _candidateEmail = 'hr-recruitment-e2e-$_runSuffix@example.com';
final _offerNo = 'HR-E2E-RECRUITMENT-OFFER-$_runSuffix';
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

Future<void> _waitForGone(WidgetTester tester, Finder finder) async {
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (finder.evaluate().isEmpty) return;
  }
  fail('Timed out waiting for finder to disappear: $finder');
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

Future<void> _selectTestContext() async {
  final api = GetIt.instance<ApiClient>();
  final context = await api.post(
    '/api/v1/auth/context/branch',
    body: {'branchId': _branchId, 'financialYearId': _financialYearId},
  );
  expect(context.statusCode, equals(200), reason: context.body);
  final session =
      (jsonDecode(context.body) as Map<String, dynamic>)['session']
          as Map<String, dynamic>;
  expect(session['branchId'], equals(_branchId));
  expect(session['financialYearId'], equals(_financialYearId));
}

Future<void> _configureNoApprovalWorkflow() async {
  final api = GetIt.instance<ApiClient>();
  for (final documentType in ['HR_RECRUITMENT_REQUISITION', 'HR_JOB_OPENING']) {
    final created = await api.post(
      '/api/v1/workflow/definitions',
      body: {
        'documentType': documentType,
        'name': 'E2E explicit no-approval $documentType $_runSuffix',
        'approvalRequired': false,
        'allowCorrection': false,
        'allowDelegation': false,
        'levels': [],
      },
    );
    expect(created.statusCode, equals(201), reason: created.body);
    final body = jsonDecode(created.body) as Map<String, dynamic>;
    final versionId =
        (body['workflow'] as Map<String, dynamic>)['versionId'] as String;

    for (final action in ['validate', 'activate']) {
      final response = await api.post(
        '/api/v1/workflow/definitions/$versionId/$action',
      );
      expect(response.statusCode, equals(200), reason: response.body);
    }
  }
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
  await tester.enterText(fields.at(2), '1');
  await tester.enterText(fields.at(3), 'Browser recruitment acceptance');
  await tester.tap(
    find.descendant(of: find.byType(AlertDialog), matching: find.text('Save')),
  );
  await _waitFor(tester, find.text('Requisition created'));
  await _waitFor(tester, find.textContaining('$number — $title'));
}

Future<void> _createJobOpening(
  WidgetTester tester, {
  required String openingCode,
  required String openingTitle,
  required String requisitionNo,
  required String requisitionTitle,
  String? excludedRequisitionLabel,
}) async {
  await tester.tap(find.text('New Record'));
  await _waitFor(tester, find.text('Create Job Opening'));
  final fields = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.byType(TextFormField),
  );
  await tester.enterText(fields.at(0), openingCode);
  await tester.enterText(fields.at(1), openingTitle);

  final dropdowns = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.byType(DropdownButtonFormField<String>),
  );
  await tester.tap(dropdowns.first);
  await tester.pumpAndSettle();
  if (excludedRequisitionLabel != null) {
    expect(find.text(excludedRequisitionLabel), findsNothing);
  }
  final requisitionOption = find.text('$requisitionTitle — $requisitionNo');
  expect(requisitionOption, findsOneWidget);
  await tester.tap(requisitionOption);
  await tester.pumpAndSettle();

  final saveButton = find.descendant(
    of: find.byType(AlertDialog),
    matching: find.text('Save'),
  );
  await tester.ensureVisible(saveButton);
  await tester.tap(saveButton);
  await _waitForGone(tester, find.text('Create Job Opening'));
  await _waitFor(tester, find.textContaining(openingCode));
}

Future<void> _switchSection(WidgetTester tester, String label) async {
  await tester.tap(find.text(label));
  final service = GetIt.instance<HrService>();
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
    if (!service.loading) {
      if (service.error != null) {
        fail('Recruitment section failed to load: ${service.error}');
      }
      return;
    }
  }
  fail('Timed out waiting for recruitment section "$label" to load.');
}

Finder _cardContaining(Finder content) =>
    find.ancestor(of: content, matching: find.byType(Card)).first;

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

      await _selectTestContext();
      await _configureNoApprovalWorkflow();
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

      final requisitionCard = _cardContaining(
        find.textContaining(_requisitionNo),
      );
      final submitRequisition = find.descendant(
        of: requisitionCard,
        matching: find.byTooltip('Submit requisition for approval'),
      );
      await _waitFor(tester, submitRequisition);
      await tester.tap(submitRequisition);
      await _waitFor(tester, find.text('Requisition submitted for approval'));
      await _waitFor(
        tester,
        find.descendant(of: requisitionCard, matching: find.text('APPROVED')),
      );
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
      expect(draftRequisition['status'], equals('DRAFT'));

      await _switchSection(tester, 'Job Openings');
      await _createJobOpening(
        tester,
        openingCode: _openingCode,
        openingTitle: 'Recruitment acceptance role',
        requisitionNo: _requisitionNo,
        requisitionTitle: 'Recruitment acceptance role',
        excludedRequisitionLabel:
            'Unapproved recruitment acceptance role — $_draftRequisitionNo',
      );
      final opening = hrService.data['jobOpenings']!.singleWhere(
        (row) => row['opening_code'] == _openingCode,
      );
      expect(opening['requisition_id'], equals(requisitionId));
      expect(opening['status'], equals('DRAFT'));
      final openingId = opening['id'].toString();
      final openingCard = _cardContaining(
        find.textContaining(opening['opening_code'].toString()),
      );

      await _switchSection(tester, 'Candidates');
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Add Candidate'));
      var fields = find.descendant(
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
      await _waitFor(
        tester,
        find.textContaining('Recruitment Browser Candidate'),
      );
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
      await _waitFor(
        tester,
        find.textContaining('Unrelated Browser Candidate'),
      );
      final unrelatedCandidate = hrService.data['candidates']!.singleWhere(
        (row) => row['candidate_no'] == _unrelatedCandidateNo,
      );
      final unrelatedCandidateId = unrelatedCandidate['id'].toString();

      await _switchSection(tester, 'Applications');
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Application'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), candidateId);
      await tester.enterText(fields.at(1), openingId);
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Save'),
        ),
      );
      await _waitFor(
        tester,
        find.text(
          'Applications require an approved job opening and requisition.',
        ),
      );
      await hrService.load('applications');
      expect(
        hrService.data['applications']!.where(
          (row) =>
              row['candidate_id'] == candidateId &&
              row['requisition_id'] == requisitionId,
        ),
        isEmpty,
      );

      await _switchSection(tester, 'Job Openings');
      await tester.tap(
        find.descendant(
          of: openingCard,
          matching: find.byTooltip('Submit job opening for approval'),
        ),
      );
      await _waitFor(tester, find.text('Job opening submitted for approval'));
      await _waitFor(
        tester,
        find.descendant(of: openingCard, matching: find.text('APPROVED')),
      );

      await tester.tap(
        find.descendant(
          of: openingCard,
          matching: find.byTooltip('Update application availability'),
        ),
      );
      await _waitFor(tester, find.text('Update Job Opening Availability'));
      final availabilityDropdowns = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(DropdownButtonFormField<String>),
      );
      for (var index = 0; index < 3; index++) {
        await tester.tap(availabilityDropdowns.at(index));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Yes').last);
        await tester.pumpAndSettle();
      }
      final availabilitySaveButton = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Save'),
      );
      await tester.ensureVisible(availabilitySaveButton);
      await tester.tap(availabilitySaveButton);
      await _waitForGone(tester, find.text('Update Job Opening Availability'));
      await _waitFor(
        tester,
        find.descendant(
          of: openingCard,
          matching: find.textContaining('Accepting: Yes'),
        ),
      );
      final availableOpening = hrService.data['jobOpenings']!.singleWhere(
        (row) => row['opening_code'] == _openingCode,
      );
      expect(availableOpening['is_published'], isTrue);
      expect(availableOpening['is_active'], isTrue);
      expect(availableOpening['accepting_applications'], isTrue);

      await _switchSection(tester, 'Applications');
      await tester.tap(find.text('New Record'));
      await _waitFor(tester, find.text('Create Application'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      await tester.enterText(fields.at(0), candidateId);
      await tester.enterText(fields.at(1), openingId);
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
      await tester.enterText(fields.at(1), openingId);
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
      expect(
        hrService.data['candidateScreenings']!.where(
          (row) => row['application_id'] == applicationId,
        ),
        isEmpty,
      );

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
      final screening = hrService.data['candidateScreenings']!.singleWhere(
        (row) => row['application_id'] == applicationId,
      );
      expect(screening['candidate_id'], equals(candidateId));
      expect(screening['application_id'], equals(applicationId));
      expect(
        screening['screening_date'].toString().substring(0, 10),
        equals(screeningDate),
      );
      expect(screening['status'], equals('PENDING'));
      expect(screening['notes'], equals(_screeningNotes));

      await _switchSection(tester, 'Interviews');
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
      expect(
        hrService.data['interviewEvaluations']!.where(
          (row) => row['interview_id'] == interviewId,
        ),
        isEmpty,
      );
      final interviewCard = _cardContaining(
        find.text('Application: $applicationId'),
      );
      final evaluateInterview = find.descendant(
        of: interviewCard,
        matching: find.text('Evaluate'),
      );
      await _waitFor(tester, evaluateInterview);
      await tester.tap(evaluateInterview);
      await _waitFor(tester, find.text('Record Interview Evaluation'));
      fields = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextFormField),
      );
      final saveEvaluation = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(FilledButton, 'Save'),
      );
      await tester.enterText(fields.at(0), 'NaN');
      await tester.ensureVisible(saveEvaluation);
      await tester.tap(saveEvaluation);
      await _waitFor(tester, find.text('Score must be a valid number.'));
      expect(
        hrService.data['interviewEvaluations']!.where(
          (row) => row['interview_id'] == interviewId,
        ),
        isEmpty,
      );

      await tester.ensureVisible(fields.at(0));
      await tester.tap(fields.at(0));
      await tester.enterText(fields.at(0), '7.50');
      expect(
        tester.widget<TextFormField>(fields.at(0)).controller?.text,
        '7.50',
      );
      await tester.ensureVisible(fields.at(2));
      await tester.tap(fields.at(2));
      await tester.enterText(fields.at(2), _evaluationNotes);
      expect(
        tester.widget<TextFormField>(fields.at(2)).controller?.text,
        _evaluationNotes,
      );
      await tester.ensureVisible(saveEvaluation);
      await tester.tap(saveEvaluation);
      await tester.pumpAndSettle();
      expect(
        find.text('Record Interview Evaluation'),
        findsNothing,
        reason: 'A valid score should submit and close the evaluation form.',
      );
      await _waitFor(tester, find.text('Interview evaluation recorded'));
      await hrService.load('interviewEvaluations');
      final evaluation = hrService.data['interviewEvaluations']!.singleWhere(
        (row) => row['interview_id'] == interviewId,
      );
      expect(evaluation['interview_id'], equals(interviewId));
      expect(double.parse(evaluation['score'].toString()), equals(7.5));
      expect(evaluation['recommendation'], equals('HIRE'));
      expect(evaluation['notes'], equals(_evaluationNotes));

      await hrService.load('interviewEvaluations');
      expect(
        hrService.data['interviewEvaluations']!.where(
          (row) => row['interview_id'] == interviewId,
        ),
        hasLength(1),
      );

      await _switchSection(tester, 'Job Offers');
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
      final offerCard = _cardContaining(find.textContaining(_offerNo));
      final acceptOffer = find.descendant(
        of: offerCard,
        matching: find.text('Accept'),
      );
      final convertToEmployee = find.descendant(
        of: offerCard,
        matching: find.text('Convert to Employee'),
      );
      expect(acceptOffer, findsOneWidget);
      expect(convertToEmployee, findsNothing);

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

      await tester.tap(acceptOffer);
      await _waitFor(tester, find.text('Offer accepted'));
      await _waitFor(tester, convertToEmployee);
      expect(
        hrService.data['jobOffers']!.singleWhere(
          (row) => row['id'] == offerId,
        )['status'],
        equals('ACCEPTED'),
      );
      await tester.ensureVisible(convertToEmployee);
      await tester.tap(convertToEmployee);
      await _waitFor(
        tester,
        find.text('Candidate converted to employee and onboarding created'),
      );

      final hiredApplication = hrService.data['applications']!.singleWhere(
        (row) => row['id'] == applicationId,
      );
      final employeeId = hiredApplication['hired_employee_id'].toString();
      final employee = hrService.employees.singleWhere(
        (row) => row['id'] == employeeId,
      );
      expect(employee['employment_status'], equals('ACTIVE'));
      expect(employee['branch_id'], equals(_branchId));
      expect(
        employee['joining_date'].toString().substring(0, 10),
        equals(_offerJoiningDate),
      );
      expect(employee['user_id'], isNull);

      expect(hiredApplication['status'], equals('HIRED'));
      expect(hiredApplication['hired_employee_id'], equals(employeeId));

      await hrService.load('onboarding', employeeId: employeeId);
      final onboardingRecords = () => hrService.data['onboarding']!
          .where((row) => row['employee_id'] == employeeId)
          .toList();
      expect(onboardingRecords(), hasLength(1));
      expect(onboardingRecords().single['status'], equals('OPEN'));
      await hrService.load('employmentHistory', employeeId: employeeId);
      expect(
        hrService.data['employmentHistory']!.map((row) => row['action']),
        contains('JOIN'),
      );

      await tester.tap(convertToEmployee);
      await _waitFor(
        tester,
        find.text('Candidate is already converted to an employee.'),
      );
      await hrService.load('employees');
      expect(
        hrService.employees.where((row) => row['id'] == employeeId).length,
        1,
      );
      await hrService.load('onboarding', employeeId: employeeId);
      expect(onboardingRecords(), hasLength(1));
      expect(tester.takeException(), isNull);
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );
}
