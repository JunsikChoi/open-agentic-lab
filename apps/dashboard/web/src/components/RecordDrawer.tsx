import { useEffect, useRef } from 'react'
import { AlertCircle, Bot, FileCheck2, Link2, ShieldAlert, X } from 'lucide-react'
import type { LabRecord, Lang } from '../types'
import {
  fieldName,
  formatDateTime,
  OUTCOMES_LABEL,
  REPRODUCTION_OUTCOME_LABEL,
  roleName,
  STANDINGS_LABEL,
  stageName,
  statusName,
  t,
} from '../i18n'
import { AnalysisMetricsChart } from './Charts'
import { Badge, HashChip, statusTone } from './ui'

export function RecordDrawer({
  record,
  allRecords,
  lang,
  onClose,
  onSelectRecord,
}: {
  record: LabRecord | null
  allRecords: LabRecord[]
  lang: Lang
  onClose: () => void
  onSelectRecord: (id: string) => void
}) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!record) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [record])

  if (!record) return null

  const payload = record.payload
  const byId = new Map(allRecords.map((r) => [r.id, r]))
  const refs: { id: string; rel: string }[] = []
  for (const r of payload.depends_on ?? []) {
    if (r?.id && byId.has(r.id)) refs.push({ id: r.id, rel: 'depends_on' })
  }
  for (const r of payload.inputs ?? []) {
    if (r?.id && byId.has(r.id)) refs.push({ id: r.id, rel: 'input' })
  }
  for (const key of ['artifact', 'draft', 'supersedes', 'claim_basis', 'analysis', 'development_run'] as const) {
    if (payload[key]?.id && byId.has(payload[key].id)) {
      refs.push({ id: payload[key].id, rel: key })
    }
  }
  for (const key of ['retry_of', 'reservation_id'] as const) {
    if (typeof payload[key] === 'string' && byId.has(payload[key])) {
      refs.push({ id: payload[key], rel: key })
    }
  }
  if (Array.isArray(payload.content?.claims)) {
    for (const c of payload.content.claims) {
      for (const eid of c?.evidence_ids ?? []) {
        if (typeof eid === 'string' && byId.has(eid)) refs.push({ id: eid, rel: 'supports' })
      }
      for (const cid of c?.counter_evidence_ids ?? []) {
        if (typeof cid === 'string' && byId.has(cid)) refs.push({ id: cid, rel: 'contradicts' })
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <aside
        className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0f172a]"
        role="dialog"
        aria-modal="true"
        aria-label={t(lang, '변경 불가 기록 상세', 'Immutable Record Inspector')}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info">rev {record.revision}</Badge>
              <Badge tone={statusTone(record.standing)}>
                {STANDINGS_LABEL[record.standing ?? 'recorded']?.[lang] ?? record.standing}
              </Badge>
              {payload.evidence_class && (
                <Badge tone={statusTone(payload.evidence_class)}>{payload.evidence_class}</Badge>
              )}
            </div>
            <h2 className="mt-2 text-base font-bold text-slate-900 dark:text-slate-100">
              {record.kind === 'artifact'
                ? payload.artifact_kind?.replace(/_/g, ' ')
                : record.kind === 'gate_decision'
                  ? `${payload.gate} · ${statusName(payload.decision, lang)}`
                  : record.kind === 'provider_run' || record.kind === 'provider_reservation'
                    ? `${roleName(payload.role, lang)} · ${statusName(payload.status, lang)}`
                    : record.kind === 'reproduction_report'
                      ? `${t(lang, '독립 재현 보고서', 'Independent Reproduction Report')} · ${
                          REPRODUCTION_OUTCOME_LABEL[payload.outcome]?.[lang] ?? payload.outcome ?? ''
                        }`
                      : record.kind === 'reserved_evaluation'
                        ? `${
                            payload.result?.method?.id === 'oal.variable_stars.phase_template'
                              ? t(lang, '예비 표본 보류 평가', 'Reserved-Sample Evaluation')
                              : t(lang, '예비 유역 보류 평가', 'Reserved-Basin Evaluation')
                          } · ${statusName(payload.status ?? 'recorded', lang)}`
                        : record.kind}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{formatDateTime(record.created_at, lang)}</span>
              {payload.actor && <span>· {payload.actor}</span>}
              {payload.stage && <span>· {stageName(payload.stage, lang)}</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Identity & Integrity */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <HashChip hash={record.id} label="ID" />
            <HashChip hash={record.sha256} label="SHA-256" />
          </div>

          {/* Rationale / Reason */}
          {(payload.rationale || payload.reason) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-5 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {t(lang, '사유 / 검토 의견', 'Rationale / Reason')}
              </div>
              {payload.rationale || payload.reason}
            </div>
          )}

          {/* Validation outcome */}
          {record.kind === 'gate_decision' && payload.outcome && payload.outcome !== 'not_evaluated' && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/30">
              <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                {t(lang, '검증 과학적 결과', 'Validation Outcome')}
              </span>
              <div className="flex items-center gap-2">
                <Badge tone="neutral">{payload.outcome_scope}</Badge>
                <Badge tone={statusTone(payload.outcome)}>
                  {OUTCOMES_LABEL[payload.outcome]?.[lang] ?? payload.outcome}
                </Badge>
              </div>
            </div>
          )}

          {/* Provider run / suggestion */}
          {(record.kind === 'provider_run' || record.kind === 'provider_reservation') && (
            <div className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/50 p-4 dark:border-violet-900/70 dark:bg-violet-950/25">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-800 dark:text-violet-300">
                  <Bot className="h-4 w-4" />
                  <span>{t(lang, '검증 전 모델 제안 (근거 아님)', 'Unverified Model Suggestion (Not Evidence)')}</span>
                </span>
                <span className="font-mono text-[11px] text-violet-700 dark:text-violet-300">
                  {payload.provider} · {payload.model}
                </span>
              </div>
              {payload.status === 'succeeded' && payload.output?.suggestion && (
                <p className="rounded-lg border border-violet-200/80 bg-white p-3 text-xs leading-6 text-slate-800 dark:border-violet-800/60 dark:bg-slate-900 dark:text-slate-200">
                  {payload.output.suggestion}
                </p>
              )}
              {payload.status === 'stale' && (
                <p className="flex items-center gap-1.5 text-xs text-rose-700 dark:text-rose-300">
                  <ShieldAlert className="h-4 w-4" />
                  <span>
                    {t(
                      lang,
                      '호출 도중 프로젝트 리비전이 변경되어 응답이 폐기되었습니다.',
                      'Project revision changed while running; returned text was discarded.',
                    )}
                  </span>
                </p>
              )}
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded border border-violet-200/60 bg-white/70 p-2 dark:border-violet-900/60 dark:bg-slate-900/50">
                  <dt className="text-[10px] text-slate-500">{t(lang, '입력 토큰', 'Input Tokens')}</dt>
                  <dd className="font-mono font-semibold">{payload.input_tokens ?? t(lang, '미확인', 'Unknown')}</dd>
                </div>
                <div className="rounded border border-violet-200/60 bg-white/70 p-2 dark:border-violet-900/60 dark:bg-slate-900/50">
                  <dt className="text-[10px] text-slate-500">{t(lang, '출력 토큰', 'Output Tokens')}</dt>
                  <dd className="font-mono font-semibold">{payload.output_tokens ?? t(lang, '미확인', 'Unknown')}</dd>
                </div>
                <div className="rounded border border-violet-200/60 bg-white/70 p-2 dark:border-violet-900/60 dark:bg-slate-900/50">
                  <dt className="text-[10px] text-slate-500">{t(lang, '소요 시간', 'Duration')}</dt>
                  <dd className="font-mono font-semibold">
                    {payload.duration_ms != null ? `${payload.duration_ms} ms` : t(lang, '미확인', 'Unknown')}
                  </dd>
                </div>
                <div className="rounded border border-violet-200/60 bg-white/70 p-2 dark:border-violet-900/60 dark:bg-slate-900/50">
                  <dt className="text-[10px] text-slate-500">{t(lang, '실제 비용', 'Actual Fee')}</dt>
                  <dd className="font-mono font-semibold">
                    {payload.actual_cost_usd != null ? `USD ${payload.actual_cost_usd}` : t(lang, '미확인', 'Unknown')}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {/* Analysis Run / Reserved Evaluation Metrics & Charts */}
          {(record.kind === 'run' || record.kind === 'reserved_evaluation') && payload.result && (
            <AnalysisMetricsChart result={payload.result} evidenceClass={payload.evidence_class} lang={lang} />
          )}

          {/* Independent Reproduction Report Details */}
          {record.kind === 'reproduction_report' && (
            <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4 dark:border-teal-900/70 dark:bg-teal-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-teal-900 dark:text-teal-200">
                  {t(lang, '독립 재현 결과', 'Independent Reproduction Outcome')}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={statusTone(payload.outcome)}>
                    {REPRODUCTION_OUTCOME_LABEL[payload.outcome]?.[lang] ?? payload.outcome}
                  </Badge>
                  <Badge tone={payload.independent_data ? 'verified' : 'attention'}>
                    {payload.independent_data
                      ? t(lang, '독립 데이터 사용', 'Independent Data')
                      : t(lang, '동일 데이터 재실행', 'Same Dataset')}
                  </Badge>
                </div>
              </div>
              <dl className="grid gap-2 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-slate-500">
                    {t(lang, '재현 수행자', 'Reproducer')}
                  </dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {payload.reproducer ?? '—'}
                  </dd>
                </div>
                {payload.method_sha256 && (
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-slate-500">Method SHA-256</dt>
                    <dd className="mt-0.5">
                      <HashChip hash={payload.method_sha256} />
                    </dd>
                  </div>
                )}
                {payload.dataset_sha256 && (
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-slate-500">Dataset SHA-256</dt>
                    <dd className="mt-0.5">
                      <HashChip hash={payload.dataset_sha256} />
                    </dd>
                  </div>
                )}
              </dl>
              {payload.notes && (
                <p className="rounded-lg border border-teal-200/70 bg-white/80 p-3 text-xs leading-5 text-slate-700 dark:border-teal-900/60 dark:bg-slate-900/60 dark:text-slate-200">
                  {payload.notes}
                </p>
              )}
              {payload.metrics && Object.keys(payload.metrics).length > 0 && (
                <div className="rounded-lg border border-teal-200/70 bg-white/80 p-3 font-mono text-[11px] dark:border-teal-900/60 dark:bg-slate-900/60">
                  {Object.entries(payload.metrics).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between py-0.5">
                      <span className="text-slate-500">{k}</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{String(v)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Error Display */}
          {payload.status === 'failed' && (payload.error || payload.error_code) && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">{t(lang, '실행 오류', 'Execution Error')}</div>
                <div className="mt-0.5 font-mono">{payload.error || payload.error_code}</div>
              </div>
            </div>
          )}

          {/* Submitted Artifact Content */}
          {record.kind === 'artifact' && payload.content && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <FileCheck2 className="h-4 w-4 text-blue-500" />
                <span>{t(lang, '제출된 구조화 산출물', 'Submitted Structured Content')}</span>
              </div>
              <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {Object.entries(payload.content).map(([k, v]) => (
                  <div key={k} className="grid grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-[180px_1fr]">
                    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{fieldName(k, lang)}</dt>
                    <dd className="break-words whitespace-pre-wrap text-xs text-slate-900 dark:text-slate-100">
                      {typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {/* Referenced Records */}
          {refs.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Link2 className="h-4 w-4 text-slate-400" />
                <span>{t(lang, '참조 기록 (다이제스트 검증됨)', 'Verified Referenced Records')}</span>
              </div>
              <div className="space-y-1.5">
                {refs.map((ref, idx) => {
                  const target = byId.get(ref.id)
                  if (!target) return null
                  return (
                    <button
                      key={`${ref.id}-${idx}`}
                      type="button"
                      onClick={() => onSelectRecord(target.id)}
                      className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs transition hover:border-blue-400 hover:bg-blue-50/40 dark:border-slate-800 dark:hover:border-blue-500/60 dark:hover:bg-blue-950/30"
                    >
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        rev {target.revision} · {target.kind} ({target.payload.stage ?? target.payload.gate ?? 'record'})
                      </span>
                      <Badge tone="neutral">{ref.rel}</Badge>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Raw JSON */}
          <details className="rounded-xl border border-slate-200 dark:border-slate-800">
            <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t(lang, '저장된 정규 JSON 원문 보기', 'Inspect Canonical JSON Payload')}
            </summary>
            <pre className="max-h-72 overflow-auto border-t border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-5 text-slate-100 dark:border-slate-800">
              {JSON.stringify(payload, null, 2)}
            </pre>
          </details>
        </div>
      </aside>
    </div>
  )
}
