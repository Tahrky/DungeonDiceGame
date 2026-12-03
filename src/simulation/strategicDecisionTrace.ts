import type { AdaptiveSearchAllocation } from "./adaptiveSearch";
import type {
    ScoredAction,
    StrategicBotAction,
    StrategicDecisionContext,
    StrategicPerformanceCounters,
} from "./strategicActions";
import type { StrategicCriticality } from "./strategicCriticality";
import type { DecisionSearchSummary, DecisionTraceSnapshot } from "./types";
import type { RootSearchStatus } from "./decisionRootSearch";
import { getActionDiversityCategory } from "./strategicActions";
import { EVALUATION_VERSION, RULES_ENGINE_VERSION, SIMULATOR_VERSION } from "./training/versioning";

const LIGHT_TRACE_CANDIDATE_LIMIT = 5;

export function createDecisionSnapshot(
    context: StrategicDecisionContext,
): DecisionTraceSnapshot | undefined {
    const state = context.state;
    const match = state.traceMatch;
    if (!match || !state.traceTurnProgress) return undefined;

    return {
        schemaVersion: 2,
        engineVersion: "dungeon-dice-ai-phase7-v2",
        versions: {
            rules: RULES_ENGINE_VERSION,
            simulator: SIMULATOR_VERSION,
            evaluation: EVALUATION_VERSION,
        },
        matchId: match.id,
        seed: match.seed,
        turn: state.turn,
        player: state.currentPlayer,
        board: structuredClone(context.board),
        configuration: structuredClone(context.configuration),
        decks: structuredClone(match.decks),
        options: structuredClone(match.options),
        turnProgress: structuredClone(state.traceTurnProgress),
        statistics: structuredClone(state.statistics),
        randomState: {
            ...(state.diceRandomState === undefined ? {} : { dice: state.diceRandomState }),
            actions: {
                ...(state.actionRandom?.[1]?.getState === undefined
                    ? {}
                    : { 1: state.actionRandom[1].getState() }),
                ...(state.actionRandom?.[2]?.getState === undefined
                    ? {}
                    : { 2: state.actionRandom[2].getState() }),
            },
        },
        state: {
            currentPlayer: state.currentPlayer,
            ...(state.startingPlayer === undefined ? {} : { startingPlayer: state.startingPlayer }),
            turn: state.turn,
            ...(state.maxTurns === undefined ? {} : { maxTurns: state.maxTurns }),
            profiles: structuredClone(state.profiles),
            ...(state.engines === undefined ? {} : { engines: structuredClone(state.engines) }),
            tactics: structuredClone(state.tactics),
            ...(state.strategyWeights === undefined
                ? {}
                : { strategyWeights: structuredClone(state.strategyWeights) }),
            health: structuredClone(state.health),
            reserves: structuredClone(state.reserves),
            monsters: structuredClone(state.monsters),
            ...(state.obstacles === undefined
                ? {}
                : { obstacles: structuredClone(state.obstacles) }),
            movementStagnation: structuredClone(state.movementStagnation),
            nextMonsterId: state.nextMonsterId,
            monstersKilledForVictory: state.monstersKilledForVictory,
            allowBaseAttackOnSummonTurn: state.allowBaseAttackOnSummonTurn,
            startingTerritory: state.startingTerritory,
            ...(state.protectFirstDeployment === undefined
                ? {}
                : { protectFirstDeployment: state.protectFirstDeployment }),
            ...(state.completeAttackPhases === undefined
                ? {}
                : { completeAttackPhases: state.completeAttackPhases }),
            ...(state.broaderAttackCandidates === undefined
                ? {}
                : { broaderAttackCandidates: state.broaderAttackCandidates }),
            ...(state.movementAttackCombos === undefined
                ? {}
                : { movementAttackCombos: state.movementAttackCombos }),
            ...(state.summonPlacementPairs === undefined
                ? {}
                : { summonPlacementPairs: state.summonPlacementPairs }),
            ...(state.expectiminimax === undefined ? {} : { expectiminimax: state.expectiminimax }),
            ...(state.expectiminimaxConfig === undefined
                ? {}
                : { expectiminimaxConfig: { ...state.expectiminimaxConfig } }),
            ...(state.strategicTimeBudgetMs === undefined
                ? {}
                : { strategicTimeBudgetMs: state.strategicTimeBudgetMs }),
            ...(state.adaptiveSearchEnabled === undefined
                ? {}
                : { adaptiveSearchEnabled: state.adaptiveSearchEnabled }),
            ...(state.adaptiveDepthEnabled === undefined
                ? {}
                : { adaptiveDepthEnabled: state.adaptiveDepthEnabled }),
            ...(state.adaptiveWidthEnabled === undefined
                ? {}
                : { adaptiveWidthEnabled: state.adaptiveWidthEnabled }),
            ...(state.adaptiveBudgetEnabled === undefined
                ? {}
                : { adaptiveBudgetEnabled: state.adaptiveBudgetEnabled }),
            ...(state.maxAdaptiveNodeBudget === undefined
                ? {}
                : { maxAdaptiveNodeBudget: state.maxAdaptiveNodeBudget }),
            ...(state.reservedCriticalNodes === undefined
                ? {}
                : { reservedCriticalNodes: state.reservedCriticalNodes }),
            ...(state.maxStrategicActionsPerTurn === undefined
                ? {}
                : { maxStrategicActionsPerTurn: state.maxStrategicActionsPerTurn }),
            ...(state.quiescenceEnabled === undefined
                ? {}
                : { quiescenceEnabled: state.quiescenceEnabled }),
            ...(state.quiescenceMaxDepth === undefined
                ? {}
                : { quiescenceMaxDepth: state.quiescenceMaxDepth }),
            ...(state.quiescenceNodeBudget === undefined
                ? {}
                : { quiescenceNodeBudget: state.quiescenceNodeBudget }),
            ...(state.adaptiveBudgetSpentThisTurn === undefined
                ? {}
                : { adaptiveBudgetSpentThisTurn: state.adaptiveBudgetSpentThisTurn }),
            ...(state.nextTurnDice === undefined
                ? {}
                : { nextTurnDice: structuredClone(state.nextTurnDice) }),
            ...(state.monsterRoleOverrides === undefined
                ? {}
                : { monsterRoleOverrides: structuredClone(state.monsterRoleOverrides) }),
            ...(state.searchOptimizations === undefined
                ? {}
                : { searchOptimizations: structuredClone(state.searchOptimizations) }),
            ...(state.candidateDiversification === undefined
                ? {}
                : { candidateDiversification: structuredClone(state.candidateDiversification) }),
            ...(state.evaluationConfiguration === undefined
                ? {}
                : { evaluationConfiguration: structuredClone(state.evaluationConfiguration) }),
            ...(state.mctsMaxIterations === undefined
                ? {}
                : { mctsMaxIterations: state.mctsMaxIterations }),
            ...(state.mctsTimeBudgetMs === undefined
                ? {}
                : { mctsTimeBudgetMs: state.mctsTimeBudgetMs }),
            ...(state.mctsMaxTreeNodes === undefined
                ? {}
                : { mctsMaxTreeNodes: state.mctsMaxTreeNodes }),
            ...(state.mctsExplorationConstant === undefined
                ? {}
                : { mctsExplorationConstant: state.mctsExplorationConstant }),
            ...(state.mctsSelectionPolicy === undefined
                ? {}
                : { mctsSelectionPolicy: state.mctsSelectionPolicy }),
            ...(state.mctsCPuct === undefined ? {} : { mctsCPuct: state.mctsCPuct }),
            ...(state.mctsUseHeuristicPriors === undefined
                ? {}
                : { mctsUseHeuristicPriors: state.mctsUseHeuristicPriors }),
            ...(state.mctsRolloutPolicy === undefined
                ? {}
                : { mctsRolloutPolicy: state.mctsRolloutPolicy }),
            ...(state.mctsRolloutMaxTurns === undefined
                ? {}
                : { mctsRolloutMaxTurns: state.mctsRolloutMaxTurns }),
            ...(state.mctsRolloutMaxActions === undefined
                ? {}
                : { mctsRolloutMaxActions: state.mctsRolloutMaxActions }),
            ...(state.mctsRolloutEpsilon === undefined
                ? {}
                : { mctsRolloutEpsilon: state.mctsRolloutEpsilon }),
            ...(state.mctsRolloutTemperature === undefined
                ? {}
                : { mctsRolloutTemperature: state.mctsRolloutTemperature }),
            ...(state.mctsRewardMode === undefined
                ? {}
                : { mctsRewardMode: state.mctsRewardMode }),
            ...(state.mctsRewardScale === undefined
                ? {}
                : { mctsRewardScale: state.mctsRewardScale }),
            ...(state.progressiveWideningEnabled === undefined
                ? {}
                : { progressiveWideningEnabled: state.progressiveWideningEnabled }),
            ...(state.progressiveWideningK === undefined
                ? {}
                : { progressiveWideningK: state.progressiveWideningK }),
            ...(state.progressiveWideningAlpha === undefined
                ? {}
                : { progressiveWideningAlpha: state.progressiveWideningAlpha }),
            ...(state.progressiveWideningInitialWidth === undefined
                ? {}
                : { progressiveWideningInitialWidth: state.progressiveWideningInitialWidth }),
            ...(state.experimentalRouteProgress === undefined
                ? {}
                : { experimentalRouteProgress: { ...state.experimentalRouteProgress } }),
            ...(state.antiStagnation === undefined
                ? {}
                : { antiStagnation: structuredClone(state.antiStagnation) }),
        },
    };
}

export function describeAction(action: StrategicBotAction): string {
    switch (action.type) {
        case "convert":
            return `${action.choice.sourceSymbols.join("+")} vers ${action.choice.targetSymbol}`;
        case "summon":
            return `${action.monsterId} en ${action.placement.position.x},${action.placement.position.y}`;
        case "move":
            return `${action.monsterId} vers ${action.movement.position.x},${action.movement.position.y}`;
        case "attack":
            return `${action.choice.attackerId} attaque ${action.choice.target.x},${action.choice.target.y}`;
    }
}

export function recordDecision(
    context: StrategicDecisionContext,
    candidates: readonly ScoredAction[],
    selected: ScoredAction | null,
    startedAt: number,
    counters: StrategicPerformanceCounters,
    criticality?: StrategicCriticality,
    allocation?: AdaptiveSearchAllocation,
    searchScore?: number,
    searchScores?: ReadonlyMap<string, number>,
    snapshot?: DecisionTraceSnapshot,
    searchSummary?: DecisionSearchSummary,
    rootSearchStatuses?: ReadonlyMap<StrategicBotAction, RootSearchStatus>,
): void {
    const state = context.state;
    if (!state.decisionTraces) return;
    const candidateSearchScores = searchScores;
    const selectedCandidateIndex = selected
        ? candidates.findIndex(({ action }) => action === selected.action)
        : -1;
    const tracedCandidates =
        state.decisionTraceLevel === "light" && candidates.length > LIGHT_TRACE_CANDIDATE_LIMIT
            ? [
                  ...candidates.slice(
                      0,
                      selectedCandidateIndex >= LIGHT_TRACE_CANDIDATE_LIMIT
                          ? LIGHT_TRACE_CANDIDATE_LIMIT - 1
                          : LIGHT_TRACE_CANDIDATE_LIMIT,
                  ).map((candidate, index) => ({ candidate, index })),
                  ...(selectedCandidateIndex >= LIGHT_TRACE_CANDIDATE_LIMIT
                      ? [{ candidate: candidates[selectedCandidateIndex]!, index: selectedCandidateIndex }]
                      : []),
              ]
            : candidates.map((candidate, index) => ({ candidate, index }));
    state.decisionTraces.push({
        schemaVersion: 2,
        turn: state.turn,
        player: state.currentPlayer,
        action: selected?.action.type ?? "endTurn",
        ...(snapshot === undefined ? {} : { snapshot }),
        ...(searchSummary === undefined ? {} : { searchSummary }),
        ...(criticality
            ? {
                  criticality: criticality.level,
                  criticalityScore: criticality.score,
                  criticalityReasons: criticality.reasons,
                  searchConfiguration: allocation,
              }
            : {}),
        candidates: tracedCandidates.map(
            ({ candidate: { action, score, mctsVisits, mctsPrior }, index }) => ({
            attackerMonsterId: action.type === "attack" ? action.choice.attackerId : "",
            attackIndex: action.type === "attack" ? action.choice.attackIndex : -1,
            target:
                action.type === "move"
                    ? action.movement.position
                    : action.type === "attack"
                      ? action.choice.target
                      : action.type === "summon"
                        ? action.placement.position
                        : { x: 0, y: 0 },
            features:
                action.type === "attack"
                    ? action.choice.features
                    : {
                          damage: 0,
                          kills: 0,
                          statusDamage: 0,
                          baseDamage: 0,
                          healing: 0,
                          clearedEffects: 0,
                          buffs: 0,
                          cooldownsReduced: 0,
                          friendlyDamage: 0,
                      },
            actionType: action.type,
            ...(action.type === "move" ? { routeProgress: action.movement.routeProgress } : {}),
            category: getActionDiversityCategory(action, context, state.currentPlayer),
            score,
            ...(mctsVisits === undefined ? {} : { mctsVisits }),
            ...(mctsPrior === undefined ? {} : { mctsPrior }),
            ...(candidateSearchScores?.has(JSON.stringify(action))
                ? { searchScore: candidateSearchScores.get(JSON.stringify(action)) }
                : {}),
            ...(rootSearchStatuses?.has(action)
                ? { rootSearchStatus: rootSearchStatuses.get(action) }
                : {}),
            rank: index + 1,
            selected: selected?.action === action,
            summary: describeAction(action),
            selectedIndex: index,
            ...(state.decisionTraceLevel === "detailed" || state.decisionTraceLevel === "full"
                ? { action: structuredClone(action) }
                : {}),
            }),
        ),
        selectedIndex: selected
            ? candidates.findIndex(({ action }) => action === selected.action)
            : -1,
        ...(searchScore === undefined ? {} : { searchScore }),
        ...(context.state.debug
            ? {
                  performance: {
                      candidateGenerated: counters.candidateGenerated,
                      candidateScored: counters.candidateScored,
                      statesCloned: counters.statesCloned,
                      evaluations: counters.evaluations,
                      routeAnalyses: counters.routeAnalyses ?? 0,
                      cacheHits: counters.cacheHits ?? 0,
                      cacheMisses: counters.cacheMisses ?? 0,
                      searchTimeMs: performance.now() - startedAt,
                      quiescenceCalls: counters.quiescenceCalls ?? 0,
                      evaluationTimeMs: counters.evaluationTimeMs ?? 0,
                      actionGenerationTimeMs: counters.actionGenerationTimeMs ?? 0,
                      transitionTimeMs: counters.transitionTimeMs ?? 0,
                      evaluationCacheHits: counters.evaluationCacheHits ?? 0,
                      evaluationCacheMisses: counters.evaluationCacheMisses ?? 0,
                      candidateCategories: counters.candidateCategories ?? {},
                      ...(counters.candidateGeneration
                          ? { candidateGeneration: counters.candidateGeneration }
                          : {}),
                      ...(counters.placementSearch
                          ? { placementSearch: counters.placementSearch }
                          : {}),
                      hashingTimeMs: counters.hashingTimeMs ?? 0,
                      transpositionLookupTimeMs: counters.transpositionLookupTimeMs ?? 0,
                      diversificationTimeMs: counters.diversificationTimeMs ?? 0,
                      lateMoveTimeMs: counters.lateMoveTimeMs ?? 0,
                      contextCacheRequests: counters.contextCacheRequests ?? 0,
                      contextCacheHits: counters.contextCacheHits ?? 0,
                      contextCacheMisses: counters.contextCacheMisses ?? 0,
                      contextCacheCollisions: counters.contextCacheCollisions ?? 0,
                      contextKeyTimeMs: counters.contextKeyTimeMs ?? 0,
                      contextLookupTimeMs: counters.contextLookupTimeMs ?? 0,
                      contextCalculationTimeMs: counters.contextCalculationTimeMs ?? 0,
                      contextCalculationTimeSavedMs: counters.contextCalculationTimeSavedMs ?? 0,
                      ...(counters.lastEvaluationBreakdown
                          ? { evaluationBreakdown: counters.lastEvaluationBreakdown }
                          : {}),
                  },
              }
            : {}),
    });
}

export function recordMetrics(
    context: StrategicDecisionContext,
    candidates: readonly ScoredAction[],
    selected: ScoredAction | null,
    nodes: number,
    maxDepth: number,
    pruned: number,
    startedAt: number,
    counters: StrategicPerformanceCounters,
): void {
    if (!selected) return;
    const stats = context.state.statistics[context.state.currentPlayer];
    const metrics = (stats.strategicDecisions ??= {});
    const category = selected.action.type;
    const current = metrics[category] ?? {
        decisions: 0,
        candidates: 0,
        nodes: 0,
        maxDepth: 0,
        pruned: 0,
        changedFromHeuristic: 0,
        selectedScore: 0,
        decisionTimeMs: 0,
        candidateGenerated: 0,
        candidateScored: 0,
        statesCloned: 0,
        evaluations: 0,
        routeAnalyses: 0,
        cacheHits: 0,
        cacheMisses: 0,
        quiescenceCalls: 0,
        evaluationTimeMs: 0,
        actionGenerationTimeMs: 0,
        transitionTimeMs: 0,
        evaluationCacheHits: 0,
        evaluationCacheMisses: 0,
    };
    current.decisions++;
    current.candidates += candidates.length;
    current.nodes += nodes;
    current.maxDepth = Math.max(current.maxDepth, maxDepth);
    current.pruned += pruned;
    current.changedFromHeuristic += selected.action === candidates[0]?.action ? 0 : 1;
    current.selectedScore += selected.score;
    current.candidateGenerated = (current.candidateGenerated ?? 0) + counters.candidateGenerated;
    current.candidateScored = (current.candidateScored ?? 0) + counters.candidateScored;
    current.statesCloned = (current.statesCloned ?? 0) + counters.statesCloned;
    current.evaluations = (current.evaluations ?? 0) + counters.evaluations;
    current.routeAnalyses = (current.routeAnalyses ?? 0) + (counters.routeAnalyses ?? 0);
    current.cacheHits = (current.cacheHits ?? 0) + (counters.cacheHits ?? 0);
    current.cacheMisses = (current.cacheMisses ?? 0) + (counters.cacheMisses ?? 0);
    current.quiescenceCalls = (current.quiescenceCalls ?? 0) + (counters.quiescenceCalls ?? 0);
    if (context.state.debug) {
        current.evaluationTimeMs =
            (current.evaluationTimeMs ?? 0) + (counters.evaluationTimeMs ?? 0);
        current.actionGenerationTimeMs =
            (current.actionGenerationTimeMs ?? 0) + (counters.actionGenerationTimeMs ?? 0);
        current.transitionTimeMs =
            (current.transitionTimeMs ?? 0) + (counters.transitionTimeMs ?? 0);
    }
    current.evaluationCacheHits =
        (current.evaluationCacheHits ?? 0) + (counters.evaluationCacheHits ?? 0);
    current.evaluationCacheMisses =
        (current.evaluationCacheMisses ?? 0) + (counters.evaluationCacheMisses ?? 0);
    if (context.state.debug) current.decisionTimeMs += performance.now() - startedAt;
    metrics[category] = current;
}
