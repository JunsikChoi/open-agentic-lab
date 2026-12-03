import type { LabRecord, ProjectWorkbench, ReproductionReport, ReservedEvaluation, StructuredClaim } from '../../types'
import { resolveClaims } from './claims'
import { STAGE_FIELDS } from './stageConfig'

export interface WorkbenchView {
  activeStageRecord: LabRecord | null
  succeededAnalysisRuns: LabRecord[]
  latestAnalysisRun: LabRecord | undefined
  defaultAnalysisRunId: string
  defaultDatasetSha: string
  latestManuscript: LabRecord | undefined
  recentSuggestions: LabRecord[]
  comparableRunCount: number
  isL3: boolean
  claims: StructuredClaim[]
  reproductions: ReproductionReport[]
  reservedEvaluations: ReservedEvaluation[]
  l3QualifiedIds: Set<string>
  showReproductionCard: boolean
  exportKind: string | null
  editableStage: boolean
}

const COMPARABLE = new Set(['run', 'reserved_evaluation', 'provider_run', 'provider_reservation'])

/** Pure projection of the workbench payload used by every panel. */
export function deriveWorkbench(wb: ProjectWorkbench): WorkbenchView {
  const { project, evidence, records } = wb
  const newestFirst = [...records].reverse()
  const succeededAnalysisRuns = newestFirst.filter((r) => r.kind === 'run' && r.payload?.status === 'succeeded')
  const acceptedRunId = wb.accepted_by_stage['analysis']
  const defaultAnalysisRunId =
    (acceptedRunId && succeededAnalysisRuns.some((r) => r.id === acceptedRunId) ? acceptedRunId : succeededAnalysisRuns[0]?.id) ?? ''
  const dataManifest = records.find((r) => r.id === wb.active_by_stage['data'])
  const latestManuscript = records.find((r) => r.id === wb.active_by_stage['manuscript'])
  const reproductions: ReproductionReport[] = Array.isArray(wb.reproductions) ? wb.reproductions : []

  // Synthetic studies never qualify for L3, whatever their reproduction reports say.
  const l3QualifiedIds = new Set(
    evidence.synthetic
      ? []
      : reproductions
          .filter((r) => r.current_lineage && r.evidence_class !== 'demo' && r.independent_data === true && r.outcome === 'reproduced')
          .map((r) => r.id),
  )

  const exportKind =
    wb.export.kind ??
    wb.export.bundle_kind ??
    (wb.export.eligible ? (evidence.synthetic ? 'synthetic_software_walkthrough' : 'empirical_local_bundle') : null)

  return {
    activeStageRecord: records.find((r) => r.id === wb.active_by_stage[project.stage]) ?? null,
    succeededAnalysisRuns,
    latestAnalysisRun: newestFirst.find((r) => r.kind === 'run'),
    defaultAnalysisRunId,
    defaultDatasetSha: typeof dataManifest?.payload?.content?.sha256 === 'string' ? dataManifest.payload.content.sha256 : '',
    latestManuscript,
    recentSuggestions: newestFirst.filter((r) => r.kind === 'provider_run' || r.kind === 'provider_reservation'),
    comparableRunCount: records.filter((r) => COMPARABLE.has(r.kind)).length,
    isL3: evidence.level === 'L3' || evidence.code === 'L3_reproduced',
    claims: resolveClaims(wb.claims, latestManuscript),
    reproductions,
    reservedEvaluations: Array.isArray(wb.reserved_evaluations) ? wb.reserved_evaluations : [],
    l3QualifiedIds,
    showReproductionCard: wb.reproductions !== undefined || reproductions.length > 0 || succeededAnalysisRuns.length > 0,
    exportKind: exportKind ?? null,
    editableStage: Boolean(STAGE_FIELDS[project.stage]) && !['paused', 'rejected'].includes(project.status),
  }
}

/** Provider-fee summary: a known USD figure, or `null` when any fee is unpriced (rendered as Unknown, never $0). */
export function knownProviderCost(accounting: ProjectWorkbench['accounting']): number | null {
  return accounting.cost_known && accounting.total_cost_usd !== null ? accounting.total_cost_usd : null
}
