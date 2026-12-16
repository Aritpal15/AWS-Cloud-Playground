/**
 * Two Amazon EC2 scenarios: a fleet packed into one Availability Zone, and the
 * storage bill nobody closed after the migration.
 *
 * The checks read the instance, volume and subnet fields the console exposes,
 * and take derived verdicts from the EC2 simulator's own report.
 */
import type { ScenarioDefinition } from '../engine';
import { findingCheck, guardrail, noFindingCheck, stateCheck } from './support/checks';
import { simulatorBaseState } from './support/base';
import { mapList, patch, readRecords, readString } from './support/records';

type Record_ = Record<string, unknown>;

function instances(state: unknown): readonly Record_[] {
  return readRecords(state, 'instances');
}

function namedInstance(state: unknown, name: string): Record_ | null {
  return instances(state).find((instance) => readString(instance, 'name') === name) ?? null;
}

function attachedVolumes(state: unknown, instanceId: string): readonly Record_[] {
  return readRecords(state, 'volumes').filter(
    (volume) => readString(volume, 'instanceId') === instanceId,
  );
}

function runningInstances(state: unknown): readonly Record_[] {
  return instances(state).filter((instance) => readString(instance, 'state') === 'running');
}

function zonesOf(records: readonly Record_[]): readonly string[] {
  return [...new Set(records.map((record) => readString(record, 'availabilityZone') ?? ''))].filter(
    (zone) => zone.length > 0,
  );
}

/* -------------------------------------------------------------------------- */
/* 1. A fleet in one Availability Zone                                        */
/* -------------------------------------------------------------------------- */

const singleZoneFleetScenario: ScenarioDefinition<Record_> = {
  id: 'ec2-single-zone-fleet',
  simulatorId: 'ec2',
  title: 'Both web servers ended up in us-east-1a',
  area: 'availability',
  difficulty: 'intermediate',
  estimatedMinutes: 20,
  brief:
    'The rebuild script took the first subnet in the list, so web-2 now runs in us-east-1a next to web-1. A single zone failure takes the storefront down, and the report says so. Keep both servers serving, and make sure each one sits in the zone its subnet belongs to.',
  objectives: [
    'Run the web tier in two availability zones',
    'Give each instance a subnet in the zone it reports',
    'Keep the original web server running throughout',
  ],
  guardrails: [
    guardrail({
      id: 'web-1-untouched',
      label: 'web-1 keeps running',
      violated: (state) => readString(namedInstance(state, 'web-1'), 'state') !== 'running',
      explanation:
        'web-1 is the healthy node. Spread is achieved by placing the second node correctly, not by taking the working one out of service.',
    }),
  ],
  createState() {
    const base = simulatorBaseState('ec2');
    return mapList(base, 'instances', (instance) => {
      if (readString(instance, 'name') !== 'web-2') return instance;
      // The rebuild landed in the first subnet, which is us-east-1a.
      return patch(instance, { availabilityZone: 'us-east-1a', subnetId: 'subnet-0a1' });
    });
  },
  checks: [
    noFindingCheck({
      id: 'no-single-zone-finding',
      weight: 3,
      simulatorId: 'ec2',
      selector: { idPrefix: 'ec2:single-az:' },
      label: 'The fleet is not packed into one availability zone',
      explanation:
        'Every live instance in the account runs in the same availability zone, so one zone failure removes the whole deployment at once.',
      affirmation:
        'Live instances span more than one availability zone, so a single zone failure leaves capacity running.',
    }),
    stateCheck({
      id: 'web-tier-spread',
      weight: 2,
      label: 'The two web servers run in different zones',
      explanation:
        'Both running instances carrying web traffic report the same availability zone, which is the specific failure the rebuild introduced.',
      affirmation: 'The running web instances are in two different availability zones.',
      evaluate: (state) => {
        const web = runningInstances(state).filter(
          (instance) => readString(instance, 'workload') === 'web',
        );
        return zonesOf(web).length >= 2;
      },
    }),
    stateCheck({
      id: 'subnet-coherence',
      weight: 2,
      label: 'Each running instance sits in a subnet of the zone it reports',
      explanation:
        'An instance names an availability zone its subnet does not belong to. A subnet exists in exactly one zone, so AWS rejects that launch rather than placing it.',
      affirmation:
        'Every running instance reports the availability zone of the subnet it lives in, so the placement is one AWS would accept.',
      evaluate: (state) => {
        const subnets = readRecords(state, 'subnets');
        const running = runningInstances(state);
        if (running.length === 0) return false;
        return running.every((instance) => {
          const subnetId = readString(instance, 'subnetId');
          const subnet = subnets.find((entry) => readString(entry, 'id') === subnetId);
          return (
            subnet !== undefined && readString(subnet, 'az') === readString(instance, 'availabilityZone')
          );
        });
      },
    }),
    findingCheck({
      id: 'spread-confirmed',
      weight: 1,
      simulatorId: 'ec2',
      selector: { idPrefix: 'ec2:multi-az:' },
      label: 'The report confirms the spread',
      explanation:
        'The simulator does not see instances in more than one availability zone, so its own availability verdict is still negative.',
      affirmation: 'The EC2 report lists the zones the live instances are spread across.',
    }),
    stateCheck({
      id: 'fleet-not-shrunk',
      weight: 1,
      label: 'Two instances are still running',
      explanation:
        'The fleet is down to one running instance, so the spread was achieved by removing capacity.',
      affirmation: 'Two instances are running, so availability was added rather than moved.',
      evaluate: (state) => runningInstances(state).length >= 2,
    }),
  ],
  hints: [
    'An instance cannot be moved between zones. It is replaced: launch the same configuration into a subnet in the other zone, then retire the old one.',
    'Each subnet belongs to exactly one zone, and the launch derives its zone from the subnet rather than from a separate field.',
    'us-east-1b and us-east-1c both exist in this account, and subnet-0b2 is in us-east-1b.',
  ],
};

/* -------------------------------------------------------------------------- */
/* 2. The storage bill nobody closed                                           */
/* -------------------------------------------------------------------------- */

const leftoverStorageScenario: ScenarioDefinition<Record_> = {
  id: 'ec2-leftover-storage',
  simulatorId: 'ec2',
  title: 'The 100 GB volume attached to nothing',
  area: 'design',
  difficulty: 'intermediate',
  estimatedMinutes: 25,
  brief:
    'A database host was terminated last quarter, but its io2 volume is still there and still billing. The web server keeps uploads on a gp2 volume that would cost less on gp3, the root disk holding customer data is unencrypted, and the batch worker will leave its disk behind when it is terminated. Close the storage nobody is using without breaking either running server.',
  objectives: [
    'Remove or reattach the volume that outlived its instance',
    'Move general-purpose volumes to gp3',
    'Stop a temporary workload leaving a volume behind on termination',
    'Encrypt every volume that holds data',
  ],
  guardrails: [
    guardrail({
      id: 'servers-keep-storage',
      label: 'Every running instance keeps its volumes',
      violated: (state) =>
        runningInstances(state).some(
          (instance) => attachedVolumes(state, readString(instance, 'id') ?? '').length === 0,
        ),
      explanation:
        'A running server with no volume has lost the disk it boots from. Cost work removes what is unused, never what is in use.',
    }),
    guardrail({
      id: 'history-kept',
      label: 'The terminated instance stays in the record',
      violated: (state) => namedInstance(state, 'db-legacy') === null,
      explanation:
        'The record of what was launched, when and with which volumes is the audit trail. Cleaning up storage does not include rewriting history.',
    }),
  ],
  createState() {
    return simulatorBaseState('ec2');
  },
  checks: [
    noFindingCheck({
      id: 'no-orphaned-volume',
      weight: 3,
      simulatorId: 'ec2',
      selector: { idPrefix: 'ec2:orphaned-volume:' },
      label: 'No volume is billing for an instance that no longer exists',
      explanation:
        'A volume with delete-on-termination off outlived the instance it was attached to and is still charged every month while nothing reads or writes it.',
      affirmation:
        'Every volume in the account is either attached to a live instance or gone, so nothing is billed for a machine that no longer exists.',
    }),
    noFindingCheck({
      id: 'no-gp2',
      weight: 2,
      simulatorId: 'ec2',
      selector: { idPrefix: 'ec2:gp2-volume:' },
      label: 'No volume is still on gp2',
      explanation:
        'A volume still runs on gp2, which costs more per gigabyte than gp3 and ships a lower baseline of IOPS. The change applies without downtime.',
      affirmation: 'Every general-purpose volume is gp3, so the storage is on the current generation.',
    }),
    noFindingCheck({
      id: 'no-shrink-wrap',
      weight: 2,
      simulatorId: 'ec2',
      selector: { idPrefix: 'ec2:delete-on-termination:' },
      label: 'A temporary workload will not leave its disk behind',
      explanation:
        'A temporary instance keeps a volume with delete-on-termination off, so terminating it spawns a detached volume that bills for ever.',
      affirmation:
        'Volumes that hold nothing worth keeping are deleted with their instance, so terminating a worker cannot orphan a disk.',
    }),
    noFindingCheck({
      id: 'nothing-unencrypted',
      weight: 2,
      simulatorId: 'ec2',
      selector: { idPrefix: 'ec2:unencrypted-volume:' },
      label: 'Every volume in the account is encrypted',
      explanation:
        'A volume holding production data is unencrypted. Anyone who reaches a snapshot or the underlying storage reads it without a key.',
      affirmation: 'Every volume is encrypted at rest, so its data is unreadable without the key.',
    }),
  ],
  hints: [
    'A terminated instance keeps its record; only its volumes are candidates for deletion.',
    'delete-on-termination is a property of each volume, not of the instance.',
    'Reencrypting an existing volume is a copy: snapshot it, restore with encryption on, then swap it in.',
  ],
};

export const EC2_SCENARIOS: readonly ScenarioDefinition<Record_>[] = [
  singleZoneFleetScenario,
  leftoverStorageScenario,
];
