import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, RefreshCw, Sparkles } from 'lucide-react'
import { fetchMetadata, refreshMetadata } from '../../api'
import { useLab } from '../../context/LabContext'
import { formatDateTime, statusName, t } from '../../i18n'
import type { MetadataSummary } from '../../types'
import { AlertBanner, Badge, Button, EmptyState, HashChip, Panel, Skeleton, statusTone } from '../../design-system'
import { DomainPills } from './DomainPills'

/** Bounded Crossref lookup: cache reads stay offline; a refresh is one explicit, public-phrase-only request. */
export function DiscoveryCrossrefPanel({ domains }: { domains: readonly string[] }) {
  const { lang, lab, notify } = useLab()
  const [metaDomain, setMetaDomain] = useState('hydrology')
  const [metadata, setMetadata] = useState<MetadataSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const loadMetadata = useCallback(
    async (dom: string) => {
      setLoading(true)
      try {
        setMetadata(await fetchMetadata(dom))
      } catch (err: any) {
        notify('error', err?.message ?? 'Failed to load metadata cache')
      } finally {
        setLoading(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    loadMetadata(metaDomain)
  }, [metaDomain, loadMetadata])

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      const res = await refreshMetadata(metaDomain)
      setMetadata(res)
      if (res.last_error) notify('error', `Crossref: ${res.last_error}`)
      else notify('success', t(lang, 'Crossref 서지 스냅샷이 갱신되었습니다.', 'Crossref metadata snapshot updated.'))
    } catch (err: any) {
      notify('error', err?.message ?? 'Refresh failed')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <Panel
      title={t(lang, 'Crossref 제한 서지 조회 캐시', 'Bounded Crossref Bibliographic Lookup')}
      subtitle={t(
        lang,
        '개인 연구 질문이나 비밀을 전송하지 않고, 검토된 분야별 고정 공개 쿼리 1페이지(최대 5건)만 조회합니다.',
        'Sends only the reviewed public domain phrase (max 5 works) without transmitting private questions or credentials.',
      )}
      action={
        <Button
          size="sm"
          variant="primary"
          disabled={refreshing}
          leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'motion-safe:animate-spin' : ''}`} />}
          onClick={() => void handleRefresh()}
        >
          {t(lang, '제한 새로고침 (1페이지)', 'Bounded Refresh (1 page)')}
        </Button>
      }
    >
      <div className="space-y-4">
        <DomainPills
          domains={domains}
          value={metaDomain}
          onSelect={setMetaDomain}
          lang={lang}
          registry={lab?.domain_registry}
          ariaLabel={t(lang, 'Crossref 조회 분야', 'Crossref lookup domain')}
        />

        {loading || !metadata ? (
          <Skeleton variant="card" />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-2 p-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(metadata.status)}>{statusName(metadata.status, lang)}</Badge>
                  <span className="break-words ods-mono-data text-fg-muted">query: "{metadata.query}"</span>
                </div>
                <div className="ods-caption text-fg-muted">
                  {t(lang, '마지막 성공 시각', 'Last fetched')}: {formatDateTime(metadata.fetched_at, lang)}
                </div>
              </div>
              {metadata.response_sha256 && <HashChip hash={metadata.response_sha256} label="RESP SHA-256" />}
            </div>

            {metadata.last_error && (
              <AlertBanner tone="danger" title={t(lang, '최근 오류', 'Last error')}>
                {metadata.last_error}
              </AlertBanner>
            )}

            {metadata.items.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="h-5 w-5" />}
                title={t(lang, '캐시된 서지 스냅샷이 없습니다', 'No cached Crossref snapshot yet')}
                description={t(
                  lang,
                  '오프라인 읽기 모드가 기본입니다. 상단의 "제한 새로고침"을 눌러 명시적으로 Crossref API를 1회 조회할 수 있습니다.',
                  'Reading the cache stays offline by default. Click "Bounded Refresh" above to explicitly fetch one page from Crossref.',
                )}
              />
            ) : (
              <ul className="divide-y divide-border-subtle rounded-xl border border-border-default">
                {metadata.items.map((row) => (
                  <li key={row.doi} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      {/* Untrusted bibliographic text rendered as escaped React text. */}
                      <div className="break-words ods-label-md text-fg-primary">{row.title ?? '(Untitled work)'}</div>
                      <div className="mt-0.5 break-all ods-mono-data text-fg-muted">
                        DOI: {row.doi} {row.year ? `· ${row.year}` : ''}
                      </div>
                    </div>
                    <a
                      href={`https://doi.org/${row.doi}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 ods-label-md text-accent hover:underline"
                    >
                      <span>DOI</span>
                      <ExternalLink aria-hidden="true" className="h-3 w-3" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Panel>
  )
}
