import React, { useState } from 'react'
import { CheckCircle2, FileCheck2, FlaskConical, Plus, ShieldAlert, Trash2, X } from 'lucide-react'
import type { ClaimStatus, ClaimType, LabRecord, Lang, ReproductionOutcome, ReproductionReport, StructuredClaim } from '../types'
import {
  CLAIM_STATUS_LABEL,
  CLAIM_TYPE_LABEL,
  formatDateTime,
  REPRODUCTION_OUTCOME_LABEL,
  shortHash,
  stageName,
  t,
} from '../i18n'
import { Badge, HashChip, Modal, Panel, statusTone } from './ui'

const CLAIM_TYPES: ClaimType[] = ['descriptive', 'predictive', 'causal', 'novelty', 'methodological']
const CLAIM_STATUSES: ClaimStatus[] = ['supported', 'qualified', 'contradicted', 'insufficient']
const REPRO_OUTCOMES: ReproductionOutcome[] = ['reproduced', 'partially_reproduced', 'failed', 'contradictory']

function recordShortLabel(rec: LabRecord, lang: Lang): string {
  const kind =
    rec.kind === 'artifact'
      ? rec.payload?.artifact_kind?.replace(/_/g, ' ') ?? 'artifact'
      : rec.kind === 'run'
        ? rec.payload?.result?.method?.id ?? t(lang, '분석 실행', 'run')
        : rec.kind === 'reproduction_report'
          ? t(lang, '재현 보고서', 'reproduction')
          : rec.kind
  return `r${rec.revision} · ${kind}`
}

export function ClaimEvidenceTable({
  claims,
  allRecords,
  lang,
  onSelectRecord,
}: {
  claims: StructuredClaim[]
  allRecords: LabRecord[]
  lang: Lang
  onSelectRecord: (id: string) => void
}) {
  if (claims.length === 0) return null
  const byId = new Map(allRecords.map((r) => [r.id, r]))

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {t(lang, `주장-근거 추적 검토표 (${claims.length})`, `Claim-Evidence Review Table (${claims.length})`)}
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {t(
              lang,
              '모든 주장은 지지 근거 및 반박 근거 기록에 직접 연결되며, 기록 칩을 클릭해 원문과 SHA-256을 검증할 수 있습니다.',
              'Every claim maps directly to supporting and counter-evidence records. Click any record chip to inspect its immutable payload.',
            )}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
            <tr>
              <th className="px-4 py-2.5">{t(lang, '주장 (Claim)', 'Claim')}</th>
              <th className="px-3 py-2.5">{t(lang, '유형', 'Type')}</th>
              <th className="px-3 py-2.5">{t(lang, '지지 근거', 'Supporting')}</th>
              <th className="px-3 py-2.5">{t(lang, '반박 · 상반 근거', 'Counter-Evidence')}</th>
              <th className="px-3 py-2.5">{t(lang, '근거 상태', 'Coverage')}</th>
              <th className="px-4 py-2.5">{t(lang, '한계 및 조건', 'Limitations')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {claims.map((claim) => {
              const supportIds = claim.evidence_ids ?? []
              const counterIds = claim.counter_evidence_ids ?? []
              return (
                <tr key={claim.id} className="align-top hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="max-w-xs px-4 py-3">
                    <div className="font-mono text-[10px] text-slate-400">{claim.id}</div>
                    <p className="mt-0.5 font-medium leading-5 text-slate-900 dark:text-slate-100">{claim.text}</p>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <Badge tone={claim.claim_type === 'causal' || claim.claim_type === 'novelty' ? 'attention' : 'info'}>
                      {CLAIM_TYPE_LABEL[claim.claim_type]?.[lang] ?? claim.claim_type}
                    </Badge>
                  </td>
                  <td className="px-3 py-3">
                    {supportIds.length === 0 ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {supportIds.map((eid) => {
                          const rec = byId.get(eid)
                          return (
                            <button
                              key={eid}
                              type="button"
                              onClick={() => onSelectRecord(eid)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                            >
                              <FileCheck2 className="h-3 w-3 shrink-0" />
                              <span>{rec ? recordShortLabel(rec, lang) : shortHash(eid, 8)}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {counterIds.length === 0 ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {counterIds.map((cid) => {
                          const rec = byId.get(cid)
                          return (
                            <button
                              key={cid}
                              type="button"
                              onClick={() => onSelectRecord(cid)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50/80 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-800 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              <ShieldAlert className="h-3 w-3 shrink-0" />
                              <span>{rec ? recordShortLabel(rec, lang) : shortHash(cid, 8)}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <Badge tone={statusTone(claim.status)}>
                      {CLAIM_STATUS_LABEL[claim.status]?.[lang] ?? claim.status}
                    </Badge>
                  </td>
                  <td className="max-w-xs px-4 py-3 text-slate-600 dark:text-slate-300">
                    {claim.limitations || '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function StructuredClaimsEditor({
  claims,
  records,
  lang,
  onChange,
}: {
  claims: StructuredClaim[]
  records: LabRecord[]
  lang: Lang
  onChange: (next: StructuredClaim[]) => void
}) {
  const selectableRecords = records.filter((r) =>
    ['artifact', 'run', 'reproduction_report', 'gate_decision'].includes(r.kind),
  )

  const addClaim = () => {
    const nextIdx = claims.length + 1
    onChange([
      ...claims,
      {
        id: `claim-${nextIdx}`,
        text: '',
        claim_type: 'descriptive',
        evidence_ids: [],
        counter_evidence_ids: [],
        status: 'supported',
        limitations: '',
      },
    ])
  }

  const updateClaim = (index: number, patch: Partial<StructuredClaim>) => {
    onChange(claims.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  }

  const removeClaim = (index: number) => {
    onChange(claims.filter((_, i) => i !== index))
  }

  const addRefId = (index: number, field: 'evidence_ids' | 'counter_evidence_ids', recId: string) => {
    if (!recId) return
    const current = claims[index][field]
    if (current.includes(recId)) return
    updateClaim(index, { [field]: [...current, recId] })
  }

  const removeRefId = (index: number, field: 'evidence_ids' | 'counter_evidence_ids', recId: string) => {
    updateClaim(index, { [field]: claims[index][field].filter((id) => id !== recId) })
  }

  const byId = new Map(selectableRecords.map((r) => [r.id, r]))

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {t(lang, '구조화 다중 주장 목록 (선택)', 'Structured Multi-Claim Entries (Optional)')}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {t(
              lang,
              '개별 주장의 유형, 지지/반박 기록 ID, 한계를 구조화해 기록할 수 있습니다. 비워두면 기본 단일 주장 형식으로 제출됩니다.',
              'Attach typed claims linked to existing project record IDs. Leave empty to submit using the standard single-claim fields.',
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={addClaim}
          className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t(lang, '주장 추가', 'Add Claim')}</span>
        </button>
      </div>

      {claims.length > 0 && (
        <div className="space-y-3">
          {claims.map((claim, idx) => (
            <div
              key={`${claim.id}-${idx}`}
              className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-700/80 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-slate-500">#{idx + 1} · {claim.id}</span>
                <button
                  type="button"
                  onClick={() => removeClaim(idx)}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{t(lang, '삭제', 'Remove')}</span>
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t(lang, '주장 내용', 'Claim Text')}
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={claim.text}
                    onChange={(e) => updateClaim(idx, { text: e.target.value })}
                    placeholder={t(lang, '구체적이고 검증 가능한 주장을 작성하세요…', 'Write a specific, traceable claim…')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t(lang, '주장 유형', 'Claim Type')}
                  </label>
                  <select
                    value={claim.claim_type}
                    onChange={(e) => updateClaim(idx, { claim_type: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {CLAIM_TYPES.map((ct) => (
                      <option key={ct} value={ct}>
                        {CLAIM_TYPE_LABEL[ct][lang]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t(lang, '근거 상태', 'Coverage Status')}
                  </label>
                  <select
                    value={claim.status}
                    onChange={(e) => updateClaim(idx, { status: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {CLAIM_STATUSES.map((cs) => (
                      <option key={cs} value={cs}>
                        {CLAIM_STATUS_LABEL[cs][lang]}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Supporting Evidence Record Selector */}
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t(lang, '지지 근거 기록 추가', 'Link Supporting Evidence')}
                  </label>
                  <select
                    value=""
                    onChange={(e) => addRefId(idx, 'evidence_ids', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">{t(lang, '-- 기록 선택 --', '-- Select project record --')}</option>
                    {selectableRecords.map((rec) => (
                      <option key={rec.id} value={rec.id}>
                        {recordShortLabel(rec, lang)} ({rec.payload?.stage ? stageName(rec.payload.stage, lang) : rec.kind})
                      </option>
                    ))}
                  </select>
                  {claim.evidence_ids.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {claim.evidence_ids.map((eid) => {
                        const rec = byId.get(eid)
                        return (
                          <span
                            key={eid}
                            className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                          >
                            <span>{rec ? recordShortLabel(rec, lang) : shortHash(eid, 8)}</span>
                            <button
                              type="button"
                              onClick={() => removeRefId(idx, 'evidence_ids', eid)}
                              aria-label="Remove supporting evidence"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Counter Evidence Record Selector */}
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t(lang, '반박·상반 근거 기록 추가', 'Link Counter-Evidence')}
                  </label>
                  <select
                    value=""
                    onChange={(e) => addRefId(idx, 'counter_evidence_ids', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">{t(lang, '-- 기록 선택 --', '-- Select project record --')}</option>
                    {selectableRecords.map((rec) => (
                      <option key={rec.id} value={rec.id}>
                        {recordShortLabel(rec, lang)} ({rec.payload?.stage ? stageName(rec.payload.stage, lang) : rec.kind})
                      </option>
                    ))}
                  </select>
                  {claim.counter_evidence_ids.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {claim.counter_evidence_ids.map((cid) => {
                        const rec = byId.get(cid)
                        return (
                          <span
                            key={cid}
                            className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                          >
                            <span>{rec ? recordShortLabel(rec, lang) : shortHash(cid, 8)}</span>
                            <button
                              type="button"
                              onClick={() => removeRefId(idx, 'counter_evidence_ids', cid)}
                              aria-label="Remove counter evidence"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t(lang, '해당 주장의 한계 및 교란 요인', 'Claim Limitations & Confounders')}
                  </label>
                  <input
                    value={claim.limitations}
                    onChange={(e) => updateClaim(idx, { limitations: e.target.value })}
                    placeholder={t(lang, '적용 범위와 불확실성을 명시하세요…', 'State uncertainty, scope limits and confounders…')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function IndependentReproductionCard({
  reproductions,
  evidenceLevel,
  isSynthetic,
  defaultMethodSha,
  defaultDatasetSha,
  actor,
  lang,
  busy,
  onSelectRecord,
  onSubmitReport,
}: {
  reproductions: ReproductionReport[]
  evidenceLevel: string
  isSynthetic: boolean
  defaultMethodSha: string
  defaultDatasetSha: string
  actor: string
  lang: Lang
  busy: boolean
  onSelectRecord: (id: string) => void
  onSubmitReport: (input: {
    reproducer: string
    method_sha256: string
    dataset_sha256: string
    outcome: ReproductionOutcome
    metrics: Record<string, number>
    notes: string
    independent_data: boolean
  }) => Promise<boolean>
}) {
  const [modalOpen, setModalOpen] = useState(false)
  const [reproducer, setReproducer] = useState(actor)
  const [methodSha, setMethodSha] = useState(defaultMethodSha)
  const [datasetSha, setDatasetSha] = useState(defaultDatasetSha)
  const [outcome, setOutcome] = useState<ReproductionOutcome>('reproduced')
  const [independentData, setIndependentData] = useState(true)
  const [metricsText, setMetricsText] = useState('')
  const [notes, setNotes] = useState('')
  const [formErr, setFormErr] = useState<string | null>(null)

  const openModal = () => {
    setReproducer(actor)
    setMethodSha(defaultMethodSha)
    setDatasetSha(defaultDatasetSha)
    setFormErr(null)
    setModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormErr(null)
    let parsedMetrics: Record<string, number> = {}
    if (metricsText.trim()) {
      try {
        const raw = JSON.parse(metricsText)
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          setFormErr(t(lang, '지표(Metrics)는 JSON 객체 형식이어야 합니다. 예: {"mae": 1.24}', 'Metrics must be a JSON object, e.g. {"mae": 1.24}'))
          return
        }
        parsedMetrics = raw
      } catch {
        setFormErr(t(lang, '지표 JSON 형식을 확인해 주세요.', 'Invalid JSON syntax in metrics field.'))
        return
      }
    }
    const ok = await onSubmitReport({
      reproducer: reproducer.trim(),
      method_sha256: methodSha.trim(),
      dataset_sha256: datasetSha.trim(),
      outcome,
      metrics: parsedMetrics,
      notes: notes.trim(),
      independent_data: independentData,
    })
    if (ok) {
      setModalOpen(false)
      setNotes('')
      setMetricsText('')
    }
  }

  return (
    <>
      <Panel
        title={
          <span className="flex items-center gap-1.5 text-teal-800 dark:text-teal-300">
            <FlaskConical className="h-4 w-4" />
            <span>{t(lang, '독립 재현 보고서 (L3 검증)', 'Independent Reproduction (L3)')}</span>
          </span>
        }
        subtitle={
          isSynthetic
            ? t(
                lang,
                '합성 검산 워크플로우는 L3 실증 재현 등급으로 승격될 수 없습니다.',
                'Synthetic demo workflows cannot advance to L3 empirical reproduction.',
              )
            : t(
                lang,
                '독립 데이터 기반 재현 성공 보고서가 기록되면 근거 등급이 L3(재현됨)로 승격됩니다.',
                'Recording a reproduced report on independent data advances an accepted empirical study to L3.',
              )
        }
        action={
          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t(lang, '재현 보고서 기록', 'Record Report')}</span>
          </button>
        }
      >
        {reproductions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
            {evidenceLevel === 'L3'
              ? t(lang, '독립 재현(L3)이 확인되었습니다.', 'Independent reproduction (L3) confirmed.')
              : t(
                  lang,
                  '아직 기록된 독립 재현 보고서가 없습니다. 독립 데이터셋이나 별도 환경에서 결과를 검증한 뒤 보고서를 기록하세요.',
                  'No independent reproduction reports recorded yet. Record verified independent replication attempts here.',
                )}
          </div>
        ) : (
          <ul className="space-y-2.5">
            {reproductions.map((rep) => (
              <li
                key={rep.id}
                onClick={() => onSelectRecord(rep.id)}
                className="cursor-pointer rounded-lg border border-teal-200/80 bg-teal-50/40 p-3 text-xs transition hover:border-teal-400 dark:border-teal-900/60 dark:bg-teal-950/20"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={statusTone(rep.outcome)}>
                      {REPRODUCTION_OUTCOME_LABEL[rep.outcome]?.[lang] ?? rep.outcome}
                    </Badge>
                    <Badge tone={rep.independent_data ? 'verified' : 'attention'}>
                      {rep.independent_data
                        ? t(lang, '독립 데이터', 'Independent Data')
                        : t(lang, '동일 데이터', 'Same Data')}
                    </Badge>
                  </div>
                  {rep.created_at && (
                    <span className="font-mono text-[10px] text-slate-400">
                      {formatDateTime(rep.created_at, lang)}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                  {t(lang, '수행자', 'Reproducer')}: {rep.reproducer}
                </div>
                {rep.notes && (
                  <p className="mt-1 line-clamp-2 leading-5 text-slate-600 dark:text-slate-300">{rep.notes}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {rep.method_sha256 && <HashChip hash={rep.method_sha256} label="METHOD" />}
                  {rep.dataset_sha256 && <HashChip hash={rep.dataset_sha256} label="DATA" />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t(lang, '독립 재현 보고서 기록', 'Record Independent Reproduction Report')}
        subtitle={t(
          lang,
          '성공뿐 아니라 부분 재현·실패·상반 결과도 불변 저널에 동일하게 기록합니다.',
          'Record reproduced, partially reproduced, failed or contradictory attempts transparently in the immutable journal.',
        )}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {formErr && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {formErr}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '재현 수행자 (Reproducer)', 'Reproducer')}
              </label>
              <input
                required
                value={reproducer}
                onChange={(e) => setReproducer(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '재현 결과 판정 (Outcome)', 'Reproduction Outcome')}
              </label>
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as ReproductionOutcome)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                {REPRO_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {REPRODUCTION_OUTCOME_LABEL[o][lang]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '방법 SHA-256', 'Method SHA-256')}
              </label>
              <input
                required
                value={methodSha}
                onChange={(e) => setMethodSha(e.target.value)}
                placeholder="sha256…"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '데이터셋 SHA-256', 'Dataset SHA-256')}
              </label>
              <input
                required
                value={datasetSha}
                onChange={(e) => setDatasetSha(e.target.value)}
                placeholder="sha256…"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
            <input
              type="checkbox"
              checked={independentData}
              onChange={(e) => setIndependentData(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>
              {t(
                lang,
                '독립적인 외부/보류 데이터셋에서 재현을 수행했습니다 (L3 등급 승격 요건)',
                'Performed on an independent held-out or external dataset (required for L3)',
              )}
            </span>
          </label>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '측정 지표 JSON (선택)', 'Observed Metrics JSON (Optional)')}
            </label>
            <input
              value={metricsText}
              onChange={(e) => setMetricsText(e.target.value)}
              placeholder='{"monthly_median_mae": 1.12, "pooled_median_mae": 1.48}'
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '재현 소견 및 환경 메모 (필수)', 'Reproduction Notes & Environment (Required)')}
            </label>
            <textarea
              required
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t(
                lang,
                '실행 환경, 데이터 분할 차이, 편차 및 한계점을 구체적으로 기록하세요…',
                'Document execution environment, split differences, discrepancies and limitations…',
              )}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
            >
              {t(lang, '취소', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{busy ? t(lang, '기록 중…', 'Recording…') : t(lang, '재현 보고서 저장', 'Save Reproduction Report')}</span>
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}
