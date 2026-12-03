import { useState } from 'react'
import { AlertTriangle, Lock, Play } from 'lucide-react'
import type { Lang, ReservedEvaluation, ReservedEvaluationAction } from '../../types'
import { formatDateTime, shortHash, STANDINGS_LABEL, statusName, t } from '../../i18n'
import { Badge, Button, ConfirmDialog, FOCUS_RING, FormField, HashChip, Panel, Select, statusTone } from '../../design-system'

function EvaluationItem({ ev, isStars, lang, onSelectRecord }: { ev: ReservedEvaluation; isStars: boolean; lang: Lang; onSelectRecord: (id: string) => void }) {
  const priorIds = ev.lab_prior_uses.map((u) => u.project_id).join(', ')
  const priorCount = ev.lab_prior_uses.length
  return (
    <li className="min-w-0 rounded-xl border border-border-default bg-surface-2 p-3.5">
      <button type="button" onClick={() => onSelectRecord(ev.id)} className={`block w-full min-w-0 rounded-md text-left ${FOCUS_RING}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="ods-mono-data font-bold text-fg-primary">r{ev.revision}</span>
            <Badge tone={statusTone(ev.status)}>{statusName(ev.status, lang)}</Badge>
            <Badge tone={ev.current_lineage ? 'verified' : 'neutral'}>
              {ev.current_lineage ? STANDINGS_LABEL.current_lineage[lang] : STANDINGS_LABEL.historical_lineage[lang]}
            </Badge>
            {ev.paired_days !== null && (
              <span className="ods-mono-data text-fg-secondary">n = {ev.paired_days.toLocaleString()} {t(lang, '일', 'days')}</span>
            )}
            {ev.paired_days === null && typeof ev.coverage?.scored_objects === 'number' && (
              <span className="ods-mono-data text-fg-secondary">n = {ev.coverage.scored_objects} {t(lang, '천체', 'objects')}</span>
            )}
          </div>
          <span className="ods-mono-data text-fg-muted">{formatDateTime(ev.created_at, lang)}</span>
        </div>

        {ev.error && (
          <div className="mt-2 rounded-lg border border-intent-danger-border bg-intent-danger-bg px-2.5 py-1.5 ods-mono-data text-intent-danger-fg [overflow-wrap:anywhere]">
            {ev.error}
          </div>
        )}

        {ev.metrics && Object.keys(ev.metrics).length > 0 && (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {Object.entries(ev.metrics).map(([k, v]) => (
              <div key={k} className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-1 px-2.5 py-1.5">
                <span className="min-w-0 ods-caption text-fg-muted [overflow-wrap:anywhere]">{k.replace(/_/g, ' ').toUpperCase()}</span>
                <span className="ods-mono-data font-semibold text-fg-primary">{typeof v === 'number' ? v.toFixed(4) : String(v)}</span>
              </div>
            ))}
          </div>
        )}

        {priorCount > 0 && (
          <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-intent-attention-border bg-intent-attention-bg px-2.5 py-1.5 ods-caption text-intent-attention-fg">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {isStars
                ? t(
                    lang,
                    `동일 예비 표본 파일이 이 연구소의 다른 프로젝트 ${priorCount}건에서 이미 평가되었습니다: ${priorIds}`,
                    `Disclosed lab prior uses (${priorCount}) of this reserved sample in other projects: ${priorIds}`,
                  )
                : t(
                    lang,
                    `동일 예비 유역 파일이 이 연구소의 다른 프로젝트 ${priorCount}건에서 이미 평가되었습니다: ${priorIds}`,
                    `Disclosed lab prior uses (${priorCount}) of this reserved gauge in other projects: ${priorIds}`,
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
  const [chosenSha, setChosenSha] = useState<string>('')
  // Derived during render: a digest that is no longer prepared is never submitted.
  const selectedSha = prepared.includes(chosenSha) ? chosenSha : (prepared[0] ?? '')
  // The exact target captured when the dialog opened; any change to it closes the dialog unconfirmed.
  const targetKey = `${action?.method ?? ''}|${selectedSha}|${action?.eligible ? 'eligible' : 'locked'}`
  const [confirmTarget, setConfirmTarget] = useState<{ key: string; sha: string } | null>(null)
  if (confirmTarget !== null && confirmTarget.key !== targetKey) setConfirmTarget(null)

  if (!action && evaluations.length === 0) return null

  const isStars =
    action?.method === 'variable-stars-eval-reserved' ||
    (!action && evaluations.some((ev) => ev.method?.id === 'oal.variable_stars.phase_template'))
  const canRun = Boolean(action?.eligible) && !busy && !(prepared.length > 1 && !selectedSha)
  const runLabel = isStars
    ? t(lang, '예비 표본 1회 평가 실행', 'Run Single Reserved Evaluation')
    : t(lang, '예비 유역 1회 평가 실행', 'Run Single Reserved Evaluation')
  const digestNote = selectedSha ? ` [SHA-256 ${shortHash(selectedSha, 16)}]` : ''
  const ackBase = isStars
    ? t(
        lang,
        '승인된 G4 동결 규칙을 예비 표본 보류 데이터에 단 1회 평가함을 명시적으로 확인합니다 (성공 시 해당 프로젝트의 보류 평가는 소진됩니다).',
        'I explicitly confirm running the frozen G4 development rule once on the reserved held-out sample (confirm_reserved_once; a succeeded run spends this project holdout).',
      )
    : t(
        lang,
        '승인된 G4 동결 예측기를 예비 유역 보류 데이터에 단 1회 평가함을 명시적으로 확인합니다 (성공 시 해당 프로젝트의 보류 평가는 소진됩니다).',
        'I explicitly confirm running the frozen G4 development predictors once on the reserved held-out basin (confirm_reserved_once; a succeeded run spends this project holdout).',
      )
  const ackLabel = `${ackBase}${digestNote}`

  return (
    <Panel
      title={
        <span className="flex items-center gap-1.5">
          <Lock aria-hidden="true" className="h-4 w-4 text-intent-holdout-fg" />
          <span>
            {isStars
              ? t(lang, '예비 표본 보류(Holdout) 평가', 'Reserved-Sample Holdout Evaluation')
              : t(lang, '예비 유역 보류(Holdout) 평가', 'Reserved-Basin Holdout Evaluation')}
          </span>
        </span>
      }
      subtitle={
        action
          ? lang === 'ko' ? action.label_ko : action.label_en
          : isStars
            ? t(lang, 'G4 개발 표본에서 동결된 위상 템플릿 규칙을 미열람 예비 표본에 단 1회 평가합니다.', 'Applies the frozen G4 development decision rule once against the separately prepared reserved sample.')
            : t(lang, 'G4 개발 표본에서 동결된 예측기를 미열람 예비 유역에 단 1회 평가합니다.', 'Scores the frozen G4 development predictors once against the separately prepared reserved gauge.')
      }
      action={action ? <Badge tone={action.eligible ? 'holdout' : 'neutral'} icon={<Lock className="h-3 w-3" />}>{action.evidence_class}</Badge> : undefined}
    >
      <div className="space-y-4">
        {action && (
          <div className="space-y-3 rounded-xl border border-intent-holdout-border bg-intent-holdout-bg p-4 text-intent-holdout-fg">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="ods-label-md">{lang === 'ko' ? action.label_ko : action.label_en}</span>
                  <Badge tone="info">{action.method}</Badge>
                </div>
                {action.reason && <p className="ods-body-sm [overflow-wrap:anywhere]">{action.reason}</p>}
              </div>
              <Button variant="outline" disabled={!canRun} loading={busy} onClick={() => setConfirmTarget({ key: targetKey, sha: selectedSha })} leftIcon={<Play className="h-4 w-4" />}>
                {runLabel}
              </Button>
            </div>

            {prepared.length > 1 && (
              <FormField
                label={
                  isStars
                    ? t(lang, '준비된 예비 표본 파일 선택 (SHA-256)', 'Select Prepared Reserved Sample (SHA-256)')
                    : t(lang, '준비된 예비 유역 파일 선택 (SHA-256)', 'Select Prepared Reserved Gauge (SHA-256)')
                }
              >
                <Select value={selectedSha} onChange={(e) => setChosenSha(e.target.value)} className="ods-mono-data">
                  {prepared.map((sha) => (
                    <option key={sha} value={sha}>{sha}</option>
                  ))}
                </Select>
              </FormField>
            )}

            {prepared.length === 1 && (
              <div className="flex flex-wrap items-center gap-2 ods-caption">
                <span>
                  {isStars ? t(lang, '준비된 예비 표본 다이제스트', 'Prepared reserved sample') : t(lang, '준비된 예비 유역 다이제스트', 'Prepared reserved gauge')}:
                </span>
                <HashChip hash={prepared[0]} label="SHA-256" />
              </div>
            )}
          </div>
        )}

        {evaluations.length > 0 && (
          <div className="space-y-2.5">
            <div className="ods-label-md text-fg-primary">
              {isStars
                ? t(lang, `기록된 예비 표본 평가 (${evaluations.length})`, `Recorded Reserved Evaluations (${evaluations.length})`)
                : t(lang, `기록된 예비 유역 평가 (${evaluations.length})`, `Recorded Reserved Evaluations (${evaluations.length})`)}
            </div>
            <ul className="space-y-2.5">
              {evaluations.map((ev) => (
                <EvaluationItem key={ev.id} ev={ev} isStars={isStars} lang={lang} onSelectRecord={onSelectRecord} />
              ))}
            </ul>
          </div>
        )}
      </div>

      <ConfirmDialog
        key={targetKey}
        open={confirmTarget !== null && confirmTarget.key === targetKey && Boolean(action?.eligible)}
        onClose={() => setConfirmTarget(null)}
        tone="holdout"
        title={t(lang, '단일 사용 보류 평가 확인', 'Confirm Single-Use Holdout Evaluation')}
        subtitle={t(
          lang,
          '보류 데이터는 개발 루프에서 제외되어 있으며, 성공한 평가는 되돌릴 수 없습니다.',
          'Reserved data stays outside the development loop; a succeeded evaluation cannot be undone or repeated.',
        )}
        confirmLabel={runLabel}
        cancelLabel={t(lang, '취소', 'Cancel')}
        closeLabel={t(lang, '닫기', 'Close')}
        requireCheckLabel={ackLabel}
        confirmLoading={busy}
        onConfirm={async () => {
          const target = confirmTarget
          // Refuse if the target changed after the dialog opened; the operator must acknowledge afresh.
          if (!target || target.key !== targetKey || !action?.eligible) return setConfirmTarget(null)
          await onRunEvaluation(target.sha || null)
          setConfirmTarget(null)
        }}
      >
        {selectedSha && (
          <div className="flex flex-wrap items-center gap-2 ods-body-sm text-fg-secondary">
            <span>{t(lang, '평가 대상 다이제스트', 'Target digest')}:</span>
            <HashChip hash={selectedSha} label="RESERVED" />
          </div>
        )}
      </ConfirmDialog>
    </Panel>
  )
}
