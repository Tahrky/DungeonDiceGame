import { useEffect, useMemo, useRef, useState } from "react";

import {
    archiveDecisionScenario,
    createDecisionScenarioJsonBlob,
    deleteDecisionScenario,
    duplicateDecisionScenario,
    listDecisionScenarioLibrary,
    saveDecisionScenario,
    saveDecisionScenarioAnalysis,
    type DecisionScenario,
    type IncompatibleDecisionScenario,
} from "../../persistence/decisionScenarioLibrary";
import type { SaveDecisionScenarioInput } from "../../persistence/decisionScenarioLibrary";
import { importDecisionScenario } from "../../persistence/decisionScenarioImport";
import {
    compareDecisionEngines,
    type DecisionEngineComparison,
} from "../../simulation/decisionComparison";
import type { ContinuationReport } from "../../simulation/decisionContinuations";
import type { SimulationBatchResult, TacticalDecisionTrace } from "../../simulation/types";
import { downloadBlob } from "../../utils/browser";
import { getErrorMessage } from "../../utils/errors";
import { DecisionContinuationResults } from "./DecisionContinuationResults";
import { DecisionEngineComparisonView } from "./DecisionEngineComparisonView";
import { DecisionSnapshotView } from "./DecisionSnapshotView";
import { DecisionLaboratoryStatistics } from "./DecisionLaboratoryStatistics";
import { DECISION_SCENARIO_CATEGORIES } from "./DecisionScenarioCapture";
import { DecisionTraceDetails } from "./DecisionTraceDetails";
import { runDecisionAnalysisWorker } from "./decisionAnalysisWorker";
import { JsonFileButton } from "../common/JsonFileButton";
import { IncompatibleDecisionScenarios } from "./IncompatibleDecisionScenarios";
import { DecisionAlternativeSelector } from "./DecisionAlternativeSelector";
import { DecisionExperiments } from "./DecisionExperiments";
import { DecisionScenarioHistory } from "./DecisionScenarioHistory";
import { DecisionPolicyComparison } from "./DecisionPolicyComparison";

interface DecisionAnalysisPanelProps {
    readonly result: SimulationBatchResult | null;
}

interface TracedDecision {
    readonly id: string;
    readonly matchId: number;
    readonly engine: string;
    readonly trace: TacticalDecisionTrace;
}

function getTracedDecisions(result: SimulationBatchResult | null): TracedDecision[] {
    return (result?.matches ?? []).flatMap((match) =>
        (match.decisionTraces ?? []).map((trace, index) => ({
            id: `${match.id}:${index}`,
            matchId: match.id,
            engine: match.engines?.[trace.player] ?? "heuristic",
            trace,
        })),
    );
}

function describeEngine(engine: string): string {
    if (engine === "mcts") return "MCTS";
    return engine === "minimax" ? "Minimax" : engine === "hybrid" ? "Hybride" : "Heuristique";
}

export function DecisionAnalysisPanel({ result }: DecisionAnalysisPanelProps) {
    const decisions = useMemo(() => getTracedDecisions(result), [result]);
    const [selectedDecisionId, setSelectedDecisionId] = useState("");
    const [selectedScenarioId, setSelectedScenarioId] = useState("");
    const [scenarios, setScenarios] = useState<DecisionScenario[]>([]);
    const [incompatibleScenarios, setIncompatibleScenarios] = useState<
        IncompatibleDecisionScenario[]
    >([]);
    const [includeArchived, setIncludeArchived] = useState(false);
    const [categoryFilter, setCategoryFilter] = useState("");
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const [comparison, setComparison] = useState<DecisionEngineComparison | null>(null);
    const [continuations, setContinuations] = useState<ContinuationReport | null>(null);
    const [selectedAnalysisId, setSelectedAnalysisId] = useState("");
    const [samples, setSamples] = useState(1);
    const [chosenAlternative, setChosenAlternative] = useState<{
        comparison: DecisionEngineComparison;
        identity: string;
    } | null>(null);
    const [experimentalAlternative, setExperimentalAlternative] = useState<{
        comparison: DecisionEngineComparison;
        identity: string;
        label: string;
    } | null>(null);
    const alternative =
        chosenAlternative?.comparison === comparison ? chosenAlternative.identity : "";
    const [progress, setProgress] = useState("");
    const [analyzing, setAnalyzing] = useState(false);
    const analysisController = useRef<AbortController | null>(null);
    useEffect(() => () => analysisController.current?.abort(), []);

    useEffect(() => {
        setSelectedDecisionId(decisions[0]?.id ?? "");
    }, [decisions]);

    useEffect(() => {
        let active = true;
        void listDecisionScenarioLibrary(includeArchived)
            .then((library) => {
                if (active) {
                    setScenarios(library.scenarios);
                    setIncompatibleScenarios(library.incompatible);
                }
            })
            .catch((caught: unknown) => {
                if (active)
                    setError(getErrorMessage(caught, "Impossible de charger les scénarios."));
            });
        return () => {
            active = false;
        };
    }, [includeArchived]);

    const selectedDecision = decisions.find(({ id }) => id === selectedDecisionId);
    const selectedScenario = scenarios.find(({ id }) => id === selectedScenarioId);
    const visibleScenarios = scenarios.filter(
        (scenario) =>
            !categoryFilter || scenario.categories.some((item) => item === categoryFilter),
    );

    async function refreshScenarios(): Promise<void> {
        const library = await listDecisionScenarioLibrary(includeArchived);
        setScenarios(library.scenarios);
        setIncompatibleScenarios(library.incompatible);
    }

    async function importScenario(file: File): Promise<void> {
        try {
            setError("");
            const { scenario, duplicate } = await importDecisionScenario(
                JSON.parse(await file.text()) as unknown,
            );
            if (scenario.archived && !includeArchived) setIncludeArchived(true);
            else await refreshScenarios();
            const analysis = scenario.analyses?.at(-1);
            setCategoryFilter("");
            setSelectedScenarioId(scenario.id);
            setSelectedAnalysisId(analysis?.id ?? "");
            setComparison(analysis?.report.comparison ?? null);
            setContinuations(analysis?.report ?? null);
            setNotice(duplicate ? "Ce scénario existe déjà." : "Scénario importé.");
        } catch (caught) {
            setError(getErrorMessage(caught, "Impossible d’importer ce scénario."));
        }
    }

    async function saveSelectedScenario(
        input: Omit<SaveDecisionScenarioInput, "snapshot">,
    ): Promise<void> {
        const snapshot = selectedDecision?.trace.snapshot;
        if (!snapshot) {
            setError(
                "Cette trace ne contient pas d’état complet. Relancez une partie en mode complet.",
            );
            return;
        }
        try {
            setError("");
            const { scenario, duplicate } = await saveDecisionScenario({
                ...input,
                name: input.name || `Match ${selectedDecision.matchId}, tour ${snapshot.turn}`,
                snapshot,
            });
            if (scenario.archived && !includeArchived) setIncludeArchived(true);
            else await refreshScenarios();
            setCategoryFilter("");
            setSelectedScenarioId(scenario.id);
            setComparison(null);
            setContinuations(null);
            setSelectedAnalysisId("");
            setNotice(
                duplicate
                    ? "Ce même état existe déjà dans la bibliothèque."
                    : "Scénario enregistré.",
            );
        } catch (caught) {
            setError(getErrorMessage(caught, "Impossible d’enregistrer le scénario."));
        }
    }

    async function toggleArchive(scenario: DecisionScenario): Promise<void> {
        try {
            await archiveDecisionScenario(scenario.id, !scenario.archived);
            await refreshScenarios();
            setSelectedScenarioId("");
            setComparison(null);
            setContinuations(null);
            setSelectedAnalysisId("");
            setNotice(scenario.archived ? "Scénario restauré." : "Scénario archivé.");
        } catch (caught) {
            setError(getErrorMessage(caught, "Impossible de modifier l’archive."));
        }
    }

    async function removeScenario(scenario: DecisionScenario): Promise<void> {
        try {
            await deleteDecisionScenario(scenario.id);
            await refreshScenarios();
            setSelectedScenarioId("");
            setComparison(null);
            setContinuations(null);
            setSelectedAnalysisId("");
            setNotice("Scénario supprimé.");
        } catch (caught) {
            setError(getErrorMessage(caught, "Impossible de supprimer le scénario."));
        }
    }

    async function duplicateScenario(scenario: DecisionScenario): Promise<void> {
        try {
            const duplicate = await duplicateDecisionScenario(
                scenario.id,
                `${scenario.name} (copie)`,
            );
            await refreshScenarios();
            setSelectedScenarioId(duplicate.id);
            setComparison(null);
            setContinuations(null);
            setSelectedAnalysisId("");
            setNotice("Scénario dupliqué.");
        } catch (caught) {
            setError(getErrorMessage(caught, "Impossible de dupliquer le scénario."));
        }
    }

    function compareSelectedScenario(): void {
        if (!selectedScenario) return;
        try {
            setError("");
            setComparison(compareDecisionEngines(selectedScenario.snapshot));
            setContinuations(null);
            setSelectedAnalysisId("");
        } catch (caught) {
            setError(getErrorMessage(caught, "Impossible de comparer les moteurs sur cet état."));
        }
    }

    async function runContinuations(): Promise<void> {
        if (!selectedScenario) return;
        setError("");
        setAnalyzing(true);
        setProgress("Préparation des actions…");
        const controller = new AbortController();
        analysisController.current = controller;
        let report: ContinuationReport | undefined;
        try {
            report = await runDecisionAnalysisWorker(
                {
                    snapshot: selectedScenario.snapshot,
                    sampleCount: samples,
                    alternativeIdentity: alternative || undefined,
                },
                controller.signal,
                (completed, total) => setProgress(`${completed} / ${total} continuations`),
            );
            setContinuations(report);
            setComparison(report.comparison);
            const updated = await saveDecisionScenarioAnalysis(selectedScenario.id, report);
            await refreshScenarios();
            setSelectedAnalysisId(updated.analyses?.at(-1)?.id ?? "");
            setNotice("Analyse enregistrée dans le scénario.");
        } catch (caught) {
            if (controller.signal.aborted) setNotice("Analyse annulée.");
            else
                setError(
                    getErrorMessage(
                        caught,
                        report
                            ? "L’analyse a été calculée, mais n’a pas pu être enregistrée."
                            : "Impossible de poursuivre ce scénario.",
                    ),
                );
        } finally {
            if (analysisController.current === controller) analysisController.current = null;
            setAnalyzing(false);
            setProgress("");
        }
    }

    return (
        <section className="simulation-analysis" aria-labelledby="decision-analysis-title">
            <h3 id="decision-analysis-title">Analyse décisionnelle</h3>
            <p className="simulation-description">
                Examinez les candidats tracés et sauvegardez les états complets dans la bibliothèque
                locale. Les scores restent des estimations des moteurs, pas une vérité terrain.
            </p>
            {error && (
                <output className="simulation-notice is-error" role="alert">
                    {error}
                </output>
            )}
            {notice && (
                <output className="simulation-notice" role="status">
                    {notice}
                </output>
            )}
            {decisions.length === 0 ? (
                <p className="simulation-description">
                    Aucune décision tracée. Activez les traces avant la simulation; choisissez le
                    niveau complet pour pouvoir sauvegarder et rejouer un état.
                </p>
            ) : (
                <>
                    <label className="simulation-field">
                        Décision enregistrée
                        <select
                            value={selectedDecisionId}
                            onChange={(event) => setSelectedDecisionId(event.target.value)}
                        >
                            {decisions.map(({ id, matchId, engine, trace }) => (
                                <option key={id} value={id}>
                                    Match {matchId} · tour {trace.turn} · J{trace.player} ·{" "}
                                    {describeEngine(engine)} · {trace.action}
                                </option>
                            ))}
                        </select>
                    </label>
                    {selectedDecision && (
                        <DecisionTraceDetails
                            trace={selectedDecision.trace}
                            analyzing={analyzing}
                            onSave={(input) => void saveSelectedScenario(input)}
                        />
                    )}
                </>
            )}
            <h4>Bibliothèque locale ({scenarios.length})</h4>
            <IncompatibleDecisionScenarios
                records={incompatibleScenarios}
                disabled={analyzing}
                onChange={refreshScenarios}
                onError={setError}
            />
            {!analyzing && (
                <JsonFileButton label="Importer un scénario JSON" onFile={importScenario} />
            )}
            <label>
                Filtrer par catégorie
                <select
                    value={categoryFilter}
                    disabled={analyzing}
                    onChange={(event) => {
                        setCategoryFilter(event.target.value);
                        setSelectedScenarioId("");
                        setSelectedAnalysisId("");
                        setComparison(null);
                        setContinuations(null);
                    }}
                >
                    <option value="">Toutes</option>
                    {DECISION_SCENARIO_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                            {category}
                        </option>
                    ))}
                </select>
            </label>
            <DecisionLaboratoryStatistics scenarios={visibleScenarios} />
            <label>
                <input
                    type="checkbox"
                    checked={includeArchived}
                    disabled={analyzing}
                    onChange={(event) => setIncludeArchived(event.target.checked)}
                />
                Afficher les scénarios archivés
            </label>
            {visibleScenarios.length === 0 ? (
                <p className="simulation-description">
                    {scenarios.length === 0
                        ? "Aucun scénario enregistré."
                        : "Aucun scénario ne correspond à cette catégorie."}
                </p>
            ) : (
                <>
                    <DecisionPolicyComparison scenarios={visibleScenarios} />
                    <label className="simulation-field">
                        Scénario
                        <select
                            value={selectedScenarioId}
                            disabled={analyzing}
                            onChange={(event) => {
                                const id = event.target.value;
                                const analysis = scenarios
                                    .find((scenario) => scenario.id === id)
                                    ?.analyses?.at(-1);
                                setSelectedScenarioId(id);
                                setSelectedAnalysisId(analysis?.id ?? "");
                                setComparison(analysis?.report.comparison ?? null);
                                setContinuations(analysis?.report ?? null);
                            }}
                        >
                            <option value="">Choisir un scénario</option>
                            {visibleScenarios.map((scenario) => (
                                <option key={scenario.id} value={scenario.id}>
                                    {scenario.archived ? "Archivé · " : ""}
                                    {scenario.name} ·{" "}
                                    {scenario.categories.join(", ") || "sans catégorie"}
                                </option>
                            ))}
                        </select>
                    </label>
                    {selectedScenario && (
                        <div className="simulation-file-actions">
                            <span>
                                Match {selectedScenario.snapshot.matchId}, seed{" "}
                                {selectedScenario.snapshot.seed}, tour{" "}
                                {selectedScenario.snapshot.turn}
                                {selectedScenario.description
                                    ? ` · ${selectedScenario.description}`
                                    : ""}
                            </span>
                            <button
                                className="secondary-button"
                                disabled={analyzing}
                                onClick={compareSelectedScenario}
                            >
                                Comparer Heuristique / Minimax / Hybride
                            </button>
                            <button
                                className="secondary-button"
                                disabled={analyzing}
                                onClick={() =>
                                    downloadBlob(
                                        createDecisionScenarioJsonBlob(selectedScenario),
                                        `${selectedScenario.name.replace(/[^\w-]+/g, "-")}.json`,
                                    )
                                }
                            >
                                Exporter JSON
                            </button>
                            <button
                                className="secondary-button"
                                disabled={analyzing}
                                onClick={() => void duplicateScenario(selectedScenario)}
                            >
                                Dupliquer
                            </button>
                            <button
                                className="secondary-button"
                                disabled={analyzing}
                                onClick={() => void toggleArchive(selectedScenario)}
                            >
                                {selectedScenario.archived ? "Restaurer" : "Archiver"}
                            </button>
                            <button
                                className="secondary-button"
                                disabled={analyzing}
                                onClick={() => void removeScenario(selectedScenario)}
                            >
                                Supprimer
                            </button>
                            <label>
                                Seeds de continuation (1–100)
                                <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    value={samples}
                                    disabled={analyzing}
                                    onChange={(event) => setSamples(Number(event.target.value))}
                                />
                            </label>
                            <DecisionAlternativeSelector
                                key={`${selectedScenario.id}:${selectedAnalysisId}`}
                                comparison={comparison}
                                value={alternative}
                                extra={
                                    experimentalAlternative?.comparison === comparison
                                        ? experimentalAlternative
                                        : undefined
                                }
                                onChange={(identity) =>
                                    setChosenAlternative(
                                        comparison ? { comparison, identity } : null,
                                    )
                                }
                                disabled={analyzing}
                            />
                            <button
                                className="secondary-button"
                                disabled={analyzing}
                                onClick={() => void runContinuations()}
                            >
                                Lancer les continuations
                            </button>
                            {progress && <output role="status">{progress}</output>}
                            {analyzing && (
                                <button
                                    className="secondary-button"
                                    onClick={() => analysisController.current?.abort()}
                                >
                                    Annuler l’analyse
                                </button>
                            )}
                        </div>
                    )}
                    {selectedScenario && (
                        <DecisionScenarioHistory
                            analyses={selectedScenario.analyses ?? []}
                            selectedId={selectedAnalysisId}
                            disabled={analyzing}
                            onSelect={(id, analysis) => {
                                setSelectedAnalysisId(id);
                                setComparison(analysis?.report.comparison ?? null);
                                setContinuations(analysis?.report ?? null);
                            }}
                        />
                    )}
                    {selectedScenario && (
                        <>
                            <DecisionSnapshotView snapshot={selectedScenario.snapshot} />
                            <DecisionExperiments
                                key={selectedScenario.id}
                                snapshot={selectedScenario.snapshot}
                                disabled={analyzing}
                                comparison={comparison}
                                onTestAction={(baseline, identity, label) => {
                                    setComparison(baseline);
                                    setContinuations(null);
                                    setSelectedAnalysisId("");
                                    setExperimentalAlternative({
                                        comparison: baseline,
                                        identity,
                                        label,
                                    });
                                    setChosenAlternative({ comparison: baseline, identity });
                                    setNotice(
                                        "Action sélectionnée : lancez les continuations avec la politique du scénario.",
                                    );
                                }}
                            />
                        </>
                    )}
                </>
            )}
            {comparison && <DecisionEngineComparisonView comparison={comparison} />}
            {continuations && (
                <DecisionContinuationResults report={continuations} scenario={selectedScenario} />
            )}
        </section>
    );
}
