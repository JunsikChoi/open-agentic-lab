import { useState } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, FileText, Search } from 'lucide-react'
import { useLab } from '../../context/LabContext'
import { formatDateTime, safeHttpsUrl, t } from '../../i18n'
import type { ArxivPaper, ArxivSnapshot, Lang } from '../../types'
import { AlertBanner, Badge, EmptyState, HashChip, Panel, Skeleton } from '../../design-system'

const CHECK_TARGET =
  'flex min-h-[var(--touch-desktop-min)] min-w-[var(--touch-desktop-min)] shrink-0 cursor-pointer items-center justify-center rounded-md ' +
  'hover:bg-surface-subtle [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)] [@media(pointer:coarse)]:min-w-[var(--touch-coarse-min)]'

/** Step 1 history · cached snapshots, including failed fetch attempts kept for audit. */
export function ArxivSnapshotHistory({
  snapshots,
  loading,
  selectedId,
  onSelect,
}: {
  snapshots: ArxivSnapshot[]
  loading: boolean
  selectedId: string | null
  onSelect: (snapshotId: string) => void
}) {
  const { lang } = useLab()
  return (
    <Panel
      title={t(lang, `오프라인 스냅샷 캐시 (${snapshots.length})`, `Offline Snapshot History (${snapshots.length})`)}
      subtitle={t(lang, '네트워크 없이 로컬에 저장된 조회 이력을 열람합니다.', 'Read-only local history including failed fetch attempts.')}
    >
      {loading ? (
        <Skeleton variant="card" />
      ) : snapshots.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={t(lang, '캐시된 arXiv 스냅샷이 없습니다', 'No cached arXiv snapshots')}
          description={t(
            lang,
            '위 검색 패널에서 명시적으로 arXiv 조회를 실행하면 논문 메타데이터 스냅샷이 저장됩니다.',
            'Run an explicit live arXiv search above to save an immutable paper metadata snapshot.',
          )}
        />
      ) : (
        <div className="space-y-2">
          {snapshots.map((snap) => {
            const active = snap.snapshot_id === selectedId
            return (
              <button
                key={snap.snapshot_id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(snap.snapshot_id)}
                className={`w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${
                  active ? 'border-accent bg-intent-accent-bg' : 'border-border-default bg-surface-1 hover:border-border-strong'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="break-all ods-mono-data font-semibold text-fg-primary">{snap.snapshot_id}</span>
                  <Badge tone={snap.status === 'ok' ? 'verified' : 'danger'} className="max-w-full whitespace-normal! break-words">
                    {snap.status === 'ok' ? `${snap.paper_count} ${t(lang, '편', 'papers')}` : snap.error ?? 'failed'}
                  </Badge>
                </div>
                <p className="mt-1 line-clamp-2 break-words ods-mono-data text-fg-secondary">{snap.query}</p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 ods-caption text-fg-muted">
                  <span>{snap.sort}</span>
                  <span>{formatDateTime(snap.fetched_at, lang)}</span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </Panel>
  )
}

function ExtLink({ href, label, tone }: { href: string; label: string; tone: 'accent' | 'muted' }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-[var(--touch-desktop-min)] items-center gap-1 rounded-md px-1 ods-label-md hover:underline pointer-coarse:min-h-[var(--touch-coarse-min)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${tone === 'accent' ? 'text-accent' : 'text-fg-secondary'}`}
    >
      <span>{label}</span>
      <ExternalLink aria-hidden="true" className="h-3 w-3" />
    </a>
  )
}

function PaperCard({ paper, checked, onToggle, lang }: { paper: ArxivPaper; checked: boolean; onToggle: () => void; lang: Lang }) {
  const [expanded, setExpanded] = useState(false)
  const absUrl = safeHttpsUrl(paper.url)
  const pdfUrl = safeHttpsUrl(paper.pdf_url)
  return (
    <div className={`rounded-xl border p-4 transition-colors ${checked ? 'border-accent bg-intent-accent-bg' : 'border-border-default bg-surface-1'}`}>
      <div className="flex items-start gap-2">
        <label className={CHECK_TARGET}>
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            aria-label={`Select paper ${paper.arxiv_id}`}
            className="h-4 w-4 cursor-pointer accent-[var(--intent-accent-solid)]"
          />
        </label>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Badge tone="info" className="font-mono">
                arXiv:{paper.arxiv_id}
                {paper.version ?? ''}
              </Badge>
              {paper.published && <span className="ods-mono-data text-fg-muted">{paper.published}</span>}
              {paper.categories.slice(0, 4).map((cat) => (
                <Badge key={cat} tone="neutral" className="font-mono">
                  {cat}
                </Badge>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {absUrl && <ExtLink href={absUrl} label="arXiv abs" tone="accent" />}
              {pdfUrl && <ExtLink href={pdfUrl} label="PDF" tone="muted" />}
            </div>
          </div>
          {/* Untrusted paper text: escaped React text only, never dangerouslySetInnerHTML. */}
          <h4 className="break-words ods-heading-sm text-fg-primary">{paper.title}</h4>
          <div className="break-words ods-caption text-fg-muted">
            {paper.authors.slice(0, 8).join(', ')}
            {paper.author_count > 8 ? ` (+${paper.author_count - 8})` : ''}
          </div>
          {paper.summary && (
            <div>
              <p className={`break-words ods-body-sm text-fg-secondary ${expanded ? '' : 'line-clamp-2'}`}>{paper.summary}</p>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded((prev) => !prev)}
                className="mt-1 inline-flex min-h-[var(--btn-height-sm)] items-center gap-1 rounded-md ods-label-md text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
              >
                {expanded ? <ChevronUp aria-hidden="true" className="h-3 w-3" /> : <ChevronDown aria-hidden="true" className="h-3 w-3" />}
                <span>{expanded ? t(lang, '초록 접기', 'Collapse abstract') : t(lang, '초록 전체 보기', 'Expand abstract')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Step 2 · paper cards of the selected snapshot with selection checkboxes. */
export function ArxivPaperList({
  snapshot,
  selectedIds,
  onToggle,
}: {
  snapshot: ArxivSnapshot | null
  selectedIds: string[]
  onToggle: (arxivId: string) => void
}) {
  const { lang } = useLab()
  return (
    <Panel
      id="arxiv-step-papers"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{t(lang, '스냅샷 논문 목록', 'Snapshot Paper Cards')}</span>
          {snapshot && (
            <>
              <span className="break-all ods-mono-data text-fg-muted">{snapshot.snapshot_id}</span>
              <Badge tone={snapshot.status === 'ok' ? 'verified' : 'danger'}>{snapshot.status === 'ok' ? 'OK' : snapshot.error ?? 'failed'}</Badge>
            </>
          )}
        </span>
      }
      subtitle={
        snapshot
          ? `${t(lang, '조회 시각', 'Fetched')}: ${formatDateTime(snapshot.fetched_at, lang)} · ${snapshot.search_query}`
          : t(lang, '좌측에서 스냅샷을 선택해 논문 메타데이터를 확인하세요.', 'Select a snapshot on the left to inspect paper metadata.')
      }
    >
      {!snapshot ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={t(lang, '선택된 스냅샷이 없습니다', 'No snapshot selected')}
          description={t(lang, 'arXiv 검색을 실행하거나 캐시 목록에서 스냅샷을 선택하세요.', 'Run an arXiv search or choose a cached snapshot from the history list.')}
        />
      ) : snapshot.status === 'failed' ? (
        <AlertBanner tone="danger" title={`${t(lang, '실패한 arXiv 조회 시도', 'Failed arXiv Fetch Attempt')}: ${snapshot.error ?? ''}`}>
          {t(
            lang,
            '실패 기록도 감사 추적을 위해 보존되며, 합성 입력으로는 사용할 수 없습니다.',
            'Failed attempts are preserved immutably for audit transparency and cannot be used as synthesis inputs.',
          )}
        </AlertBanner>
      ) : snapshot.papers.length === 0 ? (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title={t(lang, '이 스냅샷에 반환된 논문이 없습니다', 'No papers returned in this snapshot')}
          description={t(lang, '검색어를 완화하거나 전체 arXiv 범위를 선택해 다시 조회해 보세요.', 'Broaden the query or toggle All arXiv and run a new search.')}
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {snapshot.sha256 && <HashChip hash={snapshot.sha256} label="PAPERS SHA-256" />}
            {snapshot.total_results != null && (
              <span className="ods-mono-data text-fg-muted">total_results: {snapshot.total_results.toLocaleString()}</span>
            )}
            <Badge tone="neutral" className="max-w-full whitespace-normal! break-words">{snapshot.verification}</Badge>
          </div>
          {snapshot.papers.map((paper) => (
            <PaperCard
              key={paper.arxiv_id}
              paper={paper}
              lang={lang}
              checked={selectedIds.includes(paper.arxiv_id)}
              onToggle={() => onToggle(paper.arxiv_id)}
            />
          ))}
        </div>
      )}
    </Panel>
  )
}
