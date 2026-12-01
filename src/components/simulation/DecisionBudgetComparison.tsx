import { useEffect, useRef, useState } from "react";
import type { DecisionBudgetComparison as BudgetReport } from "../../simulation/decisionBudgetComparison";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import { downloadBlob } from "../../utils/browser";
import { getErrorMessage } from "../../utils/errors";
import { runBudgetComparisonWorker } from "./decisionAnalysisWorker";

export function DecisionBudgetComparison({
    snapshot,
    disabled,
}: {
    snapshot: DecisionTraceSnapshot;
    disabled: boolean;
}) {
    const [report, setReport] = useState<BudgetReport | null>(null);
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
            setReport(await runBudgetComparisonWorker(snapshot, abort.signal));
        } catch (caught) {
            setError(
                abort.signal.aborted
                    ? "Comparaison annulée."
                    : getErrorMessage(caught, "Comparaison des budgets impossible."),
            );
        } finally {
            if (controller.current === abort) controller.current = null;
            setRunning(false);
        }
    }

    return (
        <details>
            <summary>Comparer budget de nœuds et budget temporel</summary>
            <p className="simulation-description">
                Rejoue séparément le même état sans limite temporelle puis avec la limite
                enregistrée. Cette expérience ne modifie pas les budgets habituels.
            </p>
            <button className="secondary-button" disabled={disabled || running} onClick={() => void run()}>
                Comparer les budgets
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
                    <ul>
                        {([
                            ["Nœuds uniquement", report.nodeOnly],
                            [`Limite temporelle nominale ${report.timeLimitMs} ms`, report.timeLimited],
                        ] as const).map(([label, comparison]) => (
                            <li key={label}>
                                <strong>{label}</strong>
                                <ul>
                                    {comparison.decisions.map((decision) => (
                                        <li key={decision.engine}>
                                            {decision.engine} : {decision.actionDescription}
                                            {decision.searchSummary
                                                ? ` ; ${decision.searchSummary.nodes} nœuds, ${decision.searchSummary.workUnits} work units, limite ${decision.searchSummary.limitReason ?? "non observée"}`
                                                : " ; métriques de recherche indisponibles"}
                                            {decision.searchConfiguration?.timeBudgetMs !== undefined
                                                ? ` ; limite temporelle effective ${decision.searchConfiguration.timeBudgetMs} ms`
                                                : ""}
                                            {decision.searchSummary?.workBreakdown && (
                                                <span>
                                                    {" "}({decision.searchSummary.workBreakdown.candidateGenerated} générés
                                                    + 2 × {decision.searchSummary.workBreakdown.candidateScored} scorés
                                                    + {decision.searchSummary.workBreakdown.statesCloned} clones
                                                    + {decision.searchSummary.workBreakdown.evaluations} évaluations)
                                                </span>
                                            )}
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
                                new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
                                "comparaison-budgets.json",
                            )
                        }
                    >
                        Exporter la comparaison JSON
                    </button>
                </>
            )}
        </details>
    );
}
