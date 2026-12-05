import 'package:flutter/material.dart';

import '../../core/auth/auth_service.dart';
import 'hr_service.dart';
import 'hr_widgets.dart';

class HrRecruitmentView extends StatefulWidget {
  final HrService service;
  final AuthService auth;

  const HrRecruitmentView({
    super.key,
    required this.service,
    required this.auth,
  });

  @override
  State<HrRecruitmentView> createState() => _HrRecruitmentViewState();
}

class _HrRecruitmentViewState extends State<HrRecruitmentView> {
  final _candidateSearchController = TextEditingController();
  String _section = 'requisitions';

  static const _sections = <Map<String, String>>[
    {'key': 'requisitions', 'label': 'Requisitions'},
    {'key': 'jobOpenings', 'label': 'Job Openings'},
    {'key': 'candidates', 'label': 'Candidates'},
    {'key': 'applications', 'label': 'Applications'},
    {'key': 'candidateScreenings', 'label': 'Screenings'},
    {'key': 'interviews', 'label': 'Interviews'},
    {'key': 'jobOffers', 'label': 'Job Offers'},
  ];
  static const _createPermissions = <String, String>{
    'requisitions': 'hr.recruitment_requisition.create',
    'jobOpenings': 'hr.job_opening.create',
    'candidates': 'hr.candidate.create',
    'applications': 'hr.application.create',
    'candidateScreenings': 'hr.candidate_screening.create',
    'interviews': 'hr.interview.create',
    'jobOffers': 'hr.job_offer.create',
  };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => widget.service.load(_section),
    );
  }

  @override
  void dispose() {
    _candidateSearchController.dispose();
    super.dispose();
  }

  Future<void> _searchCandidates() => widget.service.load(
    'candidates',
    search: _candidateSearchController.text,
  );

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

  Future<void> _createCurrent() async {
    if (_section == 'requisitions') {
      late final Map<String, List<HrSelectOption>> referenceOptions;
      try {
        referenceOptions = await loadHrReferenceOptions(
          service: widget.service,
          auth: widget.auth,
          references: {
            'department_id': {
              'resource': 'departments',
              'permission': 'hr.department',
            },
            'position_id': {
              'resource': 'positions',
              'permission': 'hr.position',
            },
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
        title: 'Create Recruitment Requisition',
        fields: [
          const HrFieldSpec(
            key: 'requisition_no',
            label: 'Requisition No',
            required: true,
          ),
          const HrFieldSpec(key: 'title', label: 'Title', required: true),
          if (referenceOptions.containsKey('department_id'))
            HrFieldSpec(
              key: 'department_id',
              label: 'Department',
              options: referenceOptions['department_id'],
            ),
          if (referenceOptions.containsKey('position_id'))
            HrFieldSpec(
              key: 'position_id',
              label: 'Position',
              options: referenceOptions['position_id'],
            ),
          const HrFieldSpec(
            key: 'vacancies',
            label: 'Vacancies',
            required: true,
            initialValue: '1',
            numberKind: HrNumberFieldKind.integer,
          ),
          const HrFieldSpec(
            key: 'justification',
            label: 'Justification',
            multiline: true,
          ),
        ],
      );
      if (values == null) return;
      values.removeWhere(
        (key, value) =>
            (key == 'department_id' || key == 'position_id') && value.isEmpty,
      );
      await _run(
        () => widget.service.create('requisitions', {
          ...values,
          'vacancies': int.parse(values['vacancies']!),
        }),
        'Requisition created',
      );
      return;
    }

    if (_section == 'jobOpenings') {
      if (!widget.auth.hasPermission('hr.recruitment_requisition.read')) {
        showHrSnackBar(
          context,
          'Read permission for recruitment requisitions is required to select an approved requisition.',
          isError: true,
        );
        return;
      }

      late final Map<String, List<HrSelectOption>> referenceOptions;
      try {
        referenceOptions = await loadHrReferenceOptions(
          service: widget.service,
          auth: widget.auth,
          references: {
            'requisition_id': {
              'resource': 'requisitions',
              'permission': 'hr.recruitment_requisition',
            },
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

      final approvedRequisitionIds = (widget.service.data['requisitions'] ?? [])
          .where((row) => row['status']?.toString().toUpperCase() == 'APPROVED')
          .map((row) => row['id']?.toString())
          .whereType<String>()
          .toSet();
      final requisitionOptions =
          (referenceOptions['requisition_id'] ?? const <HrSelectOption>[])
              .where((option) => approvedRequisitionIds.contains(option.value))
              .toList();
      if (requisitionOptions.isEmpty) {
        showHrSnackBar(
          context,
          'No approved recruitment requisitions are available in your current scope.',
          isError: true,
        );
        return;
      }

      final values = await showHrFormDialog(
        context,
        title: 'Create Job Opening',
        fields: [
          const HrFieldSpec(
            key: 'opening_code',
            label: 'Opening Code',
            required: true,
          ),
          const HrFieldSpec(key: 'title', label: 'Title', required: true),
          const HrFieldSpec(
            key: 'description',
            label: 'Description',
            multiline: true,
          ),
          HrFieldSpec(
            key: 'requisition_id',
            label: 'Approved Requisition',
            required: true,
            options: requisitionOptions,
          ),
          const HrFieldSpec(
            key: 'vacancies',
            label: 'Vacancies',
            required: true,
            initialValue: '1',
            numberKind: HrNumberFieldKind.integer,
          ),
          const HrFieldSpec(key: 'open_date', label: 'Open Date (YYYY-MM-DD)'),
          const HrFieldSpec(
            key: 'close_date',
            label: 'Close Date (YYYY-MM-DD)',
          ),
          const HrFieldSpec(
            key: 'application_starts_at',
            label: 'Application starts at (ISO 8601 with offset)',
            hint: '2026-08-01T09:00:00+05:30',
          ),
          const HrFieldSpec(
            key: 'application_closes_at',
            label: 'Application closes at (ISO 8601 with offset)',
            hint: '2026-09-01T17:00:00+05:30',
          ),
          const HrFieldSpec(
            key: 'is_published',
            label: 'Published',
            booleanField: true,
            initialValue: 'false',
          ),
          const HrFieldSpec(
            key: 'is_active',
            label: 'Active',
            booleanField: true,
            initialValue: 'false',
          ),
          const HrFieldSpec(
            key: 'accepting_applications',
            label: 'Accepting applications',
            booleanField: true,
            initialValue: 'false',
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('jobOpenings', {
          ...values,
          'vacancies': int.parse(values['vacancies']!),
          for (final field in const [
            'is_published',
            'is_active',
            'accepting_applications',
          ])
            field: values[field] == 'true',
        }),
        'Job opening created',
      );
      return;
    }

    if (_section == 'candidates') {
      final values = await showHrFormDialog(
        context,
        title: 'Add Candidate',
        fields: const [
          HrFieldSpec(
            key: 'candidate_no',
            label: 'Candidate No',
            required: true,
          ),
          HrFieldSpec(key: 'name', label: 'Full Name', required: true),
          HrFieldSpec(key: 'email', label: 'Email'),
          HrFieldSpec(key: 'phone', label: 'Phone'),
          HrFieldSpec(key: 'source', label: 'Source'),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('candidates', values),
        'Candidate created',
      );
      return;
    }

    if (_section == 'applications') {
      final values = await showHrFormDialog(
        context,
        title: 'Create Application',
        fields: const [
          HrFieldSpec(
            key: 'candidate_id',
            label: 'Candidate ID',
            required: true,
          ),
          HrFieldSpec(
            key: 'job_opening_id',
            label: 'Eligible job opening ID',
            required: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('applications', values),
        'Application created',
      );
      return;
    }

    if (_section == 'candidateScreenings') {
      final today = DateTime.now().toIso8601String().substring(0, 10);
      final values = await showHrFormDialog(
        context,
        title: 'Record Candidate Screening',
        fields: [
          const HrFieldSpec(
            key: 'candidate_id',
            label: 'Candidate ID',
            required: true,
          ),
          const HrFieldSpec(key: 'application_id', label: 'Application ID'),
          HrFieldSpec(
            key: 'screening_date',
            label: 'Screening Date (YYYY-MM-DD)',
            required: true,
            initialValue: today,
          ),
          const HrFieldSpec(
            key: 'notes',
            label: 'Screening Notes',
            multiline: true,
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('candidateScreenings', values),
        'Candidate screening recorded',
      );
      return;
    }

    if (_section == 'interviews') {
      final values = await showHrFormDialog(
        context,
        title: 'Schedule Interview',
        fields: [
          const HrFieldSpec(
            key: 'application_id',
            label: 'Application ID',
            required: true,
          ),
          HrFieldSpec(
            key: 'scheduled_at',
            label: 'Scheduled At (ISO-8601)',
            required: true,
            initialValue: DateTime.now()
                .add(const Duration(days: 1))
                .toUtc()
                .toIso8601String(),
          ),
          const HrFieldSpec(
            key: 'interview_type',
            label: 'Interview Type',
            initialValue: 'TECHNICAL',
          ),
        ],
      );
      if (values == null) return;
      await _run(
        () => widget.service.create('interviews', values),
        'Interview scheduled',
      );
      return;
    }

    if (_section == 'jobOffers') {
      final today = DateTime.now().toIso8601String().substring(0, 10);
      final values = await showHrFormDialog(
        context,
        title: 'Create Job Offer',
        fields: [
          const HrFieldSpec(
            key: 'application_id',
            label: 'Application ID',
            required: true,
          ),
          const HrFieldSpec(
            key: 'offer_no',
            label: 'Offer Number',
            required: true,
          ),
          HrFieldSpec(
            key: 'offered_on',
            label: 'Offered Date (YYYY-MM-DD)',
            required: true,
            initialValue: today,
          ),
          HrFieldSpec(
            key: 'joining_date',
            label: 'Joining Date (YYYY-MM-DD)',
            initialValue: today,
          ),
          const HrFieldSpec(
            key: 'salary',
            label: 'Offered Salary',
            numberKind: HrNumberFieldKind.decimal,
          ),
          const HrFieldSpec(
            key: 'currency',
            label: 'Currency',
            initialValue: 'INR',
          ),
        ],
      );
      if (values == null) return;
      final payload = <String, dynamic>{...values};
      if (payload['salary'] != null) {
        payload['salary'] = double.parse(payload['salary'].toString());
      }
      await _run(
        () => widget.service.create('jobOffers', payload),
        'Job offer created',
      );
    }
  }

  Future<void> _editCandidate(Map<String, dynamic> row) async {
    final id = row['id']?.toString() ?? '';
    final values = await showHrFormDialog(
      context,
      title: 'Update Candidate Profile',
      fields: [
        HrFieldSpec(
          key: 'name',
          label: 'Full Name',
          required: true,
          initialValue: row['name']?.toString(),
        ),
        HrFieldSpec(
          key: 'email',
          label: 'Email',
          initialValue: row['email']?.toString(),
        ),
        HrFieldSpec(
          key: 'phone',
          label: 'Phone',
          initialValue: row['phone']?.toString(),
        ),
        HrFieldSpec(
          key: 'source',
          label: 'Source',
          initialValue: row['source']?.toString(),
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.updateRecord('candidates', id, values),
      'Candidate profile updated',
    );
  }

  Future<void> _evaluateInterview(String interviewId) async {
    final values = await showHrFormDialog(
      context,
      title: 'Record Interview Evaluation',
      fields: const [
        HrFieldSpec(
          key: 'score',
          label: 'Score',
          required: true,
          numberKind: HrNumberFieldKind.decimal,
        ),
        HrFieldSpec(
          key: 'recommendation',
          label: 'Recommendation (HIRE / STRONG_HIRE / HOLD / NO_HIRE)',
          required: true,
          initialValue: 'HIRE',
        ),
        HrFieldSpec(key: 'notes', label: 'Evaluation Notes', multiline: true),
      ],
    );
    if (values == null) return;
    final score = double.tryParse(values['score']!);
    if (score == null || !score.isFinite) {
      if (mounted) {
        showHrSnackBar(
          context,
          'Score must be a finite number.',
          isError: true,
        );
      }
      return;
    }
    await _run(
      () => widget.service.create('interviewEvaluations', {
        'interview_id': interviewId,
        'score': score,
        'recommendation': values['recommendation']!.toUpperCase(),
        if (values['notes'] != null) 'notes': values['notes'],
      }),
      'Interview evaluation recorded',
    );
  }

  Future<void> _editOpeningAvailability(
    String openingId,
    Map<String, dynamic> row,
  ) async {
    final values = await showHrFormDialog(
      context,
      title: 'Update Job Opening Availability',
      fields: [
        HrFieldSpec(
          key: 'is_published',
          label: 'Published',
          booleanField: true,
          initialValue: row['is_published'] == true ? 'true' : 'false',
        ),
        HrFieldSpec(
          key: 'is_active',
          label: 'Active',
          booleanField: true,
          initialValue: row['is_active'] == true ? 'true' : 'false',
        ),
        HrFieldSpec(
          key: 'accepting_applications',
          label: 'Accepting applications',
          booleanField: true,
          initialValue: row['accepting_applications'] == true
              ? 'true'
              : 'false',
        ),
        HrFieldSpec(
          key: 'application_starts_at',
          label: 'Application starts at (ISO 8601 with offset)',
          hint: 'Leave blank for no start boundary.',
          initialValue: row['application_starts_at']?.toString(),
        ),
        HrFieldSpec(
          key: 'application_closes_at',
          label: 'Application closes at (ISO 8601 with offset)',
          hint: 'Leave blank for no close boundary.',
          initialValue: row['application_closes_at']?.toString(),
        ),
      ],
    );
    if (values == null) return;
    await _run(
      () => widget.service.updateRecord('jobOpenings', openingId, {
        ...values,
        'application_starts_at': (values['application_starts_at'] ?? '').isEmpty
            ? null
            : values['application_starts_at'],
        'application_closes_at': (values['application_closes_at'] ?? '').isEmpty
            ? null
            : values['application_closes_at'],
        for (final field in const [
          'is_published',
          'is_active',
          'accepting_applications',
        ])
          field: values[field] == 'true',
      }),
      'Job opening availability updated',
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
                  if (_section == 'candidates') {
                    _searchCandidates();
                  } else {
                    widget.service.load(_section);
                  }
                },
              ),
            if (createPermission != null &&
                widget.auth.hasPermission(createPermission))
              FilledButton.icon(
                onPressed: _createCurrent,
                icon: const Icon(Icons.add),
                label: const Text('New Record'),
              ),
            IconButton(
              onPressed: () => _section == 'candidates'
                  ? _searchCandidates()
                  : widget.service.load(_section),
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        if (_section == 'candidates' &&
            widget.auth.hasPermission('hr.candidate.read')) ...[
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const ValueKey('hr-candidate-search'),
                  controller: _candidateSearchController,
                  onSubmitted: (_) => _searchCandidates(),
                  decoration: const InputDecoration(
                    labelText: 'Search candidates',
                    prefixIcon: Icon(Icons.search),
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: _searchCandidates,
                child: const Text('Search'),
              ),
            ],
          ),
        ],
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
    if (_section == 'requisitions') {
      return Card(
        child: ListTile(
          title: Text('${row['requisition_no'] ?? ''} — ${row['title'] ?? ''}'),
          subtitle: Text('Vacancies: ${row['vacancies'] ?? 1}'),
          trailing: Wrap(
            spacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status),
              if (const {'DRAFT', 'CORRECTION'}.contains(status) &&
                  widget.auth.hasPermission(
                    'hr.recruitment_requisition.update',
                  ))
                IconButton(
                  tooltip: 'Submit requisition for approval',
                  icon: const Icon(Icons.approval),
                  onPressed: () => _run(
                    () => widget.service.submit('requisitions', id),
                    'Requisition submitted for approval',
                  ),
                ),
            ],
          ),
        ),
      );
    }

    if (_section == 'jobOpenings') {
      return Card(
        child: ListTile(
          title: Text('${row['opening_code'] ?? ''} — ${row['title'] ?? ''}'),
          subtitle: Text(
            'Requisition: ${row['requisition_id'] ?? '-'} • Published: ${row['is_published'] == true ? 'Yes' : 'No'} • Active: ${row['is_active'] == true ? 'Yes' : 'No'} • Accepting: ${row['accepting_applications'] == true ? 'Yes' : 'No'} • Starts: ${row['application_starts_at_local'] ?? 'No start boundary'} • Closes (exclusive): ${row['application_closes_at_local'] ?? 'No close boundary'} ${row['organization_timezone'] ?? ''}',
          ),
          trailing: Wrap(
            spacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status),
              if (const {'DRAFT', 'CORRECTION'}.contains(status) &&
                  widget.auth.hasPermission('hr.job_opening.update'))
                IconButton(
                  tooltip: 'Submit job opening for approval',
                  icon: const Icon(Icons.approval),
                  onPressed: () => _run(
                    () => widget.service.submit('jobOpenings', id),
                    'Job opening submitted for approval',
                  ),
                ),
              if (widget.auth.hasPermission('hr.job_opening.update'))
                IconButton(
                  tooltip: 'Update application availability',
                  icon: const Icon(Icons.settings),
                  onPressed: () => _editOpeningAvailability(id, row),
                ),
              if (status == 'APPROVED' &&
                  widget.auth.hasPermission('hr.job_opening.update'))
                TextButton(
                  onPressed: () => _run(
                    () => widget.service.updateRecord('jobOpenings', id, {
                      'status': 'CLOSED',
                      'accepting_applications': false,
                    }),
                    'Job opening closed',
                  ),
                  child: const Text('Close'),
                ),
              if (const {'CLOSED', 'SUSPENDED'}.contains(status) &&
                  widget.auth.hasPermission('hr.job_opening.update'))
                TextButton(
                  onPressed: () => _run(
                    () => widget.service.updateRecord('jobOpenings', id, {
                      'status': 'DRAFT',
                    }),
                    'Job opening reopened for approval',
                  ),
                  child: const Text('Reopen'),
                ),
            ],
          ),
        ),
      );
    }

    if (_section == 'applications') {
      const nextStage = <String, String>{
        'APPLIED': 'SCREENING',
        'SCREENING': 'INTERVIEW',
        'INTERVIEW': 'OFFERED',
      };
      final next = nextStage[status];
      return Card(
        child: ListTile(
          title: Text('Application $id'),
          subtitle: Text(
            'Candidate: ${row['candidate_id'] ?? ''} • Requisition: ${row['requisition_id'] ?? ''}',
          ),
          trailing: Wrap(
            spacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status),
              if (next != null &&
                  widget.auth.hasPermission('hr.application.update'))
                TextButton(
                  onPressed: () => _run(
                    () => widget.service.updateRecord('applications', id, {
                      'status': next,
                    }),
                    'Application moved to $next',
                  ),
                  child: Text('Move to $next'),
                ),
            ],
          ),
        ),
      );
    }

    if (_section == 'candidates') {
      return Card(
        child: ListTile(
          title: Text('${row['candidate_no'] ?? ''} — ${row['name'] ?? ''}'),
          subtitle: Text(
            [
              if (row['email'] != null) 'Email: ${row['email']}',
              if (row['phone'] != null) 'Phone: ${row['phone']}',
              if (row['source'] != null) 'Source: ${row['source']}',
            ].join(' • '),
          ),
          trailing: Wrap(
            spacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status),
              if (widget.auth.hasPermission('hr.candidate.update'))
                IconButton(
                  tooltip: 'Edit candidate profile',
                  icon: const Icon(Icons.edit),
                  onPressed: () => _editCandidate(row),
                ),
            ],
          ),
        ),
      );
    }

    if (_section == 'candidateScreenings') {
      return Card(
        child: ListTile(
          title: Text('Screening • ${row['screening_date'] ?? ''}'),
          subtitle: Text(
            'Candidate: ${row['candidate_id'] ?? ''} • Application: ${row['application_id'] ?? '-'} • ${row['notes'] ?? ''}',
          ),
          trailing: HrStatusBadge(status: status),
        ),
      );
    }

    if (_section == 'interviews') {
      return Card(
        child: ListTile(
          title: Text(
            '${row['interview_type'] ?? 'INTERVIEW'} • ${row['scheduled_at'] ?? ''}',
          ),
          subtitle: Text('Application: ${row['application_id'] ?? ''}'),
          trailing: Wrap(
            spacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (row['result'] != null)
                HrStatusBadge(status: row['result'].toString()),
              if (widget.auth.hasPermission('hr.interview_evaluation.create'))
                TextButton(
                  onPressed: () => _evaluateInterview(id),
                  child: const Text('Evaluate'),
                ),
            ],
          ),
        ),
      );
    }

    if (_section == 'jobOffers') {
      return Card(
        child: ListTile(
          title: Text(
            '${row['offer_no'] ?? id} • Salary: ${row['salary'] ?? '-'} ${row['currency'] ?? ''}',
          ),
          subtitle: Text(
            'Application: ${row['application_id'] ?? ''} • Joining: ${row['joining_date'] ?? '-'}',
          ),
          trailing: Wrap(
            spacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              HrStatusBadge(status: status),
              if (const {'DRAFT', 'OFFERED', 'SENT'}.contains(status) &&
                  widget.auth.hasPermission('hr.job_offer.update')) ...[
                TextButton(
                  onPressed: () => _run(
                    () => widget.service.acceptOffer(id),
                    'Offer accepted',
                  ),
                  child: const Text('Accept'),
                ),
                TextButton(
                  onPressed: () => _run(
                    () => widget.service.rejectOffer(id),
                    'Offer rejected',
                  ),
                  child: const Text('Reject'),
                ),
              ],
              if (status == 'ACCEPTED' &&
                  widget.auth.hasPermission('hr.onboarding.create'))
                FilledButton.tonal(
                  onPressed: () => _run(
                    () => widget.service.onboardOffer(id),
                    'Candidate converted to employee and onboarding created',
                  ),
                  child: const Text('Convert to Employee'),
                ),
            ],
          ),
        ),
      );
    }

    return Card(
      child: ListTile(
        title: Text(
          (row['title'] ?? row['name'] ?? row['candidate_no'] ?? id).toString(),
        ),
        subtitle: Text(
          (row['opening_code'] ?? row['email'] ?? row['phone'] ?? '')
              .toString(),
        ),
        trailing: HrStatusBadge(status: status),
      ),
    );
  }
}
