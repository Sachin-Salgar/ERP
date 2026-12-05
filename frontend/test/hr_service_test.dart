import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:new_erp_final_frontend/core/auth/auth_service.dart';
import 'package:new_erp_final_frontend/core/auth/authz_service.dart';
import 'package:new_erp_final_frontend/core/network/api_client.dart';
import 'package:new_erp_final_frontend/modules/hr/hr_service.dart';

class _MemorySecureStorage implements SecureStorageLike {
  @override
  Future<String?> read({required String key}) async => null;

  @override
  Future<void> write({required String key, required String value}) async {}

  @override
  Future<void> delete({required String key}) async {}
}

void main() {
  test(
    'HrService surfaces the message from a nested API error response',
    () async {
      const message = 'Check-out timestamp cannot precede check-in.';
      final client = MockClient(
        (_) async => http.Response(
          jsonEncode({
            'error': {'code': 'VALIDATION_ERROR', 'message': message},
          }),
          400,
        ),
      );
      final api = ApiClient(baseUrl: 'http://example.com', httpClient: client);
      final auth = AuthService(
        secureStorage: _MemorySecureStorage(),
        apiClientFactory: (_) => api,
        authzService: AuthZService(),
      );
      final service = HrService(apiClient: api, auth: auth);

      await expectLater(
        service.punch('emp-1', false, at: '2026-01-02T08:00:00.000Z'),
        throwsA(
          isA<Exception>().having(
            (error) => error.toString(),
            'message',
            contains(message),
          ),
        ),
      );
    },
  );

  test('HrService exercises lifecycle, attendance, leave, recruitment, payroll, and compliance endpoints', () async {
    final calls = <String>[];
    Map<String, dynamic>? transferBody;
    final client = MockClient((request) async {
      calls.add('${request.method} ${request.url.path}');
      if (request.url.path.endsWith('/transfer')) {
        transferBody = jsonDecode(request.body) as Map<String, dynamic>;
      }
      if (request.url.path.endsWith('/validate')) {
        return http.Response(
          jsonEncode({
            'validation': {'status': 'PASSED', 'issues': []},
          }),
          200,
        );
      }
      if (request.url.path.endsWith('/onboard')) {
        return http.Response(
          jsonEncode({
            'result': {
              'employee': {'id': 'emp-hired'},
            },
          }),
          200,
        );
      }
      if (request.url.path.endsWith('/sweep')) {
        return http.Response(
          jsonEncode({
            'result': {'documents': 2, 'certificates': 1},
          }),
          200,
        );
      }
      return http.Response(
        jsonEncode({
          'items': [],
          'total': 0,
          'employee': {'id': 'emp-1'},
        }),
        200,
      );
    });
    final api = ApiClient(baseUrl: 'http://example.com', httpClient: client);
    final auth = AuthService(
      secureStorage: _MemorySecureStorage(),
      apiClientFactory: (_) => api,
      authzService: AuthZService(),
    );
    final service = HrService(apiClient: api, auth: auth);

    await service.transitionEmployeeStatus(
      'emp-1',
      status: 'ACTIVE',
      effectiveDate: '2026-04-01',
    );
    await service.transferEmployee(
      'emp-1',
      departmentId: 'dept-2',
      managerEmployeeId: 'manager-1',
      effectiveDate: '2026-05-01',
    );
    expect(transferBody?['managerEmployeeId'], 'manager-1');
    await service.transferEmployee(
      'emp-1',
      managerEmployeeId: '',
      effectiveDate: '2026-05-01',
    );
    expect(transferBody?.containsKey('managerEmployeeId'), isTrue);
    expect(transferBody?['managerEmployeeId'], isNull);
    await service.punch('emp-1', true);
    await service.finalizeAttendance('att-1');
    await service.previewAttendanceImport(
      source: 'DEVICE',
      rows: [
        {
          'employeeId': 'emp-1',
          'punchAt': '2026-04-01T09:00:00Z',
          'direction': 'IN',
        },
      ],
    );
    await service.commitAttendanceImport('batch-1');
    await service.cancelLeave('lr-1', 'Plans changed');
    await service.acceptOffer('offer-1');
    await service.onboardOffer('offer-1');
    await service.calculatePayroll('run-1');
    final validation = await service.validatePayroll('run-1');
    expect(validation['status'], 'PASSED');
    await service.approvePayroll('run-1');
    await service.closePayroll('run-1');
    await service.postPayrollToFinance('run-1');
    await service.completeTraining('enr-1', score: 92);
    final sweep = await service.runComplianceSweep(days: 30);
    expect(sweep['documents'], 2);

    expect(calls, contains('POST /api/v1/hr/employees/emp-1/status'));
    expect(calls, contains('POST /api/v1/hr/employees/emp-1/transfer'));
    expect(calls, contains('POST /api/v1/hr/attendance/emp-1/check-in'));
    expect(calls, contains('POST /api/v1/hr/attendance/att-1/finalize'));
    expect(calls, contains('POST /api/v1/hr/attendance/import/preview'));
    expect(calls, contains('POST /api/v1/hr/attendance/import/batch-1/commit'));
    expect(calls, contains('POST /api/v1/hr/leave-requests/lr-1/cancel'));
    expect(calls, contains('POST /api/v1/hr/job-offers/offer-1/accept'));
    expect(calls, contains('POST /api/v1/hr/job-offers/offer-1/onboard'));
    expect(calls, contains('POST /api/v1/hr/payroll-runs/run-1/calculate'));
    expect(calls, contains('POST /api/v1/hr/payroll-runs/run-1/approve'));
    expect(calls, contains('POST /api/v1/hr/payroll-runs/run-1/close'));
    expect(calls, contains('POST /api/v1/hr/payroll-runs/run-1/post-finance'));
    expect(
      calls,
      contains('POST /api/v1/hr/training-enrollments/enr-1/complete'),
    );
    expect(calls, contains('POST /api/v1/hr/compliance/sweep'));
  });

  test(
    'HrService loads every employee page for the organization chart',
    () async {
      final requests = <Uri>[];
      final client = MockClient((request) async {
        requests.add(request.url);
        final page = int.parse(request.url.queryParameters['page']!);
        final rows = page == 1
            ? List.generate(
                100,
                (index) => {
                  'id': 'employee-$index',
                  'employee_no': 'EMP-$index',
                },
              )
            : [
                {'id': 'employee-100', 'employee_no': 'EMP-100'},
              ];
        return http.Response(jsonEncode({'items': rows, 'total': 101}), 200);
      });
      final api = ApiClient(baseUrl: 'http://example.com', httpClient: client);
      final auth = AuthService(
        secureStorage: _MemorySecureStorage(),
        apiClientFactory: (_) => api,
        authzService: AuthZService(),
      );
      final service = HrService(apiClient: api, auth: auth);

      await service.loadAllEmployees();

      expect(requests, hasLength(2));
      expect(requests.map((request) => request.queryParameters['page']), [
        '1',
        '2',
      ]);
      expect(
        requests.every(
          (request) => request.queryParameters['page_size'] == '100',
        ),
        isTrue,
      );
      expect(service.employees, hasLength(101));
      expect(service.totals['employees'], 101);
      expect(service.error, isNull);
    },
  );

  test('HrService paginates organization hierarchy records', () async {
    final requests = <Uri>[];
    final client = MockClient((request) async {
      requests.add(request.url);
      final page = int.parse(request.url.queryParameters['page']!);
      final rows = page == 1
          ? List.generate(
              100,
              (index) => {'id': 'department-$index', 'code': 'DEPT-$index'},
            )
          : [
              {'id': 'department-100', 'code': 'DEPT-100'},
            ];
      return http.Response(jsonEncode({'items': rows, 'total': 101}), 200);
    });
    final api = ApiClient(baseUrl: 'http://example.com', httpClient: client);
    final auth = AuthService(
      secureStorage: _MemorySecureStorage(),
      apiClientFactory: (_) => api,
      authzService: AuthZService(),
    );
    final service = HrService(apiClient: api, auth: auth);

    await service.loadAllRecords('departments', search: 'operations');

    expect(requests.map((request) => request.path), [
      '/api/v1/hr/departments',
      '/api/v1/hr/departments',
    ]);
    expect(service.data['departments'], hasLength(101));
    expect(service.totals['departments'], 101);
    expect(service.error, isNull);
    expect(
      requests.every(
        (request) => request.queryParameters['search'] == 'operations',
      ),
      isTrue,
    );
  });

  test('HrService fails when a paginated list stops making progress', () async {
    var requests = 0;
    final client = MockClient((_) async {
      requests++;
      return http.Response(
        jsonEncode({
          'items': [
            {'id': 'department-1', 'code': 'DEPT-1'},
          ],
          'total': 2,
        }),
        200,
      );
    });
    final api = ApiClient(baseUrl: 'http://example.com', httpClient: client);
    final auth = AuthService(
      secureStorage: _MemorySecureStorage(),
      apiClientFactory: (_) => api,
      authzService: AuthZService(),
    );
    final service = HrService(apiClient: api, auth: auth);

    await service.loadAllRecords('departments');

    expect(requests, 2);
    expect(service.error, contains('changed while all records were loading'));
    expect(service.data['departments'], isEmpty);
  });
}
