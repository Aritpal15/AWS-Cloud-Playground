import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import S3Workspace from '@modules/labs/simulators/s3/S3Workspace';
import { createState } from '@modules/labs/simulators/s3/state';

function renderWorkspace() {
  const onChange = vi.fn();
  const onOperation = vi.fn();
  const view = render(
    <S3Workspace state={createState()} onChange={onChange} onOperation={onOperation} isCompact={false} />,
  );
  return { ...view, onChange, onOperation };
}

describe('S3Workspace', () => {
  it('renders the bucket rail, the selected bucket and the report findings', () => {
    renderWorkspace();

    const rail = screen.getByRole('listbox', { name: 'Buckets in this account' });
    expect(within(rail).getByRole('option', { name: /media-origin/ })).toBeInTheDocument();
    expect(within(rail).getByRole('option', { name: /logs-archive/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'media-origin' })).toBeInTheDocument();
    expect(
      screen.getByText(/Anyone on the internet can read objects in this bucket/),
    ).toBeInTheDocument();
  });

  it('switches the canvas to the bucket the user selects', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('option', { name: /logs-archive/ }));

    expect(screen.getByRole('heading', { name: 'logs-archive' })).toBeInTheDocument();
    expect(screen.getByText(/Deletes cannot be undone because versioning is off/)).toBeInTheDocument();
  });

  it('tracks whether an anonymous caller can read the selected bucket', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: 'Access trace' }));

    expect(await screen.findByText(/Anonymous s3:GetObject is allowed/)).toBeInTheDocument();
    expect(screen.getByText('Decisive statement')).toBeInTheDocument();
  });

  it('records an operation through the shell and re-evaluates the report', async () => {
    const user = userEvent.setup();
    const { onChange, onOperation } = renderWorkspace();

    await user.click(screen.getByRole('tab', { name: 'Settings' }));
    await user.click(screen.getByRole('switch', { name: /Restrict public buckets/ }));

    expect(onOperation).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Updated Block Public Access', status: 'applied' }),
    );
    expect(onChange).toHaveBeenCalled();
    const next = onChange.mock.calls.at(-1)?.[0];
    expect(next.buckets[0].blockPublicAccess.restrictPublicBuckets).toBe(true);
  });

  it('keeps the create-bucket form behind a labelled dialog', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'Create bucket' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Bucket name' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Create bucket' })).toBeInTheDocument();
  });
});
