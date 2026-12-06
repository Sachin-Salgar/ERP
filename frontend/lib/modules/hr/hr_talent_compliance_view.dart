import 'package:flutter/material.dart';

import '../../core/auth/auth_service.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class HrTalentComplianceView extends StatefulWidget {
  final HrService service;
  final AuthService auth;

  const HrTalentComplianceView({
    super.key,
    required this.service,
    required this.auth,
  });

  @override
  State<HrTalentComplianceView> createState() => _HrTalentComplianceViewState();
}

class _HrTalentComplianceViewState extends State<HrTalentComplianceView> {
  String _section = 'performanceCycles';
  String _reportType = 'headcount';

  static const _sections = <Map<String, String>>[
    {'key': 'performanceCycles', 'label': 'Performance Cycles'},
    {'key': 'performanceGoals', 'label': 'Goals'},
    {'key': 'performanceReviews', 'label': 'Reviews'},
    {'key': 'trainingPrograms', 'label': 'Training Programs'},
    {'key': 'trainingEnrollments', 'label': 'Enrollments'},
    {'key': 'promotionRecords', 'label': 'Promotion Records'},
    {'key': 'complianceTasks', 'label': 'Compliance Tasks'},
    {'key': 'grievances', 'label': 'Grievances'},
    {'key': 'reports', 'label': 'Analytics'},
  ];
  static const _createPermissions = <String, String>{
    'performanceCycles': 'hr.performance_cycle.create',
    'performanceGoals': 'hr.performance_goal.create',
    'trainingPrograms': 'hr.training_program.create',
    'trainingEnrollments': 'hr.training_enrollment.create',
    'promotionRecords': 'hr.promotion_record.create',
    'grievances': 'hr.grievance.create',
  };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadSection());
  }

  Future<void> _loadSection() async {
    if (_section == 'reports') {
      await _run(() async {
        await widget.service.loadWorkforceSummary();
        await widget.service.loadAnalyticsReport(_reportType);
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

  Future<void> _createCurrent() async {
    if (_section == 'promotionRecords') {
      final options = await loadHrReferenceOptions(
        auth: widget.auth,
        service: widget.service,
        references: {
          'employee_id': {'resource': 'employees', 'permission': 'hr.employee'},
          'from_position_id': {
            'resource': 'positions',
            'permission': 'hr.position',
          },
          'to_position_id': {
            'resource': 'positions',
            'permission': 'hr.position',
          },
        },
      );
      final values = await showHrFormDialog(
        context,
        title: 'Create Promotion Record',
        fields: [
          HrFieldSpec(
            key: 'employee_id',
            label: 'Employee',
            required: true,
            options: options['employee_id'],
          ),
          HrFieldSpec(
            key: 'from_position_id',
            label: 'Source Position',
            required: true,
            options: options['from_position_id'],
          ),
          HrFieldSpec(
            key: 'to_position_id',
            label: 'Target Position',
            required: true,
            options: options['to_position_id'],
          ),
          const HrFieldSpec(
            key: 'effective_date',
            label: 'Effective Date (YYYY-MM-DD)',
            required: true,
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
        () => widget.service.create('promotionRecords', values),
        ok: 'Promotion proposal created',
      );
      return;
    }

    if (_section == 'performanceCycles') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Performance Cycle',
        fields: const [
          HrFieldSpec(key: 'code', label: 'Code', required: true),
          HrFieldSpec(key: 'name', label: 'Name', required: true),
          HrFieldSpec(
            key: 'start_date',
            label: 'Start Date (YYYY-MM-DD)',
            required: true,
          ),
          HrFieldSpec(
            key: 'end_date',
            label: 'End Date (YYYY-MM-DD)',
            required: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('performanceCycles', values),
        ok: 'Performance cycle created',
      );
      return;
    }

    if (_section == 'performanceGoals') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Performance Goal',
        fields: const [
          HrFieldSpec(key: 'cycle_id', label: 'Cycle ID', required: true),
          HrFieldSpec(key: 'employee_id', label: 'Employee ID', required: true),
          HrFieldSpec(key: 'title', label: 'Goal Title', required: true),
          HrFieldSpec(
            key: 'weight',
            label: 'Weight %',
            initialValue: '25',
            numberKind: HrNumberFieldKind.decimal,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('performanceGoals', {
          ...values,
          if (values['weight'] != null)
            'weight': double.parse(values['weight']!),
        }),
        ok: 'Performance goal created',
      );
      return;
    }

    if (_section == 'trainingPrograms') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Training Program',
        fields: const [
          HrFieldSpec(key: 'code', label: 'Code', required: true),
          HrFieldSpec(key: 'name', label: 'Program Name', required: true),
          HrFieldSpec(key: 'provider', label: 'Provider'),
          HrFieldSpec(
            key: 'duration_hours',
            label: 'Duration Hours',
            numberKind: HrNumberFieldKind.decimal,
          ),
        ],
      );
      if (values == null) return;
      final payload = <String, dynamic>{...values};
      if (payload['duration_hours'] != null) {
        payload['duration_hours'] = double.parse(
          payload['duration_hours'].toString(),
        );
      }
      await _run(
        () => widget.service.create('trainingPrograms', payload),
        ok: 'Training program created',
      );
      return;
    }

    if (_section == 'trainingEnrollments') {
      final values = await showHrFormDialog(
        context,
        title: 'Enroll Employee in Training Batch',
        fields: const [
          HrFieldSpec(key: 'batch_id', label: 'Batch ID', required: true),
          HrFieldSpec(key: 'employee_id', label: 'Employee ID', required: true),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('trainingEnrollments', values),
        ok: 'Training enrollment created',
      );
      return;
    }

    if (_section == 'grievances') {
      final values = await showHrFormDialog(
        context,
        title: 'Log Grievance',
        fields: const [
          HrFieldSpec(key: 'employee_id', label: 'Employee ID', required: true),
          HrFieldSpec(key: 'grievance_no', label: 'Grievance No'),
          HrFieldSpec(key: 'subject', label: 'Subject', required: true),
          HrFieldSpec(key: 'details', label: 'Details', multiline: true),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('grievances', values),
        ok: 'Grievance recorded',
      );
    }
  }

  Future<void> _completeTraining(String enrollmentId) async {
    final values = await showHrFormDialog(
      context,
      title: 'Complete Training Enrollment',
      submitLabel: 'Mark Completed',
      fields: const [
        HrFieldSpec(
          key: 'score',
          label: 'Assessment Score',
          numberKind: HrNumberFieldKind.decimal,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.completeTraining(
        enrollmentId,
        score: values['score'] != null ? double.parse(values['score']!) : null,
      ),
      ok: 'Training enrollment completed',
    );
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
                  _loadSection();
                },
              ),
            if (_section == 'complianceTasks' &&
                widget.auth.hasPermission('hr.compliance.update'))
              FilledButton.tonalIcon(
                onPressed: () => _run(() async {
                  final res = await widget.service.runComplianceSweep(days: 30);
                  if (mounted) {
                    showHrSnackBar(
                      context,
                      'Compliance sweep queued ${res['documents'] ?? 0} docs & ${res['certificates'] ?? 0} certs',
                    );
                  }
                }),
                icon: const Icon(Icons.radar),
                label: const Text('Run 30-Day Expiry Sweep'),
              )
            else if (createPermission != null &&
                widget.auth.hasPermission(createPermission))
              FilledButton.icon(
                onPressed: _createCurrent,
                icon: const Icon(Icons.add),
                label: const Text('New Entry'),
              ),
            IconButton(
              onPressed: _loadSection,
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        const SizedBox(height: 16),
        if (_section == 'reports')
          _buildReports(context)
        else ...[
          HrEmptyOrErrorState(
            loading: widget.service.loading && rows.isEmpty,
            error: widget.service.error,
            isEmpty: rows.isEmpty,
            emptyMessage: 'No $_section records found.',
            onRetry: _loadSection,
          ),
          for (final row in rows)
            Card(
              child: ListTile(
                title: Text(
                  (row['name'] ??
                          row['title'] ??
                          row['subject'] ??
                          row['task_type'] ??
                          row['employee_id'] ??
                          row['id'])
                      .toString(),
                ),
                subtitle: Text(
                  '${row['code'] ?? row['due_date'] ?? row['batch_id'] ?? row['start_date'] ?? ''}',
                ),
                trailing: Wrap(
                  spacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (row['status'] != null)
                      HrStatusBadge(status: row['status'].toString()),
                    if (_section == 'trainingEnrollments' &&
                        row['status']?.toString() != 'COMPLETED' &&
                        widget.auth.hasPermission(
                          'hr.training_enrollment.update',
                        ))
                      TextButton(
                        onPressed: () =>
                            _completeTraining(row['id'].toString()),
                        child: const Text('Complete'),
                      ),
                  ],
                ),
              ),
            ),
        ],
      ],
    );
  }

  Widget _buildReports(BuildContext context) {
    final summary = widget.service.workforceSummary;
    final head = (summary?['headcount'] as Map?) ?? const {};
    final depts = (summary?['departments'] as List?) ?? const [];
    final rows = widget.service.analyticsRows;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Wrap(
              spacing: 24,
              runSpacing: 8,
              children: [
                Text('Branch Total Headcount: ${head['total'] ?? 0}'),
                Text('Active: ${head['active'] ?? 0}'),
                Text('Exited: ${head['exited'] ?? 0}'),
                Text('Departments: ${depts.length}'),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final rep in const [
              'headcount',
              'attrition',
              'absenteeism',
              'leave_utilization',
              'overtime',
              'payroll_cost',
            ])
              ChoiceChip(
                label: Text(rep.replaceAll('_', ' ')),
                selected: _reportType == rep,
                onSelected: (_) {
                  setState(() => _reportType = rep);
                  widget.service.loadAnalyticsReport(rep);
                },
              ),
          ],
        ),
        const SizedBox(height: 12),
        if (rows.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(20),
              child: Center(child: Text('No analytics rows for this report.')),
            ),
          ),
        for (final r in rows)
          Card(
            child: ListTile(
              title: Text(
                r.entries.map((e) => '${e.key}: ${e.value}').join(' • '),
              ),
            ),
          ),
      ],
    );
  }
}
