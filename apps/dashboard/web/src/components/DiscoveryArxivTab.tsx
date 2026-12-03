import { useEffect, useState } from 'react'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import type { DomainPreset, SynthesisRun } from '../types'
import { AlertBanner } from '../design-system'
import { ARXIV_SECTION_IDS, DiscoveryStepper, SelectionBar, scrollToSection } from './discovery/ArxivProgress'
import { ArxivPaperList, ArxivSnapshotHistory } from './discovery/ArxivPaperList'
import { ArxivDomainStrip, ArxivSearchPanel } from './discovery/ArxivSearchPanel'
import { AcceptChecksModal, TriageDecisionModal } from './discovery/CandidateModals'
import { FALLBACK_DOMAINS } from './discovery/DomainPills'
import { SynthesisPanel } from './discovery/SynthesisPanel'
import { SynthesisQueue } from './discovery/SynthesisQueue'
import { useArxivDiscovery } from './discovery/useArxivDiscovery'

/**
 * Discovery 2.0 · arXiv & LLM gap discovery in three steps:
 * 1. domain & live arXiv search → 2. select papers → 3. LLM gap synthesis & human triage.
 */
export function DiscoveryArxivTab({
  selectedDomain,
  onSelectDomain,
  onQuickRegisterPreset,
  registeringPresetId = null,
}: {
  selectedDomain: string
  onSelectDomain: (domainId: string) => void
  onQuickRegisterPreset: (preset: DomainPreset) => void | Promise<void>
  registeringPresetId?: string | null
}) {
  const { lang, lab } = useLab()
  const domains = lab?.domains ?? FALLBACK_DOMAINS
  const registry = lab?.domain_registry
  const worldModelsPreset = registry?.presets.find((p) => p.id === 'world_models') ?? null
  const activeDomain = domains.includes(selectedDomain) ? selectedDomain : (domains[0] ?? 'hydrology')
  const activeDomainDef =
    registry?.custom.find((d) => d.id === activeDomain) ?? registry?.builtin.find((d) => d.id === activeDomain) ?? null

  const arxiv = useArxivDiscovery(activeDomain)
  const [lastRunFailed, setLastRunFailed] = useState(false)
  // A failed run on one domain must not mark step 3 blocked on another.
  useEffect(() => setLastRunFailed(false), [activeDomain])
  const { selectedOk, selectedArxivIds, activeCandidate } = arxiv

  const onSynthesized = async (run: SynthesisRun) => {
    setLastRunFailed(run.status === 'failed')
    await arxiv.loadOfflineData()
  }

  const pendingReviewCount = arxiv.synthItems.filter((c) => (c.triage_status ?? 'unreviewed') === 'unreviewed').length
  const candidateSubtitle = activeCandidate ? `${activeCandidate.id} · triage rev ${activeCandidate.triage_revision ?? 0}` : undefined

  return (
    <div className="space-y-6">
      <DiscoveryStepper
        lang={lang}
        input={{ hasOkSnapshot: Boolean(selectedOk), selectedCount: selectedArxivIds.length, lastRunFailed, pendingReviewCount }}
      />

      <ArxivDomainStrip
        domains={domains}
        activeDomain={activeDomain}
        onSelectDomain={onSelectDomain}
        worldModelsPreset={worldModelsPreset}
        registeringPresetId={registeringPresetId}
        onQuickRegisterPreset={onQuickRegisterPreset}
      />

      <ArxivSearchPanel activeDomain={activeDomain} domainDef={activeDomainDef} onSearched={arxiv.afterSearch} />

      <div className="space-y-3">
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="min-w-0 space-y-4 lg:col-span-4">
            <ArxivSnapshotHistory
              snapshots={arxiv.snapshots}
              loading={arxiv.snapshotsLoading}
              selectedId={arxiv.selectedSnapshot?.snapshot_id ?? null}
              onSelect={arxiv.selectSnapshot}
            />
            <SynthesisPanel
              activeDomain={activeDomain}
              snapshot={arxiv.selectedSnapshot}
              selectedIds={selectedArxivIds}
              onSynthesized={onSynthesized}
            />
          </div>
          <div className="min-w-0 lg:col-span-8">
            <ArxivPaperList snapshot={arxiv.selectedSnapshot} selectedIds={selectedArxivIds} onToggle={arxiv.togglePaper} />
          </div>
        </div>

        {selectedOk && selectedOk.papers.length > 0 && (
          <SelectionBar
            lang={lang}
            selected={selectedArxivIds.length}
            total={selectedOk.papers.length}
            onSelectAll={arxiv.selectAllPapers}
            onClear={arxiv.clearPapers}
            onContinue={() => scrollToSection(ARXIV_SECTION_IDS.synthesis, '#synth-focus')}
          />
        )}
      </div>

      <SynthesisQueue
        items={arxiv.synthItems}
        runs={arxiv.synthRuns}
        loading={arxiv.synthLoading}
        onTriage={arxiv.openTriage}
        onAccept={arxiv.openAccept}
      />

      <AcceptChecksModal
        open={arxiv.acceptOpen && Boolean(activeCandidate)}
        targetId={activeCandidate?.id ?? null}
        unverifiedProposal
        onClose={arxiv.closeAccept}
        lang={lang}
        title={t(lang, '합성 연구 후보 수락 및 G1 프로젝트 개설', 'Accept Synthesized Proposal & Open G1 Study')}
        subtitle={candidateSubtitle}
        notice={
          <AlertBanner tone="agent">
            {t(
              lang,
              '미검증 LLM 제안입니다. 아래 4가지 연구자 직접 확인 소견을 기록해야 G1 프로젝트가 개설됩니다.',
              'This is an UNVERIFIED LLM PROPOSAL. Record your own verification across all four required checks to open a G1 project.',
            )}
          </AlertBanner>
        }
        sourceLabel={t(lang, '1. 인용 arXiv 원문 확인 (Source)', '1. Primary Source Check (arXiv)')}
        submitLabel={t(lang, '채택 및 G1 프로젝트 개설', 'Accept & Open Project')}
        onSubmit={arxiv.acceptCandidate}
      />

      <TriageDecisionModal
        decision={activeCandidate ? arxiv.triage : null}
        targetId={activeCandidate?.id ?? null}
        onClose={arxiv.closeTriage}
        lang={lang}
        title={
          arxiv.triage === 'declined'
            ? t(lang, '합성 후보 기각 기록', 'Decline Synthesized Proposal')
            : t(lang, '합성 후보 보류 기록', 'Defer Synthesized Proposal')
        }
        subtitle={candidateSubtitle}
        onSubmit={arxiv.triageCandidate}
      />
    </div>
  )
}
