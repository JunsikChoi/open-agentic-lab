import { CheckCircle2, Edit3, Layers, Plus, Shield, Sparkles } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { formatDateTime, t } from '../i18n'
import type { CustomDomainDefinition, DomainPreset, Lang } from '../types'
import { Badge, Button, EmptyState, HashChip, Panel, Surface } from '../design-system'

const SECTION_LABEL = 'ods-caption uppercase tracking-wider text-fg-muted'
const WRAP_BADGE = 'max-w-full whitespace-normal! break-words'

function CategoryBadges({ categories, tone = 'neutral' }: { categories: string[]; tone?: 'neutral' | 'info' }) {
  return (
    <>
      {categories.map((cat) => (
        <Badge key={cat} tone={tone} className="font-mono">
          {cat}
        </Badge>
      ))}
    </>
  )
}

function PresetCard({
  preset,
  lang,
  registering,
  onQuickRegister,
  onOpenPreset,
  onJumpToArxiv,
}: {
  preset: DomainPreset
  lang: Lang
  registering: boolean
  onQuickRegister: (preset: DomainPreset) => void | Promise<void>
  onOpenPreset: (preset: DomainPreset) => void
  onJumpToArxiv: (domainId: string) => void
}) {
  const isFeatured = preset.id === 'world_models'
  return (
    <div
      className={`flex min-w-0 flex-col justify-between rounded-xl border p-4 ${
        isFeatured ? 'border-intent-accent-border bg-intent-accent-bg' : 'border-border-subtle bg-surface-2'
      }`}
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {isFeatured && <Badge tone="accent">{t(lang, '추천 프리셋', 'Featured Preset')}</Badge>}
            <Badge tone={preset.registered ? 'verified' : 'neutral'}>
              {preset.registered ? t(lang, '등록됨', 'Registered') : t(lang, '미등록 프리셋', 'Preset')}
            </Badge>
          </div>
          <span className="ods-mono-data break-all text-fg-muted">{preset.id}</span>
        </div>

        <div>
          <h3 className="break-words ods-heading-sm text-fg-primary">{lang === 'ko' ? preset.label_ko : preset.label_en}</h3>
          <div className="break-words ods-caption text-fg-muted">{lang === 'ko' ? preset.label_en : preset.label_ko}</div>
        </div>

        <p className="ods-body-sm text-fg-secondary">{preset.description}</p>

        <Surface layer={1} className="p-2.5 shadow-none">
          <div className={SECTION_LABEL}>{t(lang, '기본 검색 쿼리', 'Default Query')}</div>
          <div className="mt-0.5 break-words ods-mono-data text-fg-primary">{preset.default_query}</div>
        </Surface>

        <div className="flex flex-wrap gap-1">
          <CategoryBadges categories={preset.arxiv_categories} tone="info" />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
        {preset.registered ? (
          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            leftIcon={<CheckCircle2 className="h-3.5 w-3.5 text-intent-verified-fg" />}
            onClick={() => onJumpToArxiv(preset.id)}
          >
            {t(lang, 'arXiv 논문 탐색 열기 →', 'Explore on arXiv →')}
          </Button>
        ) : (
          <div className="flex w-full flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              className="min-w-0 flex-1 whitespace-normal! break-words"
              loading={registering}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => onQuickRegister(preset)}
            >
              {t(lang, `${preset.label_ko} 바로 추가`, `Add ${preset.label_en}`)}
            </Button>
            <Button size="sm" variant="outline" className="shrink-0" onClick={() => onOpenPreset(preset)}>
              {t(lang, '편집…', 'Edit…')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

function CustomDomainRow({
  dom,
  lang,
  onOpenRefine,
  onJumpToArxiv,
}: {
  dom: CustomDomainDefinition
  lang: Lang
  onOpenRefine: (domain: CustomDomainDefinition) => void
  onJumpToArxiv: (domainId: string) => void
}) {
  return (
    <Surface layer={2} padded>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words ods-heading-sm text-fg-primary">{lang === 'ko' ? dom.label_ko : dom.label_en}</span>
            <Badge tone="info" className={`${WRAP_BADGE} font-mono`}>
              {dom.id}
            </Badge>
            <Badge tone="verified">rev {dom.revision}</Badge>
          </div>
          <p className="ods-body-sm text-fg-secondary">{dom.description}</p>
          <div className="break-words ods-mono-data text-fg-muted">query: {dom.default_query}</div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <CategoryBadges categories={dom.arxiv_categories} />
            <HashChip hash={dom.sha256} label="SHA-256" />
          </div>
          <div className="break-words pt-1 ods-caption text-fg-muted">
            {dom.actor} · {formatDateTime(dom.created_at, lang)}
            {dom.rationale ? ` — ${dom.rationale}` : ''}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => onJumpToArxiv(dom.id)}>
            {t(lang, 'arXiv 탐색', 'Explore arXiv')}
          </Button>
          <Button size="sm" variant="outline" leftIcon={<Edit3 className="h-3.5 w-3.5" />} onClick={() => onOpenRefine(dom)}>
            {t(lang, '수정 (Refine)', 'Refine')}
          </Button>
        </div>
      </div>
    </Surface>
  )
}

export function DiscoveryDomainsTab({
  onOpenNewDomain,
  onQuickRegisterPreset,
  onOpenPreset,
  registeringPresetId = null,
  onOpenRefine,
  onJumpToArxiv,
}: {
  onOpenNewDomain: () => void
  onQuickRegisterPreset: (preset: DomainPreset) => void | Promise<void>
  onOpenPreset: (preset: DomainPreset) => void
  registeringPresetId?: string | null
  onOpenRefine: (domain: CustomDomainDefinition) => void
  onJumpToArxiv: (domainId: string) => void
}) {
  const { lang, lab } = useLab()
  const registry = lab?.domain_registry
  const builtins = registry?.builtin ?? []
  const customs = registry?.custom ?? []
  // world_models stays first as the featured starter preset.
  const sortedPresets = [...(registry?.presets ?? [])].sort((a, b) => {
    if (a.id === 'world_models') return -1
    if (b.id === 'world_models') return 1
    return a.id.localeCompare(b.id)
  })

  return (
    <div className="space-y-6">
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
            <span>{t(lang, '원클릭 스타터 분야 프리셋', 'One-Click Starter Domain Presets')}</span>
          </span>
        }
        subtitle={t(
          lang,
          '검토 완료된 스타터 프리셋은 사유 입력 없이 버튼 한 번으로 바로 추가할 수 있습니다. 쿼리나 카테고리를 바꾸고 싶으면 편집을 누르세요.',
          'Pre-reviewed starter presets register in one click with no rationale form. Use Edit if you want to adjust the query or categories first.',
        )}
        action={
          <Button size="sm" variant="primary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={onOpenNewDomain}>
            {t(lang, '새 연구 분야 직접 등록', 'Register Custom Domain')}
          </Button>
        }
      >
        <div className="grid gap-4 md:grid-cols-3">
          {sortedPresets.map((preset) => (
            <PresetCard
              key={preset.id}
              preset={preset}
              lang={lang}
              registering={registeringPresetId === preset.id}
              onQuickRegister={onQuickRegisterPreset}
              onOpenPreset={onOpenPreset}
              onJumpToArxiv={onJumpToArxiv}
            />
          ))}
        </div>
      </Panel>

      <Panel
        title={
          <span className="flex items-center gap-2">
            <Layers aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-info-fg" />
            <span>{t(lang, `등록된 사용자 연구 분야 (${customs.length})`, `Registered Custom Domains (${customs.length})`)}</span>
          </span>
        }
        subtitle={t(
          lang,
          '등록된 사용자 분야는 새 프로젝트 생성, arXiv 검색, LLM 연구 공백 합성 및 Crossref 조회에서 즉시 사용할 수 있습니다.',
          'Registered custom domains immediately appear across New Study creation, arXiv search, LLM synthesis, and Crossref lookup.',
        )}
      >
        {customs.length === 0 ? (
          <EmptyState
            icon={<Layers className="h-5 w-5" />}
            title={t(lang, '아직 등록된 사용자 연구 분야가 없습니다', 'No custom domains registered yet')}
            description={t(
              lang,
              '위의 "World Models & JEPA" 프리셋을 선택하거나 직접 새 실증 연구 분야를 등록해 시작하세요.',
              'Start from a starter preset above (such as World Models & JEPA) or register your own benign empirical domain.',
            )}
            action={
              <Button size="sm" variant="primary" onClick={onOpenNewDomain}>
                {t(lang, '새 연구 분야 등록', 'Register Custom Domain')}
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {customs.map((dom) => (
              <CustomDomainRow key={dom.id} dom={dom} lang={lang} onOpenRefine={onOpenRefine} onJumpToArxiv={onJumpToArxiv} />
            ))}
          </div>
        )}
      </Panel>

      <Panel
        title={
          <span className="flex items-center gap-2">
            <Shield aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-verified-fg" />
            <span>{t(lang, `기본 내장 실증 분야 (${builtins.length})`, `Built-in Empirical Domains (${builtins.length})`)}</span>
          </span>
        }
        subtitle={t(lang, '초기 검증된 5개 기본 실증 연구 분야와 기본 arXiv 카테고리입니다.', 'The 5 initial reviewed empirical domains and their default arXiv categories.')}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {builtins.map((dom) => (
            <Surface key={dom.id} layer={2} className="p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="break-words ods-heading-sm text-fg-primary">{lang === 'ko' ? dom.label_ko : dom.label_en}</span>
                <span className="ods-mono-data break-all text-fg-muted">{dom.id}</span>
              </div>
              <p className="mt-1 ods-body-sm text-fg-secondary">{dom.description}</p>
              <div className="mt-2 break-words ods-mono-data text-fg-muted">query: {dom.default_query}</div>
              <div className="mt-2 flex flex-wrap gap-1">
                <CategoryBadges categories={dom.arxiv_categories} />
              </div>
            </Surface>
          ))}
        </div>
      </Panel>
    </div>
  )
}
