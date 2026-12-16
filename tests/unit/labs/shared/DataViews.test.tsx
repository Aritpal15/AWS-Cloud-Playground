import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  FindingPanel,
  OperationLog,
  RuleTable,
  TraceViewer,
  type RuleTableRow,
} from '@modules/labs/simulators/shared';
import type { Finding, OperationRecord, TraceResult } from '@simulation/types';

const inbound: readonly RuleTableRow[] = [
  {
    id: 'r443',
    direction: 'inbound',
    protocol: 'tcp',
    fromPort: 443,
    toPort: 443,
    peer: '0.0.0.0/0',
    peerKind: 'cidr',
    description: 'HTTPS from anywhere',
    verdict: 'allow',
    reason: 'Allowed by TCP 443 from 0.0.0.0/0',
  },
  {
    id: 'r22',
    direction: 'inbound',
    protocol: 'tcp',
    fromPort: 22,
    toPort: 22,
    peer: '10.0.0.0/16',
    peerKind: 'cidr',
    verdict: 'skip',
    reason: 'Does not match this packet',
  },
];

describe('RuleTable', () => {
  it('describes each rule the way the console writes it', () => {
    render(<RuleTable rules={inbound} direction="inbound" />);
    expect(screen.getByText('TCP 443 from 0.0.0.0/0')).toBeInTheDocument();
    expect(screen.getByText('TCP 22 from 10.0.0.0/16')).toBeInTheDocument();
    expect(screen.getByText('HTTPS from anywhere')).toBeInTheDocument();
  });

  it('renders a verdict word for each evaluated rule', () => {
    render(<RuleTable rules={inbound} direction="inbound" />);
    expect(screen.getByTestId('rule-verdict-r443')).toHaveTextContent('Allowed');
    expect(screen.getByTestId('rule-verdict-r22')).toHaveTextContent('Not matched');
    expect(screen.getByTestId('rule-verdict-r443').getAttribute('data-tone')).toBe('good');
    expect(screen.getByTestId('rule-verdict-r22').getAttribute('data-tone')).toBe('neutral');
  });

  it('shows a deny verdict with the deny tone', () => {
    render(
      <RuleTable
        rules={[{ ...inbound[0], id: 'deny', verdict: 'deny' }]}
        direction="inbound"
      />,
    );
    expect(screen.getByTestId('rule-verdict-deny')).toHaveTextContent('Denied');
    expect(screen.getByTestId('rule-verdict-deny').getAttribute('data-tone')).toBe('deny');
  });

  it('omits the verdict cell when a rule has not been evaluated', () => {
    render(<RuleTable rules={[{ ...inbound[0], id: 'unevaluated', verdict: null }]} />);
    expect(screen.queryByTestId('rule-verdict-unevaluated')).not.toBeInTheDocument();
  });

  it('splits inbound and outbound into separate labelled tables', () => {
    render(
      <RuleTable
        rules={[
          ...inbound,
          {
            id: 'egress',
            direction: 'outbound',
            protocol: 'all',
            peer: '0.0.0.0/0',
            peerKind: 'cidr',
            verdict: 'allow',
          },
        ]}
        direction="both"
      />,
    );
    const inboundTable = screen.getByRole('table', { name: 'Inbound rules' });
    const outboundTable = screen.getByRole('table', { name: 'Outbound rules' });
    expect(within(inboundTable).getByText('TCP 443 from 0.0.0.0/0')).toBeInTheDocument();
    expect(within(outboundTable).getByText('All traffic to 0.0.0.0/0')).toBeInTheDocument();
  });

  it('removes a rule when its action is used', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(<RuleTable rules={inbound} direction="inbound" onRemove={onRemove} />);
    await user.click(screen.getByRole('button', { name: 'Remove rule TCP 443 from 0.0.0.0/0' }));
    expect(onRemove).toHaveBeenCalledWith('r443');
  });

  it('explains the empty state', () => {
    render(<RuleTable rules={[]} direction="inbound" emptyLabel="No inbound rules yet" />);
    expect(screen.getByText('No inbound rules yet')).toBeInTheDocument();
  });
});

const trace: TraceResult = {
  outcome: 'deny',
  summary: 'Denied at the destination: db-tier has no inbound rule for TCP 3307.',
  steps: [
    { step: 3, verdict: 'allow', source: 'Return traffic', detail: 'Stateful' },
    { step: 1, verdict: 'allow', source: 'Outbound rules · web-tier', detail: 'Egress allowed' },
    { step: 2, verdict: 'deny', source: 'Inbound rules · db-tier', detail: 'No matching rule' },
  ],
};

describe('TraceViewer', () => {
  it('numbers the steps in order even when they arrive unsorted', () => {
    render(<TraceViewer trace={trace} />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('data-step'))).toEqual(['1', '2', '3']);
    expect(items[0]).toHaveTextContent('Outbound rules · web-tier');
    expect(items[1]).toHaveTextContent('Inbound rules · db-tier');
  });

  it('gives every step a verdict word', () => {
    render(<TraceViewer trace={trace} />);
    expect(screen.getByTestId('trace-verdict-1')).toHaveTextContent('Allowed');
    expect(screen.getByTestId('trace-verdict-2')).toHaveTextContent('Denied');
  });

  it('shows the outcome and the summary sentence', () => {
    render(<TraceViewer trace={trace} />);
    expect(screen.getByTestId('trace-outcome')).toHaveTextContent('Denied');
    expect(screen.getByText(/no inbound rule for TCP 3307/)).toBeInTheDocument();
  });

  it('renders an allow outcome with the good tone', () => {
    render(
      <TraceViewer
        trace={{ outcome: 'allow', summary: 'Allowed', steps: trace.steps.slice(0, 1) }}
      />,
    );
    expect(screen.getByTestId('trace-outcome')).toHaveTextContent('Allowed');
  });
});

const findings: readonly Finding[] = [
  {
    id: 's3:security:reports',
    area: 'security',
    severity: 'critical',
    title: 'Bucket allows public read',
    detail: 'The bucket ACL grants READ to AllUsers.',
    fix: 'Enable Block Public Access',
    resourceName: 'reports',
    evidence: [{ label: 'ACL', value: 'public-read' }],
  },
  {
    id: 's3:cost:reports',
    area: 'cost',
    severity: 'medium',
    title: 'No lifecycle rule',
    detail: 'Objects stay in Standard forever.',
  },
  {
    id: 's3:security:reports',
    area: 'security',
    severity: 'low',
    title: 'Duplicate that must lose',
    detail: 'Should be de-duplicated.',
  },
];

describe('FindingPanel', () => {
  it('groups findings by area', () => {
    render(<FindingPanel findings={findings} />);
    expect(screen.getByText('Security')).toBeInTheDocument();
    expect(screen.getByText('Cost')).toBeInTheDocument();
    const securityGroup = screen.getByRole('group', { name: 'Security' });
    expect(within(securityGroup).getByText('Bucket allows public read')).toBeInTheDocument();
  });

  it('keeps only the most severe copy of a duplicated finding', () => {
    render(<FindingPanel findings={findings} />);
    expect(screen.getByText('Bucket allows public read')).toBeInTheDocument();
    expect(screen.queryByText('Duplicate that must lose')).not.toBeInTheDocument();
  });

  it('shows the detail, the fix, the evidence and the resource name', () => {
    render(<FindingPanel findings={findings} />);
    expect(screen.getByText('The bucket ACL grants READ to AllUsers.')).toBeInTheDocument();
    expect(screen.getByText(/Enable Block Public Access/)).toBeInTheDocument();
    expect(screen.getByText('ACL')).toBeInTheDocument();
    expect(screen.getByText('public-read')).toBeInTheDocument();
    expect(screen.getByText('reports')).toBeInTheDocument();
  });

  it('orders severities inside a group', () => {
    render(
      <FindingPanel
        findings={[
          { id: 'a', area: 'security', severity: 'low', title: 'Low one', detail: 'd' },
          { id: 'b', area: 'security', severity: 'critical', title: 'Critical one', detail: 'd' },
        ]}
      />,
    );
    const titles = screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent);
    expect(titles).toEqual(['Critical one', 'Low one']);
  });

  it('links to the AWS documentation page that states the mechanism', () => {
    render(
      <FindingPanel
        findings={[
          {
            id: 'doc',
            area: 'security',
            severity: 'high',
            title: 'Block Public Access is off',
            detail: 'Account-level and bucket-level settings are separate controls.',
            docsUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html',
          },
        ]}
      />,
    );
    const link = screen.getByRole('link', { name: /documentation/i });
    expect(link).toHaveAttribute(
      'href',
      'https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html',
    );
    expect(link).toHaveAttribute('rel', expect.stringContaining('noreferrer'));
  });

  it('shows an empty state instead of a bare list', () => {
    render(<FindingPanel findings={[]} emptyLabel="Nothing to fix" />);
    expect(screen.getByText('Nothing to fix')).toBeInTheDocument();
  });
});

const records: readonly OperationRecord[] = [
  { id: '1', at: '2026-12-07T19:00:00Z', label: 'Created bucket', status: 'applied' },
  {
    id: '2',
    at: '2026-12-07T19:05:00Z',
    label: 'Deleted rule',
    status: 'rejected',
    detail: 'The default rule cannot be removed',
  },
  { id: '3', at: '2026-12-07T19:10:00Z', label: 'Put bucket policy', status: 'denied' },
];

describe('OperationLog', () => {
  it('lists the newest operation first', () => {
    render(<OperationLog records={records} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Put bucket policy');
    expect(items[2]).toHaveTextContent('Created bucket');
  });

  it('caps the list at the requested length', () => {
    render(<OperationLog records={records} limit={2} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('names every status in words', () => {
    render(<OperationLog records={records} />);
    expect(screen.getByText('Applied')).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.getByText('Denied')).toBeInTheDocument();
  });

  it('shows the rejection reason', () => {
    render(<OperationLog records={records} />);
    expect(screen.getByText('The default rule cannot be removed')).toBeInTheDocument();
  });

  it('says what an empty log means', () => {
    render(<OperationLog records={[]} />);
    expect(screen.getByText('No operations yet')).toBeInTheDocument();
  });
});
