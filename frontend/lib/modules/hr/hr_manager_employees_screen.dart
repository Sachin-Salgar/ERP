import 'package:flutter/material.dart';
import 'package:get_it/get_it.dart';

import '../../core/auth/auth_service.dart';
import '../../presentation/ui/components/page_header.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class HrManagerEmployeesScreen extends StatefulWidget {
  const HrManagerEmployeesScreen({super.key});

  @override
  State<HrManagerEmployeesScreen> createState() =>
      _HrManagerEmployeesScreenState();
}

class _HrManagerEmployeesScreenState extends State<HrManagerEmployeesScreen> {
  static const _pageSize = 20;

  late final HrService _service;
  late final AuthService _auth;
  final _searchController = TextEditingController();
  int _page = 1;

  @override
  void initState() {
    super.initState();
    _service = GetIt.I<HrService>();
    _auth = GetIt.I<AuthService>();
    _service.addListener(_onChanged);
    if (_auth.hasPermission('hr.manager_employee.read')) {
      _service.clearManagerEmployees();
      WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    }
  }

  @override
  void dispose() {
    _service.removeListener(_onChanged);
    _searchController.dispose();
    super.dispose();
  }

  void _onChanged() {
    if (mounted) setState(() {});
  }

  void _load({int page = 1}) {
    setState(() => _page = page);
    _service.loadManagerEmployees(
      page: page,
      pageSize: _pageSize,
      search: _searchController.text,
    );
  }

  @override
  Widget build(BuildContext context) {
    final canRead = _auth.hasPermission('hr.manager_employee.read');
    final employees = _service.managerEmployees;
    final pageCount =
        (_service.managerEmployeeTotal + _pageSize - 1) ~/ _pageSize;

    return Scaffold(
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const ErpPageHeader(
            title: 'Direct Reports',
            subtitle: 'Employees reporting directly to you in this branch.',
            breadcrumbs: [
              ErpBreadcrumbItem(label: 'Dashboard'),
              ErpBreadcrumbItem(label: 'Direct Reports'),
            ],
          ),
          if (!canRead)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text(
                  'You do not have permission to view direct reports.',
                ),
              ),
            )
          else ...[
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _searchController,
                    decoration: const InputDecoration(
                      labelText: 'Search direct reports',
                      prefixIcon: Icon(Icons.search),
                      border: OutlineInputBorder(),
                    ),
                    onSubmitted: (_) => _load(),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: () => _load(),
                  child: const Text('Search'),
                ),
              ],
            ),
            if (_service.loading) const LinearProgressIndicator(),
            const SizedBox(height: 12),
            HrEmptyOrErrorState(
              loading: _service.loading && employees.isEmpty,
              error: _service.error,
              isEmpty: employees.isEmpty,
              emptyMessage: 'No direct reports found.',
              onRetry: () => _load(page: _page),
            ),
            for (final employee in employees)
              Card(
                child: ListTile(
                  title: Text(
                    '${employee['first_name'] ?? ''} ${employee['last_name'] ?? ''}'
                        .trim(),
                  ),
                  subtitle: Text(
                    [
                      'Employee number: ${employee['employee_no'] ?? ''}',
                      'Status: ${employee['employment_status'] ?? ''}',
                      if (employee['employment_type'] != null)
                        'Type: ${employee['employment_type']}',
                      if (employee['joining_date'] != null)
                        'Joined: ${employee['joining_date']}',
                      if (employee['work_email'] != null)
                        'Work email: ${employee['work_email']}',
                    ].join(' · '),
                  ),
                ),
              ),
            if (pageCount > 1)
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  IconButton(
                    tooltip: 'Previous page',
                    onPressed: _page > 1 ? () => _load(page: _page - 1) : null,
                    icon: const Icon(Icons.chevron_left),
                  ),
                  Text('Page $_page of $pageCount'),
                  IconButton(
                    tooltip: 'Next page',
                    onPressed: _page < pageCount
                        ? () => _load(page: _page + 1)
                        : null,
                    icon: const Icon(Icons.chevron_right),
                  ),
                ],
              ),
          ],
        ],
      ),
    );
  }
}
