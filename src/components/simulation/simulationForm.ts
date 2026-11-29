import type { BotProfile } from "../../game/botStrategy";
import { SIMULATION_DEFAULTS } from "../../data/configuration";
import type { SimulationOptions } from "../../simulation/types";
import type { BotEngineType } from "../../simulation/types";
import { createAITournamentPairs, createCrossProfilePairs } from "../../simulation/workerPool";
import { isIntegerInRange } from "../../utils/guards";

export interface SimulationFormValues {
    readonly profile1: BotProfile;
    readonly profile2: BotProfile;
    readonly crossProfileMode: boolean;
    readonly gameCount: string;
    readonly repetitionCount: string;
    readonly seed: string;
    readonly maxTurns: string;
    readonly debug: boolean;
    readonly recordDecisionTraces: boolean;
    readonly lightweight: boolean;
    readonly expectiminimax: boolean;
    readonly expectiminimaxMaxDepth: string;
    readonly expectiminimaxBranchWidth: string;
    readonly expectiminimaxNodeBudget: string;
    readonly strategicTimeBudgetMs: string;
    readonly adaptiveSearchEnabled: boolean;
    readonly maxAdaptiveNodeBudget: string;
    readonly reservedCriticalNodes: string;
    readonly simulationMode: "classic" | "engineTournament" | "engineProfileTournament";
    readonly engine1: BotEngineType;
    readonly engine2: BotEngineType;
}

export type SimulationFormChange = <Key extends keyof SimulationFormValues>(
    key: Key,
    value: SimulationFormValues[Key],
) => void;

export type SimulationOptionsResult =
    { readonly options: SimulationOptions } | { readonly error: string };

export function createInitialFormValues(): SimulationFormValues {
    return {
        profile1: SIMULATION_DEFAULTS.profile1,
        profile2: SIMULATION_DEFAULTS.profile2,
        crossProfileMode: SIMULATION_DEFAULTS.crossProfileMode,
        gameCount: String(SIMULATION_DEFAULTS.gameCount),
        repetitionCount: String(SIMULATION_DEFAULTS.repetitionCount),
        seed: String(SIMULATION_DEFAULTS.seed ?? (Date.now() >>> 0)),
        maxTurns: String(SIMULATION_DEFAULTS.maxTurns),
        debug: SIMULATION_DEFAULTS.debug,
        recordDecisionTraces: SIMULATION_DEFAULTS.recordDecisionTraces,
        lightweight: SIMULATION_DEFAULTS.lightweight ?? false,
        expectiminimax: SIMULATION_DEFAULTS.expectiminimax,
        expectiminimaxMaxDepth: String(SIMULATION_DEFAULTS.expectiminimaxMaxDepth),
        expectiminimaxBranchWidth: String(SIMULATION_DEFAULTS.expectiminimaxBranchWidth),
        expectiminimaxNodeBudget: String(SIMULATION_DEFAULTS.expectiminimaxNodeBudget),
        strategicTimeBudgetMs: String(SIMULATION_DEFAULTS.strategicTimeBudgetMs ?? 250),
        adaptiveSearchEnabled: SIMULATION_DEFAULTS.adaptiveSearchEnabled ?? true,
        maxAdaptiveNodeBudget: String(SIMULATION_DEFAULTS.maxAdaptiveNodeBudget ?? 1000),
        reservedCriticalNodes: String(SIMULATION_DEFAULTS.reservedCriticalNodes ?? 500),
        simulationMode: SIMULATION_DEFAULTS.simulationMode,
        engine1: SIMULATION_DEFAULTS.engine1,
        engine2: SIMULATION_DEFAULTS.engine2,
    };
}

export function getFormValuesFromOptions(options: SimulationOptions): SimulationFormValues {
    const pairCount = options.profilePairs?.length;
    const tournamentPairCount =
        (options.enginePairs?.length ?? 1) * (pairCount ?? 1);
    const gameCount = options.engineTournament
        ? options.games / tournamentPairCount
        : options.games;
    return {
        profile1: options.profile1,
        profile2: options.profile2,
        crossProfileMode: pairCount !== undefined,
        gameCount: String(gameCount),
        repetitionCount: String(
            options.engineTournament
                ? gameCount
                : pairCount === undefined
                  ? gameCount
                  : options.games / pairCount,
        ),
        seed: String(options.seed),
        maxTurns: String(options.maxTurns),
        debug: options.debug ?? false,
        recordDecisionTraces: options.recordDecisionTraces ?? false,
        lightweight: options.lightweight ?? false,
        expectiminimax: options.expectiminimax ?? true,
        expectiminimaxMaxDepth: String(options.expectiminimaxMaxDepth ?? 2),
        expectiminimaxBranchWidth: String(options.expectiminimaxBranchWidth ?? 5),
        expectiminimaxNodeBudget: String(options.expectiminimaxNodeBudget ?? 250),
        strategicTimeBudgetMs: String(options.strategicTimeBudgetMs ?? 250),
        adaptiveSearchEnabled: options.adaptiveSearchEnabled ?? true,
        maxAdaptiveNodeBudget: String(options.maxAdaptiveNodeBudget ?? 1000),
        reservedCriticalNodes: String(options.reservedCriticalNodes ?? 500),
        simulationMode: options.engineTournament
            ? (options.tournamentProfiles ? "engineProfileTournament" : "engineTournament")
            : "classic",
        engine1: options.engine1 ?? "heuristic",
        engine2: options.engine2 ?? "heuristic",
    };
}

export function buildSimulationOptions(values: SimulationFormValues): SimulationOptionsResult {
    const { crossProfileMode } = values;
    const count = Number(crossProfileMode ? values.repetitionCount : values.gameCount);
    const seed = Number(values.seed);
    const maxTurns = Number(values.maxTurns);
    if (!isIntegerInRange(count, 1, 1000)) {
        return {
            error: `Choisissez entre 1 et 1 000 ${crossProfileMode ? "répétitions" : "matchs"}.`,
        };
    }
    if (!isIntegerInRange(seed, 0, 0xffff_ffff)) {
        return { error: "La seed doit être un entier entre 0 et 4 294 967 295." };
    }
    if (!isIntegerInRange(maxTurns, 1, 1000)) {
        return { error: "La limite doit être comprise entre 1 et 1 000 tours." };
    }
    const expectiminimaxMaxDepth = Number(values.expectiminimaxMaxDepth);
    const expectiminimaxBranchWidth = Number(values.expectiminimaxBranchWidth);
    const expectiminimaxNodeBudget = Number(values.expectiminimaxNodeBudget);
    const strategicTimeBudgetMs = Number(values.strategicTimeBudgetMs);
    const maxAdaptiveNodeBudget = Number(values.maxAdaptiveNodeBudget);
    const reservedCriticalNodes = Number(values.reservedCriticalNodes);
    if (!isIntegerInRange(expectiminimaxMaxDepth, 1, 10)) {
        return { error: "La profondeur doit être comprise entre 1 et 10 tours." };
    }
    if (!isIntegerInRange(expectiminimaxBranchWidth, 1, 50)) {
        return { error: "La largeur des branches doit être comprise entre 1 et 50." };
    }
    if (!isIntegerInRange(expectiminimaxNodeBudget, 1, 100000)) {
        return { error: "Le budget doit être compris entre 1 et 100 000 nœuds." };
    }
    if (!isIntegerInRange(strategicTimeBudgetMs, 1, 60_000)) {
        return { error: "Le budget temporel doit être compris entre 1 et 60 000 ms." };
    }
    if (!isIntegerInRange(maxAdaptiveNodeBudget, 1, 100000)) {
        return { error: "Le plafond adaptatif doit être compris entre 1 et 100 000 nœuds." };
    }
    if (!isIntegerInRange(reservedCriticalNodes, 0, 100000)) {
        return { error: "La réserve critique doit être comprise entre 0 et 100 000 nœuds." };
    }

    const profilePairs =
        values.simulationMode === "engineProfileTournament"
            ? createCrossProfilePairs()
            : values.simulationMode === "classic" && crossProfileMode
              ? createCrossProfilePairs()
              : undefined;
    const enginePairs =
        values.simulationMode === "classic" ? undefined : createAITournamentPairs();
    const profilePairCount = profilePairs?.length ?? 1;
    const enginePairCount = enginePairs?.length ?? 1;
    return {
        options: {
            games: count * profilePairCount * enginePairCount,
            seed,
            maxTurns,
            profile1: values.profile1,
            profile2: values.profile2,
            ...(profilePairs === undefined ? {} : { profilePairs }),
            ...(enginePairs === undefined ? {} : { enginePairs }),
            engineTournament: values.simulationMode !== "classic",
            engine1: values.engine1,
            engine2: values.engine2,
            debug: values.debug,
            recordDecisionTraces: values.recordDecisionTraces,
            lightweight: values.lightweight,
            expectiminimax: values.expectiminimax,
            expectiminimaxMaxDepth,
            expectiminimaxBranchWidth,
            expectiminimaxNodeBudget,
            strategicTimeBudgetMs,
            adaptiveSearchEnabled: values.adaptiveSearchEnabled,
            maxAdaptiveNodeBudget,
            reservedCriticalNodes,
        },
    };
}
