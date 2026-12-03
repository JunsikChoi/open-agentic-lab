import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import { ConflictBanner, EmptyState, LinkButton, Panel, Skeleton, Tabs } from '../design-system'
import type { TabItem } from '../design-system'
import { ProvenanceGraph } from '../components/ProvenanceGraph'
import { PublicManifestModal } from '../components/PublicManifestModal'
import { RecordDrawer } from '../components/RecordDrawer'
import { RunComparePanel } from '../components/RunComparePanel'
import { deriveWorkbench } from '../components/workbench/derive'
import { JournalTab } from '../components/workbench/JournalTab'
import { ManuscriptTab } from '../components/workbench/ManuscriptTab'
import { ReviseStageModal } from '../components/workbench/ReviseStageModal'
import { StageWorkspace } from '../components/workbench/StageWorkspace'
import { StudyHeader } from '../components/workbench/StudyHeader'
import type { WorkbenchTab } from '../components/workbench/stageConfig'
import { useWorkbenchActions } from '../components/workbench/useWorkbenchActions'
import { useWorkbenchData } from '../components/workbench/useWorkbenchData'

/**
 * Workbench 2.0: sticky study context + G1–G7 gate stepper, tabbed stage workspace with an
 * evidence & gate inspector rail, and ODS overlays for revisions, holdout and export decisions.
 */
export function ProjectWorkbenchPage() {
  const { projectId } = useParams<{ projectId: string }>()
  // Keyed by project: drafts, gate rationale, conflicts and open overlays never cross routes.
  return <ProjectWorkbenchView key={projectId ?? ''} projectId={projectId} />
}

function ProjectWorkbenchView({ projectId }: { projectId: string | undefined }) {
  const { lang, lab, actor } = useLab()
  const data = useWorkbenchData(projectId)
  const actions = useWorkbenchActions(data)
  const [tab, setTab] = useState<WorkbenchTab>('workbench')
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null)
  const [reviseOpen, setReviseOpen] = useState(false)
  const [manifestOpen, setManifestOpen] = useState(false)
  const { wb, loading, err } = data

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton variant="card" />
        <Skeleton variant="bar" />
        <Skeleton variant="card" lines={2} />
      </div>
    )
  }

  if (err || !wb) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-5 w-5 text-intent-danger-fg" />}
        title={t(lang, '프로젝트를 불러올 수 없습니다', 'Could not load project')}
        description={err ?? ''}
        action={
          <LinkButton to="/projects" variant="primary">
            {t(lang, '프로젝트 목록으로', 'Back to Projects')}
          </LinkButton>
        }
      />
    )
  }

  const { project, records, graph } = wb
  const view = deriveWorkbench(wb)
  const selectedRecord = records.find((r) => r.id === selectedRecordId) ?? null
  const tabs: TabItem[] = [
    { id: 'workbench', label: t(lang, '단계 작업대', 'Stage Workbench') },
    ...(view.comparableRunCount > 0 ? [{ id: 'compare', label: t(lang, '실행 비교', 'Run Compare'), badge: view.comparableRunCount }] : []),
    { id: 'graph', label: t(lang, '근거 계보 그래프', 'Provenance Graph'), badge: graph.nodes.length },
    { id: 'timeline', label: t(lang, '전체 기록', 'Journal'), badge: records.length },
    { id: 'manuscript', label: t(lang, '원고 · 내보내기', 'Manuscript & Export') },
  ]

  return (
    <div className="min-w-0 space-y-5">
      {data.conflictMsg && (
        <ConflictBanner
          message={data.conflictMsg}
          lang={lang}
          reloading={data.reloadingConflict}
          onReload={() => void data.reloadConflict()}
          onDismiss={() => data.setConflictMsg(null)}
        />
      )}

      <StudyHeader wb={wb} isL3={view.isL3} lang={lang} onRevise={() => setReviseOpen(true)} onInspect={setSelectedRecordId} />

      <Tabs
        items={tabs}
        value={tab}
        onChange={(id) => setTab(id as WorkbenchTab)}
        ariaLabel={t(lang, '연구 작업 영역', 'Study workspace')}
      />

      {tab === 'workbench' && (
        <StageWorkspace
          wb={wb}
          view={view}
          data={data}
          actions={actions}
          lang={lang}
          actor={actor}
          providerSettings={lab?.provider_settings}
          onInspect={setSelectedRecordId}
          onOpenManifest={() => setManifestOpen(true)}
        />
      )}

      {tab === 'compare' && <RunComparePanel records={records} lang={lang} onSelectRecord={setSelectedRecordId} />}

      {tab === 'graph' && (
        <Panel
          title={t(lang, '근거 계보 그래프 (Provenance DAG)', 'Evidence & Provenance Graph')}
          subtitle={t(
            lang,
            '모든 노드는 SHA-256으로 무결성이 검증된 불변 기록입니다. 노드를 클릭해 원문과 참조 관계를 검사하세요.',
            'Every node is a SHA-256 verified immutable record. Click any node to inspect its payload and verified references.',
          )}
        >
          <ProvenanceGraph
            nodes={graph.nodes}
            edges={graph.edges}
            lang={lang}
            selectedId={selectedRecordId}
            l3QualifiedIds={view.l3QualifiedIds}
            isSynthetic={wb.evidence.synthetic}
            onSelect={setSelectedRecordId}
          />
        </Panel>
      )}

      {tab === 'timeline' && (
        <JournalTab records={records} lang={lang} isSynthetic={wb.evidence.synthetic} onInspect={setSelectedRecordId} />
      )}

      {tab === 'manuscript' && (
        <ManuscriptTab
          manuscript={view.latestManuscript}
          claims={view.claims}
          records={records}
          exportKind={view.exportKind}
          lang={lang}
          onInspect={setSelectedRecordId}
        />
      )}

      <ReviseStageModal
        open={reviseOpen}
        wb={wb}
        lang={lang}
        busy={data.busy === 'revise'}
        initialTarget={project.stage === 'ready' ? 'review' : project.stage}
        onClose={() => setReviseOpen(false)}
        onRevise={actions.revise}
      />

      <PublicManifestModal open={manifestOpen} onClose={() => setManifestOpen(false)} wb={wb} />

      <RecordDrawer
        record={selectedRecord}
        allRecords={records}
        lang={lang}
        isSynthetic={wb.evidence.synthetic}
        onClose={() => setSelectedRecordId(null)}
        onSelectRecord={setSelectedRecordId}
      />
    </div>
  )
}
