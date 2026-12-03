// Stable entry point for the claim, reproduction and reserved-evaluation workbench modules.
// Implementations live under ./workbench/ so every file stays within the 400-line ODS budget.
export { isEvidenceEligibleRecord, nextUniqueClaimId, recordShortLabel, resolveClaims, validateStructuredClaims } from './workbench/claims'
export { ClaimEvidenceTable } from './workbench/ClaimEvidenceTable'
export { StructuredClaimsEditor } from './workbench/StructuredClaimsEditor'
export { IndependentReproductionCard } from './workbench/IndependentReproductionCard'
export type { IndependentReproductionCardProps } from './workbench/IndependentReproductionCard'
export { ReproductionModal } from './workbench/ReproductionModal'
export { ReservedBasinEvaluationCard } from './workbench/ReservedBasinEvaluationCard'
export { checkReproductionDraft, parseMetrics, runDatasetSha, runMethodSha } from './workbench/reproduction'
export type { ReproductionSubmission } from './workbench/reproduction'
