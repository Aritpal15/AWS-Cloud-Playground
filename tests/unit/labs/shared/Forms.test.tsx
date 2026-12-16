import { useState, type ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  CidrInput,
  FormRow,
  PortRangeInput,
  ProtocolSelect,
  TagEditor,
} from '@modules/labs/simulators/shared';
import type { Tag } from '@lib/validation';

describe('FormRow', () => {
  it('labels its control, shows the hint and announces the error', () => {
    render(
      <FormRow label="Bucket name" htmlFor="bucket-name" hint="Lowercase only" error="Name is taken">
        <input id="bucket-name" />
      </FormRow>,
    );
    expect(screen.getByLabelText('Bucket name')).toBeInTheDocument();
    expect(screen.getByText('Lowercase only')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Name is taken');
  });

  it('can lay the label beside the control', () => {
    const { container } = render(
      <FormRow label="Region" htmlFor="region" layout="inline">
        <input id="region" />
      </FormRow>,
    );
    expect(container.querySelector('.acp-form-row')?.getAttribute('data-layout')).toBe('inline');
  });
});

function CidrHarness(props: Partial<Parameters<typeof CidrInput>[0]> = {}): ReactElement {
  const [value, setValue] = useState(props.value ?? '');
  return (
    <CidrInput
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next);
        props.onChange?.(next);
      }}
    />
  );
}

describe('CidrInput', () => {
  it('accepts a valid block and reports its usable hosts', () => {
    render(<CidrHarness value="10.0.0.0/24" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/254 usable addresses/)).toBeInTheDocument();
  });

  it('says how to write a CIDR when the input is malformed', async () => {
    const user = userEvent.setup();
    render(<CidrHarness />);
    await user.type(screen.getByLabelText('CIDR block'), '10.0.0.0');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Use the form a.b.c.d/prefix, for example 10.0.0.0/16',
    );
  });

  it('rejects a block that does not start at its network address', async () => {
    const user = userEvent.setup();
    render(<CidrHarness />);
    await user.type(screen.getByLabelText('CIDR block'), '10.0.0.5/24');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The block must start at its network address, for example 10.0.0.0/24',
    );
  });

  it('enforces a required prefix length', async () => {
    const user = userEvent.setup();
    render(<CidrHarness requiredPrefix={16} />);
    await user.type(screen.getByLabelText('CIDR block'), '10.0.0.0/24');
    expect(screen.getByRole('alert')).toHaveTextContent('This block is a /24; the VPC needs a /16');
  });

  it('stays quiet while the field is empty and reports every keystroke', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<CidrHarness onChange={onChange} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('CIDR block'), '10.0');
    expect(onChange).toHaveBeenLastCalledWith('10.0');
  });
});

function PortHarness(props: Partial<Parameters<typeof PortRangeInput>[0]>): ReactElement {
  const [range, setRange] = useState({ from: props.from ?? 443, to: props.to ?? 443 });
  return (
    <PortRangeInput
      protocol={props.protocol ?? 'tcp'}
      label="Port range"
      from={range.from}
      to={range.to}
      onChange={(next) => {
        setRange(next);
        props.onChange?.(next);
      }}
    />
  );
}

describe('PortRangeInput', () => {
  it('edits a port range for TCP', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PortHarness onChange={onChange} />);
    expect(screen.getByLabelText('From port')).toHaveValue(443);
    await user.clear(screen.getByLabelText('To port'));
    await user.type(screen.getByLabelText('To port'), '445');
    expect(onChange).toHaveBeenLastCalledWith({ from: 443, to: 445 });
  });

  it('rejects an inverted range', async () => {
    const user = userEvent.setup();
    render(<PortHarness from={443} to={80} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The first port must be lower than the second',
    );
    await user.clear(screen.getByLabelText('To port'));
    await user.type(screen.getByLabelText('To port'), '500');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('rejects a port outside 0-65535', () => {
    render(<PortHarness from={0} to={70_000} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Ports run from 0 to 65535');
  });

  it('switches to ICMP type and code', () => {
    render(<PortHarness protocol="icmp" from={8} to={-1} />);
    expect(screen.getByLabelText('Type')).toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toBeInTheDocument();
    expect(screen.queryByLabelText('From port')).not.toBeInTheDocument();
  });

  it('disables the ports for an all-traffic rule and says why', () => {
    render(<PortHarness protocol="all" />);
    expect(screen.getByLabelText('From port')).toBeDisabled();
    expect(screen.getByText('All traffic has no ports to set')).toBeInTheDocument();
  });
});

describe('ProtocolSelect', () => {
  it('lists the protocols AWS lets you choose and reports a change', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ProtocolSelect label="Protocol" value="tcp" onChange={onChange} />);
    expect(screen.getByRole('option', { name: 'All traffic' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'TCP' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'ICMPv6' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Protocol'), 'udp');
    expect(onChange).toHaveBeenCalledWith('udp');
  });
});

function TagHarness({ initial, maxTags }: { initial: Tag[]; maxTags?: number }): ReactElement {
  const [tags, setTags] = useState<Tag[]>(initial);
  return <TagEditor tags={tags} onChange={setTags} maxTags={maxTags} />;
}

describe('TagEditor', () => {
  it('shows the existing tags and edits their values', async () => {
    const user = userEvent.setup();
    render(<TagHarness initial={[{ key: 'Team', value: 'platform' }]} />);
    expect(screen.getByDisplayValue('Team')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Tag 1 value'), '-core');
    expect(screen.getByLabelText('Tag 1 value')).toHaveValue('platform-core');
  });

  it('adds and removes rows', async () => {
    const user = userEvent.setup();
    render(<TagHarness initial={[]} />);
    expect(screen.getByText('No tags')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    expect(screen.getByLabelText('Tag 1 key')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove tag 1' }));
    expect(screen.queryByLabelText('Tag 1 key')).not.toBeInTheDocument();
    expect(screen.getByText('No tags')).toBeInTheDocument();
  });

  it('stops adding rows at the maximum', async () => {
    const user = userEvent.setup();
    render(<TagHarness initial={[{ key: 'a', value: '1' }]} maxTags={1} />);
    expect(screen.getByRole('button', { name: 'Add tag' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    expect(screen.getAllByLabelText(/Tag \d key/)).toHaveLength(1);
  });

  it('flags duplicate keys', () => {
    render(
      <TagEditor
        tags={[
          { key: 'Team', value: 'a' },
          { key: 'team', value: 'b' },
        ]}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Tags need unique keys; "team" is used twice',
    );
  });
});
