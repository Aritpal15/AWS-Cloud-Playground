import type { ServiceEntry } from '../types';

/** Amazon RDS: managed relational databases, backups and failover. */
export const rdsService: ServiceEntry = {
  schemaVersion: 1,
  id: 'rds',
  name: 'Amazon Relational Database Service',
  shortName: 'RDS',
  category: 'database',
  difficulty: 'intermediate',
  oneLiner: 'Managed relational databases with automated backups, patching and failover',
  whatItDoes:
    'You choose an engine such as PostgreSQL, MySQL, MariaDB, Oracle or SQL Server, and RDS runs it on an instance you size, inside a subnet group you name. AWS handles provisioning, patching of the engine, automated backups and, with Multi-AZ, a synchronous standby in another Availability Zone that takes over on failure. You still own the schema, the queries, the indexes and the connection pool.',
  whenToUse: [
    'Run an application that needs joins, transactions and a relational schema',
    'Move an on-premises database to AWS without rebuilding it for a different engine',
    'Get automated backups, point-in-time restore and a maintenance window without building them',
    'Keep a database off the internet inside private subnets, reachable only from the application tier',
    'Use a read replica to take reporting load off the primary instance',
  ],
  whenNotToUse: [
    'Do not use RDS for a workload that needs access to the host or a custom engine extension AWS does not support; use EC2 and run the database yourself',
    'Do not use it for key-value access at very high request rates when DynamoDB avoids the connection model entirely',
    'Do not use a read replica as your high-availability plan; only Multi-AZ provides automatic failover',
  ],
  keyConcepts: [
    {
      term: 'DB instance class',
      definition:
        'The compute and memory of the database host, such as db.r7g.large, chosen separately from the storage size',
    },
    {
      term: 'Multi-AZ deployment',
      definition:
        'A synchronous standby in a second Availability Zone that AWS fails over to automatically, which does not serve read traffic',
    },
    {
      term: 'Read replica',
      definition:
        'An asynchronous copy that serves reads, can live in another Region, and requires a promotion step to become writable',
    },
    {
      term: 'DB subnet group',
      definition:
        'The set of subnets RDS may place the instance and its standby in; the instance takes its addresses from those subnets',
    },
    {
      term: 'Automated backups',
      definition:
        'Daily snapshots plus transaction logs kept for a retention period of 0 to 35 days, enabling point-in-time restore',
    },
    {
      term: 'Parameter group',
      definition:
        'The engine settings applied to an instance, applied at boot or dynamically depending on the parameter',
    },
    {
      term: 'Storage autoscaling',
      definition:
        'A maximum size RDS may grow the volume to when free space runs low, so a full disk does not stop writes',
    },
    {
      term: 'RDS Proxy',
      definition:
        'A managed connection pooler that keeps database connections open across many short-lived application connections',
    },
  ],
  practicalExample:
    'Create a PostgreSQL instance with aws rds create-db-instance --db-instance-identifier acp-orders-db --db-instance-class db.r7g.large --engine postgres --allocated-storage 100 --storage-type gp3 --multi-az --backup-retention-period 14 --db-subnet-group-name acp-private-db --vpc-security-group-ids sg-0db333. The subnet group places the primary and the standby in different Availability Zones, the security group allows 5432 only from the application tier, and the 14-day retention lets you restore to a point in time inside the last two weeks.',
  relatedServices: [
    {
      id: 'vpc',
      why: 'A database subnet group and private subnets decide which network the instance is reachable from',
    },
    {
      id: 'security-groups',
      why: 'The database security group should allow the engine port only from the application tier',
    },
    {
      id: 'kms',
      why: 'Storage encryption uses a KMS key, and losing access to that key makes the snapshots unreadable too',
    },
    {
      id: 'cloudwatch',
      why: 'CPU, free storage, connections and replica lag are CloudWatch metrics that should drive alarms',
    },
  ],
  costDrivers: [
    'Instance hours by class and Region, doubled for a Multi-AZ deployment because the standby also bills',
    'Storage per GB-month, with higher rates for provisioned IOPS volumes',
    'Backup storage above the free allowance for the instance size',
    'Data transfer out and cross-Region traffic from read replicas',
    'Licence-included pricing for Oracle and SQL Server editions',
  ],
  commonMistakes: [
    {
      mistake: 'Relying on a read replica for high availability',
      consequence:
        'Replication is asynchronous and promotion is a manual step, so a primary failure means data loss and a longer outage than Multi-AZ',
    },
    {
      mistake: 'Leaving backup retention at zero',
      consequence:
        'Automated backups are disabled, so a bad migration cannot be undone with point-in-time restore',
    },
    {
      mistake: 'Setting the instance publicly accessible to reach it from a laptop',
      consequence:
        'The database gets a public address and becomes a target; use a bastion, a VPN or SSM Session Manager instead',
    },
    {
      mistake: 'Opening hundreds of short-lived connections per function invocation',
      consequence:
        'Each connection costs memory on the database, so the instance runs out of connection slots before it runs out of CPU; pool or use RDS Proxy',
    },
  ],
  interviewQuestions: [
    {
      question: 'How does a Multi-AZ deployment differ from a read replica?',
      answer:
        'Multi-AZ keeps a synchronous standby in another Availability Zone, and AWS fails over to it automatically, so it is for availability and not for read capacity. A read replica is asynchronous, serves read traffic, can sit in another Region, and must be promoted manually. A production design often uses Multi-AZ for the primary and a read replica for reporting.',
    },
    {
      question: 'How do you recover from a bad schema migration an hour ago?',
      answer:
        'Use point-in-time restore to a new instance, choosing a time before the migration. Automated backups keep transaction logs inside the retention window, so the restore target is any second inside it. The new instance has a different endpoint, so the application needs a cutover; this is why migrations are rehearsed and timed.',
    },
    {
      question: 'Why does an application report "too many connections" when CPU is idle?',
      answer:
        'Each connection occupies a backend process or thread and memory, and the instance class has a maximum connection count. Short-lived connection churn from many workers or functions exhausts that limit while the CPU stays quiet. Fix it with a connection pool, fewer larger workers, or RDS Proxy so connections are reused.',
    },
  ],
  docsUrl: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.html',
};
