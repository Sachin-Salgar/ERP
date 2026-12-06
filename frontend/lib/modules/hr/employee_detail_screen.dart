import 'package:flutter/material.dart';
import 'package:get_it/get_it.dart';

import '../../core/auth/auth_service.dart';
import '../../presentation/ui/components/page_header.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class EmployeeDetailScreen extends StatefulWidget {
  final String employeeId;

  const EmployeeDetailScreen({super.key, required this.employeeId});

  @override
  State<EmployeeDetailScreen> createState() => _EmployeeDetailScreenState();
}

class _EmployeeDetailScreenState extends State<EmployeeDetailScreen> {
  late final HrService service;
  late final AuthService auth;
  Map<String, dynamic>? employee;
  bool loading = true;
  String? error;

  @override
  void initState() {
    super.initState();
    service = GetIt.I<HrService>();
    auth = GetIt.I<AuthService>();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _loadDetail();
    });
  }

  Future<void> _loadDetail() async {
    if (!mounted) return;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final emp = await service.getRecord('employees', widget.employeeId);
      final futures = <Future<void>>[
        if (auth.hasPermission('hr.employment_history.read'))
          service.load('employmentHistory', employeeId: widget.employeeId),
        if (auth.hasPermission('hr.employee_skill.read'))
          service.load('employeeSkills', employeeId: widget.employeeId),
        if (auth.hasPermission('hr.employee_document.read'))
          service.load('employeeDocuments', employeeId: widget.employeeId),
        if (auth.hasPermission('hr.access_history.read'))
          service.load('accessHistory', employeeId: widget.employeeId),
      ];
      await Future.wait(futures);
      if (mounted) {
        setState(() {
          employee = emp;
          loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          error = e.toString().replaceFirst('Exception: ', '');
          loading = false;
        });
      }
    }
  }

  Future<void> _runAction(Future<void> Function() fn, String okMessage) async {
    try {
      await fn();
      await _loadDetail();
      if (mounted) showHrSnackBar(context, okMessage);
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

  Future<void> _editProfile() async {
    final emp = employee;
    if (emp == null) return;
    final canUpdatePersonal = auth.hasPermission('hr.employee.personal.update');
    late final Map<String, List<HrSelectOption>> gradeOptions;
    try {
      gradeOptions = await loadHrReferenceOptions(
        service: service,
        auth: auth,
        references: {
          'grade': {'resource': 'grades', 'permission': 'hr.grade'},
        },
        record: emp,
      );
    } catch (e) {
      if (mounted)
        showHrSnackBar(
          context,
          e.toString().replaceFirst('Exception: ', ''),
          isError: true,
        );
      return;
    }
    final dateOfBirth = emp['date_of_birth']?.toString();
    final values = await showHrFormDialog(
      context,
      title: 'Edit Employee Profile',
      fields: [
        HrFieldSpec(
          key: 'first_name',
          label: 'First Name',
          required: true,
          initialValue: emp['first_name']?.toString(),
        ),
        HrFieldSpec(
          key: 'last_name',
          label: 'Last Name',
          initialValue: emp['last_name']?.toString(),
        ),
        HrFieldSpec(
          key: 'work_email',
          label: 'Work Email',
          initialValue: emp['work_email']?.toString(),
        ),
        if (canUpdatePersonal) ...[
          HrFieldSpec(
            key: 'middle_name',
            label: 'Middle Name',
            initialValue: emp['middle_name']?.toString(),
          ),
          HrFieldSpec(
            key: 'preferred_name',
            label: 'Preferred Name',
            initialValue: emp['preferred_name']?.toString(),
          ),
          HrFieldSpec(
            key: 'date_of_birth',
            label: 'Date of Birth (YYYY-MM-DD)',
            hint: 'YYYY-MM-DD',
            initialValue: dateOfBirth == null || dateOfBirth.length < 10
                ? dateOfBirth
                : dateOfBirth.substring(0, 10),
          ),
          HrFieldSpec(
            key: 'personal_email',
            label: 'Personal Email',
            initialValue: emp['personal_email']?.toString(),
          ),
          HrFieldSpec(
            key: 'phone',
            label: 'Phone',
            initialValue: emp['phone']?.toString(),
          ),
          HrFieldSpec(
            key: 'address',
            label: 'Address',
            multiline: true,
            initialValue: emp['address']?.toString(),
          ),
        ],
        HrFieldSpec(
          key: 'employment_type',
          label: 'Employment Type',
          initialValue: emp['employment_type']?.toString(),
        ),
        HrFieldSpec(
          key: 'grade',
          label: 'Grade',
          initialValue: emp['grade']?.toString(),
          options: gradeOptions['grade'],
        ),
        HrFieldSpec(
          key: 'cost_center',
          label: 'Cost Center',
          initialValue: emp['cost_center']?.toString(),
        ),
      ],
    );
    if (values == null) return;
    await _runAction(
      () => service.updateRecord('employees', widget.employeeId, values),
      'Employee profile updated',
    );
  }

  Future<void> _transitionStatus(String targetStatus) async {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Change Status to $targetStatus',
      fields: [
        HrFieldSpec(
          key: 'effectiveDate',
          label: 'Effective Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(key: 'reason', label: 'Reason', multiline: true),
      ],
      submitLabel: 'Confirm',
    );
    if (values == null) return;
    await _runAction(
      () => service.transitionEmployeeStatus(
        widget.employeeId,
        status: targetStatus,
        effectiveDate: values['effectiveDate']!,
        reason: values['reason'],
      ),
      'Employee status updated to $targetStatus',
    );
  }

  Future<void> _transfer() async {
    final emp = employee;
    if (emp == null) return;
    final today = DateTime.now().toIso8601String().substring(0, 10);
    late final Map<String, List<HrSelectOption>> referenceOptions;
    try {
      referenceOptions = await loadHrReferenceOptions(
        service: service,
        auth: auth,
        references: {
          'departmentId': {
            'resource': 'departments',
            'permission': 'hr.department',
          },
          'positionId': {'resource': 'positions', 'permission': 'hr.position'},
          'managerEmployeeId': {
            'resource': 'employees',
            'permission': 'hr.employee',
          },
          'grade': {'resource': 'grades', 'permission': 'hr.grade'},
        },
        record: {
          'id': widget.employeeId,
          'departmentId': emp['department_id'],
          'positionId': emp['position_id'],
          'managerEmployeeId': emp['manager_employee_id'],
        },
      );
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
    if (!mounted) return;

    final values = await showHrFormDialog(
      context,
      title: 'Transfer Employee',
      fields: [
        if (referenceOptions.containsKey('departmentId'))
          HrFieldSpec(
            key: 'departmentId',
            label: 'Target Department',
            initialValue: emp['department_id']?.toString(),
            options: referenceOptions['departmentId'],
          ),
        if (referenceOptions.containsKey('positionId'))
          HrFieldSpec(
            key: 'positionId',
            label: 'Target Position',
            initialValue: emp['position_id']?.toString(),
            options: referenceOptions['positionId'],
          ),
        if (referenceOptions.containsKey('managerEmployeeId'))
          HrFieldSpec(
            key: 'managerEmployeeId',
            label: 'Reporting Manager',
            initialValue: emp['manager_employee_id']?.toString(),
            options: referenceOptions['managerEmployeeId'],
          ),
        HrFieldSpec(
          key: 'grade',
          label: 'New Grade',
          initialValue: emp['grade']?.toString(),
          options: referenceOptions['grade'],
        ),
        HrFieldSpec(
          key: 'effectiveDate',
          label: 'Effective Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(key: 'reason', label: 'Reason', multiline: true),
      ],
      submitLabel: 'Transfer',
    );
    if (values == null) return;
    await _runAction(
      () => service.transferEmployee(
        widget.employeeId,
        departmentId:
            values['departmentId'] ?? emp['department_id']?.toString(),
        positionId: values['positionId'] ?? emp['position_id']?.toString(),
        managerEmployeeId:
            values['managerEmployeeId'] ??
            emp['manager_employee_id']?.toString() ??
            '',
        grade: values['grade'],
        effectiveDate: values['effectiveDate']!,
        reason: values['reason'],
      ),
      'Employee transferred',
    );
  }

  Future<void> _exitEmployee() async {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Record Employee Exit',
      fields: [
        HrFieldSpec(
          key: 'exitDate',
          label: 'Exit Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(
          key: 'exitType',
          label: 'Exit Type (RESIGNATION / TERMINATION / EXIT)',
          required: true,
          initialValue: 'RESIGNATION',
        ),
        const HrFieldSpec(key: 'reason', label: 'Reason', multiline: true),
      ],
      submitLabel: 'Record Exit',
    );
    if (values == null) return;
    await _runAction(
      () => service.exitEmployee(
        widget.employeeId,
        exitDate: values['exitDate']!,
        exitType: (values['exitType'] ?? 'EXIT').toUpperCase(),
        reason: values['reason'],
      ),
      'Employee exit recorded',
    );
  }

  Future<void> _rejoinEmployee() async {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Rejoin Employee',
      fields: [
        HrFieldSpec(
          key: 'joiningDate',
          label: 'Rejoining Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(key: 'reason', label: 'Reason', multiline: true),
      ],
      submitLabel: 'Rejoin',
    );
    if (values == null) return;
    await _runAction(
      () => service.rejoinEmployee(
        widget.employeeId,
        joiningDate: values['joiningDate']!,
        reason: values['reason'],
      ),
      'Employee rejoined as ACTIVE',
    );
  }

  Future<void> _updateAccess(String action) async {
    final label = action == 'SUSPEND'
        ? 'Suspend ERP Access'
        : action == 'REVOKE'
        ? 'Revoke ERP Access'
        : 'Restore ERP Access';
    final values = await showHrFormDialog(
      context,
      title: label,
      fields: [
        HrFieldSpec(
          key: 'reason',
          label: 'Reason',
          required: true,
          multiline: true,
        ),
      ],
      submitLabel: label,
    );
    if (values == null) return;
    await _runAction(
      () => service.updateEmployeeAccess(
        widget.employeeId,
        action: action,
        reason: values['reason'],
      ),
      action == 'SUSPEND'
          ? 'ERP access suspended'
          : action == 'REVOKE'
          ? 'ERP access revoked'
          : 'ERP access restored',
    );
  }

  Future<void> _grantAccess() async {
    final values = await showHrFormDialog(
      context,
      title: 'Grant ERP Access',
      fields: [
        const HrFieldSpec(key: 'username', label: 'Username', required: true),
        HrFieldSpec(
          key: 'email',
          label: 'Email',
          required: true,
          initialValue: employee?['work_email']?.toString(),
        ),
        const HrFieldSpec(
          key: 'password',
          label: 'Initial Password',
          required: true,
          obscureText: true,
        ),
        const HrFieldSpec(
          key: 'roleCode',
          label: 'Role Code',
          required: true,
          initialValue: 'member',
        ),
      ],
      submitLabel: 'Grant Access',
    );
    if (values == null) return;
    await _runAction(
      () => service.grantEmployeeAccess(
        widget.employeeId,
        username: values['username']!,
        email: values['email']!,
        password: values['password']!,
        roleCode: values['roleCode'] ?? 'member',
      ),
      'ERP user access granted',
    );
  }

  Future<void> _addSkill() async {
    final values = await showHrFormDialog(
      context,
      title: 'Add Employee Skill',
      fields: [
        const HrFieldSpec(
          key: 'skill_code',
          label: 'Skill Code',
          required: true,
        ),
        const HrFieldSpec(
          key: 'skill_name',
          label: 'Skill Name',
          required: true,
        ),
        const HrFieldSpec(
          key: 'proficiency',
          label: 'Proficiency',
          numberKind: HrNumberFieldKind.decimal,
        ),
        const HrFieldSpec(
          key: 'certification_reference',
          label: 'Certification Reference',
        ),
      ],
    );
    if (values == null) return;
    await _runAction(
      () => service.create('employeeSkills', {
        'employee_id': widget.employeeId,
        'skill_code': values['skill_code'],
        'skill_name': values['skill_name'],
        if (values['proficiency'] != null)
          'proficiency': double.parse(values['proficiency']!),
        if (values['certification_reference'] != null)
          'certification_reference': values['certification_reference'],
      }),
      'Skill added',
    );
  }

  Future<void> _addDocument() async {
    final values = await showHrFormDialog(
      context,
      title: 'Add Employee Document',
      fields: [
        const HrFieldSpec(
          key: 'document_type',
          label: 'Document Type',
          required: true,
        ),
        const HrFieldSpec(
          key: 'document_reference',
          label: 'Document Reference / URI',
          required: true,
        ),
        const HrFieldSpec(key: 'issued_on', label: 'Issued On (YYYY-MM-DD)'),
        const HrFieldSpec(
          key: 'expiry_date',
          label: 'Expiry Date (YYYY-MM-DD)',
        ),
      ],
    );
    if (values == null) return;
    await _runAction(
      () => service.create('employeeDocuments', {
        'employee_id': widget.employeeId,
        'document_type': values['document_type'],
        'document_reference': values['document_reference'],
        if (values['issued_on'] != null) 'issued_on': values['issued_on'],
        if (values['expiry_date'] != null) 'expiry_date': values['expiry_date'],
      }),
      'Document added',
    );
  }

  @override
  Widget build(BuildContext context) {
    final emp = employee;
    final status = emp?['employment_status']?.toString() ?? 'ACTIVE';
    final isSeparated = const {
      'EXITED',
      'RESIGNED',
      'TERMINATED',
    }.contains(status);
    final hasAccess = emp?['user_id'] != null;
    final history =
        service.data['employmentHistory'] ?? const <Map<String, dynamic>>[];
    final skills =
        service.data['employeeSkills'] ?? const <Map<String, dynamic>>[];
    final documents =
        service.data['employeeDocuments'] ?? const <Map<String, dynamic>>[];
    final accessLogs =
        service.data['accessHistory'] ?? const <Map<String, dynamic>>[];

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: _loadDetail,
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            ErpPageHeader(
              title: emp != null ? hrDisplayName(emp) : 'Employee Details',
              subtitle: emp != null
                  ? '${emp['employee_no'] ?? ''} • ${emp['work_email'] ?? emp['personal_email'] ?? ''}'
                  : 'Employee profile and lifecycle',
              breadcrumbs: const [
                ErpBreadcrumbItem(label: 'Dashboard'),
                ErpBreadcrumbItem(label: 'HR'),
                ErpBreadcrumbItem(label: 'Employee Details'),
              ],
              actions: [
                OutlinedButton.icon(
                  onPressed: () => Navigator.of(context).maybePop(),
                  icon: const Icon(Icons.arrow_back),
                  label: const Text('Back'),
                ),
                if (emp != null && auth.hasPermission('hr.employee.update'))
                  FilledButton.icon(
                    onPressed: _editProfile,
                    icon: const Icon(Icons.edit_outlined),
                    label: const Text('Edit Profile'),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            if (loading || error != null || emp == null)
              HrEmptyOrErrorState(
                loading: loading,
                error: error,
                isEmpty: emp == null,
                emptyMessage: 'Employee record not found.',
                onRetry: _loadDetail,
              )
            else ...[
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            'Employment Overview',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const Spacer(),
                          HrStatusBadge(status: status),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 24,
                        runSpacing: 8,
                        children: [
                          Text('Employee No: ${emp['employee_no'] ?? '-'}'),
                          Text('Joining Date: ${emp['joining_date'] ?? '-'}'),
                          Text('Type: ${emp['employment_type'] ?? '-'}'),
                          Text('Grade: ${emp['grade'] ?? '-'}'),
                          Text('Branch: ${emp['branch_id'] ?? '-'}'),
                          Text('Department: ${emp['department_id'] ?? '-'}'),
                          Text('Position: ${emp['position_id'] ?? '-'}'),
                          Text('ERP User: ${emp['user_id'] ?? 'Not linked'}'),
                        ],
                      ),
                      const SizedBox(height: 16),
                      if (auth.hasPermission('hr.employee.update'))
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (status == 'PROBATION')
                              FilledButton.tonal(
                                onPressed: () => _transitionStatus('ACTIVE'),
                                child: const Text('Confirm Employee'),
                              ),
                            if (status == 'ACTIVE')
                              OutlinedButton(
                                onPressed: () => _transitionStatus('SUSPENDED'),
                                child: const Text('Suspend'),
                              ),
                            if (status == 'SUSPENDED')
                              FilledButton.tonal(
                                onPressed: () => _transitionStatus('ACTIVE'),
                                child: const Text('Reinstate'),
                              ),
                            if (!isSeparated)
                              OutlinedButton(
                                onPressed: _transfer,
                                child: const Text('Transfer'),
                              ),
                            if (!isSeparated)
                              OutlinedButton(
                                onPressed: _exitEmployee,
                                child: const Text('Record Exit'),
                              ),
                            if (isSeparated)
                              FilledButton.tonal(
                                onPressed: _rejoinEmployee,
                                child: const Text('Rejoin'),
                              ),
                          ],
                        ),
                      if (auth.hasPermission('hr.employee.grant_access')) ...[
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (!hasAccess && !isSeparated)
                              FilledButton.icon(
                                onPressed: _grantAccess,
                                icon: const Icon(Icons.key_outlined),
                                label: const Text('Grant ERP Access'),
                              ),
                            if (hasAccess) ...[
                              OutlinedButton(
                                onPressed: () => _updateAccess('SUSPEND'),
                                child: const Text('Suspend Access'),
                              ),
                              OutlinedButton(
                                onPressed: () => _updateAccess('REVOKE'),
                                child: const Text('Revoke Access'),
                              ),
                              if (!isSeparated)
                                OutlinedButton(
                                  onPressed: () => _updateAccess('RESTORE'),
                                  child: const Text('Restore Access'),
                                ),
                            ],
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              if (auth.hasPermission('hr.employee.personal.read')) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Personal & Contact Information',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 8),
                        for (final entry in const [
                          ('Middle Name', 'middle_name'),
                          ('Preferred Name', 'preferred_name'),
                          ('Date of Birth', 'date_of_birth'),
                          ('Personal Email', 'personal_email'),
                          ('Phone', 'phone'),
                          ('Address', 'address'),
                        ])
                          if (emp[entry.$2] != null &&
                              emp[entry.$2].toString().trim().isNotEmpty)
                            ListTile(
                              dense: true,
                              title: Text(entry.$1),
                              subtitle: Text(
                                entry.$2 == 'date_of_birth'
                                    ? emp[entry.$2].toString().split('T').first
                                    : emp[entry.$2].toString(),
                              ),
                            ),
                        if ([
                          'middle_name',
                          'preferred_name',
                          'date_of_birth',
                          'personal_email',
                          'phone',
                          'address',
                        ].every(
                          (key) =>
                              emp[key] == null ||
                              emp[key].toString().trim().isEmpty,
                        ))
                          const Text('No personal information recorded.'),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
              ],
              _sectionCard(
                context,
                title: 'Employment History',
                emptyMessage: 'No employment history recorded yet.',
                rows: history,
                rowBuilder: (r) => ListTile(
                  title: Text('${r['action'] ?? 'CHANGE'}'),
                  subtitle: Text(
                    'Effective: ${r['effective_from'] ?? '-'} • ${r['notes'] ?? ''}',
                  ),
                ),
              ),
              const SizedBox(height: 16),
              _sectionCard(
                context,
                title: 'Skills & Qualifications',
                emptyMessage: 'No skills recorded.',
                action: auth.hasPermission('hr.employee_skill.create')
                    ? TextButton.icon(
                        onPressed: _addSkill,
                        icon: const Icon(Icons.add),
                        label: const Text('Add Skill'),
                      )
                    : null,
                rows: skills,
                rowBuilder: (r) => ListTile(
                  title: Text('${r['skill_name'] ?? r['skill_code'] ?? ''}'),
                  subtitle: Text(
                    'Code: ${r['skill_code'] ?? '-'} • Proficiency: ${r['proficiency'] ?? '-'}',
                  ),
                ),
              ),
              const SizedBox(height: 16),
              _sectionCard(
                context,
                title: 'Employee Documents',
                emptyMessage: 'No documents recorded.',
                action: auth.hasPermission('hr.employee_document.create')
                    ? TextButton.icon(
                        onPressed: _addDocument,
                        icon: const Icon(Icons.add),
                        label: const Text('Add Document'),
                      )
                    : null,
                rows: documents,
                rowBuilder: (r) => ListTile(
                  title: Text('${r['document_type'] ?? ''}'),
                  subtitle: Text(
                    'Ref: ${r['document_reference'] ?? '-'} • Expiry: ${r['expiry_date'] ?? 'None'}',
                  ),
                ),
              ),
              const SizedBox(height: 16),
              _sectionCard(
                context,
                title: 'ERP Access Audit History',
                emptyMessage: 'No access events recorded.',
                rows: accessLogs,
                rowBuilder: (r) => ListTile(
                  title: Text('${r['action'] ?? ''}'),
                  subtitle: Text(
                    'Reason: ${r['reason'] ?? '-'} • At: ${r['changed_at'] ?? ''}',
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _sectionCard(
    BuildContext context, {
    required String title,
    required String emptyMessage,
    required List<Map<String, dynamic>> rows,
    required Widget Function(Map<String, dynamic>) rowBuilder,
    Widget? action,
  }) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(title, style: Theme.of(context).textTheme.titleMedium),
                const Spacer(),
                if (action != null) action,
              ],
            ),
            const SizedBox(height: 8),
            if (rows.isEmpty)
              Text(emptyMessage, style: Theme.of(context).textTheme.bodySmall)
            else
              for (final row in rows) rowBuilder(row),
          ],
        ),
      ),
    );
  }
}
