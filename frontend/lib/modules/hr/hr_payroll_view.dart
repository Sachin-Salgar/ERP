import 'dart:math';

import 'package:flutter/material.dart';

import '../../core/auth/auth_service.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class HrPayrollView extends StatefulWidget {
  final HrService service;
  final AuthService auth;

  const HrPayrollView({super.key, required this.service, required this.auth});

  @override
  State<HrPayrollView> createState() => _HrPayrollViewState();
}

class _HrPayrollViewState extends State<HrPayrollView> {
  String _section = 'payrollRuns';
  String? _selectedRunId;

  static const _sections = <Map<String, String>>[
    {'key': 'payrollRuns', 'label': 'Payroll Runs'},
    {'key': 'payrollPeriods', 'label': 'Periods'},
    {'key': 'payslips', 'label': 'Payslips'},
    {'key': 'payrollLoans', 'label': 'Loans'},
    {'key': 'payrollReimbursements', 'label': 'Reimbursements'},
    {'key': 'payrollAdjustments', 'label': 'Adjustments'},
    {'key': 'salaryStructures', 'label': 'Salary Structures'},
    {'key': 'employeeSalary', 'label': 'Employee Salaries'},
  ];
  static const _createPermissions = <String, String>{
    'payrollRuns': 'hr.payroll_run.create',
    'payrollPeriods': 'hr.payroll_period.create',
    'payrollLoans': 'hr.payroll_loan.create',
    'payrollReimbursements': 'hr.payroll_reimbursement.create',
    'payrollAdjustments': 'hr.payroll_adjustment.create',
    'salaryStructures': 'hr.salary_structure.create',
    'employeeSalary': 'hr.employee_salary.create',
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

  Future<void> _runRelease(Future<String?> Function() fn, String ok) async {
    try {
      final releaseStatus = await fn();
      if (!mounted) return;
      final message = switch (releaseStatus) {
        'PENDING_APPROVAL' =>
          'Workflow approval is pending; no additional payslips were released.',
        'APPROVAL_BLOCKED' => 'The Workflow decision blocks release; no additional payslips were released.',
        _ => ok,
      };
      showHrSnackBar(context, message);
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
    if (_section == 'payrollPeriods') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Payroll Period',
        fields: const [
          HrFieldSpec(key: 'code', label: 'Period Code', required: true),
          HrFieldSpec(
            key: 'period_start',
            label: 'Period Start (YYYY-MM-DD)',
            required: true,
          ),
          HrFieldSpec(
            key: 'period_end',
            label: 'Period End (YYYY-MM-DD)',
            required: true,
          ),
          HrFieldSpec(key: 'pay_date', label: 'Pay Date (YYYY-MM-DD)'),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('payrollPeriods', values),
        'Payroll period created',
      );
      return;
    }

    if (_section == 'payrollRuns') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Payroll Run',
        fields: const [
          HrFieldSpec(
            key: 'payroll_period_id',
            label: 'Payroll Period ID',
            required: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('payrollRuns', values),
        'Payroll run created',
      );
      return;
    }

    if (_section == 'payrollLoans') {
      final today = DateTime.now().toIso8601String().substring(0, 10);
      final values = await showHrFormDialog(
        context,
        title: 'Create Payroll Loan',
        fields: [
          const HrFieldSpec(
            key: 'employee_id',
            label: 'Employee ID',
            required: true,
          ),
          const HrFieldSpec(
            key: 'loan_type',
            label: 'Loan Type',
            required: true,
            initialValue: 'ADVANCE',
          ),
          const HrFieldSpec(
            key: 'principal',
            label: 'Principal',
            required: true,
            numberKind: HrNumberFieldKind.decimal,
          ),
          const HrFieldSpec(
            key: 'installment_amount',
            label: 'Installment Amount',
            required: true,
            numberKind: HrNumberFieldKind.decimal,
          ),
          const HrFieldSpec(
            key: 'outstanding',
            label: 'Outstanding',
            required: true,
            numberKind: HrNumberFieldKind.decimal,
          ),
          HrFieldSpec(
            key: 'start_date',
            label: 'Start Date (YYYY-MM-DD)',
            required: true,
            initialValue: today,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('payrollLoans', {
          ...values,
          'principal': double.parse(values['principal']!),
          'installment_amount': double.parse(values['installment_amount']!),
          'outstanding': double.parse(values['outstanding']!),
        }),
        'Loan created',
      );
      return;
    }

    if (_section == 'payrollReimbursements') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Reimbursement Claim',
        fields: const [
          HrFieldSpec(key: 'employee_id', label: 'Employee ID', required: true),
          HrFieldSpec(key: 'payroll_period_id', label: 'Payroll Period ID'),
          HrFieldSpec(
            key: 'category',
            label: 'Category',
            required: true,
            initialValue: 'TRAVEL',
          ),
          HrFieldSpec(
            key: 'amount',
            label: 'Amount',
            required: true,
            numberKind: HrNumberFieldKind.decimal,
          ),
          HrFieldSpec(
            key: 'description',
            label: 'Description',
            multiline: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('payrollReimbursements', {
          ...values,
          'amount': double.parse(values['amount']!),
        }),
        'Reimbursement created',
      );
      return;
    }

    if (_section == 'payrollAdjustments') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Payroll Adjustment',
        fields: const [
          HrFieldSpec(key: 'employee_id', label: 'Employee ID', required: true),
          HrFieldSpec(
            key: 'payroll_period_id',
            label: 'Payroll Period ID',
            required: true,
          ),
          HrFieldSpec(
            key: 'adjustment_type',
            label: 'Type (EARNING / BONUS / DEDUCTION)',
            required: true,
            initialValue: 'BONUS',
          ),
          HrFieldSpec(
            key: 'amount',
            label: 'Amount',
            required: true,
            numberKind: HrNumberFieldKind.decimal,
          ),
          HrFieldSpec(key: 'description', label: 'Description'),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('payrollAdjustments', {
          ...values,
          'adjustment_type': values['adjustment_type']!.toUpperCase(),
          'amount': double.parse(values['amount']!),
        }),
        'Payroll adjustment created',
      );
      return;
    }

    if (_section == 'salaryStructures') {
      final today = DateTime.now().toIso8601String().substring(0, 10);
      final values = await showHrFormDialog(
        context,
        title: 'Create Salary Structure',
        fields: [
          const HrFieldSpec(key: 'code', label: 'Code', required: true),
          const HrFieldSpec(key: 'name', label: 'Name', required: true),
          HrFieldSpec(
            key: 'effective_from',
            label: 'Effective From (YYYY-MM-DD)',
            required: true,
            initialValue: today,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('salaryStructures', values),
        'Salary structure created',
      );
      return;
    }

    if (_section == 'employeeSalary') {
      final today = DateTime.now().toIso8601String().substring(0, 10);
      final values = await showHrFormDialog(
        context,
        title: 'Assign Employee Salary',
        fields: [
          const HrFieldSpec(
            key: 'employee_id',
            label: 'Employee ID',
            required: true,
          ),
          const HrFieldSpec(
            key: 'salary_structure_id',
            label: 'Salary Structure ID',
            required: true,
          ),
          HrFieldSpec(
            key: 'effective_from',
            label: 'Effective From (YYYY-MM-DD)',
            required: true,
            initialValue: today,
          ),
          const HrFieldSpec(
            key: 'gross_monthly',
            label: 'Gross Monthly Salary',
            required: true,
            numberKind: HrNumberFieldKind.decimal,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('employeeSalary', {
          ...values,
          'gross_monthly': double.parse(values['gross_monthly']!),
        }),
        'Employee salary assigned',
      );
    }
  }

  Future<void> _reverseRun(String runId) async {
    final values = await showHrFormDialog(
      context,
      title: 'Reverse Closed Payroll Run',
      submitLabel: 'Reverse Payroll',
      fields: const [
        HrFieldSpec(
          key: 'reason',
          label: 'Reversal Reason',
          required: true,
          multiline: true,
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.reversePayroll(runId, values['reason']!),
      'Payroll run reversed',
    );
  }

  Future<void> _configurePayslipReleasePolicy() async {
    bool? selected;
    if (widget.auth.hasPermission('hr.payroll.payslip.release_policy.read')) {
      try {
        final policy = await widget.service.getPayslipReleasePolicy();
        selected = policy?['separation_of_duties_enabled'] as bool?;
      } catch (e) {
        if (mounted) {
          showHrSnackBar(
            context,
            e.toString().replaceFirst('Exception: ', ''),
            isError: true,
          );
        }
        return;
      }
    }

    final choice = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => AlertDialog(
          title: const Text('Payslip Release Policy'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                SegmentedButton<bool>(
                  segments: const [
                    ButtonSegment<bool>(
                      value: true,
                      label: Text('Require SoD'),
                    ),
                    ButtonSegment<bool>(value: false, label: Text('No SoD')),
                  ],
                  selected: selected == null ? const {} : {selected!},
                  emptySelectionAllowed: true,
                  onSelectionChanged: (values) =>
                      setDialogState(() => selected = values.single),
                ),
                const SizedBox(height: 12),
                Text(
                  selected == null
                      ? 'Choose a setting before saving.'
                      : selected!
                      ? 'The releaser must differ from the payroll preparer and finalizer.'
                      : 'Payroll preparers and finalizers may also release payslips.',
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: selected == null
                  ? null
                  : () => Navigator.pop(dialogContext, selected),
              child: const Text('Save Policy'),
            ),
          ],
        ),
      ),
    );
    if (choice == null) return;
    await _run(
      () => widget.service.updatePayslipReleasePolicy(choice),
      'Payslip release policy updated',
    );
  }

  Future<void> _confirmPayslipTransition(
    String payslipId,
    String operation,
  ) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text('${operation} Payslip?'),
        content: Text(
          operation == 'Release'
              ? 'A configured Workflow may require approval first. Approval does not publish the payslip; a separate authorized release action is still required.'
              : 'The payslip will no longer be visible to the employee; its release history will be retained.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: Text(operation),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    if (operation == 'Release') {
      await _runRelease(
        () => widget.service.releasePayslip(
          payslipId,
          payrollRunId: _selectedRunId,
        ),
        'Payslip released',
      );
    } else {
      await _run(
        () => widget.service.withdrawPayslip(
          payslipId,
          payrollRunId: _selectedRunId,
        ),
        'Payslip withdrawn',
      );
    }
  }

  String _newCorrectionIdempotencyKey() {
    final random = Random.secure();
    return List.generate(
      16,
      (_) => random.nextInt(256),
    ).map((byte) => byte.toRadixString(16).padLeft(2, '0')).join();
  }

  Future<void> _managePayslipVersions(Map<String, dynamic> payslip) async {
    final payslipId = payslip['id']?.toString() ?? '';
    if (payslipId.isEmpty || !widget.auth.hasPermission('hr.payslip.read')) {
      return;
    }

    try {
      var history = await widget.service.getPayslipVersions(payslipId);
      while (mounted) {
        final versions = (history['versions'] as List)
            .cast<Map<String, dynamic>>();
        final releaseHistory = (history['releaseHistory'] as List)
            .cast<Map<String, dynamic>>();
        final canCreateCorrection =
            payslip['status'] == 'RELEASED' &&
            widget.auth.hasPermission('hr.payslip.update');
        final canRelease = widget.auth.hasPermission(
          'hr.payroll.payslip.release',
        );
        final action = await showDialog<String>(
          context: context,
          builder: (dialogContext) => AlertDialog(
            title: const Text('Payslip versions'),
            content: SizedBox(
              width: 520,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Current employee-visible version: '
                      '${history['activeDocumentVersion']}',
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Corrections are limited to display metadata; payroll amounts remain unchanged.',
                    ),
                    const Divider(),
                    for (final version in versions)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Version ${version['documentVersion']}',
                              ),
                            ),
                            HrStatusBadge(
                              status:
                                  version['status']?.toString() ?? 'UNKNOWN',
                            ),
                          ],
                        ),
                        subtitle: Text(_payslipVersionDescription(version)),
                        trailing:
                            version['status'] == 'PENDING_RELEASE' && canRelease
                            ? TextButton(
                                onPressed: () => Navigator.pop(
                                  dialogContext,
                                  'release:${version['documentVersion']}',
                                ),
                                child: Text(
                                  'Release v${version['documentVersion']}',
                                ),
                              )
                            : null,
                      ),
                    if (releaseHistory.isNotEmpty) ...[
                      const Divider(),
                      ExpansionTile(
                        tilePadding: EdgeInsets.zero,
                        title: Text(
                          'Release history (${releaseHistory.length})',
                        ),
                        children: [
                          for (final event in releaseHistory)
                            ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                '${event['event_type']} · version '
                                '${event['document_version']}',
                              ),
                              subtitle: Text(
                                event['created_at']?.toString() ?? '',
                              ),
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
            actions: [
              if (canCreateCorrection)
                TextButton(
                  onPressed: () =>
                      Navigator.pop(dialogContext, 'create-correction'),
                  child: const Text('Create display correction'),
                ),
              TextButton(
                onPressed: () => Navigator.pop(dialogContext),
                child: const Text('Close'),
              ),
            ],
          ),
        );
        if (action == null) return;

        if (action == 'create-correction') {
          final values = await showHrFormDialog(
            context,
            title: 'Correct payslip display details',
            submitLabel: 'Create correction',
            fields: const [
              HrFieldSpec(key: 'reason', label: 'Reason', required: true),
              HrFieldSpec(
                key: 'employeeDisplayName',
                label: 'Employee display name',
              ),
              HrFieldSpec(key: 'employeeCode', label: 'Employee code'),
              HrFieldSpec(
                key: 'employeeIdentificationReference',
                label: 'Employee identification reference',
              ),
              HrFieldSpec(key: 'description', label: 'Description'),
              HrFieldSpec(key: 'remarks', label: 'Remarks', multiline: true),
              HrFieldSpec(
                key: 'presentationFormat',
                label: 'Presentation format',
              ),
            ],
          );
          if (values == null) continue;
          final changes = <String, String>{
            for (final key in const [
              'employeeDisplayName',
              'employeeCode',
              'employeeIdentificationReference',
              'description',
              'remarks',
              'presentationFormat',
            ])
              if (values[key] != null) key: values[key]!,
          };
          if (changes.isEmpty) {
            showHrSnackBar(
              context,
              'Enter at least one display detail to correct.',
              isError: true,
            );
            continue;
          }
          final activeVersion = (history['activeDocumentVersion'] as num)
              .toInt();
          final correction = await widget.service.createPayslipCorrection(
            payslipId: payslipId,
            expectedDocumentVersion: activeVersion,
            idempotencyKey: _newCorrectionIdempotencyKey(),
            reason: values['reason']!,
            changes: changes,
            payrollRunId: _selectedRunId,
          );
          if (mounted) {
            showHrSnackBar(
              context,
              'Correction v${correction['documentVersion']} created and awaiting release.',
            );
          }
        } else if (action.startsWith('release:')) {
          final documentVersion = int.tryParse(action.substring(8));
          if (documentVersion == null) continue;
          final confirmed = await showDialog<bool>(
            context: context,
            builder: (dialogContext) => AlertDialog(
              title: Text('Release payslip version $documentVersion?'),
              content: const Text(
                'A configured Workflow may require approval first. Approval does not publish the version; use Release again after approval to make it employee-visible.',
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(dialogContext, false),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  onPressed: () => Navigator.pop(dialogContext, true),
                  child: const Text('Release'),
                ),
              ],
            ),
          );
          if (confirmed == true) {
            await _runRelease(
              () => widget.service.releasePayslipCorrection(
                payslipId: payslipId,
                documentVersion: documentVersion,
                payrollRunId: _selectedRunId,
              ),
              'Payslip version released',
            );
          }
        }

        history = await widget.service.getPayslipVersions(payslipId);
      }
    } catch (error) {
      if (mounted) {
        showHrSnackBar(
          context,
          error.toString().replaceFirst('Exception: ', ''),
          isError: true,
        );
      }
    }
  }

  String _payslipVersionDescription(Map<String, dynamic> version) {
    final details = <String>[];
    final reason = version['reason']?.toString();
    if (reason != null && reason.isNotEmpty) details.add(reason);
    final createdAt = version['createdAt']?.toString();
    if (createdAt != null && createdAt.isNotEmpty) {
      details.add('Created $createdAt');
    }
    final releasedAt = version['releasedAt']?.toString();
    if (releasedAt != null && releasedAt.isNotEmpty) {
      details.add('Released $releasedAt');
    }
    final metadata = version['displayMetadata'];
    if (metadata is Map) {
      for (final entry in metadata.entries) {
        details.add('${entry.key}: ${entry.value}');
      }
    }
    return details.isEmpty ? 'Original payslip' : details.join('\n');
  }

  Future<void> _confirmBatchRelease(String payrollRunId) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Release Branch Payslips?'),
        content: const Text(
          'Finalized payslips will be released when no Workflow approval is required. If approval is required, this action only requests approval; a separate authorized release action is still required. The batch is all-or-nothing.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Release'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    await _runRelease(
      () => widget.service.releasePayrollRunPayslips(payrollRunId),
      'Branch payslips released',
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
                  setState(() {
                    _section = s['key']!;
                    _selectedRunId = null;
                  });
                  widget.service.load(_section);
                },
              ),
            if (createPermission != null &&
                widget.auth.hasPermission(createPermission))
              FilledButton.icon(
                onPressed: _createCurrent,
                icon: const Icon(Icons.add),
                label: const Text('New Entry'),
              ),
            if (_section == 'payslips' &&
                widget.auth.hasPermission(
                  'hr.payroll.payslip.release_policy.update',
                ))
              OutlinedButton.icon(
                onPressed: _configurePayslipReleasePolicy,
                icon: const Icon(Icons.policy_outlined),
                label: const Text('Release Policy'),
              ),
            IconButton(
              onPressed: () =>
                  widget.service.load(_section, payrollRunId: _selectedRunId),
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
        for (final row in rows) _buildCard(row),
      ],
    );
  }

  Widget _buildCard(Map<String, dynamic> row) {
    final id = row['id']?.toString() ?? '';
    final status = row['status']?.toString() ?? 'DRAFT';
    if (_section == 'payrollRuns') {
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Payroll Run $id',
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                  ),
                  HrStatusBadge(status: status),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Employees: ${row['employee_count'] ?? 0} • Gross: ${row['gross_total'] ?? 0} • Deductions: ${row['deduction_total'] ?? 0} • Net: ${row['net_total'] ?? 0} • Validation: ${row['validation_status'] ?? 'NOT_RUN'}',
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (const {
                        'DRAFT',
                        'CALCULATED',
                        'CORRECTION',
                      }.contains(status) &&
                      widget.auth.hasPermission('hr.payroll.calculate'))
                    FilledButton.tonal(
                      onPressed: () => _run(
                        () => widget.service.calculatePayroll(id),
                        'Payroll calculated',
                      ),
                      child: const Text('Calculate'),
                    ),
                  if (status != 'DRAFT' &&
                      widget.auth.hasPermission('hr.payroll.calculate'))
                    OutlinedButton(
                      onPressed: () => _run(
                        () => widget.service.validatePayroll(id),
                        'Payroll validated',
                      ),
                      child: const Text('Validate'),
                    ),
                  if (const {
                        'CALCULATED',
                        'SUBMITTED',
                        'APPROVED',
                      }.contains(status) &&
                      widget.auth.hasPermission(
                        'hr.statutory_calculation.create',
                      ))
                    OutlinedButton(
                      onPressed: () => _run(
                        () => widget.service.calculateStatutory(id),
                        'Statutory calculated',
                      ),
                      child: const Text('Statutory'),
                    ),
                  if (const {'CALCULATED', 'CORRECTION'}.contains(status) &&
                      widget.auth.hasPermission('hr.payroll_run.update'))
                    FilledButton(
                      onPressed: () => _run(
                        () => widget.service.approvePayroll(id),
                        'Payroll submitted for workflow approval',
                      ),
                      child: const Text('Submit Approval'),
                    ),
                  if (status == 'APPROVED' &&
                      widget.auth.hasPermission('hr.payroll.close'))
                    FilledButton(
                      onPressed: () => _run(
                        () => widget.service.closePayroll(id),
                        'Payroll run closed',
                      ),
                      child: const Text('Close Payroll'),
                    ),
                  if (status == 'CLOSED' &&
                      widget.auth.hasPermission('hr.payroll.close')) ...[
                    OutlinedButton(
                      onPressed: () => _run(
                        () => widget.service.postPayrollToFinance(id),
                        'Finance posting staged in hr_finance_postings',
                      ),
                      child: const Text('Stage Finance Posting'),
                    ),
                    OutlinedButton(
                      onPressed: () => _reverseRun(id),
                      child: const Text('Reverse'),
                    ),
                  ],
                  if (status == 'CLOSED' &&
                      widget.auth.hasPermission('hr.payroll.payslip.release'))
                    OutlinedButton(
                      onPressed: () => _confirmBatchRelease(id),
                      child: const Text('Release Branch Payslips'),
                    ),
                  TextButton(
                    onPressed: () {
                      setState(() {
                        _selectedRunId = id;
                        _section = 'payslips';
                      });
                      widget.service.load('payslips', payrollRunId: id);
                    },
                    child: const Text('View Payslips'),
                  ),
                ],
              ),
            ],
          ),
        ),
      );
    }

    if (_section == 'payslips') {
      return Card(
        child: ListTile(
          title: Text('Employee ${row['employee_id'] ?? ''}'),
          subtitle: Text(
            'Gross: ${row['gross'] ?? 0} • Deductions: ${row['deductions'] ?? 0} • Net: ${row['net'] ?? 0}',
          ),
          trailing: Wrap(
            spacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status),
              if (widget.auth.hasPermission('hr.payslip.read'))
                OutlinedButton(
                  onPressed: () => _managePayslipVersions(row),
                  child: const Text('Versions & Corrections'),
                ),
              if (status == 'FINALIZED' &&
                  widget.auth.hasPermission('hr.payroll.payslip.release'))
                OutlinedButton(
                  onPressed: () => _confirmPayslipTransition(id, 'Release'),
                  child: const Text('Release'),
                ),
              if (status == 'RELEASED' &&
                  widget.auth.hasPermission('hr.payroll.payslip.withdraw'))
                OutlinedButton(
                  onPressed: () => _confirmPayslipTransition(id, 'Withdraw'),
                  child: const Text('Withdraw'),
                ),
            ],
          ),
        ),
      );
    }

    if (_section == 'payrollLoans' || _section == 'payrollReimbursements') {
      return Card(
        child: ListTile(
          title: Text(
            _section == 'payrollLoans'
                ? '${row['loan_type'] ?? 'LOAN'} • Principal ${row['principal'] ?? 0}'
                : '${row['category'] ?? ''} • Amount ${row['amount'] ?? 0}',
          ),
          subtitle: Text(
            _section == 'payrollLoans'
                ? 'Employee: ${row['employee_id'] ?? ''} • Outstanding: ${row['outstanding'] ?? 0}'
                : 'Employee: ${row['employee_id'] ?? ''} • ${row['description'] ?? ''}',
          ),
          trailing: Wrap(
            spacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status),
              if (const {'PENDING', 'DRAFT', 'CORRECTION'}.contains(status) &&
                  widget.auth.hasPermission(
                    _section == 'payrollLoans'
                        ? 'hr.payroll_loan.update'
                        : 'hr.payroll_reimbursement.update',
                  ))
                IconButton(
                  tooltip: 'Submit for approval',
                  icon: const Icon(Icons.approval),
                  onPressed: () => _run(
                    () => widget.service.submit(_section, id),
                    'Submitted for approval',
                  ),
                ),
            ],
          ),
        ),
      );
    }

    return Card(
      child: ListTile(
        title: Text(
          (row['code'] ??
                  row['name'] ??
                  row['adjustment_type'] ??
                  row['employee_id'] ??
                  id)
              .toString(),
        ),
        subtitle: Text(
          row['period_start'] != null
              ? '${row['period_start']} to ${row['period_end']}'
              : 'Amount/Gross: ${row['gross_monthly'] ?? row['amount'] ?? row['effective_from'] ?? ''}',
        ),
        trailing: row['status'] != null ? HrStatusBadge(status: status) : null,
      ),
    );
  }
}
