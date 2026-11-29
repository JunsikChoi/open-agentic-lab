import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { fetchLab, fetchReviews, fetchWorkspace } from '../api'
import { setDynamicDomainRegistry } from '../i18n'
import type { LabSummary, Lang, ReviewQueue, Theme, WorkspaceSnapshot } from '../types'

interface Toast {
  id: number
  kind: 'success' | 'error' | 'info'
  message: string
}

interface LabContextValue {
  lang: Lang
  setLang: (lang: Lang) => void
  theme: Theme
  toggleTheme: () => void
  actor: string
  setActor: (actor: string) => void
  lab: LabSummary | null
  workspace: WorkspaceSnapshot | null
  reviews: ReviewQueue | null
  loading: boolean
  error: string | null
  refreshAll: () => Promise<void>
  notify: (kind: Toast['kind'], message: string) => void
  toasts: Toast[]
  dismissToast: (id: number) => void
}

const LabContext = createContext<LabContextValue | null>(null)

function initialLang(): Lang {
  const params = new URLSearchParams(window.location.search)
  const q = params.get('lang')
  if (q === 'en' || q === 'ko') return q
  const saved = localStorage.getItem('oal_lang')
  return saved === 'en' ? 'en' : 'ko'
}

function initialTheme(): Theme {
  const saved = localStorage.getItem('oal_theme')
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function LabProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [actor, setActorState] = useState<string>(() => localStorage.getItem('oal_actor') || 'investigator')
  const [lab, setLab] = useState<LabSummary | null>(null)
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null)
  const [reviews, setReviews] = useState<ReviewQueue | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])

  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.setItem('oal_lang', lang)
  }, [lang])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('oal_theme', theme)
  }, [theme])

  const setLang = useCallback((next: Lang) => setLangState(next), [])
  const toggleTheme = useCallback(() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark')), [])
  const setActor = useCallback((name: string) => {
    const clean = name.trim() || 'investigator'
    setActorState(clean)
    localStorage.setItem('oal_actor', clean)
  }, [])

  const notify = useCallback((kind: Toast['kind'], message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }])
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id))
    }, 5200)
  }, [])

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const refreshAll = useCallback(async () => {
    try {
      setError(null)
      const [labRes, wsRes, revRes] = await Promise.all([fetchLab(), fetchWorkspace(), fetchReviews()])
      setDynamicDomainRegistry(labRes.domain_registry ?? null)
      setLab(labRes)
      setWorkspace(wsRes)
      setReviews(revRes)
    } catch (err: any) {
      setError(err?.message || 'Failed to reach local Open Agentic Lab API.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshAll()
  }, [refreshAll])

  return (
    <LabContext.Provider
      value={{
        lang,
        setLang,
        theme,
        toggleTheme,
        actor,
        setActor,
        lab,
        workspace,
        reviews,
        loading,
        error,
        refreshAll,
        notify,
        toasts,
        dismissToast,
      }}
    >
      {children}
    </LabContext.Provider>
  )
}

export function useLab() {
  const ctx = useContext(LabContext)
  if (!ctx) throw new Error('useLab must be used inside LabProvider')
  return ctx
}
