import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity } from 'lucide-react'
import { fetchActivity } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, formatDateTime, stageName, t } from '../i18n'
import type { ActivityEvent } from '../types'
import { Badge, EmptyState, FOCUS_RING, HashChip, Panel, Skeleton, statusTone } from '../design-system'

export function ActivityPage() {
  const { lang, notify } = useLab()
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchActivity(120)
      .then((res) => setEvents(res.items))
      .catch((err: unknown) => notify('error', err instanceof Error ? err.message : 'Failed to load audit log'))
      .finally(() => setLoading(false))
  }, [notify])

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
            'SQLite 트리거로 수정과 삭제가 차단된 전체 프로젝트의 모든 기록을 최신순으로 열람합니다.',
            'Chronological, tamper-evident stream of every project record protected by immutable SQLite triggers.',
          )}
        </p>
      </div>

      <Panel noPad>
        {loading ? (
          <div className="p-5" aria-busy="true">
            <Skeleton variant="bar" lines={6} />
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
