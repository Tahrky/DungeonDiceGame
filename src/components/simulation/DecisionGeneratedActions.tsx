import { useEffect, useRef, useState } from "react";
import { decisionActionIdentity } from "../../simulation/decisionActionIdentity";
import type { DecisionEngineComparison } from "../../simulation/decisionComparison";
import type { GeneratedActionSummary } from "../../simulation/decisionLegalActions";
import { ROOT_SEARCH_STATUS_LABELS } from "../../simulation/decisionRootSearch";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import { downloadBlob } from "../../utils/browser";
import { getErrorMessage } from "../../utils/errors";
import { runGeneratedActionsWorker } from "./decisionAnalysisWorker";

const PAGE_SIZE = 25;

export function DecisionGeneratedActions({
    snapshot,
    disabled,
    comparison,
    onTestAction,
}: {
    snapshot: DecisionTraceSnapshot;
    disabled: boolean;
    comparison: DecisionEngineComparison | null;
    onTestAction: (baseline: DecisionEngineComparison, action: string, description: string) => void;
}) {
    const [report, setReport] = useState<GeneratedActionSummary[] | null>(null);
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState("");
    const [error, setError] = useState("");
    const [page, setPage] = useState(0);
    const [category, setCategory] = useState("all");
    const controller = useRef<AbortController | null>(null);
    useEffect(() => () => controller.current?.abort(), []);

    async function run(): Promise<void> {
        const abort = new AbortController();
        controller.current = abort;
        setRunning(true);
        setError("");
        setProgress("Génération des actions…");
        setReport(null);
        setPage(0);
        setCategory("all");
        try {
            setReport(
                await runGeneratedActionsWorker(snapshot, abort.signal, (completed, total) =>
                    setProgress(`${completed} / ${total} actions examinées`),
                ),
            );
        } catch (caught) {
            setError(
                abort.signal.aborted
                    ? "Inventaire annulé."
                    : getErrorMessage(caught, "Inventaire impossible."),
            );
        } finally {
            if (controller.current === abort) controller.current = null;
            setRunning(false);
        }
    }

    const filtered =
        report?.filter((item) => category === "all" || item.category === category) ?? [];
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

    return (
        <details>
            <summary>Inventaire des actions générées à partir de cet état</summary>
            <p className="simulation-description">
                Reconstruction à la demande : actions du générateur stratégique et fin du tour,
                dédupliquées par identité. Le générateur ne couvre pas nécessairement tous les
                chemins légaux. Une action absente des traces d’un moteur n’est pas nécessairement
                élaguée. Les effets affichés sont immédiats, sans continuation ; les scores de
                recherche peuvent être des bornes alpha-bêta.
            </p>
            <button
                className="secondary-button"
                disabled={disabled || running}
                onClick={() => void run()}
            >
                Construire l’inventaire
            </button>
            {running && (
                <>
                    <span role="status">{progress}</span>
                    <button
                        className="secondary-button"
                        onClick={() => controller.current?.abort()}
                    >
                        Annuler
                    </button>
                </>
            )}
            {error && <p role="alert">{error}</p>}
            {report && (
                <>
                    <p>
                        {report.length} actions distinctes, dont{" "}
                        {report.filter(({ applicable }) => !applicable).length} non applicables.
                        Comparez les moteurs pour afficher leurs traces et tester une action.
                    </p>
                    <label>
                        Catégorie{" "}
                        <select
                            value={category}
                            onChange={(event) => {
                                setCategory(event.target.value);
                                setPage(0);
                            }}
                        >
                            <option value="all">Toutes</option>
                            {[...new Set(report.map((item) => item.category))].map((value) => (
                                <option key={value} value={value}>
                                    {value}
                                </option>
                            ))}
                        </select>
                    </label>{" "}
                    <button
                        className="secondary-button"
                        onClick={() =>
                            downloadBlob(
                                new Blob(
                                    [
                                        JSON.stringify(
                                            {
                                                matchId: snapshot.matchId,
                                                seed: snapshot.seed,
                                                turn: snapshot.turn,
                                                player: snapshot.player,
                                                actions: report,
                                            },
                                            null,
                                            2,
                                        ),
                                    ],
                                    { type: "application/json" },
                                ),
                                "inventaire-actions.json",
                            )
                        }
                    >
                        Exporter l’inventaire JSON
                    </button>
                    <ol start={page * PAGE_SIZE + 1}>
                        {filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((item) => (
                            <li key={item.identity}>
                                <strong>
                                    {item.category} : {item.description}
                                </strong>
                                {item.immediate ? (
                                    <p>
                                        Variation des réserves : invocation{" "}
                                        {item.immediate.reserveChange.invocation}, attaque{" "}
                                        {item.immediate.reserveChange.attack}, mouvement{" "}
                                        {item.immediate.reserveChange.movement} ; dégâts aux bases
                                        adverse/propre {item.immediate.opponentBaseDamage}/
                                        {item.immediate.ownBaseDamage} ; éliminations/pertes{" "}
                                        {item.immediate.kills}/{item.immediate.losses}
                                        {item.immediate.winner
                                            ? ` ; victoire J${item.immediate.winner}`
                                            : ""}
                                        .
                                    </p>
                                ) : item.applicable ? (
                                    <p>Effets de fin de tour non simulés dans cet inventaire.</p>
                                ) : (
                                    <p role="alert">Action générée mais non applicable.</p>
                                )}
                                {comparison?.decisions.map((decision) => {
                                    const candidate = decision.candidates.find(
                                        ({ action }) =>
                                            action &&
                                            decisionActionIdentity(action) === item.identity,
                                    );
                                    return (
                                        <p key={decision.engine}>
                                            {decision.engine} :{" "}
                                            {decision.action === item.identity ? "choisie ; " : ""}
                                            {candidate
                                                ? `priorité ${candidate.score.toFixed(2)}${candidate.searchScore === undefined ? "" : ` ; score de recherche ${candidate.searchScore.toFixed(2)}`}`
                                                : "non présente dans la trace des candidats"}
                                            {candidate?.rootSearchStatus
                                                ? ` ; ${ROOT_SEARCH_STATUS_LABELS[candidate.rootSearchStatus]}`
                                                : ""}
                                        </p>
                                    );
                                })}
                                {comparison && item.applicable && (
                                    <button
                                        className="secondary-button"
                                        disabled={disabled}
                                        onClick={() =>
                                            onTestAction(
                                                comparison,
                                                item.identity,
                                                item.description,
                                            )
                                        }
                                    >
                                        Tester en continuation
                                    </button>
                                )}
                            </li>
                        ))}
                    </ol>
                    <button
                        className="secondary-button"
                        disabled={page === 0}
                        onClick={() => setPage(page - 1)}
                    >
                        Précédent
                    </button>{" "}
                    Page {page + 1} / {pageCount}{" "}
                    <button
                        className="secondary-button"
                        disabled={page + 1 >= pageCount}
                        onClick={() => setPage(page + 1)}
                    >
                        Suivant
                    </button>
                </>
            )}
        </details>
    );
}
