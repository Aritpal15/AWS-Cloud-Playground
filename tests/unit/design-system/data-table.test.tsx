import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DataTable, type DataTableColumn } from '@design';

interface Bucket {
  readonly name: string;
  readonly objects: number;
}

const COLUMNS: readonly DataTableColumn<Bucket>[] = [
  { id: 'name', header: 'Bucket', cell: (row) => row.name, sortValue: (row) => row.name },
  {
    id: 'objects',
    header: 'Objects',
    cell: (row) => row.objects,
    sortValue: (row) => row.objects,
    align: 'end',
    numeric: true,
  },
];

const ROWS: readonly Bucket[] = [
  { name: 'media-assets', objects: 1284 },
  { name: 'audit-log-archive', objects: 42 },
  { name: 'static-site', objects: 370 },
];

describe('DataTable', () => {
  it('renders a named table with one row per record', () => {
    render(
      <DataTable columns={COLUMNS} rows={ROWS} rowKey={(row) => row.name} caption="S3 buckets" />,
    );

    const table = screen.getByRole('table', { name: 'S3 buckets' });
    expect(within(table).getAllByRole('row')).toHaveLength(ROWS.length + 1);
    expect(screen.getByRole('columnheader', { name: 'Bucket' })).toBeInTheDocument();
  });

  it('shows the empty state and no data rows when there is nothing to list', () => {
    render(
      <DataTable
        columns={COLUMNS}
        rows={[]}
        rowKey={(row) => row.name}
        caption="S3 buckets"
        emptyTitle="No buckets yet"
        emptyBody="Create a bucket to start exploring storage policies"
      />,
    );

    expect(screen.getByText('No buckets yet')).toBeInTheDocument();
    expect(
      screen.getByText('Create a bucket to start exploring storage policies'),
    ).toBeInTheDocument();
    // The column header stays so the shape of the list is still legible; the
    // only cell is the placeholder, so no record is faked to fill the table.
    expect(screen.getByRole('columnheader', { name: 'Bucket' })).toBeInTheDocument();
    expect(screen.getAllByRole('cell')).toHaveLength(1);
  });

  it('sorts by the column props and reports the direction on the header', async () => {
    const user = userEvent.setup();
    render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(row) => row.name}
        caption="S3 buckets"
        defaultSort={{ id: 'objects', direction: 'asc' }}
      />,
    );

    const bodyRows = (): string[] =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0]!.textContent ?? '');

    expect(bodyRows()).toEqual(['audit-log-archive', 'static-site', 'media-assets']);
    expect(screen.getByRole('columnheader', { name: 'Objects' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );

    await user.click(screen.getByRole('button', { name: 'Objects' }));

    expect(bodyRows()).toEqual(['media-assets', 'static-site', 'audit-log-archive']);
    expect(screen.getByRole('columnheader', { name: 'Objects' })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });
});
