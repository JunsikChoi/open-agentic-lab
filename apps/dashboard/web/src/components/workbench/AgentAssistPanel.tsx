import { useState } from 'react'
import type { ReactNode } from 'react'
import { Bot, Sparkles } from 'lucide-react'
import type { EligibleRole, LabRecord, Lang } from '../../types'
import { roleName, statusName, t } from '../../i18n'
import { Badge, Button, FOCUS_RING, FormField, Panel, statusTone, TextInput } from '../../design-system'
import type { SuggestProvider } from './stageConfig'

interface ProviderSettings {
  endpoint_url?: string | null
  default_model?: string | null
}

function ProviderOption({ checked, onSelect, children }: { checked: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <label className="flex min-h-[var(--touch-desktop-min)] cursor-pointer items-center gap-2.5 ods-body-sm text-fg-primary pointer-coarse:min-h-[var(--touch-coarse-min)]">
      <input type="radio" name="provider" checked={checked} onChange={onSelect} className={`h-4 w-4 shrink-0 accent-[var(--intent-accent-solid)] ${FOCUS_RING}`} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </label>
  )
}

/** Bounded role assistance: every output is an UNVERIFIED LLM PROPOSAL that can never advance a gate. */
export function AgentAssistPanel({
  role,
  settings,
  lang,
  busy,
  onSuggest,
}: {
  role: EligibleRole | null
  settings: ProviderSettings | null | undefined
  lang: Lang
  busy: string | null
  onSuggest: (provider: SuggestProvider, alias: string) => void
}) {
  const [provider, setProvider] = useState<SuggestProvider>('mock')
  const [alias, setAlias] = useState('')
  const needsAlias =
    (provider === 'llama.cpp' && !alias.trim()) || (provider === 'openai_compat' && !alias.trim() && !settings?.default_model)

  return (
    <Panel
      title={
        <span className="flex items-center gap-1.5">
          <Bot aria-hidden="true" className="h-4 w-4 text-intent-agent-fg" />
          <span>{t(lang, '제한된 AI 보조 역할', 'Bounded Agent Assistance')}</span>
        </span>
      }
      subtitle={t(
        lang,
        '모델 제안은 참고 의견일 뿐이며, 게이트를 통과시키거나 실증 근거가 될 수 없습니다.',
        'Suggestions are logged as unverified proposals and never advance a gate.',
      )}
    >
      {role ? (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone="agent">{roleName(role.role, lang)}</Badge>
            <span className="ods-mono-data text-fg-muted">
              {t(lang, '남은 횟수', 'Remaining')}: {role.remaining_role_calls} (role) · {role.remaining_project_calls} (proj)
            </span>
          </div>
          <p className="rounded-lg border border-dashed border-intent-agent-border bg-intent-agent-bg p-3 ods-body-sm text-intent-agent-fg [overflow-wrap:anywhere]">
            {role.instruction}
          </p>

          <fieldset className="m-0 min-w-0 space-y-1 rounded-lg border border-border-default p-3">
            <legend className="px-1 ods-label-md text-fg-primary">{t(lang, '추론 제공자 선택', 'Inference Provider')}</legend>
            <ProviderOption checked={provider === 'mock'} onSelect={() => setProvider('mock')}>
              Mock ({role.mock_model}) · <span className="text-fg-muted">USD 0 / offline</span>
            </ProviderOption>
            <ProviderOption checked={provider === 'llama.cpp'} onSelect={() => setProvider('llama.cpp')}>
              Local llama.cpp (127.0.0.1:8080)
            </ProviderOption>
            <ProviderOption checked={provider === 'openai_compat'} onSelect={() => setProvider('openai_compat')}>
              OpenAI-compatible ({settings?.endpoint_url ?? 'configured endpoint'})
            </ProviderOption>
            {provider !== 'mock' && (
              <FormField label={t(lang, '모델 이름 / --alias', 'Model name / --alias')}>
                <TextInput
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  className="ods-mono-data"
                  placeholder={
                    provider === 'openai_compat' && settings?.default_model
                      ? `${t(lang, '기본 모델', 'Default')}: ${settings.default_model}`
                      : t(lang, '모델 이름 / --alias 필수 입력…', 'Enter model name / --alias…')
                  }
                />
              </FormField>
            )}
          </fieldset>

          {role.blocked_reason ? (
            <p className="ods-body-sm text-intent-danger-fg">{role.blocked_reason}</p>
          ) : (
            <Button
              variant="outline"
              className="w-full"
              disabled={!!busy || needsAlias}
              loading={busy === 'suggest'}
              onClick={() => onSuggest(provider, alias)}
              leftIcon={<Sparkles className="h-4 w-4" />}
            >
              {role.retry_of ? t(lang, '이전 실패 건 재시도', 'Retry Prior Attempt') : t(lang, '보조 제안 1회 요청', 'Invoke Role Suggestion')}
            </Button>
          )}
        </div>
      ) : (
        <p className="ods-body-sm text-fg-secondary">
          {t(
            lang,
            '현재 단계에는 연결된 보조 역할이 없거나 선행 게이트 승인이 필요합니다. (지원 단계: 가설·데이터·원고·심사)',
            'No assistance role is eligible at the current stage or prerequisite gate is not yet accepted.',
          )}
        </p>
      )}
    </Panel>
  )
}

export function RecordedSuggestions({ records, lang, onInspect }: { records: LabRecord[]; lang: Lang; onInspect: (id: string) => void }) {
  if (records.length === 0) return null
  return (
    <Panel title={t(lang, '기록된 모델 제안', 'Recorded Suggestions')}>
      <ul className="space-y-2.5">
        {records.slice(0, 4).map((r) => {
          const name = `${roleName(r.payload.role, lang)} · ${statusName(r.payload.status, lang)} · r${r.revision}`
          return (
            <li key={r.id}>
              <button
                type="button"
                aria-label={name}
                onClick={() => onInspect(r.id)}
                className={`block w-full min-w-0 rounded-lg border border-dashed border-intent-agent-border bg-intent-agent-bg p-3 text-left transition hover:border-intent-agent-solid ${FOCUS_RING}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="agent">{roleName(r.payload.role, lang)}</Badge>
                  <Badge tone={statusTone(r.payload.status)}>{statusName(r.payload.status, lang)}</Badge>
                </div>
                {r.payload.output?.suggestion && (
                  <p className="mt-2 line-clamp-3 ods-body-sm text-fg-primary [overflow-wrap:anywhere]">{r.payload.output.suggestion}</p>
                )}
                <div className="mt-1.5 ods-caption text-fg-muted [overflow-wrap:anywhere]">
                  {r.payload.provider} · {r.payload.model} · r{r.revision}
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
