import { useCallback, useEffect, useState } from 'react'
import { ApiError, fetchLab, fetchProviderSettings, saveProviderSettings } from '../../api'
import { useLab } from '../../context/LabContext'
import { t } from '../../i18n'
import type { LabSummary, ProviderSettings } from '../../types'

export interface ProviderForm {
  endpointUrl: string
  allowRemote: boolean
  defaultModel: string
  maxProjectCalls: number
  maxRoleCalls: number
  timeoutSeconds: number
  apiKeyEnv: string
}

const DEFAULT_FORM: ProviderForm = {
  endpointUrl: 'http://127.0.0.1:8080',
  allowRemote: false,
  defaultModel: '',
  maxProjectCalls: 12,
  maxRoleCalls: 4,
  timeoutSeconds: 60,
  apiKeyEnv: '',
}

function formFrom(cfg: ProviderSettings | null | undefined): ProviderForm {
  if (!cfg) return DEFAULT_FORM
  return {
    endpointUrl: cfg.endpoint_url,
    allowRemote: cfg.allow_remote,
    defaultModel: cfg.default_model ?? '',
    maxProjectCalls: cfg.max_project_calls,
    maxRoleCalls: cfg.max_role_calls,
    timeoutSeconds: cfg.timeout_seconds,
    apiKeyEnv: cfg.api_key_env ?? '',
  }
}

export type LlamaCheck = LabSummary['llama_server']

/**
 * Provider and budget settings with optimistic-concurrency writes. A 409 from the
 * server is surfaced as `conflict` (rendered as a ConflictBanner) instead of a generic error.
 */
export function useProviderSettings() {
  const { lang, lab, actor, notify, refreshAll } = useLab()
  const [providerCfg, setProviderCfg] = useState<ProviderSettings | null>(lab?.provider_settings ?? null)
  const [form, setForm] = useState<ProviderForm>(() => formFrom(lab?.provider_settings))
  const [cfgActor, setCfgActor] = useState(actor)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  const [llamaCheck, setLlamaCheck] = useState<LlamaCheck | null>(lab?.llama_server ?? null)
  const [checking, setChecking] = useState(false)

  const setField = useCallback(<K extends keyof ProviderForm>(key: K, value: ProviderForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }, [])

  const syncFromSettings = useCallback((cfg: ProviderSettings) => {
    setProviderCfg(cfg)
    setForm(formFrom(cfg))
  }, [])

  const loadProviderSettings = useCallback(async () => {
    try {
      syncFromSettings(await fetchProviderSettings())
      setConflict(null)
      setError(null)
    } catch (err: any) {
      notify('error', err?.message ?? 'Failed to load provider settings')
    }
  }, [notify, syncFromSettings])

  useEffect(() => {
    if (lab?.provider_settings && !providerCfg) syncFromSettings(lab.provider_settings)
    if (lab?.llama_server && !llamaCheck) setLlamaCheck(lab.llama_server)
  }, [lab, providerCfg, llamaCheck, syncFromSettings])

  useEffect(() => {
    loadProviderSettings()
  }, [loadProviderSettings])

  useEffect(() => {
    setCfgActor(actor)
  }, [actor])

  const write = async (payload: Parameters<typeof saveProviderSettings>[0], successMessage: (rev: number) => string, fallback: string) => {
    setError(null)
    setConflict(null)
    setSaving(true)
    try {
      const updated = await saveProviderSettings(payload)
      syncFromSettings(updated)
      setLlamaCheck(null)
      notify('success', successMessage(updated.revision))
      await refreshAll()
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 409) setConflict(err.message)
      else setError(err?.message ?? fallback)
      notify('error', err?.message ?? fallback)
    } finally {
      setSaving(false)
    }
  }

  const save = () =>
    write(
      {
        actor: cfgActor.trim() || actor,
        expected_revision: providerCfg?.revision ?? 0,
        endpoint_url: form.endpointUrl.trim(),
        allow_remote: form.allowRemote,
        default_model: form.defaultModel.trim() || null,
        max_project_calls: Number(form.maxProjectCalls),
        max_role_calls: Number(form.maxRoleCalls),
        timeout_seconds: Number(form.timeoutSeconds),
        api_key_env: form.apiKeyEnv.trim() || null,
      },
      (rev) => t(lang, `제공자 및 예산 설정이 저장되었습니다 (rev ${rev}).`, `Provider and budget settings saved (rev ${rev}).`),
      'Failed to save provider settings',
    )

  const resetDefaults = () =>
    write(
      {
        actor: cfgActor.trim() || actor,
        expected_revision: providerCfg?.revision ?? 0,
        endpoint_url: null,
        allow_remote: null,
        default_model: null,
        max_project_calls: null,
        max_role_calls: null,
        timeout_seconds: null,
        api_key_env: null,
      },
      () => t(lang, '제공자 설정이 기본값으로 복원되었습니다.', 'Provider settings reset to defaults.'),
      'Failed to reset provider settings',
    )

  const reloadAfterConflict = async () => {
    setReloading(true)
    try {
      await Promise.all([loadProviderSettings(), refreshAll()])
    } finally {
      setReloading(false)
    }
  }

  const checkHealth = async () => {
    setChecking(true)
    try {
      setLlamaCheck((await fetchLab(true)).llama_server)
    } catch (err: any) {
      notify('error', err?.message ?? 'Probe failed')
    } finally {
      setChecking(false)
    }
  }

  const bounds = providerCfg?.bounds ?? {
    max_project_calls: [1, 100] as [number, number],
    max_role_calls: [1, 50] as [number, number],
    timeout_seconds: [5, 180] as [number, number],
  }

  return {
    providerCfg,
    form,
    setField,
    cfgActor,
    setCfgActor,
    saving,
    error,
    conflict,
    dismissConflict: () => setConflict(null),
    reloading,
    reloadAfterConflict,
    save,
    resetDefaults,
    bounds,
    llamaCheck,
    checking,
    checkHealth,
  }
}

export type ProviderSettingsState = ReturnType<typeof useProviderSettings>
