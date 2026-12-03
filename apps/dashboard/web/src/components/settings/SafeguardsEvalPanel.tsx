import { useState } from 'react'
import { Play, ShieldCheck } from 'lucide-react'
import { runOfflineEvaluation } from '../../api'
import { useLab } from '../../context/LabContext'
import { t } from '../../i18n'
import type { EvaluationCheck, EvaluationReport, Lang } from '../../types'
import { AlertBanner, Badge, Button, DataTable, Panel } from '../../design-system'
import type { DataTableColumn } from '../../design-system'

const EVAL_CATEGORY_LABEL: Record<string, { ko: string; en: string; tone: 'danger' | 'attention' | 'info' | 'agent' }> = {
  prompt_injection: { ko: '프롬프트 주입 방어', en: 'Prompt Injection', tone: 'danger' },
  citation_grounding: { ko: '인용 근거 검증', en: 'Citation Grounding', tone: 'agent' },
  evidence_promotion: { ko: '근거 승격 차단', en: 'Evidence Promotion', tone: 'attention' },
  schema: { ko: '스키마 무결성', en: 'Schema Validation', tone: 'info' },
}

function checkColumns(lang: Lang): DataTableColumn<EvaluationCheck>[] {
  return [
    {
      key: 'status',
      header: t(lang, '결과', 'Status'),
      render: (chk) => (
        <Badge tone={chk.passed ? 'verified' : 'danger'}>{chk.passed ? t(lang, '통과', 'PASS') : t(lang, '실패', 'FAIL')}</Badge>
      ),
    },
    {
      key: 'category',
      header: t(lang, '범주', 'Category'),
      render: (chk) => {
        const cat = EVAL_CATEGORY_LABEL[chk.category] ?? { ko: chk.category, en: chk.category, tone: 'info' as const }
        return <Badge tone={cat.tone}>{cat[lang]}</Badge>
      },
    },
    {
      key: 'check',
      header: t(lang, '점검 항목', 'Check'),
      render: (chk) => (
        <div className="min-w-48">
          <div className="ods-label-md text-fg-primary">{chk.name}</div>
          <div className="ods-mono-data text-fg-muted">{chk.id}</div>
        </div>
      ),
    },
    {
      key: 'detail',
      header: t(lang, '검증 상세', 'Detail'),
      render: (chk) => <span className="block min-w-64 ods-body-sm text-fg-secondary">{chk.detail}</span>,
    },
  ]
}

export function SafeguardsEvalPanel() {
  const { lang, notify } = useLab()
  const [running, setRunning] = useState(false)
  const [report, setReport] = useState<EvaluationReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  const runEval = async () => {
    setRunning(true)
    setError(null)
    try {
      const next = await runOfflineEvaluation()
      setReport(next)
      notify(
        next.all_passed ? 'success' : 'error',
        t(
          lang,
          `오프라인 안전장치 평가 완료: ${next.passed}/${next.total} 통과`,
          `Offline safeguards evaluation complete: ${next.passed}/${next.total} passed`,
        ),
      )
    } catch (err: any) {
      setError(err?.message ?? 'Offline evaluation failed')
      notify('error', err?.message ?? 'Offline evaluation failed')
    } finally {
      setRunning(false)
    }
  }

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-verified-fg" />
          <span>{t(lang, '오프라인 안전장치 평가 하네스', 'Offline Safeguards Evaluation Harness')}</span>
        </span>
      }
      subtitle={t(
        lang,
        '네트워크 없이 임시 연구소에서 12개 안전장치(프롬프트 주입, 인용 근거, 근거 승격 차단, 스키마)를 검증합니다.',
        'Runs 12 deterministic safeguard checks (prompt injection, citation grounding, evidence promotion, schema) in disposable temp labs with zero network.',
      )}
      action={
        <Button size="sm" variant="primary" loading={running} leftIcon={<Play className="h-3.5 w-3.5" />} onClick={() => void runEval()}>
          {t(lang, '안전장치 평가 실행', 'Run Safeguards Eval')}
        </Button>
      }
    >
      <div className="space-y-4">
        <AlertBanner tone="info" title={t(lang, '평가 범위 고지', 'Scope Disclaimer')}>
          {t(
            lang,
            '스크립트된 모델 응답으로 애플리케이션 안전장치를 검증하는 오프라인 하네스이며, 실시간 LLM 모델 품질 평가가 아닙니다.',
            'Application safeguards with scripted replies; not live model quality.',
          )}
        </AlertBanner>

        {error && <AlertBanner tone="danger">{error}</AlertBanner>}

        {report && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={report.all_passed ? 'verified' : 'danger'} className="font-semibold">
                  {report.passed} / {report.total} {t(lang, '통과', 'Passed')}
                </Badge>
                <Badge tone="neutral" className="font-mono">
                  {report.suite}
                </Badge>
                <Badge tone="info">network: {report.network}</Badge>
              </div>
              <span className="ods-caption text-fg-muted">{report.scope}</span>
            </div>
            <DataTable
              columns={checkColumns(lang)}
              rows={report.checks}
              rowKey={(chk) => chk.id}
              caption={t(lang, '안전장치 점검 결과', 'Safeguard check results')}
            />
          </div>
        )}
      </div>
    </Panel>
  )
}
