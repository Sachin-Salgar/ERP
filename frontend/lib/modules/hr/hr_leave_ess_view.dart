import 'dart:convert';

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
    {'key': 'leaveRequestModifications', 'label': 'Modification Requests'},
    {'key': 'approvalInbox', 'label': 'Leave Approval Inbox'},
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadSection());
  }

  Future<void> _loadSection() async {
    if (_section == 'calendar') {
      await _run(() async {
        await Future.wait([
          widget.service.loadLeaveCalendar(),
          widget.service.loadAllRecords('leaveCalendarDefinitions'),
          widget.service.loadAllRecords('leaveCalendarAssignments'),
          widget.service.loadAllRecords('employees'),
        ]);
      }, silent: true);
    } else if (_section == 'approvalInbox') {
      await _run(() async {
        await widget.service.loadWorkflowTasks();
      }, silent: true);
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
          key: 'duration_kind',
          label: 'Duration',
          required: true,
          initialValue: 'FULL_DAY',
          options: [
            HrSelectOption(value: 'FULL_DAY', label: 'Full Day'),
            HrSelectOption(value: 'FIRST_HALF', label: 'First Half'),
            HrSelectOption(value: 'SECOND_HALF', label: 'Second Half'),
            HrSelectOption(value: 'HOURLY', label: 'Hourly'),
            HrSelectOption(value: 'MIXED', label: 'Mixed'),
          ],
        ),
        const HrFieldSpec(
          key: 'hourly_start_time',
          label: 'Hourly Start (HH:mm)',
          hint: '09:00',
        ),
        const HrFieldSpec(
          key: 'hourly_end_time',
          label: 'Hourly End (HH:mm)',
          hint: '13:00',
        ),
        const HrFieldSpec(
          key: 'mixed_leave_segments_json',
          label: 'Mixed Segments (JSON)',
          hint: '[{"date":"2026-12-30","leave_type_id":"...","duration_kind":"FIRST_HALF","duration_days":0.5}]',
          multiline: true,
        ),
        const HrFieldSpec(key: 'reason', label: 'Reason', multiline: true),
      ],
    );
    if (values == null) return;
    await _run(() async {
      final calculation = await widget.service.calculateLeaveWorkingDays(
        employeeId: values['employee_id']!,
        startDate: values['start_date']!,
        endDate: values['end_date']!,
      );
      await widget.service.create('leaveRequests', {
        ...values,
        'days': (calculation['workingDays'] as num).toDouble(),
        'duration_kind': values['duration_kind'] ?? 'FULL_DAY',
        if (values['duration_kind'] == 'HOURLY') ...{
          'hourly_start_time': values['hourly_start_time'],
          'hourly_end_time': values['hourly_end_time'],
        },
        if (values['duration_kind'] == 'FIRST_HALF') 'first_half': true,
        if (values['duration_kind'] == 'SECOND_HALF') 'second_half': true,
        if (values['duration_kind'] == 'MIXED')
          'mixed_leave_segments': jsonDecode(
            values['mixed_leave_segments_json'] ?? '[]',
          ),
      });
    }, ok: 'Leave request created');
  }

  Future<void> _createLeaveType() async {
    late final List<Map<String, dynamic>> catalog;
    try {
      catalog = await widget.service.loadLeaveStandardCatalog();
    } catch (e) {
      if (mounted)
        showHrSnackBar(
          context,
          e.toString().replaceFirst('Exception: ', ''),
          isError: true,
        );
      return;
    }
    final values = await showHrFormDialog(
      context,
      title: 'Create Leave Type',
      fields: [
        HrFieldSpec(
          key: 'standard_code',
          label: 'Standard Leave Type',
          options: [
            const HrSelectOption(value: '', label: 'Custom leave type'),
            ...catalog.map((item) {
              final code = item['code']?.toString() ?? '';
              final name = item['name']?.toString() ?? code;
              return HrSelectOption(value: code, label: '$name ($code)');
            }),
          ],
        ),
        const HrFieldSpec(key: 'code', label: 'Code', required: true),
        const HrFieldSpec(key: 'name', label: 'Name', required: true),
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
          numberKind: HrNumberFieldKind.decimal,
        ),
        HrFieldSpec(
          key: 'carry_forward_limit',
          label: 'Carry-Forward Limit',
          initialValue: '5',
          numberKind: HrNumberFieldKind.decimal,
        ),
        const HrFieldSpec(
          key: 'carry_forward_mode',
          label: 'Carry-Forward Mode (NONE / FULL / LIMITED / LIMITED_EXPIRY)',
          initialValue: 'NONE',
        ),
        const HrFieldSpec(
          key: 'insufficient_balance_mode',
          label: 'Insufficient Balance (REJECT / NEGATIVE / LWP)',
          initialValue: 'REJECT',
        ),
        const HrFieldSpec(
          key: 'allow_half_day',
          label: 'Allow Half-Day',
          initialValue: 'false',
          booleanField: true,
        ),
        const HrFieldSpec(
          key: 'allow_hourly',
          label: 'Allow Hourly Leave',
          initialValue: 'false',
          booleanField: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.create('leaveTypes', {
        ...values,
        if (values['standard_code'] == null || values['standard_code']!.isEmpty)
          'standard_code': null,
        'annual_entitlement': double.parse(values['annual_entitlement']!),
        if (values['carry_forward_limit'] != null)
          'carry_forward_limit': double.parse(values['carry_forward_limit']!),
        'allow_half_day': values['allow_half_day'] == 'true',
        'allow_hourly': values['allow_hourly'] == 'true',
        'carry_forward_mode': (values['carry_forward_mode'] ?? 'NONE')
            .toUpperCase(),
        'insufficient_balance_mode':
            (values['insufficient_balance_mode'] ?? 'REJECT').toUpperCase(),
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
          numberKind: HrNumberFieldKind.integer,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.initializeLeaveBalances(
        values['employeeId']!,
        int.parse(values['year']!),
      ),
      ok: 'Leave balances initialized',
    );
  }

  Future<void> _setEntitlementOverride() async {
    final options = await loadHrReferenceOptions(
      auth: widget.auth,
      service: widget.service,
      references: {
        'employeeId': {'resource': 'employees', 'permission': 'hr.employee'},
        'leaveTypeId': {
          'resource': 'leaveTypes',
          'permission': 'hr.leave_type',
        },
      },
    );
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Set Employee Leave Entitlement',
      submitLabel: 'Save Override',
      fields: [
        HrFieldSpec(
          key: 'employeeId',
          label: 'Employee',
          required: true,
          options: options['employeeId'],
        ),
        HrFieldSpec(
          key: 'leaveTypeId',
          label: 'Leave Type',
          required: true,
          options: options['leaveTypeId'],
        ),
        const HrFieldSpec(
          key: 'entitlementDays',
          label: 'Entitlement Days',
          required: true,
          numberKind: HrNumberFieldKind.decimal,
        ),
        HrFieldSpec(
          key: 'effectiveFrom',
          label: 'Effective From (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(
          key: 'effectiveTo',
          label: 'Effective To (YYYY-MM-DD)',
        ),
        const HrFieldSpec(
          key: 'reason',
          label: 'Reason',
          required: true,
          multiline: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.setLeaveEntitlementOverride(
        employeeId: values['employeeId']!,
        leaveTypeId: values['leaveTypeId']!,
        entitlementDays: double.parse(values['entitlementDays']!),
        effectiveFrom: values['effectiveFrom']!,
        effectiveTo: values['effectiveTo'],
        reason: values['reason']!,
      ),
      ok: 'Employee leave entitlement saved',
    );
  }

  Future<void> _rejectLeaveModification(String id) async {
    final values = await showHrFormDialog(
      context,
      title: 'Reject Leave Modification',
      submitLabel: 'Reject',
      fields: const [
        HrFieldSpec(
          key: 'reason',
          label: 'Rejection Reason',
          required: true,
          multiline: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.rejectLeaveModification(id, values['reason']!),
      ok: 'Leave modification rejected',
    );
  }

  Future<void> _modifyLeave(Map<String, dynamic> request) async {
    final options = await loadHrReferenceOptions(
      auth: widget.auth,
      service: widget.service,
      references: {
        'leaveTypeId': {
          'resource': 'leaveTypes',
          'permission': 'hr.leave_type',
        },
      },
    );
    final values = await showHrFormDialog(
      context,
      title: 'Request Leave Modification',
      submitLabel: 'Submit Modification',
      fields: [
        HrFieldSpec(
          key: 'leaveTypeId',
          label: 'Leave Type',
          required: true,
          options: options['leaveTypeId'],
          initialValue: request['leave_type_id']?.toString(),
        ),
        HrFieldSpec(
          key: 'startDate',
          label: 'Start Date (YYYY-MM-DD)',
          required: true,
          initialValue: request['start_date']?.toString(),
        ),
        HrFieldSpec(
          key: 'endDate',
          label: 'End Date (YYYY-MM-DD)',
          required: true,
          initialValue: request['end_date']?.toString(),
        ),
        if (request['is_mixed'] == true)
          HrFieldSpec(
            key: 'segmentsJson',
            label: 'Mixed Segments (JSON)',
            required: true,
            multiline: true,
            initialValue: jsonEncode(request['mixed_leave_segments'] ?? []),
          ),
        const HrFieldSpec(
          key: 'reason',
          label: 'Modification Reason',
          required: true,
          multiline: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.createLeaveModification(
        leaveRequestId: request['id'].toString(),
        leaveTypeId: values['leaveTypeId']!,
        startDate: values['startDate']!,
        endDate: values['endDate']!,
        reason: values['reason']!,
        segments: request['is_mixed'] == true
            ? (jsonDecode(values['segmentsJson'] ?? '[]') as List)
                  .map((segment) => Map<String, dynamic>.from(segment as Map))
                  .toList()
            : null,
      ),
      ok: 'Leave modification submitted',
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
        if (_section == 'leaveRequestModifications')
          _buildLeaveModifications(context),
        if (_section == 'approvalInbox') _buildWorkflowApprovalInbox(context),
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
                'Employee: ${row['employee_id'] ?? ''} • ${row['reason'] ?? ''}'
                '${row['is_mixed'] == true ? ' • Mixed segments: ${row['mixed_leave_segments'] ?? '[]'}' : ''}',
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
                      widget.auth.hasPermission('hr.leave_request.update'))
                    IconButton(
                      tooltip: 'Request leave modification',
                      icon: const Icon(Icons.edit_calendar_outlined),
                      onPressed: () => _modifyLeave(row),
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

  Widget _buildWorkflowApprovalInbox(BuildContext context) {
    final tasks = widget.service.workflowTasks;
    final leaveTasks = tasks
        .where((task) => task['documentType'] == 'HR_LEAVE_REQUEST')
        .toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            IconButton(
              onPressed: () =>
                  _run(() => widget.service.loadWorkflowTasks(), silent: true),
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        HrEmptyOrErrorState(
          loading: widget.service.loading && leaveTasks.isEmpty,
          error: widget.service.error,
          isEmpty: leaveTasks.isEmpty,
          emptyMessage: 'No leave approval tasks assigned.',
          onRetry: () async {
            await widget.service.loadWorkflowTasks();
          },
        ),
        for (final task in leaveTasks)
          Card(
            child: ListTile(
              title: Text('Leave request ${task['documentId'] ?? ''}'),
              subtitle: Text(
                'Task ${task['taskId'] ?? ''} • Level ${task['levelNumber'] ?? ''}',
              ),
              trailing: Wrap(
                spacing: 6,
                children: [
                  FilledButton.tonal(
                    onPressed: () => _run(
                      () => widget.service.decideWorkflowTask(
                        instanceId: task['instanceId'].toString(),
                        taskId: task['taskId'].toString(),
                        decision: 'APPROVE',
                        documentVersion: (task['documentVersion'] as num)
                            .toInt(),
                      ),
                      ok: 'Leave approved',
                    ),
                    child: const Text('Approve'),
                  ),
                  OutlinedButton(
                    onPressed: () => _run(
                      () => widget.service.decideWorkflowTask(
                        instanceId: task['instanceId'].toString(),
                        taskId: task['taskId'].toString(),
                        decision: 'REJECT',
                        documentVersion: (task['documentVersion'] as num)
                            .toInt(),
                      ),
                      ok: 'Leave rejected',
                    ),
                    child: const Text('Reject'),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildLeaveModifications(BuildContext context) {
    final rows = widget.service.data['leaveRequestModifications'] ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            IconButton(
              onPressed: () => widget.service.load('leaveRequestModifications'),
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No leave modification requests found.',
          onRetry: () => widget.service.load('leaveRequestModifications'),
        ),
        for (final row in rows)
          Card(
            child: ListTile(
              title: Text(
                '${row['start_date'] ?? ''} to ${row['end_date'] ?? ''} (${row['days'] ?? 0}d)',
              ),
              subtitle: Text(
                '${row['status'] ?? 'PENDING'} • ${row['reason'] ?? ''}',
              ),
              trailing: row['status']?.toString() == 'PENDING'
                  ? Wrap(
                      spacing: 6,
                      children: [
                        if (widget.auth.hasPermission(
                          'hr.leave_request_modification.update',
                        ))
                          FilledButton.tonal(
                            onPressed: () => _run(
                              () => widget.service.approveLeaveModification(
                                row['id'].toString(),
                              ),
                              ok: 'Leave modification approved',
                            ),
                            child: const Text('Approve'),
                          ),
                        if (widget.auth.hasPermission(
                          'hr.leave_request_modification.update',
                        ))
                          OutlinedButton(
                            onPressed: () =>
                                _rejectLeaveModification(row['id'].toString()),
                            child: const Text('Reject'),
                          ),
                      ],
                    )
                  : null,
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
            if (widget.auth.hasPermission('hr.leave_balance.create'))
              FilledButton.tonal(
                onPressed: _setEntitlementOverride,
                child: const Text('Set Employee Entitlement'),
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

  Future<void> _createLeavePolicy() async {
    final options = await loadHrReferenceOptions(
      auth: widget.auth,
      service: widget.service,
      references: {
        'leaveTypeId': {
          'resource': 'leaveTypes',
          'permission': 'hr.leave_type',
        },
      },
    );
    final values = await showHrFormDialog(
      context,
      title: 'Create Leave Policy',
      submitLabel: 'Create',
      fields: [
        const HrFieldSpec(key: 'name', label: 'Policy Name', required: true),
        HrFieldSpec(
          key: 'leaveTypeId',
          label: 'Leave Type',
          required: true,
          options: options['leaveTypeId'],
        ),
        const HrFieldSpec(
          key: 'approval_required',
          label: 'Approval Required',
          booleanField: true,
        ),
        const HrFieldSpec(
          key: 'auto_approve',
          label: 'Automatic Approval',
          booleanField: true,
        ),
        const HrFieldSpec(
          key: 'allow_cancellation_pending',
          label: 'Allow Pending Cancellation',
          booleanField: true,
          initialValue: 'true',
        ),
        const HrFieldSpec(
          key: 'allow_cancellation_approved',
          label: 'Allow Approved Cancellation',
          booleanField: true,
        ),
        HrFieldSpec(
          key: 'cancellation_deadline_days',
          label: 'Cancellation Deadline Days',
          numberKind: HrNumberFieldKind.integer,
          initialValue: '0',
        ),
        const HrFieldSpec(
          key: 'allow_modification',
          label: 'Allow Modification',
          booleanField: true,
          initialValue: 'true',
        ),
        const HrFieldSpec(
          key: 'modification_approval_required',
          label: 'Modification Approval Required',
          booleanField: true,
          initialValue: 'true',
        ),
      ],
    );
    if (values == null) return;
    await _run(() async {
      await widget.service.create('leavePolicies', {
        'name': values['name'],
        'leave_type_id': values['leaveTypeId'],
        'status': 'ACTIVE',
        'approval_required': values['approval_required'] == 'true',
        'auto_approve': values['auto_approve'] == 'true',
        'allow_cancellation_pending':
            values['allow_cancellation_pending'] != 'false',
        'allow_cancellation_approved':
            values['allow_cancellation_approved'] == 'true',
        'cancellation_deadline_days': int.parse(
          values['cancellation_deadline_days'] ?? '0',
        ),
        'allow_modification': values['allow_modification'] != 'false',
        'modification_approval_required':
            values['modification_approval_required'] != 'false',
      });
      await widget.service.load('leavePolicies');
    }, ok: 'Leave policy created');
  }

  Widget _buildLeavePolicies(BuildContext context) {
    final rows = widget.service.data['leavePolicies'] ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.auth.hasPermission('hr.leave_policy.create'))
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton.icon(
              onPressed: _createLeavePolicy,
              icon: const Icon(Icons.policy_outlined),
              label: const Text('New Leave Policy'),
            ),
          ),
        const SizedBox(height: 12),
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

  Future<void> _assignLeaveCalendar() async {
    final options = await loadHrReferenceOptions(
      auth: widget.auth,
      service: widget.service,
      references: {
        'employeeId': {'resource': 'employees', 'permission': 'hr.employee'},
        'calendarId': {
          'resource': 'leaveCalendarDefinitions',
          'permission': 'hr.leave_calendar',
        },
      },
    );
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Assign Employee Leave Calendar',
      submitLabel: 'Assign',
      fields: [
        HrFieldSpec(
          key: 'employeeId',
          label: 'Employee',
          required: true,
          options: options['employeeId'],
        ),
        HrFieldSpec(
          key: 'calendarId',
          label: 'Leave Calendar',
          required: true,
          options: options['calendarId'],
        ),
        HrFieldSpec(
          key: 'effectiveFrom',
          label: 'Effective From (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(
          key: 'effectiveTo',
          label: 'Effective To (YYYY-MM-DD)',
        ),
        const HrFieldSpec(
          key: 'reason',
          label: 'Assignment Reason',
          multiline: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(() async {
      await widget.service.create('leaveCalendarAssignments', {
        'employee_id': values['employeeId'],
        'calendar_id': values['calendarId'],
        'effective_from': values['effectiveFrom'],
        if ((values['effectiveTo'] ?? '').isNotEmpty)
          'effective_to': values['effectiveTo'],
        if ((values['reason'] ?? '').isNotEmpty) 'reason': values['reason'],
      });
      await widget.service.loadAllRecords('leaveCalendarAssignments');
    }, ok: 'Employee leave calendar assigned');
  }

  Widget _buildCalendar(BuildContext context) {
    final rows = widget.service.leaveCalendar;
    final assignments =
        widget.service.data['leaveCalendarAssignments'] ?? const [];
    final calendars =
        widget.service.data['leaveCalendarDefinitions'] ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            if (widget.auth.hasPermission(
              'hr.leave_calendar_assignment.create',
            ))
              FilledButton.icon(
                onPressed: _assignLeaveCalendar,
                icon: const Icon(Icons.person_add_alt_1),
                label: const Text('Assign Employee Calendar'),
              ),
          ],
        ),
        const SizedBox(height: 12),
        const Text(
          'Employee calendar assignments',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
        if (assignments.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(16),
              child: Text('No employee calendar assignments found.'),
            ),
          ),
        for (final assignment in assignments)
          Card(
            child: ListTile(
              title: Text('Employee: ${assignment['employee_id'] ?? ''}'),
              subtitle: Text(
                'Calendar: ${assignment['calendar_id'] ?? ''} • '
                'Effective: ${assignment['effective_from'] ?? ''}'
                '${assignment['effective_to'] == null ? '' : ' to ${assignment['effective_to']}'}',
              ),
              trailing: HrStatusBadge(
                status: assignment['status']?.toString() ?? 'ACTIVE',
              ),
            ),
          ),
        const SizedBox(height: 12),
        const Text(
          'Available calendars',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
        if (calendars.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(16),
              child: Text('No leave calendars configured.'),
            ),
          ),
        for (final calendar in calendars)
          Card(
            child: ListTile(
              title: Text(
                '${calendar['code'] ?? ''} — ${calendar['name'] ?? ''}',
              ),
              subtitle: Text(
                'Scope: ${calendar['scope_type'] ?? 'COMPANY'}'
                '${calendar['effective_from'] == null ? '' : ' • Effective: ${calendar['effective_from']}'}',
              ),
              trailing: HrStatusBadge(
                status: calendar['status']?.toString() ?? 'ACTIVE',
              ),
            ),
          ),
        const SizedBox(height: 12),
        const Text(
          'Approved leave calendar',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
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
}
