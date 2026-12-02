import type { PlayerId } from "../types/GameTypes";
import type { MatchState } from "./matchState";
import type { SimulationOptions } from "./types";

export function configurePlayerSearch(
    state: MatchState,
    options: SimulationOptions,
    player: PlayerId,
): void {
    const playerOptions = options.playerOptions?.[player];
    state.movementAttackCombos =
        playerOptions?.movementAttackCombos ?? options.movementAttackCombos === true;
    state.summonPlacementPairs =
        playerOptions?.summonPlacementPairs ?? options.summonPlacementPairs === true;
    state.expectiminimaxConfig = {
        maxDepth:
            playerOptions?.expectiminimaxMaxDepth ??
            options.expectiminimaxMaxDepth ??
            state.expectiminimaxConfig?.maxDepth ??
            2,
        branchWidth:
            playerOptions?.expectiminimaxBranchWidth ??
            options.expectiminimaxBranchWidth ??
            state.expectiminimaxConfig?.branchWidth ??
            5,
        nodeBudget:
            playerOptions?.expectiminimaxNodeBudget ??
            options.expectiminimaxNodeBudget ??
            state.expectiminimaxConfig?.nodeBudget ??
            250,
    };
    state.evaluationConfiguration =
        playerOptions?.evaluationConfiguration ?? options.evaluationConfiguration;
    state.expectiminimax =
        playerOptions?.expectiminimax ??
        (state.engines?.[player] === "heuristic"
            ? false
            : state.engines?.[player] === "minimax" ||
              state.engines?.[player] === "hybrid" ||
            (state.engines?.[player] !== "mcts" && options.expectiminimax === true));
    state.strategicTimeBudgetMs =
        playerOptions?.strategicTimeBudgetMs ?? options.strategicTimeBudgetMs;
    state.adaptiveSearchEnabled =
        playerOptions?.adaptiveSearchEnabled ?? options.adaptiveSearchEnabled ?? true;
    state.adaptiveDepthEnabled =
        playerOptions?.adaptiveDepthEnabled ?? options.adaptiveDepthEnabled ?? true;
    state.adaptiveWidthEnabled =
        playerOptions?.adaptiveWidthEnabled ?? options.adaptiveWidthEnabled ?? true;
    state.adaptiveBudgetEnabled =
        playerOptions?.adaptiveBudgetEnabled ?? options.adaptiveBudgetEnabled ?? true;
    state.maxAdaptiveNodeBudget =
        playerOptions?.maxAdaptiveNodeBudget ?? options.maxAdaptiveNodeBudget;
    state.reservedCriticalNodes =
        playerOptions?.reservedCriticalNodes ?? options.reservedCriticalNodes;
    state.mctsMaxIterations = playerOptions?.mctsMaxIterations ?? options.mctsMaxIterations ?? 100;
    state.mctsTimeBudgetMs = playerOptions?.mctsTimeBudgetMs ?? options.mctsTimeBudgetMs ?? 100;
    state.mctsMaxTreeNodes = playerOptions?.mctsMaxTreeNodes ?? options.mctsMaxTreeNodes ?? 2500;
    state.mctsExplorationConstant =
        playerOptions?.mctsExplorationConstant ?? options.mctsExplorationConstant ?? 0.7;
    state.mctsSelectionPolicy =
        playerOptions?.mctsSelectionPolicy ?? options.mctsSelectionPolicy ?? "uct";
    state.mctsCPuct = playerOptions?.mctsCPuct ?? options.mctsCPuct ?? 1;
    state.mctsUseHeuristicPriors =
        playerOptions?.mctsUseHeuristicPriors ?? options.mctsUseHeuristicPriors ?? true;
    state.mctsRolloutPolicy =
        playerOptions?.mctsRolloutPolicy ?? options.mctsRolloutPolicy ?? "heuristic";
    state.mctsRolloutMaxTurns =
        playerOptions?.mctsRolloutMaxTurns ?? options.mctsRolloutMaxTurns ?? 2;
    state.mctsRolloutMaxActions =
        playerOptions?.mctsRolloutMaxActions ?? options.mctsRolloutMaxActions ?? 48;
    state.mctsRolloutEpsilon =
        playerOptions?.mctsRolloutEpsilon ?? options.mctsRolloutEpsilon ?? 0.1;
    state.mctsRolloutTemperature =
        playerOptions?.mctsRolloutTemperature ?? options.mctsRolloutTemperature ?? 1;
    state.mctsRewardMode =
        playerOptions?.mctsRewardMode ?? options.mctsRewardMode ?? "heuristic";
    state.mctsRewardScale =
        playerOptions?.mctsRewardScale ?? options.mctsRewardScale ?? 500;
    state.progressiveWideningEnabled =
        playerOptions?.progressiveWideningEnabled ??
        options.progressiveWideningEnabled ??
        true;
    state.progressiveWideningK =
        playerOptions?.progressiveWideningK ?? options.progressiveWideningK ?? 1.5;
    state.progressiveWideningAlpha =
        playerOptions?.progressiveWideningAlpha ?? options.progressiveWideningAlpha ?? 0.5;
    state.progressiveWideningInitialWidth =
        playerOptions?.progressiveWideningInitialWidth ??
        options.progressiveWideningInitialWidth ??
        2;
    state.experimentalRouteProgress = {
        ...state.experimentalRouteProgress,
        [player]:
            playerOptions?.experimentalRouteProgress ?? options.experimentalRouteProgress ?? false,
    };
    state.antiStagnation = {
        ...state.antiStagnation,
        [player]: {
            enabled:
                playerOptions?.antiStagnationEnabled ?? options.antiStagnationEnabled ?? false,
            threshold:
                playerOptions?.antiStagnationThreshold ??
                options.antiStagnationThreshold ??
                3,
            intensity:
                playerOptions?.antiStagnationIntensity ??
                options.antiStagnationIntensity ??
                4,
        },
    };
}
