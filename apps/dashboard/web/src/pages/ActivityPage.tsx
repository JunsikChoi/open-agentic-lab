import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity } from 'lucide-react'
import { fetchActivity } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, formatDateTime, shortHash, stageName, t } from '../i18n'
import type { ActivityEvent } from '../types'
import { Badge, EmptyState, Panel, statusTone } from '../components/ui'

export function ActivityPage() {
  const { lang, notify } = useLab()
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchActivity(120)
      .then((res) => setEvents(res.items))
      .catch((err: any) => notify('error', err?.message ?? 'Failed to load audit log'))
      .finally(() => setLoading(false))
  }, [notify])

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {t(lang, '추가 전용 불변 저널', 'Append-Only Immutable Journal')}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {t(lang, '연구소 감사 로그', 'Lab Audit Log')}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t(
            lang,
            'SQLite 트리거로 수정과 삭제가 차단된 전체 프로젝트의 모든 기록을 최신순으로 열람합니다.',
            'Chronological, tamper-evident stream of every project record protected by immutable SQLite triggers.',
          )}
        </p>
      </div>

      <Panel noPad>
        {loading ? (
          <div className="h-64 animate-pulse bg-slate-100 dark:bg-slate-800/50" />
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
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-2.5">{t(lang, '시각', 'Timestamp')}</th>
                  <th className="px-4 py-2.5">{t(lang, '프로젝트', 'Study')}</th>
                  <th className="px-4 py-2.5">{t(lang, '이벤트', 'Event')}</th>
                  <th className="px-4 py-2.5">{t(lang, '단계', 'Stage')}</th>
                  <th className="px-4 py-2.5">{t(lang, '기록자', 'Actor')}</th>
                  <th className="px-5 py-2.5 text-right">SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 whitespace-nowrap font-mono text-[11px] text-slate-500">
                      {formatDateTime(ev.created_at, lang)}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/projects/${ev.project_id}`}
                        className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {ev.project_title}
                      </Link>
                      <div className="text-[11px] text-slate-400">{domainName(ev.domain, lang)} · r{ev.revision}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{ev.label}</span>
                        {ev.evidence_class && <Badge tone={statusTone(ev.evidence_class)}>{ev.evidence_class}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {ev.stage ? stageName(ev.stage, lang) : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {ev.actor ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-[11px] text-slate-400">
                      {shortHash(ev.sha256, 10)}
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
