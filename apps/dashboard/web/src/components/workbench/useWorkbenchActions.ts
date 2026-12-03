import {
  approveLocalExport,
  decideGate,
  exportLocalBundle,
  invokeRoleSuggestion,
  recordReproduction,
  reviseStage,
  runAnalysis,
  submitStageArtifact,
} from '../../api'
import { useLab } from '../../context/LabContext'
import { t } from '../../i18n'
import { validateStructuredClaims } from './claims'
import type { ReproductionSubmission } from './reproduction'
import type { GateDecision, SuggestProvider } from './stageConfig'
import type { WorkbenchData } from './useWorkbenchData'

export interface ExportReceipt {
  path: string
  sha256: string
  bytes: number
  kind?: string
}

/** Every write carries the loaded revision, so a concurrent change surfaces as a 409 conflict. */
export function useWorkbenchActions(data: WorkbenchData) {
  const { lang, actor, notify } = useLab()
  const { wb, perform, reloadAll, formState, setFormState, structuredClaims } = data

  const succeed = async (msg: string) => {
    notify('success', msg)
    await reloadAll()
  }

  const applyTemplate = (kind: 'fixture' | 'camels' | 'variable_stars') => {
    const template = wb?.templates[kind]
    if (!template) return
    const next: Record<string, string> = {}
    for (const [k, v] of Object.entries(template)) next[k] = typeof v === 'object' ? JSON.stringify(v) : String(v)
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

  const submitArtifact = async () => {
    if (!wb) return
    const withClaims = wb.project.stage === 'manuscript' && structuredClaims.length > 0
    if (withClaims) {
      const validationErr = validateStructuredClaims(structuredClaims, lang)
      if (validationErr) return notify('error', validationErr)
    }
    await perform('submit', 'Submission failed', async () => {
      const content: Record<string, any> = { ...formState }
      if (withClaims) {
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
      await submitStageArtifact(wb.project.id, { revision: wb.project.revision, actor, content })
      await succeed(t(lang, '단계 산출물이 제출되었습니다. 이제 인간 게이트 검토를 진행하세요.', 'Stage artifact submitted for human gate review.'))
    })
  }

  const decide = async (decision: GateDecision): Promise<boolean> => {
    const { decisionReason: reason, decisionOutcome: outcome } = data
    if (!wb) return false
    if (!reason.trim()) {
      notify('error', t(lang, '검토 사유(Rationale)를 입력해야 합니다.', 'Please enter a review rationale.'))
      return false
    }
    const ok = await perform(`decide-${decision}`, 'Gate decision failed', async () => {
      await decideGate(wb.project.id, {
        revision: wb.project.revision,
        actor,
        decision,
        reason: reason.trim(),
        outcome: wb.project.stage === 'validation' && decision === 'accepted' ? outcome : 'not_evaluated',
      })
      await succeed(
        decision === 'accepted'
          ? t(lang, '게이트가 승인되어 다음 단계로 진행합니다.', 'Gate accepted; advanced to next stage.')
          : t(lang, '게이트 결정이 기록되었습니다.', 'Gate decision recorded.'),
      )
    })
    if (ok) {
      data.setDecisionReason('')
      data.setDecisionOutcome('not_evaluated')
    }
    return ok
  }

  const runMethod = async (method: string) => {
    if (!wb) return
    await perform(`run-${method}`, 'Analysis execution failed', async () => {
      const result = await runAnalysis(wb.project.id, { revision: wb.project.revision, actor, method })
      if (result.status === 'changes_requested') {
        notify('error', t(lang, '격리 분석이 실패했습니다. 기록된 오류를 확인하세요.', 'Isolated analysis failed. Inspect the recorded run error.'))
      } else {
        notify('success', t(lang, '격리 분석이 완료되어 G4 검토 대기 상태가 되었습니다.', 'Isolated analysis succeeded and is ready for G4 review.'))
      }
      await reloadAll()
    })
  }

  /** Called only from the holdout ConfirmDialog after its explicit acknowledgement checkbox. */
  const runReservedEvaluation = async (reservedSha256: string | null) => {
    if (!wb) return
    const method = wb.reserved_evaluation_action?.method ?? 'camels-eval-reserved'
    const stars = method === 'variable-stars-eval-reserved'
    await perform('run-reserved', 'Reserved evaluation failed', async () => {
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
            (stars
              ? t(lang, '예비 표본 평가 실행이 실패했습니다. 기록된 오류를 확인하세요.', 'Reserved-sample evaluation failed. Inspect the recorded evaluation error.')
              : t(lang, '예비 유역 평가 실행이 실패했습니다. 기록된 오류를 확인하세요.', 'Reserved-basin evaluation failed. Inspect the recorded evaluation error.')),
        )
      } else {
        notify(
          'success',
          stars
            ? t(lang, '예비 표본 독립 평가가 완료되어 불변 저널에 기록되었습니다.', 'Reserved-sample holdout evaluation succeeded and was recorded in the immutable journal.')
            : t(lang, '예비 유역 독립 평가가 완료되어 불변 저널에 기록되었습니다.', 'Reserved-basin holdout evaluation succeeded and was recorded in the immutable journal.'),
        )
      }
      await reloadAll()
    })
  }

  const suggest = async (provider: SuggestProvider, localAlias: string) => {
    const role = wb?.available_role
    if (!wb || !role) return
    await perform('suggest', 'Role suggestion failed', async () => {
      await invokeRoleSuggestion(wb.project.id, {
        revision: wb.project.revision,
        actor,
        role: role.role,
        provider,
        local_model: provider !== 'mock' && localAlias.trim() ? localAlias.trim() : null,
        retry_of: role.retry_of,
      })
      await succeed(t(lang, '모델 보조 제안이 기록되었습니다 (검증 전 제안).', 'Bounded role suggestion recorded (unverified).'))
    })
  }

  const revise = async (stage: string, reason: string, question: string): Promise<boolean> => {
    if (!wb) return false
    return perform('revise', 'Revise failed', async () => {
      await reviseStage(wb.project.id, {
        revision: wb.project.revision,
        actor,
        stage,
        reason: reason.trim(),
        question: stage === 'literature' && question.trim() ? question.trim() : undefined,
      })
      await succeed(
        t(lang, '선택한 단계가 재개되었습니다. 이후 단계 승인은 자동으로 과거 이력이 됩니다.', 'Stage reopened. Downstream approvals are preserved as historical records.'),
      )
    })
  }

  /** Called only from the export ConfirmDialog after the rights acknowledgement is ticked. */
  const approveExport = async (reason: string, confirmedRevision: number): Promise<boolean> => {
    if (!wb) return false
    return perform('approve-export', 'Export approval failed', async () => {
      // The acknowledged revision is sent as-is, so a concurrent change surfaces as a 409, never a silent approval.
      await approveLocalExport(wb.project.id, { revision: confirmedRevision, actor, reason: reason.trim(), rights_checked: true })
      await succeed(t(lang, '로컬 내보내기가 승인되었습니다.', 'Local export authorized for this revision.'))
    })
  }

  const writeExport = async (): Promise<ExportReceipt | null> => {
    if (!wb) return null
    let saved: ExportReceipt | null = null
    await perform('export', 'Bundle export failed', async () => {
      saved = await exportLocalBundle(wb.project.id, { revision: wb.project.revision })
      notify('success', t(lang, '검증된 로컬 JSON 번들이 저장되었습니다.', 'Verified local JSON bundle written to private exports.'))
    })
    return saved
  }

  const submitReproduction = async (report: ReproductionSubmission): Promise<boolean> => {
    if (!wb) return false
    return perform('reproduction', 'Failed to record reproduction report', async () => {
      await recordReproduction(wb.project.id, { revision: wb.project.revision, actor, report })
      await succeed(t(lang, '독립 재현 보고서가 불변 저널에 기록되었습니다.', 'Independent reproduction report recorded in the immutable journal.'))
    })
  }

  return {
    applyTemplate,
    submitArtifact,
    decide,
    runMethod,
    runReservedEvaluation,
    suggest,
    revise,
    approveExport,
    writeExport,
    submitReproduction,
  }
}

export type WorkbenchActions = ReturnType<typeof useWorkbenchActions>
