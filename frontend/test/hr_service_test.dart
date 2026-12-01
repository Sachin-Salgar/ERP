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
    final client = MockClient((request) async {
      calls.add('${request.method} ${request.url.path}');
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
      effectiveDate: '2026-05-01',
    );
    await service.punch('emp-1', true);
    await service.finalizeAttendance('att-1');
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
}
