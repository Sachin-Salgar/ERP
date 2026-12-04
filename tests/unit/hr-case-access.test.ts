import { describe, expect, it } from 'vitest';
import {
  hrCaseAssignmentRoles,
  hrCaseEditableFields,
  hrCaseListProjection,
  hrCaseReadProjection,
  hrCaseRoleAllowedForKind,
  type HrCasePermissionSet,
} from '../../src/application/services/hr-case-access.js';

const allPermissions: HrCasePermissionSet = {
  manager: true,
  officer: true,
  investigator: true,
  approver: true,
  legalReviewer: true,
};

describe('HR case access policy', () => {
  it('limits case roles by type and excludes decision roles from updates', () => {
    expect(hrCaseAssignmentRoles('grievances', allPermissions, 'read')).toEqual([
      'CASE_MANAGER',
      'CASE_OFFICER',
      'APPROVER',
      'LEGAL_REVIEWER',
    ]);
    expect(hrCaseAssignmentRoles('investigations', allPermissions, 'update')).toEqual(['CASE_MANAGER', 'INVESTIGATOR']);
    expect(hrCaseRoleAllowedForKind('investigations', 'INVESTIGATOR')).toBe(true);
    expect(hrCaseRoleAllowedForKind('investigations', 'CASE_OFFICER')).toBe(false);
    expect(hrCaseRoleAllowedForKind('warnings', 'INVESTIGATOR')).toBe(false);
  });

  it('keeps list and decision projections free of case narrative content', () => {
    expect(hrCaseListProjection('grievances')).not.toContain('subject');
    expect(hrCaseListProjection('grievances')).not.toContain('details');
    expect(hrCaseReadProjection('grievances', 'APPROVER')).not.toContain('details');
    expect(hrCaseReadProjection('grievances', 'LEGAL_REVIEWER')).not.toContain('details');
  });

  it('restricts edits to role-specific case fields', () => {
    expect(hrCaseEditableFields('grievances', 'CASE_OFFICER')).toEqual(['subject', 'details']);
    expect(hrCaseEditableFields('investigations', 'INVESTIGATOR')).toEqual(['allegation', 'findings']);
    expect(hrCaseEditableFields('grievances', 'APPROVER')).toEqual([]);
  });
});
