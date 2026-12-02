import type { BoardDefinition } from "../../game/boards";
import {
    BOT_PROFILES,
    type BotProfile,
    DEFAULT_BOT_STRATEGY_WEIGHTS,
} from "../../game/botStrategy";
import type { BotEngineType } from "../../game/botConfiguration";
import type { StrategicEvaluationConfiguration, StrategicEvaluationWeights } from "../../game/ai";
import {
    DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
    STRATEGIC_EVALUATION_COMPONENTS,
} from "../../game/ai";
import type { GameConfiguration } from "../../game/gameConfiguration";
import { createSeededRandom } from "../../game/random";
import type { SimulationOptions } from "../types";
import { runSimulations } from "../simulator";
import { BOT_ENGINE_TYPES } from "../engines";
import { createTrainingSeedPartitions } from "./seeds";
import type { TrainingSimulationRunner } from "./metrics";
import {
    createEvaluationInitialPopulation,
    crossoverEvaluationWeights,
    equalEvaluationWeights,
    mutateEvaluationWeights,
} from "./evaluationWeightSearch";

const REFERENCE_ENGINES: readonly BotEngineType[] = BOT_ENGINE_TYPES;
const REFERENCE_PROFILES: readonly BotProfile[] = ["balanced", "offensive", "defensive", "tracker"];

export interface EvaluationTrainingOptions {
    seed: number;
    maxTurns: number;
    trainingSeedCount: number;
    selectionSeedCount: number;
    validationSeedCount: number;
    testSeedCount: number;
    generations: number;
    populationSize: number;
    profile?: BotProfile;
    opponents?: readonly BotProfile[];
    engines?: readonly BotEngineType[];
    simulationRunner?: TrainingSimulationRunner;
}

interface EvaluationMatchupMetrics {
    matches: number;
    score: number;
    wins: number;
    draws: number;
    losses: number;
}

export interface EvaluationCandidateMetrics {
    weights: StrategicEvaluationWeights;
    score: number;
    fitness: number;
    matches: number;
    averageTurns: number;
    winRate: number;
    confidenceInterval: { lower: number; upper: number };
    matchups: Record<string, EvaluationMatchupMetrics>;
}

export interface EvaluationCandidateResult {
    origin: "reference" | "mutation" | "crossover";
    weights: StrategicEvaluationWeights;
    metrics: EvaluationCandidateMetrics;
}

export interface EvaluationTrainingReport {
    id: string;
    createdAt: string;
    seed: number;
    profile: BotProfile;
    trainingSeeds: number[];
    selectionSeeds: number[];
    validationSeeds: number[];
    testSeeds: number[];
    generations: Array<{
        generation: number;
        candidates: EvaluationCandidateResult[];
    }>;
    referenceValidation: EvaluationCandidateMetrics;
    candidateValidation: EvaluationCandidateMetrics;
    referenceTest: EvaluationCandidateMetrics;
    candidateTest: EvaluationCandidateMetrics;
    candidateVsReference: {
        matches: number;
        mean: number;
        confidenceInterval: { lower: number; upper: number };
    };
    testImproved: boolean;
    promotedWeights: StrategicEvaluationWeights;
    promotedConfiguration: StrategicEvaluationConfiguration;
    elapsedMs: number;
}

function configurationFor(weights: StrategicEvaluationWeights): StrategicEvaluationConfiguration {
    return {
        mode: "decomposed",
        weights: { ...weights },
        enabledComponents: [...STRATEGIC_EVALUATION_COMPONENTS],
    };
}

function disjointTestSeeds(seed: number, count: number, excluded: readonly number[]): number[] {
    const random = createSeededRandom(seed ^ 0x7f4a7c15);
    const used = new Set(excluded);
    const result: number[] = [];
    while (result.length < count) {
        const candidate = Math.floor(random() * 0x1_0000_0000);
        if (used.has(candidate)) continue;
        used.add(candidate);
        result.push(candidate);
    }
    return result;
}

function wilson(wins: number, matches: number): { lower: number; upper: number } {
    if (matches === 0) return { lower: 0, upper: 1 };
    const z = 1.96;
    const rate = wins / matches;
    const denominator = 1 + (z * z) / matches;
    const center = (rate + (z * z) / (2 * matches)) / denominator;
    const margin =
        (z * Math.sqrt((rate * (1 - rate)) / matches + (z * z) / (4 * matches * matches))) /
        denominator;
    return { lower: Math.max(0, center - margin), upper: Math.min(1, center + margin) };
}

async function evaluateEvaluationWeights(
    profile: BotProfile,
    weights: StrategicEvaluationWeights,
    seeds: readonly number[],
    options: EvaluationTrainingOptions,
    configuration: GameConfiguration,
    board: BoardDefinition,
    historical = false,
): Promise<{ metrics: EvaluationCandidateMetrics; pairedScores: ReadonlyMap<string, number> }> {
    const opponents = options.opponents ?? REFERENCE_PROFILES.filter((value) => value !== profile);
    const engines = options.engines ?? REFERENCE_ENGINES;
    const runner: TrainingSimulationRunner =
        options.simulationRunner ?? (async (...args) => runSimulations(...args));
    let matches = 0;
    let wins = 0;
    let draws = 0;
    let turns = 0;
    const matchupTotals = new Map<string, EvaluationMatchupMetrics>();
    const pairedScores = new Map<string, number>();
    for (const opponent of opponents) {
        for (const opponentEngine of engines) {
            const key = `${opponentEngine}:${opponent}`;
            const matchup = matchupTotals.get(key) ?? {
                matches: 0,
                score: 0,
                wins: 0,
                draws: 0,
                losses: 0,
            };
            for (const seed of seeds) {
                const simulation = await runner(
                    {
                        games: 2,
                        seed,
                        maxTurns: options.maxTurns,
                        profile1: profile,
                        profile2: opponent,
                        engine1: "minimax",
                        engine2: opponentEngine,
                        expectiminimaxMaxDepth: 2,
                        expectiminimaxBranchWidth: 5,
                        expectiminimaxNodeBudget: 250,
                        strategicTimeBudgetMs: 1000,
                        adaptiveSearchEnabled: false,
                        searchOptimizationMode: "diversification",
                        playerOptions: {
                            1: {
                                evaluationConfiguration: historical
                                    ? {
                                          ...configurationFor(weights),
                                          mode: "historical",
                                      }
                                    : configurationFor(weights),
                            },
                        },
                        strategyWeights: {
                            [profile]: { ...DEFAULT_BOT_STRATEGY_WEIGHTS },
                        },
                    } as SimulationOptions,
                    configuration,
                    board,
                );
                for (const [index, match] of simulation.matches.entries()) {
                    const outcome = match.winner === null ? 0.5 : match.winner === 1 ? 1 : 0;
                    matches++;
                    turns += match.turns;
                    matchup.matches++;
                    matchup.score += outcome;
                    pairedScores.set(`${key}:${seed}:${index}`, outcome);
                    if (outcome === 1) {
                        wins++;
                        matchup.wins++;
                    } else if (outcome === 0.5) {
                        draws++;
                        matchup.draws++;
                    } else {
                        matchup.losses++;
                    }
                }
            }
            matchupTotals.set(key, matchup);
        }
    }
    const totalPoints = wins + draws * 0.5;
    const matchupScores = [...matchupTotals.values()].map(
        (matchup) => matchup.score / Math.max(1, matchup.matches),
    );
    const robustness =
        matchupScores.length > 1 ? Math.max(...matchupScores) - Math.min(...matchupScores) : 0;
    const score = matches === 0 ? 0 : totalPoints / matches;
    return {
        metrics: {
            weights: { ...weights },
            score,
            fitness: score - robustness * 0.1,
            matches,
            averageTurns: matches === 0 ? 0 : turns / matches,
            winRate: matches === 0 ? 0 : wins / matches,
            confidenceInterval: wilson(wins, matches),
            matchups: Object.fromEntries(matchupTotals),
        },
        pairedScores,
    };
}

export async function trainEvaluationWeights(
    options: EvaluationTrainingOptions,
    configuration: GameConfiguration,
    board: BoardDefinition,
): Promise<EvaluationTrainingReport> {
    const startedAt = performance.now();
    if (
        !Number.isInteger(options.populationSize) ||
        options.populationSize < 1 ||
        !Number.isInteger(options.generations) ||
        options.generations < 0
    ) {
        throw new RangeError("La population et le nombre de générations doivent être valides.");
    }
    const profile = options.profile ?? "balanced";
    if (!BOT_PROFILES.includes(profile)) throw new RangeError("Profil d’entraînement invalide.");
    const partitions = createTrainingSeedPartitions(
        options.seed,
        options.trainingSeedCount,
        options.validationSeedCount,
        options.selectionSeedCount,
    );
    const testSeeds = disjointTestSeeds(options.seed, options.testSeedCount, [
        ...partitions.trainingSeeds,
        ...partitions.selectionSeeds,
        ...partitions.validationSeeds,
    ]);
    const random = createSeededRandom(options.seed ^ 0x51ed270b);
    const generations: EvaluationTrainingReport["generations"] = [];
    const reference = { ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS };
    let population = createEvaluationInitialPopulation(options.populationSize, random);
    let best = reference;
    let bestMetrics = await evaluateEvaluationWeights(
        profile,
        best,
        partitions.trainingSeeds,
        options,
        configuration,
        board,
    );
    const evaluationCache = new Map<
        string,
        Awaited<ReturnType<typeof evaluateEvaluationWeights>>
    >();
    for (let generation = 0; generation <= options.generations; generation++) {
        const candidates: EvaluationCandidateResult[] = [];
        for (const weights of population) {
            const key = JSON.stringify(weights);
            let result = evaluationCache.get(key);
            if (!result) {
                result = await evaluateEvaluationWeights(
                    profile,
                    weights,
                    partitions.trainingSeeds,
                    options,
                    configuration,
                    board,
                );
                evaluationCache.set(key, result);
            }
            candidates.push({
                origin:
                    generation === 0 && equalEvaluationWeights(weights, reference)
                        ? "reference"
                        : "mutation",
                weights,
                metrics: result.metrics,
            });
        }
        candidates.sort((first, second) => second.metrics.fitness - first.metrics.fitness);
        generations.push({ generation, candidates });
        const generationBest = candidates[0];
        if (generationBest && generationBest.metrics.fitness >= bestMetrics.metrics.fitness) {
            best = generationBest.weights;
            bestMetrics = {
                metrics: generationBest.metrics,
                pairedScores: new Map(),
            };
        }
        const parents = candidates.slice(0, 2).map(({ weights }) => weights);
        if (generation === options.generations) break;
        population = Array.from({ length: options.populationSize }, (_, index) => {
            if (index === 0) return { ...parents[0]! };
            if (index % 3 === 0 && parents.length === 2) {
                return crossoverEvaluationWeights(parents[0], parents[1], random);
            }
            return mutateEvaluationWeights(
                parents[index % parents.length] ?? reference,
                random,
                generation,
            );
        });
    }

    const referenceSelection = await evaluateEvaluationWeights(
        profile,
        reference,
        partitions.selectionSeeds,
        options,
        configuration,
        board,
        true,
    );
    const candidateSelection = await evaluateEvaluationWeights(
        profile,
        best,
        partitions.selectionSeeds,
        options,
        configuration,
        board,
    );
    const selected =
        candidateSelection.metrics.fitness >= referenceSelection.metrics.fitness ? best : reference;
    const referenceValidation = await evaluateEvaluationWeights(
        profile,
        reference,
        partitions.validationSeeds,
        options,
        configuration,
        board,
        true,
    );
    const candidateValidation = await evaluateEvaluationWeights(
        profile,
        selected,
        partitions.validationSeeds,
        options,
        configuration,
        board,
    );
    const referenceTest = await evaluateEvaluationWeights(
        profile,
        reference,
        testSeeds,
        options,
        configuration,
        board,
        true,
    );
    const candidateTest = await evaluateEvaluationWeights(
        profile,
        selected,
        testSeeds,
        options,
        configuration,
        board,
    );
    const candidateVsReference = pairedDifference(
        candidateTest.pairedScores,
        referenceTest.pairedScores,
    );
    const testImproved =
        candidateVsReference.mean > 0 && candidateVsReference.confidenceInterval.lower > 0;
    return {
        id: `evaluation-${options.seed}-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
        seed: options.seed,
        profile,
        trainingSeeds: partitions.trainingSeeds,
        selectionSeeds: partitions.selectionSeeds,
        validationSeeds: partitions.validationSeeds,
        testSeeds,
        generations,
        referenceValidation: referenceValidation.metrics,
        candidateValidation: candidateValidation.metrics,
        referenceTest: referenceTest.metrics,
        candidateTest: candidateTest.metrics,
        candidateVsReference,
        testImproved,
        promotedWeights: testImproved ? selected : reference,
        promotedConfiguration: testImproved
            ? configurationFor(selected)
            : {
                  ...configurationFor(reference),
                  mode: "historical",
              },
        elapsedMs: performance.now() - startedAt,
    };
}

function pairedDifference(
    candidate: ReadonlyMap<string, number>,
    reference: ReadonlyMap<string, number>,
): EvaluationTrainingReport["candidateVsReference"] {
    const differences = [...candidate].flatMap(([key, score]) => {
        const referenceScore = reference.get(key);
        return referenceScore === undefined ? [] : [score - referenceScore];
    });
    if (differences.length === 0) {
        return { matches: 0, mean: 0, confidenceInterval: { lower: 0, upper: 0 } };
    }
    const mean = differences.reduce((total, value) => total + value, 0) / differences.length;
    if (differences.length === 1) {
        return { matches: 1, mean, confidenceInterval: { lower: -1, upper: 1 } };
    }
    const variance =
        differences.reduce((total, value) => total + (value - mean) ** 2, 0) /
        (differences.length - 1);
    const margin = 1.96 * Math.sqrt(variance / differences.length);
    return {
        matches: differences.length,
        mean,
        confidenceInterval: { lower: mean - margin, upper: mean + margin },
    };
}
