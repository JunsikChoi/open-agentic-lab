import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, RefreshCw } from 'lucide-react'
import { fetchActivity } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, formatDateTime, stageName, t } from '../i18n'
import type { ActivityEvent } from '../types'
import { AlertBanner, Badge, Button, EmptyState, FOCUS_RING, HashChip, Panel, Skeleton, statusTone } from '../design-system'

/** The feed is a bounded recent window, not the whole journal. */
export const ACTIVITY_WINDOW = 120

export function ActivityPage() {
  const { lang } = useLab()
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    fetchActivity(ACTIVITY_WINDOW)
      .then((res) => {
        if (!cancelled) setEvents(res.items)
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Failed to load audit log')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const windowFull = events.length >= ACTIVITY_WINDOW

  return (
    <div className="space-y-5">
      <div className="min-w-0">
        <p className="ods-caption font-semibold tracking-wider text-fg-muted uppercase">
          {t(lang, '추가 전용 불변 저널', 'Append-Only Immutable Journal')}
        </p>
        <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '연구소 감사 로그', 'Lab Audit Log')}</h1>
        <p className="mt-1 max-w-3xl ods-body-md text-fg-secondary">
          {t(
            lang,
            `SQLite 트리거로 수정과 삭제가 차단된 저널에서 최근 이벤트 최대 ${ACTIVITY_WINDOW}건을 최신순으로 보여줍니다.`,
            `Newest-first view of up to the latest ${ACTIVITY_WINDOW} events from the journal protected by immutable SQLite triggers.`,
          )}
        </p>
      </div>

      {!loading && !loadError && windowFull && (
        <AlertBanner tone="info" title={t(lang, `최근 ${ACTIVITY_WINDOW}건만 표시`, `Showing the latest ${ACTIVITY_WINDOW} events only`)}>
          {t(
            lang,
            `이 목록은 최근 ${ACTIVITY_WINDOW}건 범위입니다. 그보다 오래된 저널 기록이 더 있을 수 있으며, 여기에 표시되지 않습니다.`,
            `This list is capped at the most recent ${ACTIVITY_WINDOW} events. Older journal records may exist beyond this window and are not shown here.`,
          )}
        </AlertBanner>
      )}

      <Panel
        noPad
        title={!loading && !loadError ? t(lang, `최근 이벤트 ${events.length}건`, `${events.length} recent event${events.length === 1 ? '' : 's'}`) : undefined}
      >
        {loading ? (
          <div className="p-5" aria-busy="true">
            <Skeleton variant="bar" lines={6} />
          </div>
        ) : loadError ? (
          <div className="p-5">
            <AlertBanner
              tone="danger"
              title={t(lang, '감사 로그를 불러오지 못했습니다', 'Could not load the audit log')}
              action={
                <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => setAttempt((n) => n + 1)}>
                  {t(lang, '다시 시도', 'Retry')}
                </Button>
              }
            >
              {t(lang, '기록이 없다는 뜻이 아닙니다. ', 'This does not mean the journal is empty. ')}
              {loadError}
            </AlertBanner>
          </div>
        ) : events.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Activity className="h-5 w-5" />}
              title={t(lang, '아직 기록된 이벤트가 없습니다', 'No audit events recorded yet')}
              description={t(
                lang,
                '프로젝트를 생성하거나 산출물 제출, 게이트 승인, 분석 실행을 수행하면 모든 해시와 시각이 이곳에 기록됩니다.',
                'Create a study, submit artifacts, decide gates or run analyses to populate the immutable audit trail.',
              )}
            />
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full border-collapse text-left ods-body-sm">
              <thead className="bg-surface-subtle ods-caption font-semibold tracking-wider text-fg-muted uppercase">
                <tr>
                  <th className="px-5 py-2.5">{t(lang, '시각', 'Timestamp')}</th>
                  <th className="px-4 py-2.5">{t(lang, '프로젝트', 'Study')}</th>
                  <th className="px-4 py-2.5">{t(lang, '이벤트', 'Event')}</th>
                  <th className="px-4 py-2.5">{t(lang, '단계', 'Stage')}</th>
                  <th className="px-4 py-2.5">{t(lang, '기록자', 'Actor')}</th>
                  <th className="px-5 py-2.5 text-right">SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-surface-subtle">
                    <td className="px-5 py-3 whitespace-nowrap ods-mono-data text-fg-muted">{formatDateTime(ev.created_at, lang)}</td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/projects/${ev.project_id}`}
                        className={`inline-flex min-h-[var(--touch-desktop-min)] items-center rounded ods-label-md font-semibold text-accent hover:underline pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
                      >
                        {ev.project_title}
                      </Link>
                      <div className="ods-caption text-fg-muted">
                        {domainName(ev.domain, lang)} · <span className="font-mono tabular-nums">r{ev.revision}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-fg-primary">{ev.label}</span>
                        {ev.evidence_class && <Badge tone={statusTone(ev.evidence_class)}>{ev.evidence_class}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-fg-secondary">{ev.stage ? stageName(ev.stage, lang) : '—'}</td>
                    <td className="px-4 py-3 ods-mono-data text-fg-secondary">{ev.actor ?? '—'}</td>
                    <td className="px-5 py-3 text-right">
                      {ev.sha256 ? (
                        <HashChip
                          hash={ev.sha256}
                          length={10}
                          copyLabel={t(lang, '해시 복사', 'Copy hash')}
                          copiedLabel={t(lang, '복사됨', 'Copied')}
                          copyFailedLabel={t(lang, '복사 실패', 'Copy failed')}
                        />
                      ) : (
                        <span className="text-fg-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}
