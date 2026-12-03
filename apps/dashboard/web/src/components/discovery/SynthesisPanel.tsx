import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Bot, Sparkles } from 'lucide-react'
import { synthesizeDiscovery } from '../../api'
import { useLab } from '../../context/LabContext'
import { statusName, t } from '../../i18n'
import type { ArxivSnapshot, Lang, SynthesisRun } from '../../types'
import { AlertBanner, Badge, Button, FormField, KeyValueList, Panel, Select, TextArea, TextInput, statusTone } from '../../design-system'

type Provider = 'mock' | 'llama.cpp' | 'openai_compat'

function RunReceipt({ run, lang }: { run: SynthesisRun; lang: Lang }) {
  const unknown = t(lang, '미확인', 'Unknown')
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-dashed border-intent-agent-border bg-intent-agent-bg p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="ods-heading-sm text-intent-agent-fg">{t(lang, '최근 합성 실행 영수증', 'Latest Synthesis Receipt')}</span>
        <Badge tone={statusTone(run.status)}>{statusName(run.status, lang)}</Badge>
      </div>
      <KeyValueList
        columns={2}
        items={[
          { key: 'pm', label: 'Provider / Model', value: <span className="break-all">{`${run.provider} · ${run.model}`}</span>, mono: true },
          { key: 'dur', label: t(lang, '소요 시간', 'Duration'), value: run.duration_ms != null ? `${run.duration_ms} ms` : '—', mono: true },
          {
            key: 'tok',
            label: t(lang, '토큰 (입/출)', 'Tokens (in/out)'),
            value: `${run.usage?.input_tokens ?? unknown} / ${run.usage?.output_tokens ?? unknown}`,
            mono: true,
          },
          // Cost is never inferred: a missing value is reported as Unknown, not USD 0.
          { key: 'cost', label: t(lang, '비용', 'Cost'), value: run.usage?.cost_usd != null ? `USD ${run.usage.cost_usd}` : unknown, mono: true },
        ]}
      />
      {run.error_code && <AlertBanner tone="danger">error_code: {run.error_code}</AlertBanner>}
      {run.rejected.length > 0 && (
        <AlertBanner tone="attention" title={t(lang, `거부된 제안 ${run.rejected.length}건`, `${run.rejected.length} proposal(s) rejected`)}>
          {run.rejected.map((r) => `${r.title} (${r.reason})`).join('; ')}
        </AlertBanner>
      )}
    </div>
  )
}

/** Step 3 · grounded gap synthesis. Every output is an unverified model proposal. */
export function SynthesisPanel({
  activeDomain,
  snapshot,
  selectedIds,
  onSynthesized,
}: {
  activeDomain: string
  snapshot: ArxivSnapshot | null
  selectedIds: string[]
  onSynthesized: (run: SynthesisRun) => Promise<void>
}) {
  const { lang, lab, actor: defaultActor, notify } = useLab()
  const [provider, setProvider] = useState<Provider>('mock')
  const [model, setModel] = useState('')
  const [focus, setFocus] = useState('')
  const [synthActor, setSynthActor] = useState(defaultActor)
  const [synthesizing, setSynthesizing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastRun, setLastRun] = useState<SynthesisRun | null>(null)

  useEffect(() => {
    setSynthActor(defaultActor)
  }, [defaultActor])

  const visitRef = useRef(0)
  const domainRef = useRef(activeDomain)
  domainRef.current = activeDomain
  useEffect(() => {
    visitRef.current += 1
    setLastRun(null)
    setError(null)
    setSynthesizing(false)
  }, [activeDomain])

  // The snapshot must belong to the active domain before it can be submitted.
  const okSnapshot = snapshot?.status === 'ok' && snapshot.domain === activeDomain ? snapshot : null

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!okSnapshot || okSnapshot.domain !== activeDomain) return
    const requestDomain = activeDomain
    const runToken = ++visitRef.current
    const isCurrent = () => runToken === visitRef.current && requestDomain === domainRef.current
    setError(null)
    setSynthesizing(true)
    try {
      const run = await synthesizeDiscovery({
        domain: requestDomain,
        snapshot_id: okSnapshot.snapshot_id,
        arxiv_ids: selectedIds.length > 0 ? selectedIds : null,
        focus: focus.trim() || null,
        provider,
        model: provider === 'mock' ? null : model.trim() || null,
        actor: synthActor.trim() || defaultActor,
      })
      if (!isCurrent()) return
      setLastRun(run)
      if (run.status === 'failed') {
        setError(`Synthesis failed: ${run.error_code ?? 'unknown_error'}`)
        notify('error', `${t(lang, '합성 실패', 'Synthesis failed')}: ${run.error_code ?? 'error'}`)
      } else {
        notify(
          'success',
          t(lang, `미검증 LLM 연구 후보 ${run.proposals.length}건이 생성되었습니다.`, `Synthesized ${run.proposals.length} unverified LLM proposal(s).`),
        )
      }
      await onSynthesized(run)
    } catch (err: any) {
      if (!isCurrent()) return
      setError(err?.message ?? 'Synthesis failed')
      notify('error', err?.message ?? 'Synthesis failed')
    } finally {
      if (isCurrent()) setSynthesizing(false)
    }
  }

  const modelPlaceholder =
    provider === 'mock'
      ? 'mock-synthesis'
      : lab?.provider_settings?.default_model || t(lang, '모델 이름 입력 (예: qwen2.5-7b)', 'Model name (e.g. qwen2.5-7b)')

  return (
    <Panel
      id="arxiv-step-synthesis"
      title={
        <span className="flex items-center gap-2 text-intent-agent-fg">
          <Bot aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{t(lang, '로컬 LLM 연구 공백 합성기', 'Local LLM Research-Gap Synthesizer')}</span>
        </span>
      }
      subtitle={t(
        lang,
        '선택된 캐시 스냅샷의 논문만을 근거로 미검증 연구 후보를 합성합니다.',
        'Synthesizes unverified proposals grounded strictly in the selected cached papers.',
      )}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && <AlertBanner tone="danger">{error}</AlertBanner>}

        <FormField label={t(lang, '추론 제공자 (Provider)', 'Provider')}>
          <Select
            id="synth-provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as Provider)}
            options={[
              { value: 'mock', label: 'mock (offline · USD 0)' },
              { value: 'llama.cpp', label: 'llama.cpp (127.0.0.1:8080)' },
              { value: 'openai_compat', label: `openai_compat (${lab?.provider_settings?.endpoint_url ?? 'configured endpoint'})` },
            ]}
          />
        </FormField>
        <FormField label={t(lang, '모델 (선택)', 'Model (Optional)')}>
          <TextInput
            id="synth-model"
            className="font-mono"
            value={provider === 'mock' ? '' : model}
            onChange={(e) => setModel(e.target.value)}
            disabled={provider === 'mock'}
            placeholder={modelPlaceholder}
          />
        </FormField>
        <FormField label={t(lang, '연구 초점 지시 (선택)', 'Research Focus (Optional)')}>
          <TextArea
            id="synth-focus"
            rows={2}
            maxLength={1000}
            value={focus}
            onChange={(e) => setFocus(e.target.value)}
            placeholder={t(
              lang,
              '예: 잠재 공간 예측 손실과 픽셀 복원 손실의 보류 롤아웃 성능 비교',
              'Compare latent prediction losses vs pixel reconstruction on held-out rollouts',
            )}
          />
        </FormField>
        <FormField label={t(lang, '요청 연구자 (Actor)', 'Actor')} required>
          <TextInput id="synth-actor" className="font-mono" value={synthActor} onChange={(e) => setSynthActor(e.target.value)} />
        </FormField>

        <div className="rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 ods-caption text-fg-secondary">
          {okSnapshot ? (
            <>
              <span className="break-all ods-mono-data font-semibold">{okSnapshot.snapshot_id}</span> ·{' '}
              {t(lang, `선택 논문 ${selectedIds.length} / ${okSnapshot.papers.length}편`, `${selectedIds.length} / ${okSnapshot.papers.length} papers selected`)}
            </>
          ) : (
            t(lang, '합성하려면 정상(ok) 상태의 캐시 스냅샷을 선택하세요.', 'Select an OK cached snapshot to synthesize.')
          )}
        </div>

        <Button
          type="submit"
          variant="primary"
          className="w-full"
          loading={synthesizing}
          disabled={!okSnapshot || selectedIds.length === 0}
          leftIcon={<Sparkles className="h-3.5 w-3.5" />}
        >
          {t(lang, '연구 후보 합성', 'Synthesize Research Gaps')}
        </Button>
      </form>

      {lastRun && <RunReceipt run={lastRun} lang={lang} />}
    </Panel>
  )
}
