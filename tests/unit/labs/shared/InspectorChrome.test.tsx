import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from '@design';
import {
  EmptyZone,
  InspectorHeader,
  MetricStrip,
  PropertyGrid,
  StatusBadge,
} from '@modules/labs/simulators/shared';
import { countMetric, createMetric } from '@simulation/evaluate';

describe('InspectorHeader', () => {
  it('renders a level-two heading, subtitle, identifier and actions', () => {
    render(
      <InspectorHeader
        title="reports"
        subtitle="Bucket in us-east-1"
        id="arn:aws:s3:::reports"
        status={<StatusBadge label="Healthy" tone="allow" />}
        actions={<Button size="sm">Open</Button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'reports' })).toBeInTheDocument();
    expect(screen.getByText('Bucket in us-east-1')).toBeInTheDocument();
    expect(screen.getByText('arn:aws:s3:::reports')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy reports identifier' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByText('Healthy')).toBeInTheDocument();
  });

  it('omits the copy button when there is no id', () => {
    render(<InspectorHeader title="reports" />);
    expect(screen.queryByRole('button', { name: /copy/i })).not.toBeInTheDocument();
  });
});

describe('PropertyGrid', () => {
  it('uses definition-list semantics', () => {
    const { container } = render(
      <PropertyGrid
        ariaLabel="Bucket properties"
        items={[
          { label: 'Region', value: 'us-east-1' },
          { label: 'ARN', value: 'arn:aws:s3:::reports', mono: true },
          { label: 'Objects', value: '12', mono: true, hint: 'No versioning' },
        ]}
      />,
    );
    expect(screen.getByRole('group', { name: 'Bucket properties' })).toBeInTheDocument();
    expect(screen.getAllByRole('definition')).toHaveLength(3);
    expect(container.querySelectorAll('dt')).toHaveLength(3);
    expect(container.querySelectorAll('dd')).toHaveLength(3);
    expect(screen.getByText('us-east-1')).toBeInTheDocument();
    expect(screen.getByText('No versioning')).toBeInTheDocument();
  });

  it('renders nothing but the list when there are no items', () => {
    const { container } = render(<PropertyGrid items={[]} />);
    expect(container.querySelectorAll('dt')).toHaveLength(0);
  });

  it('applies the mono role to identifier values', () => {
    const { container } = render(
      <PropertyGrid items={[{ label: 'ARN', value: 'arn:aws:s3:::x', mono: true }]} />,
    );
    expect(container.querySelector('dd')?.getAttribute('data-mono')).toBe('true');
  });
});

describe('StatusBadge', () => {
  it('always shows a word, never colour alone', () => {
    render(<StatusBadge label="Denied" tone="deny" />);
    const badge = screen.getByText('Denied');
    expect(badge).toBeInTheDocument();
    expect(badge.getAttribute('data-tone')).toBe('deny');
  });

  it('maps the accent tone onto the design system info tone', () => {
    render(<StatusBadge label="Public" tone="accent" />);
    expect(screen.getByText('Public').getAttribute('data-tone')).toBe('info');
  });

  it('passes a title through for the hover explanation', () => {
    render(<StatusBadge label="Warn" tone="warn" title="Two objects are public" />);
    expect(screen.getByTitle('Two objects are public')).toBeInTheDocument();
  });
});

describe('EmptyZone', () => {
  it('invites the next action', () => {
    render(
      <EmptyZone
        title="No rules yet"
        description="Add an inbound rule to allow traffic"
        action={<Button size="sm">Add rule</Button>}
      />,
    );
    expect(screen.getByText('No rules yet')).toBeInTheDocument();
    expect(screen.getByText('Add an inbound rule to allow traffic')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add rule' })).toBeInTheDocument();
  });
});

describe('MetricStrip', () => {
  it('renders every metric with its formatted value and hint', () => {
    render(
      <MetricStrip
        metrics={[
          createMetric('score', 'Posture score', '84', 'Weighted by severity'),
          countMetric('objects', 'Objects', 1234),
        ]}
      />,
    );
    expect(screen.getByText('Posture score')).toBeInTheDocument();
    expect(screen.getByText('84')).toBeInTheDocument();
    expect(screen.getByText('Weighted by severity')).toBeInTheDocument();
    expect(screen.getByText('1,234')).toBeInTheDocument();
  });

  it('is a labelled list so a screen reader announces the group', () => {
    render(<MetricStrip ariaLabel="Report metrics" metrics={[createMetric('a', 'A', '1')]} />);
    expect(screen.getByRole('list', { name: 'Report metrics' })).toBeInTheDocument();
  });
});
