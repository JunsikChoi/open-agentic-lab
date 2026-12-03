import { useCallback, useEffect, useState } from 'react'
import { ApiError, fetchProjectWorkbench } from '../../api'
import { useLab } from '../../context/LabContext'
import type { ProjectWorkbench, StructuredClaim } from '../../types'
import { STAGE_FIELDS } from './stageConfig'

/** Loads the workbench, owns the stage form state, and tracks 409 revision conflicts. */
export function useWorkbenchData(projectId: string | undefined) {
  const { notify, refreshAll } = useLab()
  const [wb, setWb] = useState<ProjectWorkbench | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [conflictMsg, setConflictMsg] = useState<string | null>(null)
  const [reloadingConflict, setReloadingConflict] = useState(false)
  const [formState, setFormState] = useState<Record<string, string>>({})
  const [structuredClaims, setStructuredClaims] = useState<StructuredClaim[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  // Gate rationale lives here so switching tabs never discards a half-written review.
  const [decisionReason, setDecisionReason] = useState('')
  const [decisionOutcome, setDecisionOutcome] = useState('not_evaluated')

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setErr(null)
      const data = await fetchProjectWorkbench(projectId)
      setWb(data)
      setConflictMsg(null)
      // Re-seed the active stage form from its latest submitted artifact (or blank fields).
      const fields = STAGE_FIELDS[data.project.stage]
      if (fields) {
        const activeRec = data.records.find((r) => r.id === data.active_by_stage[data.project.stage])
        const existing = activeRec?.kind === 'artifact' ? activeRec.payload.content : null
        const initial: Record<string, string> = {}
        for (const f of fields) initial[f] = existing?.[f] !== undefined ? String(existing[f]) : ''
        setFormState(initial)
        setStructuredClaims(data.project.stage === 'manuscript' && Array.isArray(existing?.claims) ? existing.claims : [])
      }
    } catch (e: any) {
      setErr(e?.message ?? 'Could not load project workbench.')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    setLoading(true)
    void load()
  }, [load])

  const reloadAll = useCallback(async () => {
    await Promise.all([load(), refreshAll()])
  }, [load, refreshAll])

  const handleMutationError = useCallback(
    (error: any, fallback: string) => {
      if (error instanceof ApiError && error.status === 409) setConflictMsg(error.message)
      notify('error', error?.message ?? fallback)
    },
    [notify],
  )

  /** Runs one mutation at a time under a busy key; 409s raise the ConflictBanner. Resolves true on success. */
  const perform = useCallback(
    async (key: string, fallback: string, fn: () => Promise<void>): Promise<boolean> => {
      setBusy(key)
      try {
        await fn()
        return true
      } catch (error: any) {
        handleMutationError(error, fallback)
        return false
      } finally {
        setBusy(null)
      }
    },
    [handleMutationError],
  )

  const reloadConflict = useCallback(async () => {
    setReloadingConflict(true)
    try {
      await reloadAll()
    } finally {
      setReloadingConflict(false)
    }
  }, [reloadAll])

  return {
    wb,
    loading,
    err,
    conflictMsg,
    setConflictMsg,
    reloadingConflict,
    reloadConflict,
    formState,
    setFormState,
    structuredClaims,
    setStructuredClaims,
    busy,
    decisionReason,
    setDecisionReason,
    decisionOutcome,
    setDecisionOutcome,
    perform,
    reloadAll,
  }
}

export type WorkbenchData = ReturnType<typeof useWorkbenchData>
