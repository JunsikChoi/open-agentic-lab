import { ArrowRight, CheckSquare, XSquare } from 'lucide-react'
import { t } from '../../i18n'
import type { Lang } from '../../types'
import { Badge, Button, Stepper } from '../../design-system'
import type { StepperState, StepperStep } from '../../design-system'

export const ARXIV_SECTION_IDS = {
  search: 'arxiv-step-search',
  papers: 'arxiv-step-papers',
  synthesis: 'arxiv-step-synthesis',
  triage: 'arxiv-step-triage',
} as const

export function scrollToSection(id: string, focusSelector?: string) {
  const el = document.getElementById(id)
  el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  if (focusSelector) {
    const target = document.querySelector<HTMLElement>(focusSelector)
    target?.focus({ preventScroll: true })
  }
}

export interface ArxivProgressInput {
  hasOkSnapshot: boolean
  selectedCount: number
  lastRunFailed: boolean
  pendingReviewCount: number
}

/** Derive the 3-step state. Step 3 is never "done": synthesized output stays an unverified proposal. */
export function arxivStepStates({ hasOkSnapshot, selectedCount, lastRunFailed, pendingReviewCount }: ArxivProgressInput): [
  StepperState,
  StepperState,
  StepperState,
] {
  const step1: StepperState = hasOkSnapshot ? 'done' : 'current'
  const step2: StepperState = !hasOkSnapshot ? 'upcoming' : selectedCount > 0 ? 'done' : 'current'
  let step3: StepperState = hasOkSnapshot && selectedCount > 0 ? 'current' : 'upcoming'
  if (pendingReviewCount > 0) step3 = 'attention'
  if (lastRunFailed) step3 = 'blocked'
  return [step1, step2, step3]
}

export function DiscoveryStepper({ lang, input }: { lang: Lang; input: ArxivProgressInput }) {
  const [s1, s2, s3] = arxivStepStates(input)
  const steps: StepperStep[] = [
    {
      id: 'search',
      label: t(lang, '1. 분야 선택 · arXiv 검색', '1. Domain & arXiv Search'),
      state: s1,
      onClick: () => scrollToSection(ARXIV_SECTION_IDS.search),
    },
    {
      id: 'select',
      label: t(lang, '2. 논문 선택', '2. Select Papers'),
      state: s2,
      onClick: () => scrollToSection(ARXIV_SECTION_IDS.papers),
    },
    {
      id: 'synthesize',
      label: t(lang, '3. LLM 공백 합성 · 트리아지', '3. LLM Gap Synthesis & Triage'),
      state: s3,
      onClick: () => scrollToSection(s3 === 'attention' ? ARXIV_SECTION_IDS.triage : ARXIV_SECTION_IDS.synthesis),
    },
  ]
  return (
    <div className="space-y-1.5">
      <Stepper steps={steps} ariaLabel={t(lang, 'Discovery 2.0 진행 단계', 'Discovery 2.0 progress')} />
      {input.pendingReviewCount > 0 && (
        <p className="ods-caption text-intent-attention-fg">
          {t(
            lang,
            `연구자 검토 대기 중인 미검증 제안 ${input.pendingReviewCount}건`,
            `${input.pendingReviewCount} unverified proposal(s) awaiting human triage`,
          )}
        </p>
      )}
    </div>
  )
}

/** Bottom sticky selection bar for step 2 → 3. Its CTA name intentionally differs from the synthesize button. */
export function SelectionBar({
  lang,
  selected,
  total,
  onSelectAll,
  onClear,
  onContinue,
}: {
  lang: Lang
  selected: number
  total: number
  onSelectAll: () => void
  onClear: () => void
  onContinue: () => void
}) {
  return (
    <div
      role="region"
      aria-label={t(lang, '논문 선택 막대', 'Paper selection bar')}
      data-testid="arxiv-selection-bar"
      className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-strong bg-elevated px-4 py-2.5 shadow-[var(--shadow-popover)]"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge tone={selected > 0 ? 'accent' : 'neutral'} className="font-mono">
          {selected} / {total}
        </Badge>
        <span className="ods-label-md text-fg-primary">
          {selected > 0 ? t(lang, '편 선택됨 · 합성 입력', 'selected for synthesis') : t(lang, '선택된 논문 없음', 'No papers selected')}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="ghost" leftIcon={<CheckSquare className="h-3.5 w-3.5" />} disabled={selected === total} onClick={onSelectAll}>
          {t(lang, '전체 선택', 'Select All')}
        </Button>
        <Button size="sm" variant="ghost" leftIcon={<XSquare className="h-3.5 w-3.5" />} disabled={selected === 0} onClick={onClear}>
          {t(lang, '선택 해제', 'Clear')}
        </Button>
        <Button size="sm" variant="primary" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} disabled={selected === 0} onClick={onContinue}>
          {t(lang, 'LLM 공백 합성으로 이동', 'Continue to Gap Synthesis')}
        </Button>
      </div>
    </div>
  )
}
