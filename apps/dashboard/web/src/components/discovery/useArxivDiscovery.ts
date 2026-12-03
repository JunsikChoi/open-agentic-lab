import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { acceptSynthesizedCandidate, fetchPapers, fetchSynthesizedDiscovery, triageSynthesizedCandidate } from '../../api'
import { useLab } from '../../context/LabContext'
import { t } from '../../i18n'
import type { ArxivSnapshot, SynthesisRun, SynthesizedCandidate } from '../../types'
import type { AcceptChecks, TriageDecision } from './CandidateModals'

/**
 * Offline arXiv snapshot cache, paper selection and the synthesized-candidate
 * review queue for one domain. Network fetches happen only in ArxivSearchPanel.
 */
export function useArxivDiscovery(activeDomain: string) {
  const { lang, actor, notify, refreshAll } = useLab()
  const navigate = useNavigate()

  const [snapshots, setSnapshots] = useState<ArxivSnapshot[]>([])
  const [snapshotsLoading, setSnapshotsLoading] = useState(true)
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(null)
  const [selectedArxivIds, setSelectedArxivIds] = useState<string[]>([])

  const [synthItems, setSynthItems] = useState<SynthesizedCandidate[]>([])
  const [synthRuns, setSynthRuns] = useState<SynthesisRun[]>([])
  const [synthLoading, setSynthLoading] = useState(true)

  const [activeCandidate, setActiveCandidate] = useState<SynthesizedCandidate | null>(null)
  const [acceptOpen, setAcceptOpen] = useState(false)
  const [triage, setTriage] = useState<TriageDecision | null>(null)

  const loadOfflineData = useCallback(async () => {
    setSnapshotsLoading(true)
    setSynthLoading(true)
    try {
      const [papersRes, synthRes] = await Promise.all([
        fetchPapers({ domain: activeDomain, limit: 30 }),
        fetchSynthesizedDiscovery(activeDomain),
      ])
      setSnapshots(papersRes.items)
      setSelectedSnapshotId((prev) => {
        if (prev && papersRes.items.some((s) => s.snapshot_id === prev)) return prev
        const firstOk = papersRes.items.find((s) => s.status === 'ok')
        return firstOk?.snapshot_id ?? papersRes.items[0]?.snapshot_id ?? null
      })
      setSynthItems(synthRes.items)
      setSynthRuns(synthRes.runs)
    } catch (err: any) {
      notify('error', err?.message ?? 'Failed to load cached arXiv snapshots')
    } finally {
      setSnapshotsLoading(false)
      setSynthLoading(false)
    }
  }, [activeDomain, notify])

  useEffect(() => {
    loadOfflineData()
  }, [loadOfflineData])

  const selectedSnapshot = snapshots.find((s) => s.snapshot_id === selectedSnapshotId) ?? null
  const selectedOk = selectedSnapshot?.status === 'ok' ? selectedSnapshot : null

  // A newly selected OK snapshot pre-selects all of its papers.
  useEffect(() => {
    setSelectedArxivIds(selectedSnapshot && selectedSnapshot.status === 'ok' ? selectedSnapshot.papers.map((p) => p.arxiv_id) : [])
  }, [selectedSnapshot?.snapshot_id])

  const togglePaper = (arxivId: string) =>
    setSelectedArxivIds((prev) => (prev.includes(arxivId) ? prev.filter((id) => id !== arxivId) : [...prev, arxivId]))
  const selectAllPapers = () => setSelectedArxivIds(selectedOk ? selectedOk.papers.map((p) => p.arxiv_id) : [])
  const clearPapers = () => setSelectedArxivIds([])

  const afterSearch = async (snapshotId: string) => {
    await loadOfflineData()
    setSelectedSnapshotId(snapshotId)
  }

  const openAccept = (cand: SynthesizedCandidate) => {
    setActiveCandidate(cand)
    setAcceptOpen(true)
  }
  const openTriage = (cand: SynthesizedCandidate, decision: TriageDecision) => {
    setActiveCandidate(cand)
    setTriage(decision)
  }

  const acceptCandidate = async ({ checks, reason }: { checks: AcceptChecks; reason: string }) => {
    if (!activeCandidate) return
    const proj = await acceptSynthesizedCandidate(activeCandidate.id, {
      actor,
      reason,
      sha256: activeCandidate.sha256,
      triage_revision: activeCandidate.triage_revision ?? 0,
      checks,
    })
    notify(
      'success',
      t(
        lang,
        '합성 후보가 연구자 검토 후 수락되어 G1 프로젝트가 개설되었습니다.',
        'Synthesized proposal accepted after investigator checks; G1 project opened.',
      ),
    )
    setAcceptOpen(false)
    await refreshAll()
    navigate(`/projects/${proj.id}`)
  }

  const triageCandidate = async ({ decision, reason }: { decision: TriageDecision; reason: string }) => {
    if (!activeCandidate) return
    await triageSynthesizedCandidate(activeCandidate.id, {
      decision,
      actor,
      reason,
      sha256: activeCandidate.sha256,
      triage_revision: activeCandidate.triage_revision ?? 0,
    })
    notify('success', t(lang, '후보 트리아지 결정이 기록되었습니다.', 'Candidate triage decision recorded.'))
    setTriage(null)
    await Promise.all([loadOfflineData(), refreshAll()])
  }

  return {
    snapshots,
    snapshotsLoading,
    selectedSnapshot,
    selectedOk,
    selectSnapshot: setSelectedSnapshotId,
    selectedArxivIds,
    togglePaper,
    selectAllPapers,
    clearPapers,
    afterSearch,
    loadOfflineData,
    synthItems,
    synthRuns,
    synthLoading,
    activeCandidate,
    acceptOpen,
    closeAccept: () => setAcceptOpen(false),
    triage,
    closeTriage: () => setTriage(null),
    openAccept,
    openTriage,
    acceptCandidate,
    triageCandidate,
  }
}

export type ArxivDiscoveryState = ReturnType<typeof useArxivDiscovery>
