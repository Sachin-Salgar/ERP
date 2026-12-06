import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get_it/get_it.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/auth/authz_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';
import 'package:new_erp_final_frontend/modules/hr/employee_detail_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/employee_self_service_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_payroll_view.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_recruitment_view.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_employees_org_view.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_manager_employees_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_widgets.dart';
import 'package:new_erp_final_frontend/routing/route_config.dart';
import 'package:new_erp_final_frontend/routing/route_state.dart';
import 'package:new_erp_final_frontend/themes/app_theme.dart';
import 'package:new_erp_final_frontend/widgets/app_shell.dart';

class _MemorySecureStorage implements SecureStorageLike {
  final Map<String, String> values = {};

  @override
  Future<String?> read({required String key}) async => values[key];

  @override
  Future<void> write({required String key, required String value}) async =>
      values[key] = value;

  @override
  Future<void> delete({required String key}) async => values.remove(key);
}

Future<void> _registerHr({
  required MockClient client,
  List<String> permissions = const [
    'hr.employee.read',
    'hr.employee.create',
    'hr.employee.update',
    'hr.employee.grant_access',
    'hr.department.read',
    'hr.attendance.read',
    'hr.attendance.create',
    'hr.attendance.update',
    'hr.leave_request.read',
    'hr.leave_request.create',
    'hr.leave_request.update',
    'hr.leave_cancellation.create',
    'hr.recruitment_requisition.read',
    'hr.job_offer.update',
    'hr.onboarding.create',
    'hr.payroll_run.read',
    'hr.payroll.calculate',
    'hr.payroll.close',
    'hr.compliance.update',
  ],
}) async {
  const baseUrl = 'http://example.com';
  final api = ApiClient(baseUrl: baseUrl, httpClient: client);
  final authz = AuthZService();
  final storage = _MemorySecureStorage()
    ..values.addAll({
      'session_api_origin': baseUrl,
      'tenant_id': 'tenant-1',
      'context_type': 'tenant',
    });
  final auth = AuthService(
    secureStorage: storage,
    apiClientFactory: (_) => api,
    authzService: authz,
  );
  await auth.init(baseUrl);
  await authz.loadPermissions(
    ApiClient(
      baseUrl: 'http://example.com',
      httpClient: MockClient(
        (_) async => http.Response(
          jsonEncode({'success': true, 'permissions': permissions}),
          200,
        ),
      ),
    ),
    'user-1',
  );
  GetIt.instance
    ..registerSingleton<ApiClient>(api)
    ..registerSingleton<AuthZService>(authz)
    ..registerSingleton<AuthService>(auth)
    ..registerSingleton<HrService>(HrService(apiClient: api, auth: auth));
}

void main() {
  setUp(() => GetIt.instance.reset());
  tearDown(() => GetIt.instance.reset());

  testWidgets('numeric form fields reject invalid values without coercion', (
    tester,
  ) async {
    Map<String, String>? result;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                result = await showHrFormDialog(
                  context,
                  title: 'Numeric Entry',
                  fields: const [
                    HrFieldSpec(
                      key: 'amount',
                      label: 'Amount',
                      required: true,
                      numberKind: HrNumberFieldKind.decimal,
                    ),
                    HrFieldSpec(
                      key: 'count',
                      label: 'Count',
                      required: true,
                      numberKind: HrNumberFieldKind.integer,
                    ),
                  ],
                );
              },
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'not-a-number');
    await tester.enterText(fields.at(1), '1.5');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(find.text('Amount must be a valid number.'), findsOneWidget);
    expect(find.text('Count must be a whole number.'), findsOneWidget);
    expect(result, isNull);

    await tester.enterText(fields.at(0), '12.5');
    await tester.enterText(fields.at(1), '2');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(result, {'amount': '12.5', 'count': '2'});
  });

  testWidgets('optional dropdown supports an empty-valued custom option', (
    tester,
  ) async {
    Map<String, String>? result;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                result = await showHrFormDialog(
                  context,
                  title: 'Leave Type',
                  fields: const [
                    HrFieldSpec(
                      key: 'standard_code',
                      label: 'Standard Leave Type',
                      options: [
                        HrSelectOption(value: '', label: 'Custom leave type'),
                        HrSelectOption(value: 'ANNUAL', label: 'Annual leave'),
                      ],
                    ),
                  ],
                );
              },
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Custom leave type'), findsOneWidget);

    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Annual leave').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(result, {'standard_code': 'ANNUAL'});
  });

  testWidgets('renders HR records when the asynchronous load completes', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      client: MockClient(
        (_) async => http.Response(
          jsonEncode({
            'items': [
              {
                'id': 'employee-1',
                'employee_no': 'EMP-001',
                'first_name': 'Alice',
                'last_name': 'Walker',
                'employment_status': 'ACTIVE',
                'joining_date': '2026-04-01',
              },
            ],
            'total': 1,
          }),
          200,
        ),
      ),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pumpAndSettle();

    expect(GetIt.instance<HrService>().data['employees'], hasLength(1));
    expect(find.textContaining('EMP-001'), findsOneWidget);
    expect(find.text('Add Employee'), findsOneWidget);
  });

  testWidgets('renders the authorized employee reporting hierarchy', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      client: MockClient(
        (_) async => http.Response(
          jsonEncode({
            'items': [
              {
                'id': 'manager',
                'employee_no': 'EMP-M',
                'first_name': 'Morgan',
                'last_name': 'Manager',
                'employment_status': 'ACTIVE',
                'manager_employee_id': null,
              },
              {
                'id': 'direct-report',
                'employee_no': 'EMP-A',
                'first_name': 'Alex',
                'last_name': 'Direct',
                'employment_status': 'ACTIVE',
                'manager_employee_id': 'manager',
              },
              {
                'id': 'indirect-report',
                'employee_no': 'EMP-B',
                'first_name': 'Blair',
                'last_name': 'Indirect',
                'employment_status': 'ACTIVE',
                'manager_employee_id': 'direct-report',
              },
            ],
            'total': 3,
          }),
          200,
        ),
      ),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Organization chart'));
    await tester.pumpAndSettle();

    expect(find.text('Current branch reporting structure'), findsOneWidget);
    expect(find.text('EMP-M — Morgan Manager'), findsOneWidget);
    expect(find.text('EMP-A — Alex Direct'), findsOneWidget);
    expect(find.text('Manager: Morgan Manager'), findsOneWidget);
    expect(find.text('EMP-B — Blair Indirect'), findsOneWidget);
    expect(find.text('Manager: Alex Direct'), findsOneWidget);

    expect(
      tester
          .widget<Padding>(
            find.byKey(const ValueKey('hr-org-chart-indent-direct-report')),
          )
          .padding,
      const EdgeInsets.only(left: 24),
    );
  });

  testWidgets('renders department hierarchy and submits a selected parent', (
    tester,
  ) async {
    final requests = <http.Request>[];
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const [
        'hr.department.read',
        'hr.department.create',
        'hr.department.update',
        'hr.department.delete',
      ],
      client: MockClient((request) async {
        requests.add(request);
        return http.Response(
          jsonEncode({
            'items': [
              {
                'id': 'department-root',
                'code': 'ROOT',
                'name': 'Operations',
                'status': 'ACTIVE',
                'parent_id': null,
              },
              {
                'id': 'department-child',
                'code': 'CHILD',
                'name': 'Fulfillment',
                'status': 'ACTIVE',
                'parent_id': 'department-root',
              },
            ],
            'total': 2,
          }),
          200,
        );
      }),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Organization'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Departments hierarchy'));
    await tester.pumpAndSettle();

    expect(find.text('ROOT — Operations'), findsOneWidget);
    expect(find.text('CHILD — Fulfillment'), findsOneWidget);
    expect(
      tester
          .widget<Padding>(
            find.byKey(const ValueKey('hr-org-node-indent-department-child')),
          )
          .padding,
      const EdgeInsets.only(left: 24),
    );

    await tester.enterText(
      find.byKey(const ValueKey('hr-org-search')),
      'Operations',
    );
    await tester.tap(find.byTooltip('Search organization records'));
    await tester.pumpAndSettle();
    expect(requests.last.url.queryParameters['search'], 'Operations');

    await tester.tap(find.text('Flat list'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Actions for Departments record').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit'));
    await tester.pumpAndSettle();
    expect(find.text('Edit departments Record'), findsOneWidget);
    await tester.enterText(find.byType(TextFormField).at(1), 'Operations West');
    await tester.tap(find.text('Update'));
    await tester.pumpAndSettle();
    expect(
      requests.any(
        (request) =>
            request.method == 'PATCH' &&
            request.url.path == '/api/v1/hr/departments/department-root',
      ),
      isTrue,
    );

    await tester.tap(find.byTooltip('Actions for Departments record').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Deactivate'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm deactivation'));
    await tester.pumpAndSettle();
    expect(
      requests.any(
        (request) =>
            request.method == 'DELETE' &&
            request.url.path == '/api/v1/hr/departments/department-root',
      ),
      isTrue,
    );

    await tester.tap(find.text('New Departments'));
    await tester.pumpAndSettle();
    expect(find.text('Parent Department'), findsOneWidget);
    await tester.tap(find.text('None').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Operations — ROOT').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).at(0), 'NEW');
    await tester.enterText(find.byType(TextFormField).at(1), 'New Department');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    final createRequest = requests.firstWhere(
      (request) =>
          request.method == 'POST' &&
          request.url.path == '/api/v1/hr/departments',
    );
    expect(jsonDecode(createRequest.body)['parent_id'], 'department-root');
  });

  testWidgets('department records fit in a compact HR workspace', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final departments = <Map<String, dynamic>>[];
    var departmentId = 0;
    await _registerHr(
      permissions: const [
        'hr.employee.read',
        'hr.department.read',
        'hr.department.create',
        'hr.department.update',
        'hr.department.delete',
        'hr.position.read',
        'hr.division.read',
        'hr.section.read',
        'hr.team.read',
        'hr.business_unit.read',
        'hr.grade.read',
        'hr.headcount_plan.read',
      ],
      client: MockClient((request) async {
        if (request.method == 'POST' &&
            request.url.path == '/api/v1/hr/departments') {
          final record = <String, dynamic>{
            'id': 'department-${++departmentId}',
            ...jsonDecode(request.body) as Map<String, dynamic>,
            'status': 'ACTIVE',
          };
          departments.add(record);
          return http.Response(jsonEncode({'record': record}), 201);
        }
        return http.Response(
          jsonEncode({'items': departments, 'total': departments.length}),
          200,
        );
      }),
    );

    final previousRoute = AppRouteState.currentRoute.value;
    AppRouteState.currentRoute.value = '/hr';
    addTearDown(() => AppRouteState.currentRoute.value = previousRoute);

    for (final size in [
      const Size(400, 1600),
      const Size(800, 1600),
      const Size(849, 1600),
      const Size(850, 1600),
      const Size(1024, 1600),
      const Size(1099, 1600),
      const Size(1100, 1600),
      const Size(1280, 1600),
    ]) {
      departments.clear();
      departmentId = 0;
      tester.view.physicalSize = size;
      final navigatorKey = GlobalKey<NavigatorState>();
      final rootNavigatorKey = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: AppShell(
            child: const HrScreen(
              initialSection: HrWorkspaceSection.organization,
            ),
            navigatorKey: navigatorKey,
            rootNavigatorKey: rootNavigatorKey,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('New Departments'), findsOneWidget);
      for (final entry in [
        ('HR-E2E-LIFECYCLE-DEPT-A-TEST', 'HR E2E Lifecycle Source TEST'),
        ('HR-E2E-LIFECYCLE-DEPT-B-TEST', 'HR E2E Lifecycle Target TEST'),
      ]) {
        final createButton = find.text('New Departments');
        await tester.ensureVisible(createButton);
        await tester.tap(createButton);
        await tester.pumpAndSettle();
        final fields = find.descendant(
          of: find.byType(AlertDialog),
          matching: find.byType(TextFormField),
        );
        await tester.ensureVisible(fields.at(0));
        await tester.enterText(fields.at(0), entry.$1);
        await tester.ensureVisible(fields.at(1));
        await tester.enterText(fields.at(1), entry.$2);
        await tester.tap(
          find.descendant(
            of: find.byType(AlertDialog),
            matching: find.text('Save'),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Organization record created'), findsOneWidget);
        expect(find.text(entry.$2), findsOneWidget);
        expect(
          tester.takeException(),
          isNull,
          reason: 'Department creation overflow for ${entry.$2} at $size',
        );
      }
      expect(GetIt.instance<HrService>().data['departments'], hasLength(2));
    }
  });

  testWidgets('does not request organization records without read access', (
    tester,
  ) async {
    final requests = <http.Request>[];
    await _registerHr(
      permissions: const [],
      client: MockClient((request) async {
        requests.add(request);
        return http.Response('{}', 403);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: HrEmployeesOrgView(
          service: GetIt.instance<HrService>(),
          auth: GetIt.instance<AuthService>(),
          showOrganization: true,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.text('No organization resources are available.'),
      findsOneWidget,
    );
    expect(requests, isEmpty);
  });

  testWidgets('ESS loads own profile and submits requests through ESS APIs', (
    tester,
  ) async {
    final requests = <http.Request>[];
    final createRequestCompleter = Completer<http.Response>();
    await _registerHr(
      permissions: const [
        'ess.profile.read',
        'ess.leave.read',
        'ess.attendance.read',
        'ess.employee_request.create',
        'ess.employee_request.submit',
      ],
      client: MockClient((request) async {
        requests.add(request);
        if (request.method == 'GET' && request.url.path == '/api/v1/ess/me') {
          return http.Response(
            jsonEncode({
              'employee': {
                'first_name': 'Alice',
                'last_name': 'Walker',
                'employee_no': 'EMP-001',
                'employment_status': 'ACTIVE',
                'employment_type': 'FULL_TIME',
                'joining_date': '2020-04-01',
                'date_of_birth': '1990-02-03',
                'branch_name': 'North',
                'department_name': 'Operations',
                'designation': 'Analyst',
                'reporting_manager': 'Morgan Lee',
              },
              'leaveBalances': [
                {'name': 'Annual', 'year': 2026, 'opening': 10},
              ],
              'leaveHistory': [
                {
                  'start_date': '2026-03-16',
                  'end_date': '2026-03-17',
                  'days': 2,
                  'status': 'APPROVED',
                },
              ],
              'shifts': [
                {
                  'name': 'Night Shift',
                  'start_time': '22:00:00',
                  'end_time': '06:00:00',
                  'cross_midnight': true,
                  'effective_from': '2026-01-01',
                  'effective_to': null,
                },
              ],
              'payslips': [
                {
                  'document_version': 1,
                  'created_at': '2026-01-31',
                  'display_metadata': {
                    'description': 'Original released details',
                  },
                  'gross': 5000,
                  'net': 4800,
                },
              ],
            }),
            200,
          );
        }
        if (request.method == 'POST' &&
            request.url.path == '/api/v1/ess/me/requests') {
          return createRequestCompleter.future;
        }
        if (request.method == 'POST' &&
            request.url.path == '/api/v1/ess/me/requests/request-1/submit') {
          return http.Response(jsonEncode({'success': true}), 200);
        }
        return http.Response(jsonEncode({'success': true}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(home: Scaffold(body: EmployeeSelfServiceScreen())),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Released payslips (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Employee Self-Service'), findsOneWidget);
    expect(find.text('Alice Walker'), findsOneWidget);
    expect(find.text('Employee number: EMP-001'), findsOneWidget);
    expect(find.text('Designation: Analyst'), findsOneWidget);
    expect(find.text('Reporting manager: Morgan Lee'), findsOneWidget);
    expect(find.text('Employment type: FULL_TIME'), findsOneWidget);
    expect(find.text('Joining date: 2020-04-01'), findsOneWidget);
    expect(find.text('Date of birth: 1990-02-03'), findsOneWidget);
    expect(find.text('Payslip version 1 · 2026-01-31'), findsOneWidget);
    expect(find.textContaining('Original released details'), findsOneWidget);
    expect(find.text('My leave requests (1)'), findsOneWidget);
    await tester.ensureVisible(find.text('My leave requests (1)'));
    await tester.tap(find.text('My leave requests (1)'));
    await tester.pumpAndSettle();
    expect(find.text('2026-03-16 – 2026-03-17'), findsOneWidget);
    expect(find.text('APPROVED · 2 days'), findsOneWidget);
    expect(find.text('Assigned shifts (1)'), findsOneWidget);
    await tester.ensureVisible(find.text('Assigned shifts (1)'));
    await tester.tap(find.text('Assigned shifts (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Night Shift'), findsOneWidget);
    expect(
      find.text(
        '22:00:00–06:00:00 · Overnight · Effective 2026-01-01 · Until not set',
      ),
      findsOneWidget,
    );
    expect(find.text('Submit Self-Service Request'), findsOneWidget);

    await tester.tap(find.text('Submit Self-Service Request'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).at(1), 'Update address');
    await tester.tap(find.text('Save'));
    await tester.pump();

    expect(find.text('Submitting request...'), findsOneWidget);
    final submittingButton = tester.widget<FilledButton>(
      find.ancestor(
        of: find.text('Submitting request...'),
        matching: find.byType(FilledButton),
      ),
    );
    expect(submittingButton.onPressed, isNull);

    createRequestCompleter.complete(
      http.Response(
        jsonEncode({
          'request': {'id': 'request-1'},
        }),
        200,
      ),
    );
    await tester.pumpAndSettle();

    final createRequest = requests.firstWhere(
      (request) => request.url.path == '/api/v1/ess/me/requests',
    );
    expect(jsonDecode(createRequest.body), {
      'requestType': 'PROFILE_UPDATE',
      'payload': {'notes': 'Update address'},
    });
    expect(
      requests.any(
        (request) =>
            request.url.path == '/api/v1/ess/me/requests/request-1/submit',
      ),
      isTrue,
    );
  });

  testWidgets(
    'payslip correction UI creates a display version and gates release',
    (tester) async {
      const payslipId = 'payslip-1';
      var correctionCreated = false;
      Map<String, dynamic>? correctionRequest;
      String? releasePath;
      await _registerHr(
        permissions: const [
          'hr.payslip.read',
          'hr.payslip.update',
          'hr.payroll.payslip.release',
        ],
        client: MockClient((request) async {
          if (request.method == 'GET' &&
              request.url.path == '/api/v1/hr/payslips') {
            return http.Response(
              jsonEncode({
                'items': [
                  {
                    'id': payslipId,
                    'employee_id': 'employee-1',
                    'status': 'RELEASED',
                    'gross': 5000,
                    'deductions': 200,
                    'net': 4800,
                  },
                ],
                'total': 1,
              }),
              200,
            );
          }
          if (request.method == 'GET' &&
              request.url.path == '/api/v1/hr/payslips/$payslipId/versions') {
            return http.Response(
              jsonEncode({
                'activeDocumentVersion': 1,
                'versions': [
                  {'documentVersion': 1, 'status': 'RELEASED'},
                  if (correctionCreated)
                    {
                      'documentVersion': 2,
                      'previousDocumentVersion': 1,
                      'reason': 'Correct display description',
                      'displayMetadata': {'description': 'Updated description'},
                      'status': 'PENDING_RELEASE',
                    },
                ],
                'releaseHistory': [],
              }),
              200,
            );
          }
          if (request.method == 'POST' &&
              request.url.path ==
                  '/api/v1/hr/payslips/$payslipId/corrections') {
            correctionRequest =
                jsonDecode(request.body) as Map<String, dynamic>;
            correctionCreated = true;
            return http.Response(
              jsonEncode({
                'correction': {
                  'documentVersion': 2,
                  'status': 'PENDING_RELEASE',
                },
              }),
              200,
            );
          }
          if (request.method == 'POST' &&
              request.url.path ==
                  '/api/v1/hr/payslips/$payslipId/versions/2/release') {
            releasePath = request.url.path;
            return http.Response(
              jsonEncode({
                'payslip': {
                  'documentVersion': 2,
                  'status': 'PENDING_RELEASE',
                  'releaseStatus': 'PENDING_APPROVAL',
                },
              }),
              200,
            );
          }
          return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
        }),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: HrPayrollView(
              service: GetIt.instance<HrService>(),
              auth: GetIt.instance<AuthService>(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Payslips'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Versions & Corrections'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Create display correction'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextFormField).at(0),
        'Correct display description',
      );
      await tester.enterText(
        find.byType(TextFormField).at(4),
        'Updated description',
      );
      await tester.tap(find.text('Create correction'));
      await tester.pumpAndSettle();

      expect(correctionRequest, isNotNull);
      expect(correctionRequest!['expectedDocumentVersion'], 1);
      expect(correctionRequest!['reason'], 'Correct display description');
      expect(correctionRequest!['changes'], {
        'description': 'Updated description',
      });
      expect(correctionRequest!.containsKey('gross'), isFalse);
      expect(correctionRequest!['idempotencyKey'], isA<String>());
      expect(find.text('PENDING_RELEASE'), findsOneWidget);

      await tester.tap(find.text('Release v2'));
      await tester.pumpAndSettle();
      expect(find.text('Release payslip version 2?'), findsOneWidget);
      await tester.tap(find.text('Release'));
      await tester.pumpAndSettle();

      expect(releasePath, '/api/v1/hr/payslips/$payslipId/versions/2/release');
      expect(find.text('PENDING_RELEASE'), findsOneWidget);
    },
  );

  testWidgets('renders loading, empty, and error states', (tester) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final firstCompleter = Completer<http.Response>();
    var call = 0;
    await _registerHr(
      client: MockClient((_) async {
        call++;
        if (call == 1) return firstCompleter.future;
        return http.Response(jsonEncode({'message': 'Database offline'}), 500);
      }),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pump();
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    firstCompleter.complete(
      http.Response(jsonEncode({'items': [], 'total': 0}), 200),
    );
    await tester.pumpAndSettle();
    expect(find.text('No employees found in this branch.'), findsOneWidget);

    await tester.tap(find.byTooltip('Refresh employees'));
    await tester.pumpAndSettle();
    expect(find.text('Database offline'), findsOneWidget);
  });

  testWidgets('enforces permission restrictions on workspace and actions', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const ['hr.employee.read'],
      client: MockClient(
        (_) async => http.Response(jsonEncode({'items': [], 'total': 0}), 200),
      ),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Add Employee'), findsNothing);

    await tester.tap(find.text('Payroll'));
    await tester.pumpAndSettle();
    expect(find.textContaining('hr.payroll_run.read'), findsOneWidget);
  });

  testWidgets('hides payroll approval submission without update permission', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const ['hr.payroll_run.read', 'hr.payroll.calculate'],
      client: MockClient(
        (_) async => http.Response(
          jsonEncode({
            'items': [
              {'id': 'payroll-run-1', 'status': 'CALCULATED'},
            ],
            'total': 1,
          }),
          200,
        ),
      ),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.payroll),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Payroll Run payroll-run-1'), findsOneWidget);
    expect(find.text('Submit Approval'), findsNothing);
    expect(find.text('New Entry'), findsNothing);
  });

  testWidgets(
    'hides attendance create and approval actions without permission',
    (tester) async {
      tester.view.physicalSize = const Size(1280, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await _registerHr(
        permissions: const [
          'hr.attendance.read',
          'hr.attendance_correction.read',
        ],
        client: MockClient((request) async {
          final items = request.url.path.endsWith('/attendanceCorrections')
              ? [
                  {'id': 'correction-1', 'status': 'DRAFT'},
                ]
              : <Map<String, dynamic>>[];
          return http.Response(
            jsonEncode({'items': items, 'total': items.length}),
            200,
          );
        }),
      );

      await tester.pumpWidget(
        const MaterialApp(
          home: HrScreen(initialSection: HrWorkspaceSection.attendance),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Corrections'));
      await tester.pumpAndSettle();

      expect(find.text('New Entry'), findsNothing);
      expect(find.text('Submit for approval'), findsNothing);
    },
  );

  testWidgets('shows attendance import row outcomes for the selected batch', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    http.Request? rowRequest;
    await _registerHr(
      permissions: const [
        'hr.attendance.read',
        'hr.attendance_import_batch.read',
        'hr.attendance_import_row.read',
      ],
      client: MockClient((request) async {
        if (request.url.path.endsWith('/attendanceImportBatches')) {
          return http.Response(
            jsonEncode({
              'items': [
                {
                  'id': 'batch-1',
                  'source': 'DEVICE',
                  'status': 'PREVIEW',
                  'row_count': 1,
                  'success_count': 0,
                  'error_count': 1,
                },
              ],
              'total': 1,
            }),
            200,
          );
        }
        if (request.url.path.endsWith('/attendanceImportRows')) {
          rowRequest = request;
          return http.Response(
            jsonEncode({
              'items': [
                {
                  'id': 'row-1',
                  'status': 'INVALID',
                  'error_message': 'Invalid attendance row',
                },
              ],
              'total': 1,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.attendance),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Import Batches'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('View rows'));
    await tester.pumpAndSettle();

    expect(rowRequest?.url.queryParameters['batchId'], 'batch-1');
    expect(find.text('Attendance import rows'), findsOneWidget);
    expect(find.text('INVALID'), findsOneWidget);
    expect(find.textContaining('Invalid attendance row'), findsOneWidget);
  });

  testWidgets('hides talent create action without resource permission', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const ['hr.employee.read'],
      client: MockClient(
        (_) async => http.Response(jsonEncode({'items': [], 'total': 0}), 200),
      ),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.talentCompliance),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('New Entry'), findsNothing);
  });

  testWidgets('loads scoped direct reports through the manager API', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    http.Request? managerRequest;
    await _registerHr(
      permissions: const ['hr.manager_employee.read'],
      client: MockClient((request) async {
        managerRequest = request;
        return http.Response(
          jsonEncode({
            'items': [
              {
                'id': 'employee-1',
                'employee_no': 'EMP-001',
                'first_name': 'Alice',
                'last_name': 'Walker',
                'employment_status': 'ACTIVE',
                'employment_type': 'PERMANENT',
                'joining_date': '2026-04-01',
                'work_email': 'alice@example.com',
              },
            ],
            'total': 1,
          }),
          200,
        );
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(home: HrManagerEmployeesScreen()),
    );
    await tester.pumpAndSettle();

    expect(managerRequest?.url.path, '/api/v1/hr/manager/employees');
    expect(managerRequest?.url.queryParameters['page_size'], '20');
    expect(find.text('Alice Walker'), findsOneWidget);
    expect(find.textContaining('EMP-001'), findsOneWidget);
    expect(find.textContaining('alice@example.com'), findsOneWidget);
  });

  testWidgets('does not render cached manager records while reloading', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final response = Completer<http.Response>();
    await _registerHr(
      permissions: const ['hr.manager_employee.read'],
      client: MockClient((_) => response.future),
    );
    GetIt.instance<HrService>()
      ..managerEmployees = [
        {
          'id': 'previous-employee',
          'employee_no': 'OLD-001',
          'first_name': 'Previous',
          'last_name': 'Tenant',
          'employment_status': 'ACTIVE',
        },
      ]
      ..managerEmployeeTotal = 1;

    await tester.pumpWidget(
      const MaterialApp(home: HrManagerEmployeesScreen()),
    );
    await tester.pump();

    expect(find.text('Previous Tenant'), findsNothing);
    expect(find.textContaining('OLD-001'), findsNothing);

    response.complete(
      http.Response(jsonEncode({'items': [], 'total': 0}), 200),
    );
    await tester.pumpAndSettle();
  });

  testWidgets('does not request direct reports without manager permission', (
    tester,
  ) async {
    await _registerHr(
      permissions: const ['ess.profile.read'],
      client: MockClient((_) async {
        fail('The manager endpoint must not be called without permission.');
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(home: HrManagerEmployeesScreen()),
    );
    await tester.pumpAndSettle();

    expect(
      find.text('You do not have permission to view direct reports.'),
      findsOneWidget,
    );
  });

  testWidgets('shows payroll salary-assignment validation failures', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      client: MockClient((request) async {
        if (request.method == 'POST') {
          return http.Response(
            jsonEncode({
              'error': {
                'code': 'VALIDATION_ERROR',
                'message': 'Payroll calculation blocked: each active employee must have exactly one salary assignment covering the entire payroll period. Review salary assignments for: EMP-001.',
              },
            }),
            400,
          );
        }
        return http.Response(
          jsonEncode({
            'items': [
              {'id': 'payroll-run-1', 'status': 'DRAFT'},
            ],
            'total': 1,
          }),
          200,
        );
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.payroll),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Calculate'));
    await tester.pumpAndSettle();

    expect(find.textContaining('Payroll calculation blocked:'), findsOneWidget);
    expect(find.text('Payroll calculated'), findsNothing);
  });

  testWidgets('hides requisition submission without update permission', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const ['hr.recruitment_requisition.read'],
      client: MockClient(
        (_) async => http.Response(
          jsonEncode({
            'items': [
              {'id': 'requisition-1', 'status': 'DRAFT'},
            ],
            'total': 1,
          }),
          200,
        ),
      ),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.recruitment),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byTooltip('Submit requisition for approval'), findsNothing);
    expect(find.text('New Record'), findsNothing);
  });

  testWidgets('shows recruitment create action with create permission', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const [
        'hr.recruitment_requisition.read',
        'hr.recruitment_requisition.create',
      ],
      client: MockClient(
        (_) async => http.Response(jsonEncode({'items': [], 'total': 0}), 200),
      ),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.recruitment),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('New Record'), findsOneWidget);
  });

  testWidgets('requisition creation selects readable department and position', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? createdBody;
    await _registerHr(
      permissions: const [
        'hr.recruitment_requisition.read',
        'hr.recruitment_requisition.create',
        'hr.department.read',
        'hr.position.read',
      ],
      client: MockClient((request) async {
        if (request.method == 'POST') {
          createdBody = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(
            jsonEncode({
              'record': {'id': 'requisition-new'},
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/departments') {
          return http.Response(
            jsonEncode({
              'items': [
                {'id': 'dept-1', 'name': 'Engineering', 'code': 'ENG'},
              ],
              'total': 1,
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/positions') {
          return http.Response(
            jsonEncode({
              'items': [
                {'id': 'position-1', 'title': 'Engineer', 'code': 'ENG-1'},
              ],
              'total': 1,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.recruitment),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('New Record'));
    await tester.pumpAndSettle();

    expect(find.text('Department'), findsOneWidget);
    expect(find.text('Position'), findsOneWidget);

    await tester.tap(find.byType(DropdownButtonFormField<String>).first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Engineering — ENG'));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(DropdownButtonFormField<String>).last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Engineer — ENG-1'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextFormField).at(0), 'REQ-001');
    await tester.enterText(find.byType(TextFormField).at(1), 'Engineer');
    await tester.ensureVisible(find.text('Save'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(createdBody?['department_id'], 'dept-1');
    expect(createdBody?['position_id'], 'position-1');
  });

  testWidgets('job opening creation selects only approved requisitions', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? createdBody;
    await _registerHr(
      permissions: const [
        'hr.job_opening.create',
        'hr.recruitment_requisition.read',
      ],
      client: MockClient((request) async {
        if (request.method == 'POST' &&
            request.url.path.endsWith('/jobOpenings')) {
          createdBody = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(
            jsonEncode({
              'record': {'id': 'opening-new'},
            }),
            201,
          );
        }
        if (request.url.path.endsWith('/requisitions')) {
          return http.Response(
            jsonEncode({
              'items': [
                {
                  'id': 'requisition-draft',
                  'requisition_no': 'REQ-DRAFT',
                  'title': 'Draft requisition',
                  'status': 'DRAFT',
                },
                {
                  'id': 'requisition-approved',
                  'requisition_no': 'REQ-APPROVED',
                  'title': 'Approved requisition',
                  'status': 'APPROVED',
                },
              ],
              'total': 2,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.recruitment),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Job Openings'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New Record'));
    await tester.pumpAndSettle();

    await tester.tap(find.byType(DropdownButtonFormField<String>).first);
    await tester.pumpAndSettle();
    expect(find.text('Approved requisition — REQ-APPROVED'), findsOneWidget);
    expect(find.text('Draft requisition — REQ-DRAFT'), findsNothing);
    await tester.tap(find.text('Approved requisition — REQ-APPROVED'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).at(0), 'OPEN-001');
    await tester.enterText(find.byType(TextFormField).at(1), 'QA Engineer');
    await tester.enterText(
      find.byType(TextFormField).at(2),
      'Build quality automation.',
    );
    await tester.ensureVisible(find.text('Save'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(createdBody?['requisition_id'], 'requisition-approved');
    expect(createdBody?['description'], 'Build quality automation.');
  });

  testWidgets('candidate search and edit use permission-gated profile fields', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? updatedBody;
    String? candidateSearch;
    final candidate = <String, dynamic>{
      'id': 'candidate-1',
      'candidate_no': 'CAND-001',
      'name': 'Jane Candidate',
      'email': 'jane@example.com',
      'phone': '+1-555-0100',
      'source': 'Referral',
      'status': 'NEW',
    };
    await _registerHr(
      permissions: const [
        'hr.recruitment_requisition.read',
        'hr.candidate.read',
        'hr.candidate.update',
      ],
      client: MockClient((request) async {
        if (request.method == 'PATCH' &&
            request.url.path.endsWith('/candidates/candidate-1')) {
          updatedBody = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(jsonEncode({'record': candidate}), 200);
        }
        if (request.url.path.endsWith('/candidates')) {
          candidateSearch = request.url.queryParameters['search'];
          return http.Response(
            jsonEncode({
              'items': [candidate],
              'total': 1,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.recruitment),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Candidates'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('hr-candidate-search')),
      'Jane',
    );
    await tester.tap(find.text('Search'));
    await tester.pumpAndSettle();

    expect(candidateSearch, 'Jane');
    expect(find.textContaining('Jane Candidate'), findsOneWidget);
    expect(
      find.text(
        'Email: jane@example.com • Phone: +1-555-0100 • Source: Referral',
      ),
      findsOneWidget,
    );

    await tester.tap(find.byTooltip('Edit candidate profile'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).at(2), '+1-555-0111');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(updatedBody?['phone'], '+1-555-0111');
    expect(updatedBody?.containsKey('resume_document_id'), isFalse);
  });

  testWidgets('corrected interview score submits after validation failure', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? submittedEvaluation;
    var evaluationPosts = 0;
    final evaluation = <String, dynamic>{
      'id': 'evaluation-1',
      'interview_id': 'interview-1',
      'score': 7.5,
      'recommendation': 'HIRE',
      'notes': 'Suitable experience',
    };
    await _registerHr(
      permissions: const [
        'hr.interview_evaluation.create',
        'hr.interview.create',
      ],
      client: MockClient((request) async {
        if (request.url.path.endsWith('/interviews')) {
          return http.Response(
            jsonEncode({
              'items': [
                {
                  'id': 'interview-1',
                  'application_id': 'application-1',
                  'interview_type': 'TECHNICAL',
                  'scheduled_at': '2026-12-10T09:00:00Z',
                },
              ],
              'total': 1,
            }),
            200,
          );
        }
        if (request.url.path.endsWith('/interviewEvaluations') &&
            request.method == 'POST') {
          evaluationPosts++;
          submittedEvaluation =
              jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(jsonEncode({'record': evaluation}), 201);
        }
        if (request.url.path.endsWith('/interviewEvaluations')) {
          return http.Response(
            jsonEncode({
              'items': evaluationPosts == 0 ? [] : [evaluation],
              'total': evaluationPosts,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: HrRecruitmentView(
            service: GetIt.instance<HrService>(),
            auth: GetIt.instance<AuthService>(),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Interviews'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Evaluate'));
    await tester.pumpAndSettle();

    final fields = find.descendant(
      of: find.byType(AlertDialog),
      matching: find.byType(TextFormField),
    );
    final save = find.descendant(
      of: find.byType(AlertDialog),
      matching: find.widgetWithText(FilledButton, 'Save'),
    );
    await tester.enterText(fields.at(0), 'NaN');
    await tester.tap(save);
    await tester.pumpAndSettle();

    expect(find.text('Score must be a valid number.'), findsOneWidget);
    expect(evaluationPosts, 0);

    await tester.enterText(fields.at(0), '7.50');
    await tester.enterText(fields.at(2), 'Suitable experience');
    await tester.tap(save);
    await tester.pumpAndSettle();

    expect(evaluationPosts, 1);
    expect(submittedEvaluation, {
      'interview_id': 'interview-1',
      'score': 7.5,
      'recommendation': 'HIRE',
      'notes': 'Suitable experience',
    });
    expect(find.text('Interview evaluation recorded'), findsOneWidget);
  });

  testWidgets('shows missing recruitment Workflow configuration errors', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const [
        'hr.recruitment_requisition.read',
        'hr.recruitment_requisition.update',
      ],
      client: MockClient((request) async {
        if (request.method == 'POST') {
          return http.Response(
            jsonEncode({
              'error': {
                'code': 'VALIDATION_ERROR',
                'message': 'An active branch-specific Workflow configuration is required for this document.',
              },
            }),
            400,
          );
        }
        return http.Response(
          jsonEncode({
            'items': [
              {'id': 'requisition-1', 'status': 'DRAFT'},
            ],
            'total': 1,
          }),
          200,
        );
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.recruitment),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Submit requisition for approval'));
    await tester.pumpAndSettle();

    expect(
      find.textContaining('active branch-specific Workflow configuration'),
      findsOneWidget,
    );
    expect(find.text('Requisition submitted for approval'), findsNothing);
  });

  testWidgets('requires release permission for batch payslip release', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      permissions: const ['hr.payroll_run.read'],
      client: MockClient(
        (_) async => http.Response(
          jsonEncode({
            'items': [
              {'id': 'payroll-run-1', 'status': 'CLOSED'},
            ],
            'total': 1,
          }),
          200,
        ),
      ),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.payroll),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Release Branch Payslips'), findsNothing);
  });

  testWidgets('releases branch batch only after explicit confirmation', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    http.Request? releaseRequest;
    await _registerHr(
      permissions: const ['hr.payroll_run.read', 'hr.payroll.payslip.release'],
      client: MockClient((request) async {
        if (request.method == 'POST') {
          releaseRequest = request;
          return http.Response(
            jsonEncode({
              'payslips': [
                {
                  'id': 'payslip-1',
                  'status': 'FINALIZED',
                  'releaseStatus': 'PENDING_APPROVAL',
                },
              ],
            }),
            200,
          );
        }
        return http.Response(
          jsonEncode({
            'items': [
              {'id': 'payroll-run-1', 'status': 'CLOSED'},
            ],
            'total': 1,
          }),
          200,
        );
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: HrScreen(initialSection: HrWorkspaceSection.payroll),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Release Branch Payslips'), findsOneWidget);

    await tester.tap(find.text('Release Branch Payslips'));
    await tester.pumpAndSettle();
    expect(find.textContaining('all-or-nothing'), findsOneWidget);
    expect(releaseRequest, isNull);
    await tester.tap(find.text('Release'));
    await tester.pumpAndSettle();

    expect(
      releaseRequest?.url.path,
      '/api/v1/hr/payroll-runs/payroll-run-1/payslips/release',
    );
    expect(jsonDecode(releaseRequest!.body), isEmpty);
    expect(
      find.text(
        'Workflow approval is pending; no additional payslips were released.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('validates required fields on employee creation form', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var posted = false;
    await _registerHr(
      client: MockClient((request) async {
        if (request.method == 'POST') {
          posted = true;
          return http.Response(
            jsonEncode({
              'record': {'id': 'emp-new', 'employee_no': 'EMP-002'},
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Add Employee'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create Employee'));
    await tester.pumpAndSettle();

    expect(find.text('First Name is required'), findsOneWidget);
    expect(posted, isFalse);

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(1), 'Bob');
    await tester.tap(find.text('Create Employee'));
    await tester.pumpAndSettle();

    expect(posted, isTrue);
  });

  testWidgets('shows employee-number conflict from the server', (tester) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      client: MockClient((request) async {
        if (request.method == 'POST') {
          return http.Response(
            jsonEncode({
              'error': {
                'message': 'Employee number already exists in this tenant.',
              },
            }),
            409,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add Employee'));
    await tester.pumpAndSettle();

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'EMP-001');
    await tester.enterText(fields.at(1), 'Duplicate');
    await tester.ensureVisible(find.text('Create Employee'));
    await tester.tap(find.text('Create Employee'));
    await tester.pumpAndSettle();

    expect(
      find.text('Employee number already exists in this tenant.'),
      findsOneWidget,
    );
    expect(find.text('Employee created'), findsNothing);
  });

  testWidgets('employee creation selects readable department and position', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? createdBody;
    await _registerHr(
      permissions: const [
        'hr.employee.read',
        'hr.employee.create',
        'hr.department.read',
        'hr.position.read',
      ],
      client: MockClient((request) async {
        if (request.method == 'POST') {
          createdBody = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(
            jsonEncode({
              'record': {'id': 'emp-new', 'employee_no': 'EMP-002'},
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/departments') {
          return http.Response(
            jsonEncode({
              'items': [
                {'id': 'dept-1', 'name': 'Engineering', 'code': 'ENG'},
              ],
              'total': 1,
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/positions') {
          return http.Response(
            jsonEncode({
              'items': [
                {'id': 'position-1', 'title': 'Engineer', 'code': 'ENG-1'},
              ],
              'total': 1,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(const MaterialApp(home: HrScreen()));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add Employee'));
    await tester.pumpAndSettle();

    expect(find.text('Department'), findsOneWidget);
    expect(find.text('Position'), findsOneWidget);

    await tester.tap(find.byType(DropdownButtonFormField<String>).first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Engineering — ENG'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextFormField).at(1), 'Bob');
    await tester.ensureVisible(find.text('Create Employee'));
    await tester.tap(find.text('Create Employee'));
    await tester.pumpAndSettle();

    expect(createdBody?['department_id'], 'dept-1');
    expect(createdBody?.containsKey('position_id'), isFalse);
  });

  testWidgets(
    'employee creation does not load organization data without read access',
    (tester) async {
      var organizationReadRequested = false;
      await _registerHr(
        permissions: const ['hr.employee.read', 'hr.employee.create'],
        client: MockClient((request) async {
          if (request.url.path == '/api/v1/hr/departments' ||
              request.url.path == '/api/v1/hr/positions') {
            organizationReadRequested = true;
          }
          return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
        }),
      );

      await tester.pumpWidget(const MaterialApp(home: HrScreen()));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add Employee'));
      await tester.pumpAndSettle();

      expect(find.text('Department'), findsNothing);
      expect(find.text('Position'), findsNothing);
      expect(organizationReadRequested, isFalse);
    },
  );

  testWidgets('renders employee detail screen with lifecycle actions', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? transferBody;
    await _registerHr(
      permissions: const [
        'hr.employee.read',
        'hr.employee.update',
        'hr.employee.grant_access',
        'hr.department.read',
        'hr.position.read',
      ],
      client: MockClient((request) async {
        if (request.url.path == '/api/v1/hr/employees/emp-1') {
          return http.Response(
            jsonEncode({
              'record': {
                'id': 'emp-1',
                'employee_no': 'EMP-001',
                'first_name': 'Alice',
                'last_name': 'Walker',
                'department_id': 'dept-1',
                'position_id': 'position-1',
                'manager_employee_id': 'manager-1',
                'employment_status': 'PROBATION',
                'joining_date': '2026-04-01',
              },
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/employees/emp-1/transfer') {
          transferBody = jsonDecode(request.body) as Map<String, dynamic>;
        }
        if (request.url.path == '/api/v1/hr/departments') {
          return http.Response(
            jsonEncode({
              'items': [
                {'id': 'dept-1', 'name': 'Engineering', 'code': 'ENG'},
              ],
              'total': 1,
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/positions') {
          return http.Response(
            jsonEncode({
              'items': [
                {'id': 'position-1', 'title': 'Engineer', 'code': 'ENG-1'},
              ],
              'total': 1,
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/employees') {
          return http.Response(
            jsonEncode({
              'items': [
                {
                  'id': 'manager-1',
                  'first_name': 'Morgan',
                  'last_name': 'Manager',
                },
              ],
              'total': 1,
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(home: EmployeeDetailScreen(employeeId: 'emp-1')),
    );
    await tester.pumpAndSettle();

    expect(find.text('Alice Walker'), findsOneWidget);
    expect(find.text('PROBATION'), findsOneWidget);
    expect(find.text('Confirm Employee'), findsOneWidget);
    expect(find.text('Grant ERP Access'), findsOneWidget);

    await tester.tap(find.widgetWithText(OutlinedButton, 'Transfer'));
    await tester.pumpAndSettle();
    expect(find.text('Target Department'), findsOneWidget);
    expect(find.text('Target Position'), findsOneWidget);
    expect(find.text('Reporting Manager'), findsOneWidget);
    expect(find.text('Engineering — ENG'), findsOneWidget);
    expect(find.text('Engineer — ENG-1'), findsOneWidget);
    expect(find.text('Morgan Manager'), findsOneWidget);
    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(FilledButton, 'Transfer'),
      ),
    );
    await tester.pumpAndSettle();
    expect(transferBody?['departmentId'], 'dept-1');
    expect(transferBody?['positionId'], 'position-1');
    expect(transferBody?['managerEmployeeId'], 'manager-1');
  });

  testWidgets('transfer preserves org assignments without org read access', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? transferBody;
    var organizationReadRequested = false;
    await _registerHr(
      permissions: const ['hr.employee.read', 'hr.employee.update'],
      client: MockClient((request) async {
        if (request.url.path == '/api/v1/hr/employees/emp-1') {
          return http.Response(
            jsonEncode({
              'record': {
                'id': 'emp-1',
                'employee_no': 'EMP-001',
                'first_name': 'Alice',
                'last_name': 'Walker',
                'department_id': 'dept-1',
                'position_id': 'position-1',
                'manager_employee_id': 'manager-1',
                'employment_status': 'ACTIVE',
                'joining_date': '2020-04-01',
              },
            }),
            200,
          );
        }
        if (request.url.path == '/api/v1/hr/employees/emp-1/transfer') {
          transferBody = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(jsonEncode({'employee': {}}), 200);
        }
        if (request.url.path == '/api/v1/hr/departments' ||
            request.url.path == '/api/v1/hr/positions') {
          organizationReadRequested = true;
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(home: EmployeeDetailScreen(employeeId: 'emp-1')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(OutlinedButton, 'Transfer'));
    await tester.pumpAndSettle();

    expect(find.text('Target Department'), findsNothing);
    expect(find.text('Target Position'), findsNothing);
    expect(find.text('Reporting Manager'), findsOneWidget);
    expect(organizationReadRequested, isFalse);

    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(FilledButton, 'Transfer'),
      ),
    );
    await tester.pumpAndSettle();

    expect(transferBody?['departmentId'], 'dept-1');
    expect(transferBody?['positionId'], 'position-1');
    expect(transferBody?['managerEmployeeId'], 'manager-1');
  });

  testWidgets('employee personal fields require personal update permission', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Map<String, dynamic>? updateBody;
    await _registerHr(
      permissions: const ['hr.employee.read', 'hr.employee.update'],
      client: MockClient((request) async {
        if (request.url.path == '/api/v1/hr/employees/emp-1') {
          if (request.method == 'PATCH') {
            updateBody = jsonDecode(request.body) as Map<String, dynamic>;
          }
          return http.Response(
            jsonEncode({
              'record': {
                'id': 'emp-1',
                'employee_no': 'EMP-001',
                'first_name': 'Alice',
                'last_name': 'Walker',
                'work_email': 'alice@example.com',
                'employment_status': 'ACTIVE',
                'joining_date': '2020-04-01',
              },
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
      }),
    );

    await tester.pumpWidget(
      const MaterialApp(home: EmployeeDetailScreen(employeeId: 'emp-1')),
    );
    await tester.pumpAndSettle();

    expect(find.text('Personal & Contact Information'), findsNothing);
    await tester.tap(find.text('Edit Profile'));
    await tester.pumpAndSettle();
    expect(find.text('Phone'), findsNothing);
    expect(find.text('Preferred Name'), findsNothing);
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(updateBody?.containsKey('phone'), isFalse);
    expect(updateBody?.containsKey('personal_email'), isFalse);
  });

  testWidgets(
    'employee personal fields render and update with explicit access',
    (tester) async {
      tester.view.physicalSize = const Size(1280, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      Map<String, dynamic>? updateBody;
      await _registerHr(
        permissions: const [
          'hr.employee.read',
          'hr.employee.update',
          'hr.employee.personal.read',
          'hr.employee.personal.update',
        ],
        client: MockClient((request) async {
          if (request.url.path == '/api/v1/hr/employees/emp-1') {
            if (request.method == 'PATCH') {
              updateBody = jsonDecode(request.body) as Map<String, dynamic>;
            }
            return http.Response(
              jsonEncode({
                'record': {
                  'id': 'emp-1',
                  'employee_no': 'EMP-001',
                  'first_name': 'Alice',
                  'last_name': 'Walker',
                  'work_email': 'alice@example.com',
                  'middle_name': 'M',
                  'preferred_name': 'Allie',
                  'date_of_birth': '1985-04-01T00:00:00.000Z',
                  'personal_email': 'allie@example.com',
                  'phone': '555-0100',
                  'address': '12 Test Street',
                  'employment_status': 'ACTIVE',
                  'joining_date': '2020-04-01',
                },
              }),
              200,
            );
          }
          return http.Response(jsonEncode({'items': [], 'total': 0}), 200);
        }),
      );

      await tester.pumpWidget(
        const MaterialApp(home: EmployeeDetailScreen(employeeId: 'emp-1')),
      );
      await tester.pumpAndSettle();

      expect(find.text('Personal & Contact Information'), findsOneWidget);
      expect(find.text('Allie'), findsOneWidget);
      expect(find.text('1985-04-01'), findsOneWidget);
      expect(find.text('12 Test Street'), findsOneWidget);

      await tester.tap(find.text('Edit Profile'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Preferred Name'),
        'Alicia',
      );
      await tester.ensureVisible(find.widgetWithText(TextFormField, 'Address'));
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Address'),
        '24 New Street',
      );
      await tester.ensureVisible(find.text('Save'));
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();

      expect(updateBody?['preferred_name'], 'Alicia');
      expect(updateBody?['date_of_birth'], '1985-04-01');
      expect(updateBody?['personal_email'], 'allie@example.com');
      expect(updateBody?['address'], '24 New Street');
    },
  );

  testWidgets('exposes HR domain routes in AppRoutes', (tester) async {
    expect(AppRoutes.routePermissions['/hr'], 'hr.employee.read');
    expect(
      AppRoutes.routePermissions['/hr/employees/details'],
      'hr.employee.read',
    );
    expect(AppRoutes.routePermissions['/hr/attendance'], 'hr.attendance.read');
    expect(AppRoutes.routePermissions['/hr/leave'], 'hr.leave_request.read');
    expect(
      AppRoutes.routePermissions['/hr/recruitment'],
      'hr.recruitment_requisition.read',
    );
    expect(AppRoutes.routePermissions['/hr/payroll'], 'hr.payroll_run.read');
    expect(
      AppRoutes.routePermissions['/hr/manager'],
      'hr.manager_employee.read',
    );
    expect(AppRoutes.forRoute('/hr/manager').path, '/hr/manager');
    expect(AppRoutes.canonicalTopLevel('/hr/manager'), '/hr/manager');
    expect(AppRoutes.canonicalTopLevel('/hr/employees/details/emp-1'), '/hr');
  });
}
