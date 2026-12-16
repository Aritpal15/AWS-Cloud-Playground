/**
 * The network engine — pure TypeScript, no DOM, no React.
 *
 * Re-exported from one place so simulators import from `@simulation/net` and
 * never reach into individual files:
 *
 * ```ts
 * import { parseCidr, nextAvailableSubnet, evaluateSgPath, resolveRoute } from '@simulation/net';
 * ```
 *
 * - `ipv4`       IPv4 / CIDR parsing, containment, overlap, subnet allocation
 * - `protocols`  protocol + port model and rule descriptions
 * - `rules`      security-group and network-ACL evaluation, `evaluateSgPath`
 * - `routes`     route-table resolution and internet reachability traces
 */

export * from './ipv4';
export * from './protocols';
export * from './rules';
export * from './routes';
