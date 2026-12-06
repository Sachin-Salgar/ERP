import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../../core/auth/auth_service.dart';
import '../../core/network/api_client.dart';

class HrService extends ChangeNotifier {
  final ApiClient apiClient;
  final AuthService auth;

  HrService({required this.apiClient, required this.auth});

  bool loading = false;
  String? error;
  List<Map<String, dynamic>> employees = [];
  final Map<String, List<Map<String, dynamic>>> data = {};
  final Map<String, int> totals = {};
  Map<String, dynamic>? essProfile;
  List<Map<String, dynamic>> managerEmployees = [];
  int managerEmployeeTotal = 0;
  Map<String, dynamic>? workforceSummary;
  List<Map<String, dynamic>> leaveCalendar = const [];
  List<Map<String, dynamic>> workflowTasks = const [];
  List<Map<String, dynamic>> analyticsRows = const [];

  String _extractError(http.Response response) {
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic>) {
        final nestedError = decoded['error'];
        final message =
            decoded['message'] ??
            (nestedError is Map ? nestedError['message'] : nestedError);
        if (message != null && message.toString().trim().isNotEmpty) {
          return message.toString();
        }
      }
    } catch (_) {
      // Fall back to raw response body below.
    }
    return response.body.isNotEmpty
        ? response.body
        : 'Request failed (${response.statusCode})';
  }

  Map<String, dynamic> _decodeJson(http.Response response) {
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw Exception(_extractError(response));
    }
    final body = jsonDecode(response.body);
    return body is Map<String, dynamic> ? body : <String, dynamic>{};
  }

  Future<void> loadEmployees({int page = 1, String? search}) =>
      load('employees', page: page, search: search);

  Future<void> loadAllEmployees() => loadAllRecords('employees');

  Future<void> loadAllRecords(
    String resource, {
    String? search,
    String? batchId,
  }) async {
    loading = true;
    error = null;
    data[resource] = [];
    if (resource == 'employees') employees = [];
    totals[resource] = 0;
    notifyListeners();
    try {
      final byId = <String, Map<String, dynamic>>{};
      var page = 1;
      var total = 0;
      do {
        final params = <String, String>{
          'page': '$page',
          'page_size': '100',
          if (search != null && search.trim().isNotEmpty)
            'search': search.trim(),
          if (batchId != null && batchId.trim().isNotEmpty)
            'batchId': batchId.trim(),
        };
        final query = Uri(queryParameters: params).query;
        final response = await apiClient.get('/api/v1/hr/$resource?$query');
        final body = _decodeJson(response);
        final items = body['items'];
        if (items is! List) {
          throw FormatException(
            'The $resource list response has invalid items.',
          );
        }
        final rows = items
            .map((item) => Map<String, dynamic>.from(item as Map))
            .toList();
        final responseTotal = body['total'];
        if (responseTotal is! num ||
            responseTotal < 0 ||
            responseTotal != responseTotal.toInt()) {
          throw FormatException(
            'The $resource list response has an invalid total.',
          );
        }
        total = responseTotal.toInt();
        final previousCount = byId.length;
        for (final row in rows) {
          final id = row['id']?.toString();
          if (id == null || id.isEmpty) {
            throw FormatException(
              'The $resource list response contains a record without an id.',
            );
          }
          byId[id] = row;
        }
        if (byId.length == previousCount && byId.length < total) {
          throw FormatException(
            'The $resource list changed while all records were loading.',
          );
        }
        page++;
      } while (byId.length < total);
      if (byId.length != total) {
        throw FormatException(
          'The $resource list changed while all records were loading.',
        );
      }
      data[resource] = byId.values.toList();
      if (resource == 'employees') employees = data[resource]!;
      totals[resource] = total;
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> load(
    String resource, {
    int page = 1,
    int pageSize = 100,
    String? search,
    String? employeeId,
    String? payrollRunId,
    String? batchId,
  }) async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final params = <String, String>{
        'page': '$page',
        'page_size': '$pageSize',
        if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
        if (employeeId != null && employeeId.trim().isNotEmpty)
          'employeeId': employeeId.trim(),
        if (payrollRunId != null && payrollRunId.trim().isNotEmpty)
          'payrollRunId': payrollRunId.trim(),
        if (batchId != null && batchId.trim().isNotEmpty)
          'batchId': batchId.trim(),
      };
      final query = Uri(queryParameters: params).query;
      final response = await apiClient.get('/api/v1/hr/$resource?$query');
      final body = _decodeJson(response);
      final rows = ((body['items'] as List?) ?? const [])
          .map((x) => Map<String, dynamic>.from(x as Map))
          .toList();
      data[resource] = rows;
      totals[resource] = (body['total'] as num?)?.toInt() ?? rows.length;
      if (resource == 'employees') {
        employees = rows;
      }
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<Map<String, dynamic>> getRecord(String resource, String id) async {
    final response = await apiClient.get('/api/v1/hr/$resource/$id');
    final body = _decodeJson(response);
    return Map<String, dynamic>.from((body['record'] as Map?) ?? const {});
  }

  Future<Map<String, dynamic>> createEmployee(Map<String, dynamic> body) =>
      create('employees', body);

  Future<Map<String, dynamic>> create(
    String resource,
    Map<String, dynamic> body,
  ) async {
    final response = await apiClient.post('/api/v1/hr/$resource', body: body);
    final decoded = _decodeJson(response);
    final record = Map<String, dynamic>.from(
      (decoded['record'] as Map?) ?? const {},
    );
    await load(resource);
    return record;
  }

  Future<Map<String, dynamic>> updateRecord(
    String resource,
    String id,
    Map<String, dynamic> body,
  ) async {
    final response = await apiClient.patch(
      '/api/v1/hr/$resource/$id',
      body: body,
    );
    final decoded = _decodeJson(response);
    final record = Map<String, dynamic>.from(
      (decoded['record'] as Map?) ?? const {},
    );
    await load(resource);
    return record;
  }

  Future<void> deleteRecord(
    String resource,
    String id, {
    bool reload = true,
  }) async {
    final response = await apiClient.delete('/api/v1/hr/$resource/$id');
    _decodeJson(response);
    if (reload) await load(resource);
  }

  Future<void> submit(
    String resource,
    String id, {
    int expectedVersion = 1,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/$resource/$id/submit',
      body: {'expectedVersion': expectedVersion},
    );
    _decodeJson(response);
    await loadWorkflowTasks();
    await load(resource);
  }

  // Stage A: Employee Lifecycle & ERP Access
  Future<Map<String, dynamic>> transitionEmployeeStatus(
    String employeeId, {
    required String status,
    required String effectiveDate,
    String? reason,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/employees/$employeeId/status',
      body: {
        'status': status,
        'effectiveDate': effectiveDate,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    final decoded = _decodeJson(response);
    await load('employees');
    return Map<String, dynamic>.from((decoded['employee'] as Map?) ?? const {});
  }

  Future<Map<String, dynamic>> transferEmployee(
    String employeeId, {
    String? departmentId,
    String? positionId,
    String? managerEmployeeId,
    String? grade,
    required String effectiveDate,
    String? reason,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/employees/$employeeId/transfer',
      body: {
        if (departmentId != null && departmentId.trim().isNotEmpty)
          'departmentId': departmentId.trim(),
        if (positionId != null && positionId.trim().isNotEmpty)
          'positionId': positionId.trim(),
        if (managerEmployeeId != null)
          'managerEmployeeId': managerEmployeeId.trim().isEmpty
              ? null
              : managerEmployeeId.trim(),
        if (grade != null && grade.trim().isNotEmpty) 'grade': grade.trim(),
        'effectiveDate': effectiveDate,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    final decoded = _decodeJson(response);
    await load('employees');
    return Map<String, dynamic>.from((decoded['employee'] as Map?) ?? const {});
  }

  Future<Map<String, dynamic>> exitEmployee(
    String employeeId, {
    required String exitDate,
    String exitType = 'EXIT',
    String? reason,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/employees/$employeeId/exit',
      body: {
        'exitDate': exitDate,
        'exitType': exitType,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    final decoded = _decodeJson(response);
    await load('employees');
    return Map<String, dynamic>.from((decoded['employee'] as Map?) ?? const {});
  }

  Future<Map<String, dynamic>> rejoinEmployee(
    String employeeId, {
    required String joiningDate,
    String? reason,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/employees/$employeeId/rejoin',
      body: {
        'joiningDate': joiningDate,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    final decoded = _decodeJson(response);
    await load('employees');
    return Map<String, dynamic>.from((decoded['employee'] as Map?) ?? const {});
  }

  Future<Map<String, dynamic>> grantEmployeeAccess(
    String employeeId, {
    required String username,
    required String email,
    required String password,
    String roleCode = 'member',
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/employees/$employeeId/grant-access',
      body: {
        'username': username.trim(),
        'email': email.trim(),
        'password': password,
        'roleCode': roleCode.trim(),
      },
    );
    final decoded = _decodeJson(response);
    await load('employees');
    return decoded;
  }

  Future<Map<String, dynamic>> updateEmployeeAccess(
    String employeeId, {
    required String action,
    String? reason,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/employees/$employeeId/access',
      body: {
        'action': action,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    final decoded = _decodeJson(response);
    await load('employees');
    return Map<String, dynamic>.from((decoded['result'] as Map?) ?? const {});
  }

  // Stage B: Attendance & Time Management
  Future<void> punch(String employeeId, bool checkIn, {String? at}) async {
    final suffix = checkIn ? '/check-in' : '/check-out';
    final response = await apiClient.post(
      '/api/v1/hr/attendance/$employeeId$suffix',
      body: at != null && at.trim().isNotEmpty ? {'at': at.trim()} : const {},
    );
    _decodeJson(response);
    await load('attendance');
  }

  Future<void> evaluateAttendance(String attendanceId) async {
    final response = await apiClient.post(
      '/api/v1/hr/attendance/$attendanceId/evaluate',
      body: const {},
    );
    _decodeJson(response);
    await load('attendance');
  }

  Future<void> finalizeAttendance(String attendanceId) async {
    final response = await apiClient.post(
      '/api/v1/hr/attendance/$attendanceId/finalize',
      body: const {},
    );
    _decodeJson(response);
    await load('attendance');
  }

  Future<int> finalizeAttendancePeriod(String startDate, String endDate) async {
    final response = await apiClient.post(
      '/api/v1/hr/attendance/finalize-period',
      body: {'startDate': startDate, 'endDate': endDate},
    );
    final decoded = _decodeJson(response);
    await load('attendance');
    return ((decoded['result'] as Map?)?['finalized'] as num?)?.toInt() ?? 0;
  }

  Future<void> resolveMissingPunch(
    String caseId, {
    required String resolutionType,
    String? reason,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/missing-punch/$caseId/resolve',
      body: {
        'resolutionType': resolutionType,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    _decodeJson(response);
    await load('missingPunchCases');
  }

  Future<Map<String, dynamic>> previewAttendanceImport({
    required String source,
    required List<Map<String, dynamic>> rows,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/attendance/import/preview',
      body: {'source': source, 'rows': rows},
    );
    final decoded = _decodeJson(response);
    await load('attendanceImportBatches');
    return Map<String, dynamic>.from((decoded['batch'] as Map?) ?? const {});
  }

  Future<Map<String, dynamic>> commitAttendanceImport(String batchId) async {
    final response = await apiClient.post(
      '/api/v1/hr/attendance/import/$batchId/commit',
      body: const {},
    );
    final decoded = _decodeJson(response);
    await load('attendanceImportBatches');
    return Map<String, dynamic>.from((decoded['batch'] as Map?) ?? const {});
  }

  Future<void> calculateOvertime({
    required String employeeId,
    required String attendanceId,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/overtime',
      body: {'employeeId': employeeId, 'attendanceId': attendanceId},
    );
    _decodeJson(response);
    await load('overtimeRecords');
  }

  // Stage C: Leave Management & Employee Self-Service
  Future<void> initializeLeaveBalances(String employeeId, int year) async {
    final response = await apiClient.post(
      '/api/v1/hr/employees/$employeeId/leave-balances/initialize',
      body: {'year': year},
    );
    _decodeJson(response);
    await load('leaveBalances');
  }

  Future<void> runLeaveAccrual(int year) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave/accrual',
      body: {'year': year},
    );
    _decodeJson(response);
    await load('leaveBalances');
  }

  Future<List<Map<String, dynamic>>> loadLeaveStandardCatalog() async {
    final response = await apiClient.get('/api/v1/hr/leave/standard-catalog');
    final decoded = _decodeJson(response);
    final items = decoded['items'];
    if (items is! List)
      throw const FormatException('Invalid leave standard catalog response.');
    return items
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();
  }

  Future<Map<String, dynamic>> setLeaveEntitlementOverride({
    required String employeeId,
    required String leaveTypeId,
    required double entitlementDays,
    required String effectiveFrom,
    String? effectiveTo,
    required String reason,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave/entitlements',
      body: {
        'employeeId': employeeId,
        'leaveTypeId': leaveTypeId,
        'entitlementDays': entitlementDays,
        'effectiveFrom': effectiveFrom,
        if (effectiveTo != null && effectiveTo.trim().isNotEmpty)
          'effectiveTo': effectiveTo.trim(),
        'reason': reason.trim(),
      },
    );
    final decoded = _decodeJson(response);
    await load('leaveBalances');
    return Map<String, dynamic>.from(
      (decoded['entitlement'] as Map?) ?? const {},
    );
  }

  Future<Map<String, dynamic>> calculateLeaveWorkingDays({
    required String employeeId,
    required String startDate,
    required String endDate,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave/working-days',
      body: {
        'employeeId': employeeId,
        'startDate': startDate,
        'endDate': endDate,
      },
    );
    final decoded = _decodeJson(response);
    if (decoded['workingDays'] is! num) {
      throw const FormatException('Invalid leave working-days response.');
    }
    return Map<String, dynamic>.from(decoded);
  }

  Future<void> runLeavePolicy(int year) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave/policy-run',
      body: {'year': year},
    );
    _decodeJson(response);
    await load('leaveBalances');
  }

  Future<void> encashLeave({
    required String employeeId,
    required String leaveTypeId,
    required int year,
    required double days,
    required double amount,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave/encash',
      body: {
        'employeeId': employeeId,
        'leaveTypeId': leaveTypeId,
        'year': year,
        'days': days,
        'amount': amount,
      },
    );
    _decodeJson(response);
    await load('leaveBalances');
  }

  Future<void> approveLeaveEncashment(String encashmentId) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave-encashments/$encashmentId/approve',
      body: const {},
    );
    _decodeJson(response);
    await load('leaveEncashments');
  }

  Future<void> rejectLeaveEncashment(String encashmentId, String reason) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave-encashments/$encashmentId/reject',
      body: {'reason': reason},
    );
    _decodeJson(response);
    await load('leaveEncashments');
  }

  Future<List<Map<String, dynamic>>> loadWorkflowTasks() async {
    final response = await apiClient.get('/api/v1/workflow/tasks');
    final decoded = _decodeJson(response);
    final tasks = decoded['tasks'];
    if (tasks is! List)
      throw const FormatException('Invalid workflow task response.');
    workflowTasks = tasks
        .whereType<Map>()
        .map((task) => Map<String, dynamic>.from(task))
        .toList();
    notifyListeners();
    return workflowTasks;
  }

  Future<void> decideWorkflowTask({
    required String instanceId,
    required String taskId,
    required String decision,
    required int documentVersion,
  }) async {
    final response = await apiClient.post(
      '/api/v1/workflow/instances/$instanceId/tasks/$taskId/decision',
      body: {
        'decision': decision,
        'expectedVersion': documentVersion,
        'operationKey':
            'workflow:${instanceId}:${taskId}:${decision.toLowerCase()}:${documentVersion}',
      },
    );
    _decodeJson(response);
    await loadWorkflowTasks();
  }

  Future<Map<String, dynamic>> createLeaveModification({
    required String leaveRequestId,
    required String leaveTypeId,
    required String startDate,
    required String endDate,
    required String reason,
    List<Map<String, dynamic>>? segments,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave-requests/$leaveRequestId/modifications',
      body: {
        'leaveTypeId': leaveTypeId,
        'startDate': startDate,
        'endDate': endDate,
        'reason': reason.trim(),
        if (segments != null) 'segments': segments,
      },
    );
    final decoded = _decodeJson(response);
    await load('leaveRequests');
    return Map<String, dynamic>.from(
      (decoded['modification'] as Map?) ?? const {},
    );
  }

  Future<void> approveLeaveModification(String modificationId) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave-modifications/$modificationId/approve',
      body: const {},
    );
    _decodeJson(response);
    await load('leaveRequests');
  }

  Future<void> rejectLeaveModification(
    String modificationId,
    String reason,
  ) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave-modifications/$modificationId/reject',
      body: {'reason': reason.trim()},
    );
    _decodeJson(response);
    await load('leaveRequests');
  }

  Future<void> cancelLeave(String leaveRequestId, String reason) async {
    final response = await apiClient.post(
      '/api/v1/hr/leave-requests/$leaveRequestId/cancel',
      body: {'reason': reason.trim()},
    );
    _decodeJson(response);
    await load('leaveRequests');
  }

  Future<void> loadLeaveCalendar({String? startDate, String? endDate}) async {
    final query = Uri(
      queryParameters: {
        if (startDate != null && startDate.isNotEmpty) 'startDate': startDate,
        if (endDate != null && endDate.isNotEmpty) 'endDate': endDate,
      },
    ).query;
    final response = await apiClient.get('/api/v1/hr/leave/calendar?$query');
    final decoded = _decodeJson(response);
    leaveCalendar = ((decoded['items'] as List?) ?? const [])
        .map((x) => Map<String, dynamic>.from(x as Map))
        .toList();
    notifyListeners();
  }

  Future<void> loadEss() async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final response = await apiClient.get('/api/v1/ess/me');
      essProfile = _decodeJson(response);
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  void clearManagerEmployees() {
    managerEmployees = [];
    managerEmployeeTotal = 0;
  }

  Future<void> loadManagerEmployees({
    int page = 1,
    int pageSize = 20,
    String? search,
  }) async {
    clearManagerEmployees();
    loading = true;
    error = null;
    notifyListeners();
    try {
      final query = Uri(
        queryParameters: {
          'page': '$page',
          'page_size': '$pageSize',
          if (search != null && search.trim().isNotEmpty)
            'search': search.trim(),
        },
      ).query;
      final response = await apiClient.get(
        '/api/v1/hr/manager/employees?$query',
      );
      final body = _decodeJson(response);
      final items = body['items'];
      final total = body['total'];
      if (items is! List ||
          items.any((item) => item is! Map) ||
          total is! num ||
          !total.isFinite ||
          total < 0 ||
          total != total.toInt()) {
        throw const FormatException(
          'The manager employee list response is invalid.',
        );
      }
      managerEmployees = items
          .map((item) => Map<String, dynamic>.from(item as Map))
          .toList();
      managerEmployeeTotal = total.toInt();
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> createEssEmployeeRequest({
    required String requestType,
    required String notes,
  }) async {
    final response = await apiClient.post(
      '/api/v1/ess/me/requests',
      body: {
        'requestType': requestType,
        'payload': {'notes': notes},
      },
    );
    final decoded = _decodeJson(response);
    final request = decoded['request'];
    if (request is! Map || request['id'] is! String) {
      throw const FormatException('The ESS request response is invalid.');
    }
    final id = request['id'] as String;
    _decodeJson(
      await apiClient.post(
        '/api/v1/ess/me/requests/$id/submit',
        body: const {},
      ),
    );
    await loadEss();
  }

  // Stage D: Recruitment
  Future<void> acceptOffer(String offerId) async {
    final response = await apiClient.post(
      '/api/v1/hr/job-offers/$offerId/accept',
      body: const {},
    );
    _decodeJson(response);
    await load('jobOffers');
  }

  Future<void> rejectOffer(String offerId, {String? reason}) async {
    final response = await apiClient.post(
      '/api/v1/hr/job-offers/$offerId/reject',
      body: {
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    _decodeJson(response);
    await load('jobOffers');
  }

  Future<Map<String, dynamic>> onboardOffer(String offerId) async {
    final response = await apiClient.post(
      '/api/v1/hr/job-offers/$offerId/onboard',
      body: const {},
    );
    final decoded = _decodeJson(response);
    await Future.wait([
      load('jobOffers'),
      load('applications'),
      load('employees'),
    ]);
    return Map<String, dynamic>.from((decoded['result'] as Map?) ?? const {});
  }

  // Stage E: Payroll
  Future<void> calculatePayroll(String runId) async {
    try {
      final response = await apiClient.post(
        '/api/v1/hr/payroll-runs/$runId/calculate',
        body: const {},
      );
      _decodeJson(response);
    } catch (error, stackTrace) {
      await load('payrollRuns');
      Error.throwWithStackTrace(error, stackTrace);
    }
    await load('payrollRuns');
  }

  Future<Map<String, dynamic>> validatePayroll(String runId) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$runId/validate',
      body: const {},
    );
    final decoded = _decodeJson(response);
    await load('payrollRuns');
    return Map<String, dynamic>.from(
      (decoded['validation'] as Map?) ?? const {},
    );
  }

  Future<void> calculateStatutory(String runId) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$runId/statutory-calculate',
      body: const {},
    );
    _decodeJson(response);
    await load('statutoryCalculations', payrollRunId: runId);
  }

  Future<void> approvePayroll(String runId) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$runId/approve',
      body: const {'expectedVersion': 1},
    );
    _decodeJson(response);
    await load('payrollRuns');
  }

  Future<void> closePayroll(String runId) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$runId/close',
      body: const {},
    );
    _decodeJson(response);
    await load('payrollRuns');
  }

  Future<void> reversePayroll(String runId, String reason) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$runId/reverse',
      body: {'reason': reason.trim()},
    );
    _decodeJson(response);
    await load('payrollRuns');
  }

  String? _payslipReleaseStatus(Object? payload) {
    if (payload is! Map) {
      throw const FormatException('The payslip release response is invalid.');
    }
    final status = payload['releaseStatus'];
    if (status == null) return null;
    if (status == 'PENDING_APPROVAL' || status == 'APPROVAL_BLOCKED') {
      return status as String;
    }
    throw const FormatException('The payslip release status is invalid.');
  }

  Future<String?> releasePayslip(
    String payslipId, {
    String? payrollRunId,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/payslips/$payslipId/release',
      body: const {},
    );
    final decoded = _decodeJson(response);
    await load('payslips', payrollRunId: payrollRunId);
    return _payslipReleaseStatus(decoded['payslip']);
  }

  Future<void> withdrawPayslip(String payslipId, {String? payrollRunId}) async {
    final response = await apiClient.post(
      '/api/v1/hr/payslips/$payslipId/withdraw',
      body: const {},
    );
    _decodeJson(response);
    await load('payslips', payrollRunId: payrollRunId);
  }

  Future<Map<String, dynamic>> getPayslipVersions(String payslipId) async {
    final response = await apiClient.get(
      '/api/v1/hr/payslips/$payslipId/versions',
    );
    final decoded = _decodeJson(response);
    final versions = decoded['versions'];
    final releaseHistory = decoded['releaseHistory'];
    if (decoded['activeDocumentVersion'] is! num ||
        versions is! List ||
        versions.any((version) => version is! Map) ||
        releaseHistory is! List ||
        releaseHistory.any((event) => event is! Map)) {
      throw const FormatException(
        'The payslip version history response is invalid.',
      );
    }
    return {
      ...decoded,
      'versions': versions
          .map((version) => Map<String, dynamic>.from(version as Map))
          .toList(),
      'releaseHistory': releaseHistory
          .map((event) => Map<String, dynamic>.from(event as Map))
          .toList(),
    };
  }

  Future<Map<String, dynamic>> createPayslipCorrection({
    required String payslipId,
    required int expectedDocumentVersion,
    required String idempotencyKey,
    required String reason,
    required Map<String, String> changes,
    String? payrollRunId,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/payslips/$payslipId/corrections',
      body: {
        'expectedDocumentVersion': expectedDocumentVersion,
        'idempotencyKey': idempotencyKey,
        'reason': reason,
        'changes': changes,
      },
    );
    final decoded = _decodeJson(response);
    final correction = decoded['correction'];
    if (correction is! Map ||
        correction['documentVersion'] is! num ||
        correction['status'] is! String) {
      throw const FormatException(
        'The payslip correction response is invalid.',
      );
    }
    await load('payslips', payrollRunId: payrollRunId);
    return Map<String, dynamic>.from(correction);
  }

  Future<String?> releasePayslipCorrection({
    required String payslipId,
    required int documentVersion,
    String? payrollRunId,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/payslips/$payslipId/versions/$documentVersion/release',
      body: const {},
    );
    final decoded = _decodeJson(response);
    final payslip = decoded['payslip'];
    if (payslip is! Map ||
        payslip['documentVersion'] is! num ||
        payslip['status'] is! String) {
      throw const FormatException(
        'The payslip version release response is invalid.',
      );
    }
    await load('payslips', payrollRunId: payrollRunId);
    return _payslipReleaseStatus(payslip);
  }

  Future<String?> releasePayrollRunPayslips(
    String payrollRunId, {
    List<String>? payslipIds,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$payrollRunId/payslips/release',
      body: {if (payslipIds != null) 'payslipIds': payslipIds},
    );
    final decoded = _decodeJson(response);
    await load('payrollRuns');
    final payslips = decoded['payslips'];
    if (payslips is! List || payslips.isEmpty) {
      throw const FormatException(
        'The payroll payslip release response is invalid.',
      );
    }
    final statuses = payslips.map(_payslipReleaseStatus).toList();
    if (statuses.contains('APPROVAL_BLOCKED')) {
      return 'APPROVAL_BLOCKED';
    }
    if (statuses.contains('PENDING_APPROVAL')) {
      return 'PENDING_APPROVAL';
    }
    return null;
  }

  Future<void> withdrawPayrollRunPayslips(
    String payrollRunId, {
    List<String>? payslipIds,
  }) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$payrollRunId/payslips/withdraw',
      body: {if (payslipIds != null) 'payslipIds': payslipIds},
    );
    _decodeJson(response);
    await load('payrollRuns');
  }

  Future<Map<String, dynamic>?> getPayslipReleasePolicy() async {
    final response = await apiClient.get(
      '/api/v1/hr/payroll/payslip-release-policy',
    );
    final decoded = _decodeJson(response);
    final policy = decoded['policy'];
    return policy is Map ? Map<String, dynamic>.from(policy) : null;
  }

  Future<void> updatePayslipReleasePolicy(
    bool separationOfDutiesEnabled,
  ) async {
    final response = await apiClient.put(
      '/api/v1/hr/payroll/payslip-release-policy',
      body: {'separationOfDutiesEnabled': separationOfDutiesEnabled},
    );
    _decodeJson(response);
  }

  Future<void> postPayrollToFinance(String runId) async {
    final response = await apiClient.post(
      '/api/v1/hr/payroll-runs/$runId/post-finance',
      body: const {},
    );
    _decodeJson(response);
    await load('financePostings', payrollRunId: runId);
  }

  // Stage F: Training, Compliance, Analytics
  Future<void> completeTraining(String enrollmentId, {double? score}) async {
    final response = await apiClient.post(
      '/api/v1/hr/training-enrollments/$enrollmentId/complete',
      body: {if (score != null) 'score': score},
    );
    _decodeJson(response);
    await load('trainingEnrollments');
  }

  Future<Map<String, dynamic>> runComplianceSweep({int days = 30}) async {
    final response = await apiClient.post(
      '/api/v1/hr/compliance/sweep',
      body: {'days': days},
    );
    final decoded = _decodeJson(response);
    await load('complianceTasks');
    return Map<String, dynamic>.from((decoded['result'] as Map?) ?? const {});
  }

  Future<void> loadWorkforceSummary() async {
    final response = await apiClient.get('/api/v1/hr/analytics/workforce');
    workforceSummary = _decodeJson(response);
    notifyListeners();
  }

  Future<void> loadAnalyticsReport(
    String report, {
    String? startDate,
    String? endDate,
  }) async {
    final query = Uri(
      queryParameters: {
        if (startDate != null && startDate.isNotEmpty) 'startDate': startDate,
        if (endDate != null && endDate.isNotEmpty) 'endDate': endDate,
      },
    ).query;
    final response = await apiClient.get('/api/v1/hr/analytics/$report?$query');
    final decoded = _decodeJson(response);
    analyticsRows = ((decoded['items'] as List?) ?? const [])
        .map((x) => Map<String, dynamic>.from(x as Map))
        .toList();
    notifyListeners();
  }
}
