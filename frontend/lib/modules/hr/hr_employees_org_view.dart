import 'package:flutter/material.dart';

import '../../core/auth/auth_service.dart';
import 'employee_detail_screen.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class HrEmployeesOrgView extends StatefulWidget {
  final HrService service;
  final AuthService auth;
  final bool showOrganization;

  const HrEmployeesOrgView({
    super.key,
    required this.service,
    required this.auth,
    this.showOrganization = false,
  });

  @override
  State<HrEmployeesOrgView> createState() => _HrEmployeesOrgViewState();
}

class _HrEmployeesOrgViewState extends State<HrEmployeesOrgView> {
  final _searchController = TextEditingController();
  String _orgResource = 'departments';

  static const _orgResources = <Map<String, String>>[
    {
      'resource': 'departments',
      'label': 'Departments',
      'perm': 'hr.department',
    },
    {'resource': 'positions', 'label': 'Positions', 'perm': 'hr.position'},
    {'resource': 'divisions', 'label': 'Divisions', 'perm': 'hr.division'},
    {
      'resource': 'businessUnits',
      'label': 'Business Units',
      'perm': 'hr.business_unit',
    },
    {'resource': 'grades', 'label': 'Grades', 'perm': 'hr.grade'},
    {
      'resource': 'headcountPlans',
      'label': 'Headcount Plans',
      'perm': 'hr.headcount_plan',
    },
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (widget.showOrganization) {
        widget.service.load(_orgResource);
      } else {
        widget.service.loadEmployees();
      }
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _createEmployee() async {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final values = await showHrFormDialog(
      context,
      title: 'Add Employee',
      submitLabel: 'Create Employee',
      fields: [
        const HrFieldSpec(
          key: 'employee_no',
          label: 'Employee No',
          required: true,
        ),
        const HrFieldSpec(
          key: 'first_name',
          label: 'First Name',
          required: true,
        ),
        const HrFieldSpec(key: 'last_name', label: 'Last Name'),
        const HrFieldSpec(key: 'work_email', label: 'Work Email'),
        const HrFieldSpec(key: 'phone', label: 'Phone'),
        HrFieldSpec(
          key: 'joining_date',
          label: 'Joining Date (YYYY-MM-DD)',
          required: true,
          initialValue: today,
        ),
        const HrFieldSpec(
          key: 'employment_type',
          label: 'Employment Type',
          initialValue: 'PERMANENT',
        ),
        const HrFieldSpec(
          key: 'employment_status',
          label: 'Status (ACTIVE / PROBATION)',
          initialValue: 'ACTIVE',
        ),
        const HrFieldSpec(key: 'department_id', label: 'Department ID'),
        const HrFieldSpec(key: 'position_id', label: 'Position ID'),
      ],
    );
    if (values == null) return;
    try {
      await widget.service.createEmployee(values);
      if (mounted) showHrSnackBar(context, 'Employee created');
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

  Future<void> _createOrgRecord() async {
    final List<HrFieldSpec> fields;
    if (_orgResource == 'positions') {
      fields = const [
        HrFieldSpec(key: 'code', label: 'Code', required: true),
        HrFieldSpec(key: 'title', label: 'Title', required: true),
        HrFieldSpec(key: 'department_id', label: 'Department ID'),
        HrFieldSpec(key: 'grade', label: 'Grade'),
        HrFieldSpec(
          key: 'budgeted_headcount',
          label: 'Budgeted Headcount',
          initialValue: '1',
          numberKind: HrNumberFieldKind.integer,
        ),
      ];
    } else if (_orgResource == 'grades') {
      fields = const [
        HrFieldSpec(key: 'code', label: 'Grade Code', required: true),
        HrFieldSpec(key: 'name', label: 'Grade Name', required: true),
        HrFieldSpec(
          key: 'min_salary',
          label: 'Minimum Salary',
          numberKind: HrNumberFieldKind.decimal,
        ),
        HrFieldSpec(
          key: 'max_salary',
          label: 'Maximum Salary',
          numberKind: HrNumberFieldKind.decimal,
        ),
      ];
    } else if (_orgResource == 'headcountPlans') {
      fields = const [
        HrFieldSpec(
          key: 'fiscal_year',
          label: 'Fiscal Year',
          required: true,
          numberKind: HrNumberFieldKind.integer,
        ),
        HrFieldSpec(key: 'department_id', label: 'Department ID'),
        HrFieldSpec(key: 'position_id', label: 'Position ID'),
        HrFieldSpec(
          key: 'planned_headcount',
          label: 'Planned Headcount',
          required: true,
          initialValue: '1',
          numberKind: HrNumberFieldKind.integer,
        ),
      ];
    } else {
      fields = const [
        HrFieldSpec(key: 'code', label: 'Code', required: true),
        HrFieldSpec(key: 'name', label: 'Name', required: true),
      ];
    }

    final values = await showHrFormDialog(
      context,
      title: 'Create $_orgResource Record',
      fields: fields,
    );
    if (values == null) return;
    final payload = <String, dynamic>{...values};
    for (final numKey in [
      'budgeted_headcount',
      'min_salary',
      'max_salary',
      'fiscal_year',
      'planned_headcount',
    ]) {
      if (payload[numKey] != null) {
        payload[numKey] =
            const {
              'budgeted_headcount',
              'fiscal_year',
              'planned_headcount',
            }.contains(numKey)
            ? int.parse(payload[numKey].toString())
            : double.parse(payload[numKey].toString());
      }
    }
    try {
      await widget.service.create(_orgResource, payload);
      if (mounted) showHrSnackBar(context, 'Organization record created');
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

  @override
  Widget build(BuildContext context) {
    if (widget.showOrganization) {
      return _buildOrgView(context);
    }
    return _buildEmployeesView(context);
  }

  Widget _buildEmployeesView(BuildContext context) {
    final rows = widget.service.data['employees'] ?? widget.service.employees;
    final canCreate = widget.auth.hasPermission('hr.employee.create');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 320,
              child: TextField(
                controller: _searchController,
                onSubmitted: (v) => widget.service.loadEmployees(search: v),
                decoration: InputDecoration(
                  labelText: 'Search employees',
                  prefixIcon: const Icon(Icons.search),
                  suffixIcon: IconButton(
                    icon: const Icon(Icons.arrow_forward),
                    onPressed: () => widget.service.loadEmployees(
                      search: _searchController.text,
                    ),
                  ),
                ),
              ),
            ),
            IconButton(
              tooltip: 'Refresh employees',
              onPressed: () =>
                  widget.service.loadEmployees(search: _searchController.text),
              icon: const Icon(Icons.refresh),
            ),
            if (canCreate)
              FilledButton.icon(
                onPressed: _createEmployee,
                icon: const Icon(Icons.person_add_alt_1),
                label: const Text('Add Employee'),
              ),
          ],
        ),
        const SizedBox(height: 16),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No employees found in this branch.',
          onRetry: widget.service.loadEmployees,
        ),
        for (final emp in rows)
          Card(
            child: ListTile(
              title: Text(
                '${emp['employee_no'] ?? ''} — ${hrDisplayName(emp)}',
              ),
              subtitle: Text(
                [
                      emp['work_email'] ?? emp['personal_email'],
                      emp['employment_type'],
                      'Joined ${emp['joining_date'] ?? '-'}',
                    ]
                    .where((x) => x != null && x.toString().isNotEmpty)
                    .join(' • '),
              ),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  HrStatusBadge(
                    status: emp['employment_status']?.toString() ?? 'ACTIVE',
                  ),
                  const SizedBox(width: 8),
                  const Icon(Icons.chevron_right),
                ],
              ),
              onTap: () {
                final id = emp['id']?.toString();
                if (id == null || id.isEmpty) return;
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => EmployeeDetailScreen(employeeId: id),
                  ),
                );
              },
            ),
          ),
      ],
    );
  }

  Widget _buildOrgView(BuildContext context) {
    final meta = _orgResources.firstWhere(
      (r) => r['resource'] == _orgResource,
      orElse: () => _orgResources.first,
    );
    final rows = widget.service.data[_orgResource] ?? const [];
    final canCreate = widget.auth.hasPermission('${meta['perm']}.create');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final item in _orgResources)
              ChoiceChip(
                label: Text(item['label']!),
                selected: _orgResource == item['resource'],
                onSelected: (_) {
                  setState(() => _orgResource = item['resource']!);
                  widget.service.load(_orgResource);
                },
              ),
            const SizedBox(width: 8),
            if (canCreate)
              FilledButton.icon(
                onPressed: _createOrgRecord,
                icon: const Icon(Icons.add),
                label: Text('New ${meta['label']}'),
              ),
          ],
        ),
        const SizedBox(height: 16),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No ${meta['label']} records found.',
          onRetry: () => widget.service.load(_orgResource),
        ),
        for (final row in rows)
          Card(
            child: ListTile(
              title: Text(
                (row['name'] ?? row['title'] ?? row['fiscal_year'] ?? row['id'])
                    .toString(),
              ),
              subtitle: Text(
                'Code: ${row['code'] ?? row['department_id'] ?? '-'}',
              ),
              trailing: HrStatusBadge(
                status: row['status']?.toString() ?? 'ACTIVE',
              ),
            ),
          ),
      ],
    );
  }
}
