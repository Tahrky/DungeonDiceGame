import { BOT_PROFILES, type BotProfile, type BotStrategyWeights } from "../../game/botStrategy";
import type { DecisionScenario } from "../../persistence/decisionScenarioLibrary";
import { getDecisionScenarioSignature } from "../../persistence/decisionScenarioLibrary";
import { prepareContinuationEnvironment } from "../decisionContinuationEnvironment";
import { continueMatch, restoreDecisionPosition, resumeDecisionTurn } from "../decisionReplay";
import { configurePlayerSearch } from "../playerSearchSettings";
import type { BotEngineType } from "../types";
import { trainBotStrategies } from "./index";
import {
    addTrainingOutcome,
    createAccumulator,
    createMetrics,
    type TrainingEvaluation,
} from "./metrics";
import { createTrainingSeedPartitions } from "./seeds";
import type { StrategyTrainingReport } from "./types";
import { canonicalJson, createTrainingFingerprint, type BotWeightGroup } from "./versioning";

export interface ScenarioTrainingRequest {
    scenarios: DecisionScenario[];
    engine: BotEngineType;
    groups: BotWeightGroup[];
    seed: number;
    trainingSeedCount: number;
    selectionSeedCount: number;
    validationSeedCount: number;
    generations: number;
    populationSize: number;
    maxTurns: number;
}

export interface ScenarioTrainingReport extends StrategyTrainingReport {
    scenarioTraining: {
        scenarios: DecisionScenario[];
        engine: BotEngineType;
        note: string;
    };
}

async function evaluateScenarios(
    request: ScenarioTrainingRequest,
    profile: BotProfile,
    weights: Readonly<BotStrategyWeights>,
    seeds: readonly number[],
): Promise<TrainingEvaluation> {
    const startedAt = performance.now();
    const opponents = BOT_PROFILES.filter((opponent) => opponent !== profile);
    const totals = createAccumulator();
    const matchups = new Map(opponents.map((opponent) => [opponent, createAccumulator()]));
    const pairedScores = new Map<string, number>();
    const configuration = request.scenarios[0]!.snapshot.configuration;
    const support = new Set(
        configuration.monsters
            .filter(({ attacks }) => attacks.some((attack) => attack.targetsAlliesOnly))
            .map(({ id }) => id),
    );
    for (const opponent of opponents) {
        for (const seed of seeds) {
            for (const [index, scenario] of request.scenarios.entries()) {
                for (let replicate = 0; replicate < 2; replicate++) {
                    await new Promise<void>((resolve) => setTimeout(resolve, 0));
                    const snapshot = scenario.snapshot;
                    const player = snapshot.player;
                    const context = prepareContinuationEnvironment(
                        snapshot,
                        (seed + replicate) >>> 0,
                        {
                            profile: opponent,
                            engine: "heuristic",
                        },
                    );
                    context.strategyWeights[player] = { ...weights };
                    context.state.strategyWeights = context.strategyWeights;
                    context.state.engines = { ...context.state.engines!, [player]: request.engine };
                    configurePlayerSearch(context.state, snapshot.options, player);
                    const before = structuredClone(context.state.statistics[player]);
                    resumeDecisionTurn(context, snapshot);
                    continueMatch(context, snapshot.options);
                    const { state } = context;
                    const turns = state.turn - snapshot.turn;
                    const score = addTrainingOutcome(
                        totals,
                        state.winner,
                        turns,
                        state.statistics[player],
                        player,
                        support,
                        before,
                    );
                    addTrainingOutcome(
                        matchups.get(opponent)!,
                        state.winner,
                        turns,
                        state.statistics[player],
                        player,
                        support,
                        before,
                    );
                    pairedScores.set(`${opponent}:${seed}:${index}:${replicate}`, score);
                }
            }
        }
    }
    return {
        metrics: {
            ...createMetrics(totals),
            elapsedMs: performance.now() - startedAt,
            matchups: Object.fromEntries(
                [...matchups].map(([profile, totals]) => [profile, createMetrics(totals)]),
            ),
        },
        pairedScores,
    };
}

export async function trainOnScenarios(
    request: ScenarioTrainingRequest,
): Promise<ScenarioTrainingReport> {
    if (request.scenarios.length < 1 || request.scenarios.length > 20) {
        throw new RangeError("Choisissez entre 1 et 20 scénarios.");
    }
    if (!["heuristic", "minimax", "hybrid", "mcts"].includes(request.engine)) {
        throw new RangeError("Moteur d’entraînement invalide.");
    }
    if (
        ![request.trainingSeedCount, request.selectionSeedCount, request.validationSeedCount].every(
            (count) => Number.isInteger(count) && count >= 1 && count <= 100,
        ) ||
        !Number.isInteger(request.maxTurns) ||
        request.maxTurns < 1 ||
        request.maxTurns > 1000 ||
        !Number.isInteger(request.generations) ||
        request.generations < 0 ||
        !Number.isInteger(request.populationSize) ||
        request.populationSize < 1 ||
        (request.generations + 1) * request.populationSize > 64
    ) {
        throw new RangeError("Budget d’entraînement invalide.");
    }
    const first = request.scenarios[0]!.snapshot;
    const profile = first.state.profiles[first.player];
    const fingerprint = canonicalJson(createTrainingFingerprint(first.configuration, first.board));
    const signatures = new Set<string>();
    for (const { snapshot } of request.scenarios) {
        restoreDecisionPosition(snapshot);
        const signature = getDecisionScenarioSignature(snapshot);
        if (signatures.has(signature)) throw new Error("Les scénarios identiques sont interdits.");
        signatures.add(signature);
        if (
            snapshot.state.profiles[snapshot.player] !== profile ||
            canonicalJson(createTrainingFingerprint(snapshot.configuration, snapshot.board)) !==
                fingerprint
        ) {
            throw new Error(
                "Les scénarios doivent partager le profil, la configuration et le plateau.",
            );
        }
    }
    const partitions = createTrainingSeedPartitions(
        request.seed,
        request.trainingSeedCount,
        request.validationSeedCount,
        request.selectionSeedCount,
    );
    const sourceSeeds = new Set(request.scenarios.map(({ snapshot }) => snapshot.seed));
    if (
        partitions.validationSeeds.some(
            (seed) => sourceSeeds.has(seed) || sourceSeeds.has((seed + 1) >>> 0),
        )
    ) {
        throw new Error(
            "Une seed de validation reproduit un match source ; choisissez une autre seed.",
        );
    }
    const report = await trainBotStrategies({
        seed: request.seed,
        maxTurns: request.maxTurns,
        trainingSeedCount: request.trainingSeedCount,
        selectionSeedCount: request.selectionSeedCount,
        validationSeedCount: request.validationSeedCount,
        generations: request.generations,
        populationSize: request.populationSize,
        profiles: [profile],
        groups: request.groups,
        configuration: first.configuration,
        board: first.board,
        scenarioEvaluator: (evaluatedProfile, weights, seeds) =>
            evaluateScenarios(request, evaluatedProfile, weights, seeds),
    });
    return {
        ...report,
        scenarioTraining: {
            scenarios: request.scenarios,
            engine: request.engine,
            note: "Entraînement et sélection sur les mêmes positions avec seeds distinctes ; validation sur de nouvelles parties heuristiques. Tester séparément la non-régression sur des scénarios et seeds indépendants.",
        },
    };
}
