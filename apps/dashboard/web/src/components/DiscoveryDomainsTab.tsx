import { CheckCircle2, Edit3, Layers, Plus, Shield, Sparkles } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { formatDateTime, t } from '../i18n'
import type { CustomDomainDefinition, DomainPreset } from '../types'
import { Badge, EmptyState, HashChip, Panel } from './ui'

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
  const presets = registry?.presets ?? []

  // Show world_models prominently first
  const sortedPresets = [...presets].sort((a, b) => {
    if (a.id === 'world_models') return -1
    if (b.id === 'world_models') return 1
    return a.id.localeCompare(b.id)
  })

  return (
    <div className="space-y-6">
      {/* Starter Presets */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-500" />
            <span>{t(lang, '원클릭 스타터 분야 프리셋', 'One-Click Starter Domain Presets')}</span>
          </span>
        }
        subtitle={t(
          lang,
          '검토 완료된 스타터 프리셋은 사유 입력 없이 버튼 한 번으로 바로 추가할 수 있습니다. 쿼리나 카테고리를 바꾸고 싶으면 커스터마이즈를 누르세요.',
          'Pre-reviewed starter presets register in one click with no rationale form. Use Customize if you want to adjust the query or categories first.',
        )}
        action={
          <button
            type="button"
            onClick={onOpenNewDomain}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t(lang, '새 연구 분야 직접 등록', 'Register Custom Domain')}</span>
          </button>
        }
      >
        <div className="grid gap-4 md:grid-cols-3">
          {sortedPresets.map((preset) => {
            const isFeatured = preset.id === 'world_models'
            return (
              <div
                key={preset.id}
                className={`flex min-w-0 flex-col justify-between rounded-xl border p-4 transition ${
                  isFeatured
                    ? 'border-violet-300 bg-violet-50/40 dark:border-violet-800/80 dark:bg-violet-950/20'
                    : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isFeatured && (
                        <Badge tone="agent">{t(lang, '추천 프리셋', 'Featured Preset')}</Badge>
                      )}
                      <Badge tone={preset.registered ? 'verified' : 'neutral'}>
                        {preset.registered
                          ? t(lang, '등록됨', 'Registered')
                          : t(lang, '미등록 프리셋', 'Preset')}
                      </Badge>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">{preset.id}</span>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {lang === 'ko' ? preset.label_ko : preset.label_en}
                    </h3>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {lang === 'ko' ? preset.label_en : preset.label_ko}
                    </div>
                  </div>

                  <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">{preset.description}</p>

                  <div className="rounded-lg border border-slate-200/80 bg-white/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {t(lang, '기본 검색 쿼리', 'Default Query')}
                    </div>
                    <div className="mt-0.5 break-words font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {preset.default_query}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {preset.arxiv_categories.map((cat) => (
                      <Badge key={cat} tone="info" className="font-mono text-[10px]">
                        {cat}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-slate-800">
                  {preset.registered ? (
                    <button
                      type="button"
                      onClick={() => onJumpToArxiv(preset.id)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t(lang, 'arXiv 논문 탐색 열기 →', 'Explore on arXiv →')}</span>
                    </button>
                  ) : (
                    <div className="flex w-full items-center gap-2">
                      <button
                        type="button"
                        disabled={registeringPresetId === preset.id}
                        onClick={() => onQuickRegisterPreset(preset)}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition disabled:opacity-50 ${
                          isFeatured
                            ? 'bg-violet-600 hover:bg-violet-500'
                            : 'bg-blue-600 hover:bg-blue-500'
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>
                          {registeringPresetId === preset.id
                            ? t(lang, '등록 중…', 'Adding…')
                            : t(
                                lang,
                                `${preset.label_ko} 바로 추가`,
                                `Add ${preset.label_en}`,
                              )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPreset(preset)}
                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        {t(lang, '편집…', 'Edit…')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </Panel>

      {/* Registered Custom Domains */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-500" />
            <span>
              {t(lang, `등록된 사용자 연구 분야 (${customs.length})`, `Registered Custom Domains (${customs.length})`)}
            </span>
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
              <button
                type="button"
                onClick={onOpenNewDomain}
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                {t(lang, '새 연구 분야 등록', 'Register Custom Domain')}
              </button>
            }
          />
        ) : (
          <div className="space-y-3">
            {customs.map((dom) => (
              <div
                key={dom.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {lang === 'ko' ? dom.label_ko : dom.label_en}
                      </span>
                      <Badge tone="info" className="max-w-full whitespace-normal break-words font-mono text-[10px]">
                        {dom.id}
                      </Badge>
                      <Badge tone="verified">rev {dom.revision}</Badge>
                    </div>
                    <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">{dom.description}</p>
                    <div className="break-words font-mono text-[11px] text-slate-500">
                      query: {dom.default_query}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {dom.arxiv_categories.map((cat) => (
                        <Badge key={cat} tone="neutral" className="font-mono text-[10px]">
                          {cat}
                        </Badge>
                      ))}
                      <HashChip hash={dom.sha256} label="SHA-256" />
                    </div>
                    <div className="pt-1 text-[11px] text-slate-500">
                      {dom.actor} · {formatDateTime(dom.created_at, lang)}
                      {dom.rationale ? ` — ${dom.rationale}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onJumpToArxiv(dom.id)}
                      className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                    >
                      {t(lang, 'arXiv 탐색', 'Explore arXiv')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenRefine(dom)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{t(lang, '수정 (Refine)', 'Refine')}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Built-in Domains */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-500" />
            <span>
              {t(lang, `기본 내장 실증 분야 (${builtins.length})`, `Built-in Empirical Domains (${builtins.length})`)}
            </span>
          </span>
        }
        subtitle={t(lang, '초기 검증된 5개 기본 실증 연구 분야와 기본 arXiv 카테고리입니다.', 'The 5 initial reviewed empirical domains and their default arXiv categories.')}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {builtins.map((dom) => (
            <div
              key={dom.id}
              className="min-w-0 rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/40"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {lang === 'ko' ? dom.label_ko : dom.label_en}
                </span>
                <span className="font-mono text-[10px] text-slate-400">{dom.id}</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{dom.description}</p>
              <div className="mt-2 break-words font-mono text-[10px] text-slate-500">
                query: {dom.default_query}
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {dom.arxiv_categories.map((cat) => (
                  <Badge key={cat} tone="neutral" className="font-mono text-[10px]">
                    {cat}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  )
}
