import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BookOpen, FileJson, Globe, Layers } from 'lucide-react'
import { registerDomain } from '../api'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import type { CustomDomainDefinition, DomainPreset } from '../types'
import { Tabs } from '../design-system'
import { CustomDomainModal } from '../components/CustomDomainModal'
import { DiscoveryArxivTab } from '../components/DiscoveryArxivTab'
import { DiscoveryDomainsTab } from '../components/DiscoveryDomainsTab'
import { DiscoveryImportTab } from '../components/DiscoveryImportTab'
import { DiscoveryCatalogueTab } from '../components/discovery/DiscoveryCatalogueTab'
import { FALLBACK_DOMAINS } from '../components/discovery/DomainPills'
import { useCatalogueCandidates } from '../components/discovery/useCatalogueCandidates'

type DiscoveryTab = 'catalogue' | 'arxiv' | 'domains' | 'import'

function parseTabParam(raw: string | null): DiscoveryTab {
  return raw === 'arxiv' || raw === 'domains' || raw === 'import' || raw === 'catalogue' ? raw : 'catalogue'
}

function TabLabel({ icon: Icon, label }: { icon: ComponentType<{ className?: string }>; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-flex">
        <Icon className="h-3.5 w-3.5 shrink-0" />
      </span>
      <span>{label}</span>
    </span>
  )
}

export function DiscoveryPage() {
  const { lang, lab, actor, notify, refreshAll } = useLab()
  const [searchParams, setSearchParams] = useSearchParams()
  const [mainTab, setMainTab] = useState<DiscoveryTab>(() => parseTabParam(searchParams.get('tab')))
  const [arxivDomain, setArxivDomain] = useState(searchParams.get('domain') || 'hydrology')
  const catalogue = useCatalogueCandidates({
    q: searchParams.get('q') ?? '',
    domain: searchParams.get('domain') ?? '',
    candidate: searchParams.get('candidate'),
  })

  // Custom domain modal state (shared by the Domains and arXiv tabs)
  const [domainModalOpen, setDomainModalOpen] = useState(false)
  const [domainPreset, setDomainPreset] = useState<DomainPreset | null>(null)
  const [editingDomain, setEditingDomain] = useState<CustomDomainDefinition | null>(null)
  const [quickRegisteringPresetId, setQuickRegisteringPresetId] = useState<string | null>(null)

  // Follow URL changes from the CommandPalette or sidebar.
  useEffect(() => {
    setMainTab(parseTabParam(searchParams.get('tab')))
  }, [searchParams])

  const switchTab = (next: DiscoveryTab) => {
    setMainTab(next)
    const nextParams = new URLSearchParams(searchParams)
    if (next === 'catalogue') nextParams.delete('tab')
    else nextParams.set('tab', next)
    setSearchParams(nextParams, { replace: true })
  }

  const openArxivFor = (domainId: string) => {
    setArxivDomain(domainId)
    switchTab('arxiv')
  }

  const domains = lab?.domains ?? FALLBACK_DOMAINS

  const openDomainModal = (preset: DomainPreset | null, editing: CustomDomainDefinition | null) => {
    setDomainPreset(preset)
    setEditingDomain(editing)
    setDomainModalOpen(true)
  }

  const quickRegisterPreset = async (preset: DomainPreset, opts?: { jumpToArxiv?: boolean }) => {
    setQuickRegisteringPresetId(preset.id)
    try {
      const saved = await registerDomain({
        id: preset.id,
        label_en: preset.label_en,
        label_ko: preset.label_ko,
        description: preset.description,
        default_query: preset.default_query,
        arxiv_categories: preset.arxiv_categories,
        actor,
        safety_attestation: true,
        revision: 0,
      })
      await refreshAll()
      notify(
        'success',
        t(lang, `프리셋 연구 분야 '${saved.label_ko}'가 바로 등록되었습니다.`, `Starter domain '${saved.label_en}' registered.`),
      )
      if (opts?.jumpToArxiv || mainTab === 'arxiv') setArxivDomain(saved.id)
    } catch (err: any) {
      notify('error', err?.message ?? t(lang, '프리셋 등록에 실패했습니다.', 'Failed to register preset domain.'))
    } finally {
      setQuickRegisteringPresetId(null)
    }
  }

  const tabs = [
    { id: 'catalogue', label: <TabLabel icon={BookOpen} label={t(lang, '공개 후보 목록', 'Public Catalogue')} /> },
    { id: 'arxiv', label: <TabLabel icon={Globe} label={t(lang, 'arXiv 논문 · LLM 연구 탐색', 'arXiv & LLM Gap Discovery')} /> },
    { id: 'domains', label: <TabLabel icon={Layers} label={t(lang, '연구 분야 관리', 'Custom Domains')} /> },
    { id: 'import', label: <TabLabel icon={FileJson} label={t(lang, '공개 브리프 검증', 'Import Public Brief')} /> },
  ]

  return (
    <div className="space-y-5">
      <header>
        <p className="ods-caption uppercase tracking-wider text-accent">
          {t(lang, '열린 문제 탐색기 2.0', 'Open Problem Discovery Engine 2.0')}
        </p>
        <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '연구 후보 탐색 및 트리아지', 'Discovery & Candidate Triage')}</h1>
        <p className="mt-1 ods-body-md text-fg-secondary">
          {t(
            lang,
            '공개 카탈로그, 실시간 arXiv 논문 탐색, 로컬 LLM 연구 공백 합성, 사용자 연구 분야 관리 및 Portal 브리프 검증을 수행합니다.',
            'Browse curated briefs, explore live arXiv snapshots, synthesize grounded LLM proposals, manage custom domains and validate Portal briefs.',
          )}
        </p>
      </header>

      <Tabs
        items={tabs}
        value={mainTab}
        onChange={(id) => switchTab(parseTabParam(id))}
        ariaLabel={t(lang, '탐색 모드 탭', 'Discovery modes')}
      />

      {mainTab === 'catalogue' && <DiscoveryCatalogueTab catalogue={catalogue} domains={domains} onOpenArxiv={openArxivFor} />}

      {mainTab === 'arxiv' && (
        <DiscoveryArxivTab
          selectedDomain={arxivDomain}
          onSelectDomain={setArxivDomain}
          onQuickRegisterPreset={(preset) => quickRegisterPreset(preset, { jumpToArxiv: true })}
          registeringPresetId={quickRegisteringPresetId}
        />
      )}

      {mainTab === 'domains' && (
        <DiscoveryDomainsTab
          onOpenNewDomain={() => openDomainModal(null, null)}
          onQuickRegisterPreset={(preset) => quickRegisterPreset(preset)}
          onOpenPreset={(preset) => openDomainModal(preset, null)}
          registeringPresetId={quickRegisteringPresetId}
          onOpenRefine={(dom) => openDomainModal(null, dom)}
          onJumpToArxiv={openArxivFor}
        />
      )}

      {mainTab === 'import' && <DiscoveryImportTab sampleCandidate={catalogue.sampleCandidate} />}

      <CustomDomainModal
        open={domainModalOpen}
        onClose={() => setDomainModalOpen(false)}
        initialPreset={domainPreset}
        editingDomain={editingDomain}
        onSaved={(saved) => {
          setDomainModalOpen(false)
          if (mainTab === 'arxiv') setArxivDomain(saved.id)
        }}
      />
    </div>
  )
}
