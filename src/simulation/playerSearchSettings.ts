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
              options.expectiminimax === true);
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
}
