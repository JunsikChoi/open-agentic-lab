import { Bot, FileCheck2, Link2, ShieldAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { LabRecord, Lang } from '../../types'
import { fieldName, REPRODUCTION_OUTCOME_LABEL, t } from '../../i18n'
import { Badge, FOCUS_RING, HashChip, KeyValueList, statusTone } from '../../design-system'
import { displayValue } from './records'
import { honestTone } from './IndependentReproductionCard'
import type { RecordRef } from './records'

function SectionHeading({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 ods-label-md text-fg-primary">
      <span aria-hidden="true" className="inline-flex shrink-0 text-fg-muted">{icon}</span>
      <span>{children}</span>
    </div>
  )
}

export function ProviderRunSection({ payload, lang }: { payload: Record<string, any>; lang: Lang }) {
  const unknown = t(lang, '미확인', 'Unknown')
  return (
    <section className="space-y-3 rounded-xl border border-dashed border-intent-agent-border bg-intent-agent-bg p-4 text-intent-agent-fg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 ods-label-md">
          <Bot aria-hidden="true" className="h-4 w-4" />
          <span>{t(lang, '검증 전 모델 제안 (근거 아님)', 'Unverified Model Suggestion (Not Evidence)')}</span>
        </span>
        <span className="ods-mono-data [overflow-wrap:anywhere]">{payload.provider} · {payload.model}</span>
      </div>
      <div className="ods-caption font-bold">UNVERIFIED LLM PROPOSAL</div>
      {payload.status === 'succeeded' && payload.output?.suggestion && (
        <p className="rounded-lg border border-intent-agent-border bg-surface-1 p-3 ods-body-sm text-fg-primary [overflow-wrap:anywhere]">
          {payload.output.suggestion}
        </p>
      )}
      {payload.status === 'stale' && (
        <p className="flex items-center gap-1.5 ods-body-sm text-intent-danger-fg">
          <ShieldAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{t(lang, '호출 도중 프로젝트 리비전이 변경되어 응답이 폐기되었습니다.', 'Project revision changed while running; returned text was discarded.')}</span>
        </p>
      )}
      <KeyValueList
        columns={2}
        items={[
          { key: 'in', label: t(lang, '입력 토큰', 'Input Tokens'), value: payload.input_tokens ?? unknown, mono: true },
          { key: 'out', label: t(lang, '출력 토큰', 'Output Tokens'), value: payload.output_tokens ?? unknown, mono: true },
          {
            key: 'dur',
            label: t(lang, '소요 시간', 'Duration'),
            value: payload.duration_ms != null ? `${payload.duration_ms} ms` : unknown,
            mono: true,
          },
          {
            key: 'fee',
            label: t(lang, '실제 비용', 'Actual Fee'),
            value: payload.actual_cost_usd != null ? `USD ${payload.actual_cost_usd}` : unknown,
            mono: true,
          },
        ]}
      />
    </section>
  )
}

export function ReproductionSection({ payload, lang }: { payload: Record<string, any>; lang: Lang }) {
  const items = [
    { key: 'who', label: t(lang, '재현 수행자', 'Reproducer'), value: payload.reproducer ?? '—', mono: true },
    ...(payload.method_sha256 ? [{ key: 'm', label: 'Method SHA-256', value: <HashChip hash={payload.method_sha256} /> }] : []),
    ...(payload.dataset_sha256 ? [{ key: 'd', label: 'Dataset SHA-256', value: <HashChip hash={payload.dataset_sha256} /> }] : []),
  ]
  const demo = payload.evidence_class === 'demo'
  const metrics = payload.metrics && typeof payload.metrics === 'object' ? Object.entries(payload.metrics) : []
  return (
    <section className="space-y-3 rounded-xl border border-border-default bg-surface-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="ods-label-md text-fg-primary">{t(lang, '독립 재현 결과', 'Independent Reproduction Outcome')}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={honestTone(statusTone(payload.outcome), demo)}>{REPRODUCTION_OUTCOME_LABEL[payload.outcome]?.[lang] ?? payload.outcome}</Badge>
          <Badge tone={honestTone(payload.independent_data ? 'verified' : 'attention', demo)}>
            {payload.independent_data ? t(lang, '독립 데이터 사용', 'Independent Data') : t(lang, '동일 데이터 재실행', 'Same Dataset')}
          </Badge>
          {demo && <Badge tone="demo">SYNTHETIC DEMO</Badge>}
        </div>
      </div>
      <KeyValueList columns={2} items={items} />
      {payload.notes && (
        <p className="rounded-lg border border-border-subtle bg-surface-1 p-3 ods-body-sm text-fg-secondary [overflow-wrap:anywhere]">
          {payload.notes}
        </p>
      )}
      {metrics.length > 0 && (
        <dl className="m-0 rounded-lg border border-border-subtle bg-surface-1 p-3">
          {metrics.map(([k, v]) => (
            <div key={k} className="flex min-w-0 items-center justify-between gap-2 py-0.5 ods-mono-data">
              <dt className="min-w-0 text-fg-muted [overflow-wrap:anywhere]">{k}</dt>
              <dd className="m-0 font-semibold text-fg-primary">{String(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

export function ArtifactContentSection({ content, lang }: { content: Record<string, any>; lang: Lang }) {
  return (
    <section className="space-y-2.5">
      <SectionHeading icon={<FileCheck2 className="h-4 w-4" />}>
        {t(lang, '제출된 구조화 산출물', 'Submitted Structured Content')}
      </SectionHeading>
      <dl className="m-0 divide-y divide-border-subtle rounded-xl border border-border-default">
        {Object.entries(content).map(([k, v]) => (
          <div key={k} className="grid min-w-0 grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-[180px_minmax(0,1fr)]">
            <dt className="ods-caption text-fg-muted">{fieldName(k, lang)}</dt>
            <dd className="m-0 min-w-0 whitespace-pre-wrap ods-body-sm text-fg-primary [overflow-wrap:anywhere]">{displayValue(v, true)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function ReferencesSection({
  refs,
  byId,
  lang,
  onSelectRecord,
}: {
  refs: RecordRef[]
  byId: Map<string, LabRecord>
  lang: Lang
  onSelectRecord: (id: string) => void
}) {
  if (refs.length === 0) return null
  return (
    <section className="space-y-2">
      <SectionHeading icon={<Link2 className="h-4 w-4" />}>
        {t(lang, '참조 기록 (다이제스트 검증됨)', 'Verified Referenced Records')}
      </SectionHeading>
      <div className="space-y-1.5">
        {refs.map((ref, idx) => {
          const target = byId.get(ref.id)
          if (!target) return null
          return (
            <button
              key={`${ref.id}-${idx}`}
              type="button"
              onClick={() => onSelectRecord(target.id)}
              className={`flex min-h-[var(--touch-desktop-min)] w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-border-default px-3 py-2 text-left ods-body-sm transition hover:border-border-strong hover:bg-surface-subtle pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
            >
              <span className="min-w-0 font-medium text-fg-primary [overflow-wrap:anywhere]">
                rev {target.revision} · {target.kind} ({target.payload.stage ?? target.payload.gate ?? 'record'})
              </span>
              <Badge tone="neutral">{ref.rel}</Badge>
            </button>
          )
        })}
      </div>
    </section>
  )
}
