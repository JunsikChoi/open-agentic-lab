import { Link } from 'react-router-dom'
import { Database, ExternalLink, FileSpreadsheet, Lock, Sparkles } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { domainName, safeHttpsUrl, statusName, t } from '../i18n'
import { CoverageBars } from '../components/Charts'
import { Badge, EmptyState, HashChip, Panel, statusTone } from '../components/ui'

export function InputsPage() {
  const { lang, lab, workspace } = useLab()
  const inputs = workspace?.inputs ?? []
  const manifests = workspace?.manifests ?? []
  const starsDev = lab?.variable_stars_prepared?.development ?? []
  const starsRes = lab?.variable_stars_prepared?.reserved ?? []

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
          {t(lang, '데이터 출처 및 무결성', 'Data Provenance & Verification')}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {t(lang, '관측 및 입력 자료', 'Prepared Inputs & Dataset Manifests')}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t(
            lang,
            '고정된 SHA-256 원본 검증 상태, 관측 기간 커버리지, 잠금 평가 구간 및 프로젝트 데이터 명세를 확인합니다.',
            'Verify local pinned source bytes, observation coverage, locked evaluation holdouts and project dataset manifests.',
          )}
        </p>
      </div>

      {/* Registered Local Source Adapters (CAMELS-KR etc.) */}
      <div className="space-y-4">
        {inputs.map((item) => (
          <Panel
            key={item.id}
            title={
              <div className="flex flex-wrap items-center gap-2">
                <Database className="h-4 w-4 text-emerald-500" />
                <span>{item.title[lang]}</span>
                <Badge tone={statusTone(item.state)}>{statusName(item.state, lang)}</Badge>
                <Badge tone="neutral">{domainName(item.domain, lang, lab?.domain_registry)}</Badge>
              </div>
            }
            subtitle={item.source_title}
            action={
              safeHttpsUrl(item.source_url) ? (
                <a
                  href={safeHttpsUrl(item.source_url)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-blue-950/40"
                >
                  <span>{t(lang, '공식 데이터 출처', 'Official Source')}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : undefined
            }
          >
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="min-w-0 space-y-4 lg:col-span-7">
                <CoverageBars periods={item.periods} lang={lang} />
              </div>
              <div className="min-w-0 space-y-4 lg:col-span-5">
                <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-slate-400">{t(lang, '측정 단위', 'Units')}</dt>
                    <dd className="mt-0.5 font-mono font-semibold">{item.units}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-slate-400">{t(lang, '사용권', 'License')}</dt>
                    <dd className="mt-0.5 font-semibold">{item.license}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-slate-400">{t(lang, '예상 크기', 'Pinned Size')}</dt>
                    <dd className="mt-0.5 font-mono font-semibold tabular-nums">{item.bytes.toLocaleString()} B</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-slate-400">{t(lang, '분석 실행 수', 'Analysis Runs')}</dt>
                    <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                      {item.analysis_run_count ?? t(lang, '미확인', 'Unknown')}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {t(lang, '고정 원본 SHA-256', 'Pinned Source SHA-256')}
                  </div>
                  <HashChip hash={item.sha256} />
                </div>

                <div className="space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    {t(lang, '연결된 프로젝트', 'Linked Studies')} ({item.projects.length})
                  </div>
                  {item.projects.length === 0 ? (
                    <p className="text-slate-500">
                      {t(lang, '아직 연결된 연구 프로젝트가 없습니다.', 'No studies linked to this source yet.')}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {item.projects.map((p) => (
                        <Link
                          key={p.id}
                          to={`/projects/${p.id}`}
                          className="rounded-md border border-blue-200 bg-blue-50/70 px-2.5 py-1 font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300"
                        >
                          {p.title}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Panel>
        ))}

        {/* Variable-Stars 2nd Empirical Pilot Prepared Inputs */}
        <Panel
          title={
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-500" />
              <span>{t(lang, '변광성 교차 서베이 파일럿 입력 (2nd Empirical Pilot)', 'Variable-Stars Cross-Survey Pilot Inputs (2nd Empirical Pilot)')}</span>
              <Badge tone={starsDev.length > 0 ? 'verified' : 'neutral'}>
                {starsDev.length > 0
                  ? t(lang, `개발 표본 ${starsDev.length}건 준비됨`, `${starsDev.length} dev prepared`)
                  : t(lang, '준비 전', 'Not Prepared')}
              </Badge>
              <Badge tone="neutral">{domainName('observational_astronomy', lang, lab?.domain_registry)}</Badge>
            </div>
          }
          subtitle={t(
            lang,
            'ASAS-SN / ZTF 등 교차 서베이 변광성 광도곡선 CSV의 개발 표본 및 보류 예비 표본 SHA-256 준비 현황입니다.',
            'Prepared development and locked reserved-sample light-curve CSV SHA-256 digests for cross-survey variable-star phase-template studies.',
          )}
        >
          <div className="grid gap-4 md:grid-cols-2">
            {/* Development Samples */}
            <div className="min-w-0 space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {t(lang, '개발 표본 (Development Sample)', 'Development Samples')}
                </span>
                <Badge tone={starsDev.length > 0 ? 'verified' : 'neutral'}>{starsDev.length}</Badge>
              </div>
              {starsDev.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t(lang, '준비된 변광성 개발 표본 CSV가 없습니다.', 'No prepared variable-star development CSVs yet.')}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {starsDev.map((sha) => (
                    <HashChip key={sha} hash={sha} label="DEV" />
                  ))}
                </div>
              )}
              <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <div className="break-all">python3 -m apps.cli stars-prepare --input &lt;dev_lightcurves.csv&gt;</div>
              </div>
            </div>

            {/* Reserved Holdout Samples */}
            <div className="min-w-0 space-y-2.5 rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 dark:border-amber-900/60 dark:bg-amber-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                  <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  <span>{t(lang, '예비 보류 표본 (Reserved Holdout)', 'Reserved Holdout Samples')}</span>
                </span>
                <Badge tone={starsRes.length > 0 ? 'attention' : 'neutral'}>{starsRes.length}</Badge>
              </div>
              {starsRes.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t(
                    lang,
                    '예비 보류 표본은 개발 완료 후 1회 한정 평가(variable-stars-eval-reserved)를 위해 별도로 준비합니다.',
                    'Prepare a separate held-out sample for single-use reserved evaluation (variable-stars-eval-reserved) after G4 acceptance.',
                  )}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {starsRes.map((sha) => (
                    <HashChip key={sha} hash={sha} label="RESERVED" />
                  ))}
                </div>
              )}
              <div className="rounded-lg border border-amber-200/80 bg-white px-2.5 py-2 font-mono text-[11px] text-slate-600 dark:border-amber-900/60 dark:bg-slate-950 dark:text-slate-300">
                <div className="break-all">python3 -m apps.cli stars-prepare-reserved --input &lt;reserved_lightcurves.csv&gt;</div>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      {/* Submitted Project Manifests */}
      <Panel
        title={t(lang, `프로젝트별 데이터 명세서 (${manifests.length})`, `Submitted Project Dataset Manifests (${manifests.length})`)}
        subtitle={t(lang, '모든 허용 분야의 프로젝트에 제출된 현재 데이터 명세', 'Current dataset manifests across all studies regardless of source adapter')}
        noPad
      >
        {manifests.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FileSpreadsheet className="h-5 w-5" />}
              title={t(lang, '제출된 데이터 명세가 없습니다', 'No dataset manifests submitted')}
              description={t(
                lang,
                '프로젝트가 G3(데이터 명세) 단계에 도달하면 단위, 출처, 해시 및 분할 명세가 이곳에 집계됩니다.',
                'When a study reaches G3 (Data Provenance), its declared units, source, checksum and split will appear here.',
              )}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-2.5">{t(lang, '데이터셋 식별자', 'Identifier')}</th>
                  <th className="px-4 py-2.5">{t(lang, '프로젝트', 'Study')}</th>
                  <th className="px-4 py-2.5">{t(lang, '유형', 'Kind')}</th>
                  <th className="px-4 py-2.5">{t(lang, '단위', 'Units')}</th>
                  <th className="px-4 py-2.5">{t(lang, '리비전', 'Rev')}</th>
                  <th className="px-5 py-2.5 text-right">{t(lang, 'G3 승인 상태', 'G3 Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {manifests.map((m) => (
                  <tr key={m.record_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {m.identifier ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/projects/${m.project_id}`}
                        className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {m.project_title}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={m.kind === 'demo' ? 'demo' : 'info'}>{m.kind ?? 'unknown'}</Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">{m.units ?? '—'}</td>
                    <td className="px-4 py-3 font-mono text-slate-500">r{m.revision}</td>
                    <td className="px-5 py-3 text-right">
                      <Badge tone={m.accepted ? 'verified' : 'attention'}>
                        {m.accepted ? t(lang, '명세 승인됨', 'Approved') : t(lang, '검토 대기', 'Submitted')}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}
