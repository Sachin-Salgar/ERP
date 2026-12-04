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
  final _orgSearchController = TextEditingController();
  String _orgResource = 'departments';
  bool _showOrgChart = false;
  bool _showOrgHierarchy = false;

  static const _orgResources = <Map<String, String>>[
    {
      'resource': 'departments',
      'label': 'Departments',
      'perm': 'hr.department',
    },
    {'resource': 'positions', 'label': 'Positions', 'perm': 'hr.position'},
    {'resource': 'divisions', 'label': 'Divisions', 'perm': 'hr.division'},
    {'resource': 'sections', 'label': 'Sections', 'perm': 'hr.section'},
    {'resource': 'teams', 'label': 'Teams', 'perm': 'hr.team'},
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
  static const _deactivatableOrgResources = {
    'businessUnits',
    'divisions',
    'departments',
    'sections',
    'teams',
    'positions',
  };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (widget.showOrganization) {
        for (final resource in _orgResources) {
          if (widget.auth.hasPermission('${resource['perm']}.read')) {
            _orgResource = resource['resource']!;
            widget.service.load(_orgResource);
            return;
          }
        }
      } else {
        widget.service.loadEmployees();
      }
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    _orgSearchController.dispose();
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

  Future<Map<String, List<HrSelectOption>>> _loadOrganizationReferenceOptions({
    Map<String, dynamic>? record,
  }) async {
    final references = <String, Map<String, String>>{};
    void addReference(String field, String resource, String permission) {
      references[field] = {'resource': resource, 'permission': permission};
    }

    switch (_orgResource) {
      case 'positions':
        addReference('department_id', 'departments', 'hr.department');
        addReference('reports_to_position_id', 'positions', 'hr.position');
      case 'departments':
        addReference('parent_id', 'departments', 'hr.department');
      case 'divisions':
        addReference('business_unit_id', 'businessUnits', 'hr.business_unit');
      case 'sections':
        addReference('division_id', 'divisions', 'hr.division');
        addReference('department_id', 'departments', 'hr.department');
      case 'teams':
        addReference('section_id', 'sections', 'hr.section');
        addReference('manager_employee_id', 'employees', 'hr.employee');
      case 'headcountPlans':
        addReference('department_id', 'departments', 'hr.department');
        addReference('position_id', 'positions', 'hr.position');
    }

    final options = <String, List<HrSelectOption>>{};
    for (final entry in references.entries) {
      final resource = entry.value['resource']!;
      final permission = entry.value['permission']!;
      if (!widget.auth.hasPermission('$permission.read')) continue;

      await widget.service.loadAllRecords(resource);
      if (widget.service.error case final error?) {
        throw StateError(error);
      }

      final rows = widget.service.data[resource] ?? const [];
      final resourceOptions = <HrSelectOption>[];
      for (final row in rows) {
        final id = row['id']?.toString();
        if (id == null || id.isEmpty || id == record?['id']?.toString()) {
          continue;
        }
        final code = row['code']?.toString();
        final name = (row['name'] ?? row['title'])?.toString();
        final label = [
          name,
          if (code != null && code.isNotEmpty) code,
        ].whereType<String>().where((value) => value.isNotEmpty).join(' — ');
        resourceOptions.add(
          HrSelectOption(value: id, label: label.isEmpty ? id : label),
        );
      }

      final currentValue = record?[entry.key]?.toString();
      if (currentValue != null &&
          currentValue.isNotEmpty &&
          !resourceOptions.any((option) => option.value == currentValue)) {
        resourceOptions.add(
          HrSelectOption(
            value: currentValue,
            label: 'Current value ($currentValue)',
          ),
        );
      }
      options[entry.key] = resourceOptions;
    }
    return options;
  }

  Future<List<HrFieldSpec>> _organizationFields({
    Map<String, dynamic>? record,
  }) async {
    final referenceOptions = await _loadOrganizationReferenceOptions(
      record: record,
    );
    HrFieldSpec field(
      String key,
      String label, {
      bool required = false,
      String? defaultValue,
      HrNumberFieldKind? numberKind,
      List<HrSelectOption>? options,
    }) => HrFieldSpec(
      key: key,
      label: label,
      required: required,
      initialValue: record?[key]?.toString() ?? defaultValue,
      numberKind: numberKind,
      options: options,
    );

    if (_orgResource == 'positions') {
      return [
        field('code', 'Code', required: true),
        field('title', 'Title', required: true),
        if (referenceOptions['department_id'] != null)
          field(
            'department_id',
            'Department',
            options: referenceOptions['department_id'],
          ),
        if (referenceOptions['reports_to_position_id'] != null)
          field(
            'reports_to_position_id',
            'Reports To Position',
            options: referenceOptions['reports_to_position_id'],
          ),
        field('grade', 'Grade'),
        field(
          'budgeted_headcount',
          'Budgeted Headcount',
          defaultValue: '1',
          numberKind: HrNumberFieldKind.decimal,
        ),
      ];
    }
    if (_orgResource == 'departments') {
      return [
        field('code', 'Code', required: true),
        field('name', 'Name', required: true),
        if (referenceOptions['parent_id'] != null)
          field(
            'parent_id',
            'Parent Department',
            options: referenceOptions['parent_id'],
          ),
      ];
    }
    if (_orgResource == 'divisions') {
      return [
        field('code', 'Code', required: true),
        field('name', 'Name', required: true),
        if (referenceOptions['business_unit_id'] != null)
          field(
            'business_unit_id',
            'Business Unit',
            options: referenceOptions['business_unit_id'],
          ),
      ];
    }
    if (_orgResource == 'sections') {
      return [
        field('code', 'Code', required: true),
        field('name', 'Name', required: true),
        if (referenceOptions['division_id'] != null)
          field(
            'division_id',
            'Division',
            options: referenceOptions['division_id'],
          ),
        if (referenceOptions['department_id'] != null)
          field(
            'department_id',
            'Department',
            options: referenceOptions['department_id'],
          ),
      ];
    }
    if (_orgResource == 'teams') {
      return [
        field('code', 'Code', required: true),
        field('name', 'Name', required: true),
        if (referenceOptions['section_id'] != null)
          field(
            'section_id',
            'Section',
            options: referenceOptions['section_id'],
          ),
        if (referenceOptions['manager_employee_id'] != null)
          field(
            'manager_employee_id',
            'Manager Employee',
            options: referenceOptions['manager_employee_id'],
          ),
      ];
    }
    if (_orgResource == 'grades') {
      return [
        field('code', 'Grade Code', required: true),
        field('name', 'Grade Name', required: true),
        field(
          'min_salary',
          'Minimum Salary',
          numberKind: HrNumberFieldKind.decimal,
        ),
        field(
          'max_salary',
          'Maximum Salary',
          numberKind: HrNumberFieldKind.decimal,
        ),
      ];
    }
    if (_orgResource == 'headcountPlans') {
      return [
        field(
          'fiscal_year',
          'Fiscal Year',
          required: true,
          numberKind: HrNumberFieldKind.integer,
        ),
        if (referenceOptions['department_id'] != null)
          field(
            'department_id',
            'Department',
            options: referenceOptions['department_id'],
          ),
        if (referenceOptions['position_id'] != null)
          field(
            'position_id',
            'Position',
            options: referenceOptions['position_id'],
          ),
        field(
          'planned_headcount',
          'Planned Headcount',
          required: true,
          defaultValue: '1',
          numberKind: HrNumberFieldKind.integer,
        ),
      ];
    }
    return [
      field('code', 'Code', required: true),
      field('name', 'Name', required: true),
    ];
  }

  Map<String, dynamic> _organizationPayload(Map<String, String> values) {
    final payload = <String, dynamic>{...values};
    for (final relationship in [
      'parent_id',
      'business_unit_id',
      'division_id',
      'department_id',
      'section_id',
      'position_id',
      'reports_to_position_id',
      'manager_employee_id',
    ]) {
      if (payload.containsKey(relationship)) {
        payload[relationship] = payload[relationship] == ''
            ? null
            : payload[relationship];
      }
    }
    for (final numKey in [
      'budgeted_headcount',
      'min_salary',
      'max_salary',
      'fiscal_year',
      'planned_headcount',
    ]) {
      if (payload[numKey] != null) {
        payload[numKey] =
            const {'fiscal_year', 'planned_headcount'}.contains(numKey)
            ? int.parse(payload[numKey].toString())
            : double.parse(payload[numKey].toString());
      }
    }
    return payload;
  }

  Future<void> _createOrgRecord() async {
    late final List<HrFieldSpec> fields;
    try {
      fields = await _organizationFields();
    } catch (e) {
      if (mounted) {
        showHrSnackBar(
          context,
          e.toString().replaceFirst('Bad state: ', ''),
          isError: true,
        );
      }
      return;
    }
    if (!mounted) return;
    final values = await showHrFormDialog(
      context,
      title: 'Create $_orgResource Record',
      fields: fields,
    );
    if (values == null) return;
    try {
      await widget.service.create(_orgResource, _organizationPayload(values));
      await _loadOrgRecords();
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

  Future<void> _editOrgRecord(Map<String, dynamic> record) async {
    final id = record['id']?.toString();
    if (id == null || id.isEmpty) return;
    late final List<HrFieldSpec> fields;
    try {
      fields = await _organizationFields(record: record);
    } catch (e) {
      if (mounted) {
        showHrSnackBar(
          context,
          e.toString().replaceFirst('Bad state: ', ''),
          isError: true,
        );
      }
      return;
    }
    if (!mounted) return;
    final values = await showHrFormDialog(
      context,
      title: 'Edit $_orgResource Record',
      submitLabel: 'Update',
      fields: fields,
    );
    if (values == null) return;
    try {
      await widget.service.updateRecord(
        _orgResource,
        id,
        _organizationPayload(values),
      );
      await _loadOrgRecords();
      if (mounted) showHrSnackBar(context, 'Organization record updated');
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

  Future<void> _deactivateOrgRecord(Map<String, dynamic> record) async {
    final id = record['id']?.toString();
    if (id == null || id.isEmpty) return;
    final name = record['name'] ?? record['title'] ?? record['code'] ?? id;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Deactivate organization record?'),
        content: Text('$name will remain in history but will be inactive.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Confirm deactivation'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await widget.service.deleteRecord(_orgResource, id, reload: false);
      await _loadOrgRecords();
      if (mounted) showHrSnackBar(context, 'Organization record deactivated');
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

  Future<void> _loadOrgRecords() {
    final search = _orgSearchController.text.trim();
    return _showOrgHierarchy
        ? widget.service.loadAllRecords(_orgResource, search: search)
        : widget.service.load(_orgResource, search: search);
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
            if (!_showOrgChart)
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
              onPressed: _showOrgChart
                  ? widget.service.loadAllEmployees
                  : () => widget.service.loadEmployees(
                      search: _searchController.text,
                    ),
              icon: const Icon(Icons.refresh),
            ),
            if (canCreate && !_showOrgChart)
              FilledButton.icon(
                onPressed: _createEmployee,
                icon: const Icon(Icons.person_add_alt_1),
                label: const Text('Add Employee'),
              ),
            TextButton.icon(
              onPressed: () async {
                if (_showOrgChart) {
                  setState(() => _showOrgChart = false);
                  return;
                }
                setState(() => _showOrgChart = true);
                await widget.service.loadAllEmployees();
              },
              icon: Icon(
                _showOrgChart ? Icons.list_alt : Icons.account_tree_outlined,
              ),
              label: Text(
                _showOrgChart ? 'Employee list' : 'Organization chart',
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        HrEmptyOrErrorState(
          loading: widget.service.loading && rows.isEmpty,
          error: widget.service.error,
          isEmpty: rows.isEmpty,
          emptyMessage: 'No employees found in this branch.',
          onRetry: _showOrgChart
              ? widget.service.loadAllEmployees
              : widget.service.loadEmployees,
        ),
        if (_showOrgChart)
          _buildOrganizationChart(rows)
        else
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

  Widget _buildOrganizationChart(List<Map<String, dynamic>> rows) {
    final employeesById = <String, Map<String, dynamic>>{};
    for (final row in rows) {
      final id = row['id']?.toString();
      if (id != null && id.isNotEmpty) employeesById[id] = row;
    }

    final reportsByManager = <String, List<Map<String, dynamic>>>{};
    final roots = <Map<String, dynamic>>[];
    for (final employee in employeesById.values) {
      final managerId = employee['manager_employee_id']?.toString();
      if (managerId == null || !employeesById.containsKey(managerId)) {
        roots.add(employee);
      } else {
        reportsByManager.putIfAbsent(managerId, () => []).add(employee);
      }
    }
    int compareEmployees(Map<String, dynamic> a, Map<String, dynamic> b) =>
        (a['employee_no']?.toString() ?? '').compareTo(
          b['employee_no']?.toString() ?? '',
        );
    roots.sort(compareEmployees);
    for (final reports in reportsByManager.values) {
      reports.sort(compareEmployees);
    }

    final visited = <String>{};
    final nodes = <Widget>[
      for (final root in roots) ...[
        _buildOrganizationNode(root, reportsByManager, employeesById, visited),
      ],
      for (final employee in employeesById.values)
        if (!visited.contains(employee['id'].toString()))
          _buildOrganizationNode(
            employee,
            reportsByManager,
            employeesById,
            visited,
          ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 8),
          child: Text('Current branch reporting structure'),
        ),
        ...nodes,
      ],
    );
  }

  Widget _buildOrganizationNode(
    Map<String, dynamic> employee,
    Map<String, List<Map<String, dynamic>>> reportsByManager,
    Map<String, Map<String, dynamic>> employeesById,
    Set<String> visited, {
    int depth = 0,
  }) {
    final id = employee['id'].toString();
    if (!visited.add(id)) {
      return Padding(
        padding: EdgeInsets.only(left: depth * 24.0),
        child: const Text('Reporting cycle detected in employee data.'),
      );
    }
    final managerId = employee['manager_employee_id']?.toString();
    final manager = managerId == null ? null : employeesById[managerId];
    final managerName = manager == null ? null : hrDisplayName(manager);
    final reports = reportsByManager[id] ?? const [];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          key: ValueKey('hr-org-chart-indent-$id'),
          padding: EdgeInsets.only(left: depth * 24.0),
          child: Card(
            child: ListTile(
              key: ValueKey('hr-org-chart-employee-$id'),
              dense: true,
              title: Text(
                '${employee['employee_no'] ?? ''} — ${hrDisplayName(employee)}',
              ),
              subtitle: managerName == null
                  ? null
                  : Text('Manager: $managerName'),
              trailing: HrStatusBadge(
                status: employee['employment_status']?.toString() ?? 'ACTIVE',
              ),
            ),
          ),
        ),
        for (final report in reports)
          _buildOrganizationNode(
            report,
            reportsByManager,
            employeesById,
            visited,
            depth: depth + 1,
          ),
      ],
    );
  }

  Widget _buildOrgView(BuildContext context) {
    final visibleResources = _orgResources
        .where(
          (resource) => widget.auth.hasPermission('${resource['perm']}.read'),
        )
        .toList();
    if (visibleResources.isEmpty) {
      return const Center(
        child: Text('No organization resources are available.'),
      );
    }
    final meta = _orgResources.firstWhere(
      (r) => r['resource'] == _orgResource,
      orElse: () => _orgResources.first,
    );
    final rows = widget.service.data[_orgResource] ?? const [];
    final canCreate = widget.auth.hasPermission('${meta['perm']}.create');
    final canUpdate = widget.auth.hasPermission('${meta['perm']}.update');
    final canDeactivate =
        _deactivatableOrgResources.contains(_orgResource) &&
        widget.auth.hasPermission('${meta['perm']}.delete');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final item in visibleResources)
              ChoiceChip(
                label: Text(item['label']!),
                selected: _orgResource == item['resource'],
                onSelected: (_) {
                  setState(() {
                    _orgResource = item['resource']!;
                    _showOrgHierarchy = false;
                    _orgSearchController.clear();
                  });
                  _loadOrgRecords();
                },
              ),
            SizedBox(
              width: 320,
              child: TextField(
                key: const ValueKey('hr-org-search'),
                controller: _orgSearchController,
                onSubmitted: (_) => _loadOrgRecords(),
                decoration: InputDecoration(
                  labelText: 'Search ${meta['label']!.toLowerCase()}',
                  prefixIcon: const Icon(Icons.search),
                  suffixIcon: IconButton(
                    tooltip: 'Search organization records',
                    onPressed: _loadOrgRecords,
                    icon: const Icon(Icons.arrow_forward),
                  ),
                ),
              ),
            ),
            IconButton(
              tooltip: 'Refresh organization records',
              onPressed: _loadOrgRecords,
              icon: const Icon(Icons.refresh),
            ),
            if (_orgResource == 'departments' || _orgResource == 'positions')
              TextButton.icon(
                onPressed: () async {
                  if (_showOrgHierarchy) {
                    setState(() => _showOrgHierarchy = false);
                    return;
                  }
                  setState(() => _showOrgHierarchy = true);
                  await _loadOrgRecords();
                },
                icon: Icon(
                  _showOrgHierarchy
                      ? Icons.view_list_outlined
                      : Icons.account_tree_outlined,
                ),
                label: Text(
                  _showOrgHierarchy
                      ? 'Flat list'
                      : '${meta['label']} hierarchy',
                ),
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
          onRetry: _loadOrgRecords,
        ),
        if (_showOrgHierarchy)
          _buildOrganizationResourceHierarchy(
            rows,
            resource: _orgResource,
            label: meta['label']!,
          )
        else
          for (final row in rows)
            Card(
              child: ListTile(
                title: Text(
                  (row['name'] ??
                          row['title'] ??
                          row['fiscal_year'] ??
                          row['id'])
                      .toString(),
                ),
                subtitle: Text(
                  'Code: ${row['code'] ?? row['department_id'] ?? '-'}',
                ),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    HrStatusBadge(
                      status: row['status']?.toString() ?? 'ACTIVE',
                    ),
                    if (canUpdate ||
                        (canDeactivate &&
                            row['status']?.toString() != 'INACTIVE'))
                      PopupMenuButton<String>(
                        tooltip: 'Actions for ${meta['label']} record',
                        onSelected: (action) {
                          if (action == 'edit') {
                            _editOrgRecord(row);
                          } else if (action == 'deactivate') {
                            _deactivateOrgRecord(row);
                          }
                        },
                        itemBuilder: (context) => [
                          if (canUpdate)
                            const PopupMenuItem(
                              value: 'edit',
                              child: Text('Edit'),
                            ),
                          if (canDeactivate &&
                              row['status']?.toString() != 'INACTIVE')
                            const PopupMenuItem(
                              value: 'deactivate',
                              child: Text('Deactivate'),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
      ],
    );
  }

  Widget _buildOrganizationResourceHierarchy(
    List<Map<String, dynamic>> rows, {
    required String resource,
    required String label,
  }) {
    final parentField = resource == 'departments'
        ? 'parent_id'
        : 'reports_to_position_id';
    final nodesById = <String, Map<String, dynamic>>{
      for (final row in rows)
        if (row['id'] != null) row['id'].toString(): row,
    };
    final childrenByParent = <String, List<Map<String, dynamic>>>{};
    final roots = <Map<String, dynamic>>[];
    for (final row in nodesById.values) {
      final parentId = row[parentField]?.toString();
      if (parentId == null || !nodesById.containsKey(parentId)) {
        roots.add(row);
      } else {
        childrenByParent.putIfAbsent(parentId, () => []).add(row);
      }
    }

    int compareNodes(Map<String, dynamic> a, Map<String, dynamic> b) =>
        (a['code']?.toString() ?? a['title']?.toString() ?? '').compareTo(
          b['code']?.toString() ?? b['title']?.toString() ?? '',
        );
    roots.sort(compareNodes);
    for (final children in childrenByParent.values) {
      children.sort(compareNodes);
    }

    final visited = <String>{};
    final widgets = <Widget>[
      for (final root in roots)
        _buildOrganizationResourceNode(
          root,
          childrenByParent,
          visited,
          resource: resource,
        ),
      for (final row in nodesById.values)
        if (!visited.contains(row['id'].toString()))
          _buildOrganizationResourceNode(
            row,
            childrenByParent,
            visited,
            resource: resource,
          ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text('$label hierarchy'),
        ),
        ...widgets,
      ],
    );
  }

  Widget _buildOrganizationResourceNode(
    Map<String, dynamic> node,
    Map<String, List<Map<String, dynamic>>> childrenByParent,
    Set<String> visited, {
    required String resource,
    int depth = 0,
  }) {
    final id = node['id'].toString();
    if (!visited.add(id)) {
      return Padding(
        padding: EdgeInsets.only(left: depth * 24.0),
        child: const Text('Hierarchy cycle detected in organization data.'),
      );
    }
    final label = resource == 'positions'
        ? node['title']?.toString() ?? ''
        : node['name']?.toString() ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          key: ValueKey('hr-org-node-indent-$id'),
          padding: EdgeInsets.only(left: depth * 24.0),
          child: Card(
            child: ListTile(
              dense: true,
              title: Text('${node['code'] ?? ''} — $label'),
              subtitle: resource == 'positions'
                  ? Text(
                      'Headcount: ${node['budgeted_headcount'] ?? '-'} · '
                      'Status: ${node['status'] ?? 'OPEN'}',
                    )
                  : Text('Status: ${node['status'] ?? 'ACTIVE'}'),
            ),
          ),
        ),
        for (final child in childrenByParent[id] ?? const [])
          _buildOrganizationResourceNode(
            child,
            childrenByParent,
            visited,
            resource: resource,
            depth: depth + 1,
          ),
      ],
    );
  }
}
