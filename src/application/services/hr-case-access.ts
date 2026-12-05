export type HrCaseKind = 'grievances' | 'warnings' | 'disciplinaryActions' | 'investigations';

export type HrCaseParticipantRole =
  | 'CASE_MANAGER'
  | 'CASE_OFFICER'
  | 'INVESTIGATOR'
  | 'APPROVER'
  | 'LEGAL_REVIEWER'
  | 'REQUESTER'
  | 'COMPLAINANT'
  | 'SUBJECT'
  | 'WITNESS'
  | 'REFERRER'
  | 'CONFLICTED';

export type HrCasePermissionSet = {
  manager: boolean;
  officer: boolean;
  investigator: boolean;
  approver: boolean;
  legalReviewer: boolean;
};

export type HrCaseOperation = 'list' | 'read' | 'update';

export const HR_CASE_TYPE_CODES: Record<HrCaseKind, string> = {
  grievances: 'GRIEVANCE',
  warnings: 'WARNING',
  disciplinaryActions: 'DISCIPLINARY_ACTION',
  investigations: 'INVESTIGATION',
};

export const HR_CASE_PERMISSION_KEYS = {
  manager: 'hr.case.manage',
  officer: 'hr.case.officer',
  investigator: 'hr.case.investigator',
  approver: 'hr.case.approver',
  legalReviewer: 'hr.case.legal_reviewer',
} as const;

export const HR_CASE_ROLES = [
  'CASE_MANAGER',
  'CASE_OFFICER',
  'INVESTIGATOR',
  'APPROVER',
  'LEGAL_REVIEWER',
  'REQUESTER',
  'COMPLAINANT',
  'SUBJECT',
  'WITNESS',
  'REFERRER',
  'CONFLICTED',
] as const satisfies readonly HrCaseParticipantRole[];

export function hrCaseRolePermissionKey(role: HrCaseParticipantRole): string | null {
  switch (role) {
    case 'CASE_MANAGER':
      return HR_CASE_PERMISSION_KEYS.manager;
    case 'CASE_OFFICER':
      return HR_CASE_PERMISSION_KEYS.officer;
    case 'INVESTIGATOR':
      return HR_CASE_PERMISSION_KEYS.investigator;
    case 'APPROVER':
      return HR_CASE_PERMISSION_KEYS.approver;
    case 'LEGAL_REVIEWER':
      return HR_CASE_PERMISSION_KEYS.legalReviewer;
    default:
      return null;
  }
}

export function hrCaseRoleAllowedForKind(kind: HrCaseKind, role: HrCaseParticipantRole): boolean {
  if (role === 'INVESTIGATOR') return kind === 'investigations';
  if (role === 'CASE_OFFICER') return kind !== 'investigations';
  return true;
}

export function isHrCaseKind(kind: string): kind is HrCaseKind {
  return Object.prototype.hasOwnProperty.call(HR_CASE_TYPE_CODES, kind);
}

export function hrCaseAssignmentRoles(
  kind: HrCaseKind,
  permissions: HrCasePermissionSet,
  operation: HrCaseOperation,
): HrCaseParticipantRole[] {
  const roles: HrCaseParticipantRole[] = [];

  if (permissions.manager) roles.push('CASE_MANAGER');
  if (permissions.officer && kind !== 'investigations') roles.push('CASE_OFFICER');
  if (permissions.investigator && kind === 'investigations') roles.push('INVESTIGATOR');

  if (operation !== 'update') {
    if (permissions.approver) roles.push('APPROVER');
    if (permissions.legalReviewer) roles.push('LEGAL_REVIEWER');
  }

  return roles;
}

export function hrCaseReadProjection(kind: HrCaseKind, role: HrCaseParticipantRole): readonly string[] {
  if (role === 'CASE_MANAGER' || role === 'CASE_OFFICER' || role === 'INVESTIGATOR') {
    return ['*'];
  }

  if (role === 'APPROVER' || role === 'LEGAL_REVIEWER') {
    switch (kind) {
      case 'grievances':
        return ['id', 'grievance_no', 'employee_id', 'submitted_at', 'status', 'resolution', 'resolved_at'];
      case 'warnings':
        return ['id', 'employee_id', 'warning_date', 'severity', 'subject', 'status'];
      case 'disciplinaryActions':
        return ['id', 'employee_id', 'action_date', 'action_type', 'outcome', 'status'];
      case 'investigations':
        return ['id', 'employee_id', 'case_no', 'opened_on', 'closed_on', 'findings', 'status'];
    }
  }

  return [];
}

export function hrCaseListProjection(kind: HrCaseKind): readonly string[] {
  switch (kind) {
    case 'grievances':
      return ['id', 'grievance_no', 'submitted_at', 'status'];
    case 'warnings':
      return ['id', 'warning_date', 'status'];
    case 'disciplinaryActions':
      return ['id', 'action_date', 'status'];
    case 'investigations':
      return ['id', 'case_no', 'opened_on', 'status'];
  }
}

export function hrCaseEditableFields(kind: HrCaseKind, role: HrCaseParticipantRole): readonly string[] {
  switch (kind) {
    case 'grievances':
      return role === 'CASE_MANAGER' || role === 'CASE_OFFICER' ? ['subject', 'details'] : [];
    case 'warnings':
      return role === 'CASE_MANAGER' || role === 'CASE_OFFICER'
        ? ['warning_date', 'severity', 'subject', 'details']
        : [];
    case 'disciplinaryActions':
      return role === 'CASE_MANAGER' || role === 'CASE_OFFICER' ? ['action_date', 'action_type', 'reason'] : [];
    case 'investigations':
      return role === 'INVESTIGATOR' ? ['allegation', 'findings'] : role === 'CASE_MANAGER' ? ['allegation'] : [];
  }
}
