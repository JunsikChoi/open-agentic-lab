import { useState } from 'react'
import { FlaskConical, Plus } from 'lucide-react'
import type { LabRecord, Lang, ReproductionReport } from '../../types'
import { formatDateTime, REPRODUCTION_OUTCOME_LABEL, STANDINGS_LABEL, t } from '../../i18n'
import { Badge, Button, FOCUS_RING, HashChip, Panel, statusTone } from '../../design-system'
import { ReproductionModal } from './ReproductionModal'
import type { ReproductionSubmission } from './reproduction'
import type { BadgeTone } from '../../design-system'

/** Synthetic evidence is never styled as verified (emerald); it keeps the demo treatment instead. */
export function honestTone(tone: BadgeTone, synthetic: boolean): BadgeTone {
  return synthetic && tone === 'verified' ? 'demo' : tone
}

export interface IndependentReproductionCardProps {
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
  onSubmitReport: (report: ReproductionSubmission) => Promise<boolean>
}

function emptyMessage(evidenceLevel: string, hasRuns: boolean, lang: Lang): string {
  if (evidenceLevel === 'L3') return t(lang, '독립 재현(L3)이 확인되었습니다.', 'Independent reproduction (L3) confirmed.')
  if (!hasRuns) {
    return t(
      lang,
      '재현 보고서를 기록하려면 먼저 성공한 격리 분석 실행이 필요합니다.',
      'A succeeded analysis run is required before recording a reproduction report.',
    )
  }
  return t(
    lang,
    '아직 기록된 독립 재현 보고서가 없습니다. 독립 데이터셋이나 별도 환경에서 결과를 검증한 뒤 보고서를 기록하세요.',
    'No independent reproduction reports recorded yet. Record verified independent replication attempts here.',
  )
}

export function IndependentReproductionCard(props: IndependentReproductionCardProps) {
  const { reproductions, analysisRuns, evidenceLevel, isSynthetic, lang, onSelectRecord } = props
  const [modalOpen, setModalOpen] = useState(false)

  return (
    <>
      <Panel
        title={
          <span className="flex items-center gap-1.5">
            <FlaskConical aria-hidden="true" className="h-4 w-4 text-intent-verified-fg" />
            <span>{t(lang, '독립 재현 보고서 (L3 검증)', 'Independent Reproduction (L3)')}</span>
          </span>
        }
        subtitle={
          isSynthetic
            ? t(lang, '합성 검산 워크플로우는 L3 실증 재현 등급으로 승격될 수 없습니다.', 'Synthetic demo workflows cannot advance to L3 empirical reproduction.')
            : t(
                lang,
                '독립 데이터 기반 재현 성공 보고서가 기록되면 근거 등급이 L3(재현됨)로 승격됩니다.',
                'Recording a reproduced report on independent data advances an accepted empirical study to L3.',
              )
        }
        action={
          <Button
            variant="outline"
            disabled={analysisRuns.length === 0}
            onClick={() => setModalOpen(true)}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            {t(lang, '재현 보고서 기록', 'Record Report')}
          </Button>
        }
      >
        {reproductions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border-strong bg-surface-2 p-3.5 ods-body-sm text-fg-secondary">
            {emptyMessage(evidenceLevel, analysisRuns.length > 0, lang)}
          </p>
        ) : (
          <ul className="space-y-2.5">
            {reproductions.map((rep) => {
              const synthetic = isSynthetic || rep.evidence_class === 'demo'
              return (
              <li key={rep.id} className="min-w-0 rounded-lg border border-border-default bg-surface-2 p-3">
                <button
                  type="button"
                  onClick={() => onSelectRecord(rep.id)}
                  className={`block w-full min-w-0 rounded-md text-left ${FOCUS_RING}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={honestTone(statusTone(rep.outcome), synthetic)}>{REPRODUCTION_OUTCOME_LABEL[rep.outcome]?.[lang] ?? rep.outcome}</Badge>
                      <Badge tone={honestTone(rep.independent_data ? 'verified' : 'attention', synthetic)}>
                        {rep.independent_data ? t(lang, '독립 데이터', 'Independent Data') : t(lang, '동일 데이터', 'Same Data')}
                      </Badge>
                      <Badge tone={honestTone(rep.current_lineage ? 'verified' : 'neutral', synthetic)}>
                        {rep.current_lineage ? STANDINGS_LABEL.current_lineage[lang] : STANDINGS_LABEL.historical_lineage[lang]}
                      </Badge>
                      {synthetic && <Badge tone="demo">SYNTHETIC DEMO</Badge>}
                    </div>
                    {rep.created_at && (
                      <span className="ods-mono-data text-fg-muted">{formatDateTime(rep.created_at, lang)}</span>
                    )}
                  </div>
                  <div className="mt-1.5 ods-mono-data text-fg-primary [overflow-wrap:anywhere]">
                    {t(lang, '수행자', 'Reproducer')}: {rep.reproducer}
                  </div>
                  {rep.notes && <p className="mt-1 line-clamp-2 ods-body-sm text-fg-secondary [overflow-wrap:anywhere]">{rep.notes}</p>}
                </button>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {rep.method_sha256 && <HashChip hash={rep.method_sha256} label="METHOD" />}
                  {rep.dataset_sha256 && <HashChip hash={rep.dataset_sha256} label="DATA" />}
                </div>
              </li>
              )
            })}
          </ul>
        )}
      </Panel>

      <ReproductionModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        analysisRuns={analysisRuns}
        defaultAnalysisRunId={props.defaultAnalysisRunId}
        defaultDatasetSha={props.defaultDatasetSha}
        actor={props.actor}
        lang={lang}
        busy={props.busy}
        onSubmitReport={props.onSubmitReport}
      />
    </>
  )
}
