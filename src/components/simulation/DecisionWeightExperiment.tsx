import { useState } from "react";
import {
    compareDecisionEngines,
    type DecisionEngineComparison,
} from "../../simulation/decisionComparison";
import { prepareDecisionWeightExperiment } from "../../simulation/decisionWeightExperiment";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import { getErrorMessage } from "../../utils/errors";
import { JsonFileButton } from "../common/JsonFileButton";

export function DecisionWeightExperiment({
    snapshot,
    disabled,
    onTestAction,
}: {
    snapshot: DecisionTraceSnapshot;
    disabled: boolean;
    onTestAction: (baseline: DecisionEngineComparison, action: string, description: string) => void;
}) {
    const [result, setResult] = useState<{
        baseline: DecisionEngineComparison;
        candidate: DecisionEngineComparison;
        trainingId?: string;
    } | null>(null);
    const [error, setError] = useState("");
    const [source, setSource] = useState<"candidate" | "selected">("candidate");

    async function load(file: File): Promise<void> {
        try {
            setError("");
            const prepared = prepareDecisionWeightExperiment(
                snapshot,
                JSON.parse(await file.text()) as unknown,
                source,
            );
            setResult({
                baseline: compareDecisionEngines(snapshot),
                candidate: compareDecisionEngines(prepared.snapshot),
                ...(prepared.trainingId === undefined ? {} : { trainingId: prepared.trainingId }),
            });
        } catch (caught) {
            setResult(null);
            setError(getErrorMessage(caught, "Impossible de comparer les poids expérimentaux."));
        }
    }

    return (
        <details>
            <summary>Comparer des poids entraînés sur cette décision</summary>
            <p className="simulation-description">
                Import volontaire d’un rapport d’entraînement compatible. Seuls les poids du joueur
                courant changent sur une copie ; aucun poids historique n’est modifié. Cette
                comparaison ne mesure ni la qualité ni la non-régression des parties.
            </p>
            <label>
                Poids du rapport
                <select
                    value={source}
                    disabled={disabled}
                    onChange={(event) => {
                        setSource(event.target.value === "selected" ? "selected" : "candidate");
                        setResult(null);
                    }}
                >
                    <option value="candidate">Candidat expérimental</option>
                    <option value="selected">Poids retenus par l’entraînement</option>
                </select>
            </label>
            {!disabled && <JsonFileButton label="Choisir un rapport de poids JSON" onFile={load} />}
            {error && <p role="alert">{error}</p>}
            {result && (
                <>
                    <p>Entraînement : {result.trainingId ?? "identifiant absent"}.</p>
                    <ul>
                        {result.baseline.decisions.map((baseline, index) => {
                            const candidate = result.candidate.decisions[index]!;
                            return (
                                <li key={baseline.engine}>
                                    {baseline.engine} : {baseline.actionDescription} →{" "}
                                    {candidate.actionDescription}
                                    {baseline.action === candidate.action
                                        ? " · même action"
                                        : " · désaccord"}
                                    <button
                                        className="secondary-button"
                                        disabled={disabled}
                                        onClick={() =>
                                            onTestAction(
                                                result.baseline,
                                                candidate.action,
                                                candidate.actionDescription,
                                            )
                                        }
                                    >
                                        Tester cette action en continuation
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    <p className="simulation-description">
                        Les recherches limitées dans le temps peuvent varier entre les deux
                        exécutions. Un désaccord ne prouve pas une amélioration.
                    </p>
                </>
            )}
        </details>
    );
}
