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
                    {trace.searchConfiguration?.maxDepth ?? "—"}
                </p>
            )}
            {trace.searchSummary && (
                <p className="simulation-description">
                    {trace.searchSummary.nodes} nœuds · {trace.searchSummary.workUnits} work units ·
                    profondeur atteinte {trace.searchSummary.depthReached} · budget{" "}
                    {trace.searchSummary.nodeBudget}
                    {trace.searchSummary.interrupted ? " · recherche interrompue" : ""}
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
