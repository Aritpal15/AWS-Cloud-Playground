import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '@design';
import { ResourceList, type ResourceListItem } from '@modules/labs/simulators/shared';

const items: readonly ResourceListItem[] = [
  {
    id: 'bucket-reports',
    name: 'reports',
    kind: 'bucket',
    status: 'ok',
    statusLabel: 'Healthy',
    meta: 'arn:aws:s3:::reports',
  },
  {
    id: 'bucket-logs',
    name: 'logs',
    kind: 'bucket',
    status: 'warn',
    statusLabel: 'Versioning off',
    meta: 'arn:aws:s3:::logs',
  },
];

describe('ResourceList', () => {
  it('renders one option per resource with its mono meta', () => {
    render(<ResourceList items={items} onSelect={() => {}} />);
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(screen.getByRole('option', { name: /reports/ })).toBeInTheDocument();
    expect(screen.getByText('arn:aws:s3:::logs')).toBeInTheDocument();
  });

  it('reports the selection through onSelect', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<ResourceList items={items} onSelect={onSelect} />);
    await user.click(screen.getByRole('option', { name: /logs/ }));
    expect(onSelect).toHaveBeenCalledWith('bucket-logs');
  });

  it('marks the selected row for assistive technology', () => {
    render(<ResourceList items={items} selectedId="bucket-logs" onSelect={() => {}} />);
    expect(screen.getByRole('option', { name: /logs/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: /reports/ })).toHaveAttribute(
      'aria-selected',
      'false',
    );
  });

  it('does not select a row when its action is used', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ResourceList
        items={[
          {
            ...items[0],
            actions: <Button size="sm" onClick={() => {}}>Edit</Button>,
          },
        ]}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('cannot select a disabled row', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ResourceList
        items={[{ ...items[0], disabled: true }]}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole('option', { name: /reports/ }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows the empty state with the next step', () => {
    render(
      <ResourceList
        items={[]}
        onSelect={() => {}}
        emptyLabel="No buckets yet"
        emptyHint="Create a bucket to start the lab"
      />,
    );
    expect(screen.getByText('No buckets yet')).toBeInTheDocument();
    expect(screen.getByText('Create a bucket to start the lab')).toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('gives the status dot an accessible name', () => {
    render(<ResourceList items={items} onSelect={() => {}} />);
    expect(screen.getByRole('img', { name: 'Healthy' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Versioning off' })).toBeInTheDocument();
  });
});
