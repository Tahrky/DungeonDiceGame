import { parseDeck } from "../../game/decks";
import { SIMULATION_CLI_DEFAULTS, SIMULATION_DEFAULTS } from "../../data/configuration";
import type { GameConfiguration } from "../../game/gameConfiguration";
import type { BotEngineType } from "../../game/botConfiguration";
import {
    BOT_PROFILES,
    type BotProfile,
    type BotStrategyWeightMap,
    type SimulationOptions,
} from "../types";
import { ALL_WEIGHT_GROUPS, type BotWeightGroup, type TrainingMode } from "../training/versioning";
import { SEARCH_OPTIMIZATION_MODES, type SearchOptimizationMode } from "../searchOptimizations";
import {
    DEFAULT_STRATEGIC_CONTEXT_FEATURES,
    DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
    STRATEGIC_EVALUATION_COMPONENTS,
} from "../../game/ai";

const SIMULATION_OPTIONS = new Set([
    "--games",
    "--workers",
    "--seed",
    "--max-turns",
    "--profile1",
    "--profile2",
    "--deck1",
    "--deck2",
    "--config",
    "--output",
    "--strategy-weights",
    "--record-decisions",
    "--decision-trace-level",
    "--measure-turns",
    "--lightweight",
    "--aggregate",
    "--complete-attack-phases",
    "--broader-attack-candidates",
    "--movement-attack-combos",
    "--summon-placement-pairs",
    "--next-turn-dice-expectation",
    "--allow-incompatible-transfer",
    "--debug",
    "--engine1",
    "--engine2",
    "--engine-tournament",
    "--tournament-profiles",
    "--minimax-depth",
    "--minimax-nodes",
    "--strategic-time-budget",
    "--fixed-search",
    "--max-adaptive-nodes",
    "--critical-reserve",
    "--no-quiescence",
    "--quiescence-depth",
    "--quiescence-nodes",
    "--hybrid-depth",
    "--mcts-iterations",
    "--mcts-time-budget",
    "--mcts-tree-nodes",
    "--mcts-selection-policy",
    "--mcts-cpuct",
    "--no-mcts-heuristic-priors",
    "--mcts-rollout-policy",
    "--mcts-rollout-turns",
    "--mcts-rollout-actions",
    "--mcts-rollout-epsilon",
    "--mcts-rollout-temperature",
    "--mcts-reward-mode",
    "--mcts-reward-scale",
    "--mcts-pw-k",
    "--mcts-pw-alpha",
    "--mcts-pw-width",
    "--no-mcts-progressive-widening",
    "--experimental-route-progress",
    "--anti-stagnation",
    "--anti-stagnation-threshold",
    "--anti-stagnation-intensity",
    "--search-mode",
    "--cross-profile",
    "--train-bots",
    "--train-evaluation",
    "--test-seeds",
    "--evaluation-opponents",
    "--evaluation-engines",
    "--experimental-evaluation",
    "--experimental-evaluation-player",
    "--opponent-model",
    "--evaluation-features-off",
    "--context-cache",
    "--training-profiles",
    "--training-seeds",
    "--validation-seeds",
    "--generations",
    "--population",
]);

const OPTIONAL_SIMULATION_FLAGS = [
    ["--complete-attack-phases", "completeAttackPhases"],
    ["--broader-attack-candidates", "broaderAttackCandidates"],
    ["--movement-attack-combos", "movementAttackCombos"],
    ["--summon-placement-pairs", "summonPlacementPairs"],
    ["--next-turn-dice-expectation", "nextTurnDiceExpectation"],
] as const satisfies readonly (readonly [string, keyof SimulationOptions])[];

function findOptionIndex(args: string[], name: string): number {
    return args.findIndex((argument) => argument === name || argument.startsWith(`${name}=`));
}

export function readOption(args: string[], name: string, fallback: string): string {
    const index = findOptionIndex(args, name);
    if (index < 0) return fallback;
    const argument = args[index]!;
    if (argument.startsWith(`${name}=`)) return argument.slice(name.length + 1);
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Valeur manquante pour ${name}.`);
    return value;
}

export function getOptionalValue(args: string[], name: string): string | undefined {
    if (findOptionIndex(args, name) < 0) return undefined;
    const value = readOption(args, name, "");
    if (value.length === 0) throw new Error(`Valeur manquante pour ${name}.`);
    return value;
}

export function readIntegerOption(
    args: string[],
    name: string,
    fallback: number,
    min: number,
    max: number,
): number {
    const parsed = Number(readOption(args, name, String(fallback)));
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        throw new Error(`${name} doit être un entier compris entre ${min} et ${max}.`);
    }
    return parsed;
}

function parseDistinctList<T extends string>(
    value: string,
    allowed: readonly T[],
    errorMessage: string,
): T[] {
    const items = value.split(",").map((item) => item.trim());
    if (
        items.some((item) => !allowed.includes(item as T)) ||
        new Set(items).size !== items.length
    ) {
        throw new Error(errorMessage);
    }
    return items as T[];
}

export function parseProfileList(value: string): BotProfile[] {
    return parseDistinctList(
        value,
        BOT_PROFILES,
        `--training-profiles doit contenir des profils distincts : ${BOT_PROFILES.join(", ")}.`,
    );
}

export function parseWeightGroups(value: string): BotWeightGroup[] {
    return parseDistinctList(
        value,
        ALL_WEIGHT_GROUPS,
        `--training-groups doit être une liste distincte de : ${ALL_WEIGHT_GROUPS.join(", ")}.`,
    );
}

export function parseTrainingMode(value: string): TrainingMode {
    if (value === "default" || value === "warmStart" || value === "hybrid") return value;
    throw new Error("--training-mode doit être default, warmStart ou hybrid.");
}

function readProfile(args: string[], name: string): BotProfile {
    const value = readOption(args, name, SIMULATION_CLI_DEFAULTS.profile);
    if (BOT_PROFILES.includes(value as BotProfile)) return value as BotProfile;
    throw new Error(`${name} doit être l'un de : ${BOT_PROFILES.join(", ")}.`);
}

function readEngine(args: string[], name: string): BotEngineType {
    const value = readOption(args, name, "heuristic");
    if (value === "heuristic" || value === "minimax" || value === "hybrid" || value === "mcts")
        return value;
    throw new Error(`${name} doit être heuristic, minimax, hybrid ou mcts.`);
}

function readOptionalDeck(args: string[], name: string, deckSize: number): string[] | undefined {
    const value = getOptionalValue(args, name);
    if (value === undefined) return undefined;
    const deck = parseDeck(
        value.split(",").map((id) => id.trim()),
        deckSize,
    );
    if (!deck) {
        throw new Error(`${name} doit contenir ${deckSize} ids de monstres valides et distincts.`);
    }
    return deck;
}

export function parseSimulationArguments(
    args: string[],
    configuration: GameConfiguration,
    configurationFile?: string,
    strategyWeights?: BotStrategyWeightMap,
): { options: SimulationOptions; output?: string } {
    for (const argument of args.filter((value) => value.startsWith("--"))) {
        const name = argument.split("=")[0]!;
        if (!SIMULATION_OPTIONS.has(name)) throw new Error(`Option inconnue : ${name}.`);
    }

    const profile1 = readProfile(args, "--profile1");
    const profile2 = readProfile(args, "--profile2");
    const engine1 = readEngine(args, "--engine1");
    const engine2 = readEngine(args, "--engine2");
    const minimaxDepth = args.includes("--minimax-depth")
        ? readIntegerOption(args, "--minimax-depth", 2, 1, 10)
        : undefined;
    const minimaxNodes = args.includes("--minimax-nodes")
        ? readIntegerOption(args, "--minimax-nodes", 250, 1, 100000)
        : undefined;
    const strategicTimeBudgetMs = args.includes("--strategic-time-budget")
        ? readIntegerOption(args, "--strategic-time-budget", 250, 1, 60_000)
        : undefined;
    const mctsMaxIterations = args.includes("--mcts-iterations")
        ? readIntegerOption(args, "--mcts-iterations", 100, 0, 100_000)
        : undefined;
    const mctsTimeBudgetMs = args.includes("--mcts-time-budget")
        ? readIntegerOption(args, "--mcts-time-budget", 0, 0, 60_000)
        : undefined;
    const mctsMaxTreeNodes = args.includes("--mcts-tree-nodes")
        ? readIntegerOption(args, "--mcts-tree-nodes", 2500, 1, 100_000)
        : undefined;
    const mctsSelectionPolicy = args.includes("--mcts-selection-policy")
        ? readOption(args, "--mcts-selection-policy", "uct")
        : undefined;
    if (
        mctsSelectionPolicy !== undefined &&
        mctsSelectionPolicy !== "uct" &&
        mctsSelectionPolicy !== "puct"
    ) {
        throw new Error("--mcts-selection-policy doit être uct ou puct.");
    }
    const mctsCPuct = args.includes("--mcts-cpuct")
        ? Number(readOption(args, "--mcts-cpuct", "1"))
        : undefined;
    if (mctsCPuct !== undefined && (!Number.isFinite(mctsCPuct) || mctsCPuct < 0)) {
        throw new Error("--mcts-cpuct doit être un nombre positif ou nul.");
    }
    const mctsRolloutPolicy = args.includes("--mcts-rollout-policy")
        ? readOption(args, "--mcts-rollout-policy", "heuristic")
        : undefined;
    if (
        mctsRolloutPolicy !== undefined &&
        !["random", "heuristic", "epsilonGreedy", "softmax"].includes(mctsRolloutPolicy)
    ) {
        throw new Error(
            "--mcts-rollout-policy doit être random, heuristic, epsilonGreedy ou softmax.",
        );
    }
    const mctsRolloutMaxTurns = args.includes("--mcts-rollout-turns")
        ? readIntegerOption(args, "--mcts-rollout-turns", 2, 1, 100)
        : undefined;
    const mctsRolloutMaxActions = args.includes("--mcts-rollout-actions")
        ? readIntegerOption(args, "--mcts-rollout-actions", 48, 1, 10_000)
        : undefined;
    const mctsRolloutEpsilon = args.includes("--mcts-rollout-epsilon")
        ? Number(readOption(args, "--mcts-rollout-epsilon", "0.1"))
        : undefined;
    if (
        mctsRolloutEpsilon !== undefined &&
        (!Number.isFinite(mctsRolloutEpsilon) ||
            mctsRolloutEpsilon < 0 ||
            mctsRolloutEpsilon > 1)
    ) {
        throw new Error("--mcts-rollout-epsilon doit être compris entre 0 et 1.");
    }
    const mctsRolloutTemperature = args.includes("--mcts-rollout-temperature")
        ? Number(readOption(args, "--mcts-rollout-temperature", "1"))
        : undefined;
    if (
        mctsRolloutTemperature !== undefined &&
        (!Number.isFinite(mctsRolloutTemperature) || mctsRolloutTemperature <= 0)
    ) {
        throw new Error("--mcts-rollout-temperature doit être supérieur à 0.");
    }
    const mctsRewardMode = args.includes("--mcts-reward-mode")
        ? readOption(args, "--mcts-reward-mode", "heuristic")
        : undefined;
    if (
        mctsRewardMode !== undefined &&
        mctsRewardMode !== "heuristic" &&
        mctsRewardMode !== "terminalOnly"
    ) {
        throw new Error("--mcts-reward-mode doit être heuristic ou terminalOnly.");
    }
    const mctsRewardScale = args.includes("--mcts-reward-scale")
        ? Number(readOption(args, "--mcts-reward-scale", "500"))
        : undefined;
    if (mctsRewardScale !== undefined && (!Number.isFinite(mctsRewardScale) || mctsRewardScale <= 0)) {
        throw new Error("--mcts-reward-scale doit être supérieur à 0.");
    }
    const progressiveWideningK = args.includes("--mcts-pw-k")
        ? Number(readOption(args, "--mcts-pw-k", "1.5"))
        : undefined;
    const progressiveWideningAlpha = args.includes("--mcts-pw-alpha")
        ? Number(readOption(args, "--mcts-pw-alpha", "0.5"))
        : undefined;
    if (
        (progressiveWideningK !== undefined &&
            (!Number.isFinite(progressiveWideningK) || progressiveWideningK < 0)) ||
        (progressiveWideningAlpha !== undefined &&
            (!Number.isFinite(progressiveWideningAlpha) ||
                progressiveWideningAlpha < 0 ||
                progressiveWideningAlpha > 1))
    ) {
        throw new Error("--mcts-pw-k doit être positif et --mcts-pw-alpha compris entre 0 et 1.");
    }
    const progressiveWideningInitialWidth = args.includes("--mcts-pw-width")
        ? readIntegerOption(args, "--mcts-pw-width", 2, 1, 10_000)
        : undefined;
    const antiStagnationThreshold = args.includes("--anti-stagnation-threshold")
        ? readIntegerOption(args, "--anti-stagnation-threshold", 3, 2, 4)
        : undefined;
    const antiStagnationIntensity = args.includes("--anti-stagnation-intensity")
        ? Number(readOption(args, "--anti-stagnation-intensity", "4"))
        : undefined;
    if (
        antiStagnationIntensity !== undefined &&
        (!Number.isFinite(antiStagnationIntensity) || antiStagnationIntensity < 0)
    ) {
        throw new Error("--anti-stagnation-intensity doit être positif ou nul.");
    }
    const maxAdaptiveNodeBudget = args.includes("--max-adaptive-nodes")
        ? readIntegerOption(args, "--max-adaptive-nodes", 500, 1, 100000)
        : undefined;
    const reservedCriticalNodes = args.includes("--critical-reserve")
        ? readIntegerOption(args, "--critical-reserve", 250, 0, 100000)
        : undefined;
    const quiescenceMaxDepth = args.includes("--quiescence-depth")
        ? readIntegerOption(args, "--quiescence-depth", 1, 1, 5)
        : undefined;
    const quiescenceNodeBudget = args.includes("--quiescence-nodes")
        ? readIntegerOption(args, "--quiescence-nodes", 40, 1, 10000)
        : undefined;
    const hybridDepth = args.includes("--hybrid-depth")
        ? readIntegerOption(args, "--hybrid-depth", 2, 1, 10)
        : undefined;
    const searchOptimizationModeValue = getOptionalValue(args, "--search-mode");
    if (
        searchOptimizationModeValue !== undefined &&
        !SEARCH_OPTIMIZATION_MODES.includes(searchOptimizationModeValue as SearchOptimizationMode)
    ) {
        throw new Error(
            `--search-mode doit être l'un de : ${SEARCH_OPTIMIZATION_MODES.join(", ")}.`,
        );
    }
    const tournamentProfilesValue = getOptionalValue(args, "--tournament-profiles");
    const tournamentProfiles =
        tournamentProfilesValue === "all"
            ? BOT_PROFILES
            : tournamentProfilesValue
              ? parseProfileList(tournamentProfilesValue)
              : undefined;
    const experimentalPlayer = args.includes("--experimental-evaluation-player")
        ? readIntegerOption(args, "--experimental-evaluation-player", 1, 1, 2)
        : undefined;
    const opponentModelValue = getOptionalValue(args, "--opponent-model");
    const decisionTraceLevel = getOptionalValue(args, "--decision-trace-level");
    if (
        decisionTraceLevel !== undefined &&
        !["none", "light", "detailed", "full"].includes(decisionTraceLevel)
    ) {
        throw new Error("--decision-trace-level doit être none, light, detailed ou full.");
    }
    if (
        opponentModelValue !== undefined &&
        opponentModelValue !== "adversarial" &&
        opponentModelValue !== "probabilistic" &&
        opponentModelValue !== "robust"
    ) {
        throw new Error("--opponent-model doit être adversarial, probabilistic ou robust.");
    }
    const experimentalEvaluation = {
        mode: "decomposed" as const,
        weights: { ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS },
        enabledComponents: [...STRATEGIC_EVALUATION_COMPONENTS],
        contextFeatures: { ...DEFAULT_STRATEGIC_CONTEXT_FEATURES },
        contextCacheMode: "off" as "off" | "on" | "verify",
    };
    const contextCacheMode = getOptionalValue(args, "--context-cache");
    if (
        contextCacheMode !== undefined &&
        contextCacheMode !== "off" &&
        contextCacheMode !== "on" &&
        contextCacheMode !== "verify"
    ) {
        throw new Error("--context-cache doit être off, on ou verify.");
    }
    experimentalEvaluation.contextCacheMode = (contextCacheMode ?? "off") as
        "off" | "on" | "verify";
    const disabledEvaluationFeatures =
        getOptionalValue(args, "--evaluation-features-off")
            ?.split(",")
            .map((value) => value.trim()) ?? [];
    for (const feature of disabledEvaluationFeatures) {
        if (!(feature in experimentalEvaluation.contextFeatures)) {
            throw new Error(`Composante contextuelle inconnue : ${feature}.`);
        }
        experimentalEvaluation.contextFeatures[
            feature as keyof typeof experimentalEvaluation.contextFeatures
        ] = false;
    }
    const options: SimulationOptions = {
        games: readIntegerOption(args, "--games", SIMULATION_CLI_DEFAULTS.games, 1, 10000),
        seed: readIntegerOption(
            args,
            "--seed",
            SIMULATION_DEFAULTS.seed ?? Date.now() >>> 0,
            0,
            0xffff_ffff,
        ),
        maxTurns: readIntegerOption(args, "--max-turns", SIMULATION_DEFAULTS.maxTurns, 1, 10000),
        profile1,
        profile2,
        engine1,
        engine2,
        expectiminimax:
            engine1 === "minimax" ||
            engine1 === "hybrid" ||
            engine2 === "minimax" ||
            engine2 === "hybrid",
        ...(minimaxDepth === undefined ? {} : { expectiminimaxMaxDepth: minimaxDepth }),
        ...(hybridDepth === undefined ? {} : { expectiminimaxMaxDepth: hybridDepth }),
        ...(searchOptimizationModeValue === undefined
            ? {}
            : {
                  searchOptimizationMode: searchOptimizationModeValue as SearchOptimizationMode,
              }),
        ...(minimaxNodes === undefined ? {} : { expectiminimaxNodeBudget: minimaxNodes }),
        ...(strategicTimeBudgetMs === undefined ? {} : { strategicTimeBudgetMs }),
        ...(mctsMaxIterations === undefined ? {} : { mctsMaxIterations }),
        ...(mctsTimeBudgetMs === undefined ? {} : { mctsTimeBudgetMs }),
        ...(mctsMaxTreeNodes === undefined ? {} : { mctsMaxTreeNodes }),
        ...(mctsSelectionPolicy === undefined
            ? {}
            : {
                  mctsSelectionPolicy:
                      mctsSelectionPolicy as SimulationOptions["mctsSelectionPolicy"],
              }),
        ...(mctsCPuct === undefined ? {} : { mctsCPuct }),
        ...(args.includes("--no-mcts-heuristic-priors")
            ? { mctsUseHeuristicPriors: false }
            : {}),
        ...(mctsRolloutPolicy === undefined
            ? {}
            : {
                  mctsRolloutPolicy:
                      mctsRolloutPolicy as SimulationOptions["mctsRolloutPolicy"],
              }),
        ...(mctsRolloutMaxTurns === undefined ? {} : { mctsRolloutMaxTurns }),
        ...(mctsRolloutMaxActions === undefined ? {} : { mctsRolloutMaxActions }),
        ...(mctsRolloutEpsilon === undefined ? {} : { mctsRolloutEpsilon }),
        ...(mctsRolloutTemperature === undefined ? {} : { mctsRolloutTemperature }),
        ...(mctsRewardMode === undefined
            ? {}
            : { mctsRewardMode: mctsRewardMode as SimulationOptions["mctsRewardMode"] }),
        ...(mctsRewardScale === undefined ? {} : { mctsRewardScale }),
        ...(progressiveWideningK === undefined ? {} : { progressiveWideningK }),
        ...(progressiveWideningAlpha === undefined ? {} : { progressiveWideningAlpha }),
        ...(progressiveWideningInitialWidth === undefined
            ? {}
            : { progressiveWideningInitialWidth }),
        ...(args.includes("--no-mcts-progressive-widening")
            ? { progressiveWideningEnabled: false }
            : {}),
        ...(args.includes("--experimental-route-progress")
            ? { experimentalRouteProgress: true }
            : {}),
        ...(args.includes("--anti-stagnation") ? { antiStagnationEnabled: true } : {}),
        ...(antiStagnationThreshold === undefined
            ? {}
            : { antiStagnationThreshold: antiStagnationThreshold as 2 | 3 | 4 }),
        ...(antiStagnationIntensity === undefined ? {} : { antiStagnationIntensity }),
        ...(args.includes("--fixed-search") ? { adaptiveSearchEnabled: false } : {}),
        ...(maxAdaptiveNodeBudget === undefined ? {} : { maxAdaptiveNodeBudget }),
        ...(reservedCriticalNodes === undefined ? {} : { reservedCriticalNodes }),
        ...(args.includes("--no-quiescence") ? { quiescenceEnabled: false } : {}),
        ...(quiescenceMaxDepth === undefined ? {} : { quiescenceMaxDepth }),
        ...(quiescenceNodeBudget === undefined ? {} : { quiescenceNodeBudget }),
        ...(tournamentProfiles === undefined ? {} : { tournamentProfiles }),
        debug: args.includes("--debug"),
        ...(args.includes("--experimental-evaluation") && experimentalPlayer === undefined
            ? {
                  evaluationConfiguration: experimentalEvaluation,
              }
            : {}),
        ...(experimentalPlayer === undefined
            ? {}
            : {
                  playerOptions: {
                      [experimentalPlayer]: {
                          evaluationConfiguration: experimentalEvaluation,
                      },
                  },
              }),
        ...(opponentModelValue === undefined
            ? {}
            : {
                  searchOptimizations: {
                      opponentModel: opponentModelValue as
                          "adversarial" | "probabilistic" | "robust",
                  },
              }),
        recordDecisionTraces: args.includes("--record-decisions"),
        ...(decisionTraceLevel === undefined
            ? {}
            : {
                  decisionTraceLevel: decisionTraceLevel as SimulationOptions["decisionTraceLevel"],
              }),
        measureTurnDurations: args.includes("--measure-turns"),
        lightweight: args.includes("--lightweight"),
        aggregate: args.includes("--aggregate"),
        ...Object.fromEntries(
            OPTIONAL_SIMULATION_FLAGS.filter(([flag]) => args.includes(flag)).map(([, key]) => [
                key,
                true,
            ]),
        ),
        strategyWeights,
        ...(configurationFile === undefined ? {} : { configurationFile }),
        deck1: readOptionalDeck(args, "--deck1", configuration.deckSize),
        deck2: readOptionalDeck(args, "--deck2", configuration.deckSize),
    };
    return { options, output: getOptionalValue(args, "--output") };
}
