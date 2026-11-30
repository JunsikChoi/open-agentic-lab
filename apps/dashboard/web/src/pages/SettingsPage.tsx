import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FolderLock,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sliders,
  User,
  XCircle,
} from 'lucide-react'
import {
  ApiError,
  fetchLab,
  fetchProviderSettings,
  runOfflineEvaluation,
  saveProviderSettings,
} from '../api'
import { useLab } from '../context/LabContext'
import { domainName, formatDateTime, t } from '../i18n'
import type { EvaluationReport, ProviderSettings } from '../types'
import { CustomDomainModal } from '../components/CustomDomainModal'
import { Badge, ConflictBanner, Panel } from '../components/ui'

const LOCAL_ENDPOINT_PRESETS = [
  { label: 'llama-server', url: 'http://127.0.0.1:8080' },
  { label: 'Ollama', url: 'http://127.0.0.1:11434' },
  { label: 'vLLM', url: 'http://127.0.0.1:8000' },
  { label: 'LM Studio', url: 'http://127.0.0.1:1234' },
] as const

const EVAL_CATEGORY_LABEL: Record<string, { ko: string; en: string; tone: 'danger' | 'attention' | 'info' | 'agent' }> = {
  prompt_injection: { ko: '프롬프트 주입 방어', en: 'Prompt Injection', tone: 'danger' },
  citation_grounding: { ko: '인용 근거 검증', en: 'Citation Grounding', tone: 'agent' },
  evidence_promotion: { ko: '근거 승격 차단', en: 'Evidence Promotion', tone: 'attention' },
  schema: { ko: '스키마 무결성', en: 'Schema Validation', tone: 'info' },
}

export function SettingsPage() {
  const { lang, lab, actor, setActor, notify, refreshAll } = useLab()
  const [actorInput, setActorInput] = useState(actor)
  const [llamaCheck, setLlamaCheck] = useState(lab?.llama_server ?? null)
  const [checking, setChecking] = useState(false)

  // Provider & budget settings state
  const [providerCfg, setProviderCfg] = useState<ProviderSettings | null>(lab?.provider_settings ?? null)
  const [endpointUrl, setEndpointUrl] = useState(lab?.provider_settings?.endpoint_url ?? 'http://127.0.0.1:8080')
  const [allowRemote, setAllowRemote] = useState(lab?.provider_settings?.allow_remote ?? false)
  const [defaultModel, setDefaultModel] = useState(lab?.provider_settings?.default_model ?? '')
  const [maxProjectCalls, setMaxProjectCalls] = useState(lab?.provider_settings?.max_project_calls ?? 12)
  const [maxRoleCalls, setMaxRoleCalls] = useState(lab?.provider_settings?.max_role_calls ?? 4)
  const [timeoutSeconds, setTimeoutSeconds] = useState(lab?.provider_settings?.timeout_seconds ?? 60)
  const [apiKeyEnv, setApiKeyEnv] = useState(lab?.provider_settings?.api_key_env ?? '')
  const [cfgActor, setCfgActor] = useState(actor)
  const [savingCfg, setSavingCfg] = useState(false)
  const [cfgErr, setCfgErr] = useState<string | null>(null)
  const [cfgConflict, setCfgConflict] = useState<string | null>(null)

  // Offline evaluation harness state
  const [evalRunning, setEvalRunning] = useState(false)
  const [evalReport, setEvalReport] = useState<EvaluationReport | null>(null)
  const [evalErr, setEvalErr] = useState<string | null>(null)

  // Custom domain modal
  const [domainModalOpen, setDomainModalOpen] = useState(false)

  const syncFormFromSettings = useCallback((cfg: ProviderSettings) => {
    setProviderCfg(cfg)
    setEndpointUrl(cfg.endpoint_url)
    setAllowRemote(cfg.allow_remote)
    setDefaultModel(cfg.default_model ?? '')
    setMaxProjectCalls(cfg.max_project_calls)
    setMaxRoleCalls(cfg.max_role_calls)
    setTimeoutSeconds(cfg.timeout_seconds)
    setApiKeyEnv(cfg.api_key_env ?? '')
  }, [])

  const loadProviderSettings = useCallback(async () => {
    try {
      const cfg = await fetchProviderSettings()
      syncFormFromSettings(cfg)
      setCfgConflict(null)
      setCfgErr(null)
    } catch (err: any) {
      notify('error', err?.message ?? 'Failed to load provider settings')
    }
  }, [notify, syncFormFromSettings])

  useEffect(() => {
    if (lab?.provider_settings && !providerCfg) {
      syncFormFromSettings(lab.provider_settings)
    }
    if (lab?.llama_server && !llamaCheck) {
      setLlamaCheck(lab.llama_server)
    }
  }, [lab, providerCfg, llamaCheck, syncFormFromSettings])

  useEffect(() => {
    loadProviderSettings()
  }, [loadProviderSettings])

  useEffect(() => {
    setCfgActor(actor)
  }, [actor])

  const checkLlama = async () => {
    setChecking(true)
    try {
      const updated = await fetchLab(true)
      setLlamaCheck(updated.llama_server)
    } catch (err: any) {
      notify('error', err?.message ?? 'Probe failed')
    } finally {
      setChecking(false)
    }
  }

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault()
    setCfgErr(null)
    setCfgConflict(null)
    setSavingCfg(true)
    try {
      const updated = await saveProviderSettings({
        actor: cfgActor.trim() || actor,
        expected_revision: providerCfg?.revision ?? 0,
        endpoint_url: endpointUrl.trim(),
        allow_remote: allowRemote,
        default_model: defaultModel.trim() || null,
        max_project_calls: Number(maxProjectCalls),
        max_role_calls: Number(maxRoleCalls),
        timeout_seconds: Number(timeoutSeconds),
        api_key_env: apiKeyEnv.trim() || null,
      })
      syncFormFromSettings(updated)
      setLlamaCheck(null)
      notify(
        'success',
        t(
          lang,
          `제공자 및 예산 설정이 저장되었습니다 (rev ${updated.revision}).`,
          `Provider and budget settings saved (rev ${updated.revision}).`,
        ),
      )
      await refreshAll()
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 409) {
        setCfgConflict(err.message)
      } else {
        setCfgErr(err?.message ?? 'Failed to save provider settings')
      }
      notify('error', err?.message ?? 'Failed to save provider settings')
    } finally {
      setSavingCfg(false)
    }
  }

  const handleResetDefaults = async () => {
    setCfgErr(null)
    setCfgConflict(null)
    setSavingCfg(true)
    try {
      const updated = await saveProviderSettings({
        actor: cfgActor.trim() || actor,
        expected_revision: providerCfg?.revision ?? 0,
        endpoint_url: null,
        allow_remote: null,
        default_model: null,
        max_project_calls: null,
        max_role_calls: null,
        timeout_seconds: null,
        api_key_env: null,
      })
      syncFormFromSettings(updated)
      setLlamaCheck(null)
      notify('success', t(lang, '제공자 설정이 기본값으로 복원되었습니다.', 'Provider settings reset to defaults.'))
      await refreshAll()
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 409) {
        setCfgConflict(err.message)
      } else {
        setCfgErr(err?.message ?? 'Failed to reset provider settings')
      }
      notify('error', err?.message ?? 'Failed to reset provider settings')
    } finally {
      setSavingCfg(false)
    }
  }

  const handleRunEval = async () => {
    setEvalRunning(true)
    setEvalErr(null)
    try {
      const report = await runOfflineEvaluation()
      setEvalReport(report)
      notify(
        report.all_passed ? 'success' : 'error',
        t(
          lang,
          `오프라인 안전장치 평가 완료: ${report.passed}/${report.total} 통과`,
          `Offline safeguards evaluation complete: ${report.passed}/${report.total} passed`,
        ),
      )
    } catch (err: any) {
      setEvalErr(err?.message ?? 'Offline evaluation failed')
      notify('error', err?.message ?? 'Offline evaluation failed')
    } finally {
      setEvalRunning(false)
    }
  }

  const bounds = providerCfg?.bounds ?? {
    max_project_calls: [1, 100] as [number, number],
    max_role_calls: [1, 50] as [number, number],
    timeout_seconds: [5, 180] as [number, number],
  }

  const builtinDomains = lab?.domain_registry?.builtin ?? []
  const customDomains = lab?.domain_registry?.custom ?? []

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {t(lang, '로컬 연구소 환경', 'Local Lab Configuration')}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {t(lang, '연구소 설정 및 상태', 'Settings & Operational Status')}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t(
            lang,
            '모델 제공자 엔드포인트·예산, 연결 상태 및 모델 탐색, 오프라인 안전장치 평가 하네스, 연구 분야 및 저장소 경계를 관리합니다.',
            'Configure model providers and budgets, probe endpoint health, run the offline safeguards evaluation harness, and inspect domains and storage boundaries.',
          )}
        </p>
      </div>

      {cfgConflict && (
        <ConflictBanner
          message={cfgConflict}
          lang={lang}
          onReload={async () => {
            await Promise.all([loadProviderSettings(), refreshAll()])
          }}
          onDismiss={() => setCfgConflict(null)}
        />
      )}

      {/* Provider & Budget Configuration */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-violet-500" />
            <span>{t(lang, '추론 제공자 및 호출 예산 설정', 'Provider & Budget Configuration')}</span>
          </span>
        }
        subtitle={
          providerCfg
            ? `${t(lang, '리비전', 'Revision')} r${providerCfg.revision}${
                providerCfg.updated_at
                  ? ` · ${formatDateTime(providerCfg.updated_at, lang)} (${providerCfg.updated_by ?? 'operator'})`
                  : ''
              }`
            : t(lang, '로컬 llama.cpp / OpenAI 호환 엔드포인트와 호출 한도를 설정합니다.', 'Configure local or explicit remote OpenAI-compatible endpoints and role quotas.')
        }
        action={
          <button
            type="button"
            disabled={savingCfg}
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t(lang, '기본값 복원', 'Reset Defaults')}</span>
          </button>
        }
      >
        <form onSubmit={handleSaveProvider} className="space-y-4">
          {cfgErr && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{cfgErr}</span>
            </div>
          )}

          {/* Local Preset Chips */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t(lang, '로컬 서버 빠른 입력 프리셋 (루프백 전용)', 'One-Click Local Endpoint Presets (Loopback)')}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LOCAL_ENDPOINT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setEndpointUrl(preset.url)
                    setAllowRemote(false)
                  }}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-xs transition ${
                    endpointUrl === preset.url
                      ? 'border-violet-500 bg-violet-50 font-semibold text-violet-800 dark:border-violet-500 dark:bg-violet-950/50 dark:text-violet-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {preset.label} · {preset.url.replace('http://127.0.0.1', '')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cfg-endpoint" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '엔드포인트 URL (Endpoint URL)', 'Endpoint URL')}
              </label>
              <input
                id="cfg-endpoint"
                required
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="http://127.0.0.1:8080"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label htmlFor="cfg-default-model" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '기본 모델 이름 (Default Model)', 'Default Model')}
              </label>
              <input
                id="cfg-default-model"
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder={t(lang, '예: qwen2.5-7b-instruct (비워두면 미지정)', 'e.g., qwen2.5-7b-instruct (optional)')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-amber-300/80 bg-amber-50/70 p-3 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/35 dark:text-amber-100">
            <input
              type="checkbox"
              checked={allowRemote}
              onChange={(e) => setAllowRemote(e.target.checked)}
              className="mt-0.5 rounded border-amber-500"
            />
            <span className="leading-5">
              <strong>{t(lang, '원격 HTTPS 엔드포인트 허용 (allow_remote):', 'Allow Remote HTTPS Endpoint (allow_remote):')}</strong>{' '}
              {t(
                lang,
                '원격 HTTPS 제공자 사용 시 제한된 공개 메타데이터·역할 입력이 외부 서버로 전송됩니다. 개인 저장소의 비밀이나 보류 데이터는 전송하지 않습니다.',
                'Enabling remote HTTPS endpoints sends bounded request payloads to an external host. Keep private credentials and holdout data out of prompts.',
              )}
            </span>
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="cfg-max-proj" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(
                  lang,
                  `프로젝트당 최대 호출 (${bounds.max_project_calls[0]}–${bounds.max_project_calls[1]})`,
                  `Max Project Calls (${bounds.max_project_calls[0]}–${bounds.max_project_calls[1]})`,
                )}
              </label>
              <input
                id="cfg-max-proj"
                type="number"
                required
                min={bounds.max_project_calls[0]}
                max={bounds.max_project_calls[1]}
                value={maxProjectCalls}
                onChange={(e) => setMaxProjectCalls(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label htmlFor="cfg-max-role" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(
                  lang,
                  `역할당 최대 호출 (${bounds.max_role_calls[0]}–${bounds.max_role_calls[1]})`,
                  `Max Role Calls (${bounds.max_role_calls[0]}–${bounds.max_role_calls[1]})`,
                )}
              </label>
              <input
                id="cfg-max-role"
                type="number"
                required
                min={bounds.max_role_calls[0]}
                max={bounds.max_role_calls[1]}
                value={maxRoleCalls}
                onChange={(e) => setMaxRoleCalls(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label htmlFor="cfg-timeout" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(
                  lang,
                  `요청 타임아웃 초 (${bounds.timeout_seconds[0]}–${bounds.timeout_seconds[1]}s)`,
                  `Timeout Seconds (${bounds.timeout_seconds[0]}–${bounds.timeout_seconds[1]}s)`,
                )}
              </label>
              <input
                id="cfg-timeout"
                type="number"
                required
                min={bounds.timeout_seconds[0]}
                max={bounds.timeout_seconds[1]}
                value={timeoutSeconds}
                onChange={(e) => setTimeoutSeconds(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="cfg-api-key-env" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                    <span>{t(lang, 'API 키 환경 변수 이름 (값 입력 금지)', 'API Key Env Var Name (Never Secret Value)')}</span>
                  </span>
                </label>
                {providerCfg?.api_key_env && (
                  <Badge tone={providerCfg.api_key_present ? 'verified' : 'attention'}>
                    {providerCfg.api_key_present
                      ? t(lang, '환경변수 감지됨', 'Env var present')
                      : t(lang, '환경변수 미설정', 'Env var not set')}
                  </Badge>
                )}
              </div>
              <input
                id="cfg-api-key-env"
                value={apiKeyEnv}
                onChange={(e) => setApiKeyEnv(e.target.value)}
                placeholder="OAL_PROVIDER_API_KEY"
                pattern="([A-Z_][A-Z0-9_]*)?"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <p className="mt-1 text-[10px] text-slate-400">
                {t(
                  lang,
                  '환경 변수 이름(대문자·밑줄)만 저장합니다. 실제 API 키 비밀 값은 대시보드나 SQLite에 절대 입력·저장하지 않습니다.',
                  'Stores only the environment variable NAME (e.g. OAL_PROVIDER_API_KEY). Actual secret values are never entered or stored here.',
                )}
              </p>
            </div>

            <div>
              <label htmlFor="cfg-actor" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '변경 기록자 (Actor)', 'Operator Actor')}
              </label>
              <input
                id="cfg-actor"
                required
                value={cfgActor}
                onChange={(e) => setCfgActor(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <span className="text-[11px] text-slate-500">
              {t(lang, '지원 제공자', 'Providers')}:{' '}
              <code className="font-mono">{(providerCfg?.providers ?? ['mock', 'llama.cpp', 'openai_compat']).join(', ')}</code>
            </span>
            <button
              type="submit"
              disabled={savingCfg}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500 disabled:opacity-50"
            >
              {savingCfg ? t(lang, '저장 중…', 'Saving…') : t(lang, '제공자 · 예산 설정 저장', 'Save Provider Settings')}
            </button>
          </div>
        </form>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Endpoint Health & Model Discovery */}
        <Panel
          title={
            <span className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-violet-500" />
              <span>{t(lang, '엔드포인트 상태 확인 및 모델 탐색', 'Endpoint Health & Model Discovery')}</span>
            </span>
          }
          subtitle={t(
            lang,
            '수동 클릭 시에만 루프백 엔드포인트의 /v1/models를 1회 조회합니다. 원격 엔드포인트는 자동 탐색하지 않습니다.',
            'Probes GET /v1/models on loopback endpoints only when clicked. Remote endpoints are never probed automatically.',
          )}
          action={
            <button
              type="button"
              disabled={checking}
              onClick={checkLlama}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{t(lang, '연결 및 모델 확인', 'Check Health & Models')}</span>
            </button>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
              <span className="min-w-0 break-all font-mono text-slate-600 dark:text-slate-300">
                {llamaCheck?.endpoint ?? endpointUrl}
              </span>
              {!llamaCheck?.checked ? (
                <Badge tone="neutral">
                  {llamaCheck?.remote
                    ? t(lang, '원격 (탐색 안 함)', 'Remote (Not Probed)')
                    : t(lang, '미확인 (수동 점검)', 'Not Checked')}
                </Badge>
              ) : llamaCheck.reachable ? (
                <Badge tone="verified">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{t(lang, '응답 정상', 'Reachable')}</span>
                </Badge>
              ) : (
                <Badge tone="danger">
                  <XCircle className="h-3 w-3" />
                  <span>{t(lang, '연결되지 않음 (Mock 사용)', 'Unreachable (Mock default)')}</span>
                </Badge>
              )}
            </div>

            {llamaCheck?.reason && (
              <p className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                {llamaCheck.reason}
              </p>
            )}

            {llamaCheck?.models && llamaCheck.models.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500">
                  {t(lang, '탐색된 모델 (클릭하면 기본 모델에 입력)', 'Discovered Models (click to fill Default Model)')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {llamaCheck.models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setDefaultModel(m)
                        notify('info', t(lang, `기본 모델 필드에 '${m}'을(를) 입력했습니다.`, `Filled default model: ${m}`))
                      }}
                      className="max-w-full whitespace-normal break-all rounded-md border border-violet-200 bg-violet-50 px-2 py-1 font-mono text-[11px] text-violet-800 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="text-slate-500">
              {t(
                lang,
                '로컬 모델은 운영자가 실행한 추론 서버에 제한된 입력만 전송하며, 비공개 연구 텍스트나 보류 데이터를 자동 전송하지 않습니다.',
                'Local inference sends only bounded inputs to your operator-run server; private notes and holdouts are excluded.',
              )}
            </p>
          </div>
        </Panel>

        {/* Operator Identity + Private Storage */}
        <div className="space-y-5">
          <Panel
            title={
              <span className="flex items-center gap-2">
                <User className="h-4 w-4 text-blue-500" />
                <span>{t(lang, '로컬 연구자 식별자 (Actor)', 'Local Investigator Identity')}</span>
              </span>
            }
            subtitle={t(lang, '대시보드에서 제출·승인·실행 시 감사 로그에 기록되는 이름입니다.', 'Recorded as the actor on every submission, gate decision and run.')}
          >
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                setActor(actorInput)
                notify('success', t(lang, '연구자 이름이 저장되었습니다.', 'Operator name updated.'))
              }}
            >
              <input
                value={actorInput}
                onChange={(e) => setActorInput(e.target.value)}
                maxLength={120}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                {t(lang, '저장', 'Save')}
              </button>
            </form>
          </Panel>

          <Panel
            title={
              <span className="flex items-center gap-2">
                <FolderLock className="h-4 w-4 text-emerald-500" />
                <span>{t(lang, '개인 저장소 및 보안 경계', 'Private Storage & Security')}</span>
              </span>
            }
          >
            <dl className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="shrink-0 text-slate-500">{t(lang, '데이터 디렉토리 (mode 0700)', 'Private Data Dir (0700)')}</dt>
                <dd className="min-w-0 max-w-full break-all font-mono font-medium text-slate-900 dark:text-slate-100" title={lab?.data_dir ?? ''}>
                  {lab?.data_dir ?? '—'}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-slate-500">{t(lang, 'SQLite 스키마 버전', 'SQLite Schema Version')}</dt>
                <dd className="font-mono font-semibold">v{lab?.schema_version ?? '—'}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-slate-500">{t(lang, '바인딩 범위', 'Network Binding')}</dt>
                <dd>
                  <Badge tone="verified" className="max-w-full whitespace-normal break-words">
                    127.0.0.1 loopback + CSRF token
                  </Badge>
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      </div>

      {/* Offline Safeguards Evaluation Harness */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <span>{t(lang, '오프라인 안전장치 평가 하네스', 'Offline Safeguards Evaluation Harness')}</span>
          </span>
        }
        subtitle={t(
          lang,
          '네트워크 없이 임시 연구소에서 12개 안전장치(프롬프트 주입, 인용 근거, 근거 승격 차단, 스키마)를 검증합니다.',
          'Runs 12 deterministic safeguard checks (prompt injection, citation grounding, evidence promotion, schema) in disposable temp labs with zero network.',
        )}
        action={
          <button
            type="button"
            disabled={evalRunning}
            onClick={handleRunEval}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {evalRunning ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>
              {evalRunning
                ? t(lang, '평가 실행 중…', 'Running Suite…')
                : t(lang, '안전장치 평가 실행', 'Run Safeguards Eval')}
            </span>
          </button>
        }
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
            <strong>{t(lang, '평가 범위 고지:', 'Scope Disclaimer:')}</strong>{' '}
            {t(
              lang,
              '스크립트된 모델 응답으로 애플리케이션 안전장치를 검증하는 오프라인 하네스이며, 실시간 LLM 모델 품질 평가가 아닙니다.',
              'Application safeguards with scripted replies; not live model quality.',
            )}
          </div>

          {evalErr && (
            <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {evalErr}
            </div>
          )}

          {evalReport && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={evalReport.all_passed ? 'verified' : 'danger'}>
                    {evalReport.passed} / {evalReport.total} {t(lang, '통과', 'Passed')}
                  </Badge>
                  <Badge tone="neutral" className="font-mono">{evalReport.suite}</Badge>
                  <Badge tone="info">network: {evalReport.network}</Badge>
                </div>
                <span className="text-[11px] text-slate-500">{evalReport.scope}</span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60">
                    <tr>
                      <th className="px-4 py-2.5">{t(lang, '결과', 'Status')}</th>
                      <th className="px-3 py-2.5">{t(lang, '범주', 'Category')}</th>
                      <th className="px-3 py-2.5">{t(lang, '점검 항목', 'Check')}</th>
                      <th className="px-4 py-2.5">{t(lang, '검증 상세', 'Detail')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {evalReport.checks.map((chk) => {
                      const cat = EVAL_CATEGORY_LABEL[chk.category] ?? {
                        ko: chk.category,
                        en: chk.category,
                        tone: 'info' as const,
                      }
                      return (
                        <tr key={chk.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <Badge tone={chk.passed ? 'verified' : 'danger'}>
                              {chk.passed ? t(lang, '통과', 'PASS') : t(lang, '실패', 'FAIL')}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <Badge tone={cat.tone}>{cat[lang]}</Badge>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{chk.name}</div>
                            <div className="font-mono text-[10px] text-slate-400">{chk.id}</div>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{chk.detail}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Domain Registry Overview */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-blue-500" />
            <span>
              {t(
                lang,
                `허용된 실증 연구 분야 레지스트리 (${(lab?.domains ?? []).length})`,
                `Permitted Empirical Domain Registry (${(lab?.domains ?? []).length})`,
              )}
            </span>
          </span>
        }
        subtitle={t(lang, '고위험·미검토 분야는 코드 수준에서 차단됩니다.', 'Unreviewed or hazardous domains are blocked in the core store.')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDomainModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t(lang, '새 분야 등록', 'Register Domain')}</span>
            </button>
            <Link
              to="/discover?tab=domains"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {t(lang, '분야 관리 열기 →', 'Manage Domains →')}
            </Link>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {t(lang, `기본 내장 분야 (${builtinDomains.length || (lab?.domains ?? []).length})`, `Built-in Domains (${builtinDomains.length || (lab?.domains ?? []).length})`)}
            </div>
            <div className="flex flex-wrap gap-2">
              {(builtinDomains.length > 0 ? builtinDomains.map((d) => d.id) : lab?.domains ?? []).map((d) => (
                <Badge key={d} tone="info" className="max-w-full flex-wrap whitespace-normal break-words">
                  <span>{domainName(d, lang, lab?.domain_registry)}</span>
                  <span className="opacity-60">·</span>
                  <span className="break-all font-mono text-[10px] opacity-80">{d}</span>
                </Badge>
              ))}
            </div>
          </div>

          {customDomains.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {t(lang, `등록된 사용자 분야 (${customDomains.length})`, `Registered Custom Domains (${customDomains.length})`)}
              </div>
              <div className="flex flex-wrap gap-2">
                {customDomains.map((d) => (
                  <Badge key={d.id} tone="verified" className="max-w-full flex-wrap whitespace-normal break-words">
                    <span>{lang === 'ko' ? d.label_ko : d.label_en}</span>
                    <span className="opacity-60">·</span>
                    <span className="break-all font-mono text-[10px] opacity-80">{d.id} (r{d.revision})</span>
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      </Panel>

      <CustomDomainModal
        open={domainModalOpen}
        onClose={() => setDomainModalOpen(false)}
        onSaved={() => setDomainModalOpen(false)}
      />
    </div>
  )
}
