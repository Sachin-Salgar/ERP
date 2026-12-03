export type IntegrationSetupOperations = {
  establishRoles: () => Promise<void>;
  migrate: () => Promise<void>;
  bootstrap: () => Promise<void>;
  verifyRuntimeRoles: () => Promise<void>;
};

export async function executeIntegrationSetupSequence(
  skipMigrations: boolean,
  operations: IntegrationSetupOperations,
): Promise<void> {
  await operations.establishRoles();
  if (!skipMigrations) await operations.migrate();
  await operations.bootstrap();
  await operations.verifyRuntimeRoles();
}
