-- Composite tenant-aware foreign key hardening across HR entities.
BEGIN;

-- 1. Composite (id, tenant_id) unique keys on HR parent tables so child FKs can bind tenant_id.
DO $$
DECLARE
  t text;
  cname text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'hr_departments',
    'hr_positions',
    'hr_divisions',
    'hr_business_units',
    'hr_sections',
    'hr_employees',
    'hr_shifts',
    'hr_holidays',
    'hr_attendance',
    'hr_attendance_import_batches',
    'hr_leave_types',
    'hr_leave_requests',
    'hr_salary_structures',
    'hr_payroll_periods',
    'hr_payroll_runs',
    'hr_statutory_rules',
    'hr_exit_records',
    'hr_recruitment_requisitions',
    'hr_candidates',
    'hr_applications',
    'hr_interviews',
    'hr_performance_cycles',
    'hr_performance_reviews',
    'hr_training_programs',
    'hr_training_catalog',
    'hr_training_batches',
    'hr_training_enrollments'
  ]) LOOP
    cname := 'uq_' || t || '_id_tenant';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = cname) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (id, tenant_id)', t, cname);
    END IF;
  END LOOP;
END $$;

-- 2. Composite (fk_col, tenant_id) foreign keys enforcing same-tenant integrity in PostgreSQL.
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN SELECT * FROM (VALUES
    -- Recruitment & candidate relationships
    ('fk_hr_applications_candidate_tenant',        'hr_applications',             'candidate_id',          'hr_candidates',               ''),
    ('fk_hr_applications_requisition_tenant',      'hr_applications',             'requisition_id',        'hr_recruitment_requisitions', ''),
    ('fk_hr_applications_hired_emp_tenant',        'hr_applications',             'hired_employee_id',     'hr_employees',                ''),
    ('fk_hr_candidate_screenings_cand_tenant',     'hr_candidate_screenings',     'candidate_id',          'hr_candidates',               ''),
    ('fk_hr_candidate_screenings_app_tenant',      'hr_candidate_screenings',     'application_id',        'hr_applications',             ''),
    ('fk_hr_requisitions_department_tenant',       'hr_recruitment_requisitions', 'department_id',         'hr_departments',              ''),
    ('fk_hr_requisitions_position_tenant',         'hr_recruitment_requisitions', 'position_id',           'hr_positions',                ''),
    ('fk_hr_requisitions_branch_tenant',           'hr_recruitment_requisitions', 'branch_id',             'branches',                    ''),
    ('fk_hr_job_openings_requisition_tenant',      'hr_job_openings',             'requisition_id',        'hr_recruitment_requisitions', ''),
    ('fk_hr_interviews_application_tenant',        'hr_interviews',               'application_id',        'hr_applications',             ''),
    ('fk_hr_interview_evals_interview_tenant',     'hr_interview_evaluations',    'interview_id',          'hr_interviews',               ''),
    ('fk_hr_job_offers_application_tenant',        'hr_job_offers',               'application_id',        'hr_applications',             ''),

    -- Organization & employee master relationships
    ('fk_hr_departments_parent_tenant',            'hr_departments',              'parent_id',             'hr_departments',              ''),
    ('fk_hr_departments_branch_tenant',            'hr_departments',              'branch_id',             'branches',                    ''),
    ('fk_hr_positions_department_tenant',          'hr_positions',                'department_id',         'hr_departments',              ''),
    ('fk_hr_positions_reports_to_tenant',          'hr_positions',                'reports_to_position_id','hr_positions',                ''),
    ('fk_hr_divisions_bu_tenant',                  'hr_divisions',                'business_unit_id',      'hr_business_units',           ''),
    ('fk_hr_divisions_branch_tenant',              'hr_divisions',                'branch_id',             'branches',                    ''),
    ('fk_hr_divisions_manager_tenant',             'hr_divisions',                'manager_employee_id',   'hr_employees',                ''),
    ('fk_hr_sections_division_tenant',             'hr_sections',                 'division_id',           'hr_divisions',                ''),
    ('fk_hr_sections_department_tenant',           'hr_sections',                 'department_id',         'hr_departments',              ''),
    ('fk_hr_teams_section_tenant',                 'hr_teams',                    'section_id',            'hr_sections',                 ''),
    ('fk_hr_teams_manager_tenant',                 'hr_teams',                    'manager_employee_id',   'hr_employees',                ''),
    ('fk_hr_employees_branch_tenant',              'hr_employees',                'branch_id',             'branches',                    ''),
    ('fk_hr_employees_user_tenant',                'hr_employees',                'user_id',               'users',                       ''),
    ('fk_hr_employees_department_tenant',          'hr_employees',                'department_id',         'hr_departments',              ''),
    ('fk_hr_employees_position_tenant',            'hr_employees',                'position_id',           'hr_positions',                ''),
    ('fk_hr_employees_manager_tenant',             'hr_employees',                'manager_employee_id',   'hr_employees',                ''),
    ('fk_hr_headcount_department_tenant',          'hr_headcount_plans',          'department_id',         'hr_departments',              ''),
    ('fk_hr_headcount_position_tenant',            'hr_headcount_plans',          'position_id',           'hr_positions',                ''),
    ('fk_hr_headcount_branch_tenant',              'hr_headcount_plans',          'branch_id',             'branches',                    ''),

    -- Employee lifecycle & ESS
    ('fk_hr_employment_history_emp_tenant',        'hr_employment_history',       'employee_id',           'hr_employees',                'ON DELETE CASCADE'),
    ('fk_hr_employee_skills_emp_tenant',           'hr_employee_skills',          'employee_id',           'hr_employees',                'ON DELETE CASCADE'),
    ('fk_hr_employee_documents_emp_tenant',        'hr_employee_documents',       'employee_id',           'hr_employees',                'ON DELETE CASCADE'),
    ('fk_hr_employee_relations_emp_tenant',        'hr_employee_relations',       'employee_id',           'hr_employees',                'ON DELETE CASCADE'),
    ('fk_hr_exit_records_emp_tenant',              'hr_exit_records',             'employee_id',           'hr_employees',                ''),
    ('fk_hr_onboarding_emp_tenant',                'hr_onboarding_records',       'employee_id',           'hr_employees',                ''),
    ('fk_hr_employee_requests_emp_tenant',         'hr_employee_requests',        'employee_id',           'hr_employees',                ''),
    ('fk_hr_access_history_emp_tenant',            'hr_access_history',           'employee_id',           'hr_employees',                'ON DELETE CASCADE'),

    -- Attendance & shifts
    ('fk_hr_holidays_branch_tenant',               'hr_holidays',                 'branch_id',             'branches',                    ''),
    ('fk_hr_employee_shifts_emp_tenant',           'hr_employee_shifts',          'employee_id',           'hr_employees',                'ON DELETE CASCADE'),
    ('fk_hr_employee_shifts_shift_tenant',         'hr_employee_shifts',          'shift_id',              'hr_shifts',                   ''),
    ('fk_hr_shift_calendars_emp_tenant',           'hr_shift_calendars',          'employee_id',           'hr_employees',                ''),
    ('fk_hr_shift_calendars_shift_tenant',         'hr_shift_calendars',          'shift_id',              'hr_shifts',                   ''),
    ('fk_hr_shift_calendars_holiday_tenant',       'hr_shift_calendars',          'holiday_id',            'hr_holidays',                 ''),
    ('fk_hr_attendance_emp_tenant',                'hr_attendance',               'employee_id',           'hr_employees',                ''),
    ('fk_hr_attendance_shift_tenant',              'hr_attendance',               'shift_id',              'hr_shifts',                   ''),
    ('fk_hr_attendance_punches_emp_tenant',        'hr_attendance_punches',       'employee_id',           'hr_employees',                ''),
    ('fk_hr_attendance_corr_emp_tenant',           'hr_attendance_corrections',   'employee_id',           'hr_employees',                ''),
    ('fk_hr_attendance_reg_emp_tenant',            'hr_attendance_regularizations','employee_id',          'hr_employees',                ''),
    ('fk_hr_attendance_reg_att_tenant',            'hr_attendance_regularizations','attendance_id',        'hr_attendance',               ''),
    ('fk_hr_overtime_emp_tenant',                  'hr_overtime_records',         'employee_id',           'hr_employees',                ''),
    ('fk_hr_overtime_att_tenant',                  'hr_overtime_records',         'attendance_id',         'hr_attendance',               ''),
    ('fk_hr_wfh_requests_emp_tenant',              'hr_wfh_requests',             'employee_id',           'hr_employees',                ''),
    ('fk_hr_travel_requests_emp_tenant',           'hr_business_travel_requests', 'employee_id',           'hr_employees',                ''),
    ('fk_hr_missing_punch_emp_tenant',             'hr_missing_punch_cases',      'employee_id',           'hr_employees',                ''),
    ('fk_hr_missing_punch_att_tenant',             'hr_missing_punch_cases',      'attendance_id',         'hr_attendance',               ''),
    ('fk_hr_att_state_hist_att_tenant',            'hr_attendance_state_history', 'attendance_id',         'hr_attendance',               'ON DELETE CASCADE'),
    ('fk_hr_att_import_batches_branch_tenant',     'hr_attendance_import_batches','branch_id',             'branches',                    ''),
    ('fk_hr_att_import_rows_batch_tenant',         'hr_attendance_import_rows',   'batch_id',              'hr_attendance_import_batches','ON DELETE CASCADE'),
    ('fk_hr_att_import_rows_emp_tenant',           'hr_attendance_import_rows',   'employee_id',           'hr_employees',                ''),

    -- Leave management
    ('fk_hr_leave_policies_type_tenant',           'hr_leave_policies',           'leave_type_id',         'hr_leave_types',              ''),
    ('fk_hr_leave_balances_emp_tenant',            'hr_leave_balances',           'employee_id',           'hr_employees',                ''),
    ('fk_hr_leave_balances_type_tenant',           'hr_leave_balances',           'leave_type_id',         'hr_leave_types',              ''),
    ('fk_hr_leave_requests_emp_tenant',            'hr_leave_requests',           'employee_id',           'hr_employees',                ''),
    ('fk_hr_leave_requests_type_tenant',           'hr_leave_requests',           'leave_type_id',         'hr_leave_types',              ''),
    ('fk_hr_leave_tx_emp_tenant',                  'hr_leave_transactions',       'employee_id',           'hr_employees',                ''),
    ('fk_hr_leave_tx_type_tenant',                 'hr_leave_transactions',       'leave_type_id',         'hr_leave_types',              ''),
    ('fk_hr_leave_encash_emp_tenant',              'hr_leave_encashments',        'employee_id',           'hr_employees',                ''),
    ('fk_hr_leave_encash_type_tenant',             'hr_leave_encashments',        'leave_type_id',         'hr_leave_types',              ''),
    ('fk_hr_leave_encash_period_tenant',           'hr_leave_encashments',        'payroll_period_id',     'hr_payroll_periods',          ''),
    ('fk_hr_leave_cancel_req_tenant',              'hr_leave_cancellations',      'leave_request_id',      'hr_leave_requests',           ''),

    -- Payroll & statutory & settlement
    ('fk_hr_emp_salary_emp_tenant',                'hr_employee_salary',          'employee_id',           'hr_employees',                ''),
    ('fk_hr_emp_salary_struct_tenant',             'hr_employee_salary',          'salary_structure_id',   'hr_salary_structures',        ''),
    ('fk_hr_payroll_runs_period_tenant',           'hr_payroll_runs',             'payroll_period_id',     'hr_payroll_periods',          ''),
    ('fk_hr_payslips_run_tenant',                  'hr_payslips',                 'payroll_run_id',        'hr_payroll_runs',             'ON DELETE CASCADE'),
    ('fk_hr_payslips_emp_tenant',                  'hr_payslips',                 'employee_id',           'hr_employees',                ''),
    ('fk_hr_payroll_adj_emp_tenant',               'hr_payroll_adjustments',      'employee_id',           'hr_employees',                ''),
    ('fk_hr_payroll_adj_period_tenant',            'hr_payroll_adjustments',      'payroll_period_id',     'hr_payroll_periods',          ''),
    ('fk_hr_payroll_loans_emp_tenant',             'hr_payroll_loans',            'employee_id',           'hr_employees',                ''),
    ('fk_hr_payroll_reimb_emp_tenant',             'hr_payroll_reimbursements',   'employee_id',           'hr_employees',                ''),
    ('fk_hr_payroll_reimb_period_tenant',          'hr_payroll_reimbursements',   'payroll_period_id',     'hr_payroll_periods',          ''),
    ('fk_hr_statutory_calc_run_tenant',            'hr_statutory_calculations',   'payroll_run_id',        'hr_payroll_runs',             'ON DELETE CASCADE'),
    ('fk_hr_statutory_calc_emp_tenant',            'hr_statutory_calculations',   'employee_id',           'hr_employees',                ''),
    ('fk_hr_statutory_calc_rule_tenant',           'hr_statutory_calculations',   'rule_id',               'hr_statutory_rules',          ''),
    ('fk_hr_payroll_rev_run_tenant',               'hr_payroll_reversals',        'payroll_run_id',        'hr_payroll_runs',             ''),
    ('fk_hr_payroll_rev_repl_tenant',              'hr_payroll_reversals',        'replacement_run_id',    'hr_payroll_runs',             ''),
    ('fk_hr_payroll_val_run_tenant',               'hr_payroll_validation_results','payroll_run_id',       'hr_payroll_runs',             'ON DELETE CASCADE'),
    ('fk_hr_payroll_val_emp_tenant',               'hr_payroll_validation_results','employee_id',          'hr_employees',                ''),
    ('fk_hr_payroll_decl_emp_tenant',              'hr_payroll_statutory_declarations','employee_id',      'hr_employees',                ''),
    ('fk_hr_payroll_settle_emp_tenant',            'hr_payroll_settlements',      'employee_id',           'hr_employees',                ''),
    ('fk_hr_payroll_settle_exit_tenant',           'hr_payroll_settlements',      'exit_record_id',        'hr_exit_records',             ''),
    ('fk_hr_finance_postings_run_tenant',          'hr_finance_postings',         'payroll_run_id',        'hr_payroll_runs',             ''),

    -- Performance, training & compliance
    ('fk_hr_perf_reviews_cycle_tenant',            'hr_performance_reviews',      'cycle_id',              'hr_performance_cycles',       ''),
    ('fk_hr_perf_reviews_emp_tenant',              'hr_performance_reviews',      'employee_id',           'hr_employees',                ''),
    ('fk_hr_perf_goals_cycle_tenant',              'hr_performance_goals',        'cycle_id',              'hr_performance_cycles',       ''),
    ('fk_hr_perf_goals_emp_tenant',                'hr_performance_goals',        'employee_id',           'hr_employees',                ''),
    ('fk_hr_perf_feedback_cycle_tenant',           'hr_performance_feedback',     'cycle_id',              'hr_performance_cycles',       ''),
    ('fk_hr_perf_feedback_emp_tenant',             'hr_performance_feedback',     'employee_id',           'hr_employees',                ''),
    ('fk_hr_dev_plans_emp_tenant',                 'hr_development_plans',        'employee_id',           'hr_employees',                ''),
    ('fk_hr_dev_plans_review_tenant',              'hr_development_plans',        'review_id',             'hr_performance_reviews',      ''),
    ('fk_hr_promotions_emp_tenant',                'hr_promotion_records',        'employee_id',           'hr_employees',                ''),
    ('fk_hr_promotions_from_pos_tenant',           'hr_promotion_records',        'from_position_id',      'hr_positions',                ''),
    ('fk_hr_promotions_to_pos_tenant',             'hr_promotion_records',        'to_position_id',        'hr_positions',                ''),
    ('fk_hr_training_records_emp_tenant',          'hr_training_records',         'employee_id',           'hr_employees',                ''),
    ('fk_hr_training_records_prog_tenant',         'hr_training_records',         'program_id',            'hr_training_programs',        ''),
    ('fk_hr_training_batches_prog_tenant',         'hr_training_batches',         'program_id',            'hr_training_programs',        ''),
    ('fk_hr_training_batches_cat_tenant',          'hr_training_batches',         'catalog_id',            'hr_training_catalog',         ''),
    ('fk_hr_training_enroll_batch_tenant',         'hr_training_enrollments',     'batch_id',              'hr_training_batches',         ''),
    ('fk_hr_training_enroll_emp_tenant',           'hr_training_enrollments',     'employee_id',           'hr_employees',                ''),
    ('fk_hr_training_assess_enroll_tenant',        'hr_training_assessments',     'enrollment_id',         'hr_training_enrollments',     ''),
    ('fk_hr_training_cert_enroll_tenant',          'hr_training_certificates',    'enrollment_id',         'hr_training_enrollments',     ''),
    ('fk_hr_compliance_rec_emp_tenant',            'hr_compliance_records',       'employee_id',           'hr_employees',                ''),
    ('fk_hr_policy_ack_emp_tenant',                'hr_policy_acknowledgements',  'employee_id',           'hr_employees',                ''),
    ('fk_hr_grievances_emp_tenant',                'hr_grievances',               'employee_id',           'hr_employees',                ''),
    ('fk_hr_warnings_emp_tenant',                  'hr_warnings',                 'employee_id',           'hr_employees',                ''),
    ('fk_hr_disciplinary_emp_tenant',              'hr_disciplinary_actions',     'employee_id',           'hr_employees',                ''),
    ('fk_hr_investigations_emp_tenant',            'hr_investigations',           'employee_id',           'hr_employees',                ''),
    ('fk_hr_emp_agreements_emp_tenant',            'hr_employee_agreements',      'employee_id',           'hr_employees',                ''),
    ('fk_hr_compliance_tasks_emp_tenant',          'hr_compliance_tasks',         'employee_id',           'hr_employees',                ''),
    ('fk_hr_exit_interviews_emp_tenant',           'hr_exit_interviews',          'employee_id',           'hr_employees',                ''),
    ('fk_hr_exit_interviews_exit_tenant',          'hr_exit_interviews',          'exit_record_id',        'hr_exit_records',             '')
  ) AS v(con_name, child_tbl, fk_col, parent_tbl, on_del)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = rec.con_name) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I, tenant_id) REFERENCES public.%I(id, tenant_id) %s',
        rec.child_tbl, rec.con_name, rec.fk_col, rec.parent_tbl, rec.on_del
      );
    END IF;
  END LOOP;
END $$;

COMMIT;
