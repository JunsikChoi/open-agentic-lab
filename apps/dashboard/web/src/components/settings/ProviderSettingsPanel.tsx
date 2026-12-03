import type { FormEvent } from 'react'
import { KeyRound, RotateCcw, Sliders } from 'lucide-react'
import { useLab } from '../../context/LabContext'
import { formatDateTime, t } from '../../i18n'
import { AlertBanner, Badge, Button, Checkbox, FormField, Panel, TextInput } from '../../design-system'
import type { ProviderSettingsState } from './useProviderSettings'

const LOCAL_ENDPOINT_PRESETS = [
  { label: 'llama-server', url: 'http://127.0.0.1:8080' },
  { label: 'Ollama', url: 'http://127.0.0.1:11434' },
  { label: 'vLLM', url: 'http://127.0.0.1:8000' },
  { label: 'LM Studio', url: 'http://127.0.0.1:1234' },
] as const

const PRESET_CHIP =
  'inline-flex min-h-[var(--btn-height-sm)] items-center rounded-lg border px-2.5 ods-mono-data transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ' +
  '[@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]'

export function ProviderSettingsPanel({ state }: { state: ProviderSettingsState }) {
  const { lang } = useLab()
  const { providerCfg, form, setField, bounds, saving } = state

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void state.save()
  }

  const subtitle = providerCfg
    ? `${t(lang, '리비전', 'Revision')} r${providerCfg.revision}${
        providerCfg.updated_at ? ` · ${formatDateTime(providerCfg.updated_at, lang)} (${providerCfg.updated_by ?? 'operator'})` : ''
      }`
    : t(lang, '로컬 llama.cpp / OpenAI 호환 엔드포인트와 호출 한도를 설정합니다.', 'Configure local or explicit remote OpenAI-compatible endpoints and role quotas.')

  const numberField = (
    id: string,
    key: 'maxProjectCalls' | 'maxRoleCalls' | 'timeoutSeconds',
    range: [number, number],
    ko: string,
    en: string,
  ) => (
    <FormField label={t(lang, `${ko} (${range[0]}–${range[1]})`, `${en} (${range[0]}–${range[1]})`)} required>
      <TextInput
        id={id}
        type="number"
        className="font-mono"
        min={range[0]}
        max={range[1]}
        value={form[key]}
        onChange={(e) => setField(key, Number(e.target.value))}
      />
    </FormField>
  )

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Sliders aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
          <span>{t(lang, '추론 제공자 및 호출 예산 설정', 'Provider & Budget Configuration')}</span>
        </span>
      }
      subtitle={subtitle}
      action={
        <Button size="sm" variant="outline" disabled={saving} leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => void state.resetDefaults()}>
          {t(lang, '기본값 복원', 'Reset Defaults')}
        </Button>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {state.error && <AlertBanner tone="danger">{state.error}</AlertBanner>}

        <div className="space-y-1.5">
          <div className="ods-label-md text-fg-secondary">
            {t(lang, '로컬 서버 빠른 입력 프리셋 (루프백 전용)', 'One-Click Local Endpoint Presets (Loopback)')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {LOCAL_ENDPOINT_PRESETS.map((preset) => {
              const active = form.endpointUrl === preset.url
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setField('endpointUrl', preset.url)
                    setField('allowRemote', false)
                  }}
                  className={`${PRESET_CHIP} ${
                    active
                      ? 'border-accent bg-intent-accent-bg font-semibold text-intent-accent-fg'
                      : 'border-border-default bg-surface-2 text-fg-secondary hover:border-border-strong hover:text-fg-primary'
                  }`}
                >
                  {preset.label} · {preset.url.replace('http://127.0.0.1', '')}
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t(lang, '엔드포인트 URL (Endpoint URL)', 'Endpoint URL')} required>
            <TextInput
              id="cfg-endpoint"
              className="font-mono"
              value={form.endpointUrl}
              onChange={(e) => setField('endpointUrl', e.target.value)}
              placeholder="http://127.0.0.1:8080"
            />
          </FormField>
          <FormField label={t(lang, '기본 모델 이름 (Default Model)', 'Default Model')}>
            <TextInput
              id="cfg-default-model"
              className="font-mono"
              value={form.defaultModel}
              onChange={(e) => setField('defaultModel', e.target.value)}
              placeholder={t(lang, '예: qwen2.5-7b-instruct (비워두면 미지정)', 'e.g., qwen2.5-7b-instruct (optional)')}
            />
          </FormField>
        </div>

        <div className="rounded-xl border border-intent-attention-border bg-intent-attention-bg px-3.5 py-1.5">
          <Checkbox
            checked={form.allowRemote}
            onChange={(e) => setField('allowRemote', e.target.checked)}
            label={t(lang, '원격 HTTPS 엔드포인트 허용 (allow_remote)', 'Allow Remote HTTPS Endpoint (allow_remote)')}
            description={t(
              lang,
              '원격 HTTPS 제공자 사용 시 제한된 공개 메타데이터·역할 입력이 외부 서버로 전송됩니다. 개인 저장소의 비밀이나 보류 데이터는 전송하지 않습니다.',
              'Enabling remote HTTPS endpoints sends bounded request payloads to an external host. Keep private credentials and holdout data out of prompts.',
            )}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {numberField('cfg-max-proj', 'maxProjectCalls', bounds.max_project_calls, '프로젝트당 최대 호출', 'Max Project Calls')}
          {numberField('cfg-max-role', 'maxRoleCalls', bounds.max_role_calls, '역할당 최대 호출', 'Max Role Calls')}
          {numberField('cfg-timeout', 'timeoutSeconds', bounds.timeout_seconds, '요청 타임아웃 초', 'Timeout Seconds')}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <FormField
              label={
                <span className="inline-flex items-center gap-1">
                  <KeyRound aria-hidden="true" className="h-3.5 w-3.5 text-fg-muted" />
                  <span>{t(lang, 'API 키 환경 변수 이름 (값 입력 금지)', 'API Key Env Var Name (Never Secret Value)')}</span>
                </span>
              }
              hint={t(
                lang,
                '환경 변수 이름(대문자·밑줄)만 저장합니다. 실제 API 키 비밀 값은 대시보드나 SQLite에 절대 입력·저장하지 않습니다.',
                'Stores only the environment variable NAME (e.g. OAL_PROVIDER_API_KEY). Actual secret values are never entered or stored here.',
              )}
            >
              <TextInput
                id="cfg-api-key-env"
                className="font-mono"
                value={form.apiKeyEnv}
                onChange={(e) => setField('apiKeyEnv', e.target.value)}
                placeholder="OAL_PROVIDER_API_KEY"
                pattern="([A-Z_][A-Z0-9_]*)?"
              />
            </FormField>
            {providerCfg?.api_key_env && (
              <Badge tone={providerCfg.api_key_present ? 'verified' : 'attention'}>
                {providerCfg.api_key_present ? t(lang, '환경변수 감지됨', 'Env var present') : t(lang, '환경변수 미설정', 'Env var not set')}
              </Badge>
            )}
          </div>
          <FormField label={t(lang, '변경 기록자 (Actor)', 'Operator Actor')} required>
            <TextInput id="cfg-actor" className="font-mono" value={state.cfgActor} onChange={(e) => state.setCfgActor(e.target.value)} />
          </FormField>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
          <span className="ods-caption text-fg-muted">
            {t(lang, '지원 제공자', 'Providers')}:{' '}
            <code className="ods-mono-data break-all">{(providerCfg?.providers ?? ['mock', 'llama.cpp', 'openai_compat']).join(', ')}</code>
          </span>
          <Button type="submit" variant="primary" loading={saving}>
            {t(lang, '제공자 · 예산 설정 저장', 'Save Provider Settings')}
          </Button>
        </div>
      </form>
    </Panel>
  )
}
