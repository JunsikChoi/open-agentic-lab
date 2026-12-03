import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Compass, FileSearch, FolderPlus, ShieldAlert, ShieldCheck } from 'lucide-react'
import { actionName, stageName, STAGES_LABEL, t } from '../i18n'
import type { Lang, WorkspaceSnapshot } from '../types'
import { Badge, Button, FOCUS_RING, LinkButton, Surface, type BadgeTone } from '../design-system'

export type AttentionKind = 'gate' | 'checksum' | 'prepared' | 'next'

export interface AttentionItem {
  kind: AttentionKind
  priority: number
  badge: string
  tone: BadgeTone
  title: string
  subtitle: string
  to: string
}

/** Prioritised operator queue: human gates and checksum failures first, prepared inputs next, then routine next steps. */
export function buildAttentionItems(workspace: WorkspaceSnapshot, lang: Lang): AttentionItem[] {
  const items: AttentionItem[] = []
  for (const p of workspace.projects) {
    if (p.status === 'review_pending') {
      items.push({
        kind: 'gate',
        priority: 0,
        badge: STAGES_LABEL[p.stage]?.gate ?? p.stage,
        tone: 'attention',
        title: p.title,
        subtitle: `${stageName(p.stage, lang)} · ${actionName(p.next_action, lang)}`,
        to: `/projects/${p.id}`,
      })
    } else if (p.status !== 'paused' && p.status !== 'rejected') {
      items.push({
        kind: 'next',
        priority: 2,
        badge: stageName(p.stage, lang),
        tone: 'info',
        title: p.title,
        subtitle: actionName(p.next_action, lang),
        to: `/projects/${p.id}`,
      })
    }
  }
  for (const input of workspace.inputs) {
    if (input.next_action === 'check_input') {
      items.push({
        kind: 'checksum',
        priority: 0,
        badge: t(lang, '원본 점검', 'Checksum'),
        tone: 'danger',
        title: input.title[lang],
        subtitle: actionName(input.next_action, lang),
        to: '/inputs',
      })
    } else if (input.next_action === 'review_candidate') {
      items.push({
        kind: 'prepared',
        priority: 1,
        badge: t(lang, '준비 완료', 'Prepared'),
        tone: 'info',
        title: input.title[lang],
        subtitle: actionName(input.next_action, lang),
        to: `/discover?candidate=${encodeURIComponent(input.candidate_id)}`,
      })
    }
  }
  return items.sort((a, b) => a.priority - b.priority)
}

const CTA: Record<Exclude<AttentionKind, 'next'>, { ko: string; en: string }> = {
  gate: { ko: '검토 및 결정', en: 'Inspect & Decide' },
  checksum: { ko: '원본 점검', en: 'Check Input' },
  prepared: { ko: '후보 선별', en: 'Triage Candidate' },
}

/** Above-the-fold strip of decisions only a human can make; never styled as verified evidence. */
export function ActionHero({ items, lang }: { items: AttentionItem[]; lang: Lang }) {
  const urgent = items.filter((item) => item.kind !== 'next')
  const gates = urgent.filter((item) => item.kind === 'gate').length
  const checksums = urgent.filter((item) => item.kind === 'checksum').length
  const prepared = urgent.filter((item) => item.kind === 'prepared').length
  const pending = urgent.length > 0
  const headingId = 'workspace-hero-heading'

  return (
    <section
      aria-labelledby={headingId}
      data-pending={pending ? 'true' : 'false'}
      className={`rounded-xl border p-4 shadow-[var(--shadow-card)] sm:p-5 ${
        pending ? 'border-intent-attention-border bg-intent-attention-bg' : 'border-border-default bg-surface-1'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
              pending ? 'border-intent-attention-border bg-surface-1 text-intent-attention-fg' : 'border-border-default bg-surface-2 text-fg-muted'
            }`}
          >
            {pending ? <ShieldAlert className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <h2 id={headingId} className={`ods-title-md ${pending ? 'text-intent-attention-fg' : 'text-fg-primary'}`}>
              {pending
                ? t(lang, `인간 결정 대기 ${urgent.length}건`, `${urgent.length} human decision${urgent.length === 1 ? '' : 's'} waiting`)
                : t(lang, '대기 중인 인간 결정이 없습니다', 'No human decisions waiting')}
            </h2>
            <p className="mt-0.5 ods-body-sm text-fg-secondary">
              {pending
                ? t(
                    lang,
                    '게이트 승인, 원본 체크섬 오류, 준비된 후보는 사람이 직접 확인해야 다음 단계로 진행됩니다.',
                    'Gate reviews, checksum errors and prepared candidates advance only after a person inspects them.',
                  )
                : t(
                    lang,
                    '승인 대기 게이트나 체크섬 오류가 없습니다. 이는 과학적 검증 완료를 뜻하지 않습니다.',
                    'No gates or checksum errors are waiting. This is not a claim of scientific verification.',
                  )}
            </p>
          </div>
        </div>
        {pending && (
          <div className="flex flex-wrap gap-1.5">
            {gates > 0 && <Badge tone="attention">{t(lang, `게이트 ${gates}`, `Gates ${gates}`)}</Badge>}
            {checksums > 0 && <Badge tone="danger">{t(lang, `체크섬 ${checksums}`, `Checksum ${checksums}`)}</Badge>}
            {prepared > 0 && <Badge tone="info">{t(lang, `준비 자료 ${prepared}`, `Prepared ${prepared}`)}</Badge>}
          </div>
        )}
      </div>

      {pending && (
        <ul className="mt-4 grid gap-2 md:grid-cols-2">
          {urgent.slice(0, 4).map((item, idx) => {
            const cta = CTA[item.kind as Exclude<AttentionKind, 'next'>]
            return (
              <li
                key={`${item.kind}-${item.to}-${idx}`}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border-default bg-surface-1 px-3 py-2.5"
              >
                <div className="min-w-0 grow basis-48">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge tone={item.tone}>{item.badge}</Badge>
                    <span className="truncate ods-heading-sm text-fg-primary">{item.title}</span>
                  </div>
                  <p className="mt-0.5 truncate ods-caption text-fg-muted">{item.subtitle}</p>
                </div>
                <LinkButton to={item.to} size="md" variant={item.kind === 'gate' ? 'primary' : 'secondary'} rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                  {t(lang, cta.ko, cta.en)}
                </LinkButton>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Three-step first-run guide shown while the workspace has few or no studies. */
export function OnboardingStrip({ lang, onCreate }: { lang: Lang; onCreate: () => void }) {
  const steps = [
    {
      icon: Compass,
      title: t(lang, '후보 질문 살펴보기', 'Explore a candidate'),
      body: t(lang, '출처가 있는 후보 브리프를 비교합니다.', 'Compare source-backed candidate briefs.'),
      action: <LinkButton to="/discover" variant="secondary">{t(lang, '후보 탐색', 'Open Discovery')}</LinkButton>,
    },
    {
      icon: FolderPlus,
      title: t(lang, '반증 가능한 질문으로 연구 개설', 'Open a falsifiable study'),
      body: t(lang, '허용된 실증 분야에서 질문을 기록합니다.', 'Record a question in a permitted empirical domain.'),
      action: (
        <Button variant="secondary" onClick={onCreate}>
          {t(lang, '연구 시작하기', 'Start a Study')}
        </Button>
      ),
    },
    {
      icon: ShieldCheck,
      title: t(lang, 'G1 게이트 검토 제출', 'Submit for G1 review'),
      body: t(lang, '모든 단계는 사람의 승인 후에만 진행됩니다.', 'Every stage advances only after human review.'),
      action: <LinkButton to="/reviews" variant="ghost">{t(lang, '승인 대기열', 'Review Queue')}</LinkButton>,
    },
  ]
  return (
    <Surface as="section" layer={2} padded aria-labelledby="workspace-onboarding-heading">
      <div className="flex items-center gap-2">
        <FileSearch aria-hidden="true" className="h-4 w-4 text-accent" />
        <h2 id="workspace-onboarding-heading" className="ods-heading-sm text-fg-primary">
          {t(lang, '세 단계로 시작하기', 'Get started in three steps')}
        </h2>
      </div>
      <ol className="mt-3 grid gap-3 md:grid-cols-3">
        {steps.map((step, idx) => {
          const Icon = step.icon
          return (
            <li key={idx} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border-default bg-surface-1 p-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-intent-accent-bg ods-caption font-semibold text-intent-accent-fg tabular-nums">
                  {idx + 1}
                </span>
                <Icon aria-hidden="true" className="h-4 w-4 text-fg-muted" />
                <span className="min-w-0 ods-heading-sm text-fg-primary">{step.title}</span>
              </div>
              <p className="ods-body-sm text-fg-secondary">{step.body}</p>
              <div className="mt-auto">{step.action}</div>
            </li>
          )
        })}
      </ol>
    </Surface>
  )
}

/** Stage counts as neutral filters: a count at a stage is the next activity, not a passed gate. */
export function StagePipeline({ lang, counts }: { lang: Lang; counts: Record<string, number> }) {
  return (
    <nav aria-label={t(lang, '단계별 필터', 'Filter by stage')} className="flex flex-wrap gap-1.5">
      {Object.keys(STAGES_LABEL).map((stage) => (
        <Link
          key={stage}
          to={`/projects?stage=${stage}`}
          className={`inline-flex min-h-[var(--touch-desktop-min)] items-center gap-1.5 rounded-lg border border-border-default bg-surface-2 px-2.5 ods-caption text-fg-secondary transition hover:border-border-strong hover:bg-surface-subtle hover:text-fg-primary pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
        >
          <span className="font-mono font-semibold text-fg-muted">{STAGES_LABEL[stage].gate}</span>
          <span>{stageName(stage, lang)}</span>
          <span className="rounded bg-surface-1 px-1.5 font-mono font-semibold text-fg-primary tabular-nums">{counts[stage] ?? 0}</span>
        </Link>
      ))}
    </nav>
  )
}
