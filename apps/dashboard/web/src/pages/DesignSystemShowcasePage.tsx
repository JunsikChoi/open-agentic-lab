import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Inbox } from 'lucide-react'
import { AlertBanner, ConflictBanner, EmptyState, Skeleton, ToastStack } from '../design-system/primitives/feedback'
import type { AlertTone, ToastItem, ToastKind } from '../design-system/primitives/feedback'
import { ConfirmDialog, Drawer, FOCUS_RING, Modal } from '../design-system/primitives/overlay'
import type { ConfirmTone } from '../design-system/primitives/overlay'
import { t } from '../i18n'
import type { Lang } from '../types'

// Dev-only reference page. Every value on it is illustrative; it reads no lab data.
// Class names are written out in full so that Tailwind can generate them.

const SURFACES = [
  { token: '--bg-canvas', layer: 'Layer 0 · canvas', className: 'bg-canvas' },
  { token: '--bg-surface-1', layer: 'Layer 1 · cards', className: 'bg-surface-1' },
  { token: '--bg-surface-2', layer: 'Layer 2 · inset', className: 'bg-surface-2' },
  { token: '--bg-surface-subtle', layer: 'Subtle · tracks, hover', className: 'bg-surface-subtle' },
  { token: '--bg-elevated', layer: 'Overlay · elevated', className: 'bg-elevated' },
]

const TYPE_SCALE = [
  { name: 'display-lg · 28px', className: 'ods-display-lg' },
  { name: 'title-lg · 20px', className: 'ods-title-lg' },
  { name: 'title-md · 16px', className: 'ods-title-md' },
  { name: 'heading-sm · 14px', className: 'ods-heading-sm' },
  { name: 'body-md · 14px', className: 'ods-body-md' },
  { name: 'body-sm · 13px', className: 'ods-body-sm' },
  { name: 'label-md · 13px', className: 'ods-label-md' },
  { name: 'caption · 12px (min)', className: 'ods-caption' },
  { name: 'mono-data · 12.5px', className: 'ods-mono-data' },
]

const INTENTS = [
  { name: 'accent', className: 'bg-intent-accent-bg text-intent-accent-fg border-intent-accent-border' },
  { name: 'verified', className: 'bg-intent-verified-bg text-intent-verified-fg border-intent-verified-border' },
  { name: 'info', className: 'bg-intent-info-bg text-intent-info-fg border-intent-info-border' },
  { name: 'attention', className: 'bg-intent-attention-bg text-intent-attention-fg border-intent-attention-border' },
  { name: 'danger', className: 'bg-intent-danger-bg text-intent-danger-fg border-intent-danger-border' },
  { name: 'agent', className: 'bg-intent-agent-bg text-intent-agent-fg border-intent-agent-border' },
  { name: 'demo', className: 'ods-demo-hatch text-intent-demo-fg border-intent-demo-border' },
  { name: 'holdout', className: 'bg-intent-holdout-bg text-intent-holdout-fg border-intent-holdout-border' },
]

// Colour is always paired with a second channel: the series number and a dash pattern.
const VIZ = [
  { token: '--viz-series-1', swatch: 'bg-viz-series-1', dash: 'none' },
  { token: '--viz-series-2', swatch: 'bg-viz-series-2', dash: '8 4' },
  { token: '--viz-series-3', swatch: 'bg-viz-series-3', dash: '2 3' },
  { token: '--viz-series-4', swatch: 'bg-viz-series-4', dash: '10 3 2 3' },
  { token: '--viz-series-5', swatch: 'bg-viz-series-5', dash: '14 4' },
  { token: '--viz-series-6', swatch: 'bg-viz-series-6', dash: '4 2' },
  { token: '--viz-series-7', swatch: 'bg-viz-series-7', dash: '1 5' },
  { token: '--viz-series-8', swatch: 'bg-viz-series-8', dash: '12 3 2 3 2 3' },
  { token: '--viz-grid', swatch: 'bg-viz-grid', dash: '2 6' },
  { token: '--viz-axis', swatch: 'bg-viz-axis', dash: 'none' },
  { token: '--viz-baseline', swatch: 'bg-viz-baseline', dash: '6 6' },
]

const ALERTS: AlertTone[] = ['info', 'verified', 'attention', 'danger', 'agent', 'demo', 'holdout']

const BUTTON = `inline-flex min-h-[var(--touch-desktop-min)] cursor-pointer items-center rounded-lg border border-border-strong bg-surface-1 px-3 ods-label-md text-fg-primary hover:bg-surface-subtle pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border-default bg-surface-1 p-4 shadow-[var(--shadow-card)] sm:p-5">
      <h2 className="mb-4 ods-title-md">{title}</h2>
      {children}
    </section>
  )
}

type OverlayDemo = 'modal' | 'drawer-left' | 'drawer-right' | ConfirmTone | null

export function DesignSystemShowcasePage({ initialLang = 'ko' }: { initialLang?: Lang }) {
  const [lang, setLang] = useState<Lang>(initialLang)
  const [overlay, setOverlay] = useState<OverlayDemo>(null)
  const [nested, setNested] = useState(false)
  const [showConflict, setShowConflict] = useState(true)
  const [hidden, setHidden] = useState<AlertTone[]>([])
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextToast = useRef(1)
  const close = () => {
    setOverlay(null)
    setNested(false)
  }
  const addToast = (kind: ToastKind) => {
    const id = nextToast.current++
    const message = t(lang, `예시 알림 #${id} (${kind})`, `Example toast #${id} (${kind})`)
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }])
  }
  const confirmTone: ConfirmTone | null =
    overlay === 'accent' || overlay === 'attention' || overlay === 'danger' || overlay === 'holdout' ? overlay : null
  const confirmTitle: Record<ConfirmTone, string> = {
    accent: t(lang, '로컬 내보내기 승인', 'Approve local export'),
    attention: t(lang, '게이트 수정 요청', 'Request gate changes'),
    danger: t(lang, '초안 폐기', 'Discard draft'),
    holdout: t(lang, '예약 평가 표본 1회 실행', 'Run the reserved holdout once'),
  }
  const closeLabel = t(lang, '닫기', 'Close')

  return (
    <div className="min-h-screen bg-canvas p-4 text-fg-primary sm:p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="ods-display-lg">Open Agentic Lab · ODS v1.0</h1>
            <p className="ods-body-sm text-fg-secondary">
              {t(lang, 'Editorial Copper · Warm Archival Stone 개발용 쇼케이스', 'Editorial Copper · Warm Archival Stone developer showcase')}
            </p>
          </div>
          <button type="button" className={BUTTON} onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}>
            {lang === 'ko' ? 'English' : '한국어'}
          </button>
        </header>

        <AlertBanner tone="demo">
          {t(lang, '이 페이지의 모든 상태와 문구는 예시이며 실제 연구 증거가 아닙니다.', 'Every state and message on this page is illustrative, not research evidence.')}
        </AlertBanner>

        <Section title={t(lang, '표면 레이어', 'Surface layers')}>
          <ul className="grid gap-2 sm:grid-cols-5">
            {SURFACES.map((s) => (
              <li key={s.token} className={`rounded-lg border border-border-strong p-3 ${s.className}`}>
                <div className="ods-label-md">{s.layer}</div>
                <code className="break-all ods-mono-data text-fg-secondary">{s.token}</code>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t(lang, '타이포그래피 9단계', 'Nine-step type scale')}>
          <ul className="flex flex-col gap-2">
            {TYPE_SCALE.map((step) => (
              <li key={step.name} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className={step.className}>{t(lang, '관측 기록 0123.45', 'Observation record 0123.45')}</span>
                <code className="ods-mono-data text-fg-muted">{step.name}</code>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t(lang, '과학적 의미 톤 8종', 'Eight scientific intent tones')}>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {INTENTS.map((intent) => (
              <li key={intent.name} className={`rounded-lg border p-3 ods-label-md ${intent.className}`}>
                {intent.name}
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t(lang, '데이터 시각화 팔레트', 'Data visualization palette')}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {VIZ.map((v) => (
              <li key={v.token} className="flex items-center gap-3">
                <span aria-hidden="true" className={`h-6 w-6 shrink-0 rounded border border-border-strong ${v.swatch}`} />
                <svg aria-hidden="true" className="h-3 w-24 shrink-0" viewBox="0 0 96 12">
                  <line x1="0" y1="6" x2="96" y2="6" stroke={`var(${v.token})`} strokeWidth="3" strokeDasharray={v.dash} />
                </svg>
                <code className="ods-mono-data">{v.token}</code>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={t(lang, '오버레이', 'Overlays')}>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} onClick={() => setOverlay('modal')}>Modal</button>
            <button type="button" className={BUTTON} onClick={() => setOverlay('drawer-left')}>Drawer · left</button>
            <button type="button" className={BUTTON} onClick={() => setOverlay('drawer-right')}>Drawer · right</button>
            {(Object.keys(confirmTitle) as ConfirmTone[]).map((tone) => (
              <button key={tone} type="button" className={BUTTON} onClick={() => setOverlay(tone)}>
                ConfirmDialog · {tone}
              </button>
            ))}
          </div>
        </Section>

        <Section title={t(lang, '피드백', 'Feedback')}>
          <div className="flex flex-col gap-3">
            {ALERTS.filter((tone) => !hidden.includes(tone)).map((tone) => (
              <AlertBanner
                key={tone}
                tone={tone}
                title={`AlertBanner · ${tone}`}
                onDismiss={() => setHidden((prev) => [...prev, tone])}
                dismissLabel={`${closeLabel} · ${tone}`}
              >
                {t(lang, '예시 배너 문구입니다.', 'Example banner copy.')}
              </AlertBanner>
            ))}
            {showConflict ? (
              <ConflictBanner
                lang={lang}
                message="example: expected revision 3, found 4"
                onReload={() => addToast('info')}
                onDismiss={() => setShowConflict(false)}
              />
            ) : null}
            <button
              type="button"
              className={`${BUTTON} self-start`}
              onClick={() => {
                setHidden([])
                setShowConflict(true)
              }}
            >
              {t(lang, '배너 다시 보기', 'Restore banners')}
            </button>
            <div className="flex flex-wrap gap-2">
              {(['success', 'error', 'info'] as const).map((kind) => (
                <button key={kind} type="button" className={BUTTON} onClick={() => addToast(kind)}>
                  Toast · {kind}
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Skeleton variant="text" />
              <Skeleton variant="card" />
              <Skeleton variant="bar" lines={2} />
            </div>
            <EmptyState
              icon={<Inbox className="h-5 w-5" />}
              title={t(lang, '기록이 없습니다', 'No records yet')}
              description={t(lang, '첫 연구 질문을 만들면 여기에 표시됩니다.', 'Create a first research question to see it here.')}
              action={<button type="button" className={BUTTON} onClick={() => setOverlay('modal')}>{t(lang, '예시 열기', 'Open example')}</button>}
            />
          </div>
        </Section>
      </div>

      <Modal
        open={overlay === 'modal'}
        onClose={close}
        closeLabel={closeLabel}
        title="Modal"
        subtitle={t(lang, 'Tab 순환 · Escape · 포커스 복원', 'Tab cycle · Escape · focus restoration')}
        footer={<button type="button" className={BUTTON} onClick={close}>{closeLabel}</button>}
      >
        <label className="flex flex-col gap-1 ods-label-md">
          {t(lang, '메모', 'Note')}
          <input className={`min-h-[var(--input-height-md)] rounded-lg border border-border-strong bg-surface-1 px-3 ods-body-md ${FOCUS_RING}`} />
        </label>
      </Modal>

      <Drawer
        open={overlay === 'drawer-left' || overlay === 'drawer-right'}
        side={overlay === 'drawer-left' ? 'left' : 'right'}
        onClose={close}
        closeLabel={closeLabel}
        title="Drawer"
        subtitle={t(lang, '중첩 대화상자 지원', 'Supports a nested dialog')}
      >
        <button type="button" className={BUTTON} onClick={() => setNested(true)}>
          {t(lang, '중첩 확인 열기', 'Open nested confirm')}
        </button>
        <ConfirmDialog
          open={nested}
          tone="danger"
          title={confirmTitle.danger}
          confirmLabel={t(lang, '폐기', 'Discard')}
          cancelLabel={t(lang, '취소', 'Cancel')}
          closeLabel={closeLabel}
          onConfirm={() => setNested(false)}
          onClose={() => setNested(false)}
        />
      </Drawer>

      <ConfirmDialog
        open={confirmTone !== null}
        tone={confirmTone ?? 'accent'}
        title={confirmTitle[confirmTone ?? 'accent']}
        confirmLabel={t(lang, '확인 (예시)', 'Confirm (example)')}
        cancelLabel={t(lang, '취소', 'Cancel')}
        closeLabel={closeLabel}
        requireCheckLabel={
          confirmTone === 'holdout'
            ? t(lang, '이 평가는 한 번만 실행할 수 있음을 확인했습니다.', 'I understand this evaluation can run only once.')
            : undefined
        }
        onConfirm={() => {
          close()
          addToast('info')
        }}
        onClose={close}
      >
        {t(lang, '예시 대화상자이며 아무 것도 실행하지 않습니다.', 'This is an example dialog; nothing is executed.')}
      </ConfirmDialog>

      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))} dismissLabel={closeLabel} />
    </div>
  )
}

export default DesignSystemShowcasePage
