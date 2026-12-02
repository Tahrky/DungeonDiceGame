import { useEffect, useRef, useState } from "react";
import type { DecisionScenario } from "../../persistence/decisionScenarioLibrary";
import type { ScenarioTrainingReport } from "../../simulation/training/scenarioTraining";
import { ALL_WEIGHT_GROUPS, type BotWeightGroup } from "../../simulation/training/versioning";
import type { BotEngineType } from "../../simulation/types";
import { downloadBlob } from "../../utils/browser";
import { getErrorMessage } from "../../utils/errors";
import { runScenarioTrainingWorker } from "./decisionAnalysisWorker";

export function DecisionScenarioTraining({ scenarios }: { scenarios: DecisionScenario[] }) {
    const [groups, setGroups] = useState<BotWeightGroup[]>(["combat"]);
    const [engine, setEngine] = useState<BotEngineType>("heuristic");
    const [seed, setSeed] = useState(20271201);
    const [trainingSeeds, setTrainingSeeds] = useState(1);
    const [selectionSeeds, setSelectionSeeds] = useState(1);
    const [validationSeeds, setValidationSeeds] = useState(1);
    const [generations, setGenerations] = useState(0);
    const [population, setPopulation] = useState(2);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState("");
    const [report, setReport] = useState<ScenarioTrainingReport>();
    const controller = useRef<AbortController | null>(null);
    useEffect(() => () => controller.current?.abort(), []);
    const scenarioKey = JSON.stringify(scenarios.map(({ id, updatedAt }) => [id, updatedAt]));
    useEffect(() => {
        controller.current?.abort();
        setReport(undefined);
    }, [scenarioKey]);

    async function run(): Promise<void> {
        const abort = new AbortController();
        controller.current = abort;
        setRunning(true);
        setError("");
        setReport(undefined);
        try {
            setReport(
                await runScenarioTrainingWorker(
                    {
                        scenarios,
                        engine,
                        groups,
                        seed,
                        trainingSeedCount: trainingSeeds,
                        selectionSeedCount: selectionSeeds,
                        validationSeedCount: validationSeeds,
                        generations,
                        populationSize: population,
                        maxTurns: scenarios[0]!.snapshot.options.maxTurns,
                    },
                    abort.signal,
                ),
            );
        } catch (caught) {
            setError(
                abort.signal.aborted
                    ? "Entraînement annulé."
                    : getErrorMessage(caught, "Entraînement impossible."),
            );
        } finally {
            if (controller.current === abort) controller.current = null;
            setRunning(false);
        }
    }

    const profile = scenarios[0]?.snapshot.state.profiles[scenarios[0].snapshot.player];
    const result = profile ? report?.profiles[profile] : undefined;
    return (
        <details>
            <summary>Entraîner sur les scénarios affichés</summary>
            <p>
                Optimiseur existant : positions affichées pour l’entraînement et la sélection,
                nouvelles parties pour la validation. Les positions doivent être distinctes et
                partager profil, configuration et plateau. Les poids historiques ne sont pas
                modifiés. L’absence de différence sur ces positions ne prouve pas une
                non-régression.
            </p>
            <fieldset disabled={running}>
                <legend>Groupes de paramètres</legend>
                {ALL_WEIGHT_GROUPS.map((group) => (
                    <label key={group}>
                        <input
                            type="checkbox"
                            checked={groups.includes(group)}
                            onChange={(event) => {
                                setGroups(
                                    event.target.checked
                                        ? [...groups, group]
                                        : groups.filter((item) => item !== group),
                                );
                                setReport(undefined);
                            }}
                        />
                        {group}
                    </label>
                ))}
            </fieldset>
            <label>
                Moteur des scénarios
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
                        setReport(undefined);
                    }}
                >
                    <option value="heuristic">Heuristique</option>
                    <option value="minimax">Minimax</option>
                    <option value="hybrid">Hybride</option>
                    <option value="mcts">MCTS</option>
                </select>
            </label>
            {(
                [
                    ["Seed d’entraînement", seed, setSeed],
                    ["Seeds d’entraînement", trainingSeeds, setTrainingSeeds],
                    ["Seeds de sélection", selectionSeeds, setSelectionSeeds],
                    ["Seeds de validation", validationSeeds, setValidationSeeds],
                    ["Générations", generations, setGenerations],
                    ["Population", population, setPopulation],
                ] as const
            ).map(([label, value, setValue]) => (
                <label key={label}>
                    {label}
                    <input
                        type="number"
                        value={value}
                        disabled={running}
                        onChange={(event) => {
                            setValue(Number(event.target.value));
                            setReport(undefined);
                        }}
                    />
                </label>
            ))}
            <button
                className="secondary-button"
                disabled={running || groups.length === 0 || scenarios.length === 0}
                onClick={() => void run()}
            >
                Entraîner sur {scenarios.length} scénario(s)
            </button>
            {running && (
                <>
                    <output role="status">Entraînement en cours…</output>
                    <button
                        className="secondary-button"
                        onClick={() => controller.current?.abort()}
                    >
                        Annuler l’entraînement
                    </button>
                </>
            )}
            {error && <p role="alert">{error}</p>}
            {report && result && (
                <section aria-label="Résultat de l’entraînement sur scénarios">
                    <p>{report.scenarioTraining.note}</p>
                    <p>
                        Score candidat : entraînement{" "}
                        {result.candidateTraining.weightedScore.toFixed(2)}, sélection{" "}
                        {result.candidateSelection.weightedScore.toFixed(2)}, validation{" "}
                        {result.candidateValidation.weightedScore.toFixed(2)}. Référence en
                        validation : {result.baselineValidation.weightedScore.toFixed(2)} ; critère
                        interne de l’optimiseur atteint :{" "}
                        {result.validationImproved ? "oui" : "non"}.
                    </p>
                    <button
                        className="secondary-button"
                        onClick={() =>
                            downloadBlob(
                                new Blob([JSON.stringify(report, null, 2)], {
                                    type: "application/json",
                                }),
                                "entrainement-scenarios.json",
                            )
                        }
                    >
                        Exporter l’entraînement JSON
                    </button>
                </section>
            )}
        </details>
    );
}
