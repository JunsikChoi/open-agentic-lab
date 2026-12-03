import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Database, ExternalLink, FileSpreadsheet, Lock, RefreshCw, Sparkles } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { domainName, safeHttpsUrl, statusName, t } from '../i18n'
import type { Lang, WorkspaceInput, WorkspaceManifest } from '../types'
import { CoverageBars } from '../components/Charts'
import {
  AlertBanner,
  Badge,
  Button,
  CodeBlock,
  DataTable,
  EmptyState,
  HashChip,
  KeyValueList,
  LinkButton,
  Panel,
  Skeleton,
  statusTone,
} from '../design-system'
import type { DataTableColumn } from '../design-system'

const SECTION_LABEL = 'ods-caption uppercase tracking-wider text-fg-muted'

function SourceInputPanel({ item, lang }: { item: WorkspaceInput; lang: Lang }) {
  const { lab } = useLab()
  const sourceUrl = safeHttpsUrl(item.source_url)
  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Database aria-hidden="true" className="h-4 w-4 text-intent-verified-fg" />
          <span className="break-words">{item.title[lang]}</span>
          <Badge tone={statusTone(item.state)}>{statusName(item.state, lang)}</Badge>
          <Badge tone="neutral">{domainName(item.domain, lang, lab?.domain_registry)}</Badge>
        </span>
      }
      subtitle={item.source_title}
      action={
        sourceUrl ? (
          <LinkButton href={sourceUrl} size="sm" variant="outline" rightIcon={<ExternalLink className="h-3 w-3" />}>
            {t(lang, '공식 데이터 출처', 'Official Source')}
          </LinkButton>
        ) : undefined
      }
    >
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <CoverageBars periods={item.periods} lang={lang} />
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <KeyValueList
            items={[
              { key: 'units', label: t(lang, '측정 단위', 'Units'), value: item.units, mono: true },
              { key: 'license', label: t(lang, '사용권', 'License'), value: item.license },
              { key: 'bytes', label: t(lang, '예상 크기', 'Pinned Size'), value: `${item.bytes.toLocaleString()} B`, mono: true },
              {
                key: 'runs',
                label: t(lang, '분석 실행 수', 'Analysis Runs'),
                value: item.analysis_run_count ?? t(lang, '미확인', 'Unknown'),
                mono: true,
              },
            ]}
          />
          <div className="space-y-1.5">
            <h3 className={SECTION_LABEL}>{t(lang, '고정 원본 SHA-256', 'Pinned Source SHA-256')}</h3>
            <HashChip hash={item.sha256} />
          </div>
          <div className="space-y-1.5 border-t border-border-subtle pt-3">
            <h3 className="ods-label-md text-fg-primary">
              {t(lang, '연결된 프로젝트', 'Linked Studies')} ({item.projects.length})
            </h3>
            {item.projects.length === 0 ? (
              <p className="ods-body-sm text-fg-muted">
                {t(lang, '아직 연결된 연구 프로젝트가 없습니다.', 'No studies linked to this source yet.')}
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {item.projects.map((p) => (
                  <LinkButton key={p.id} to={`/projects/${p.id}`} size="sm" variant="secondary" className="whitespace-normal! break-words text-left">
                    {p.title}
                  </LinkButton>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </Panel>
  )
}

function SampleBlock({
  title,
  icon,
  count,
  countTone,
  hashes,
  hashLabel,
  emptyText,
  command,
  holdout = false,
}: {
  title: string
  icon?: ReactNode
  count: number
  countTone: 'verified' | 'holdout' | 'neutral'
  hashes: string[]
  hashLabel: string
  emptyText: string
  command: string
  holdout?: boolean
}) {
  return (
    <div
      className={`min-w-0 space-y-2.5 rounded-xl border p-4 ${
        holdout ? 'border-intent-holdout-border bg-intent-holdout-bg' : 'border-border-subtle bg-surface-2'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={`inline-flex items-center gap-1.5 ods-heading-sm ${holdout ? 'text-intent-holdout-fg' : 'text-fg-primary'}`}>
          {icon}
          <span>{title}</span>
        </h3>
        <Badge tone={countTone}>{count}</Badge>
      </div>
      {hashes.length === 0 ? (
        <p className={`ods-body-sm ${holdout ? 'text-intent-holdout-fg' : 'text-fg-secondary'}`}>{emptyText}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {hashes.map((sha) => (
            <HashChip key={sha} hash={sha} label={hashLabel} />
          ))}
        </div>
      )}
      <CodeBlock code={command} />
    </div>
  )
}

function manifestColumns(lang: Lang): DataTableColumn<WorkspaceManifest>[] {
  return [
    {
      key: 'identifier',
      header: t(lang, '데이터셋 식별자', 'Identifier'),
      render: (m) => <span className="ods-mono-data text-fg-primary">{m.identifier ?? '—'}</span>,
    },
    {
      key: 'project',
      header: t(lang, '프로젝트', 'Study'),
      render: (m) => (
        <Link to={`/projects/${m.project_id}`} className="ods-label-md text-accent hover:underline">
          {m.project_title}
        </Link>
      ),
    },
    {
      key: 'kind',
      header: t(lang, '유형', 'Kind'),
      render: (m) =>
        m.kind === 'demo' ? <Badge tone="demo">SYNTHETIC DEMO</Badge> : <Badge tone="info">{m.kind ?? 'unknown'}</Badge>,
    },
    {
      key: 'units',
      header: t(lang, '단위', 'Units'),
      render: (m) => <span className="ods-mono-data text-fg-secondary">{m.units ?? '—'}</span>,
    },
    {
      key: 'rev',
      header: t(lang, '리비전', 'Rev'),
      render: (m) => <span className="ods-mono-data text-fg-muted">r{m.revision}</span>,
    },
    {
      key: 'status',
      header: t(lang, 'G3 승인 상태', 'G3 Status'),
      align: 'right',
      render: (m) => (
        <Badge tone={m.accepted ? 'verified' : 'attention'}>
          {m.accepted ? t(lang, '명세 승인됨', 'Approved') : t(lang, '검토 대기', 'Submitted')}
        </Badge>
      ),
    },
  ]
}

/** Never show "nothing recorded" while the workspace is still loading or failed to load. */
function WorkspaceLoadState({ lang, loading, error, onRetry }: { lang: Lang; loading: boolean; error: string | null; onRetry: () => void }) {
  if (loading) return <Skeleton variant="card" lines={2} />
  return (
    <AlertBanner
      tone="danger"
      title={t(lang, '작업공간 데이터를 불러오지 못했습니다', 'Workspace data could not be loaded')}
      action={
        <Button size="sm" variant="outline" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onRetry}>
          {t(lang, '다시 시도', 'Retry')}
        </Button>
      }
    >
      {error ?? t(lang, '로컬 API 응답이 없습니다.', 'The local API did not respond.')}
    </AlertBanner>
  )
}

export function InputsPage() {
  const { lang, lab, workspace, loading, error, refreshAll } = useLab()
  const [retrying, setRetrying] = useState(false)
  const retry = async () => {
    setRetrying(true)
    try {
      await refreshAll()
    } finally {
      setRetrying(false)
    }
  }
  const inputs = workspace?.inputs ?? []
  const manifests = workspace?.manifests ?? []
  const starsDev = lab?.variable_stars_prepared?.development ?? []
  const starsRes = lab?.variable_stars_prepared?.reserved ?? []

  return (
    <div className="space-y-6">
      <header>
        <p className="ods-caption uppercase tracking-wider text-accent">
          {t(lang, '데이터 출처 및 무결성', 'Data Provenance & Verification')}
        </p>
        <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '관측 및 입력 자료', 'Prepared Inputs & Dataset Manifests')}</h1>
        <p className="mt-1 ods-body-md text-fg-secondary">
          {t(
            lang,
            '고정된 SHA-256 원본 검증 상태, 관측 기간 커버리지, 잠금 평가 구간 및 프로젝트 데이터 명세를 확인합니다.',
            'Verify local pinned source bytes, observation coverage, locked evaluation holdouts and project dataset manifests.',
          )}
        </p>
      </header>

      {(!workspace || error || retrying) && (
        <WorkspaceLoadState lang={lang} loading={retrying || (!workspace && loading)} error={error} onRetry={retry} />
      )}

      <div className="space-y-4">
        {inputs.map((item) => (
          <SourceInputPanel key={item.id} item={item} lang={lang} />
        ))}

        <Panel
          title={
            <span className="flex flex-wrap items-center gap-2">
              <Sparkles aria-hidden="true" className="h-4 w-4 text-accent" />
              <span className="break-words">
                {t(lang, '변광성 교차 서베이 파일럿 입력 (2nd Empirical Pilot)', 'Variable-Stars Cross-Survey Pilot Inputs (2nd Empirical Pilot)')}
              </span>
              <Badge tone={starsDev.length > 0 ? 'verified' : 'neutral'}>
                {starsDev.length > 0
                  ? t(lang, `개발 표본 ${starsDev.length}건 준비됨`, `${starsDev.length} dev prepared`)
                  : t(lang, '준비 전', 'Not Prepared')}
              </Badge>
              <Badge tone="neutral">{domainName('observational_astronomy', lang, lab?.domain_registry)}</Badge>
            </span>
          }
          subtitle={t(
            lang,
            'ASAS-SN / ZTF 등 교차 서베이 변광성 광도곡선 CSV의 개발 표본 및 보류 예비 표본 SHA-256 준비 현황입니다.',
            'Prepared development and locked reserved-sample light-curve CSV SHA-256 digests for cross-survey variable-star phase-template studies.',
          )}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <SampleBlock
              title={t(lang, '개발 표본 (Development Sample)', 'Development Samples')}
              count={starsDev.length}
              countTone={starsDev.length > 0 ? 'verified' : 'neutral'}
              hashes={starsDev}
              hashLabel="DEV"
              emptyText={t(lang, '준비된 변광성 개발 표본 CSV가 없습니다.', 'No prepared variable-star development CSVs yet.')}
              command="python3 -m apps.cli stars-prepare --input <dev_lightcurves.csv>"
            />
            <SampleBlock
              holdout
              icon={<Lock aria-hidden="true" className="h-3.5 w-3.5" />}
              title={t(lang, '예비 보류 표본 (Reserved Holdout)', 'Reserved Holdout Samples')}
              count={starsRes.length}
              countTone={starsRes.length > 0 ? 'holdout' : 'neutral'}
              hashes={starsRes}
              hashLabel="RESERVED"
              emptyText={t(
                lang,
                '예비 보류 표본은 개발 완료 후 1회 한정 평가(variable-stars-eval-reserved)를 위해 별도로 준비합니다.',
                'Prepare a separate held-out sample for single-use reserved evaluation (variable-stars-eval-reserved) after G4 acceptance.',
              )}
              command="python3 -m apps.cli stars-prepare-reserved --input <reserved_lightcurves.csv>"
            />
          </div>
        </Panel>
      </div>

      <Panel
        title={t(lang, `프로젝트별 데이터 명세서 (${manifests.length})`, `Submitted Project Dataset Manifests (${manifests.length})`)}
        subtitle={t(lang, '모든 허용 분야의 프로젝트에 제출된 현재 데이터 명세', 'Current dataset manifests across all studies regardless of source adapter')}
      >
        {!workspace ? (
          <p className="ods-body-sm text-fg-muted">{t(lang, '작업공간을 불러온 뒤 표시됩니다.', 'Shown once the workspace has loaded.')}</p>
        ) : manifests.length === 0 ? (
          <EmptyState
            icon={<FileSpreadsheet className="h-5 w-5" />}
            title={t(lang, '제출된 데이터 명세가 없습니다', 'No dataset manifests submitted')}
            description={t(
              lang,
              '프로젝트가 G3(데이터 명세) 단계에 도달하면 단위, 출처, 해시 및 분할 명세가 이곳에 집계됩니다.',
              'When a study reaches G3 (Data Provenance), its declared units, source, checksum and split will appear here.',
            )}
          />
        ) : (
          <DataTable
            columns={manifestColumns(lang)}
            rows={manifests}
            rowKey={(m) => m.record_id}
            caption={t(lang, '프로젝트별 데이터 명세서', 'Submitted dataset manifests')}
          />
        )}
      </Panel>
    </div>
  )
}
