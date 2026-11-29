import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  FlaskConical,
  Lock,
  Play,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react'
import type {
  ClaimStatus,
  ClaimType,
  LabRecord,
  Lang,
  ReproductionOutcome,
  ReproductionReport,
  ReservedEvaluation,
  ReservedEvaluationAction,
  StructuredClaim,
} from '../types'
import {
  CLAIM_STATUS_LABEL,
  CLAIM_TYPE_LABEL,
  formatDateTime,
  REPRODUCTION_OUTCOME_LABEL,
  shortHash,
  STANDINGS_LABEL,
  stageName,
  statusName,
  t,
} from '../i18n'
import { Badge, HashChip, Modal, Panel, statusTone } from './ui'

const CLAIM_TYPES: ClaimType[] = ['descriptive', 'predictive', 'causal', 'novelty', 'methodological']
const CLAIM_STATUSES: ClaimStatus[] = ['supported', 'qualified', 'contradicted', 'insufficient']
const REPRO_OUTCOMES: ReproductionOutcome[] = ['reproduced', 'partially_reproduced', 'failed', 'contradictory']
const EVIDENCE_ARTIFACT_STAGES = new Set(['literature', 'hypothesis', 'data', 'analysis', 'validation'])
const SHA256_RE = /^[0-9a-f]{64}$/

export function isEvidenceEligibleRecord(rec: LabRecord): boolean {
  if (rec.kind === 'artifact') {
    return EVIDENCE_ARTIFACT_STAGES.has(String(rec.payload?.stage ?? ''))
  }
  if (rec.kind === 'run') {
    return rec.payload?.status === 'succeeded'
  }
  if (rec.kind === 'reproduction_report') {
    return true
  }
  if (rec.kind === 'reserved_evaluation') {
    return rec.payload?.status === 'succeeded'
  }
  return false
}

export function validateStructuredClaims(claims: StructuredClaim[], lang: Lang): string | null {
  const seenIds = new Set<string>()
  for (let i = 0; i < claims.length; i++) {
    const c = claims[i]
    const id = (c.id ?? '').trim()
    if (!id) {
      return t(lang, `주장 #${i + 1}의 ID가 비어 있습니다.`, `Claim #${i + 1} is missing an ID.`)
    }
    if (seenIds.has(id)) {
      return t(lang, `중복된 주장 ID가 있습니다: ${id}`, `Duplicate claim ID: ${id}`)
    }
    seenIds.add(id)
    if (!c.text.trim()) {
      return t(lang, `주장 ${id}의 내용을 입력해야 합니다.`, `Claim ${id} requires non-empty text.`)
    }
    if (!(c.limitations ?? '').trim()) {
      return t(
        lang,
        `주장 ${id}의 한계 및 교란 요인(Limitations)은 필수 입력 항목입니다.`,
        `Claim ${id} requires non-empty limitations.`,
      )
    }
    if ((c.status === 'supported' || c.status === 'qualified') && c.evidence_ids.length === 0) {
      return t(
        lang,
        `주장 ${id}의 상태가 '${CLAIM_STATUS_LABEL[c.status]?.ko ?? c.status}'이면 최소 1개의 지지 근거 기록을 연결해야 합니다.`,
        `Claim ${id} has status "${c.status}" and must link at least one supporting evidence record.`,
      )
    }
    if (c.status === 'contradicted' && c.counter_evidence_ids.length === 0) {
      return t(
        lang,
        `주장 ${id}의 상태가 '반박 근거 존재'이면 최소 1개의 반박·상반 근거 기록을 연결해야 합니다.`,
        `Claim ${id} is contradicted and must link at least one counter-evidence record.`,
      )
    }
  }
  return null
}

function nextUniqueClaimId(claims: StructuredClaim[]): string {
  const existing = new Set(claims.map((c) => c.id))
  let maxNum = 0
  for (const c of claims) {
    const m = /^claim-(\d+)$/.exec(c.id)
    if (m) {
      const n = Number.parseInt(m[1], 10)
      if (Number.isFinite(n) && n > maxNum) maxNum = n
    }
  }
  let candidate = maxNum + 1
  while (existing.has(`claim-${candidate}`)) {
    candidate += 1
  }
  return `claim-${candidate}`
}

function recordShortLabel(rec: LabRecord, lang: Lang): string {
  const kind =
    rec.kind === 'artifact'
      ? rec.payload?.artifact_kind?.replace(/_/g, ' ') ?? 'artifact'
      : rec.kind === 'run'
        ? rec.payload?.result?.method?.id ?? t(lang, '분석 실행', 'run')
        : rec.kind === 'reproduction_report'
          ? t(lang, '재현 보고서', 'reproduction')
          : rec.kind === 'reserved_evaluation'
            ? rec.payload?.result?.method?.id === 'oal.variable_stars.phase_template'
              ? t(lang, '예비 표본 평가', 'reserved eval')
              : t(lang, '예비 유역 평가', 'reserved eval')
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
  const notSpecified = t(lang, '미지정', 'Not specified')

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
              const hasType = Boolean(claim.claim_type)
              const hasStatus = Boolean(claim.status)
              return (
                <tr key={claim.id} className="align-top hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="max-w-xs px-4 py-3">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                      <span>{claim.id}</span>
                      {claim.source === 'legacy_claim' && (
                        <span className="rounded bg-slate-100 px-1 py-0.2 text-[9px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          legacy
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-medium leading-5 text-slate-900 dark:text-slate-100">{claim.text}</p>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {hasType && claim.claim_type ? (
                      <Badge tone={claim.claim_type === 'causal' || claim.claim_type === 'novelty' ? 'attention' : 'info'}>
                        {CLAIM_TYPE_LABEL[claim.claim_type]?.[lang] ?? claim.claim_type}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">{notSpecified}</Badge>
                    )}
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
                    {hasStatus && claim.status ? (
                      <Badge tone={statusTone(claim.status)}>
                        {CLAIM_STATUS_LABEL[claim.status]?.[lang] ?? claim.status}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">{notSpecified}</Badge>
                    )}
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
  const selectableRecords = records.filter(isEvidenceEligibleRecord)

  const addClaim = () => {
    const newId = nextUniqueClaimId(claims)
    onChange([
      ...claims,
      {
        id: newId,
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
              '문헌–검증 단계 문서, 성공한 분석·예비 평가, 재현 보고서만 근거로 인용할 수 있습니다. 비워두면 기본 단일 주장 형식으로 제출됩니다.',
              'Only literature–validation documents, succeeded runs/reserved evaluations, and reproduction reports may be cited as evidence. Leave empty to submit the standard single-claim format.',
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
          {claims.map((claim, idx) => {
            const needsSupport = (claim.status === 'supported' || claim.status === 'qualified') && claim.evidence_ids.length === 0
            const needsCounter = claim.status === 'contradicted' && claim.counter_evidence_ids.length === 0
            return (
              <div
                key={claim.id}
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
                      {t(lang, '주장 내용 (필수)', 'Claim Text (Required)')}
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
                      value={claim.claim_type ?? 'descriptive'}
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
                      value={claim.status ?? 'supported'}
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
                      {(claim.status === 'supported' || claim.status === 'qualified') && (
                        <span className="ml-1 text-amber-600 dark:text-amber-400">
                          ({t(lang, '1건 이상 필수', '≥1 required')})
                        </span>
                      )}
                    </label>
                    <select
                      aria-label={t(lang, `${claim.id} 지지 근거 선택`, `Select supporting evidence for ${claim.id}`)}
                      value=""
                      onChange={(e) => addRefId(idx, 'evidence_ids', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">{t(lang, '-- 근거 기록 선택 --', '-- Select evidence record --')}</option>
                      {selectableRecords.map((rec) => (
                        <option key={rec.id} value={rec.id}>
                          {recordShortLabel(rec, lang)} ({rec.payload?.stage ? stageName(rec.payload.stage, lang) : rec.kind})
                        </option>
                      ))}
                    </select>
                    {needsSupport && (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                        {t(lang, '지지 근거 기록을 1건 이상 연결하세요.', 'Link at least one supporting evidence record.')}
                      </p>
                    )}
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
                      {claim.status === 'contradicted' && (
                        <span className="ml-1 text-rose-600 dark:text-rose-400">
                          ({t(lang, '1건 이상 필수', '≥1 required')})
                        </span>
                      )}
                    </label>
                    <select
                      aria-label={t(lang, `${claim.id} 반박 근거 선택`, `Select counter-evidence for ${claim.id}`)}
                      value=""
                      onChange={(e) => addRefId(idx, 'counter_evidence_ids', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">{t(lang, '-- 근거 기록 선택 --', '-- Select evidence record --')}</option>
                      {selectableRecords.map((rec) => (
                        <option key={rec.id} value={rec.id}>
                          {recordShortLabel(rec, lang)} ({rec.payload?.stage ? stageName(rec.payload.stage, lang) : rec.kind})
                        </option>
                      ))}
                    </select>
                    {needsCounter && (
                      <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                        {t(lang, '반박·상반 근거 기록을 1건 이상 연결하세요.', 'Link at least one counter-evidence record.')}
                      </p>
                    )}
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
                      {t(lang, '해당 주장의 한계 및 교란 요인 (필수)', 'Claim Limitations & Confounders (Required)')}
                    </label>
                    <input
                      required
                      value={claim.limitations ?? ''}
                      onChange={(e) => updateClaim(idx, { limitations: e.target.value })}
                      placeholder={t(lang, '적용 범위와 불확실성을 명시하세요…', 'State uncertainty, scope limits and confounders…')}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function IndependentReproductionCard({
  reproductions,
  analysisRuns,
  defaultAnalysisRunId,
  defaultDatasetSha,
  evidenceLevel,
  isSynthetic,
  actor,
  lang,
  busy,
  onSelectRecord,
  onSubmitReport,
}: {
  reproductions: ReproductionReport[]
  analysisRuns: LabRecord[]
  defaultAnalysisRunId: string
  defaultDatasetSha: string
  evidenceLevel: string
  isSynthetic: boolean
  actor: string
  lang: Lang
  busy: boolean
  onSelectRecord: (id: string) => void
  onSubmitReport: (report: {
    reproducer: string
    analysis_record_id: string
    method_sha256: string
    dataset_sha256: string
    independent_data: boolean
    outcome: ReproductionOutcome
    metrics: Record<string, number>
    notes: string
  }) => Promise<boolean>
}) {
  const [modalOpen, setModalOpen] = useState(false)
  const [analysisRecordId, setAnalysisRecordId] = useState(defaultAnalysisRunId)
  const [reproducer, setReproducer] = useState(actor)
  const [methodSha, setMethodSha] = useState('')
  const [datasetSha, setDatasetSha] = useState('')
  const [outcome, setOutcome] = useState<ReproductionOutcome>('reproduced')
  const [independentData, setIndependentData] = useState(true)
  const [metricsText, setMetricsText] = useState('')
  const [notes, setNotes] = useState('')
  const [formErr, setFormErr] = useState<string | null>(null)

  const getRunMethodSha = (run: LabRecord | undefined): string => {
    const sha = run?.payload?.result?.method?.sha256
    return typeof sha === 'string' ? sha : ''
  }

  const getRunDatasetSha = (run: LabRecord | undefined): string => {
    const sha = run?.payload?.result?.dataset_sha256
    return typeof sha === 'string' ? sha : defaultDatasetSha
  }

  const openModal = () => {
    const initialRunId = defaultAnalysisRunId || analysisRuns[0]?.id || ''
    const run = analysisRuns.find((r) => r.id === initialRunId)
    setAnalysisRecordId(initialRunId)
    setReproducer(actor)
    setMethodSha(getRunMethodSha(run))
    setDatasetSha(getRunDatasetSha(run))
    setOutcome('reproduced')
    setIndependentData(false)
    setFormErr(null)
    setModalOpen(true)
  }

  const handleRunChange = (nextRunId: string) => {
    setAnalysisRecordId(nextRunId)
    const run = analysisRuns.find((r) => r.id === nextRunId)
    setMethodSha(getRunMethodSha(run))
    if (!independentData) {
      setDatasetSha(getRunDatasetSha(run))
    }
  }

  const selectedRun = analysisRuns.find((r) => r.id === analysisRecordId)
  const selectedRunOriginalDatasetSha = selectedRun?.payload?.result?.dataset_sha256 as string | undefined

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormErr(null)

    if (!analysisRecordId.trim()) {
      setFormErr(t(lang, '재현 대상 분석 실행을 선택해야 합니다.', 'Select a succeeded analysis run to reproduce.'))
      return
    }
    const cleanMethodSha = methodSha.trim().toLowerCase()
    const cleanDatasetSha = datasetSha.trim().toLowerCase()
    if (!SHA256_RE.test(cleanMethodSha)) {
      setFormErr(t(lang, '방법 SHA-256은 64자리 소문자 16진수여야 합니다.', 'Method SHA-256 must be a 64-character lowercase hex string.'))
      return
    }
    if (!SHA256_RE.test(cleanDatasetSha)) {
      setFormErr(t(lang, '데이터셋 SHA-256은 64자리 소문자 16진수여야 합니다.', 'Dataset SHA-256 must be a 64-character lowercase hex string.'))
      return
    }
    if (independentData && selectedRunOriginalDatasetSha && cleanDatasetSha === selectedRunOriginalDatasetSha) {
      setFormErr(
        t(
          lang,
          '원본 분석과 동일한 데이터셋 SHA-256을 사용한 경우 "독립 데이터"를 선택할 수 없습니다. 동일 데이터 재실행이라면 체크를 해제하세요.',
          'independent_data cannot be true when dataset_sha256 matches the original run. Uncheck it for a same-dataset rerun or provide the independent dataset SHA-256.',
        ),
      )
      return
    }

    const parsedMetrics: Record<string, number> = {}
    if (metricsText.trim()) {
      let raw: unknown
      try {
        raw = JSON.parse(metricsText)
      } catch {
        setFormErr(t(lang, '지표 JSON 형식을 확인해 주세요.', 'Invalid JSON syntax in metrics field.'))
        return
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        setFormErr(
          t(
            lang,
            '지표(Metrics)는 JSON 객체 형식이어야 합니다. 예: {"mae": 1.24}',
            'Metrics must be a JSON object, e.g. {"mae": 1.24}',
          ),
        )
        return
      }
      const entries = Object.entries(raw as Record<string, unknown>)
      if (entries.length > 100) {
        setFormErr(t(lang, '지표는 최대 100개까지 입력할 수 있습니다.', 'Metrics may contain at most 100 entries.'))
        return
      }
      for (const [k, v] of entries) {
        if (!k.trim() || k.length > 120) {
          setFormErr(t(lang, '지표 이름은 비어 있을 수 없으며 120자 이하이어야 합니다.', 'Metric names must be non-blank and at most 120 characters.'))
          return
        }
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          setFormErr(
            t(
              lang,
              `지표 "${k}"의 값은 유한한 숫자여야 합니다 (문자열·불리언·null·NaN 불가).`,
              `Metric "${k}" must be a finite number (strings, booleans, null, and NaN are rejected).`,
            ),
          )
          return
        }
        parsedMetrics[k] = v
      }
    }

    const ok = await onSubmitReport({
      reproducer: reproducer.trim(),
      analysis_record_id: analysisRecordId.trim(),
      method_sha256: cleanMethodSha,
      dataset_sha256: cleanDatasetSha,
      independent_data: independentData,
      outcome,
      metrics: parsedMetrics,
      notes: notes.trim(),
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
            disabled={analysisRuns.length === 0}
            onClick={openModal}
            className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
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
              : analysisRuns.length === 0
                ? t(
                    lang,
                    '재현 보고서를 기록하려면 먼저 성공한 격리 분석 실행이 필요합니다.',
                    'A succeeded analysis run is required before recording a reproduction report.',
                  )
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
                className="rounded-lg border border-teal-200/80 bg-teal-50/40 p-3 text-xs transition hover:border-teal-400 dark:border-teal-900/60 dark:bg-teal-950/20"
              >
                <button
                  type="button"
                  onClick={() => onSelectRecord(rep.id)}
                  className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded"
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
                      <Badge tone={rep.current_lineage ? 'verified' : 'neutral'}>
                        {rep.current_lineage
                          ? STANDINGS_LABEL.current_lineage[lang]
                          : STANDINGS_LABEL.historical_lineage[lang]}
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
                </button>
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
            <div
              role="alert"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {formErr}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '재현 대상 분석 실행 (Analysis Run)', 'Target Analysis Run')}
            </label>
            <select
              required
              value={analysisRecordId}
              onChange={(e) => handleRunChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              {analysisRuns.map((run) => {
                const methodId = run.payload?.result?.method?.id ?? 'run'
                return (
                  <option key={run.id} value={run.id}>
                    r{run.revision} · {methodId} · {shortHash(run.id, 10)}
                    {run.id === defaultAnalysisRunId ? ` (${t(lang, '현재 승인/최신', 'current')})` : ''}
                  </option>
                )
              })}
            </select>
          </div>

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
                placeholder="64-hex sha256…"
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
                placeholder="64-hex sha256…"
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
                '독립적인 외부/보류 데이터셋에서 재현을 수행했습니다 (원본과 다른 데이터 SHA-256 필요 · L3 요건)',
                'Performed on an independent held-out or external dataset (requires distinct dataset SHA-256 · required for L3)',
              )}
            </span>
          </label>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '측정 지표 JSON (선택 · 모든 값은 숫자)', 'Observed Metrics JSON (Optional · Finite Numbers Only)')}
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

export function ReservedBasinEvaluationCard({
  action,
  evaluations,
  lang,
  busy,
  onSelectRecord,
  onRunEvaluation,
}: {
  action: ReservedEvaluationAction | null | undefined
  evaluations: ReservedEvaluation[]
  lang: Lang
  busy: boolean
  onSelectRecord: (id: string) => void
  onRunEvaluation: (reservedSha256: string | null) => Promise<void>
}) {
  const prepared = action?.prepared_reserved_sha256 ?? []
  const [selectedSha, setSelectedSha] = useState<string>(prepared[0] ?? '')
  const [confirmed, setConfirmed] = useState(false)

  useEffect(() => {
    if (prepared.length > 0 && !prepared.includes(selectedSha)) {
      setSelectedSha(prepared[0])
    } else if (prepared.length === 0) {
      setSelectedSha('')
    }
  }, [prepared, selectedSha])

  if (!action && evaluations.length === 0) return null

  const isVariableStars =
    action?.method === 'variable-stars-eval-reserved' ||
    (!action && evaluations.some((ev) => ev.method?.id === 'oal.variable_stars.phase_template'))

  const handleRun = async () => {
    if (!action?.eligible || !confirmed) return
    await onRunEvaluation(selectedSha || null)
    setConfirmed(false)
  }

  return (
    <Panel
      title={
        <span className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
          <Lock className="h-4 w-4" />
          <span>
            {isVariableStars
              ? t(lang, '예비 표본 보류(Holdout) 평가', 'Reserved-Sample Holdout Evaluation')
              : t(lang, '예비 유역 보류(Holdout) 평가', 'Reserved-Basin Holdout Evaluation')}
          </span>
        </span>
      }
      subtitle={
        action
          ? lang === 'ko'
            ? action.label_ko
            : action.label_en
          : isVariableStars
            ? t(
                lang,
                'G4 개발 표본에서 동결된 위상 템플릿 규칙을 미열람 예비 표본에 단 1회 평가합니다.',
                'Applies the frozen G4 development decision rule once against the separately prepared reserved sample.',
              )
            : t(
                lang,
                'G4 개발 표본에서 동결된 예측기를 미열람 예비 유역에 단 1회 평가합니다.',
                'Scores the frozen G4 development predictors once against the separately prepared reserved gauge.',
              )
      }
      action={
        action ? (
          <Badge tone={action.eligible ? 'verified' : 'neutral'}>{action.evidence_class}</Badge>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {action && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {lang === 'ko' ? action.label_ko : action.label_en}
                  </span>
                  <Badge tone="info">{action.method}</Badge>
                </div>
                {action.reason && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">{action.reason}</p>
                )}
              </div>
              <button
                type="button"
                disabled={
                  !action.eligible ||
                  !confirmed ||
                  busy ||
                  (prepared.length > 1 && !selectedSha)
                }
                onClick={handleRun}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-300 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
              >
                <Play className="h-3.5 w-3.5" />
                <span>
                  {busy
                    ? t(lang, '평가 실행 중…', 'Evaluating…')
                    : isVariableStars
                      ? t(lang, '예비 표본 1회 평가 실행', 'Run Single Reserved Evaluation')
                      : t(lang, '예비 유역 1회 평가 실행', 'Run Single Reserved Evaluation')}
                </span>
              </button>
            </div>

            {prepared.length > 1 && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  {isVariableStars
                    ? t(lang, '준비된 예비 표본 파일 선택 (SHA-256)', 'Select Prepared Reserved Sample (SHA-256)')
                    : t(lang, '준비된 예비 유역 파일 선택 (SHA-256)', 'Select Prepared Reserved Gauge (SHA-256)')}
                </label>
                <select
                  value={selectedSha}
                  onChange={(e) => setSelectedSha(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {prepared.map((sha) => (
                    <option key={sha} value={sha}>
                      {sha}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {prepared.length === 1 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {isVariableStars
                    ? t(lang, '준비된 예비 표본 다이제스트', 'Prepared reserved sample')
                    : t(lang, '준비된 예비 유역 다이제스트', 'Prepared reserved gauge')}
                  :
                </span>
                <HashChip hash={prepared[0]} label="SHA-256" />
              </div>
            )}

            {action.eligible && (
              <label className="flex items-start gap-2 rounded-lg border border-amber-300/80 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400"
                />
                <span>
                  {isVariableStars
                    ? t(
                        lang,
                        '승인된 G4 동결 규칙을 예비 표본 보류 데이터에 단 1회 평가함을 명시적으로 확인합니다 (성공 시 해당 프로젝트의 보류 평가는 소진됩니다).',
                        'I explicitly confirm running the frozen G4 development rule once on the reserved held-out sample (confirm_reserved_once; a succeeded run spends this project holdout).',
                      )
                    : t(
                        lang,
                        '승인된 G4 동결 예측기를 예비 유역 보류 데이터에 단 1회 평가함을 명시적으로 확인합니다 (성공 시 해당 프로젝트의 보류 평가는 소진됩니다).',
                        'I explicitly confirm running the frozen G4 development predictors once on the reserved held-out basin (confirm_reserved_once; a succeeded run spends this project holdout).',
                      )}
                </span>
              </label>
            )}
          </div>
        )}

        {evaluations.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {isVariableStars
                ? t(lang, `기록된 예비 표본 평가 (${evaluations.length})`, `Recorded Reserved Evaluations (${evaluations.length})`)
                : t(lang, `기록된 예비 유역 평가 (${evaluations.length})`, `Recorded Reserved Evaluations (${evaluations.length})`)}
            </div>
            <ul className="space-y-2.5">
              {evaluations.map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <button
                    type="button"
                    onClick={() => onSelectRecord(ev.id)}
                    className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">r{ev.revision}</span>
                        <Badge tone={statusTone(ev.status)}>{statusName(ev.status, lang)}</Badge>
                        <Badge tone={ev.current_lineage ? 'verified' : 'neutral'}>
                          {ev.current_lineage
                            ? STANDINGS_LABEL.current_lineage[lang]
                            : STANDINGS_LABEL.historical_lineage[lang]}
                        </Badge>
                        {ev.paired_days !== null && (
                          <span className="font-mono text-[11px] text-slate-500">
                            n = {ev.paired_days.toLocaleString()} {t(lang, '일', 'days')}
                          </span>
                        )}
                        {ev.paired_days === null && typeof ev.coverage?.scored_objects === 'number' && (
                          <span className="font-mono text-[11px] text-slate-500">
                            n = {ev.coverage.scored_objects} {t(lang, '천체', 'objects')}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-slate-400">
                        {formatDateTime(ev.created_at, lang)}
                      </span>
                    </div>

                    {ev.error && (
                      <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-mono text-[11px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                        {ev.error}
                      </div>
                    )}

                    {ev.metrics && Object.keys(ev.metrics).length > 0 && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {Object.entries(ev.metrics).map(([k, v]) => (
                          <div
                            key={k}
                            className="flex items-center justify-between rounded border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 font-mono dark:border-slate-800 dark:bg-slate-950/50"
                          >
                            <span className="text-[10px] text-slate-500">{k.replace(/_/g, ' ').toUpperCase()}</span>
                            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {typeof v === 'number' ? v.toFixed(4) : String(v)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {ev.lab_prior_uses.length > 0 && (
                      <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          {isVariableStars
                            ? t(
                                lang,
                                `동일 예비 표본 파일이 이 연구소의 다른 프로젝트 ${ev.lab_prior_uses.length}건에서 이미 평가되었습니다: ${ev.lab_prior_uses.map((u) => u.project_id).join(', ')}`,
                                `Disclosed lab prior uses (${ev.lab_prior_uses.length}) of this reserved sample in other projects: ${ev.lab_prior_uses.map((u) => u.project_id).join(', ')}`,
                              )
                            : t(
                                lang,
                                `동일 예비 유역 파일이 이 연구소의 다른 프로젝트 ${ev.lab_prior_uses.length}건에서 이미 평가되었습니다: ${ev.lab_prior_uses.map((u) => u.project_id).join(', ')}`,
                                `Disclosed lab prior uses (${ev.lab_prior_uses.length}) of this reserved gauge in other projects: ${ev.lab_prior_uses.map((u) => u.project_id).join(', ')}`,
                              )}
                        </span>
                      </div>
                    )}
                  </button>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <HashChip hash={ev.reserved_sha256} label="RESERVED" />
                    <HashChip hash={ev.development_run_id} label="DEV RUN" />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  )
}
