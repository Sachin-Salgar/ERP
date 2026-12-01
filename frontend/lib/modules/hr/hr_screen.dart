import 'package:flutter/material.dart';
import 'package:get_it/get_it.dart';

import '../../core/auth/auth_service.dart';
import '../../presentation/ui/components/page_header.dart';
import 'hr_attendance_view.dart';
import 'hr_employees_org_view.dart';
import 'hr_leave_ess_view.dart';
import 'hr_payroll_view.dart';
import 'hr_recruitment_view.dart';
import 'hr_service.dart';
import 'hr_talent_compliance_view.dart';

enum HrWorkspaceSection {
  employees,
  organization,
  attendance,
  leaveEss,
  recruitment,
  payroll,
  talentCompliance,
}

class HrScreen extends StatefulWidget {
  final HrWorkspaceSection initialSection;

  const HrScreen({
    super.key,
    this.initialSection = HrWorkspaceSection.employees,
  });

  @override
  State<HrScreen> createState() => _HrScreenState();
}

class _HrScreenState extends State<HrScreen> {
  late final HrService service;
  late final AuthService auth;
  late HrWorkspaceSection _section;

  static const _sections = <Map<String, Object>>[
    {
      'section': HrWorkspaceSection.employees,
      'label': 'Employees',
      'icon': Icons.badge_outlined,
      'perm': 'hr.employee.read',
    },
    {
      'section': HrWorkspaceSection.organization,
      'label': 'Organization',
      'icon': Icons.account_tree_outlined,
      'perm': 'hr.department.read',
    },
    {
      'section': HrWorkspaceSection.attendance,
      'label': 'Attendance',
      'icon': Icons.access_time,
      'perm': 'hr.attendance.read',
    },
    {
      'section': HrWorkspaceSection.leaveEss,
      'label': 'Leave & ESS',
      'icon': Icons.event_available_outlined,
      'perm': 'hr.leave_request.read',
    },
    {
      'section': HrWorkspaceSection.recruitment,
      'label': 'Recruitment',
      'icon': Icons.person_search_outlined,
      'perm': 'hr.recruitment_requisition.read',
    },
    {
      'section': HrWorkspaceSection.payroll,
      'label': 'Payroll',
      'icon': Icons.payments_outlined,
      'perm': 'hr.payroll_run.read',
    },
    {
      'section': HrWorkspaceSection.talentCompliance,
      'label': 'Talent, Compliance & Reports',
      'icon': Icons.insights_outlined,
      'perm': 'hr.employee.read',
    },
  ];

  @override
  void initState() {
    super.initState();
    service = GetIt.I<HrService>();
    auth = GetIt.I<AuthService>();
    _section = widget.initialSection;
    service.addListener(_onChanged);
  }

  void _onChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    service.removeListener(_onChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final currentMeta = _sections.firstWhere(
      (s) => s['section'] == _section,
      orElse: () => _sections.first,
    );
    final requiredPerm = currentMeta['perm'] as String;
    final hasAccess =
        auth.hasPermission(requiredPerm) ||
        (_section == HrWorkspaceSection.leaveEss &&
            auth.hasPermission('hr.employee_request.read'));

    return Scaffold(
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          ErpPageHeader(
            title: 'Human Resources',
            subtitle: 'Employee lifecycle, organization, attendance, leave/ESS, recruitment, payroll, and compliance',
            breadcrumbs: [
              const ErpBreadcrumbItem(label: 'Dashboard'),
              const ErpBreadcrumbItem(label: 'HR'),
              ErpBreadcrumbItem(label: currentMeta['label'] as String),
            ],
          ),
          const SizedBox(height: 16),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final item in _sections)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      avatar: Icon(item['icon'] as IconData, size: 18),
                      label: Text(item['label'] as String),
                      selected: _section == item['section'],
                      onSelected: (_) => setState(
                        () => _section = item['section'] as HrWorkspaceSection,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          if (!hasAccess)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(
                  'You do not have permission ($requiredPerm) to view this HR workspace.',
                ),
              ),
            )
          else
            _buildSectionBody(),
        ],
      ),
    );
  }

  Widget _buildSectionBody() {
    switch (_section) {
      case HrWorkspaceSection.employees:
        return HrEmployeesOrgView(
          service: service,
          auth: auth,
          showOrganization: false,
        );
      case HrWorkspaceSection.organization:
        return HrEmployeesOrgView(
          service: service,
          auth: auth,
          showOrganization: true,
        );
      case HrWorkspaceSection.attendance:
        return HrAttendanceView(service: service, auth: auth);
      case HrWorkspaceSection.leaveEss:
        return HrLeaveEssView(service: service, auth: auth);
      case HrWorkspaceSection.recruitment:
        return HrRecruitmentView(service: service, auth: auth);
      case HrWorkspaceSection.payroll:
        return HrPayrollView(service: service, auth: auth);
      case HrWorkspaceSection.talentCompliance:
        return HrTalentComplianceView(service: service, auth: auth);
    }
  }
}
