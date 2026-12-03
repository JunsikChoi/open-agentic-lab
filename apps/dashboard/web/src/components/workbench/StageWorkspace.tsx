import { PauseCircle } from 'lucide-react'
import type { Lang, ProjectWorkbench } from '../../types'
import { t } from '../../i18n'
import { Button, Panel } from '../../design-system'
import { AnalysisMetricsChart } from '../Charts'
import { IndependentReproductionCard } from './IndependentReproductionCard'
import { ReservedBasinEvaluationCard } from './ReservedBasinEvaluationCard'
import { AgentAssistPanel, RecordedSuggestions } from './AgentAssistPanel'
import { ExportPanel } from './ExportPanel'
import { GateReviewPanel } from './GateReviewPanel'
import { InspectorRail } from './InspectorRail'
import { AnalysisPanel, StageSubmissionForm } from './StageSubmissionForm'
import type { WorkbenchView } from './derive'
import type { WorkbenchActions } from './useWorkbenchActions'
import type { WorkbenchData } from './useWorkbenchData'

interface WorkspaceProps {
  wb: ProjectWorkbench
  view: WorkbenchView
  data: WorkbenchData
  actions: WorkbenchActions
  lang: Lang
  actor: string
  providerSettings: Parameters<typeof AgentAssistPanel>[0]['settings']
  onInspect: (id: string) => void
  onOpenManifest: () => void
}

function PrimaryColumn({ wb, view, data, actions, lang, onInspect, onOpenManifest }: WorkspaceProps) {
  const { project } = wb
  const { busy } = data
  const halted = project.status === 'paused' || project.status === 'rejected'
  const run = view.latestAnalysisRun
  return (
    <div className="min-w-0 space-y-5">
      {halted && (
        <div className="flex items-start gap-3 rounded-xl border border-intent-attention-border bg-intent-attention-bg px-4 py-3 text-intent-attention-fg">
          <PauseCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <div className="ods-heading-sm">{t(lang, '연구가 일시 중지 또는 반려 상태입니다', 'Study is Paused or Rejected')}</div>
            <p className="ods-body-sm">
              {t(
                lang,
                '계속 진행하려면 상단의 "단계 재개 / 수정" 버튼을 통해 사유를 기록하고 단계를 다시 여세요. 이전 기록은 그대로 보존됩니다.',
                'Use "Reopen / Revise Stage" above with a recorded reason to resume. Prior decisions remain preserved.',
              )}
            </p>
          </div>
        </div>
      )}

      {project.status === 'review_pending' && view.activeStageRecord && (
        <GateReviewPanel
          stage={project.stage}
          record={view.activeStageRecord}
          lang={lang}
          busy={busy}
          reason={data.decisionReason}
          outcome={data.decisionOutcome}
          onReasonChange={data.setDecisionReason}
          onOutcomeChange={data.setDecisionOutcome}
          onInspect={onInspect}
          onDecide={actions.decide}
        />
      )}

      {project.stage === 'analysis' && !halted && (
        <AnalysisPanel wb={wb} lang={lang} busy={busy} onRun={(m) => void actions.runMethod(m)} />
      )}

      {view.editableStage && (
        <StageSubmissionForm
          wb={wb}
          formState={data.formState}
          setFormState={data.setFormState}
          claims={data.structuredClaims}
          setClaims={data.setStructuredClaims}
          lang={lang}
          busy={busy}
          onTemplate={actions.applyTemplate}
          onSubmit={actions.submitArtifact}
        />
      )}

      {project.stage === 'ready' && (
        <ExportPanel
          wb={wb}
          exportKind={view.exportKind}
          lang={lang}
          busy={busy}
          onApprove={actions.approveExport}
          onWrite={actions.writeExport}
          onOpenManifest={onOpenManifest}
        />
      )}

      {(wb.reserved_evaluation_action || view.reservedEvaluations.length > 0) && (
        <ReservedBasinEvaluationCard
          action={wb.reserved_evaluation_action}
          evaluations={view.reservedEvaluations}
          lang={lang}
          busy={busy === 'run-reserved'}
          onSelectRecord={onInspect}
          onRunEvaluation={actions.runReservedEvaluation}
        />
      )}

      {run && run.payload.result && project.stage !== 'analysis' && (
        <Panel
          title={t(lang, '최근 격리 분석 측정 결과', 'Latest Isolated Analysis Result')}
          action={
            <Button variant="ghost" onClick={() => onInspect(run.id)}>
              {t(lang, '실행 영수증 보기 →', 'Inspect receipt →')}
            </Button>
          }
        >
          <AnalysisMetricsChart result={run.payload.result} evidenceClass={run.payload.evidence_class} lang={lang} />
        </Panel>
      )}
    </div>
  )
}

/** Stage tab: primary workspace on the left, evidence & gate inspector rail on the right (stacked below xl). */
export function StageWorkspace(props: WorkspaceProps) {
  const { wb, view, data, actions, lang, actor, providerSettings, onInspect } = props
  return (
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <PrimaryColumn {...props} />
      <aside className="min-w-0 space-y-5" aria-label={t(lang, '근거 및 게이트 검사 패널', 'Evidence and gate inspector rail')}>
        <InspectorRail wb={wb} view={view} lang={lang} onInspect={onInspect} />
        <AgentAssistPanel
          role={wb.available_role}
          settings={providerSettings}
          lang={lang}
          busy={data.busy}
          onSuggest={(provider, alias) => void actions.suggest(provider, alias)}
        />
        {view.showReproductionCard && (
          <IndependentReproductionCard
            reproductions={view.reproductions}
            analysisRuns={view.succeededAnalysisRuns}
            defaultAnalysisRunId={view.defaultAnalysisRunId}
            defaultDatasetSha={view.defaultDatasetSha}
            evidenceLevel={wb.evidence.level}
            isSynthetic={wb.evidence.synthetic}
            actor={actor}
            lang={lang}
            busy={data.busy === 'reproduction'}
            onSelectRecord={onInspect}
            onSubmitReport={actions.submitReproduction}
          />
        )}
        <RecordedSuggestions records={view.recentSuggestions} lang={lang} onInspect={onInspect} />
      </aside>
    </div>
  )
}
