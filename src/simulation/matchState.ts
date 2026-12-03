import { createEmptyDiceReserve } from "../game/diceResources";
import { byPlayer } from "../game/matchRules";
import type { StrategicSnapshot } from "../game/ai";
import type { BoardDefinition } from "../game/boards";
import type { BoardObstacle, PlayerId, PlacedMonster, Position } from "../types/GameTypes";
import type { BotTactic, BotStrategyWeights } from "../game/botStrategy";
import type { BotEngineType } from "../game/botConfiguration";
import type {
    BotProfile,
    MatchResult,
    PlayerSimulationStats,
    SimulationEvent,
    SimulationOptions,
    DecisionTurnProgress,
    TacticalDecisionTrace,
} from "./types";
import type { SearchOptimizationOptions } from "./searchOptimizations";
import type { CandidateDiversificationOptions } from "./strategicTypes";
import type { StrategicEvaluationConfiguration } from "../game/ai";
import type { MonsterRole } from "../game/ai";

export interface MatchState {
    turn: number;
    maxTurns?: number;
    currentPlayer: PlayerId;
    startingPlayer?: PlayerId;
    debug?: boolean;
    recordHistory?: boolean;
    protectFirstDeployment?: boolean;
    startingTerritory?: boolean;
    completeAttackPhases?: boolean;
    broaderAttackCandidates?: boolean;
    movementAttackCombos?: boolean;
    summonPlacementPairs?: boolean;
    expectiminimax?: boolean;
    expectiminimaxConfig?: {
        maxDepth: number;
        branchWidth: number;
        nodeBudget: number;
    };
    strategicTimeBudgetMs?: number;
    adaptiveSearchEnabled?: boolean;
    adaptiveDepthEnabled?: boolean;
    adaptiveWidthEnabled?: boolean;
    adaptiveBudgetEnabled?: boolean;
    maxAdaptiveNodeBudget?: number;
    reservedCriticalNodes?: number;
    maxStrategicActionsPerTurn?: number;
    quiescenceEnabled?: boolean;
    quiescenceMaxDepth?: number;
    quiescenceNodeBudget?: number;
    adaptiveBudgetSpentThisTurn?: number;
    searchOptimizations?: Partial<SearchOptimizationOptions>;
    candidateDiversification?: Partial<CandidateDiversificationOptions>;
    evaluationConfiguration?: StrategicEvaluationConfiguration;
    mctsMaxIterations?: number;
    mctsTimeBudgetMs?: number;
    mctsMaxTreeNodes?: number;
    mctsExplorationConstant?: number;
    mctsSelectionPolicy?: "uct" | "puct";
    mctsCPuct?: number;
    mctsUseHeuristicPriors?: boolean;
    mctsRolloutPolicy?: "random" | "heuristic" | "epsilonGreedy" | "softmax";
    mctsRolloutMaxTurns?: number;
    mctsRolloutMaxActions?: number;
    mctsRolloutEpsilon?: number;
    mctsRolloutTemperature?: number;
    mctsRewardMode?: "heuristic" | "terminalOnly";
    mctsRewardScale?: number;
    progressiveWideningEnabled?: boolean;
    progressiveWideningK?: number;
    progressiveWideningAlpha?: number;
    progressiveWideningInitialWidth?: number;
    monsterRoleOverrides?: Record<string, Partial<Record<MonsterRole, number>>>;
    nextTurnDice?: {
        count: number;
        removeInvocationDiceWhenNoMonsters: boolean;
        maxMonstersPerPlayer: number;
    };
    strategyWeights?: Record<PlayerId, Readonly<BotStrategyWeights>>;
    decisionTraces?: TacticalDecisionTrace[];
    decisionTraceLevel?: "none" | "light" | "detailed" | "full";
    traceMatch?: {
        id: number;
        seed: number;
        decks: Record<PlayerId, string[]>;
        options: SimulationOptions;
    };
    diceRandomState?: number;
    traceTurnProgress?: DecisionTurnProgress;
    profiles: Record<PlayerId, BotProfile>;
    engines?: Record<PlayerId, BotEngineType>;
    tactics: Record<PlayerId, BotTactic>;
    allowBaseAttackOnSummonTurn: boolean;
    winner: PlayerId | null;
    finishReason: MatchResult["finishReason"];
    health: Record<PlayerId, number>;
    reserves: Record<PlayerId, { invocation: number; attack: number; movement: number }>;
    monsters: PlacedMonster[];
    obstacles?: readonly BoardObstacle[];
    movementStagnation: Record<string, number>;
    attacksThisTurn?: Record<PlayerId, boolean>;
    experimentalRouteProgress?: Partial<Record<PlayerId, boolean>>;
    antiStagnation?: Partial<Record<PlayerId, AntiStagnationOptions>>;
    placementProtectionCache?: {
        key: string;
        preservesFirstDeployment: (cells: readonly Position[]) => boolean;
    };
    history: SimulationEvent[];
    statistics: Record<PlayerId, PlayerSimulationStats>;
    nextMonsterId: number;
    monstersKilledForVictory: number;
    actionRandom?: Record<PlayerId, (() => number) & { getState?: () => number }>;
}

export interface AntiStagnationOptions {
    enabled: boolean;
    threshold: 2 | 3 | 4;
    intensity: number;
}

export function createStats(): PlayerSimulationStats {
    return {
        summoned: 0,
        summonedByMonster: {},
        attacks: 0,
        damageDealt: 0,
        monstersKilled: 0,
        monstersLost: 0,
        damageReceived: 0,
        baseDamage: 0,
        movements: 0,
        symbolsSpent: createEmptyDiceReserve(),
        conversionLosses: 0,
        turnsWithoutSummon: 0,
        turnsWithoutAttack: 0,
        turnsSinceLastAttack: 0,
        antiStagnationTriggers: 0,
        progressionActionsSelected: 0,
        progressionActionsRejected: 0,
        turnsWithoutProgressAvailable: 0,
        turnsWithoutMovement: 0,
        turnsWithoutUsefulAction: 0,
        noLegalPlacementTurns: 0,
        stagnantMonsterTurns: 0,
        blockedInvocationAttempts: 0,
        unreachableObjectives: 0,
        actionsSkippedByReason: {},
        lastMonsterSummonTurn: null,
        ineffectiveActions: 0,
        decisionsWithoutImpact: 0,
        decisionTimeMs: 0,
        positionsExplored: 0,
        branchesExplored: 0,
        maxSearchDepthReached: 0,
        searchDecisions: 0,
        decisionsChangedBySearch: 0,
        searchNodes: 0,
        nodesBeyondFirstThree: 0,
        searchBudgetReached: 0,
        transpositionsUsed: 0,
        transpositionMisses: 0,
        transpositionExactHits: 0,
        transpositionBoundHits: 0,
        transpositionCutoffs: 0,
        transpositionMovesUsed: 0,
        alphaBetaCutoffs: 0,
        lateMoveReductions: 0,
        lateMoveEligible: 0,
        lateMoveVerifications: 0,
        lateMoveVerificationSuccesses: 0,
        lateMoveVerificationChanges: 0,
        equivalentActionsRemoved: 0,
        killerMovesUsed: 0,
        killerMoveCutoffs: 0,
        historyMovesUsed: 0,
        historyMoveCutoffs: 0,
        principalVariationMovesUsed: 0,
        quiescenceNodes: 0,
        quiescenceLeavesExamined: 0,
        quiescenceLeavesEligible: 0,
        quiescenceSearchesTriggered: 0,
        quiescenceSearchesCompleted: 0,
        quiescenceSearchesInterrupted: 0,
        maxNodes: 0,
        minNodes: 0,
        chanceNodes: 0,
        chanceOutcomes: 0,
        leafNodes: 0,
        evaluationTimeMs: 0,
        actionGenerationTimeMs: 0,
        transitionTimeMs: 0,
        averageBranchingFactor: 0,
        effectiveBranchingFactor: 0,
        searchWorkUnits: 0,
        hashingTimeMs: 0,
        transpositionLookupTimeMs: 0,
        diversificationTimeMs: 0,
        lateMoveTimeMs: 0,
        contextCacheRequests: 0,
        contextCacheHits: 0,
        contextCacheMisses: 0,
        contextCacheCollisions: 0,
        contextKeyTimeMs: 0,
        contextLookupTimeMs: 0,
        contextCalculationTimeMs: 0,
        contextCalculationTimeSavedMs: 0,
        engineDecisionComparisons: {
            identicalToHeuristic: 0,
            differentFromHeuristic: 0,
            transitions: {},
            immediateWinsMissed: 0,
        },
        evaluationCacheHits: 0,
        evaluationCacheMisses: 0,
    };
}

export function addEvent(state: MatchState, event: SimulationEvent): void {
    if (state.recordHistory === false) return;
    state.history.push(event);
}

export function cloneMatchState(state: MatchState, forSearch = false): MatchState {
    const cloneMonster = (monster: PlacedMonster): PlacedMonster => ({
        ...monster,
        attackUsesThisTurn: [...monster.attackUsesThisTurn],
        attackCooldowns: [...monster.attackCooldowns],
        statusEffects: monster.statusEffects.map((effect) => ({
            ...effect,
            ...(effect.source ? { source: { ...effect.source } } : {}),
        })),
        ...(monster.turnBuffs ? { turnBuffs: { ...monster.turnBuffs } } : {}),
    });
    const cloneStats = (player: PlayerId) => ({
        ...state.statistics[player],
        summonedByMonster: { ...state.statistics[player].summonedByMonster },
        symbolsSpent: { ...state.statistics[player].symbolsSpent },
        actionsSkippedByReason: { ...state.statistics[player].actionsSkippedByReason },
        candidateCategoryCounts: state.statistics[player].candidateCategoryCounts
            ? { ...state.statistics[player].candidateCategoryCounts }
            : undefined,
        engineDecisionComparisons: state.statistics[player].engineDecisionComparisons
            ? {
                  ...state.statistics[player].engineDecisionComparisons,
                  transitions: {
                      ...state.statistics[player].engineDecisionComparisons.transitions,
                  },
              }
            : undefined,
        strategicDecisions:
            !forSearch && state.statistics[player].strategicDecisions
                ? Object.fromEntries(
                      Object.entries(state.statistics[player].strategicDecisions).map(
                          ([category, metrics]) => [category, metrics ? { ...metrics } : metrics],
                      ),
                  )
                : undefined,
    });

    return {
        ...state,
        profiles: { ...state.profiles },
        engines: { ...state.engines },
        tactics: { ...state.tactics },
        health: { ...state.health },
        reserves: byPlayer((player) => ({ ...state.reserves[player] })),
        monsters: state.monsters.map(cloneMonster),
        obstacles: state.obstacles ? [...state.obstacles] : undefined,
        movementStagnation: { ...state.movementStagnation },
        attacksThisTurn: state.attacksThisTurn ? { ...state.attacksThisTurn } : undefined,
        experimentalRouteProgress: state.experimentalRouteProgress
            ? { ...state.experimentalRouteProgress }
            : undefined,
        antiStagnation: state.antiStagnation
            ? Object.fromEntries(
                  Object.entries(state.antiStagnation).map(([player, options]) => [
                      player,
                      options ? { ...options } : options,
                  ]),
              )
            : undefined,
        placementProtectionCache: state.placementProtectionCache
            ? { ...state.placementProtectionCache }
            : undefined,
        strategyWeights: forSearch
            ? state.strategyWeights
            : state.strategyWeights
              ? byPlayer((player) => ({ ...state.strategyWeights![player] }))
              : undefined,
        evaluationConfiguration: state.evaluationConfiguration
            ? {
                  ...state.evaluationConfiguration,
                  weights: { ...state.evaluationConfiguration.weights },
                  enabledComponents: [...state.evaluationConfiguration.enabledComponents],
              }
            : undefined,
        nextTurnDice: state.nextTurnDice ? { ...state.nextTurnDice } : undefined,
        expectiminimaxConfig: state.expectiminimaxConfig
            ? { ...state.expectiminimaxConfig }
            : undefined,
        actionRandom: state.actionRandom
            ? byPlayer((player) => state.actionRandom![player])
            : undefined,
        history: [],
        decisionTraces: forSearch ? undefined : state.decisionTraces,
        statistics: byPlayer(cloneStats),
    };
}

export function createStrategicSnapshot(
    state: MatchState,
    board: BoardDefinition,
    player: PlayerId,
): StrategicSnapshot {
    return {
        board,
        startingTerritory: state.startingTerritory,
        ...(state.obstacles?.length
            ? { blockedCells: state.obstacles.map(({ position }) => position) }
            : {}),
        health: state.health,
        initialHealth: Math.max(state.health[1], state.health[2], 1),
        monsters: state.monsters,
        reserves: state.reserves,
        profile: state.profiles[player],
        tactics: state.tactics,
        currentPlayer: player,
        turn: state.turn,
        ...(state.maxTurns === undefined ? {} : { maxTurns: state.maxTurns }),
        ...(state.monsterRoleOverrides ? { monsterRoleOverrides: state.monsterRoleOverrides } : {}),
        ...(state.strategyWeights ? { strategyWeights: state.strategyWeights[player] } : {}),
        ...(state.evaluationConfiguration
            ? { evaluationConfiguration: state.evaluationConfiguration }
            : {}),
    };
}

export function getBlockedCells(state: Pick<MatchState, "obstacles">, board: BoardDefinition): readonly Position[] {
    return state.obstacles?.length
        ? [...board.blockedCells, ...state.obstacles.map(({ position }) => position)]
        : board.blockedCells;
}

export function getPlayerMonsters(state: MatchState, player: PlayerId): PlacedMonster[] {
    return state.monsters.filter((monster) => monster.owner === player && monster.currentHp > 0);
}

export function canSpend(
    state: MatchState,
    player: PlayerId,
    symbol: keyof MatchState["reserves"][1],
    cost: number,
): boolean {
    return state.reserves[player][symbol] >= cost;
}

export function spend(
    state: MatchState,
    player: PlayerId,
    symbol: keyof MatchState["reserves"][1],
    cost: number,
): boolean {
    if (!canSpend(state, player, symbol, cost)) return false;
    state.reserves[player][symbol] -= cost;
    state.statistics[player].symbolsSpent[symbol] += cost;
    return true;
}
