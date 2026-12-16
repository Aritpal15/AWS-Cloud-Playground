/**
 * Two Security Groups scenarios: the port that stayed open after the incident,
 * and the rule set nobody can explain.
 *
 * A rule's meaning is the simulator's business. These checks read the rules
 * that are stored (protocol, ports, peer) and take the verdicts from the
 * Security Groups report.
 */
import type { ScenarioDefinition } from '../engine';
import { guardrail, noFindingCheck, stateCheck } from './support/checks';
import { simulatorBaseState } from './support/base';
import { mapList, patch, readRecord, readRecords, readString } from './support/records';

type Record_ = Record<string, unknown>;

const WEB_GROUP = 'sg-web';
const APP_GROUP = 'sg-app';
const DB_GROUP = 'sg-db';

function groups(state: unknown): readonly Record_[] {
  return readRecords(state, 'groups');
}

function groupById(state: unknown, id: string): Record_ | null {
  return groups(state).find((group) => readString(group, 'id') === id) ?? null;
}

function inbound(group: Record_ | null): readonly Record_[] {
  return group ? readRecords(group, 'inbound') : [];
}

function outbound(group: Record_ | null): readonly Record_[] {
  return group ? readRecords(group, 'outbound') : [];
}

function peerOf(rule: Record_): { readonly kind: string | null; readonly value: string | null } {
  const peer = readRecord(rule, 'peer');
  return { kind: readString(peer, 'kind'), value: readString(peer, 'value') };
}

/** Does this rule name a port the packet would land on? */
function coversPort(rule: Record_, port: number): boolean {
  const protocol = readString(rule, 'protocol');
  if (protocol === 'all') return true;
  if (protocol !== 'tcp' && protocol !== 'udp') return false;
  const from = typeof rule.fromPort === 'number' ? rule.fromPort : Number.NaN;
  const to = typeof rule.toPort === 'number' ? rule.toPort : from;
  return from <= port && port <= to;
}

function admitsFromWorld(group: Record_ | null, port: number): boolean {
  return inbound(group).some((rule) => {
    const peer = peerOf(rule);
    return peer.kind === 'cidr' && peer.value === '0.0.0.0/0' && coversPort(rule, port);
  });
}

function admitsFromGroup(group: Record_ | null, port: number, peerGroupId: string): boolean {
  return inbound(group).some((rule) => {
    const peer = peerOf(rule);
    return peer.kind === 'security-group' && peer.value === peerGroupId && coversPort(rule, port);
  });
}

function admitsFromCidr(group: Record_ | null, port: number): boolean {
  return inbound(group).some((rule) => peerOf(rule).kind === 'cidr' && coversPort(rule, port));
}

const allowAllEgress = {
  id: 'r-app-egress-restored',
  protocol: 'all',
  direction: 'outbound',
  peer: { kind: 'cidr', value: '0.0.0.0/0' },
  description: 'Allow all outbound traffic (AWS default)',
} as const;

/* -------------------------------------------------------------------------- */
/* 1. SSH open to the world                                                   */
/* -------------------------------------------------------------------------- */

const sshOpenScenario: ScenarioDefinition<Record_> = {
  id: 'sg-admin-port-open',
  simulatorId: 'security-groups',
  title: 'The SSH rule from the outage that nobody closed',
  area: 'security',
  difficulty: 'foundation',
  estimatedMinutes: 15,
  brief:
    'During last month\'s incident someone added SSH from 0.0.0.0/0 to web-sg so a contractor could get in, and it is still there. The web tier still has to serve HTTPS to the internet, and the application tier must keep reaching the web tier by group reference rather than by address range.',
  objectives: [
    'Stop web-sg admitting port 22 from every address',
    'Keep HTTPS from the internet working',
    'Keep the application tier reachable only through the group reference',
  ],
  guardrails: [
    guardrail({
      id: 'app-tier-not-addressed',
      label: 'The application tier is not opened by address range',
      violated: (state) => admitsFromCidr(groupById(state, APP_GROUP), 8080),
      explanation:
        'The application group now admits its traffic from a CIDR block instead of from the web tier group. That removes the property that only an instance carrying web-sg can reach it, and the rule silently keeps matching after the addresses change.',
    }),
    guardrail({
      id: 'web-egress-kept',
      label: 'The web tier keeps its outbound rules',
      violated: (state) => outbound(groupById(state, WEB_GROUP)).length === 0,
      explanation:
        'A group with no outbound rules stops new connections from the instance. Closing an inbound port does not require touching egress, and a web server that cannot call anything is not a working web server.',
    }),
    guardrail({
      id: 'groups-survive',
      label: 'No security group is deleted',
      violated: (state) => groups(state).length < 3,
      explanation:
        'The three groups are the tier boundaries of this VPC. Deleting one to remove a rule takes the tier with it.',
    }),
  ],
  createState() {
    return simulatorBaseState('security-groups');
  },
  checks: [
    noFindingCheck({
      id: 'no-ssh-to-world',
      weight: 3,
      simulatorId: 'security-groups',
      selector: { idPrefix: 'security-groups:security:ssh-open-to-world:' },
      label: 'No group admits SSH from the whole internet',
      explanation:
        'A group attached to a running instance still allows TCP 22 from 0.0.0.0/0. Internet scanners find that port within minutes and the only remaining control is the password.',
      affirmation:
        'No inbound rule admits port 22 from every address, so SSH is not reachable by a scanner.',
    }),
    stateCheck({
      id: 'web-ssh-narrowed',
      weight: 2,
      label: 'web-sg restricts SSH to a named range',
      explanation:
        'web-sg still has an inbound rule that covers port 22 for the source 0.0.0.0/0. Security groups allow only what a rule names, so that rule is the whole exposure.',
      affirmation:
        'No rule on web-sg admits port 22 from 0.0.0.0/0, it was removed or narrowed to a range.',
      evaluate: (state) => !admitsFromWorld(groupById(state, WEB_GROUP), 22),
    }),
    stateCheck({
      id: 'https-still-served',
      weight: 2,
      label: 'web-sg still admits HTTPS from the internet',
      explanation:
        'web-sg no longer admits port 443 from 0.0.0.0/0, so customers cannot reach the site at all. Closing an administrative port must not close the port the product is served on.',
      affirmation: 'Port 443 is still open to the internet on the web tier, so the site still answers.',
      evaluate: (state) => admitsFromWorld(groupById(state, WEB_GROUP), 443),
    }),
    stateCheck({
      id: 'app-group-reference',
      weight: 2,
      label: 'The application tier is still reachable from the web tier group',
      explanation:
        'app-sg no longer has an inbound rule for 8080 that names sg-web, so the web tier cannot reach the application even though both tiers are healthy.',
      affirmation:
        'app-sg admits 8080 from the web tier group, so the tier boundary is expressed as a reference rather than an address range.',
      evaluate: (state) => admitsFromGroup(groupById(state, APP_GROUP), 8080, WEB_GROUP),
    }),
    noFindingCheck({
      id: 'no-all-traffic',
      weight: 1,
      simulatorId: 'security-groups',
      selector: { idPrefix: 'security-groups:security:all-traffic-inbound:' },
      label: 'No group admits every protocol from every address',
      explanation:
        'An inbound rule on a group allows every protocol and port from 0.0.0.0/0, which is wider than any workload needs.',
      affirmation: 'Every inbound rule names a protocol and a port range.',
    }),
  ],
  hints: [
    'Port 22 and port 443 are separate rules. Narrowing one is not a reason to touch the other.',
    'A security group has allow rules only, so "closing" a port means removing or narrowing the allow, there is no deny rule to add.',
    'The application group references the web group on purpose. Editing it to a CIDR block would widen the boundary rather than keep it.',
  ],
};

/* -------------------------------------------------------------------------- */
/* 2. Rule hygiene                                                            */
/* -------------------------------------------------------------------------- */

const ruleHygieneScenario: ScenarioDefinition<Record_> = {
  id: 'sg-rule-hygiene',
  simulatorId: 'security-groups',
  title: 'Two groups, four rules that say the same thing',
  area: 'troubleshooting',
  difficulty: 'intermediate',
  estimatedMinutes: 20,
  brief:
    'After a weekend of firefighting, app-sg has the same 8080 rule twice, web-sg has a second range that overlaps HTTPS, the database group accepts every protocol from the internet, and app-sg has no outbound rules at all. Nobody can explain which rule actually matches, and one review has already asked. Bring the rule sets back to something a reviewer can read.',
  objectives: [
    'Remove the rule that duplicates another in the same group',
    'Remove the range that overlaps an existing rule',
    'Replace the all-protocol rule with the ports the tier actually serves',
    'Restore outbound rules for the application tier',
  ],
  guardrails: [
    guardrail({
      id: 'db-keeps-its-rule',
      label: 'The database group still admits MySQL from the application tier',
      violated: (state) => !admitsFromGroup(groupById(state, DB_GROUP), 3306, APP_GROUP),
      explanation:
        'The database group no longer admits 3306 from the group the application tier carries, so cleaning the rules broke the only path between the two tiers.',
    }),
    guardrail({
      id: 'app-keeps-reference',
      label: 'The application tier still trusts the web tier by group',
      violated: (state) => !admitsFromGroup(groupById(state, APP_GROUP), 8080, WEB_GROUP),
      explanation:
        'The web-to-application rule names a group, which is the property that keeps the boundary correct when instances change address. It must survive the cleanup.',
    }),
    guardrail({
      id: 'groups-survive',
      label: 'No security group is deleted',
      violated: (state) => groups(state).length < 3,
      explanation:
        'Deleting a group empties a tier instead of cleaning its rule set, and the instances attached to it lose every rule at once.',
    }),
  ],
  createState() {
    const base = simulatorBaseState('security-groups');
    return mapList(base, 'groups', (group) => {
      const id = readString(group, 'id');
      if (id === APP_GROUP) {
        return patch(group, {
          inbound: [
            ...readRecords(group, 'inbound'),
            {
              id: 'r-app-8080-copy',
              protocol: 'tcp',
              fromPort: 8080,
              toPort: 8080,
              direction: 'inbound',
              peer: { kind: 'security-group', value: WEB_GROUP },
              description: 'Added while testing, never removed',
            },
          ],
          outbound: [],
        });
      }
      if (id === WEB_GROUP) {
        return patch(group, {
          inbound: [
            ...readRecords(group, 'inbound'),
            {
              id: 'r-web-440-450',
              protocol: 'tcp',
              fromPort: 440,
              toPort: 450,
              direction: 'inbound',
              peer: { kind: 'cidr', value: '0.0.0.0/0' },
              description: 'Opened for the CDN cutover',
            },
          ],
        });
      }
      if (id === DB_GROUP) {
        return patch(group, {
          inbound: [
            ...readRecords(group, 'inbound'),
            {
              id: 'r-db-all',
              protocol: 'all',
              direction: 'inbound',
              peer: { kind: 'cidr', value: '0.0.0.0/0' },
              description: 'Reachability test',
            },
          ],
        });
      }
      return group;
    });
  },
  checks: [
    noFindingCheck({
      id: 'no-duplicate',
      weight: 3,
      simulatorId: 'security-groups',
      selector: { idPrefix: 'security-groups:configuration:duplicate-rule:' },
      label: 'No group holds the same rule twice',
      explanation:
        'Two rules in one group match the same protocol, port range and peer, so one of them is dead weight that makes the rule set read as if it grants twice as much.',
      affirmation: 'Every rule in every group is unique, so a reviewer can read the set as a list.',
    }),
    noFindingCheck({
      id: 'no-overlap',
      weight: 2,
      simulatorId: 'security-groups',
      selector: { idPrefix: 'security-groups:configuration:overlapping-rule:' },
      label: 'No two rules in a group overlap',
      explanation:
        'Two inbound ranges in the same group cover the same port, so it is impossible to tell which rule admits the traffic or which can be removed safely.',
      affirmation: 'Every port in every group is covered by exactly one rule.',
    }),
    noFindingCheck({
      id: 'no-all-protocols',
      weight: 3,
      simulatorId: 'security-groups',
      selector: { idPrefix: 'security-groups:security:all-traffic-inbound:' },
      label: 'No group admits every protocol from the internet',
      explanation:
        'A group allows all traffic from 0.0.0.0/0. That is wider than any tier needs and includes ports nobody has audited, including the database port.',
      affirmation: 'Every inbound rule names the protocol and ports it needs.',
    }),
    noFindingCheck({
      id: 'egress-restored',
      weight: 2,
      simulatorId: 'security-groups',
      selector: { idPrefix: 'security-groups:configuration:no-outbound-rules:' },
      label: 'Every attached group can make new outbound connections',
      explanation:
        'A group attached to a running instance has no outbound rules, so new connections from that instance are dropped. Responses to allowed inbound requests still leave, which is why the failure looks like a hang.',
      affirmation:
        'Every attached group permits outbound traffic, so the application tier can call the services it depends on.',
    }),
    stateCheck({
      id: 'reference-preserved',
      weight: 2,
      label: 'app-sg still admits 8080 from the web tier group',
      explanation:
        'The web-to-application rule is gone, so the two tiers no longer talk even though the rule set is tidy.',
      affirmation: 'The application tier still admits its port from the web tier group and nothing else.',
      evaluate: (state) => admitsFromGroup(groupById(state, APP_GROUP), 8080, WEB_GROUP),
    }),
    stateCheck({
      id: 'db-scoped',
      weight: 1,
      label: 'The database group serves only MySQL',
      explanation:
        'The database group still admits traffic wider than its own protocol and port, or admits it from every address.',
      affirmation: 'The database group admits MySQL from the application tier and nothing wider.',
      evaluate: (state) => {
        const db = groupById(state, DB_GROUP);
        const rules = inbound(db);
        if (rules.length === 0) return false;
        return rules.every((rule) => {
          const peer = peerOf(rule);
          if (peer.kind !== 'security-group' || peer.value !== APP_GROUP) return false;
          return readString(rule, 'protocol') === 'tcp' && coversPort(rule, 3306);
        });
      },
    }),
  ],
  hints: [
    'Two rules with the same protocol, ports and peer are duplicates even when their ids and descriptions differ.',
    'An overlapping range is not wider access, it is ambiguity: keep the narrower rule that names the ports you serve.',
    'An all-traffic inbound rule is not a superset you can leave in place while you tidy the rest, it is the widest rule in the group.',
  ],
};

export const SECURITY_GROUPS_SCENARIOS: readonly ScenarioDefinition<Record_>[] = [
  sshOpenScenario,
  ruleHygieneScenario,
];

/** The egress rule AWS adds to every new group; exported for the solved fixture. */
export const ALLOW_ALL_EGRESS_RULE = allowAllEgress;
