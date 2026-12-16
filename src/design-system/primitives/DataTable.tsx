import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '@lib/dom';
import { EmptyState } from './EmptyState';

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  readonly id: string;
  readonly direction: SortDirection;
}

export interface DataTableColumn<Row> {
  readonly id: string;
  readonly header: string;
  readonly cell: (row: Row) => ReactNode;
  /**
   * Presence is what makes a column sortable: the value the sort compares.
   * A header without it is plain, never a button that does nothing.
   */
  readonly sortValue?: (row: Row) => string | number;
  readonly align?: 'start' | 'end' | 'center';
  /** Any CSS width. Prefer percentages or token multiples of 4px. */
  readonly width?: string;
  /** Renders the cell in tabular mono. Use it for every number. */
  readonly numeric?: boolean;
}

export interface DataTableProps<Row> {
  readonly columns: readonly DataTableColumn<Row>[];
  readonly rows: readonly Row[];
  /** Stable identity for a row. Never the array index. */
  readonly rowKey: (row: Row) => string;
  /** The table's accessible name. Required: an unnamed table is unreadable. */
  readonly caption: string;
  readonly density?: 'dense' | 'comfortable';
  readonly stickyHeader?: boolean;
  /** Any CSS length. Pass a token, e.g. `var(--space-24)`. */
  readonly maxHeight?: string;
  readonly defaultSort?: SortState;
  /** Replaces the built-in empty state entirely. */
  readonly emptyState?: ReactNode;
  readonly emptyTitle?: string;
  readonly emptyBody?: string;
  readonly rowActions?: (row: Row) => ReactNode;
  /** Visual highlight for the row under inspection. */
  readonly selectedKey?: string;
  readonly className?: string;
}

function compare(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en');
}

/**
 * The dense data table for resource lists, findings, route tables and traces.
 *
 * No zebra striping: a hairline between rows is enough at this density.
 * A sticky header keeps the columns legible in a scrolling pane, and the
 * header is only a button where the column can actually be sorted.
 */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  caption,
  density = 'dense',
  stickyHeader = true,
  maxHeight,
  defaultSort,
  emptyState,
  emptyTitle = 'Nothing to show yet',
  emptyBody = 'Change the filters above, or create the first item in this list',
  rowActions,
  selectedKey,
  className,
}: DataTableProps<Row>) {
  const [sort, setSort] = useState<SortState | null>(defaultSort ?? null);

  const sortedRows = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((candidate) => candidate.id === sort.id);
    if (!column?.sortValue) return rows;
    const factor = sort.direction === 'asc' ? 1 : -1;
    return [...rows].sort((left, right) => {
      const a = column.sortValue?.(left);
      const b = column.sortValue?.(right);
      if (a === undefined || b === undefined) return 0;
      return compare(a, b) * factor;
    });
  }, [columns, rows, sort]);

  const toggleSort = (columnId: string): void => {
    setSort((current) => {
      if (current?.id !== columnId) return { id: columnId, direction: 'asc' };
      return { id: columnId, direction: current.direction === 'asc' ? 'desc' : 'asc' };
    });
  };

  const columnCount = columns.length + (rowActions ? 1 : 0);

  return (
    <div className={cn('acp-table', className)} data-density={density}>
      <div className="acp-table__scroll" style={maxHeight ? { maxHeight } : undefined}>
        <table className="acp-table__grid">
          <caption className="acp-visually-hidden">{caption}</caption>
          <thead style={stickyHeader ? undefined : { position: 'static' }}>
            <tr>
              {columns.map((column) => {
                const active = sort?.id === column.id;
                const ariaSort = column.sortValue
                  ? active
                    ? sort?.direction === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;

                return (
                  <th
                    key={column.id}
                    scope="col"
                    style={column.width ? { width: column.width } : undefined}
                    data-align={column.align}
                    aria-sort={ariaSort}
                  >
                    {column.sortValue ? (
                      <button
                        type="button"
                        className="acp-table__sort"
                        data-active={active ? '' : undefined}
                        onClick={() => toggleSort(column.id)}
                      >
                        {column.header}
                        {active ? (
                          sort?.direction === 'asc' ? (
                            <ChevronUp aria-hidden="true" />
                          ) : (
                            <ChevronDown aria-hidden="true" />
                          )
                        ) : (
                          <ChevronsUpDown aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
              {rowActions ? (
                <th scope="col" className="acp-table__actions-head">
                  <span className="acp-visually-hidden">Row actions</span>
                </th>
              ) : null}
            </tr>
          </thead>

          {sortedRows.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={columnCount} className="acp-table__empty">
                  {emptyState ?? <EmptyState title={emptyTitle} body={emptyBody} />}
                </td>
              </tr>
            </tbody>
          ) : (
            <tbody>
              {sortedRows.map((row) => {
                const key = rowKey(row);
                return (
                  <tr key={key} data-selected={selectedKey === key ? '' : undefined}>
                    {columns.map((column) => (
                      <td
                        key={column.id}
                        data-align={column.align}
                        className={column.numeric ? 'acp-table__num' : undefined}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                    {rowActions ? (
                      <td>
                        <div className="acp-table__actions">{rowActions(row)}</div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          )}
        </table>
      </div>
    </div>
  );
}
