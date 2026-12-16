import { describe, expect, it } from 'vitest';

import { layoutTopology, orderedLayers, orthogonalPath } from '@three/topology-layout';
import type { TopologyGraph } from '@three/topology-types';

const graph: TopologyGraph = {
  nodes: [
    { id: 'vpc', label: 'vpc-lab', kind: 'vpc', layer: 0 },
    { id: 'igw', label: 'igw', kind: 'internet-gateway', layer: 0, order: 1 },
    { id: 'public', label: 'public-subnet', kind: 'subnet', layer: 1, detail: '10.0.1.0/24' },
    { id: 'private', label: 'private-subnet', kind: 'subnet', layer: 1, order: 1, detail: '10.0.2.0/24' },
    { id: 'web', label: 'web-01', kind: 'instance', layer: 2 },
    { id: 'lb', label: 'app-alb', kind: 'load-balancer', layer: 2, order: 1 },
  ],
  edges: [
    { id: 'e1', from: 'igw', to: 'public', state: 'allowed', label: '443' },
    { id: 'e2', from: 'public', to: 'lb', state: 'degraded', label: 'timeout' },
    { id: 'e3', from: 'web', to: 'private', state: 'denied' },
    { id: 'e4', from: 'ghost', to: 'web', state: 'idle' },
  ],
};

describe('topology layout', () => {
  it('derives one column per distinct layer, in ascending order', () => {
    expect(orderedLayers(graph)).toEqual([0, 1, 2]);
  });

  it('places every node, in column order', () => {
    const layout = layoutTopology(graph, { width: 1000, height: 400 });
    expect(layout.nodes).toHaveLength(6);
    const columns = layout.nodes.map((node) => Math.round(node.x));
    expect(columns).toEqual([...columns].sort((a, b) => a - b));
  });

  it('keeps every node box inside the viewBox', () => {
    const layout = layoutTopology(graph, { width: 1000, height: 400 });
    for (const node of layout.nodes) {
      expect(node.x - node.width / 2).toBeGreaterThanOrEqual(0);
      expect(node.x + node.width / 2).toBeLessThanOrEqual(1000);
    }
  });

  it('orders rows by `order`, then by id, so the list view and the diagram agree', () => {
    const layout = layoutTopology(graph);
    const layerOne = layout.nodes.filter((node) => node.node.layer === 1);
    expect(layerOne.map((node) => node.node.id)).toEqual(['public', 'private']);

    const layerZero = layout.nodes.filter((node) => node.node.layer === 0);
    expect(layerZero.map((node) => node.node.id)).toEqual(['vpc', 'igw']);
  });

  it('is deterministic: the same graph always produces the same geometry', () => {
    const first = layoutTopology(graph);
    const second = layoutTopology(graph);
    expect(first.edges.map((edge) => edge.path)).toEqual(second.edges.map((edge) => edge.path));
  });

  it('drops an edge that points at a node that is not in the graph', () => {
    const layout = layoutTopology(graph);
    expect(layout.edges.map((edge) => edge.edge.id)).toEqual(['e1', 'e2', 'e3']);
  });

  it('routes forward edges orthogonally and backward edges as an arc', () => {
    const layout = layoutTopology(graph);
    const forward = layout.edges.find((edge) => edge.edge.id === 'e1');
    const backward = layout.edges.find((edge) => edge.edge.id === 'e3');

    expect(forward?.path).toMatch(/^M .* Q /);
    expect(backward?.path).toMatch(/ C /);
  });

  it('keeps the parallel-rows case a straight segment', () => {
    expect(orthogonalPath(0, 100, 200, 100)).toBe('M 0 100 L 200 100');
  });

  it('truncates a long label instead of overflowing the box', () => {
    const long = layoutTopology({
      nodes: [{ id: 'x', label: 'a-really-long-subnet-name-that-will-not-fit', kind: 'subnet', layer: 0 }],
      edges: [],
    });
    expect(long.nodes[0]?.label.endsWith('…')).toBe(true);
    expect(long.nodes[0]?.label.length).toBeLessThanOrEqual(24);
  });

  it('centres a single node in its column', () => {
    const layout = layoutTopology(
      {
        nodes: [{ id: 'only', label: 'only', kind: 'custom', layer: 3 }],
        edges: [],
      },
      { width: 900, height: 300 },
    );
    expect(layout.nodes[0]?.y).toBe(150);
  });

  it('survives an empty graph', () => {
    const layout = layoutTopology({ nodes: [], edges: [] });
    expect(layout.nodes).toEqual([]);
    expect(layout.edges).toEqual([]);
  });
});
