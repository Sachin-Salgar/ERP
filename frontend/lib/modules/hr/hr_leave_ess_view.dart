import 'package:flutter/material.dart';

import '../../core/auth/auth_service.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class HrLeaveEssView extends StatefulWidget {
  final HrService service;
  final AuthService auth;

  const HrLeaveEssView({super.key, required this.service, required this.auth});

  @override
  State<HrLeaveEssView> createState() => _HrLeaveEssViewState();
}

class _HrLeaveEssViewState extends State<HrLeaveEssView> {
  String _section = 'leaveRequests';

  static const _sections = <Map<String, String>>[
    {'key': 'leaveRequests', 'label': 'Leave Requests'},
    {'key': 'leaveBalances', 'label': 'Leave Balances'},
    {'key': 'leaveTypes', 'label': 'Leave Types'},
    {'key': 'leavePolicies', 'label': 'Policies'},
    {'key': 'calendar', 'label': 'Leave Calendar'},
    {'key': 'ess', 'label': 'My ESS'},
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadSection());
  }

  Future<void> _loadSection() async {
    if (_section == 'calendar') {
      await _run(() => widget.service.loadLeaveCalendar(), silent: true);
    } else if (_section == 'ess') {
      await widget.service.loadEss();
    } else {
      await widget.service.load(_section);
    }
  }

  Future<void> _run(
    Future<void> Function() fn, {
    String? ok,
    bool silent = false,
  }) async {
    try {
      await fn();
      if (!silent && ok != null && mounted) showHrSnackBar(context, ok);
    } catch (e) {
      if (mounted) {
        showHrSnackBar(
          context,
          e.toString().replaceFirst('Exception: ', ''),
          isError: true,
        );
      }
    }
  }

  Future<void> _createLeaveRequest() async {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Apply for Leave',
      submitLabel: 'Create Request',
      fields: [
        const HrFieldSpec(
          key: 'employee_id',
          label: 'Employee ID',
          required: true,
        ),
        const HrFieldSpec(
          key: 'leave_type_id',
          label: 'Leave Type ID',
          required: true,
        ),
        HrFieldSpec(
          key: 'start_date',
          label: 'Start Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        HrFieldSpec(
          key: 'end_date',
          label: 'End Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(
          key: 'days',
          label: 'Days',
          required: true,
          initialValue: '1',
        ),
        const HrFieldSpec(key: 'reason', label: 'Reason', multiline: true),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.create('leaveRequests', {
        ...values,
        'days': double.tryParse(values['days']!) ?? 1,
      }),
      ok: 'Leave request created',
    );
  }

  Future<void> _createLeaveType() async {
    final values = await showHrFormDialog(
      context,
      title: 'Create Leave Type',
      fields: const [
        HrFieldSpec(key: 'code', label: 'Code', required: true),
        HrFieldSpec(key: 'name', label: 'Name', required: true),
        HrFieldSpec(
          key: 'accrual_method',
          label: 'Accrual Method (NONE / ANNUAL / MONTHLY)',
          required: true,
          initialValue: 'ANNUAL',
        ),
        HrFieldSpec(
          key: 'annual_entitlement',
          label: 'Annual Entitlement Days',
          required: true,
          initialValue: '12',
        ),
        HrFieldSpec(
          key: 'carry_forward_limit',
          label: 'Carry-Forward Limit',
          initialValue: '5',
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.create('leaveTypes', {
        ...values,
        'annual_entitlement':
            double.tryParse(values['annual_entitlement']!) ?? 0,
        if (values['carry_forward_limit'] != null)
          'carry_forward_limit':
              double.tryParse(values['carry_forward_limit']!) ?? 0,
      }),
      ok: 'Leave type created',
    );
  }

  Future<void> _initializeBalances() async {
    final yearStr = DateTime.now().year.toString();
    final values = await showHrFormDialog(
      context,
      title: 'Initialize Employee Leave Balances',
      submitLabel: 'Initialize',
      fields: [
        const HrFieldSpec(
          key: 'employeeId',
          label: 'Employee ID',
          required: true,
        ),
        HrFieldSpec(
          key: 'year',
          label: 'Year',
          required: true,
          initialValue: yearStr,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.initializeLeaveBalances(
        values['employeeId']!,
        int.tryParse(values['year']!) ?? DateTime.now().year,
      ),
      ok: 'Leave balances initialized',
    );
  }

  Future<void> _cancelLeave(String id) async {
    final values = await showHrFormDialog(
      context,
      title: 'Cancel Leave Request',
      submitLabel: 'Cancel Leave',
      fields: const [
        HrFieldSpec(
          key: 'reason',
          label: 'Cancellation Reason',
          required: true,
          multiline: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.cancelLeave(id, values['reason']!),
      ok: 'Leave request cancelled',
    );
  }

  Future<void> _createEmployeeRequest() async {
    final empId = widget.service.essProfile?['employee']?['id']?.toString();
    final values = await showHrFormDialog(
      context,
      title: 'Submit Employee Request',
      fields: [
        HrFieldSpec(
          key: 'employee_id',
          label: 'Employee ID',
          required: true,
          initialValue: empId,
        ),
        const HrFieldSpec(
          key: 'request_type',
          label: 'Request Type',
          required: true,
          initialValue: 'PROFILE_UPDATE',
        ),
        const HrFieldSpec(
          key: 'notes',
          label: 'Details',
          required: true,
          multiline: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(() async {
      final created = await widget.service.create('employeeRequests', {
        'employee_id': values['employee_id'],
        'request_type': values['request_type'],
        'payload': {'notes': values['notes']},
      });
      final id = created['id']?.toString();
      if (id != null && id.isNotEmpty) {
        await widget.service.submit('employeeRequests', id);
      }
      await widget.service.loadEss();
    }, ok: 'Employee request submitted');
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final s in _sections)
              ChoiceChip(
                label: Text(s['label']!),
                selected: _section == s['key'],
                onSelected: (_) {
                  setState(() => _section = s['key']!);
                  _loadSection();
                },
              ),
          ],
        ),
        const SizedBox(height: 12),
        if (_section == 'leaveRequests') _buildLeaveRequests(context),
        if (_section == 'leaveBalances') _buildLeaveBalances(context),
        if (_section == 'leaveTypes') _buildLeaveTypes(context),
        if (_section == 'leavePolicies') _buildLeavePolicies(context),
        if (_section == 'calendar') _buildCalendar(context),
        if (_section == 'ess') _buildEss(context),
      ],
    );
  }

  Widget _buildLeaveRequests(BuildContext context) {
    final rows = widget.service.data['leaveRequests'] ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          children: [
            if (widget.auth.hasPermission('hr.leave_request.create'))
              FilledButton.icon(
                onPressed: _createLeaveRequest,
                icon: const Icon(Icons.add),
                label: const Text('Apply Leave'),
              ),
            IconButton(
              onPressed: () => widget.service.load('leaveRequests'),
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        const SizedBox(height: 12),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No leave requests found.',
          onRetry: () => widget.service.load('leaveRequests'),
        ),
        for (final row in rows)
          Card(
            child: ListTile(
              title: Text(
                '${row['start_date'] ?? ''} to ${row['end_date'] ?? ''} (${row['days'] ?? 0}d)',
              ),
              subtitle: Text(
                'Employee: ${row['employee_id'] ?? ''} • ${row['reason'] ?? ''}',
              ),
              trailing: Wrap(
                spacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  HrStatusBadge(status: row['status']?.toString() ?? 'PENDING'),
                  if (const {
                        'PENDING',
                        'DRAFT',
                        'CORRECTION',
                      }.contains(row['status']?.toString()) &&
                      widget.auth.hasPermission('hr.leave_request.update'))
                    IconButton(
                      tooltip: 'Submit for approval',
                      icon: const Icon(Icons.approval),
                      onPressed: () => _run(
                        () => widget.service.submit(
                          'leaveRequests',
                          row['id'].toString(),
                        ),
                        ok: 'Leave submitted for approval',
                      ),
                    ),
                  if (const {
                        'PENDING',
                        'SUBMITTED',
                        'APPROVED',
                      }.contains(row['status']?.toString()) &&
                      widget.auth.hasPermission('hr.leave_cancellation.create'))
                    IconButton(
                      tooltip: 'Cancel leave',
                      icon: const Icon(Icons.cancel_outlined),
                      onPressed: () => _cancelLeave(row['id'].toString()),
                    ),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildLeaveBalances(BuildContext context) {
    final rows = widget.service.data['leaveBalances'] ?? const [];
    final year = DateTime.now().year;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            if (widget.auth.hasPermission('hr.leave_balance.create'))
              FilledButton.icon(
                onPressed: _initializeBalances,
                icon: const Icon(Icons.playlist_add_check),
                label: const Text('Initialize Balances'),
              ),
            if (widget.auth.hasPermission('hr.leave_accrual_run.create'))
              FilledButton.tonal(
                onPressed: () => _run(
                  () => widget.service.runLeaveAccrual(year),
                  ok: 'Annual accrual run completed for $year',
                ),
                child: Text('Run $year Accrual'),
              ),
            if (widget.auth.hasPermission('hr.leave_policy_run.create'))
              OutlinedButton(
                onPressed: () => _run(
                  () => widget.service.runLeavePolicy(year),
                  ok: 'Leave policy carry-forward run completed for $year',
                ),
                child: const Text('Apply Policy Carry-Forward'),
              ),
          ],
        ),
        const SizedBox(height: 12),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No leave balances initialized.',
        ),
        for (final row in rows)
          Card(
            child: ListTile(
              title: Text(
                'Employee ${row['employee_id'] ?? ''} • Year ${row['year'] ?? ''}',
              ),
              subtitle: Text(
                'Opening: ${row['opening'] ?? 0} • Accrued: ${row['accrued'] ?? 0} • Used: ${row['used'] ?? 0} • Encashed: ${row['encashed'] ?? 0}',
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildLeaveTypes(BuildContext context) {
    final rows = widget.service.data['leaveTypes'] ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.auth.hasPermission('hr.leave_type.create'))
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton.icon(
              onPressed: _createLeaveType,
              icon: const Icon(Icons.add),
              label: const Text('New Leave Type'),
            ),
          ),
        const SizedBox(height: 12),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No leave types configured.',
        ),
        for (final row in rows)
          Card(
            child: ListTile(
              title: Text('${row['code'] ?? ''} — ${row['name'] ?? ''}'),
              subtitle: Text(
                'Accrual: ${row['accrual_method'] ?? '-'} • Entitlement: ${row['annual_entitlement'] ?? 0}d',
              ),
              trailing: HrStatusBadge(
                status: row['status']?.toString() ?? 'ACTIVE',
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildLeavePolicies(BuildContext context) {
    final rows = widget.service.data['leavePolicies'] ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No leave policies configured.',
        ),
        for (final row in rows)
          Card(
            child: ListTile(
              title: Text('${row['name'] ?? ''}'),
              subtitle: Text(
                'Min service: ${row['min_service_days'] ?? 0}d • Max consecutive: ${row['max_consecutive_days'] ?? 'Unlimited'}',
              ),
              trailing: HrStatusBadge(
                status: row['status']?.toString() ?? 'ACTIVE',
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildCalendar(BuildContext context) {
    final rows = widget.service.leaveCalendar;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (rows.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: Text('No approved leaves on calendar.')),
            ),
          ),
        for (final row in rows)
          Card(
            child: ListTile(
              title: Text(
                '${row['employee_no'] ?? ''} ${row['first_name'] ?? ''} ${row['last_name'] ?? ''}',
              ),
              subtitle: Text(
                '${row['leave_name'] ?? ''}: ${row['start_date'] ?? ''} to ${row['end_date'] ?? ''} (${row['days'] ?? 0}d)',
              ),
              trailing: const HrStatusBadge(status: 'APPROVED'),
            ),
          ),
      ],
    );
  }

  Widget _buildEss(BuildContext context) {
    final ess = widget.service.essProfile;
    if (widget.service.loading && ess == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (widget.service.error != null && ess == null) {
      return HrEmptyOrErrorState(
        loading: false,
        error: widget.service.error,
        isEmpty: true,
        emptyMessage: '',
        onRetry: widget.service.loadEss,
      );
    }
    final emp = ess?['employee'] as Map<String, dynamic>?;
    final balances = (ess?['leaveBalances'] as List?) ?? const [];
    final payslips = (ess?['payslips'] as List?) ?? const [];
    final requests = (ess?['requests'] as List?) ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.auth.hasPermission('hr.employee_request.create'))
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton.icon(
              onPressed: _createEmployeeRequest,
              icon: const Icon(Icons.send_outlined),
              label: const Text('Submit Self-Service Request'),
            ),
          ),
        const SizedBox(height: 12),
        if (emp != null)
          Card(
            child: ListTile(
              title: Text(hrDisplayName(emp)),
              subtitle: Text(
                '${emp['employee_no'] ?? ''} • ${emp['work_email'] ?? emp['personal_email'] ?? ''}',
              ),
              trailing: HrStatusBadge(
                status: emp['employment_status']?.toString() ?? 'ACTIVE',
              ),
            ),
          ),
        const SizedBox(height: 8),
        Text(
          'My Leave Balances (${balances.length}) • Recent Payslips (${payslips.length}) • Requests (${requests.length})',
          style: Theme.of(context).textTheme.titleSmall,
        ),
        for (final r in requests)
          Card(
            child: ListTile(
              title: Text('${r['request_type'] ?? ''}'),
              subtitle: Text('${r['requested_at'] ?? ''}'),
              trailing: HrStatusBadge(
                status: r['status']?.toString() ?? 'PENDING',
              ),
            ),
          ),
      ],
    );
  }
}
