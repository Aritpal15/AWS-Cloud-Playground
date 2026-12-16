/**
 * The topology contract.
 *
 * `TopologyCanvas` is driven *purely* by this data. The VPC, load-balancer and
 * security-group simulators build a `TopologyGraph` from their own state and
 * pass it in; the canvas decides nothing about AWS — it only lays the graph out
 * and draws it.
 *
 * This file deliberately imports nothing (no React, no three, no DOM), so a
 * simulator's `evaluate.ts` can build a graph in a pure unit test.
 */

/** Column in the orthographic layout. 0 is leftmost. */
export type TopologyLayer = number;

export type TopologyNodeKind =
  | 'vpc'
  | 'subnet'
  | 'instance'
  | 'internet-gateway'
  | 'nat-gateway'
  | 'load-balancer'
  | 'target'
  | 'security-group'
  | 'route-table'
  | 'custom';

/**
 * Path state. Colour carries the meaning here, which is why it lives in the
 * data and not in the view:
 *  - `allowed`  teal   — traffic reaches the target
 *  - `denied`   red    — a rule, route or policy blocks it
 *  - `degraded` amber  — reachable, but something is wrong (unhealthy, timeout)
 *  - `idle`     hairline — no traffic configured on this edge
 */
export type TopologyPathState = 'allowed' | 'denied' | 'degraded' | 'idle';

export interface TopologyNode {
  /** Stable id. Must be unique within the graph. */
  readonly id: string;
  /** Human label, e.g. `private-subnet-a` or `web-01`. Kept short. */
  readonly label: string;
  readonly kind: TopologyNodeKind;
  /** Column. Nodes sharing a layer stack vertically in `order` order. */
  readonly layer: TopologyLayer;
  /** Optional mono detail under the label: CIDR, port, ARN fragment. */
  readonly detail?: string;
  /** Health shown as a dot on the node. `idle` renders no dot. */
  readonly state?: TopologyPathState;
  /** Sort key inside the layer. Ties break on `id`, so layout is stable. */
  readonly order?: number;
}

export interface TopologyEdge {
  readonly id: string;
  /** `TopologyNode.id` */
  readonly from: string;
  /** `TopologyNode.id` */
  readonly to: string;
  readonly state: TopologyPathState;
  /** Short mono label at the midpoint: `443`, `allow`, `timeout`. */
  readonly label?: string;
  /** Draw arrowheads at both ends (e.g. an ENI attached to a subnet). */
  readonly bidirectional?: boolean;
}

export interface TopologyGraph {
  readonly nodes: readonly TopologyNode[];
  readonly edges: readonly TopologyEdge[];
  /** One sentence appended to the SVG `<desc>` for screen readers. */
  readonly note?: string;
}
