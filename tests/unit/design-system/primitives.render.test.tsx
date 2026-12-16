import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  Accordion,
  Badge,
  Button,
  Callout,
  Checkbox,
  CopyableValue,
  EmptyState,
  Field,
  IconButton,
  Keycap,
  KeycapGroup,
  NumberInput,
  Panel,
  ProgressMeter,
  Radio,
  RadioGroup,
  Readout,
  ScrollArea,
  SectionHeader,
  SegmentedControl,
  Select,
  Skeleton,
  SkeletonText,
  SplitPane,
  StatusDot,
  Switch,
  TextArea,
  TextInput,
  Toast,
  ToastRegion,
  Tooltip,
} from '@design';
import { AltitudeStrip, GrainLayer, Scrim, StrataLayer, Vignette } from '@components/atmosphere';
import { SERVICE_MARK_IDS, ServiceMark, Wordmark } from '@components/brand';

/**
 * Mount smoke test. Every primitive is rendered once with realistic props, so a
 * broken hook, an invalid attribute combination or a component that throws on
 * its first paint fails here rather than in a simulator workspace.
 */
function KitchenSink() {
  const [value, setValue] = useState('443');
  const [checked, setChecked] = useState(true);
  const [radio, setRadio] = useState('private');
  const [mode, setMode] = useState('allowed');

  return (
    <div>
      <Wordmark size="lg" />
      <ServiceMark serviceId="s3" title="Amazon S3" size={16} />

      <Button variant="primary" iconLeft={<span aria-hidden="true">+</span>}>
        Create bucket
      </Button>
      <Button variant="secondary" size="sm" loading>
        Verifying
      </Button>
      <Button variant="danger">Delete objects</Button>
      <Button as="a" href="/labs/s3" variant="primary">
        Open the S3 console
      </Button>
      <IconButton label="Copy ARN" icon={<span aria-hidden="true">#</span>} tooltip="Copy ARN" size="sm" />

      <Field id="kit-bucket" label="Bucket name" hint="Lowercase letters and hyphens">
        <TextInput id="kit-bucket" label="Bucket" hint="Hint" defaultValue="media-assets" />
      </Field>
      <TextArea label="Policy document" rows={4} defaultValue={'{ "Version": "2012-10-17" }'} />
      <NumberInput
        label="Port"
        value={value}
        onValueChange={setValue}
        min={1}
        max={65535}
        unit="tcp"
      />
      <Select
        label="Region"
        options={[
          { value: 'us-east-1', label: 'us-east-1' },
          { value: 'eu-west-1', label: 'eu-west-1' },
        ]}
        defaultValue="us-east-1"
      />
      <Checkbox label="Enable versioning" description="Keeps every object revision" />
      <RadioGroup
        name="kit-acl"
        label="Access"
        value={radio}
        onValueChange={setRadio}
        options={[
          { value: 'private', label: 'Private' },
          { value: 'public', label: 'Public read' },
        ]}
      />
      <Radio name="kit-single" label="Single radio" defaultChecked />
      <Switch checked={checked} onCheckedChange={setChecked} label="Block public access" description="Rejects anonymous requests" />
      <SegmentedControl
        name="kit-mode"
        label="Report view"
        value={mode}
        onValueChange={setMode}
        options={[
          { value: 'allowed', label: 'Allowed' },
          { value: 'denied', label: 'Denied' },
        ]}
      />

      <SectionHeader title="S3 buckets" description="Buckets in this account" meta="12 objects" level={2} />
      <Panel tone="raised" padding="lg">
        Panel body
      </Panel>
      <Badge severity="critical">Denied</Badge>
      <Badge tone="allow">Allowed</Badge>
      <StatusDot severity="good" label="Healthy" />
      <StatusDot tone="deny" srLabel="Denied" />
      <Keycap>Esc</Keycap>
      <KeycapGroup keys={['Ctrl', 'K']} size="sm" />
      <Readout
        label="Standard storage"
        value="1,284"
        unit="objects"
        delta={{ text: '+12% vs last week', tone: 'good' }}
        hint="Across three buckets"
      />
      <ProgressMeter label="Rules passing" value={7} max={9} tone="warn" />
      <Skeleton width="60%" height="var(--space-4)" />
      <SkeletonText lines={2} />
      <CopyableValue value="arn:aws:s3:::media-assets" label="Copy bucket ARN" />
      <Callout variant="warning" title="No lifecycle rule">
        Objects are never transitioned to a colder storage class
      </Callout>
      <EmptyState title="No buckets yet" body="Create a bucket to start" />
      <ScrollArea label="Object list" maxHeight="var(--space-24)">
        <p>Objects</p>
      </ScrollArea>
      <Accordion
        items={[
          { id: 'a', title: 'Why was this denied?', meta: '2 steps', content: <p>Explicit deny wins</p> },
          { id: 'b', title: 'How is this scored?', content: <p>Weighted by severity</p> },
        ]}
        defaultOpen={['a']}
      />
      <SplitPane
        label="Resize inspector"
        start={<p>Canvas</p>}
        end={<p>Inspector</p>}
        defaultSize={60}
      />
      <ToastRegion>
        <Toast title="Bucket created" tone="good" onDismiss={() => undefined} />
      </ToastRegion>
      <Tooltip content="Copy ARN">
        <span tabIndex={0}>trigger</span>
      </Tooltip>

      <AltitudeStrip region="us-east-1" altitude={1240} qnh={1013} progress={0.42} tail="section 02" />
      <StrataLayer />
      <GrainLayer />
      <Scrim direction="bottom" strength="strong" />
      <Vignette strength="soft" />
    </div>
  );
}

describe('primitive library', () => {
  it('mounts every primitive and atmosphere layer without throwing', () => {
    render(<KitchenSink />);

    expect(screen.getByRole('button', { name: 'Create bucket' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the S3 console' })).toHaveAttribute(
      'href',
      '/labs/s3',
    );
    expect(screen.getByRole('progressbar', { name: 'Rules passing' })).toHaveAttribute(
      'aria-valuenow',
      '7',
    );
    expect(screen.getByRole('separator', { name: 'Resize inspector' })).toHaveAttribute(
      'aria-valuenow',
      '60',
    );
    expect(screen.getByRole('switch', { name: 'Block public access' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radiogroup', { name: 'Report view' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Amazon S3' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Denied' })).toBeInTheDocument();
    // No field in this tree is invalid, so nothing should be shouting.
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    // Numbers in the altitude strip go through @lib/format, not inline.
    expect(screen.getByText('alt 1,240 m')).toBeInTheDocument();
    expect(screen.getByText('qnh 1,013')).toBeInTheDocument();
  });

  it('draws a mark for every AWS service id in the union', () => {
    expect(SERVICE_MARK_IDS).toHaveLength(18);
    for (const id of SERVICE_MARK_IDS) {
      const { unmount } = render(<ServiceMark serviceId={id} title={id} size={16} />);
      expect(screen.getByRole('img', { name: id })).toBeInTheDocument();
      unmount();
    }
  });

  it('moves the split divider with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<KitchenSink />);

    const divider = screen.getByRole('separator', { name: 'Resize inspector' });
    divider.focus();
    await user.keyboard('{ArrowRight}');

    expect(divider).toHaveAttribute('aria-valuenow', '62');
  });

  it('steps the number input with the step buttons', async () => {
    const user = userEvent.setup();
    render(<KitchenSink />);

    await user.click(screen.getByRole('button', { name: 'Increase Port' }));

    expect(screen.getByLabelText('Port')).toHaveValue(444);
  });
});
