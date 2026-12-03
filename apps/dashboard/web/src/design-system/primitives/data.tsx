import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

const INTERACTIVE_DESCENDANT_SELECTOR =
  'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [contenteditable="true"]'

function isInteractiveDescendant(target: EventTarget | null, rowElement: EventTarget): boolean {
  if (!(target instanceof Element) || target === rowElement) return false
  const interactive = target.closest(INTERACTIVE_DESCENDANT_SELECTOR)
  return interactive !== null && interactive !== rowElement
}

export type SortDirection = 'asc' | 'desc'

export interface SortState {
  key: string
  direction: SortDirection
}

export interface DataTableColumn<T> {
  key: string
  header: ReactNode
  align?: 'left' | 'right'
  mono?: boolean
  sortable?: boolean
  sortValue?: (row: T) => string | number | boolean | null | undefined
  render: (row: T, index: number) => ReactNode
  className?: string
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[]
  rows: readonly T[]
  rowKey: (row: T, index: number) => string
  caption?: string
  loading?: boolean
  loadingState?: ReactNode
  emptyState?: ReactNode
  initialSort?: SortState | null
  onRowClick?: (row: T) => void
  className?: string
}

function extractComparableValue<T>(row: T, column: DataTableColumn<T>): string | number | boolean | null | undefined {
  if (column.sortValue) return column.sortValue(row)
  if (row !== null && typeof row === 'object' && column.key in row) {
    const raw = (row as Record<string, unknown>)[column.key]
    if (
      typeof raw === 'string' ||
      typeof raw === 'number' ||
      typeof raw === 'boolean' ||
      raw === null ||
      raw === undefined
    ) {
      return raw
    }
    return String(raw)
  }
  return undefined
}

function compareValues(
  a: string | number | boolean | null | undefined,
  b: string | number | boolean | null | undefined,
): number {
  const aMissing = a === null || a === undefined
  const bMissing = b === null || b === undefined
  if (aMissing && bMissing) return 0
  if (aMissing) return 1
  if (bMissing) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  loading = false,
  loadingState,
  emptyState,
  initialSort = null,
  onRowClick,
  className = '',
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState | null>(initialSort)

  const handleSortToggle = (columnKey: string) => {
    setSort((prev) => {
      if (!prev || prev.key !== columnKey) {
        return { key: columnKey, direction: 'asc' }
      }
      return { key: columnKey, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
    })
  }

  const sortedRows = useMemo(() => {
    if (!sort) return rows
    const activeColumn = columns.find((col) => col.key === sort.key && col.sortable)
    if (!activeColumn) return rows

    const indexed = rows.map((row, index) => ({
      row,
      index,
      value: extractComparableValue(row, activeColumn),
    }))

    indexed.sort((left, right) => {
      const aMissing = left.value === null || left.value === undefined
      const bMissing = right.value === null || right.value === undefined
      if (aMissing || bMissing) {
        const missingOrder = compareValues(left.value, right.value)
        return missingOrder !== 0 ? missingOrder : left.index - right.index
      }
      const diff = compareValues(left.value, right.value)
      if (diff === 0) return left.index - right.index
      return sort.direction === 'asc' ? diff : -diff
    })

    return indexed.map((entry) => entry.row)
  }, [columns, rows, sort])

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`min-w-0 rounded-xl border border-border-default bg-surface-1 p-6 ${className}`}
      >
        {loadingState ?? (
          <div className="space-y-3" aria-label="Loading">
            <div className="h-4 w-1/3 rounded bg-surface-subtle" />
            <div className="h-9 w-full rounded bg-surface-subtle" />
            <div className="h-9 w-full rounded bg-surface-subtle" />
          </div>
        )}
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div
        className={`min-w-0 rounded-xl border border-border-default bg-surface-2 p-6 text-center ods-body-sm text-fg-muted ${className}`}
      >
        {emptyState ?? 'No records available.'}
      </div>
    )
  }

  return (
    <div
      className={`min-w-0 w-full overflow-x-auto rounded-xl border border-border-default bg-surface-1 ${className}`}
    >
      <table className="w-full border-collapse text-left">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="border-b border-border-default bg-surface-subtle">
          <tr>
            {columns.map((column) => {
              const isSorted = sort?.key === column.key
              const ariaSort: 'ascending' | 'descending' | 'none' | undefined = column.sortable
                ? isSorted
                  ? sort.direction === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
                : undefined
              const alignClass = column.align === 'right' ? 'text-right' : 'text-left'

              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={ariaSort}
                  className={`ods-caption whitespace-nowrap px-4 py-2.5 font-semibold text-fg-secondary ${alignClass} ${column.className ?? ''}`}
                >
                  {column.sortable ? (
                    <button
                      type="button"
                      onClick={() => handleSortToggle(column.key)}
                      className={`inline-flex min-h-[var(--btn-height-sm)] items-center gap-1.5 rounded-md px-1 -mx-1 transition hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${
                        column.align === 'right' ? 'flex-row-reverse' : ''
                      }`}
                    >
                      <span>{column.header}</span>
                      {isSorted ? (
                        sort.direction === 'asc' ? (
                          <ArrowUp className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle">
          {sortedRows.map((row, rowIndex) => {
            const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
              if (!onRowClick) return
              if (event.key !== 'Enter' && event.key !== ' ') return
              if (isInteractiveDescendant(event.target, event.currentTarget)) return
              if (event.key === ' ') event.preventDefault()
              onRowClick(row)
            }
            return (
              <tr
                key={rowKey(row, rowIndex)}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={
                  onRowClick
                    ? (event) => {
                        if (isInteractiveDescendant(event.target, event.currentTarget)) return
                        onRowClick(row)
                      }
                    : undefined
                }
                onKeyDown={onRowClick ? handleRowKeyDown : undefined}
                className={`bg-surface-1 transition-colors hover:bg-surface-2 ${
                  onRowClick
                    ? 'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-focus'
                    : ''
                }`}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-4 py-3 align-middle text-fg-primary ${
                      column.mono ? 'ods-mono-data' : 'ods-body-sm'
                    } ${column.align === 'right' ? 'text-right' : 'text-left'} ${column.className ?? ''}`}
                  >
                    {column.render(row, rowIndex)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export interface KeyValueItem {
  key?: string
  label: ReactNode
  value: ReactNode
  mono?: boolean
}

export interface KeyValueListProps {
  items: readonly KeyValueItem[]
  columns?: 1 | 2 | 3
  className?: string
}

const KV_COLUMN_CLASSES: Record<1 | 2 | 3, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
}

export function KeyValueList({
  items,
  columns = 2,
  className = '',
}: KeyValueListProps) {
  return (
    <dl className={`m-0 grid gap-3 ${KV_COLUMN_CLASSES[columns]} ${className}`}>
      {items.map((item, index) => (
        <div
          key={item.key ?? String(index)}
          className="min-w-0 rounded-lg border border-border-subtle bg-surface-2 px-3.5 py-2.5"
        >
          <dt className="ods-caption text-fg-muted">{item.label}</dt>
          <dd
            className={`m-0 mt-1 min-w-0 break-words text-fg-primary ${
              item.mono ? 'ods-mono-data' : 'ods-body-sm'
            }`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
