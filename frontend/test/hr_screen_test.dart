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
import 'package:new_erp_final_frontend/modules/hr/hr_screen.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';
import 'package:new_erp_final_frontend/routing/route_config.dart';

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
  final api = ApiClient(baseUrl: 'http://example.com', httpClient: client);
  final authz = AuthZService();
  final auth = AuthService(
    secureStorage: _MemorySecureStorage(),
    apiClientFactory: (_) => api,
    authzService: authz,
  );
  auth.currentTenantId = 'tenant-1';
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

    expect(find.text('Employee No is required'), findsOneWidget);
    expect(find.text('First Name is required'), findsOneWidget);
    expect(posted, isFalse);

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'EMP-002');
    await tester.enterText(fields.at(1), 'Bob');
    await tester.tap(find.text('Create Employee'));
    await tester.pumpAndSettle();

    expect(posted, isTrue);
  });

  testWidgets('renders employee detail screen with lifecycle actions', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _registerHr(
      client: MockClient((request) async {
        if (request.url.path == '/api/v1/hr/employees/emp-1') {
          return http.Response(
            jsonEncode({
              'record': {
                'id': 'emp-1',
                'employee_no': 'EMP-001',
                'first_name': 'Alice',
                'last_name': 'Walker',
                'employment_status': 'PROBATION',
                'joining_date': '2026-04-01',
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

    expect(find.text('Alice Walker'), findsOneWidget);
    expect(find.text('PROBATION'), findsOneWidget);
    expect(find.text('Confirm Employee'), findsOneWidget);
    expect(find.text('Grant ERP Access'), findsOneWidget);
  });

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
    expect(AppRoutes.canonicalTopLevel('/hr/employees/details/emp-1'), '/hr');
  });
}
