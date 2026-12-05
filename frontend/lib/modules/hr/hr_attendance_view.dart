import 'dart:convert';

import 'package:flutter/material.dart';

import '../../core/auth/auth_service.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class HrAttendanceView extends StatefulWidget {
  final HrService service;
  final AuthService auth;

  const HrAttendanceView({
    super.key,
    required this.service,
    required this.auth,
  });

  @override
  State<HrAttendanceView> createState() => _HrAttendanceViewState();
}

class _HrAttendanceViewState extends State<HrAttendanceView> {
  String _section = 'attendance';

  static const _sections = <Map<String, String>>[
    {'key': 'attendance', 'label': 'Attendance Records'},
    {'key': 'attendanceCorrections', 'label': 'Corrections'},
    {'key': 'attendanceRegularizations', 'label': 'Regularizations'},
    {'key': 'missingPunchCases', 'label': 'Missing Punches'},
    {'key': 'overtimeRecords', 'label': 'Overtime'},
    {'key': 'attendanceImportBatches', 'label': 'Import Batches'},
    {'key': 'shifts', 'label': 'Shifts'},
  ];
  static const _createPermissions = <String, String>{
    'attendanceCorrections': 'hr.attendance_correction.create',
    'attendanceRegularizations': 'hr.attendance_regularization.create',
    'overtimeRecords': 'hr.overtime_record.create',
    'attendanceImportBatches': 'hr.attendance_import_batch.create',
    'shifts': 'hr.shift.create',
  };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => widget.service.load(_section),
    );
  }

  Future<void> _run(Future<void> Function() fn, String ok) async {
    try {
      await fn();
      if (mounted) showHrSnackBar(context, ok);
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

  Future<void> _showImportRows(String batchId) async {
    await widget.service.loadAllRecords(
      'attendanceImportRows',
      batchId: batchId,
    );
    if (!mounted) return;
    if (widget.service.error != null) {
      showHrSnackBar(context, widget.service.error!, isError: true);
      return;
    }
    final rows = widget.service.data['attendanceImportRows'] ?? const [];
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Attendance import rows'),
        content: SizedBox(
          width: 720,
          height: 480,
          child: rows.isEmpty
              ? const Center(child: Text('No rows in this import batch.'))
              : ListView.separated(
                  itemCount: rows.length,
                  separatorBuilder: (_, _) => const Divider(),
                  itemBuilder: (context, index) {
                    final row = rows[index];
                    final details = <String>[
                      if (row['employee_id'] != null)
                        'Employee ID: ${row['employee_id']}',
                      if (row['punch_at'] != null) 'Punch: ${row['punch_at']}',
                      if (row['direction'] != null)
                        'Direction: ${row['direction']}',
                      if (row['external_reference'] != null)
                        'Reference: ${row['external_reference']}',
                      if (row['error_message'] != null)
                        'Issue: ${row['error_message']}',
                    ];
                    return ListTile(
                      title: Text(row['status']?.toString() ?? 'UNKNOWN'),
                      subtitle: Text(
                        details.isEmpty
                            ? 'No additional row details.'
                            : details.join('\n'),
                      ),
                      isThreeLine: details.length > 1,
                    );
                  },
                ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  Future<void> _punch(bool checkIn) async {
    final values = await showHrFormDialog(
      context,
      title: checkIn ? 'Employee Check-In' : 'Employee Check-Out',
      submitLabel: checkIn ? 'Check In' : 'Check Out',
      fields: [
        const HrFieldSpec(
          key: 'employeeId',
          label: 'Employee ID',
          required: true,
        ),
        HrFieldSpec(
          key: 'at',
          label: 'Timestamp (ISO-8601, optional)',
          hint: DateTime.now().toUtc().toIso8601String(),
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.punch(
        values['employeeId']!,
        checkIn,
        at: values['at'],
      ),
      checkIn ? 'Check-in recorded' : 'Check-out recorded',
    );
  }

  Future<void> _finalizePeriod() async {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Finalize Attendance Period',
      submitLabel: 'Finalize',
      fields: [
        HrFieldSpec(
          key: 'startDate',
          label: 'Start Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        HrFieldSpec(
          key: 'endDate',
          label: 'End Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
      ],
    );
    if (values == null) return;
    await _run(() async {
      final count = await widget.service.finalizeAttendancePeriod(
        values['startDate']!,
        values['endDate']!,
      );
      if (mounted) {
        showHrSnackBar(context, 'Finalized $count attendance record(s)');
      }
    }, 'Period finalization completed');
  }

  Future<void> _createSectionRecord() async {
    if (_section == 'attendanceCorrections') {
      final values = await showHrFormDialog(
        context,
        title: 'Request Attendance Correction',
        fields: const [
          HrFieldSpec(key: 'employee_id', label: 'Employee ID', required: true),
          HrFieldSpec(
            key: 'attendance_date',
            label: 'Attendance Date (YYYY-MM-DD)',
            required: true,
          ),
          HrFieldSpec(
            key: 'requested_check_in',
            label: 'Requested Check-In (ISO-8601)',
          ),
          HrFieldSpec(
            key: 'requested_check_out',
            label: 'Requested Check-Out (ISO-8601)',
          ),
          HrFieldSpec(
            key: 'reason',
            label: 'Reason',
            required: true,
            multiline: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('attendanceCorrections', values),
        'Attendance correction created',
      );
      return;
    }

    if (_section == 'attendanceRegularizations') {
      final values = await showHrFormDialog(
        context,
        title: 'Request Attendance Regularization',
        fields: const [
          HrFieldSpec(key: 'employee_id', label: 'Employee ID', required: true),
          HrFieldSpec(key: 'attendance_id', label: 'Attendance ID (optional)'),
          HrFieldSpec(
            key: 'requested_date',
            label: 'Requested Date (YYYY-MM-DD)',
            required: true,
          ),
          HrFieldSpec(
            key: 'requested_check_in',
            label: 'Requested Check-In (ISO-8601)',
          ),
          HrFieldSpec(
            key: 'requested_check_out',
            label: 'Requested Check-Out (ISO-8601)',
          ),
          HrFieldSpec(
            key: 'reason',
            label: 'Reason',
            required: true,
            multiline: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('attendanceRegularizations', values),
        'Attendance regularization created',
      );
      return;
    }

    if (_section == 'overtimeRecords') {
      final values = await showHrFormDialog(
        context,
        title: 'Record Overtime',
        fields: const [
          HrFieldSpec(key: 'employeeId', label: 'Employee ID', required: true),
          HrFieldSpec(
            key: 'attendanceId',
            label: 'Attendance ID',
            required: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.calculateOvertime(
          employeeId: values['employeeId']!,
          attendanceId: values['attendanceId']!,
        ),
        'Overtime recorded',
      );
      return;
    }

    if (_section == 'attendanceImportBatches') {
      final values = await showHrFormDialog(
        context,
        title: 'Preview Attendance Import',
        fields: const [
          HrFieldSpec(
            key: 'source',
            label: 'Source',
            required: true,
            initialValue: 'IMPORT',
          ),
          HrFieldSpec(
            key: 'rows',
            label: 'Rows JSON',
            required: true,
            multiline: true,
          ),
        ],
      );
      if (values == null) return;
      dynamic decoded;
      try {
        decoded = jsonDecode(values['rows']!);
      } catch (_) {
        showHrSnackBar(context, 'Rows JSON is invalid', isError: true);
        return;
      }
      if (decoded is! List) {
        showHrSnackBar(context, 'Rows JSON must be a list', isError: true);
        return;
      }
      await _run(
        () => widget.service.previewAttendanceImport(
          source: values['source']!,
          rows: decoded
              .whereType<Map>()
              .map(
                (row) =>
                    row.map((key, value) => MapEntry(key.toString(), value)),
              )
              .toList(),
        ),
        'Attendance import previewed',
      );
      return;
    }

    if (_section == 'shifts') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Shift',
        fields: const [
          HrFieldSpec(key: 'code', label: 'Shift Code', required: true),
          HrFieldSpec(key: 'name', label: 'Shift Name', required: true),
          HrFieldSpec(
            key: 'start_time',
            label: 'Start Time (HH:MM:SS)',
            required: true,
            initialValue: '09:00:00',
          ),
          HrFieldSpec(
            key: 'end_time',
            label: 'End Time (HH:MM:SS)',
            required: true,
            initialValue: '18:00:00',
          ),
          HrFieldSpec(
            key: 'grace_minutes',
            label: 'Grace Minutes',
            initialValue: '15',
            numberKind: HrNumberFieldKind.integer,
          ),
        ],
      );
      if (values == null) return;
      final payload = <String, dynamic>{...values};
      if (payload['grace_minutes'] != null) {
        payload['grace_minutes'] = int.parse(
          payload['grace_minutes'].toString(),
        );
      }
      await _run(
        () => widget.service.create('shifts', payload),
        'Shift created',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = widget.service.data[_section] ?? const [];
    final createPermission = _createPermissions[_section];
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
                  widget.service.load(_section);
                },
              ),
          ],
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            if (widget.auth.hasPermission('hr.attendance.create'))
              FilledButton.icon(
                onPressed: () => _punch(true),
                icon: const Icon(Icons.login),
                label: const Text('Check In'),
              ),
            if (widget.auth.hasPermission('hr.attendance.update')) ...[
              FilledButton.tonalIcon(
                onPressed: () => _punch(false),
                icon: const Icon(Icons.logout),
                label: const Text('Check Out'),
              ),
              OutlinedButton.icon(
                onPressed: _finalizePeriod,
                icon: const Icon(Icons.lock_clock),
                label: const Text('Finalize Period'),
              ),
            ],
            if (createPermission != null &&
                widget.auth.hasPermission(createPermission))
              FilledButton.icon(
                onPressed: _createSectionRecord,
                icon: const Icon(Icons.add),
                label: const Text('New Entry'),
              ),
            IconButton(
              tooltip: 'Refresh',
              onPressed: () => widget.service.load(_section),
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        const SizedBox(height: 16),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No $_section records found.',
          onRetry: () => widget.service.load(_section),
        ),
        for (final row in rows) _buildRowCard(row),
      ],
    );
  }

  Widget _buildRowCard(Map<String, dynamic> row) {
    final id = row['id']?.toString() ?? '';
    final status = row['status']?.toString() ?? '';
    if (_section == 'attendanceImportBatches') {
      return Card(
        child: ListTile(
          title: Text(
            '${row['source'] ?? 'IMPORT'} • ${row['row_count'] ?? 0} rows',
          ),
          subtitle: Text(
            'Success: ${row['success_count'] ?? 0} • Errors: ${row['error_count'] ?? 0}',
          ),
          trailing: Wrap(
            spacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status.isEmpty ? 'PREVIEW' : status),
              if (widget.auth.hasPermission('hr.attendance_import_row.read'))
                TextButton(
                  onPressed: () => _showImportRows(id),
                  child: const Text('View rows'),
                ),
              if (status == 'PREVIEW' &&
                  widget.auth.hasPermission(
                    'hr.attendance_import_batch.update',
                  ))
                TextButton(
                  onPressed: () => _run(
                    () => widget.service.commitAttendanceImport(id),
                    'Attendance import committed',
                  ),
                  child: const Text('Commit'),
                ),
            ],
          ),
        ),
      );
    }
    if (_section == 'attendance') {
      final finalized = row['finalized'] == true;
      return Card(
        child: ListTile(
          title: Text(
            '${row['attendance_date'] ?? ''} • Employee ${row['employee_id'] ?? ''}',
          ),
          subtitle: Text(
            'In: ${row['check_in'] ?? '-'} • Out: ${row['check_out'] ?? '-'} • Worked: ${row['worked_minutes'] ?? 0}m${finalized ? ' • FINALIZED' : ''}',
          ),
          trailing: Wrap(
            spacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status.isEmpty ? 'PRESENT' : status),
              if (!finalized &&
                  widget.auth.hasPermission('hr.attendance.update')) ...[
                IconButton(
                  tooltip: 'Evaluate attendance',
                  icon: const Icon(Icons.calculate_outlined),
                  onPressed: () => _run(
                    () => widget.service.evaluateAttendance(id),
                    'Attendance evaluated',
                  ),
                ),
                IconButton(
                  tooltip: 'Finalize attendance',
                  icon: const Icon(Icons.check_circle_outline),
                  onPressed: () => _run(
                    () => widget.service.finalizeAttendance(id),
                    'Attendance finalized',
                  ),
                ),
              ],
            ],
          ),
        ),
      );
    }

    if (_section == 'attendanceCorrections' ||
        _section == 'attendanceRegularizations') {
      return Card(
        child: ListTile(
          title: Text(
            '${row['attendance_date'] ?? row['requested_date'] ?? ''} — ${row['reason'] ?? ''}',
          ),
          subtitle: Text('Employee: ${row['employee_id'] ?? ''}'),
          trailing: Wrap(
            spacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status.isEmpty ? 'PENDING' : status),
              if (status != 'APPROVED' &&
                  status != 'REJECTED' &&
                  status != 'SUBMITTED' &&
                  widget.auth.hasPermission(
                    _section == 'attendanceCorrections'
                        ? 'hr.attendance_correction.update'
                        : 'hr.attendance_regularization.update',
                  ))
                IconButton(
                  tooltip: 'Submit for approval',
                  icon: const Icon(Icons.approval),
                  onPressed: () => _run(
                    () => widget.service.submit(_section, id),
                    'Submitted for workflow approval',
                  ),
                ),
            ],
          ),
        ),
      );
    }

    if (_section == 'missingPunchCases') {
      return Card(
        child: ListTile(
          title: Text(
            'Missing ${row['missing_direction'] ?? ''} on ${row['attendance_date'] ?? ''}',
          ),
          subtitle: Text('Employee: ${row['employee_id'] ?? ''}'),
          trailing: Wrap(
            spacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status.isEmpty ? 'OPEN' : status),
              if (status == 'OPEN' &&
                  widget.auth.hasPermission('hr.missing_punch_case.update'))
                TextButton(
                  onPressed: () => _run(
                    () => widget.service.resolveMissingPunch(
                      id,
                      resolutionType: 'REGULARIZED',
                      reason: 'Resolved in HR workspace',
                    ),
                    'Missing punch resolved',
                  ),
                  child: const Text('Resolve'),
                ),
            ],
          ),
        ),
      );
    }

    return Card(
      child: ListTile(
        title: Text(
          (row['name'] ?? row['work_date'] ?? row['code'] ?? id).toString(),
        ),
        subtitle: Text(
          _section == 'overtimeRecords'
              ? 'Minutes: ${row['minutes'] ?? 0} • Amount: ${row['amount'] ?? 0}'
              : 'Code: ${row['code'] ?? '-'} • ${row['start_time'] ?? ''} - ${row['end_time'] ?? ''}',
        ),
        trailing: status.isNotEmpty ? HrStatusBadge(status: status) : null,
      ),
    );
  }
}
