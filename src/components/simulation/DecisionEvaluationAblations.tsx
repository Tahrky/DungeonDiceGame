import { useEffect, useRef, useState } from "react";
import type { DecisionEngineComparison } from "../../simulation/decisionComparison";
import type { EvaluationAblationReport } from "../../simulation/decisionEvaluationAblations";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import { downloadBlob } from "../../utils/browser";
import { getErrorMessage } from "../../utils/errors";
import { runEvaluationAblationWorker } from "./decisionAnalysisWorker";

export function DecisionEvaluationAblations({
    snapshot,
    disabled,
    onTestAction,
}: {
    snapshot: DecisionTraceSnapshot;
    disabled: boolean;
    onTestAction: (baseline: DecisionEngineComparison, action: string, description: string) => void;
}) {
    const [report, setReport] = useState<EvaluationAblationReport | null>(null);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState("");
    const controller = useRef<AbortController | null>(null);
    useEffect(() => () => controller.current?.abort(), []);

    async function run(): Promise<void> {
        const abort = new AbortController();
        controller.current = abort;
        setRunning(true);
        setError("");
        setReport(null);
        try {
            setReport(await runEvaluationAblationWorker(snapshot, abort.signal));
        } catch (caught) {
            setError(
                abort.signal.aborted
                    ? "Comparaison annulée."
                    : getErrorMessage(caught, "Ablations impossibles."),
            );
        } finally {
            if (controller.current === abort) controller.current = null;
            setRunning(false);
        }
    }

    return (
        <details>
            <summary>Ablations de l’évaluation sur cet état</summary>
            <p className="simulation-description">
                Compare l’évaluation historique et l’évaluation contextuelle, puis désactive
                séparément puis ensemble territoire et synergies. Les actions peuvent être testées
                en continuation.
            </p>
            <button
                className="secondary-button"
                disabled={disabled || running}
                onClick={() => void run()}
            >
                Comparer les ablations
            </button>
            {running && (
                <button className="secondary-button" onClick={() => controller.current?.abort()}>
                    Annuler
                </button>
            )}
            {error && <p role="alert">{error}</p>}
            {report && (
                <>
                    <p>{report.note}</p>
                    <p>Temps écoulé : {(report.elapsedMs / 1000).toFixed(1)} s.</p>
                    <ul>
                        {report.variants.map((variant) => (
                            <li key={variant.id}>
                                <strong>{variant.label}</strong>
                                <ul>
                                    {variant.comparison.decisions.map((decision) => (
                                        <li key={decision.engine}>
                                            {decision.engine}
                                            {decision.effectiveEngine !== decision.engine
                                                ? " (profil greedy : heuristique)"
                                                : ""}
                                            {" : "}
                                            {decision.actionDescription} ;{" "}
                                            {decision.searchSummary
                                                ? `${decision.searchSummary.workUnits} work units, ${decision.searchSummary.nodes} nœuds`
                                                : "coût indisponible"}
                                            {decision.performance && (
                                                <span>
                                                    {" "}
                                                    ({decision.performance.candidateGenerated}{" "}
                                                    générés, {decision.performance.candidateScored}{" "}
                                                    scorés × 2, {decision.performance.statesCloned}{" "}
                                                    clones, {decision.performance.evaluations}{" "}
                                                    évaluations)
                                                </span>
                                            )}
                                            <button
                                                className="secondary-button"
                                                disabled={disabled}
                                                onClick={() =>
                                                    onTestAction(
                                                        report.variants[0]!.comparison,
                                                        decision.action,
                                                        decision.actionDescription,
                                                    )
                                                }
                                            >
                                                Tester cette action en continuation
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                    <button
                        className="secondary-button"
                        onClick={() =>
                            downloadBlob(
                                new Blob([JSON.stringify(report, null, 2)], {
                                    type: "application/json",
                                }),
                                "ablations-evaluation.json",
                            )
                        }
                    >
                        Exporter les ablations JSON
                    </button>
                </>
            )}
        </details>
    );
}
