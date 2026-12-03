import { useCallback, useEffect, useState } from 'react'
import { fetchDiscovery } from '../../api'
import { useLab } from '../../context/LabContext'
import type { EnrichedCandidate } from '../../types'

/**
 * Catalogue candidates live at page level so that the Import tab always has an
 * installed sample brief, even on a direct load of `/discover?tab=import`.
 */
export function useCatalogueCandidates(initial: { q: string; domain: string; candidate: string | null }) {
  const { notify } = useLab()
  const [query, setQuery] = useState(initial.q)
  const [domain, setDomain] = useState(initial.domain)
  const [items, setItems] = useState<EnrichedCandidate[]>([])
  const [sampleCandidate, setSampleCandidate] = useState<EnrichedCandidate | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(initial.candidate)
  const [loading, setLoading] = useState(true)

  const loadCandidates = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchDiscovery({ q: query, domain: domain || undefined })
      setItems(res.items)
      if (res.items.length > 0) {
        setSampleCandidate((prev) => prev ?? res.items[0])
        setSelectedId((prev) => (prev && res.items.some((i) => i.id === prev) ? prev : res.items[0].id))
      } else {
        setSelectedId(null)
      }
    } catch (err: any) {
      notify('error', err?.message ?? 'Failed to load candidates')
    } finally {
      setLoading(false)
    }
  }, [query, domain, notify])

  useEffect(() => {
    const timer = setTimeout(loadCandidates, 120)
    return () => clearTimeout(timer)
  }, [loadCandidates])

  const selected = items.find((i) => i.id === selectedId) ?? items[0] ?? null

  return {
    query,
    setQuery,
    domain,
    setDomain,
    items,
    selected,
    setSelectedId,
    loading,
    loadCandidates,
    sampleCandidate: sampleCandidate ?? items[0] ?? null,
  }
}

export type CatalogueState = ReturnType<typeof useCatalogueCandidates>
