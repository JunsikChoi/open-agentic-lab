import { Link } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, RotateCcw } from 'lucide-react'
import type { Lang, ProjectWorkbench } from '../../types'
import { domainName, stageName, statusName, t } from '../../i18n'
import { Badge, Button, FOCUS_RING, HashChip, Stepper, Surface, statusTone } from '../../design-system'
import type { StepperState, StepperStep } from '../../design-system'
import { knownProviderCost } from './derive'
import { honestTone } from './IndependentReproductionCard'

export function StudyHeader({
  wb,
  isL3,
  lang,
  onRevise,
  onInspect,
}: {
  wb: ProjectWorkbench
  isL3: boolean
  lang: Lang
  onRevise: () => void
  onInspect: (id: string) => void
}) {
  const { project, evidence, accounting } = wb
  // Synthetic walkthroughs are never stamped as L3, even if a payload were to claim it.
  const showL3 = isL3 && !evidence.synthetic
  const cost = knownProviderCost(accounting)
  const dt = 'ods-caption uppercase tracking-wider text-fg-muted'
  const dd = 'm-0 mt-0.5 ods-mono-data font-semibold text-fg-primary'

  return (
    <>
      <Surface as="section" padded className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/projects"
            className={`inline-flex min-h-[var(--touch-desktop-min)] items-center gap-1.5 rounded-md ods-label-md text-fg-secondary hover:text-fg-primary pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            <span>{t(lang, '연구 프로젝트 목록', 'All Projects')}</span>
          </Link>
          <HashChip hash={project.id} label="PROJECT" />
        </div>
        <p className="ods-body-md text-fg-secondary [overflow-wrap:anywhere]">
          <span className="ods-caption uppercase tracking-wider text-fg-muted">{t(lang, '연구 질문', 'Research question')} · </span>
          {project.question}
        </p>
      </Surface>

      {/* Sticky study context only on wide and tall viewports, so it never hides the workspace on short screens. */}
      <section
        aria-label={t(lang, '연구 상태 요약', 'Study status summary')}
        className="z-10 space-y-3 rounded-xl border border-border-default bg-surface-1 px-4 py-3 shadow-[var(--shadow-card)] [@media(min-width:1024px)_and_(min-height:820px)]:sticky [@media(min-width:1024px)_and_(min-height:820px)]:top-[var(--header-height)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-72">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{domainName(project.domain, lang)}</Badge>
              <Badge
                tone={evidence.synthetic ? 'demo' : showL3 || evidence.level === 'L2' ? 'verified' : 'info'}
                icon={showL3 ? <CheckCircle2 className="h-3 w-3" /> : undefined}
              >
                {lang === 'ko' ? evidence.label_ko : evidence.label_en}
              </Badge>
              <Badge tone={honestTone(statusTone(project.status), evidence.synthetic)}>{statusName(project.status, lang)}</Badge>
              <span className="ods-mono-data text-fg-muted">rev {project.revision}</span>
            </div>
            <h1 title={project.title} className="mt-1.5 line-clamp-2 ods-title-lg text-fg-primary [overflow-wrap:anywhere]">{project.title}</h1>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <dl className="m-0 flex min-w-0 flex-wrap gap-x-5 gap-y-1 rounded-lg border border-border-subtle bg-surface-2 px-3 py-2">
              <div className="min-w-0">
                <dt className={dt}>{t(lang, '모델 호출 예산', 'Role Calls')}</dt>
                <dd className={dd}>{accounting.total_calls} / {accounting.max_project_calls}</dd>
              </div>
              <div className="min-w-0">
                <dt className={dt}>{t(lang, '기록된 모델 비용', 'Provider Fees')}</dt>
                {/* Unpriced provider usage is shown as Unknown, never as $0. */}
                <dd className={dd}>{cost !== null ? `USD ${cost}` : t(lang, '미확인', 'Unknown')}</dd>
              </div>
            </dl>
            <Button variant="secondary" onClick={onRevise} leftIcon={<RotateCcw className="h-4 w-4" />}>
              {t(lang, '단계 재개 / 수정', 'Reopen / Revise Stage')}
            </Button>
          </div>
        </div>
        <GateStepper wb={wb} lang={lang} onInspect={onInspect} />
      </section>
    </>
  )
}

function stepState(stageState: string, isCurrent: boolean, status: string, hasAccepted: boolean): StepperState {
  if (stageState === 'accepted') return 'done'
  if (isCurrent) {
    if (status === 'review_pending' || status === 'changes_requested') return 'attention'
    if (status === 'paused' || status === 'rejected') return 'blocked'
    return 'current'
  }
  if (stageState === 'completed') return hasAccepted ? 'done' : 'attention'
  return 'upcoming'
}

/** Every G1–G7 gate with its status; wraps rather than scrolls so no gate is hidden. */
function GateStepper({ wb, lang, onInspect }: { wb: ProjectWorkbench; lang: Lang; onInspect: (id: string) => void }) {
  const { project, stages } = wb
  const steps: StepperStep[] = stages.map((s) => {
    const isCurrent = s.id === project.stage
    const rid = s.active_record_id || s.accepted_record_id
    return {
      id: s.id,
      gate: s.gate ?? undefined,
      label: stageName(s.id, lang),
      state: stepState(s.state, isCurrent, project.status, Boolean(s.accepted_record_id)),
      onClick: rid ? () => onInspect(rid) : undefined,
    }
  })
  return <Stepper steps={steps} ariaLabel={t(lang, '연구 단계 파이프라인 (G1–G7)', 'Research gate pipeline (G1–G7)')} />
}
