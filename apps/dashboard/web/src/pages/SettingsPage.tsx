import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import { ConflictBanner } from '../design-system'
import { DomainRegistryPanel } from '../components/settings/DomainRegistryPanel'
import { LocalEnvPanel } from '../components/settings/LocalEnvPanel'
import { ProviderSettingsPanel } from '../components/settings/ProviderSettingsPanel'
import { SafeguardsEvalPanel } from '../components/settings/SafeguardsEvalPanel'
import { useProviderSettings } from '../components/settings/useProviderSettings'

export function SettingsPage() {
  const { lang } = useLab()
  const provider = useProviderSettings()

  return (
    <div className="space-y-6">
      <header>
        <p className="ods-caption uppercase tracking-wider text-fg-muted">{t(lang, '로컬 연구소 환경', 'Local Lab Configuration')}</p>
        <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '연구소 설정 및 상태', 'Settings & Operational Status')}</h1>
        <p className="mt-1 ods-body-md text-fg-secondary">
          {t(
            lang,
            '모델 제공자 엔드포인트·예산, 연결 상태 및 모델 탐색, 오프라인 안전장치 평가 하네스, 연구 분야 및 저장소 경계를 관리합니다.',
            'Configure model providers and budgets, probe endpoint health, run the offline safeguards evaluation harness, and inspect domains and storage boundaries.',
          )}
        </p>
      </header>

      {/* 409 stale-revision writes surface above the fold with an explicit reload path. */}
      {provider.conflict && (
        <ConflictBanner
          message={provider.conflict}
          lang={lang}
          reloading={provider.reloading}
          onReload={() => void provider.reloadAfterConflict()}
          onDismiss={provider.dismissConflict}
        />
      )}

      <ProviderSettingsPanel state={provider} />
      <LocalEnvPanel state={provider} />
      <SafeguardsEvalPanel />
      <DomainRegistryPanel />
    </div>
  )
}
