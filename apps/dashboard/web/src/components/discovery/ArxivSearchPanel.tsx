import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Globe, Plus, Search } from 'lucide-react'
import { searchArxivPapers } from '../../api'
import { useLab } from '../../context/LabContext'
import { formatDateTime, t } from '../../i18n'
import type { CustomDomainDefinition, DomainPreset } from '../../types'
import { AlertBanner, Button, FormField, Panel, SegmentedControl, Select, Surface, TextInput } from '../../design-system'
import { DomainPills } from './DomainPills'

type SortBy = 'relevance' | 'submitted' | 'updated'
type CategoryScope = 'domain' | 'all'

/** Step 1 · domain selection strip with the one-click World Models preset. */
export function ArxivDomainStrip({
  domains,
  activeDomain,
  onSelectDomain,
  worldModelsPreset,
  registeringPresetId,
  onQuickRegisterPreset,
}: {
  domains: readonly string[]
  activeDomain: string
  onSelectDomain: (domainId: string) => void
  worldModelsPreset: DomainPreset | null
  registeringPresetId: string | null
  onQuickRegisterPreset: (preset: DomainPreset) => void | Promise<void>
}) {
  const { lang, lab } = useLab()
  return (
    <Surface layer={1} padded className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="ods-heading-sm text-fg-primary">{t(lang, '탐색 대상 연구 분야 선택', 'Select Research Domain')}</h2>
        {worldModelsPreset && !worldModelsPreset.registered && (
          <Button
            size="sm"
            variant="secondary"
            loading={registeringPresetId === worldModelsPreset.id}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => onQuickRegisterPreset(worldModelsPreset)}
          >
            {t(lang, 'AI 월드 모델 (JEPA) 바로 추가', 'Add World Models & JEPA')}
          </Button>
        )}
      </div>
      <DomainPills
        domains={domains}
        value={activeDomain}
        onSelect={onSelectDomain}
        lang={lang}
        registry={lab?.domain_registry}
        ariaLabel={t(lang, '탐색 대상 연구 분야', 'Research domain')}
      />
    </Surface>
  )
}

/** Live arXiv search. The only network path in the tab; every result becomes an immutable snapshot. */
export function ArxivSearchPanel({
  activeDomain,
  domainDef,
  onSearched,
}: {
  activeDomain: string
  domainDef: Pick<CustomDomainDefinition, 'default_query' | 'arxiv_categories'> | null
  onSearched: (snapshotId: string, domain: string) => Promise<void>
}) {
  const { lang, notify } = useLab()
  const [queryText, setQueryText] = useState(domainDef?.default_query ?? '')
  const [maxResults, setMaxResults] = useState(10)
  const [sortBy, setSortBy] = useState<SortBy>('relevance')
  const [scope, setScope] = useState<CategoryScope>('domain')
  const [searching, setSearching] = useState(false)
  const [searchErr, setSearchErr] = useState<string | null>(null)
  const [cooldownHint, setCooldownHint] = useState<string | null>(null)

  // Monotonic token incremented on every domain switch and search so A -> B -> A can never apply stale results.
  const visitRef = useRef(0)
  const domainRef = useRef(activeDomain)
  domainRef.current = activeDomain

  useEffect(() => {
    visitRef.current += 1
    setQueryText(domainDef?.default_query ?? '')
    setSearchErr(null)
    setSearching(false)
  }, [activeDomain, domainDef?.default_query])

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault()
    const requestDomain = activeDomain
    const runToken = ++visitRef.current
    const isCurrent = () => runToken === visitRef.current && requestDomain === domainRef.current
    setSearchErr(null)
    setCooldownHint(null)
    setSearching(true)
    try {
      const snap = await searchArxivPapers({
        domain: requestDomain,
        query: queryText.trim() || null,
        max_results: maxResults,
        categories: scope === 'domain' ? null : [],
        sort: sortBy,
      })
      if (!isCurrent()) return
      if (snap.next_fetch_at) setCooldownHint(snap.next_fetch_at)
      if (snap.status === 'failed') notify('error', `arXiv: ${snap.error ?? 'failed'}`)
      else notify('success', t(lang, `arXiv 스냅샷 저장 완료 (${snap.paper_count}편)`, `Saved arXiv snapshot (${snap.paper_count} papers).`))
      await onSearched(snap.snapshot_id, requestDomain)
    } catch (err: any) {
      if (!isCurrent()) return
      setSearchErr(err?.message ?? 'arXiv search failed')
      notify('error', err?.message ?? 'arXiv search failed')
    } finally {
      if (isCurrent()) setSearching(false)
    }
  }

  const categories = domainDef?.arxiv_categories ?? []

  return (
    <Panel
      id="arxiv-step-search"
      title={
        <span className="flex items-center gap-2">
          <Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-info-fg" />
          <span>{t(lang, 'arXiv 실시간 논문 검색 (스냅샷 저장)', 'Live arXiv Paper Search (Immutable Snapshot)')}</span>
        </span>
      }
      subtitle={t(
        lang,
        '조회된 논문 메타데이터는 오프라인 캐시에 불변 스냅샷으로 저장됩니다. 제목과 초록은 신뢰할 수 없는 참고 텍스트로 처리됩니다.',
        'Retrieved paper metadata is stored as an immutable offline snapshot. Titles and abstracts are treated as untrusted reference text.',
      )}
    >
      <form onSubmit={handleSearch} className="space-y-4">
        <AlertBanner tone="info" title={t(lang, '외부 네트워크 전송 고지', 'Live Network Disclosure')}>
          {t(
            lang,
            '검색 실행 시 입력한 쿼리 텍스트가 공개 arXiv API(export.arxiv.org)로 1회 실시간 HTTPS 전송됩니다. 비공개 연구 메모나 비밀 정보를 쿼리에 입력하지 마세요.',
            'Clicking Search sends the query text live via one HTTPS request to export.arxiv.org. Never include private study notes or secrets in the search query.',
          )}
        </AlertBanner>

        {searchErr && <AlertBanner tone="attention">{searchErr}</AlertBanner>}

        <div className="grid gap-3 sm:grid-cols-12">
          <FormField label={t(lang, 'arXiv 검색 쿼리 (최대 300자)', 'arXiv Query (max 300 chars)')} className="sm:col-span-6">
            <TextInput
              id="arxiv-query"
              className="font-mono"
              maxLength={300}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={domainDef?.default_query ?? 'JEPA OR world model'}
            />
          </FormField>
          <FormField label={t(lang, '최대 건수', 'Max Results')} className="sm:col-span-2">
            <TextInput
              id="arxiv-max"
              type="number"
              className="font-mono"
              min={1}
              max={25}
              value={maxResults}
              onChange={(e) => setMaxResults(Math.min(25, Math.max(1, Number(e.target.value) || 1)))}
            />
          </FormField>
          <FormField label={t(lang, '정렬 기준', 'Sort By')} className="sm:col-span-4">
            <Select
              id="arxiv-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              options={[
                { value: 'relevance', label: t(lang, '관련도순 (relevance)', 'Relevance') },
                { value: 'submitted', label: t(lang, '최신 제출순 (submitted)', 'Submitted Date') },
                { value: 'updated', label: t(lang, '최근 수정순 (updated)', 'Last Updated') },
              ]}
            />
          </FormField>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <SegmentedControl<CategoryScope>
              size="sm"
              aria-label={t(lang, 'arXiv 카테고리 범위', 'arXiv category scope')}
              value={scope}
              onChange={setScope}
              options={[
                { value: 'domain', label: t(lang, '분야 카테고리 제한', 'Domain categories') },
                { value: 'all', label: t(lang, 'arXiv 전체 검색', 'All arXiv') },
              ]}
            />
            {scope === 'domain' && categories.length > 0 && (
              <p className="break-words ods-mono-data text-fg-muted">({categories.join(', ')})</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cooldownHint && (
              <span className="ods-mono-data text-fg-muted">
                {t(lang, '다음 조회 가능', 'Next fetch')}: {formatDateTime(cooldownHint, lang)}
              </span>
            )}
            <Button type="submit" variant="primary" loading={searching} leftIcon={<Search className="h-3.5 w-3.5" />}>
              {t(lang, 'arXiv 실시간 검색', 'Search arXiv Live')}
            </Button>
          </div>
        </div>
      </form>
    </Panel>
  )
}
