import 'package:flutter/material.dart';
import 'package:get_it/get_it.dart';

import '../../core/auth/auth_service.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class EmployeeSelfServiceScreen extends StatefulWidget {
  const EmployeeSelfServiceScreen({super.key});

  @override
  State<EmployeeSelfServiceScreen> createState() =>
      _EmployeeSelfServiceScreenState();
}

class _EmployeeSelfServiceScreenState extends State<EmployeeSelfServiceScreen> {
  late final HrService _service;
  late final AuthService _auth;
  bool _submittingRequest = false;

  @override
  void initState() {
    super.initState();
    _service = GetIt.I<HrService>();
    _auth = GetIt.I<AuthService>();
    _service.addListener(_onChanged);
    WidgetsBinding.instance.addPostFrameCallback((_) => _service.loadEss());
  }

  @override
  void dispose() {
    _service.removeListener(_onChanged);
    super.dispose();
  }

  void _onChanged() {
    if (mounted) setState(() {});
  }

  String _payslipSubtitle(Map<dynamic, dynamic> item) {
    final metadata = item['display_metadata'];
    final correctionDetails = metadata is Map
        ? [metadata['description'], metadata['remarks']]
              .where((value) => value != null && value.toString().isNotEmpty)
              .join(' · ')
        : '';
    final amounts = 'Gross ${item['gross'] ?? 0} · Net ${item['net'] ?? 0}';
    return correctionDetails.isEmpty
        ? amounts
        : '$amounts · $correctionDetails';
  }

  Future<void> _submitRequest() async {
    if (_submittingRequest) return;
    final values = await showHrFormDialog(
      context,
      title: 'Submit Self-Service Request',
      fields: const [
        HrFieldSpec(
          key: 'requestType',
          label: 'Request Type',
          required: true,
          initialValue: 'PROFILE_UPDATE',
        ),
        HrFieldSpec(
          key: 'notes',
          label: 'Details',
          required: true,
          multiline: true,
        ),
      ],
    );
    if (values == null || !mounted) return;
    setState(() => _submittingRequest = true);
    try {
      await _service.createEssEmployeeRequest(
        requestType: values['requestType']!,
        notes: values['notes']!,
      );
      if (mounted) showHrSnackBar(context, 'Employee request submitted');
    } catch (error) {
      if (mounted) {
        showHrSnackBar(
          context,
          error.toString().replaceFirst('Exception: ', ''),
          isError: true,
        );
      }
    } finally {
      if (mounted) setState(() => _submittingRequest = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final profile = _service.essProfile;
    final employee = profile?['employee'] as Map<String, dynamic>?;
    final requests = (profile?['requests'] as List?) ?? const [];
    final balances = (profile?['leaveBalances'] as List?) ?? const [];
    final leaveHistory = (profile?['leaveHistory'] as List?) ?? const [];
    final attendance = (profile?['attendance'] as List?) ?? const [];
    final shifts = (profile?['shifts'] as List?) ?? const [];
    final payslips = (profile?['payslips'] as List?) ?? const [];

    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Employee Self-Service',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
            ),
            IconButton(
              tooltip: 'Refresh profile',
              onPressed: _service.loadEss,
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        if (_service.loading && profile == null)
          const Center(child: CircularProgressIndicator())
        else if (_service.error != null && profile == null)
          HrEmptyOrErrorState(
            loading: false,
            error: _service.error,
            isEmpty: true,
            emptyMessage: '',
            onRetry: _service.loadEss,
          )
        else ...[
          if (employee != null)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      employee['preferred_name']?.toString() ??
                          hrDisplayName(employee),
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    Text('Employee number: ${employee['employee_no'] ?? ''}'),
                    Text(
                      'Branch: ${employee['branch_name'] ?? ''} · '
                      'Department: ${employee['department_name'] ?? ''}',
                    ),
                    Text('Designation: ${employee['designation'] ?? ''}'),
                    if (employee['reporting_manager'] != null)
                      Text(
                        'Reporting manager: ${employee['reporting_manager']}',
                      ),
                    if (employee['employment_type'] != null)
                      Text('Employment type: ${employee['employment_type']}'),
                    Text('Employment: ${employee['employment_status'] ?? ''}'),
                    if (employee['joining_date'] != null)
                      Text('Joining date: ${employee['joining_date']}'),
                    if (employee['date_of_birth'] != null)
                      Text('Date of birth: ${employee['date_of_birth']}'),
                    if (employee['work_email'] != null)
                      Text('Work email: ${employee['work_email']}'),
                    if (employee['personal_email'] != null)
                      Text('Personal email: ${employee['personal_email']}'),
                    if (employee['phone'] != null)
                      Text('Phone: ${employee['phone']}'),
                    if (employee['address'] != null)
                      Text('Address: ${employee['address']}'),
                  ],
                ),
              ),
            ),
          if (_auth.hasPermission('ess.employee_request.create') &&
              _auth.hasPermission('ess.employee_request.submit'))
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton.icon(
                onPressed: _submittingRequest ? null : _submitRequest,
                icon: _submittingRequest
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.send_outlined),
                label: Text(
                  _submittingRequest
                      ? 'Submitting request...'
                      : 'Submit Self-Service Request',
                ),
              ),
            ),
          if (balances.isNotEmpty)
            _recordList(
              'Leave balances',
              balances,
              titleFor: (item) =>
                  '${item['name'] ?? item['code'] ?? 'Leave'} · ${item['year'] ?? ''}',
              subtitle: (item) =>
                  'Opening ${item['opening'] ?? 0} · Accrued ${item['accrued'] ?? 0} · '
                  'Used ${item['used'] ?? 0} · Encased ${item['encashed'] ?? 0}',
            ),
          if (leaveHistory.isNotEmpty)
            _recordList(
              'My leave requests',
              leaveHistory,
              titleFor: (item) =>
                  '${item['start_date'] ?? ''} – ${item['end_date'] ?? ''}',
              subtitle: (item) =>
                  '${item['status'] ?? 'UNKNOWN'} · ${item['days'] ?? 0} days',
            ),
          if (attendance.isNotEmpty)
            _recordList(
              'Recent attendance',
              attendance,
              titleFor: (item) =>
                  '${item['attendance_date'] ?? ''} · ${item['status'] ?? ''}',
              subtitle: (item) =>
                  'In ${item['check_in'] ?? '—'} · Out ${item['check_out'] ?? '—'}',
            ),
          if (shifts.isNotEmpty)
            _recordList(
              'Assigned shifts',
              shifts,
              titleFor: (item) => '${item['name'] ?? 'Shift'}',
              subtitle: (item) =>
                  '${item['start_time'] ?? '—'}–${item['end_time'] ?? '—'}'
                  '${item['cross_midnight'] == true ? ' · Overnight' : ''} · '
                  'Effective ${item['effective_from'] ?? 'unknown'} · '
                  'Until ${item['effective_to'] ?? 'not set'}',
            ),
          if (payslips.isNotEmpty)
            _recordList(
              'Released payslips',
              payslips,
              titleFor: (item) =>
                  'Payslip version ${item['document_version'] ?? 1} · '
                  '${item['created_at'] ?? ''}',
              subtitle: _payslipSubtitle,
            ),
          if (requests.isNotEmpty)
            _recordList(
              'My requests',
              requests,
              titleFor: (item) => '${item['request_type'] ?? ''}',
              subtitle: (item) =>
                  '${item['status'] ?? 'PENDING'} · ${item['requested_at'] ?? ''}',
            ),
          if (_service.error != null) Text(_service.error!),
        ],
      ],
    );
  }

  Widget _recordList(
    String title,
    List records, {
    required String Function(Map item) titleFor,
    required String Function(Map item) subtitle,
  }) => ExpansionTile(
    title: Text('$title (${records.length})'),
    children: [
      for (final record in records)
        if (record is Map)
          ListTile(
            title: Text(titleFor(record)),
            subtitle: Text(subtitle(record)),
          ),
    ],
  );
}
