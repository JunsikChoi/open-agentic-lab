import React, { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Download,
  FileJson,
  FileText,
  GitBranch,
  GitCompare,
  History,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react'
import {
  ApiError,
  approveLocalExport,
  decideGate,
  exportLocalBundle,
  fetchProjectWorkbench,
  invokeRoleSuggestion,
  recordReproduction,
  reviseStage,
  runAnalysis,
  submitStageArtifact,
} from '../api'
import { useLab } from '../context/LabContext'
import {
  domainName,
  EXPORT_KIND_LABEL,
  fieldName,
  formatDateTime,
  OUTCOMES_LABEL,
  REPRODUCTION_OUTCOME_LABEL,
  roleName,
  STANDINGS_LABEL,
  stageName,
  STAGES_LABEL,
  statusName,
  t,
} from '../i18n'
import type { ProjectWorkbench, ReproductionOutcome, ReproductionReport, StructuredClaim } from '../types'
import { AnalysisMetricsChart } from '../components/Charts'
import {
  ClaimEvidenceTable,
  IndependentReproductionCard,
  ReservedBasinEvaluationCard,
  StructuredClaimsEditor,
  validateStructuredClaims,
} from '../components/ClaimsAndReproduction'
import { ProvenanceGraph } from '../components/ProvenanceGraph'
import { PublicManifestModal } from '../components/PublicManifestModal'
import { RecordDrawer } from '../components/RecordDrawer'
import { RunComparePanel } from '../components/RunComparePanel'
import { Badge, ConflictBanner, EmptyState, HashChip, Modal, Panel, statusTone } from '../components/ui'

const STAGE_FIELDS: Record<string, string[]> = {
  literature: ['citation', 'location', 'source_version', 'limitations'],
  hypothesis: [
    'hypothesis', 'falsifier', 'alternative', 'method_id', 'method_version', 'metric',
    'baseline', 'units', 'exclusions', 'evaluation', 'stopping_rule', 'study_type',
  ],
  data: [
    'kind', 'identifier', 'version', 'sha256', 'source', 'provider', 'accessed_on',
    'license', 'units', 'observation_type', 'window', 'transformations', 'partition', 'quality_limits',
  ],
  validation: ['checks', 'independence', 'limitations'],
  manuscript: ['draft', 'claim', 'basis_stage', 'limitations', 'ai_disclosure'],
  review: ['findings', 'independence', 'conflicts', 'limitations'],
}

const LONG_FIELDS = new Set(['draft', 'limitations', 'ai_disclosure', 'hypothesis', 'falsifier', 'alternative', 'evaluation', 'partition', 'quality_limits', 'checks', 'findings', 'claim'])

export function ProjectWorkbenchPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const { lang, lab, actor, notify, refreshAll } = useLab()
  const [wb, setWb] = useState<ProjectWorkbench | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [conflictMsg, setConflictMsg] = useState<string | null>(null)
  const [reloadingConflict, setReloadingConflict] = useState(false)
  const [tab, setTab] = useState<'workbench' | 'compare' | 'graph' | 'timeline' | 'manuscript'>('workbench')
  const [recordFilter, setRecordFilter] = useState<'all' | 'artifacts' | 'runs' | 'decisions'>('all')
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null)

  // Stage submission form state
  const [formState, setFormState] = useState<Record<string, string>>({})
  const [structuredClaims, setStructuredClaims] = useState<StructuredClaim[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  // Gate decision state
  const [decisionReason, setDecisionReason] = useState('')
  const [decisionOutcome, setDecisionOutcome] = useState('not_evaluated')

  // Role suggestion state
  const [suggestProvider, setSuggestProvider] = useState<'mock' | 'llama.cpp' | 'openai_compat'>('mock')
  const [localAlias, setLocalAlias] = useState('')

  // Revise modal state
  const [reviseOpen, setReviseOpen] = useState(false)
  const [reviseTarget, setReviseTarget] = useState('literature')
  const [reviseReason, setReviseReason] = useState('')
  const [reviseQuestion, setReviseQuestion] = useState('')

  // Export approval & Portal P1 manifest preview state
  const [exportReason, setExportReason] = useState('')
  const [rightsChecked, setRightsChecked] = useState(false)
  const [lastExport, setLastExport] = useState<{ path: string; sha256: string; bytes: number; kind?: string } | null>(null)
  const [manifestModalOpen, setManifestModalOpen] = useState(false)

  const handleMutationError = useCallback(
    (error: any, fallback: string) => {
      if (error instanceof ApiError && error.status === 409) {
        setConflictMsg(error.message)
      }
      notify('error', error?.message ?? fallback)
    },
    [notify],
  )

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setErr(null)
      const data = await fetchProjectWorkbench(projectId)
      setWb(data)
      setConflictMsg(null)
      // Pre-populate empty form fields for active stage without overwriting user edits unless stage changed
      const fields = STAGE_FIELDS[data.project.stage]
      if (fields) {
        const activeId = data.active_by_stage[data.project.stage]
        const activeRec = data.records.find((r) => r.id === activeId)
        const existingContent = activeRec?.kind === 'artifact' ? activeRec.payload.content : null
        const initial: Record<string, string> = {}
        for (const f of fields) {
          initial[f] = existingContent?.[f] !== undefined ? String(existingContent[f]) : ''
        }
        setFormState(initial)
        if (data.project.stage === 'manuscript' && Array.isArray(existingContent?.claims)) {
          setStructuredClaims(existingContent.claims)
        } else {
          setStructuredClaims([])
        }
      }
    } catch (e: any) {
      setErr(e?.message ?? 'Could not load project workbench.')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  const afterMutation = async (msg: string) => {
    notify('success', msg)
    await Promise.all([load(), refreshAll()])
  }

  const applyTemplate = (kind: 'fixture' | 'camels' | 'variable_stars') => {
    if (!wb?.templates[kind]) return
    const next: Record<string, string> = {}
    for (const [k, v] of Object.entries(wb.templates[kind])) {
      next[k] = typeof v === 'object' ? JSON.stringify(v) : String(v)
    }
    setFormState(next)
    notify(
      'info',
      kind === 'fixture'
        ? t(lang, '합성 검산 예시 템플릿을 불러왔습니다. 검토 후 제출하세요.', 'Loaded synthetic fixture template. Review before submitting.')
        : kind === 'variable_stars'
          ? t(lang, '변광성 교차 서베이 파일럿 템플릿을 불러왔습니다. 검토 후 제출하세요.', 'Loaded variable-stars cross-survey pilot template. Review before submitting.')
          : t(lang, 'CAMELS-KR 개발 파일럿 템플릿을 불러왔습니다. 검토 후 제출하세요.', 'Loaded CAMELS-KR pilot template. Review before submitting.'),
    )
  }

  const handleSubmitArtifact = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!wb) return
    if (wb.project.stage === 'manuscript' && structuredClaims.length > 0) {
      const validationErr = validateStructuredClaims(structuredClaims, lang)
      if (validationErr) {
        notify('error', validationErr)
        return
      }
    }
    setBusy('submit')
    try {
      const content: Record<string, any> = {}
      for (const [k, v] of Object.entries(formState)) {
        content[k] = v
      }
      if (wb.project.stage === 'manuscript' && structuredClaims.length > 0) {
        content.claims = structuredClaims.map((c) => ({
          id: c.id.trim(),
          text: c.text.trim(),
          claim_type: c.claim_type ?? 'descriptive',
          evidence_ids: c.evidence_ids,
          counter_evidence_ids: c.counter_evidence_ids,
          status: c.status ?? 'supported',
          limitations: (c.limitations ?? '').trim(),
        }))
      }
      await submitStageArtifact(wb.project.id, {
        revision: wb.project.revision,
        actor,
        content,
      })
      await afterMutation(t(lang, '단계 산출물이 제출되었습니다. 이제 인간 게이트 검토를 진행하세요.', 'Stage artifact submitted for human gate review.'))
    } catch (error: any) {
      handleMutationError(error, 'Submission failed')
    } finally {
      setBusy(null)
    }
  }

  const handleDecision = async (decision: 'accepted' | 'changes_requested' | 'paused' | 'rejected') => {
    if (!wb) return
    if (!decisionReason.trim()) {
      notify('error', t(lang, '검토 사유(Rationale)를 입력해야 합니다.', 'Please enter a review rationale.'))
      return
    }
    setBusy(`decide-${decision}`)
    try {
      await decideGate(wb.project.id, {
        revision: wb.project.revision,
        actor,
        decision,
        reason: decisionReason.trim(),
        outcome: wb.project.stage === 'validation' && decision === 'accepted' ? decisionOutcome : 'not_evaluated',
      })
      setDecisionReason('')
      setDecisionOutcome('not_evaluated')
      await afterMutation(
        decision === 'accepted'
          ? t(lang, '게이트가 승인되어 다음 단계로 진행합니다.', 'Gate accepted; advanced to next stage.')
          : t(lang, '게이트 결정이 기록되었습니다.', 'Gate decision recorded.'),
      )
    } catch (error: any) {
      handleMutationError(error, 'Gate decision failed')
    } finally {
      setBusy(null)
    }
  }

  const handleRunAnalysis = async (method: string) => {
    if (!wb) return
    setBusy(`run-${method}`)
    try {
      const result = await runAnalysis(wb.project.id, {
        revision: wb.project.revision,
        actor,
        method,
      })
      if (result.status === 'changes_requested') {
        notify('error', t(lang, '격리 분석이 실패했습니다. 기록된 오류를 확인하세요.', 'Isolated analysis failed. Inspect the recorded run error.'))
      } else {
        notify('success', t(lang, '격리 분석이 완료되어 G4 검토 대기 상태가 되었습니다.', 'Isolated analysis succeeded and is ready for G4 review.'))
      }
      await Promise.all([load(), refreshAll()])
    } catch (error: any) {
      handleMutationError(error, 'Analysis execution failed')
    } finally {
      setBusy(null)
    }
  }

  const handleRunReservedEvaluation = async (reservedSha256: string | null) => {
    if (!wb) return
    const method = wb.reserved_evaluation_action?.method ?? 'camels-eval-reserved'
    const isStars = method === 'variable-stars-eval-reserved'
    setBusy('run-reserved')
    try {
      const result = await runAnalysis(wb.project.id, {
        revision: wb.project.revision,
        actor,
        method,
        confirm_reserved_once: true,
        ...(reservedSha256 ? { reserved_sha256: reservedSha256 } : {}),
      })
      if (result.evaluation?.status === 'failed') {
        notify(
          'error',
          result.evaluation.error ||
            (isStars
              ? t(
                  lang,
                  '예비 표본 평가 실행이 실패했습니다. 기록된 오류를 확인하세요.',
                  'Reserved-sample evaluation failed. Inspect the recorded evaluation error.',
                )
              : t(
                  lang,
                  '예비 유역 평가 실행이 실패했습니다. 기록된 오류를 확인하세요.',
                  'Reserved-basin evaluation failed. Inspect the recorded evaluation error.',
                )),
        )
      } else {
        notify(
          'success',
          isStars
            ? t(
                lang,
                '예비 표본 독립 평가가 완료되어 불변 저널에 기록되었습니다.',
                'Reserved-sample holdout evaluation succeeded and was recorded in the immutable journal.',
              )
            : t(
                lang,
                '예비 유역 독립 평가가 완료되어 불변 저널에 기록되었습니다.',
                'Reserved-basin holdout evaluation succeeded and was recorded in the immutable journal.',
              ),
        )
      }
      await Promise.all([load(), refreshAll()])
    } catch (error: any) {
      handleMutationError(error, 'Reserved evaluation failed')
    } finally {
      setBusy(null)
    }
  }

  const handleSuggest = async () => {
    if (!wb?.available_role) return
    setBusy('suggest')
    try {
      await invokeRoleSuggestion(wb.project.id, {
        revision: wb.project.revision,
        actor,
        role: wb.available_role.role,
        provider: suggestProvider,
        local_model: suggestProvider !== 'mock' && localAlias.trim() ? localAlias.trim() : null,
        retry_of: wb.available_role.retry_of,
      })
      await afterMutation(t(lang, '모델 보조 제안이 기록되었습니다 (검증 전 제안).', 'Bounded role suggestion recorded (unverified).'))
    } catch (error: any) {
      handleMutationError(error, 'Role suggestion failed')
    } finally {
      setBusy(null)
    }
  }

  const handleRevise = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!wb) return
    setBusy('revise')
    try {
      await reviseStage(wb.project.id, {
        revision: wb.project.revision,
        actor,
        stage: reviseTarget,
        reason: reviseReason.trim(),
        question: reviseTarget === 'literature' && reviseQuestion.trim() ? reviseQuestion.trim() : undefined,
      })
      setReviseOpen(false)
      setReviseReason('')
      setReviseQuestion('')
      await afterMutation(t(lang, '선택한 단계가 재개되었습니다. 이후 단계 승인은 자동으로 과거 이력이 됩니다.', 'Stage reopened. Downstream approvals are preserved as historical records.'))
    } catch (error: any) {
      handleMutationError(error, 'Revise failed')
    } finally {
      setBusy(null)
    }
  }

  const handleApproveExport = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!wb) return
    setBusy('approve-export')
    try {
      await approveLocalExport(wb.project.id, {
        revision: wb.project.revision,
        actor,
        reason: exportReason.trim(),
        rights_checked: true,
      })
      setExportReason('')
      setRightsChecked(false)
      await afterMutation(t(lang, '로컬 내보내기가 승인되었습니다.', 'Local export authorized for this revision.'))
    } catch (error: any) {
      handleMutationError(error, 'Export approval failed')
    } finally {
      setBusy(null)
    }
  }

  const handleWriteExport = async () => {
    if (!wb) return
    setBusy('export')
    try {
      const saved = await exportLocalBundle(wb.project.id, { revision: wb.project.revision })
      setLastExport(saved)
      notify('success', t(lang, '검증된 로컬 JSON 번들이 저장되었습니다.', 'Verified local JSON bundle written to private exports.'))
    } catch (error: any) {
      handleMutationError(error, 'Bundle export failed')
    } finally {
      setBusy(null)
    }
  }

  const handleRecordReproduction = async (report: {
    reproducer: string
    analysis_record_id: string
    method_sha256: string
    dataset_sha256: string
    independent_data: boolean
    outcome: ReproductionOutcome
    metrics: Record<string, number>
    notes: string
  }): Promise<boolean> => {
    if (!wb) return false
    setBusy('reproduction')
    try {
      await recordReproduction(wb.project.id, {
        revision: wb.project.revision,
        actor,
        report,
      })
      await afterMutation(t(lang, '독립 재현 보고서가 불변 저널에 기록되었습니다.', 'Independent reproduction report recorded in the immutable journal.'))
      return true
    } catch (error: any) {
      handleMutationError(error, 'Failed to record reproduction report')
      return false
    } finally {
      setBusy(null)
    }
  }

  const handleReloadConflict = async () => {
    setReloadingConflict(true)
    await Promise.all([load(), refreshAll()])
    setReloadingConflict(false)
  }

  if (loading) {
    return <div className="h-96 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
  }

  if (err || !wb) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-5 w-5 text-rose-500" />}
        title={t(lang, '프로젝트를 불러올 수 없습니다', 'Could not load project')}
        description={err ?? ''}
        action={
          <Link to="/projects" className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">
            {t(lang, '프로젝트 목록으로', 'Back to Projects')}
          </Link>
        }
      />
    )
  }

  const { project, evidence, accounting, stages, records, graph, available_role } = wb
  const selectedRecord = records.find((r) => r.id === selectedRecordId) ?? null
  const activeStageRecord = records.find((r) => r.id === wb.active_by_stage[project.stage]) ?? null
  const succeededAnalysisRuns = [...records].reverse().filter((r) => r.kind === 'run' && r.payload?.status === 'succeeded')
  const latestAnalysisRun = [...records].reverse().find((r) => r.kind === 'run')
  const acceptedAnalysisRunId = wb.accepted_by_stage['analysis']
  const defaultAnalysisRunId =
    (acceptedAnalysisRunId && succeededAnalysisRuns.some((r) => r.id === acceptedAnalysisRunId)
      ? acceptedAnalysisRunId
      : succeededAnalysisRuns[0]?.id) ?? ''
  const latestDataManifest = records.find((r) => r.id === wb.active_by_stage['data'])
  const latestManuscript = records.find((r) => r.id === wb.active_by_stage['manuscript'])
  const recentSuggestions = [...records].reverse().filter((r) => r.kind === 'provider_run' || r.kind === 'provider_reservation')
  const allComparableRuns = records.filter((r) => ['run', 'reserved_evaluation', 'provider_run', 'provider_reservation'].includes(r.kind))
  const isL3 = evidence.level === 'L3' || evidence.code === 'L3_reproduced'

  // S1 contract: use wb.claims directly when present; render legacy null fields truthfully as null
  const resolvedClaims: StructuredClaim[] = (() => {
    if (Array.isArray(wb.claims)) return wb.claims
    const content = latestManuscript?.payload?.content
    if (Array.isArray(content?.claims) && content.claims.length > 0) return content.claims
    if (content?.claim) {
      const basisId = latestManuscript?.payload?.claim_basis?.id
      return [
        {
          id: 'claim-1',
          text: String(content.claim),
          claim_type: null,
          evidence_ids: basisId ? [String(basisId)] : [],
          counter_evidence_ids: [],
          status: null,
          limitations: content.limitations != null ? String(content.limitations) : null,
          source: 'legacy_claim',
        },
      ]
    }
    return []
  })()

  // S1 contract: independent reproductions
  const resolvedReproductions: ReproductionReport[] = Array.isArray(wb.reproductions) ? wb.reproductions : []
  const resolvedReservedEvaluations = Array.isArray(wb.reserved_evaluations) ? wb.reserved_evaluations : []
  const l3QualifiedIds = new Set(
    evidence.synthetic
      ? []
      : resolvedReproductions
          .filter(
            (r) =>
              r.current_lineage &&
              r.evidence_class !== 'demo' &&
              r.independent_data === true &&
              r.outcome === 'reproduced',
          )
          .map((r) => r.id),
  )

  const showReproductionCard =
    wb.reproductions !== undefined ||
    resolvedReproductions.length > 0 ||
    succeededAnalysisRuns.length > 0

  const exportKind =
    wb.export.kind ??
    wb.export.bundle_kind ??
    (wb.export.eligible ? (evidence.synthetic ? 'synthetic_software_walkthrough' : 'empirical_local_bundle') : null)

  const filteredRecords = [...records].reverse().filter((r) => {
    if (recordFilter === 'all') return true
    if (recordFilter === 'artifacts') return r.kind === 'artifact'
    if (recordFilter === 'runs') {
      return ['run', 'reserved_evaluation', 'provider_run', 'provider_reservation', 'reproduction_report'].includes(r.kind)
    }
    return ['gate_decision', 'revision', 'export_approval'].includes(r.kind)
  })

  const editableStage = STAGE_FIELDS[project.stage] && !['paused', 'rejected'].includes(project.status)

  return (
    <div className="space-y-5">
      {/* 409 Stale Revision Recovery Banner */}
      {conflictMsg && (
        <ConflictBanner
          message={conflictMsg}
          lang={lang}
          reloading={reloadingConflict}
          onReload={handleReloadConflict}
          onDismiss={() => setConflictMsg(null)}
        />
      )}
      {/* Breadcrumb + Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t(lang, '연구 프로젝트 목록', 'All Projects')}</span>
        </Link>
        <div className="flex items-center gap-2">
          <HashChip hash={project.id} label="PROJECT" />
          <button
            type="button"
            onClick={() => {
              setReviseTarget(project.stage === 'ready' ? 'review' : project.stage)
              setReviseOpen(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t(lang, '단계 재개 / 수정', 'Reopen / Revise Stage')}</span>
          </button>
        </div>
      </div>

      {/* Project Header Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{domainName(project.domain, lang)}</Badge>
              <Badge
                tone={evidence.synthetic ? 'demo' : isL3 || evidence.level === 'L2' ? 'verified' : 'info'}
                className={isL3 ? 'ring-1 ring-teal-500/50 dark:ring-teal-400/50' : ''}
              >
                {isL3 && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                <span>{lang === 'ko' ? evidence.label_ko : evidence.label_en}</span>
              </Badge>
              <Badge tone={statusTone(project.status)}>{statusName(project.status, lang)}</Badge>
              <span className="font-mono text-xs text-slate-400">rev {project.revision}</span>
            </div>
            <h1 className="mt-2.5 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {project.title}
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{project.question}</p>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/50">
            <div>
              <dt className="text-[10px] uppercase tracking-wider text-slate-400">
                {t(lang, '모델 호출 예산', 'Role Calls')}
              </dt>
              <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                {accounting.total_calls} / {accounting.max_project_calls}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wider text-slate-400">
                {t(lang, '기록된 모델 비용', 'Provider Fees')}
              </dt>
              <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                {accounting.cost_known && accounting.total_cost_usd !== null
                  ? `USD ${accounting.total_cost_usd}`
                  : t(lang, '미확인', 'Unknown')}
              </dd>
            </div>
          </dl>
        </div>

        {/* Visual G1-G7 Pipeline Stepper */}
        <ol
          className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8"
          aria-label={t(lang, '연구 단계 파이프라인', 'Research stage pipeline')}
        >
          {stages.map((s) => {
            const isCurrent = s.id === project.stage
            const isAccepted = s.state === 'accepted'
            const isPending = isCurrent && project.status === 'review_pending'
            return (
              <li
                key={s.id}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => {
                  const rid = s.active_record_id || s.accepted_record_id
                  if (rid) setSelectedRecordId(rid)
                }}
                className={`rounded-lg border p-2.5 text-xs transition ${
                  s.active_record_id || s.accepted_record_id ? 'cursor-pointer' : ''
                } ${
                  isCurrent
                    ? isPending
                      ? 'border-amber-400 bg-amber-50/80 dark:border-amber-500/70 dark:bg-amber-950/30'
                      : 'border-blue-500 bg-blue-50/80 ring-1 ring-blue-500/30 dark:border-blue-500 dark:bg-blue-950/35'
                    : isAccepted
                      ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20'
                      : 'border-slate-200/80 bg-slate-50/50 opacity-70 dark:border-slate-800 dark:bg-slate-900/30'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400">
                    {s.gate ?? 'READY'}
                  </span>
                  {isAccepted ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : isPending ? (
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                  ) : isCurrent ? (
                    <span className="h-2 w-2 rounded-full bg-blue-500" />
                  ) : null}
                </div>
                <div className="mt-1 truncate font-semibold text-slate-800 dark:text-slate-100">
                  {stageName(s.id, lang)}
                </div>
              </li>
            )
          })}
        </ol>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2 dark:border-slate-800" role="tablist">
        {(
          [
            ['workbench', Wrench, t(lang, '단계 작업대', 'Stage Workbench')],
            ...(allComparableRuns.length > 0
              ? ([['compare', GitCompare, t(lang, `실행 비교 (${allComparableRuns.length})`, `Run Compare (${allComparableRuns.length})`)]] as const)
              : []),
            ['graph', GitBranch, t(lang, `근거 계보 그래프 (${graph.nodes.length})`, `Provenance Graph (${graph.nodes.length})`)],
            ['timeline', History, t(lang, `전체 기록 (${records.length})`, `Journal (${records.length})`)],
            ['manuscript', FileText, t(lang, '원고 · 내보내기', 'Manuscript & Export')],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === id
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: ACTIVE STAGE WORKBENCH */}
      {tab === 'workbench' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="min-w-0 space-y-5 lg:col-span-8">
            {/* Paused / Rejected Banner */}
            {(project.status === 'paused' || project.status === 'rejected') && (
              <Panel
                title={t(lang, '연구가 일시 중지 또는 반려 상태입니다', 'Study is Paused or Rejected')}
                className="border-amber-300 dark:border-amber-800"
              >
                <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                  {t(
                    lang,
                    '계속 진행하려면 상단의 "단계 재개 / 수정" 버튼을 통해 사유를 기록하고 단계를 다시 여세요. 이전 기록은 그대로 보존됩니다.',
                    'Use "Reopen / Revise Stage" above with a recorded reason to resume. Prior decisions remain preserved.',
                  )}
                </p>
              </Panel>
            )}

            {/* Human Gate Review Panel (when review_pending) */}
            {project.status === 'review_pending' && activeStageRecord && (
              <Panel
                title={
                  <span className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {STAGES_LABEL[project.stage]?.gate} · {t(lang, '인간 검토 및 게이트 결정 대기', 'Human Gate Decision Pending')}
                    </span>
                  </span>
                }
                subtitle={t(
                  lang,
                  '제출된 산출물 또는 격리 분석 결과를 직접 검증한 뒤 승인·수정요청·보류·반려를 결정하세요.',
                  'Inspect the exact submitted artifact or run result before accepting, requesting changes, pausing or rejecting.',
                )}
                className="border-amber-300/90 dark:border-amber-700/70"
                action={
                  <button
                    type="button"
                    onClick={() => setSelectedRecordId(activeStageRecord.id)}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                  >
                    {t(lang, '제출 기록 전문 보기', 'Inspect Full Record')}
                  </button>
                }
              >
                <div className="space-y-4">
                  {/* Show Analysis Chart right inside G4 Review! */}
                  {activeStageRecord.kind === 'run' && activeStageRecord.payload.result && (
                    <AnalysisMetricsChart
                      result={activeStageRecord.payload.result}
                      evidenceClass={activeStageRecord.payload.evidence_class}
                      lang={lang}
                    />
                  )}
                  {activeStageRecord.kind === 'artifact' && activeStageRecord.payload.content && (
                    <dl className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900/50 sm:grid-cols-2">
                      {Object.entries(activeStageRecord.payload.content).map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            {fieldName(k, lang)}
                          </dt>
                          <dd className="mt-0.5 line-clamp-3 break-words text-slate-800 dark:text-slate-200">
                            {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {project.stage === 'validation' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {t(lang, 'G5 과학적 검증 결과 분류 (승인 시 기록)', 'G5 Scientific Outcome (recorded on accept)')}
                      </label>
                      <select
                        value={decisionOutcome}
                        onChange={(e) => setDecisionOutcome(e.target.value)}
                        className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        {Object.entries(OUTCOMES_LABEL).map(([code, labels]) => (
                          <option key={code} value={code}>
                            {labels[lang]} ({code})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t(lang, '검토 사유 (필수 · 감사 로그 영구 기록)', 'Review Rationale (Required · Immutable Audit Log)')}
                    </label>
                    <textarea
                      rows={2}
                      value={decisionReason}
                      onChange={(e) => setDecisionReason(e.target.value)}
                      placeholder={t(lang, '근거 확인 결과와 이 결정의 이유를 명시하세요…', 'Document what you verified and why you made this decision…')}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => handleDecision('accepted')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t(lang, `승인 (${STAGES_LABEL[project.stage]?.gate} 통과)`, `Accept (${STAGES_LABEL[project.stage]?.gate})`)}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => handleDecision('changes_requested')}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                    >
                      {t(lang, '수정 요청', 'Request Changes')}
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => handleDecision('paused')}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {t(lang, '일시 중지', 'Pause')}
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => handleDecision('rejected')}
                      className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
                    >
                      {t(lang, '반려', 'Reject')}
                    </button>
                  </div>
                </div>
              </Panel>
            )}

            {/* Analysis Execution Panel */}
            {project.stage === 'analysis' && !['paused', 'rejected'].includes(project.status) && (
              <Panel
                title={t(lang, 'G4 · 격리 결정론적 분석 실행', 'G4 · Isolated Deterministic Analysis')}
                subtitle={t(
                  lang,
                  '네트워크 및 비밀이 차단된 Linux seccomp 격리 프로세스에서 승인된 분석 방법만 실행합니다.',
                  'Runs only reviewed methods in a secret-free, network-free Linux seccomp worker.',
                )}
              >
                <div className="space-y-3">
                  {wb.analysis.methods.map((m) => (
                    <div
                      key={m.id}
                      className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {lang === 'ko' ? m.label_ko : m.label_en}
                            </span>
                            <Badge tone={m.evidence_class === 'demo' ? 'demo' : 'info'}>{m.method_id}</Badge>
                          </div>
                          {m.reason && (
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{m.reason}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!m.eligible || !!busy}
                          onClick={() => handleRunAnalysis(m.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-300 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>
                            {busy === `run-${m.id}`
                              ? t(lang, '격리 실행 중…', 'Running…')
                              : t(lang, '격리 분석 실행', 'Execute Method')}
                          </span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            )}

            {/* Structured Stage Artifact Form */}
            {editableStage && (
              <Panel
                title={`${STAGES_LABEL[project.stage]?.gate} · ${stageName(project.stage, lang)} ${t(lang, '산출물 작성', 'Submission')}`}
                subtitle={t(
                  lang,
                  '모든 필수 필드는 불변 JSON 레코드로 SHA-256 해시와 함께 기록됩니다.',
                  'All required fields are persisted as an immutable SHA-256 hashed record.',
                )}
                action={
                  <div className="flex flex-wrap items-center gap-1.5">
                    {wb.templates.fixture && (
                      <button
                        type="button"
                        onClick={() => applyTemplate('fixture')}
                        className="rounded-lg border border-cyan-300 bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-200"
                      >
                        {t(lang, '합성 예시 채우기', 'Fill Synthetic Template')}
                      </button>
                    )}
                    {wb.templates.camels && (
                      <button
                        type="button"
                        onClick={() => applyTemplate('camels')}
                        className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200"
                      >
                        {t(lang, 'CAMELS-KR 파일럿 채우기', 'Fill CAMELS-KR Template')}
                      </button>
                    )}
                    {wb.templates.variable_stars && (
                      <button
                        type="button"
                        onClick={() => applyTemplate('variable_stars')}
                        className="rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200"
                      >
                        {t(lang, '변광성 파일럿 채우기', 'Fill Variable-Stars Template')}
                      </button>
                    )}
                  </div>
                }
              >
                <form onSubmit={handleSubmitArtifact} className="space-y-3.5">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    {STAGE_FIELDS[project.stage].map((field) => {
                      const isLong = LONG_FIELDS.has(field)
                      return (
                        <div key={field} className={isLong ? 'sm:col-span-2' : ''}>
                          <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {fieldName(field, lang)}
                          </label>
                          {field === 'study_type' ? (
                            <select
                              required
                              value={formState[field] ?? ''}
                              onChange={(e) => setFormState((prev) => ({ ...prev, [field]: e.target.value }))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              <option value="">-- select --</option>
                              <option value="illustrative">illustrative (synthetic walkthrough)</option>
                              <option value="exploratory">exploratory</option>
                              <option value="confirmatory">confirmatory</option>
                            </select>
                          ) : field === 'kind' ? (
                            <select
                              required
                              value={formState[field] ?? ''}
                              onChange={(e) => setFormState((prev) => ({ ...prev, [field]: e.target.value }))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              <option value="">-- select --</option>
                              <option value="public">public (documented observation)</option>
                              <option value="demo">demo (synthetic fixture)</option>
                            </select>
                          ) : field === 'observation_type' ? (
                            <select
                              required
                              value={formState[field] ?? ''}
                              onChange={(e) => setFormState((prev) => ({ ...prev, [field]: e.target.value }))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              <option value="">-- select --</option>
                              <option value="observed">observed</option>
                              <option value="simulated">simulated</option>
                            </select>
                          ) : field === 'basis_stage' ? (
                            <select
                              required
                              value={formState[field] ?? ''}
                              onChange={(e) => setFormState((prev) => ({ ...prev, [field]: e.target.value }))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              <option value="">-- select --</option>
                              <option value="analysis">analysis</option>
                              <option value="validation">validation</option>
                              <option value="literature">literature</option>
                            </select>
                          ) : isLong ? (
                            <textarea
                              required
                              rows={field === 'draft' ? 5 : 2}
                              value={formState[field] ?? ''}
                              onChange={(e) => setFormState((prev) => ({ ...prev, [field]: e.target.value }))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                            />
                          ) : (
                            <input
                              required
                              value={formState[field] ?? ''}
                              onChange={(e) => setFormState((prev) => ({ ...prev, [field]: e.target.value }))}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {/* Structured Multi-Claim Editor for G6 Manuscript */}
                  {project.stage === 'manuscript' && (
                    <StructuredClaimsEditor
                      claims={structuredClaims}
                      records={records}
                      lang={lang}
                      onChange={setStructuredClaims}
                    />
                  )}

                  <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500">
                      {t(lang, '대상 리비전', 'Target Revision')}: <code className="font-mono">r{project.revision}</code>
                    </span>
                    <button
                      type="submit"
                      disabled={!!busy}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500 disabled:opacity-50"
                    >
                      {busy === 'submit'
                        ? t(lang, '제출 중…', 'Submitting…')
                        : t(lang, '산출물 제출 (검토 대기)', 'Submit for Gate Review')}
                    </button>
                  </div>
                </form>
              </Panel>
            )}

            {/* Ready / Local Export Stage */}
            {project.stage === 'ready' && (
              <Panel
                title={t(lang, '로컬 내보내기 준비 및 번들 생성', 'Local Export Readiness & Bundle Generation')}
                subtitle={t(
                  lang,
                  '로컬 내보내기는 출판이나 동료 심사가 아닙니다. 외부 공개는 연구자의 별도 결정입니다.',
                  'Local export is not publication or peer review. External sharing remains a separate human process.',
                )}
                action={
                  exportKind ? (
                    <Badge tone={exportKind === 'synthetic_software_walkthrough' ? 'demo' : 'verified'}>
                      {EXPORT_KIND_LABEL[exportKind]?.[lang] ?? exportKind}
                    </Badge>
                  ) : undefined
                }
              >
                {!wb.export.eligible ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {wb.export.reason}
                  </p>
                ) : wb.export.can_approve ? (
                  <form onSubmit={handleApproveExport} className="space-y-3.5">
                    {exportKind && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                        <span className="font-semibold">{t(lang, '번들 유형', 'Bundle Kind')}:</span>{' '}
                        {EXPORT_KIND_LABEL[exportKind]?.[lang] ?? exportKind}
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {t(lang, '내보내기 승인 사유', 'Export Authorization Rationale')}
                      </label>
                      <textarea
                        required
                        rows={2}
                        value={exportReason}
                        onChange={(e) => setExportReason(e.target.value)}
                        placeholder={t(lang, '초안과 근거, 사용권 확인 결과를 기록하세요…', 'Confirm you inspected the draft, lineage and reuse rights…')}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        required
                        checked={rightsChecked}
                        onChange={(e) => setRightsChecked(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300"
                      />
                      <span>
                        {t(
                          lang,
                          '현재 리비전의 로컬 초안에 개인정보·미허가 저작물·기밀 정보가 없음을 직접 확인했습니다.',
                          'I confirm I checked privacy, licensing and rights for this exact local draft revision.',
                        )}
                      </span>
                    </label>
                    <button
                      type="submit"
                      disabled={!!busy || !rightsChecked}
                      className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {t(lang, '현재 리비전 로컬 내보내기 승인', 'Authorize Local Export')}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/30">
                      <div className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                        <div>{t(lang, '현재 리비전의 로컬 내보내기가 승인되었습니다.', 'Local export is authorized for this revision.')}</div>
                        {exportKind && (
                          <div className="mt-0.5 font-mono text-[11px] opacity-85">
                            kind: {exportKind} · scope: local_export_only
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!!busy}
                          onClick={handleWriteExport}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{t(lang, '로컬 JSON 번들 저장', 'Write Local JSON Bundle')}</span>
                        </button>
                        {wb.export.can_export && exportKind === 'empirical_local_bundle' && (
                          <button
                            type="button"
                            onClick={() => setManifestModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200"
                          >
                            <FileJson className="h-3.5 w-3.5" />
                            <span>{t(lang, '공개 결과 명세 미리보기', 'Prepare Public Manifest Preview')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    {lastExport && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-900">
                        {lastExport.kind && <div>kind: {lastExport.kind}</div>}
                        <div>path: {lastExport.path}</div>
                        <div>sha256: {lastExport.sha256}</div>
                        <div>bytes: {lastExport.bytes.toLocaleString()} B</div>
                      </div>
                    )}
                  </div>
                )}
              </Panel>
            )}

            {/* Reserved-Basin Holdout Evaluation (S1 top-level action, available after G4 acceptance) */}
            {(wb.reserved_evaluation_action || resolvedReservedEvaluations.length > 0) && (
              <ReservedBasinEvaluationCard
                action={wb.reserved_evaluation_action}
                evaluations={resolvedReservedEvaluations}
                lang={lang}
                busy={busy === 'run-reserved'}
                onSelectRecord={setSelectedRecordId}
                onRunEvaluation={handleRunReservedEvaluation}
              />
            )}

            {/* Latest Analysis Visualization Summary */}
            {latestAnalysisRun && latestAnalysisRun.payload.result && project.stage !== 'analysis' && (
              <Panel
                title={t(lang, '최근 격리 분석 측정 결과', 'Latest Isolated Analysis Result')}
                action={
                  <button
                    type="button"
                    onClick={() => setSelectedRecordId(latestAnalysisRun.id)}
                    className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {t(lang, '실행 영수증 보기 →', 'Inspect receipt →')}
                  </button>
                }
              >
                <AnalysisMetricsChart
                  result={latestAnalysisRun.payload.result}
                  evidenceClass={latestAnalysisRun.payload.evidence_class}
                  lang={lang}
                />
              </Panel>
            )}
          </div>

          {/* Right Column: Bounded Agent Assistance + Recent Suggestions */}
          <div className="min-w-0 space-y-5 lg:col-span-4">
            <Panel
              title={
                <span className="flex items-center gap-1.5 text-violet-700 dark:text-violet-300">
                  <Bot className="h-4 w-4" />
                  <span>{t(lang, '제한된 AI 보조 역할', 'Bounded Agent Assistance')}</span>
                </span>
              }
              subtitle={t(
                lang,
                '모델 제안은 참고 의견일 뿐이며, 게이트를 통과시키거나 실증 근거가 될 수 없습니다.',
                'Suggestions are logged as unverified proposals and never advance a gate.',
              )}
            >
              {available_role ? (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <Badge tone="agent">{roleName(available_role.role, lang)}</Badge>
                    <span className="font-mono text-[11px] text-slate-500">
                      {t(lang, '남은 횟수', 'Remaining')}: {available_role.remaining_role_calls} (role) ·{' '}
                      {available_role.remaining_project_calls} (proj)
                    </span>
                  </div>
                  <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600 dark:bg-slate-900/70 dark:text-slate-300">
                    {available_role.instruction}
                  </p>

                  <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                    <div className="font-semibold text-slate-700 dark:text-slate-300">
                      {t(lang, '추론 제공자 선택', 'Inference Provider')}
                    </div>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="provider"
                        checked={suggestProvider === 'mock'}
                        onChange={() => setSuggestProvider('mock')}
                      />
                      <span>
                        Mock ({available_role.mock_model}) · <span className="text-slate-400">USD 0 / offline</span>
                      </span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="provider"
                        checked={suggestProvider === 'llama.cpp'}
                        onChange={() => setSuggestProvider('llama.cpp')}
                      />
                      <span>Local llama.cpp (127.0.0.1:8080)</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="provider"
                        checked={suggestProvider === 'openai_compat'}
                        onChange={() => setSuggestProvider('openai_compat')}
                      />
                      <span className="min-w-0 break-all">
                        OpenAI-compatible ({lab?.provider_settings?.endpoint_url ?? 'configured endpoint'})
                      </span>
                    </label>
                    {suggestProvider !== 'mock' && (
                      <input
                        value={localAlias}
                        onChange={(e) => setLocalAlias(e.target.value)}
                        placeholder={
                          suggestProvider === 'openai_compat' && lab?.provider_settings?.default_model
                            ? `${t(lang, '기본 모델', 'Default')}: ${lab.provider_settings.default_model}`
                            : t(lang, '모델 이름 / --alias 필수 입력…', 'Enter model name / --alias…')
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    )}
                  </div>

                  {available_role.blocked_reason ? (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{available_role.blocked_reason}</p>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        !!busy ||
                        (suggestProvider === 'llama.cpp' && !localAlias.trim()) ||
                        (suggestProvider === 'openai_compat' &&
                          !localAlias.trim() &&
                          !lab?.provider_settings?.default_model)
                      }
                      onClick={handleSuggest}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-violet-500 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {busy === 'suggest'
                          ? t(lang, '제안 요청 중…', 'Requesting…')
                          : available_role.retry_of
                            ? t(lang, '이전 실패 건 재시도', 'Retry Prior Attempt')
                            : t(lang, '보조 제안 1회 요청', 'Invoke Role Suggestion')}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                  {t(
                    lang,
                    '현재 단계에는 연결된 보조 역할이 없거나 선행 게이트 승인이 필요합니다. (지원 단계: 가설·데이터·원고·심사)',
                    'No assistance role is eligible at the current stage or prerequisite gate is not yet accepted.',
                  )}
                </p>
              )}
            </Panel>

            {/* Independent Reproduction & L3 Card (S1 Contract) */}
            {showReproductionCard && (
              <IndependentReproductionCard
                reproductions={resolvedReproductions}
                analysisRuns={succeededAnalysisRuns}
                defaultAnalysisRunId={defaultAnalysisRunId}
                defaultDatasetSha={
                  typeof latestDataManifest?.payload?.content?.sha256 === 'string'
                    ? latestDataManifest.payload.content.sha256
                    : ''
                }
                evidenceLevel={evidence.level}
                isSynthetic={evidence.synthetic}
                actor={actor}
                lang={lang}
                busy={busy === 'reproduction'}
                onSelectRecord={setSelectedRecordId}
                onSubmitReport={handleRecordReproduction}
              />
            )}

            {/* Recent Role Suggestions */}
            {recentSuggestions.length > 0 && (
              <Panel title={t(lang, '기록된 모델 제안', 'Recorded Suggestions')}>
                <ul className="space-y-2.5">
                  {recentSuggestions.slice(0, 4).map((r) => (
                    <li
                      key={r.id}
                      onClick={() => setSelectedRecordId(r.id)}
                      className="cursor-pointer rounded-lg border border-violet-200/80 bg-violet-50/40 p-3 text-xs transition hover:border-violet-400 dark:border-violet-900/60 dark:bg-violet-950/20"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone="agent">{roleName(r.payload.role, lang)}</Badge>
                        <Badge tone={statusTone(r.payload.status)}>{statusName(r.payload.status, lang)}</Badge>
                      </div>
                      {r.payload.output?.suggestion && (
                        <p className="mt-2 line-clamp-3 leading-5 text-slate-700 dark:text-slate-300">
                          {r.payload.output.suggestion}
                        </p>
                      )}
                      <div className="mt-1.5 font-mono text-[10px] text-slate-400">
                        {r.payload.provider} · {r.payload.model} · r{r.revision}
                      </div>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      )}

      {/* TAB: RUN COMPARISON */}
      {tab === 'compare' && (
        <RunComparePanel
          records={records}
          lang={lang}
          onSelectRecord={setSelectedRecordId}
        />
      )}

      {/* TAB 2: PROVENANCE GRAPH */}
      {tab === 'graph' && (
        <Panel
          title={t(lang, '근거 계보 그래프 (Provenance DAG)', 'Evidence & Provenance Graph')}
          subtitle={t(
            lang,
            '모든 노드는 SHA-256으로 무결성이 검증된 불변 기록입니다. 노드를 클릭해 원문과 참조 관계를 검사하세요.',
            'Every node is a SHA-256 verified immutable record. Click any node to inspect its payload and verified references.',
          )}
        >
          <ProvenanceGraph
            nodes={graph.nodes}
            edges={graph.edges}
            lang={lang}
            selectedId={selectedRecordId}
            l3QualifiedIds={l3QualifiedIds}
            onSelect={setSelectedRecordId}
          />
        </Panel>
      )}

      {/* TAB 3: TIMELINE / JOURNAL */}
      {tab === 'timeline' && (
        <Panel
          title={t(lang, '불변 연구 저널', 'Immutable Project Journal')}
          action={
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', t(lang, '전체', 'All')],
                  ['artifacts', t(lang, '산출물', 'Artifacts')],
                  ['runs', t(lang, '실행 · 에이전트', 'Runs')],
                  ['decisions', t(lang, '게이트 결정', 'Decisions')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRecordFilter(key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    recordFilter === key
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          }
          noPad
        >
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredRecords.map((r) => (
              <li
                key={r.id}
                onClick={() => setSelectedRecordId(r.id)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-400">r{r.revision}</span>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {r.kind === 'artifact'
                        ? r.payload.artifact_kind?.replace(/_/g, ' ')
                        : r.kind === 'gate_decision'
                          ? `${r.payload.gate} · ${statusName(r.payload.decision, lang)}`
                          : r.kind === 'provider_run' || r.kind === 'provider_reservation'
                            ? `${roleName(r.payload.role, lang)} · ${statusName(r.payload.status, lang)}`
                            : r.kind === 'reproduction_report'
                              ? `${t(lang, '독립 재현 보고서', 'Reproduction Report')} · ${
                                  REPRODUCTION_OUTCOME_LABEL[r.payload.outcome]?.[lang] ?? r.payload.outcome ?? ''
                                }`
                              : r.kind === 'reserved_evaluation'
                                ? `${
                                    r.payload.result?.method?.id === 'oal.variable_stars.phase_template'
                                      ? t(lang, '예비 표본 평가', 'Reserved-Sample Evaluation')
                                      : t(lang, '예비 유역 평가', 'Reserved-Basin Evaluation')
                                  } · ${statusName(r.payload.status ?? 'recorded', lang)}`
                                : r.kind}
                    </span>
                    <Badge tone={statusTone(r.standing)}>
                      {STANDINGS_LABEL[r.standing ?? 'recorded']?.[lang] ?? r.standing}
                    </Badge>
                    {r.payload.evidence_class && (
                      <Badge tone={statusTone(r.payload.evidence_class)}>{r.payload.evidence_class}</Badge>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {formatDateTime(r.created_at, lang)}
                    {r.payload.actor ? ` · ${r.payload.actor}` : ''}
                    {r.payload.rationale || r.payload.reason ? ` — ${r.payload.rationale || r.payload.reason}` : ''}
                  </div>
                </div>
                <span className="font-mono text-[11px] text-slate-400">{r.sha256.slice(0, 10)}…</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {/* TAB 4: MANUSCRIPT & CLAIMS */}
      {tab === 'manuscript' && (
        <div className="space-y-5">
          <Panel
            title={t(lang, '원고 초안 및 주장-근거 연결', 'Manuscript Draft & Claim Traceability')}
            subtitle={t(lang, '로컬 초안이며 외부 투고나 동료 심사를 의미하지 않습니다.', 'Local draft only; never an external submission or peer-reviewed paper.')}
            action={
              exportKind ? (
                <Badge tone={exportKind === 'synthetic_software_walkthrough' ? 'demo' : 'verified'}>
                  {EXPORT_KIND_LABEL[exportKind]?.[lang] ?? exportKind}
                </Badge>
              ) : undefined
            }
          >
            {latestManuscript ? (
              <div className="space-y-5">
                <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 dark:border-blue-900/60 dark:bg-blue-950/20">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                    {t(lang, '지정된 핵심 주장 (Claim)', 'Designated Claim')}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                    {latestManuscript.payload.content.claim}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{t(lang, '근거 단계', 'Basis stage')}: {stageName(latestManuscript.payload.content.basis_stage, lang)}</span>
                    {latestManuscript.payload.claim_basis?.id && (
                      <button
                        type="button"
                        onClick={() => setSelectedRecordId(latestManuscript.payload.claim_basis.id)}
                        className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {t(lang, '연결된 근거 기록 보기 →', 'Inspect pinned basis artifact →')}
                      </button>
                    )}
                  </div>
                </div>

                {/* Claim-Evidence Review Table (DASHBOARD.md §8) */}
                <ClaimEvidenceTable
                  claims={resolvedClaims}
                  allRecords={records}
                  lang={lang}
                  onSelectRecord={setSelectedRecordId}
                />

                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-900/40">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {t(lang, '초안 본문', 'Draft Body')}
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-7 text-slate-800 dark:text-slate-200">
                    {latestManuscript.payload.content.draft}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                    <div className="font-semibold text-slate-500">{t(lang, '한계점 (Limitations)', 'Limitations')}</div>
                    <p className="mt-1 leading-5 text-slate-800 dark:text-slate-200">
                      {latestManuscript.payload.content.limitations}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                    <div className="font-semibold text-slate-500">{t(lang, 'AI 보조 공개 내역', 'AI Disclosure')}</div>
                    <p className="mt-1 leading-5 text-slate-800 dark:text-slate-200">
                      {latestManuscript.payload.content.ai_disclosure}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title={t(lang, '제출된 원고 초안이 없습니다', 'No manuscript draft submitted yet')}
                description={t(
                  lang,
                  'G1–G5 단계를 완료한 뒤 원고 단계(G6)에서 주장, 근거 단계, 한계점 및 AI 사용 내역을 제출하세요.',
                  'Complete gates G1–G5 first, then submit the traceable draft, claim, limitations and AI disclosure at G6.',
                )}
              />
            )}
          </Panel>
        </div>
      )}

      {/* Revise / Reopen Stage Modal */}
      <Modal
        open={reviseOpen}
        onClose={() => setReviseOpen(false)}
        title={t(lang, '이전 단계 재개 및 수정 (Revise)', 'Reopen Earlier Stage')}
        subtitle={t(
          lang,
          '재개된 단계 및 이후 단계의 기존 승인은 삭제되지 않고 과거 이력으로 전환됩니다.',
          'Existing approvals at and after the reopened stage become historical records without overwriting history.',
        )}
      >
        <form onSubmit={handleRevise} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '재개할 단계', 'Stage to Reopen')}
            </label>
            <select
              value={reviseTarget}
              onChange={(e) => setReviseTarget(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              {stages
                .filter((s) => s.id !== 'ready' && s.index <= (stages.find((x) => x.id === project.stage)?.index ?? 8))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.gate} · {stageName(s.id, lang)}
                  </option>
                ))}
            </select>
          </div>
          {reviseTarget === 'literature' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '변경할 연구 질문 (선택)', 'Revised Research Question (Optional)')}
              </label>
              <textarea
                rows={2}
                value={reviseQuestion}
                onChange={(e) => setReviseQuestion(e.target.value)}
                placeholder={project.question}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '재개 사유 (필수)', 'Reason for Reopening (Required)')}
            </label>
            <textarea
              required
              rows={2}
              value={reviseReason}
              onChange={(e) => setReviseReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReviseOpen(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
            >
              {t(lang, '취소', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={busy === 'revise'}
              className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
            >
              {t(lang, '단계 재개 실행', 'Reopen Stage')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Portal P1 Public Result Manifest Preview Modal */}
      <PublicManifestModal
        open={manifestModalOpen}
        onClose={() => setManifestModalOpen(false)}
        wb={wb}
      />

      {/* Immutable Record Inspector Drawer */}
      <RecordDrawer
        record={selectedRecord}
        allRecords={records}
        lang={lang}
        onClose={() => setSelectedRecordId(null)}
        onSelectRecord={setSelectedRecordId}
      />
    </div>
  )
}
