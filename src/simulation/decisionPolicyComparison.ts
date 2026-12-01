import { isRecord } from "../utils/guards";
import type { DecisionScenario } from "../persistence/decisionScenarioLibrary";
import { decisionActionIdentity } from "./decisionActionIdentity";
import {
    createContinuationSeeds,
    DEFAULT_CONTINUATION_ENVIRONMENTS,
    prepareContinuationEnvironment,
} from "./decisionContinuationEnvironment";
import { continueMatch, resumeDecisionTurn } from "./decisionReplay";
import { prepareDecisionWeightExperiment } from "./decisionWeightExperiment";
import { configurePlayerSearch } from "./playerSearchSettings";
import type { BotEngineType, DecisionTraceSnapshot } from "./types";

type WeightSource = "candidate" | "selected";
type ResultCounts = { wins: number; draws: number; losses: number; meanScore: number };

export interface PolicyScenarioResult {
    scenario: DecisionScenario;
    experimentalWeights: NonNullable<DecisionTraceSnapshot["state"]["strategyWeights"]>[1];
    baseline: ResultCounts;
    experimental: ResultCounts;
    byEnvironment: Array<{
        profile: (typeof DEFAULT_CONTINUATION_ENVIRONMENTS)[number]["profile"];
        engine: BotEngineType;
        baseline: ResultCounts;
        experimental: ResultCounts;
    }>;
    meanDifference: number;
    interval: [number, number];
    firstActionDisagreements: number;
    interpretation: "amélioration suspectée" | "dégradation suspectée" | "non concluant";
    nonRegression:
        "compatible avec la marge" | "dégradation au-delà de la marge" | "non concluante";
}

export interface PolicyComparisonReport {
    schemaVersion: 1;
    trainingId: string;
    trainingReport: unknown;
    source: WeightSource;
    engine: BotEngineType;
    testSeed: number;
    nonRegressionMargin: number;
    seeds: number[];
    environments: typeof DEFAULT_CONTINUATION_ENVIRONMENTS;
    results: PolicyScenarioResult[];
    elapsedMs: number;
    workUnits: number;
    note: string;
}

function excludedSeeds(report: unknown, profiles: readonly string[]): Set<number> {
    if (!isRecord(report) || typeof report.trainingId !== "string" || !isRecord(report.profiles)) {
        throw new Error("Un rapport d’entraînement identifié est nécessaire.");
    }
    const excluded = new Set<number>();
    const addPartitions = (object: Record<string, unknown>) => {
        for (const key of ["trainingSeeds", "selectionSeeds", "validationSeeds"]) {
            const values = object[key];
            if (
                !Array.isArray(values) ||
                values.length === 0 ||
                !values.every(
                    (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff,
                )
            ) {
                throw new Error(`Partition ${key} absente ou invalide dans le rapport.`);
            }
            for (const seed of values) {
                excluded.add(seed);
                excluded.add((seed + 1) >>> 0);
            }
        }
    };
    addPartitions(report);
    for (const profile of new Set(profiles)) {
        const details = report.profiles[profile];
        if (!isRecord(details) || !isRecord(details.metadata)) {
            throw new Error(`Métadonnées d’entraînement absentes pour « ${profile} ».`);
        }
        addPartitions(details.metadata);
    }
    return excluded;
}

function summarize(scores: readonly number[]): ResultCounts {
    return {
        wins: scores.filter((score) => score === 1).length,
        draws: scores.filter((score) => score === 0.5).length,
        losses: scores.filter((score) => score === 0).length,
        meanScore: scores.reduce((sum, score) => sum + score, 0) / scores.length,
    };
}

export function assessNonRegression(
    interval: readonly [number, number],
    margin: number,
): PolicyScenarioResult["nonRegression"] {
    if (interval[0] > -margin) return "compatible avec la marge";
    if (interval[1] < -margin) return "dégradation au-delà de la marge";
    return "non concluante";
}

export async function compareScenarioPolicies(
    scenarios: readonly DecisionScenario[],
    trainingReport: unknown,
    source: WeightSource,
    engine: BotEngineType,
    testSeed: number,
    sampleCount: number,
    nonRegressionMargin: number,
    onProgress?: (completed: number, total: number) => void,
): Promise<PolicyComparisonReport> {
    if (scenarios.length < 1 || scenarios.length > 20) {
        throw new RangeError("Choisissez entre 1 et 20 scénarios.");
    }
    if (
        !Number.isFinite(nonRegressionMargin) ||
        nonRegressionMargin < 0 ||
        nonRegressionMargin > 1
    ) {
        throw new RangeError("La marge de non-régression doit être comprise entre 0 et 1.");
    }
    const seeds = createContinuationSeeds(testSeed, sampleCount);
    const excluded = excludedSeeds(
        trainingReport,
        scenarios.map(({ snapshot }) => snapshot.state.profiles[snapshot.player]),
    );
    if (new Set(seeds).size !== seeds.length || seeds.some((seed) => excluded.has(seed))) {
        throw new Error(
            "Les seeds de test doivent être distinctes des seeds d’entraînement, de sélection et de validation. Choisissez une autre seed de test.",
        );
    }
    if (!isRecord(trainingReport) || typeof trainingReport.trainingId !== "string") {
        throw new Error("Identifiant d’entraînement absent.");
    }
    const prepared = scenarios.map((scenario) => ({
        scenario,
        experimental: prepareDecisionWeightExperiment(scenario.snapshot, trainingReport, source)
            .snapshot,
    }));
    const startedAt = performance.now();
    const total = scenarios.length * seeds.length * DEFAULT_CONTINUATION_ENVIRONMENTS.length * 2;
    const radius = Math.sqrt((2 * Math.log((2 * scenarios.length) / 0.05)) / seeds.length);
    let completed = 0;
    let workUnits = 0;
    const results: PolicyScenarioResult[] = [];

    for (const { scenario, experimental } of prepared) {
        const scores: [number[], number[]] = [[], []];
        const environmentScores: Array<[number[], number[]]> =
            DEFAULT_CONTINUATION_ENVIRONMENTS.map(() => [[], []]);
        const seedDifferences: number[] = [];
        let firstActionDisagreements = 0;
        for (const seed of seeds) {
            let difference = 0;
            for (const [
                environmentIndex,
                environment,
            ] of DEFAULT_CONTINUATION_ENVIRONMENTS.entries()) {
                const paired: number[] = [];
                const actions: string[] = [];
                for (const [index, snapshot] of [scenario.snapshot, experimental].entries()) {
                    await new Promise<void>((resolve) => setTimeout(resolve, 0));
                    const context = prepareContinuationEnvironment(snapshot, seed, environment);
                    const { state } = context;
                    state.engines = { ...state.engines!, [snapshot.player]: engine };
                    configurePlayerSearch(state, snapshot.options, snapshot.player);
                    let firstAction: string | undefined;
                    resumeDecisionTurn(context, snapshot, undefined, (action) => {
                        if (firstAction !== undefined) return;
                        if (action.type === "roll")
                            throw new Error("Jet inattendu pendant la reprise.");
                        firstAction =
                            action.type === "endTurn" ? "endTurn" : decisionActionIdentity(action);
                    });
                    if (firstAction === undefined)
                        throw new Error("Première action de reprise absente.");
                    actions.push(firstAction);
                    continueMatch(context, snapshot.options);
                    const score =
                        state.winner === null ? 0.5 : state.winner === snapshot.player ? 1 : 0;
                    scores[index]!.push(score);
                    environmentScores[environmentIndex]![index]!.push(score);
                    paired.push(score);
                    workUnits +=
                        state.statistics[1].searchWorkUnits +
                        state.statistics[2].searchWorkUnits -
                        snapshot.statistics[1].searchWorkUnits -
                        snapshot.statistics[2].searchWorkUnits;
                    onProgress?.(++completed, total);
                }
                if (actions[0] !== actions[1]) firstActionDisagreements++;
                difference += paired[1]! - paired[0]!;
            }
            seedDifferences.push(difference / DEFAULT_CONTINUATION_ENVIRONMENTS.length);
        }
        const meanDifference =
            seedDifferences.reduce((sum, value) => sum + value, 0) / seeds.length;
        const interval: [number, number] = [
            Math.max(-1, meanDifference - radius),
            Math.min(1, meanDifference + radius),
        ];
        results.push({
            scenario: { ...scenario, analyses: undefined },
            experimentalWeights: experimental.state.strategyWeights![experimental.player],
            baseline: summarize(scores[0]),
            experimental: summarize(scores[1]),
            byEnvironment: DEFAULT_CONTINUATION_ENVIRONMENTS.map((environment, index) => ({
                ...environment,
                baseline: summarize(environmentScores[index]![0]),
                experimental: summarize(environmentScores[index]![1]),
            })),
            meanDifference,
            interval,
            firstActionDisagreements,
            nonRegression: assessNonRegression(interval, nonRegressionMargin),
            interpretation:
                interval[0] > 0
                    ? "amélioration suspectée"
                    : interval[1] < 0
                      ? "dégradation suspectée"
                      : "non concluant",
        });
    }
    return {
        schemaVersion: 1,
        trainingId: trainingReport.trainingId,
        trainingReport,
        source,
        engine,
        testSeed,
        nonRegressionMargin,
        seeds,
        environments: DEFAULT_CONTINUATION_ENVIRONMENTS,
        results,
        elapsedMs: performance.now() - startedAt,
        workUnits,
        note: "Comparaison appariée de politiques complètes, score victoire 1, nul 0,5, défaite 0. Intervalle simultané conservateur sur la différence moyenne expérimentale moins historique, sous hypothèse de seeds indépendantes. Les seeds de continuation sont distinctes des partitions déclarées par le rapport ; l’indépendance des scénarios eux-mêmes et la provenance du rapport ne sont pas garanties. Les mêmes seeds ne garantissent pas les mêmes tirages après divergence. Un intervalle contenant zéro ne démontre pas l’équivalence ; la non-régression dépend de la marge choisie, des hypothèses et des scénarios évalués. Les recherches limitées dans le temps peuvent varier ; les decks restent fixes. Le profil greedy impose l’heuristique quel que soit le moteur demandé.",
    };
}
