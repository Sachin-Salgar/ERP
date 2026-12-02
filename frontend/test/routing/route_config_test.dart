import 'package:flutter_test/flutter_test.dart';
import 'package:new_erp_final_frontend/routing/route_config.dart';

void main() {
  group('AppRoutes', () {
    test('normalizes root and trailing slash', () {
      expect(AppRoutes.normalize('/'), '/dashboard');
      expect(AppRoutes.normalize(''), '/dashboard');
      expect(AppRoutes.normalize('/branches/'), '/settings/branches');
      expect(AppRoutes.normalize('/users/'), '/settings/users');
    });

    test('maps child routes to their top-level navigation item', () {
      expect(AppRoutes.canonicalTopLevel('/branches/edit'), '/settings');
      expect(AppRoutes.canonicalTopLevel('/settings/branches'), '/settings');
      expect(AppRoutes.canonicalTopLevel('/settings/roles/edit'), '/settings');
      expect(
        AppRoutes.canonicalTopLevel('/settings/roles/permissions'),
        '/settings',
      );
    });

    test('uses the same metadata for titles, permissions and modules', () {
      final settingsBranches = AppRoutes.forRoute('/settings/branches');
      expect(settingsBranches.title, 'Branches');
      expect(settingsBranches.permissionKey, 'branch.read');
      expect(settingsBranches.moduleCode, 'branch');

      final settingsUsers = AppRoutes.forRoute('/settings/users/create');
      expect(settingsUsers.title, 'Users');
      expect(settingsUsers.permissionKey, 'user.read');
      expect(settingsUsers.moduleCode, 'user-management');

      final settingsRoles = AppRoutes.forRoute('/settings/roles/create');
      expect(settingsRoles.title, 'Roles');
      expect(settingsRoles.permissionKey, 'role.read');
      expect(settingsRoles.moduleCode, 'security');

      final rolePermissions = AppRoutes.forRoute('/settings/roles/permissions');
      expect(rolePermissions.title, 'Roles');
      expect(rolePermissions.permissionKey, 'role.read');
      expect(rolePermissions.moduleCode, 'security');
      expect(
        AppRoutes.routePermissions['/settings/roles/permissions'],
        'role_permission.read',
      );

      final settingsPermissions = AppRoutes.forRoute('/settings/permissions');
      expect(settingsPermissions.title, 'Permissions');
      expect(settingsPermissions.permissionKey, 'permission.read');
      expect(settingsPermissions.moduleCode, 'security');

      final dashboard = AppRoutes.forRoute('/dashboard');
      expect(dashboard.permissionKey, isNull);
      expect(dashboard.moduleCode, 'core');

      final customers = AppRoutes.forRoute('/customers/customer-1');
      expect(customers.title, 'Customers');
      expect(customers.permissionKey, 'customer.read');
      expect(customers.moduleCode, 'crm');

      final manufacturingMachines = AppRoutes.forRoute(
        '/manufacturing/machines',
      );
      expect(manufacturingMachines.title, 'Machines');
      expect(manufacturingMachines.permissionKey, 'manufacturing.machine.read');
      expect(manufacturingMachines.moduleCode, 'manufacturing');

      final manufacturingExecution = AppRoutes.forRoute(
        '/manufacturing/execution',
      );
      expect(manufacturingExecution.title, 'Production Execution');
      expect(
        manufacturingExecution.permissionKey,
        'manufacturing.task_sheet.read',
      );
      expect(manufacturingExecution.moduleCode, 'manufacturing');

      final employeeSelfService = AppRoutes.forRoute('/ess');
      expect(employeeSelfService.title, 'Employee Self-Service');
      expect(employeeSelfService.permissionKey, 'ess.profile.read');
      expect(employeeSelfService.moduleCode, 'hr');
      expect(AppRoutes.canonicalTopLevel('/ess'), '/ess');
      expect(AppRoutes.topLevel, contains(AppRoutes.employeeSelfService));
    });

    test('keeps all settings child routes under the settings layout', () {
      expect(AppRoutes.isSettingsRoute('/settings'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/branches/create'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/branches/abc/edit'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/users'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/users/create'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/roles'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/roles/create'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/roles/edit'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/roles/permissions'), isTrue);
      expect(AppRoutes.isSettingsRoute('/settings/permissions'), isTrue);
      expect(
        AppRoutes.isSettingsRoute('/settings/permissions/details'),
        isTrue,
      );
      expect(
        AppRoutes.routePermissions['/settings/roles/permissions'],
        'role_permission.read',
      );
    });

    test('does not map obsolete user routes to a user details path', () {
      for (final route in [
        '/settings/users/edit',
        '/settings/users/roles',
        '/settings/users/access',
      ]) {
        expect(AppRoutes.normalize(route), route);
        expect(AppRoutes.routePermissions[route], isNull);
      }
    });

    test('preserves canonical user details paths', () {
      const route = '/settings/users/user-123';
      expect(AppRoutes.normalize(route), route);
      expect(AppRoutes.isSettingsRoute(route), isTrue);
    });

    test('unknown routes resolve to a safe navigation metadata entry', () {
      expect(
        AppRoutes.forRoute('/not-a-real-route'),
        same(AppRoutes.dashboard),
      );
    });
  });
}
