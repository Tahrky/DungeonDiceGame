import type { SaveDecisionScenarioInput } from "../../persistence/decisionScenarioLibrary";
import type { TacticalDecisionTrace } from "../../simulation/types";
import { ROOT_SEARCH_STATUS_LABELS } from "../../simulation/decisionRootSearch";
import { DecisionPrincipalVariationView } from "./DecisionPrincipalVariationView";
import { DecisionScenarioCapture } from "./DecisionScenarioCapture";

export function DecisionTraceDetails({
    trace,
    analyzing,
    onSave,
}: {
    trace: TacticalDecisionTrace;
    analyzing: boolean;
    onSave: (input: Omit<SaveDecisionScenarioInput, "snapshot">) => void;
}) {
    return (
        <div>
            <p>
                Action choisie : <strong>{trace.action}</strong>
                {trace.searchScore === undefined
                    ? ""
                    : ` · score de recherche ${trace.searchScore.toFixed(2)}`}
            </p>
            {trace.performance && (
                <p className="simulation-description">
                    {trace.performance.evaluations} évaluations ·{" "}
                    {trace.performance.searchTimeMs.toFixed(1)} ms · profondeur{" "}
                    {trace.searchConfiguration?.maxDepth ?? "—"} · largeur{" "}
                    {trace.searchConfiguration?.branchWidth ?? "—"}
                </p>
            )}
            {trace.performance?.candidateGeneration &&
                Object.keys(trace.performance.candidateGeneration.raw).length > 0 && (
                    <p className="simulation-description">
                        {Object.entries(trace.performance.candidateGeneration.raw)
                            .map(
                                ([category, raw]) =>
                                    `${category} : ${raw} bruts, ${trace.performance?.candidateGeneration?.validated[category] ?? 0} validés, ${trace.performance?.candidateGeneration?.rejected[category] ?? 0} rejetés`,
                            )
                            .join(" · ")}
                    </p>
                )}
            {trace.performance?.placementSearch && (
                <p className="simulation-description">
                    Placements : {trace.performance.placementSearch.tested} testés,{" "}
                    {trace.performance.placementSearch.legal} légaux,{" "}
                    {trace.performance.placementSearch.deduplicated} doublons éliminés
                </p>
            )}
            {trace.searchSummary && (
                <p className="simulation-description">
                    {trace.searchSummary.nodes} nœuds · {trace.searchSummary.workUnits} work units ·
                    profondeur atteinte {trace.searchSummary.depthReached}
                    {trace.searchSummary.mctsIterations === undefined
                        ? ""
                        : ` · MCTS ${trace.searchSummary.mctsIterations}/${trace.searchSummary.mctsIterationBudget ?? "—"} itérations, ${trace.searchSummary.mctsRollouts ?? 0} rollouts dont ${trace.searchSummary.mctsRolloutsInterrupted ?? 0} interrompus (${trace.searchSummary.mctsDecisionNodes ?? 0} nœuds de décision, ${trace.searchSummary.mctsChanceNodes ?? 0} nœuds de hasard)`}
                    {trace.searchConfiguration
                        ? ` · budget alloué à cette décision ${trace.searchSummary.nodeBudget} nœuds (nominal ${trace.searchSummary.nominalNodeBudget ?? "—"})`
                        : ""}
                    {trace.searchConfiguration && trace.searchSummary.workBudget !== undefined
                        ? ` · plafond de travail ${trace.searchSummary.workBudget} WU`
                        : ""}
                    {trace.searchConfiguration?.timeBudgetMs !== undefined
                        ? ` · plafond temporel ${trace.searchConfiguration.timeBudgetMs} ms`
                        : ""}
                    {!trace.searchConfiguration &&
                    trace.searchSummary.mctsIterations === undefined
                        ? ` · budget de nœuds non consommé (${trace.searchSummary.nodeBudget} configurés)`
                        : ""}
                    {trace.criticality ? ` · criticité ${trace.criticality}` : ""}
                    {trace.searchSummary.interrupted ? " · budget épuisé" : ""}
                    {trace.searchSummary.limitReason
                        ? ` (${trace.searchSummary.limitReason})`
                        : ""}
                </p>
            )}
            {trace.principalVariation && (
                <DecisionPrincipalVariationView variation={trace.principalVariation} />
            )}
            <ol>
                {trace.candidates.map((candidate, index) => (
                    <li key={`${candidate.summary ?? candidate.actionType}-${index}`}>
                        {candidate.summary ?? candidate.actionType ?? "Action"} — priorité{" "}
                        {candidate.score.toFixed(2)}
                        {candidate.searchScore === undefined
                            ? ""
                            : ` · recherche ${candidate.searchScore.toFixed(2)}`}
                        {candidate.mctsVisits === undefined
                            ? ""
                            : ` · MCTS ${candidate.mctsVisits} visites`}
                        {candidate.rootSearchStatus
                            ? ` · ${ROOT_SEARCH_STATUS_LABELS[candidate.rootSearchStatus]}`
                            : ""}
                        {candidate.selected ? " · choisie" : ""}
                    </li>
                ))}
            </ol>
            <DecisionScenarioCapture disabled={analyzing || !trace.snapshot} onSave={onSave} />
        </div>
    );
}
