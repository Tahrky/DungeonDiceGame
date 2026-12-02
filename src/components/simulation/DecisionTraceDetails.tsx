import type { SaveDecisionScenarioInput } from "../../persistence/decisionScenarioLibrary";
import type { TacticalDecisionTrace } from "../../simulation/types";
import { ROOT_SEARCH_STATUS_LABELS } from "../../simulation/decisionRootSearch";
import { DecisionPrincipalVariationView } from "./DecisionPrincipalVariationView";
import { DecisionScenarioCapture } from "./DecisionScenarioCapture";

function describeMcts(summary: NonNullable<TacticalDecisionTrace["searchSummary"]>): string {
    if (summary.mctsIterations === undefined) return "";
    const iterationBudget = summary.mctsIterationBudget ?? 0;
    const usedPercent =
        iterationBudget > 0 ? Math.round((summary.mctsIterations / iterationBudget) * 100) : 0;
    const elapsed = summary.mctsElapsedMs?.toFixed(1) ?? "—";
    const timeBudget = summary.mctsTimeBudgetMs?.toFixed(0) ?? "—";
    const diagnostics = summary.mctsDiagnostics;
    return ` · ${[
        `MCTS ${summary.mctsIterations}/${iterationBudget} itérations (${usedPercent} %)`,
        `${diagnostics?.selectionPolicy ?? "—"} / ${diagnostics?.rolloutPolicy ?? "—"} · ${diagnostics?.rewardMode ?? "—"} (${diagnostics?.rewardScale ?? "—"}) · widening ${diagnostics?.progressiveWideningEnabled ? `${diagnostics.progressiveWideningK}/${diagnostics.progressiveWideningAlpha}/${diagnostics.progressiveWideningInitialWidth}` : "désactivé"}`,
        `${summary.mctsRollouts ?? 0} rollouts évalués, ${summary.mctsRolloutsInterrupted ?? 0} plafonnés, ${summary.mctsRolloutsDiscarded ?? 0} abandonnés`,
        `${elapsed}/${timeBudget} ms`,
        `racine ${summary.mctsRootActionsVisited ?? 0}/${summary.mctsRootActionCount ?? 0} visitées (${summary.mctsRootActionsRepeated ?? 0} répétées, ${summary.mctsRootActionsUnvisited ?? 0} non visitées)`,
        `${summary.mctsDecisionNodes ?? 0} nœuds de décision, ${summary.mctsChanceNodes ?? 0} nœuds de hasard`,
        `${summary.mctsPuctSelections ?? 0} sélections PUCT, entropie prior ${summary.mctsPriorEntropy?.toFixed(2) ?? "—"}`,
        `${summary.mctsRolloutMeanActions?.toFixed(1) ?? "—"} actions/rollout, ${summary.mctsRolloutMeanTurns?.toFixed(1) ?? "—"} tours/rollout`,
        `arrêt ${summary.mctsStopReason ?? "inconnu"}`,
        ...(diagnostics
            ? [
                  `actions racine légales/développées/visitées/non visitées ${diagnostics.rootLegalActionCount}/${diagnostics.rootExpandedActionCount}/${diagnostics.rootVisitedActionCount}/${diagnostics.rootUnvisitedActionCount}`,
                  `initialisation/génération/préparation/sélection/rollout/repli ${diagnostics.rootSearchSetupElapsedMs.toFixed(1)}/${diagnostics.rootActionGenerationElapsedMs.toFixed(1)}/${diagnostics.rootActionPreparationElapsedMs.toFixed(1)}/${diagnostics.rootActionSelectionElapsedMs.toFixed(1)}/${diagnostics.rolloutActionSelectionElapsedMs.toFixed(1)}/${diagnostics.fallbackActionElapsedMs.toFixed(1)} ms${diagnostics.rootActionGenerationInterrupted ? " (partielle)" : ""}`,
                  `J${diagnostics.player} ${diagnostics.profile}, tour ${diagnostics.turn}, ressources ${diagnostics.resources.invocation}/${diagnostics.resources.attack}/${diagnostics.resources.movement}`,
                  `catégories racine ${
                      Object.entries(diagnostics.rootActionCategories)
                          .map(([category, count]) => `${category}: ${count}`)
                          .join(", ") || "aucune"
                  }`,
                  `${diagnostics.rolloutNoActionCount} rollouts sans candidat, ${diagnostics.rolloutCandidateActionCount} candidats rollout considérés, ${diagnostics.treeForcedTurnTransitionCount} transitions forcées dans l’arbre et ${diagnostics.rolloutForcedTurnTransitionCount} en rollout`,
                  `${diagnostics.fallbackActionCount} replis, ${diagnostics.forcedPassCount} passes forcées, ${diagnostics.invalidActionCount} actions invalides`,
                  `priors associés ${diagnostics.priorMatchedActionCount}, correspondances manquantes ${diagnostics.priorMissingMatchCount}, somme ${diagnostics.priorSum.toFixed(3)}`,
                  `raisons ${
                      Object.entries(diagnostics.noActionReasons)
                          .map(([reason, count]) => `${reason}: ${count}`)
                          .join(", ") || "aucune"
                  }`,
              ]
            : []),
    ].join(" · ")}`;
}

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
                    {describeMcts(trace.searchSummary)}
                    {trace.searchConfiguration
                        ? ` · budget alloué à cette décision ${trace.searchSummary.nodeBudget} nœuds (nominal ${trace.searchSummary.nominalNodeBudget ?? "—"})`
                        : ""}
                    {trace.searchConfiguration && trace.searchSummary.workBudget !== undefined
                        ? ` · plafond de travail ${trace.searchSummary.workBudget} WU`
                        : ""}
                    {trace.searchConfiguration?.timeBudgetMs !== undefined
                        ? ` · plafond temporel ${trace.searchConfiguration.timeBudgetMs} ms`
                        : ""}
                    {!trace.searchConfiguration && trace.searchSummary.mctsIterations === undefined
                        ? ` · budget de nœuds non consommé (${trace.searchSummary.nodeBudget} configurés)`
                        : ""}
                    {trace.criticality ? ` · criticité ${trace.criticality}` : ""}
                    {trace.searchSummary.interrupted ? " · budget épuisé" : ""}
                    {trace.searchSummary.limitReason ? ` (${trace.searchSummary.limitReason})` : ""}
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
                        {candidate.mctsPrior === undefined
                            ? ""
                            : ` · prior ${candidate.mctsPrior.toFixed(3)}`}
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
