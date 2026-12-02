import type { BotProfile } from "../../game/botStrategy";
import { SIMULATION_DEFAULTS } from "../../data/configuration";
import type { PlayerSimulationOptions, SimulationOptions } from "../../simulation/types";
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
    readonly decisionTraceLevel: "light" | "detailed" | "full";
    readonly lightweight: boolean;
    readonly expectiminimax: boolean;
    readonly expectiminimaxMaxDepth: string;
    readonly expectiminimaxBranchWidth: string;
    readonly expectiminimaxNodeBudget: string;
    readonly strategicTimeBudgetMs: string;
    readonly adaptiveSearchEnabled: boolean;
    readonly maxAdaptiveNodeBudget: string;
    readonly reservedCriticalNodes: string;
    readonly adaptiveSearchEnabled1: boolean;
    readonly expectiminimaxMaxDepth1: string;
    readonly expectiminimaxBranchWidth1: string;
    readonly expectiminimaxNodeBudget1: string;
    readonly strategicTimeBudgetMs1: string;
    readonly maxAdaptiveNodeBudget1: string;
    readonly reservedCriticalNodes1: string;
    readonly adaptiveSearchEnabled2: boolean;
    readonly expectiminimaxMaxDepth2: string;
    readonly expectiminimaxBranchWidth2: string;
    readonly expectiminimaxNodeBudget2: string;
    readonly strategicTimeBudgetMs2: string;
    readonly maxAdaptiveNodeBudget2: string;
    readonly reservedCriticalNodes2: string;
    mctsMaxIterations1: string;
    mctsTimeBudgetMs1: string;
    mctsMaxTreeNodes1: string;
    mctsSelectionPolicy1: "uct" | "puct";
    mctsCPuct1: string;
    mctsUseHeuristicPriors1: boolean;
    mctsRolloutPolicy1: "random" | "heuristic" | "epsilonGreedy" | "softmax";
    mctsRolloutMaxTurns1: string;
    mctsRolloutMaxActions1: string;
    mctsRolloutEpsilon1: string;
    mctsRolloutTemperature1: string;
    mctsRewardMode1: "heuristic" | "terminalOnly";
    mctsRewardScale1: string;
    progressiveWideningEnabled1: boolean;
    progressiveWideningK1: string;
    progressiveWideningAlpha1: string;
    progressiveWideningInitialWidth1: string;
    mctsMaxIterations2: string;
    mctsTimeBudgetMs2: string;
    mctsMaxTreeNodes2: string;
    mctsSelectionPolicy2: "uct" | "puct";
    mctsCPuct2: string;
    mctsUseHeuristicPriors2: boolean;
    mctsRolloutPolicy2: "random" | "heuristic" | "epsilonGreedy" | "softmax";
    mctsRolloutMaxTurns2: string;
    mctsRolloutMaxActions2: string;
    mctsRolloutEpsilon2: string;
    mctsRolloutTemperature2: string;
    mctsRewardMode2: "heuristic" | "terminalOnly";
    mctsRewardScale2: string;
    progressiveWideningEnabled2: boolean;
    progressiveWideningK2: string;
    progressiveWideningAlpha2: string;
    progressiveWideningInitialWidth2: string;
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

function parseSearchValues(
    depthValue: string,
    widthValue: string,
    nodeValue: string,
    timeValue: string,
    maxAdaptiveValue: string,
    reserveValue: string,
):
    | { error: string }
    | {
          expectiminimaxMaxDepth: number;
          expectiminimaxBranchWidth: number;
          expectiminimaxNodeBudget: number;
          strategicTimeBudgetMs: number;
          maxAdaptiveNodeBudget: number;
          reservedCriticalNodes: number;
      } {
    const parsed = {
        expectiminimaxMaxDepth: Number(depthValue),
        expectiminimaxBranchWidth: Number(widthValue),
        expectiminimaxNodeBudget: Number(nodeValue),
        strategicTimeBudgetMs: Number(timeValue),
        maxAdaptiveNodeBudget: Number(maxAdaptiveValue),
        reservedCriticalNodes: Number(reserveValue),
    };
    if (!isIntegerInRange(parsed.expectiminimaxMaxDepth, 1, 10)) {
        return { error: "La profondeur doit être comprise entre 1 et 10 tours." };
    }
    if (!isIntegerInRange(parsed.expectiminimaxBranchWidth, 1, 50)) {
        return { error: "La largeur des branches doit être comprise entre 1 et 50." };
    }
    if (!isIntegerInRange(parsed.expectiminimaxNodeBudget, 1, 100000)) {
        return { error: "Le budget doit être compris entre 1 et 100 000 nœuds." };
    }
    if (!isIntegerInRange(parsed.strategicTimeBudgetMs, 1, 60_000)) {
        return { error: "Le budget temporel doit être compris entre 1 et 60 000 ms." };
    }
    if (!isIntegerInRange(parsed.maxAdaptiveNodeBudget, 1, 100000)) {
        return { error: "Le plafond adaptatif doit être compris entre 1 et 100 000 nœuds." };
    }
    if (!isIntegerInRange(parsed.reservedCriticalNodes, 0, 100000)) {
        return { error: "La réserve critique doit être comprise entre 0 et 100 000 nœuds." };
    }
    return parsed;
}

function parseMctsValues(
    values: SimulationFormValues,
    player: 1 | 2,
): { error: string } | PlayerSimulationOptions {
    const suffix = String(player);
    const read = (name: string) => values[`${name}${suffix}` as keyof SimulationFormValues];
    const parsed: PlayerSimulationOptions = {
        mctsMaxIterations: Number(read("mctsMaxIterations")),
        mctsTimeBudgetMs: Number(read("mctsTimeBudgetMs")),
        mctsMaxTreeNodes: Number(read("mctsMaxTreeNodes")),
        mctsSelectionPolicy: read("mctsSelectionPolicy") as "uct" | "puct",
        mctsCPuct: Number(read("mctsCPuct")),
        mctsUseHeuristicPriors: read("mctsUseHeuristicPriors") as boolean,
        mctsRolloutPolicy: read("mctsRolloutPolicy") as PlayerSimulationOptions["mctsRolloutPolicy"],
        mctsRolloutMaxTurns: Number(read("mctsRolloutMaxTurns")),
        mctsRolloutMaxActions: Number(read("mctsRolloutMaxActions")),
        mctsRolloutEpsilon: Number(read("mctsRolloutEpsilon")),
        mctsRolloutTemperature: Number(read("mctsRolloutTemperature")),
        mctsRewardMode: read("mctsRewardMode") as "heuristic" | "terminalOnly",
        mctsRewardScale: Number(read("mctsRewardScale")),
        progressiveWideningEnabled: read("progressiveWideningEnabled") as boolean,
        progressiveWideningK: Number(read("progressiveWideningK")),
        progressiveWideningAlpha: Number(read("progressiveWideningAlpha")),
        progressiveWideningInitialWidth: Number(read("progressiveWideningInitialWidth")),
    };
    if (
        !isIntegerInRange(parsed.mctsMaxIterations!, 0, 100000) ||
        !isIntegerInRange(parsed.mctsTimeBudgetMs!, 0, 60000) ||
        !isIntegerInRange(parsed.mctsMaxTreeNodes!, 1, 100000) ||
        !isIntegerInRange(parsed.mctsRolloutMaxTurns!, 1, 100) ||
        !isIntegerInRange(parsed.mctsRolloutMaxActions!, 1, 10000) ||
        !isIntegerInRange(parsed.progressiveWideningInitialWidth!, 1, 10000) ||
        !Number.isFinite(parsed.mctsCPuct) ||
        parsed.mctsCPuct! < 0 ||
        !Number.isFinite(parsed.mctsRolloutEpsilon) ||
        parsed.mctsRolloutEpsilon! < 0 ||
        parsed.mctsRolloutEpsilon! > 1 ||
        !Number.isFinite(parsed.mctsRolloutTemperature) ||
        parsed.mctsRolloutTemperature! <= 0 ||
        !Number.isFinite(parsed.mctsRewardScale) ||
        parsed.mctsRewardScale! <= 0 ||
        !Number.isFinite(parsed.progressiveWideningK) ||
        parsed.progressiveWideningK! < 0 ||
        !Number.isFinite(parsed.progressiveWideningAlpha) ||
        parsed.progressiveWideningAlpha! < 0 ||
        parsed.progressiveWideningAlpha! > 1
    ) {
        return { error: `Les paramètres MCTS du joueur ${player} sont invalides.` };
    }
    return parsed;
}

export function createInitialFormValues(): SimulationFormValues {
    return {
        profile1: SIMULATION_DEFAULTS.profile1,
        profile2: SIMULATION_DEFAULTS.profile2,
        crossProfileMode: SIMULATION_DEFAULTS.crossProfileMode,
        gameCount: String(SIMULATION_DEFAULTS.gameCount),
        repetitionCount: String(SIMULATION_DEFAULTS.repetitionCount),
        seed: String(SIMULATION_DEFAULTS.seed ?? Date.now() >>> 0),
        maxTurns: String(SIMULATION_DEFAULTS.maxTurns),
        debug: SIMULATION_DEFAULTS.debug,
        recordDecisionTraces: SIMULATION_DEFAULTS.recordDecisionTraces,
        decisionTraceLevel: "light",
        lightweight: SIMULATION_DEFAULTS.lightweight ?? false,
        expectiminimax: SIMULATION_DEFAULTS.expectiminimax,
        expectiminimaxMaxDepth: String(SIMULATION_DEFAULTS.expectiminimaxMaxDepth),
        expectiminimaxBranchWidth: String(SIMULATION_DEFAULTS.expectiminimaxBranchWidth),
        expectiminimaxNodeBudget: String(SIMULATION_DEFAULTS.expectiminimaxNodeBudget),
        strategicTimeBudgetMs: String(SIMULATION_DEFAULTS.strategicTimeBudgetMs ?? 250),
        adaptiveSearchEnabled: SIMULATION_DEFAULTS.adaptiveSearchEnabled ?? true,
        maxAdaptiveNodeBudget: String(SIMULATION_DEFAULTS.maxAdaptiveNodeBudget ?? 1000),
        reservedCriticalNodes: String(SIMULATION_DEFAULTS.reservedCriticalNodes ?? 500),
        adaptiveSearchEnabled1: SIMULATION_DEFAULTS.adaptiveSearchEnabled ?? true,
        expectiminimaxMaxDepth1: String(SIMULATION_DEFAULTS.expectiminimaxMaxDepth),
        expectiminimaxBranchWidth1: String(SIMULATION_DEFAULTS.expectiminimaxBranchWidth),
        expectiminimaxNodeBudget1: String(SIMULATION_DEFAULTS.expectiminimaxNodeBudget),
        strategicTimeBudgetMs1: String(SIMULATION_DEFAULTS.strategicTimeBudgetMs ?? 250),
        maxAdaptiveNodeBudget1: String(SIMULATION_DEFAULTS.maxAdaptiveNodeBudget ?? 1000),
        reservedCriticalNodes1: String(SIMULATION_DEFAULTS.reservedCriticalNodes ?? 500),
        adaptiveSearchEnabled2: SIMULATION_DEFAULTS.adaptiveSearchEnabled ?? true,
        expectiminimaxMaxDepth2: String(SIMULATION_DEFAULTS.expectiminimaxMaxDepth),
        expectiminimaxBranchWidth2: String(SIMULATION_DEFAULTS.expectiminimaxBranchWidth),
        expectiminimaxNodeBudget2: String(SIMULATION_DEFAULTS.expectiminimaxNodeBudget),
        strategicTimeBudgetMs2: String(SIMULATION_DEFAULTS.strategicTimeBudgetMs ?? 250),
        maxAdaptiveNodeBudget2: String(SIMULATION_DEFAULTS.maxAdaptiveNodeBudget ?? 1000),
        reservedCriticalNodes2: String(SIMULATION_DEFAULTS.reservedCriticalNodes ?? 500),
        mctsMaxIterations1: "100",
        mctsTimeBudgetMs1: "100",
        mctsMaxTreeNodes1: "2500",
        mctsSelectionPolicy1: "uct",
        mctsCPuct1: "1",
        mctsUseHeuristicPriors1: true,
        mctsRolloutPolicy1: "heuristic",
        mctsRolloutMaxTurns1: "2",
        mctsRolloutMaxActions1: "48",
        mctsRolloutEpsilon1: "0.1",
        mctsRolloutTemperature1: "1",
        mctsRewardMode1: "heuristic",
        mctsRewardScale1: "500",
        progressiveWideningEnabled1: true,
        progressiveWideningK1: "1.5",
        progressiveWideningAlpha1: "0.5",
        progressiveWideningInitialWidth1: "2",
        mctsMaxIterations2: "100",
        mctsTimeBudgetMs2: "100",
        mctsMaxTreeNodes2: "2500",
        mctsSelectionPolicy2: "uct",
        mctsCPuct2: "1",
        mctsUseHeuristicPriors2: true,
        mctsRolloutPolicy2: "heuristic",
        mctsRolloutMaxTurns2: "2",
        mctsRolloutMaxActions2: "48",
        mctsRolloutEpsilon2: "0.1",
        mctsRolloutTemperature2: "1",
        mctsRewardMode2: "heuristic",
        mctsRewardScale2: "500",
        progressiveWideningEnabled2: true,
        progressiveWideningK2: "1.5",
        progressiveWideningAlpha2: "0.5",
        progressiveWideningInitialWidth2: "2",
        simulationMode: SIMULATION_DEFAULTS.simulationMode,
        engine1: SIMULATION_DEFAULTS.engine1,
        engine2: SIMULATION_DEFAULTS.engine2,
    };
}

export function getFormValuesFromOptions(options: SimulationOptions): SimulationFormValues {
    const pairCount = options.profilePairs?.length;
    const tournamentPairCount = (options.enginePairs?.length ?? 1) * (pairCount ?? 1);
    const gameCount = options.engineTournament
        ? options.games / tournamentPairCount
        : options.games;
    const mctsValue = <Key extends keyof PlayerSimulationOptions>(
        player: 1 | 2,
        key: Key,
        fallback: NonNullable<PlayerSimulationOptions[Key]>,
    ): NonNullable<PlayerSimulationOptions[Key]> =>
        (options.playerOptions?.[player]?.[key] ??
            options[key] ??
            fallback) as NonNullable<PlayerSimulationOptions[Key]>;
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
        decisionTraceLevel:
            options.decisionTraceLevel === "detailed" || options.decisionTraceLevel === "full"
                ? options.decisionTraceLevel
                : "light",
        lightweight: options.lightweight ?? false,
        expectiminimax: options.expectiminimax ?? true,
        expectiminimaxMaxDepth: String(options.expectiminimaxMaxDepth ?? 2),
        expectiminimaxBranchWidth: String(options.expectiminimaxBranchWidth ?? 5),
        expectiminimaxNodeBudget: String(options.expectiminimaxNodeBudget ?? 250),
        strategicTimeBudgetMs: String(options.strategicTimeBudgetMs ?? 250),
        adaptiveSearchEnabled: options.adaptiveSearchEnabled ?? true,
        maxAdaptiveNodeBudget: String(options.maxAdaptiveNodeBudget ?? 1000),
        reservedCriticalNodes: String(options.reservedCriticalNodes ?? 500),
        adaptiveSearchEnabled1:
            options.playerOptions?.[1]?.adaptiveSearchEnabled ??
            options.adaptiveSearchEnabled ??
            true,
        expectiminimaxMaxDepth1: String(
            options.playerOptions?.[1]?.expectiminimaxMaxDepth ??
                options.expectiminimaxMaxDepth ??
                2,
        ),
        expectiminimaxBranchWidth1: String(
            options.playerOptions?.[1]?.expectiminimaxBranchWidth ??
                options.expectiminimaxBranchWidth ??
                5,
        ),
        expectiminimaxNodeBudget1: String(
            options.playerOptions?.[1]?.expectiminimaxNodeBudget ??
                options.expectiminimaxNodeBudget ??
                250,
        ),
        strategicTimeBudgetMs1: String(
            options.playerOptions?.[1]?.strategicTimeBudgetMs ??
                options.strategicTimeBudgetMs ??
                250,
        ),
        maxAdaptiveNodeBudget1: String(
            options.playerOptions?.[1]?.maxAdaptiveNodeBudget ??
                options.maxAdaptiveNodeBudget ??
                1000,
        ),
        reservedCriticalNodes1: String(
            options.playerOptions?.[1]?.reservedCriticalNodes ??
                options.reservedCriticalNodes ??
                500,
        ),
        adaptiveSearchEnabled2:
            options.playerOptions?.[2]?.adaptiveSearchEnabled ??
            options.adaptiveSearchEnabled ??
            true,
        expectiminimaxMaxDepth2: String(
            options.playerOptions?.[2]?.expectiminimaxMaxDepth ??
                options.expectiminimaxMaxDepth ??
                2,
        ),
        expectiminimaxBranchWidth2: String(
            options.playerOptions?.[2]?.expectiminimaxBranchWidth ??
                options.expectiminimaxBranchWidth ??
                5,
        ),
        expectiminimaxNodeBudget2: String(
            options.playerOptions?.[2]?.expectiminimaxNodeBudget ??
                options.expectiminimaxNodeBudget ??
                250,
        ),
        strategicTimeBudgetMs2: String(
            options.playerOptions?.[2]?.strategicTimeBudgetMs ??
                options.strategicTimeBudgetMs ??
                250,
        ),
        maxAdaptiveNodeBudget2: String(
            options.playerOptions?.[2]?.maxAdaptiveNodeBudget ??
                options.maxAdaptiveNodeBudget ??
                1000,
        ),
        reservedCriticalNodes2: String(
            options.playerOptions?.[2]?.reservedCriticalNodes ??
                options.reservedCriticalNodes ??
                500,
        ),
        mctsMaxIterations1: String(mctsValue(1, "mctsMaxIterations", 100)),
        mctsTimeBudgetMs1: String(mctsValue(1, "mctsTimeBudgetMs", 100)),
        mctsMaxTreeNodes1: String(mctsValue(1, "mctsMaxTreeNodes", 2500)),
        mctsSelectionPolicy1: mctsValue(1, "mctsSelectionPolicy", "uct"),
        mctsCPuct1: String(mctsValue(1, "mctsCPuct", 1)),
        mctsUseHeuristicPriors1: mctsValue(1, "mctsUseHeuristicPriors", true),
        mctsRolloutPolicy1: mctsValue(1, "mctsRolloutPolicy", "heuristic"),
        mctsRolloutMaxTurns1: String(mctsValue(1, "mctsRolloutMaxTurns", 2)),
        mctsRolloutMaxActions1: String(mctsValue(1, "mctsRolloutMaxActions", 48)),
        mctsRolloutEpsilon1: String(mctsValue(1, "mctsRolloutEpsilon", 0.1)),
        mctsRolloutTemperature1: String(mctsValue(1, "mctsRolloutTemperature", 1)),
        mctsRewardMode1: mctsValue(1, "mctsRewardMode", "heuristic"),
        mctsRewardScale1: String(mctsValue(1, "mctsRewardScale", 500)),
        progressiveWideningEnabled1: mctsValue(1, "progressiveWideningEnabled", true),
        progressiveWideningK1: String(mctsValue(1, "progressiveWideningK", 1.5)),
        progressiveWideningAlpha1: String(mctsValue(1, "progressiveWideningAlpha", 0.5)),
        progressiveWideningInitialWidth1: String(
            mctsValue(1, "progressiveWideningInitialWidth", 2),
        ),
        mctsMaxIterations2: String(mctsValue(2, "mctsMaxIterations", 100)),
        mctsTimeBudgetMs2: String(mctsValue(2, "mctsTimeBudgetMs", 100)),
        mctsMaxTreeNodes2: String(mctsValue(2, "mctsMaxTreeNodes", 2500)),
        mctsSelectionPolicy2: mctsValue(2, "mctsSelectionPolicy", "uct"),
        mctsCPuct2: String(mctsValue(2, "mctsCPuct", 1)),
        mctsUseHeuristicPriors2: mctsValue(2, "mctsUseHeuristicPriors", true),
        mctsRolloutPolicy2: mctsValue(2, "mctsRolloutPolicy", "heuristic"),
        mctsRolloutMaxTurns2: String(mctsValue(2, "mctsRolloutMaxTurns", 2)),
        mctsRolloutMaxActions2: String(mctsValue(2, "mctsRolloutMaxActions", 48)),
        mctsRolloutEpsilon2: String(mctsValue(2, "mctsRolloutEpsilon", 0.1)),
        mctsRolloutTemperature2: String(mctsValue(2, "mctsRolloutTemperature", 1)),
        mctsRewardMode2: mctsValue(2, "mctsRewardMode", "heuristic"),
        mctsRewardScale2: String(mctsValue(2, "mctsRewardScale", 500)),
        progressiveWideningEnabled2: mctsValue(2, "progressiveWideningEnabled", true),
        progressiveWideningK2: String(mctsValue(2, "progressiveWideningK", 1.5)),
        progressiveWideningAlpha2: String(mctsValue(2, "progressiveWideningAlpha", 0.5)),
        progressiveWideningInitialWidth2: String(
            mctsValue(2, "progressiveWideningInitialWidth", 2),
        ),
        simulationMode: options.engineTournament
            ? options.tournamentProfiles
                ? "engineProfileTournament"
                : "engineTournament"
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
    const globalSearch = parseSearchValues(
        values.expectiminimaxMaxDepth,
        values.expectiminimaxBranchWidth,
        values.expectiminimaxNodeBudget,
        values.strategicTimeBudgetMs,
        values.maxAdaptiveNodeBudget,
        values.reservedCriticalNodes,
    );
    if ("error" in globalSearch) return globalSearch;
    const search1 = parseSearchValues(
        values.expectiminimaxMaxDepth1,
        values.expectiminimaxBranchWidth1,
        values.expectiminimaxNodeBudget1,
        values.strategicTimeBudgetMs1,
        values.maxAdaptiveNodeBudget1,
        values.reservedCriticalNodes1,
    );
    if ("error" in search1) return search1;
    const search2 = parseSearchValues(
        values.expectiminimaxMaxDepth2,
        values.expectiminimaxBranchWidth2,
        values.expectiminimaxNodeBudget2,
        values.strategicTimeBudgetMs2,
        values.maxAdaptiveNodeBudget2,
        values.reservedCriticalNodes2,
    );
    if ("error" in search2) return search2;
    const mcts1 = parseMctsValues(values, 1);
    if ("error" in mcts1) return mcts1;
    const mcts2 = parseMctsValues(values, 2);
    if ("error" in mcts2) return mcts2;

    const profilePairs =
        values.simulationMode === "engineProfileTournament"
            ? createCrossProfilePairs()
            : values.simulationMode === "classic" && crossProfileMode
              ? createCrossProfilePairs()
              : undefined;
    const enginePairs = values.simulationMode === "classic" ? undefined : createAITournamentPairs();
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
            decisionTraceLevel: values.recordDecisionTraces ? values.decisionTraceLevel : "none",
            lightweight: values.lightweight,
            expectiminimax: values.expectiminimax,
            expectiminimaxMaxDepth,
            expectiminimaxBranchWidth,
            expectiminimaxNodeBudget,
            strategicTimeBudgetMs,
            adaptiveSearchEnabled: values.adaptiveSearchEnabled,
            maxAdaptiveNodeBudget,
            reservedCriticalNodes,
            ...mcts1,
            ...(values.simulationMode === "classic"
                ? {
                      playerOptions: {
                          1: {
                              ...search1,
                              ...mcts1,
                              adaptiveSearchEnabled: values.adaptiveSearchEnabled1,
                          },
                          2: {
                              ...search2,
                              ...mcts2,
                              adaptiveSearchEnabled: values.adaptiveSearchEnabled2,
                          },
                      },
                  }
                : {}),
        },
    };
}
