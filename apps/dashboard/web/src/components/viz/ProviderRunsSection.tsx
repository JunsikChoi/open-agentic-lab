import { Bot, Link2 } from 'lucide-react'
import type { LabRecord, Lang } from '../../types'
import { formatDateTime, roleName, shortHash, statusName, t } from '../../i18n'
import { Badge, EmptyState, Panel, statusTone } from '../../design-system'
import { TOUCH_TARGET } from './encoding'
import { FOCUS, LINK_BUTTON, SelectCard, TABLE, TBODY, TD, TH, THEAD, TR, TableScroll } from './vizTable'

export function ProviderRunsSection({
  runs,
  compared,
  selectedIds,
  recordById,
  onToggle,
  onSelectRecord,
  lang,
}: {
  runs: LabRecord[]
  compared: LabRecord[]
  selectedIds: string[]
  recordById: Map<string, LabRecord>
  onToggle: (id: string) => void
  onSelectRecord: (id: string) => void
  lang: Lang
}) {
  if (runs.length === 0) {
    return (
      <Panel title={t(lang, '에이전트 · 모델 호출 비교', 'Agent / Provider Run Comparison')}>
        <EmptyState
          icon={<Bot className="h-5 w-5" />}
          title={t(lang, '기록된 모델 보조 호출이 없습니다', 'No model role invocations recorded')}
          description={t(
            lang,
            '제한된 AI 보조 역할을 호출하면 제공자/모델, 소요 시간, 토큰 수, 실제 비용(미확인 시 Unknown), 재시도 체인을 비교할 수 있습니다.',
            'Invoke a bounded assistant role to compare provider/model, duration, tokens, actual fees (Unknown if unmeasured) and retry chains.',
          )}
        />
      </Panel>
    )
  }

  const unknownText = t(lang, '미확인', 'Unknown')

  return (
    <div className="space-y-5">
      <Panel
        title={t(lang, '비교할 에이전트 호출 선택', 'Select Agent / Provider Runs to Compare')}
        subtitle={t(
          lang,
          '실패·만료(stale)·예약(reserved) 시도와 재시도 체인(retry_of)을 모두 보존합니다.',
          'Preserves failed, stale and reserved attempts alongside retry_of linkage.',
        )}
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {runs.map((run) => (
            <SelectCard key={run.id} checked={selectedIds.includes(run.id)} onToggle={() => onToggle(run.id)}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="ods-mono-data font-bold text-fg-primary">r{run.revision}</span>
                <Badge tone="agent">{roleName(run.payload?.role ?? 'agent', lang)}</Badge>
                <Badge tone={statusTone(run.payload?.status)}>{statusName(run.payload?.status ?? 'recorded', lang)}</Badge>
              </div>
              <div className="mt-1 truncate ods-mono-data text-fg-secondary">
                {[run.payload?.provider, run.payload?.model].filter(Boolean).join(' · ') || '—'}
              </div>
              <div className="mt-0.5 ods-caption text-fg-muted">{formatDateTime(run.created_at, lang)}</div>
            </SelectCard>
          ))}
        </div>
      </Panel>

      <Panel
        title={t(lang, '모델 호출 텔레메트리 및 재시도 체인 비교', 'Provider Run Telemetry & Retry-Chain Comparison')}
        subtitle={t(
          lang,
          '제공자가 반환하지 않은 토큰 수나 비용은 $0으로 조작하지 않고 반드시 "미확인 (Unknown)"으로 표시합니다.',
          'Unreported token counts and provider fees are displayed truthfully as Unknown — never fabricated as $0.',
        )}
        noPad
      >
        <TableScroll>
          <table className={TABLE}>
            <thead className={THEAD}>
              <tr>
                <th className={`${TH} pl-5`}>{t(lang, '리비전 · 유형', 'Rev / Kind')}</th>
                <th className={TH}>{t(lang, '역할', 'Role')}</th>
                <th className={TH}>{t(lang, '제공자 · 모델', 'Provider / Model')}</th>
                <th className={TH}>{t(lang, '상태', 'Status')}</th>
                <th className={`${TH} text-right`}>{t(lang, '소요 시간', 'Duration')}</th>
                <th className={`${TH} text-right`}>{t(lang, '입력 / 출력 토큰', 'In / Out Tokens')}</th>
                <th className={`${TH} text-right`}>{t(lang, '실제 비용', 'Actual Cost')}</th>
                <th className={`${TH} pr-5`}>{t(lang, '재시도 연결 (retry_of)', 'Retry Chain')}</th>
              </tr>
            </thead>
            <tbody className={TBODY}>
              {compared.map((run) => {
                const p = run.payload ?? {}
                const inTok = typeof p.input_tokens === 'number' ? p.input_tokens.toLocaleString() : unknownText
                const outTok = typeof p.output_tokens === 'number' ? p.output_tokens.toLocaleString() : unknownText
                const dur = typeof p.duration_ms === 'number' ? `${p.duration_ms.toLocaleString()} ms` : unknownText
                const costKnown = typeof p.actual_cost_usd === 'number'
                const cost = costKnown ? `USD ${p.actual_cost_usd}` : unknownText
                const retryOfId = typeof p.retry_of === 'string' ? p.retry_of : null
                const retryTarget = retryOfId ? recordById.get(retryOfId) : null
                return (
                  <tr key={run.id} className={TR}>
                    <td className={`${TD} pl-5`}>
                      <button type="button" onClick={() => onSelectRecord(run.id)} className={`${LINK_BUTTON} ods-mono-data`}>
                        r{run.revision} · {shortHash(run.id, 8)}
                      </button>
                      <div className="ods-caption text-fg-muted">{run.kind}</div>
                    </td>
                    <td className={TD}>
                      <Badge tone="agent">{roleName(p.role ?? 'agent', lang)}</Badge>
                    </td>
                    <td className={`${TD} ods-mono-data text-fg-secondary`}>
                      <div>{p.provider ?? unknownText}</div>
                      <div className="text-fg-muted">{p.model ?? unknownText}</div>
                    </td>
                    <td className={TD}>
                      <Badge tone={statusTone(p.status)}>{statusName(p.status ?? 'recorded', lang)}</Badge>
                    </td>
                    <td className={`${TD} text-right ods-mono-data text-fg-secondary`}>{dur}</td>
                    <td className={`${TD} text-right ods-mono-data text-fg-secondary`}>
                      {inTok} / {outTok}
                    </td>
                    <td
                      className={`${TD} text-right ods-mono-data font-semibold ${costKnown ? 'text-fg-primary' : 'text-intent-attention-fg'}`}
                      data-cost-known={costKnown ? 'true' : 'false'}
                    >
                      {cost}
                    </td>
                    <td className={`${TD} pr-5`}>
                      {retryOfId ? (
                        <button
                          type="button"
                          onClick={() => onSelectRecord(retryOfId)}
                          className={`inline-flex items-center gap-1 rounded-md border border-intent-agent-border bg-intent-agent-bg px-2 ods-mono-data text-intent-agent-fg hover:border-border-strong ${TOUCH_TARGET} ${FOCUS}`}
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {retryTarget ? `r${retryTarget.revision} (${shortHash(retryOfId, 6)})` : shortHash(retryOfId, 8)}
                          </span>
                        </button>
                      ) : (
                        <span className="text-fg-muted">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      </Panel>
    </div>
  )
}
