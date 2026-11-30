# 17. Database Backup & Recovery

## 1. Purpose

Define the database backup and recovery requirements for deployments of
NEW_ERP_FINAL. This document describes required operational controls; it does
not claim that backup automation, off-site replication, or point-in-time
recovery is already configured.

## 2. Current implementation status

The optional Docker Compose topology persists PostgreSQL data in the named
Docker volume `newerp_postgres_data`. This provides persistence across normal
container recreation, but it is **not a backup** and does not protect against
host, disk, volume, accidental deletion, ransomware, or site failure.

The repository currently does not provide a verified automated production
backup schedule, WAL archive destination, off-host retention, immutable
backup storage, standby replica, or tested restore automation. These controls
must be designed and implemented for the target production environment before
production data is entrusted to this deployment.

## 3. Recovery objectives

Each deployment owner must approve its Recovery Point Objective (RPO) and
Recovery Time Objective (RTO) based on business impact and available
infrastructure.

Do not treat historical example values as approved service-level objectives.
The RPO/RTO targets must be recorded in the deployment operations plan and
validated through timed restore exercises.

## 4. Backup requirements

Before production use, define and verify:

1. A consistent PostgreSQL backup method (for example, `pg_dump` for
   logical backups or PostgreSQL base backups for physical recovery).
2. Backup frequency and retention based on the approved RPO and recovery
   capacity.
3. A destination independent of the primary database host and its storage.
4. Encryption in transit and at rest, with key access restricted to authorized
   operators.
5. Monitoring and alerting for failed, late, incomplete, or unexpectedly small
   backups.
6. A documented process for protecting required application uploads and
   configuration alongside database backups. Secrets must be handled through
   an approved secure secret-recovery process, not copied into ordinary
   backup archives.

WAL archiving and point-in-time recovery may be added where the approved RPO
requires them. They are not available merely because PostgreSQL uses
write-ahead logging; archiving, retention, monitoring, and recovery procedures
must be explicitly configured and tested.

## 5. Restore requirements

A backup is considered useful only after its restore has been verified.
Authorized operators must periodically:

- restore into an isolated database or recovery environment;
- verify PostgreSQL starts and the expected database/schema are present;
- validate migration state and critical application records;
- run application health and authentication checks where appropriate;
- record restore duration, recovered timestamp, errors, and evidence.

Never test restoration by overwriting the live production database.

## 6. Disaster recovery

Off-host or geographically separate copies, immutable retention, standby
replicas, and automated failover are deployment-specific controls. Select
them according to the approved business continuity requirements and test
their failure and recovery procedures. A replica is not a substitute for
independent backups because logical corruption or deletion can replicate.

## 7. Docker Compose data handling

Routine shutdown must preserve the named database volume:

```bash
npm run docker:down
```

Do not use `docker compose down --volumes` or `docker compose down -v`
for routine maintenance. Those commands remove the named volume and can
destroy the only local copy of the database.

Volume persistence is not a backup. Before host maintenance, migration,
reinstallation, or storage changes, confirm that a recent independent backup
exists and that its restore procedure is known.

## 8. Operational records

Maintain deployment-specific records for:

- approved RPO and RTO;
- backup method, schedule, destination, encryption, and retention;
- backup job owner and failure escalation;
- restore procedure and required credentials/keys;
- last successful backup and last successful restore drill;
- recovery dependencies and validation evidence.

## 9. Related documentation

- [Backup & Disaster Recovery](../07-devops/09-backup-disaster-recovery.md)
- [Current Deployment Topology](../07-devops/12-current-deployment-topology.md)
- [Infrastructure Architecture](../07-devops/02-infrastructure-architecture.md)
