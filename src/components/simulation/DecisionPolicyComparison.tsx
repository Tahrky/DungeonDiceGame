import { useEffect, useRef, useState } from "react";
import type { DecisionScenario } from "../../persistence/decisionScenarioLibrary";
import type { PolicyComparisonReport } from "../../simulation/decisionPolicyComparison";
import type { BotEngineType } from "../../simulation/types";
import { downloadBlob } from "../../utils/browser";
import { getErrorMessage } from "../../utils/errors";
import { JsonFileButton } from "../common/JsonFileButton";
import { runPolicyComparisonWorker } from "./decisionAnalysisWorker";
import { DecisionScenarioTraining } from "./DecisionScenarioTraining";

export function DecisionPolicyComparison({ scenarios }: { scenarios: DecisionScenario[] }) {
    const [training, setTraining] = useState<unknown>();
    const [source, setSource] = useState<"candidate" | "selected">("candidate");
    const [engine, setEngine] = useState<BotEngineType>("heuristic");
    const [seed, setSeed] = useState(20271201);
    const [samples, setSamples] = useState(1);
    const [margin, setMargin] = useState(0.05);
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState("");
    const [error, setError] = useState("");
    const [report, setReport] = useState<PolicyComparisonReport | null>(null);
    const controller = useRef<AbortController | null>(null);
    useEffect(() => () => controller.current?.abort(), []);

    async function load(file: File): Promise<void> {
        try {
            setTraining(JSON.parse(await file.text()) as unknown);
            setReport(null);
            setError("");
        } catch (caught) {
            setTraining(undefined);
            setError(getErrorMessage(caught, "Rapport d’entraînement illisible."));
        }
    }

    async function run(): Promise<void> {
        const abort = new AbortController();
        controller.current = abort;
        setRunning(true);
        setProgress("Préparation…");
        setError("");
        setReport(null);
        try {
            setReport(
                await runPolicyComparisonWorker(
                    {
                        scenarios,
                        trainingReport: training,
                        source,
                        engine,
                        testSeed: seed,
                        sampleCount: samples,
                        nonRegressionMargin: margin,
                    },
                    abort.signal,
                    (completed, total) => setProgress(`${completed} / ${total} continuations`),
                ),
            );
        } catch (caught) {
            setError(
                abort.signal.aborted
                    ? "Comparaison annulée."
                    : getErrorMessage(caught, "Comparaison impossible."),
            );
        } finally {
            if (controller.current === abort) controller.current = null;
            setRunning(false);
            setProgress("");
        }
    }

    return (
        <>
            <DecisionScenarioTraining scenarios={scenarios} />
            <details>
                <summary>Comparer une politique sur les scénarios affichés</summary>
                <p className="simulation-description">
                    Compare les politiques historique et expérimentale pendant toute la
                    continuation, sans modifier les scénarios. Le rapport doit contenir les
                    partitions d’entraînement, de sélection et de validation. Les scénarios
                    dupliqués comptent séparément.
                </p>
                {!running && (
                    <JsonFileButton label="Choisir le rapport d’entraînement" onFile={load} />
                )}
                {training !== undefined && <p>Rapport chargé.</p>}
                <label>
                    Poids
                    <select
                        value={source}
                        disabled={running}
                        onChange={(event) => {
                            setSource(event.target.value === "selected" ? "selected" : "candidate");
                            setReport(null);
                        }}
                    >
                        <option value="candidate">Candidat expérimental</option>
                        <option value="selected">Poids retenus</option>
                    </select>
                </label>
                <label>
                    Moteur évalué
                    <select
                        value={engine}
                        disabled={running}
                        onChange={(event) => {
                            const value = event.target.value;
                            if (
                                value === "heuristic" ||
                                value === "minimax" ||
                                value === "hybrid" ||
                                value === "mcts"
                            )
                                setEngine(value);
                            setReport(null);
                        }}
                    >
                        <option value="heuristic">Heuristique</option>
                        <option value="minimax">Minimax</option>
                        <option value="hybrid">Hybride</option>
                        <option value="mcts">MCTS</option>
                    </select>
                </label>
                <label>
                    Seed indépendante de test
                    <input
                        type="number"
                        min={0}
                        max={4294967295}
                        value={seed}
                        disabled={running}
                        onChange={(event) => {
                            setSeed(Number(event.target.value));
                            setReport(null);
                        }}
                    />
                </label>
                <label>
                    Nombre de seeds de test (1–100)
                    <input
                        type="number"
                        min={1}
                        max={100}
                        value={samples}
                        disabled={running}
                        onChange={(event) => {
                            setSamples(Number(event.target.value));
                            setReport(null);
                        }}
                    />
                </label>
                <label>
                    Marge de non-régression (score, 0–1)
                    <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.01}
                        value={margin}
                        disabled={running}
                        onChange={(event) => {
                            setMargin(Number(event.target.value));
                            setReport(null);
                        }}
                    />
                </label>
                <button
                    className="secondary-button"
                    disabled={running || training === undefined || scenarios.length === 0}
                    onClick={() => void run()}
                >
                    Comparer {scenarios.length} scénario(s)
                </button>
                {running && (
                    <button
                        className="secondary-button"
                        onClick={() => controller.current?.abort()}
                    >
                        Annuler
                    </button>
                )}
                {progress && <output role="status">{progress}</output>}
                {error && <p role="alert">{error}</p>}
                {report && (
                    <section aria-label="Résultats de comparaison des politiques">
                        <p>{report.note}</p>
                        <p>
                            {report.workUnits} work units ; {(report.elapsedMs / 1000).toFixed(1)}{" "}
                            s.
                        </p>
                        <ul>
                            {report.results.map((result) => (
                                <li key={result.scenario.id}>
                                    {result.scenario.name} : historique {result.baseline.wins} V /
                                    {result.baseline.draws} N / {result.baseline.losses} D ;
                                    expérimental {result.experimental.wins} V /{" "}
                                    {result.experimental.draws} N /{result.experimental.losses} D ;
                                    différence {result.meanDifference.toFixed(2)}[
                                    {result.interval[0].toFixed(2)} ;{" "}
                                    {result.interval[1].toFixed(2)}] ;{result.interpretation} ;{" "}
                                    {result.firstActionDisagreements} premières décisions
                                    différentes ; non-régression {result.nonRegression}.
                                    <details>
                                        <summary>Résultats par adversaire</summary>
                                        <ul>
                                            {result.byEnvironment.map((entry) => (
                                                <li key={`${entry.profile}-${entry.engine}`}>
                                                    {entry.profile} / {entry.engine} : historique{" "}
                                                    {entry.baseline.wins} V, {entry.baseline.draws}{" "}
                                                    N, {entry.baseline.losses} D ; expérimental{" "}
                                                    {entry.experimental.wins} V,{" "}
                                                    {entry.experimental.draws} N,{" "}
                                                    {entry.experimental.losses} D.
                                                </li>
                                            ))}
                                        </ul>
                                    </details>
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
                                    "comparaison-politiques.json",
                                )
                            }
                        >
                            Exporter le rapport JSON
                        </button>
                    </section>
                )}
            </details>
        </>
    );
}
