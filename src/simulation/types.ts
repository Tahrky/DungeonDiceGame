import type { BoardDefinition } from "../game/boards";
import type { GameConfiguration } from "../game/gameConfiguration";
import type { BotDecisionOptions, BotEngineType } from "../game/botConfiguration";
export type { BotEngineType } from "../game/botConfiguration";
import type {
    DiceReserve,
    MonsterStatusEffect,
    MonsterTurnBuffs,
    PlayerId,
    Position,
    BoardObstacle,
    PlacedMonster,
} from "../types/GameTypes";

import type {
    BotProfile,
    BotStrategyWeightMap,
    BotStrategyWeights,
    TacticalAttackValue,
} from "../game/botStrategy";
import type { MonsterRole } from "../game/ai";
import type { TrainingFingerprint } from "./training/versioning";
import type { StrategicEvaluationBreakdown } from "../game/ai";
import type { StrategicEvaluationConfiguration } from "../game/ai";
import type { BotAction } from "./botAction";
import type { MatchState } from "./matchState";
import type { RootSearchStatus } from "./decisionRootSearch";
import type { DecisionPrincipalVariation } from "./decisionPrincipalVariation";

export type DecisionTraceLevel = "none" | "light" | "detailed" | "full";

export { BOT_PROFILES } from "../game/botStrategy";
export type { BotProfile, BotStrategyWeightMap } from "../game/botStrategy";

export interface ProfilePair {
    profile1: BotProfile;
    profile2: BotProfile;
}

export interface EnginePair {
    engine1: BotEngineType;
    engine2: BotEngineType;
}

export interface PlayerSimulationOptions {
    movementAttackCombos?: boolean;
    summonPlacementPairs?: boolean;
    expectiminimax?: boolean;
    expectiminimaxMaxDepth?: number;
    expectiminimaxBranchWidth?: number;
    expectiminimaxNodeBudget?: number;
    strategicTimeBudgetMs?: number;
    adaptiveSearchEnabled?: boolean;
    adaptiveDepthEnabled?: boolean;
    adaptiveWidthEnabled?: boolean;
    adaptiveBudgetEnabled?: boolean;
    maxAdaptiveNodeBudget?: number;
    reservedCriticalNodes?: number;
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
    experimentalRouteProgress?: boolean;
    antiStagnationEnabled?: boolean;
    antiStagnationThreshold?: 2 | 3 | 4;
    antiStagnationIntensity?: number;
}

export interface SimulationOptions extends BotDecisionOptions {
    games: number;
    seed: number;
    maxTurns: number;
    profile1: BotProfile;
    profile2: BotProfile;
    profilePairs?: readonly ProfilePair[];
    enginePairs?: readonly EnginePair[];
    engineTournament?: boolean;
    tournamentProfiles?: readonly BotProfile[];
    debug?: boolean;
    recordDecisionTraces?: boolean;
    decisionTraceLevel?: DecisionTraceLevel;
    playerOptions?: Partial<Record<PlayerId, PlayerSimulationOptions>>;
    measureTurnDurations?: boolean;
    lightweight?: boolean;
    aggregate?: boolean;
    strategyWeights?: BotStrategyWeightMap;
    configurationFile?: string;
    deck1?: string[];
    deck2?: string[];
}

export interface SimulationEvent {
    turn: number;
    player: PlayerId;
    type:
        "turn" | "dice" | "strategy" | "invocation" | "movement" | "attack" | "status" | "turnEnd";
    description: string;
    monsterId?: string;
    monsterTypeId?: string;
    monsterName?: string;
    attackName?: string;
    target?: string;
    cost?: number;
    damage?: number;
    targetsHit?: number;
    damageToMonsters?: number;
    damageToEnemies?: number;
    damageToAllies?: number;
    damageToBase?: number;
    overkillDamage?: number;
    criticalDamageBonus?: number;
    healingDone?: number;
    healingWaste?: number;
    effectsCleared?: number;
    buffsApplied?: number;
    cooldownReductionUsed?: number;
    camouflageTriggered?: boolean;
    camouflageSuppressed?: boolean;
    from?: Position;
    to?: Position;
    debug?: {
        situation: string;
        candidates: number;
        depth: number;
        positionsExplored: number;
        selectedAction: string;
    };
}

export type MctsNoActionReason =
    | "no-legal-action"
    | "player-state-mismatch"
    | "candidate-generation-empty"
    | "search-not-started"
    | "search-interrupted"
    | "no-root-child-visited"
    | "invalid-selected-action";

export interface MctsDiagnostics {
    turn: number;
    player: PlayerId;
    profile: BotProfile;
    phase: "strategic";
    resources: DiceReserve;
    selectionPolicy: "uct" | "puct";
    useHeuristicPriors: boolean;
    rolloutPolicy: "random" | "heuristic" | "epsilonGreedy" | "softmax";
    rewardMode: "heuristic" | "terminalOnly";
    rewardScale: number;
    progressiveWideningEnabled: boolean;
    progressiveWideningK: number;
    progressiveWideningAlpha: number;
    progressiveWideningInitialWidth: number;
    rootSearchSetupElapsedMs: number;
    rootActionGenerationElapsedMs: number;
    rootActionPreparationElapsedMs: number;
    rootActionSelectionElapsedMs: number;
    rolloutActionSelectionElapsedMs: number;
    rootActionGenerationInterrupted: boolean;
    fallbackActionElapsedMs: number;
    rootLegalActionCount: number;
    rootExpandedActionCount: number;
    rootVisitedActionCount: number;
    rootUnvisitedActionCount: number;
    rolloutCandidateActionCount: number;
    rolloutNoActionCount: number;
    noLegalActionCount: number;
    playerMismatchCount: number;
    invalidActionCount: number;
    searchInterruptedBeforeFirstExpansion: number;
    fallbackActionCount: number;
    forcedPassCount: number;
    treeForcedTurnTransitionCount: number;
    rolloutForcedTurnTransitionCount: number;
    priorMatchedActionCount: number;
    priorMissingMatchCount: number;
    priorSum: number;
    rootActionCategories: Record<string, number>;
    noActionReasons: Partial<Record<MctsNoActionReason, number>>;
}

export interface PlayerSimulationStats {
    summoned: number;
    summonedByMonster: Record<string, number>;
    attacks: number;
    damageDealt: number;
    monstersKilled: number;
    monstersLost: number;
    damageReceived: number;
    baseDamage: number;
    movements: number;
    symbolsSpent: DiceReserve;
    conversionLosses: number;
    turnsWithoutSummon: number;
    turnsWithoutAttack: number;
    turnsSinceLastAttack: number;
    antiStagnationTriggers: number;
    progressionActionsSelected: number;
    progressionActionsRejected: number;
    turnsWithoutProgressAvailable: number;
    turnsWithoutMovement: number;
    turnsWithoutUsefulAction: number;
    noLegalPlacementTurns: number;
    stagnantMonsterTurns: number;
    blockedInvocationAttempts: number;
    unreachableObjectives: number;
    actionsSkippedByReason: Record<string, number>;
    lastMonsterSummonTurn: number | null;
    ineffectiveActions: number;
    decisionsWithoutImpact: number;
    decisionTimeMs: number;
    positionsExplored: number;
    branchesExplored: number;
    maxSearchDepthReached: number;
    searchDecisions: number;
    decisionsChangedBySearch: number;
    searchNodes: number;
    nodesBeyondFirstThree: number;
    searchBudgetReached: number;
    transpositionsUsed: number;
    transpositionMisses: number;
    transpositionExactHits: number;
    transpositionBoundHits: number;
    transpositionCutoffs: number;
    transpositionMovesUsed: number;
    alphaBetaCutoffs: number;
    lateMoveReductions: number;
    lateMoveEligible: number;
    lateMoveVerifications: number;
    lateMoveVerificationSuccesses: number;
    lateMoveVerificationChanges: number;
    equivalentActionsRemoved: number;
    killerMovesUsed: number;
    killerMoveCutoffs: number;
    historyMovesUsed: number;
    historyMoveCutoffs: number;
    principalVariationMovesUsed: number;
    quiescenceNodes: number;
    quiescenceLeavesExamined: number;
    quiescenceLeavesEligible: number;
    quiescenceSearchesTriggered: number;
    quiescenceSearchesCompleted: number;
    quiescenceSearchesInterrupted: number;
    maxNodes: number;
    minNodes: number;
    chanceNodes: number;
    chanceOutcomes: number;
    leafNodes: number;
    evaluationTimeMs: number;
    actionGenerationTimeMs: number;
    transitionTimeMs: number;
    averageBranchingFactor: number;
    effectiveBranchingFactor: number;
    searchWorkUnits: number;
    candidateCategoryCounts?: Record<string, number>;
    engineDecisionComparisons?: {
        identicalToHeuristic: number;
        differentFromHeuristic: number;
        transitions: Record<string, number>;
        immediateWinsMissed: number;
    };
    hashingTimeMs: number;
    transpositionLookupTimeMs: number;
    diversificationTimeMs: number;
    lateMoveTimeMs: number;
    contextCacheRequests: number;
    contextCacheHits: number;
    contextCacheMisses: number;
    contextCacheCollisions: number;
    contextKeyTimeMs: number;
    contextLookupTimeMs: number;
    contextCalculationTimeMs: number;
    contextCalculationTimeSavedMs: number;
    evaluationCacheHits: number;
    evaluationCacheMisses: number;
    mctsDecisions?: number;
    mctsIterations?: number;
    mctsIterationBudget?: number;
    mctsTimeBudgetMs?: number;
    mctsElapsedMs?: number;
    mctsDecisionNodes?: number;
    mctsChanceNodes?: number;
    mctsRollouts?: number;
    mctsRolloutsInterrupted?: number;
    mctsRolloutsDiscarded?: number;
    mctsRolloutActions?: number;
    mctsRolloutTurns?: number;
    mctsDepthReached?: number;
    mctsRootActionCount?: number;
    mctsRootActionsVisited?: number;
    mctsRootActionsRepeated?: number;
    mctsRootActionsUnvisited?: number;
    mctsPuctSelections?: number;
    mctsPriorEntropy?: number;
    mctsRootLegalActions?: number;
    mctsRootExpandedActions?: number;
    mctsRolloutCandidates?: number;
    mctsRolloutNoActions?: number;
    mctsNoLegalActions?: number;
    mctsPlayerMismatches?: number;
    mctsInvalidActions?: number;
    mctsSearchInterruptedBeforeFirstExpansion?: number;
    mctsFallbackActions?: number;
    mctsForcedPasses?: number;
    mctsTreeForcedTurnTransitions?: number;
    mctsRolloutForcedTurnTransitions?: number;
    mctsPriorMatchedActions?: number;
    mctsPriorMissingMatches?: number;
    mctsNoActionReasons?: Partial<Record<MctsNoActionReason, number>>;

    strategicDecisions?: Partial<
        Record<
            "convert" | "summon" | "move" | "attack",
            {
                decisions: number;
                candidates: number;
                nodes: number;
                maxDepth: number;
                pruned: number;
                changedFromHeuristic: number;
                selectedScore: number;
                decisionTimeMs: number;
                candidateGenerated?: number;
                candidateScored?: number;
                statesCloned?: number;
                evaluations?: number;
                routeAnalyses?: number;
                cacheHits?: number;
                cacheMisses?: number;
                quiescenceCalls?: number;
                evaluationTimeMs?: number;
                actionGenerationTimeMs?: number;
                transitionTimeMs?: number;
                evaluationCacheHits?: number;
                evaluationCacheMisses?: number;
            }
        >
    >;
}

export interface FinalBoard {
    width: number;
    height: number;
    rows: string[];
    legend: Array<{ symbol: string; meaning: string }>;
}

export interface FinalMonster {
    id: string;
    monsterId: string;
    name: string;
    symbol: string;
    owner: PlayerId;
    hp: number;
    maxHp: number;
    position: Position;
    cells: Position[];
    statusEffects: MonsterStatusEffect[];
    isCamouflaged?: boolean;
    turnBuffs?: MonsterTurnBuffs;
}

export interface MatchResult {
    id: number;
    seed: number;
    startingPlayer: PlayerId;
    profiles: Record<PlayerId, BotProfile>;
    engines?: Record<PlayerId, BotEngineType>;
    decks: Record<PlayerId, string[]>;
    winner: PlayerId | null;
    finishReason: "baseDestroyed" | "monstersEliminated" | "turnLimit";
    turns: number;
    playerHealth: Record<PlayerId, number>;
    statistics: Record<PlayerId, PlayerSimulationStats>;
    finalBoard?: FinalBoard;
    finalMonsters?: FinalMonster[];
    remainingResources: Record<PlayerId, DiceReserve>;
    history?: SimulationEvent[];
    decisionTraces?: TacticalDecisionTrace[];
    turnDurationsMs?: Record<PlayerId, number[]>;
}

export interface TacticalDecisionTrace {
    schemaVersion?: 2;
    turn: number;
    player: PlayerId;
    action: "convert" | "summon" | "move" | "attack" | "endTurn";
    candidates: Array<{
        attackerMonsterId: string;
        attackIndex: number;
        target: Position;
        category?: string;
        features: TacticalAttackValue;
        score: number;
        mctsVisits?: number;
        mctsPrior?: number;
        routeProgress?: number;
        searchScore?: number;
        searchRank?: number;
        rootSearchStatus?: RootSearchStatus;
        rank?: number;
        actionType?: "convert" | "summon" | "move" | "attack";
        selected?: boolean;
        summary?: string;
        selectedIndex?: number;
        action?: Exclude<BotAction, { type: "roll" | "endTurn" }>;
    }>;
    selectedIndex: number;
    searchScore?: number;
    snapshot?: DecisionTraceSnapshot;
    searchSummary?: DecisionSearchSummary;
    principalVariation?: DecisionPrincipalVariation;
    performance?: StrategicDecisionPerformance;
    criticality?: "quiet" | "normal" | "high" | "critical";
    criticalityScore?: number;
    criticalityReasons?: string[];
    searchConfiguration?: {
        maxDepth: number;
        branchWidth: number;
        nodeBudget: number;
        timeBudgetMs?: number;
        criticality: "quiet" | "normal" | "high" | "critical";
        usedReserve: boolean;
    };
}

export interface DecisionSearchSummary {
    depthReached: number;
    nodes: number;
    workUnits: number;
    pruned: number;
    nodeBudget: number;
    nominalNodeBudget?: number;
    workBudget?: number;
    interrupted: boolean;
    mctsIterations?: number;
    mctsIterationBudget?: number;
    mctsRollouts?: number;
    mctsRolloutsInterrupted?: number;
    mctsRolloutsDiscarded?: number;
    mctsDecisionNodes?: number;
    mctsChanceNodes?: number;
    mctsElapsedMs?: number;
    mctsTimeBudgetMs?: number;
    mctsRootActionCount?: number;
    mctsRootActionsVisited?: number;
    mctsRootActionsRepeated?: number;
    mctsRootActionsUnvisited?: number;
    mctsPuctSelections?: number;
    mctsPriorEntropy?: number;
    mctsDiagnostics?: MctsDiagnostics;
    mctsRolloutMeanActions?: number;
    mctsRolloutMeanTurns?: number;
    mctsStopReason?: "iterations" | "timeBudget" | "treeLimit" | "cancelled" | "noLegalActions";
    limitReason?: "nodes" | "work" | "time";
    workBreakdown?: {
        candidateGenerated: number;
        candidateScored: number;
        statesCloned: number;
        evaluations: number;
    };
}

export interface DecisionTraceSnapshot {
    schemaVersion: 2;
    engineVersion: string;
    versions?: {
        rules: string;
        simulator: string;
        evaluation: string;
    };
    matchId: number;
    seed: number;
    turn: number;
    player: PlayerId;
    board: BoardDefinition;
    configuration: GameConfiguration;
    decks: Record<PlayerId, string[]>;
    options: SimulationOptions;
    turnProgress: DecisionTurnProgress;
    statistics: Record<PlayerId, PlayerSimulationStats>;
    randomState: {
        dice?: number;
        actions: Partial<Record<PlayerId, number>>;
    };
    state: {
        currentPlayer: PlayerId;
        startingPlayer?: PlayerId;
        turn: number;
        maxTurns?: number;
        profiles: Record<PlayerId, BotProfile>;
        engines?: Record<PlayerId, BotEngineType>;
        tactics: Record<PlayerId, string>;
        strategyWeights?: Record<PlayerId, Readonly<BotStrategyWeights>>;
        health: Record<PlayerId, number>;
        reserves: Record<PlayerId, DiceReserve>;
        monsters: PlacedMonster[];
        obstacles?: readonly BoardObstacle[];
        movementStagnation: Record<string, number>;
        nextMonsterId: number;
        monstersKilledForVictory: number;
        allowBaseAttackOnSummonTurn: boolean;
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
        nextTurnDice?: {
            count: number;
            removeInvocationDiceWhenNoMonsters: boolean;
            maxMonstersPerPlayer: number;
        };
        monsterRoleOverrides?: Record<string, Partial<Record<MonsterRole, number>>>;
        searchOptimizations?: MatchState["searchOptimizations"];
        candidateDiversification?: MatchState["candidateDiversification"];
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
        experimentalRouteProgress?: Partial<Record<PlayerId, boolean>>;
        antiStagnation?: MatchState["antiStagnation"];
    };
}

export interface DecisionTurnProgress {
    decisions: number;
    seenPositions: string[];
    summoned: number;
    attacks: number;
    movements: number;
}

export interface StrategicDecisionPerformance {
    candidateGenerated: number;
    candidateScored: number;
    statesCloned: number;
    evaluations: number;
    routeAnalyses: number;
    cacheHits: number;
    cacheMisses: number;
    searchTimeMs: number;
    quiescenceCalls: number;
    evaluationTimeMs: number;
    actionGenerationTimeMs: number;
    transitionTimeMs: number;
    evaluationCacheHits: number;
    evaluationCacheMisses: number;
    candidateCategories: Record<string, number>;
    candidateGeneration?: {
        raw: Record<string, number>;
        validated: Record<string, number>;
        rejected: Record<string, number>;
    };
    placementSearch?: {
        tested: number;
        legal: number;
        deduplicated: number;
    };
    hashingTimeMs: number;
    transpositionLookupTimeMs: number;
    diversificationTimeMs: number;
    lateMoveTimeMs: number;
    contextCacheRequests: number;
    contextCacheHits: number;
    contextCacheMisses: number;
    contextCacheCollisions: number;
    contextKeyTimeMs: number;
    contextLookupTimeMs: number;
    contextCalculationTimeMs: number;
    contextCalculationTimeSavedMs: number;
    evaluationBreakdown?: StrategicEvaluationBreakdown;
}

export interface SimulationBatchResult {
    schemaVersion: 1;
    createdAt: string;
    fingerprint?: TrainingFingerprint;
    options: Omit<SimulationOptions, "deck1" | "deck2"> & {
        deck1?: string[];
        deck2?: string[];
    };
    configuration: GameConfiguration;
    board: BoardDefinition;
    summary: {
        matches: number;
        wins: Record<PlayerId, number>;
        winsByStartingPlayer: Record<PlayerId, number>;
        draws: number;
        averageTurns: number;
        winsByProfile: Partial<Record<BotProfile, number>>;
    };
    matches: MatchResult[];
    aggregate?: {
        records: Array<
            Pick<
                MatchResult,
                | "id"
                | "seed"
                | "startingPlayer"
                | "profiles"
                | "engines"
                | "winner"
                | "finishReason"
                | "turns"
            >
        >;
    };
}

export type SimulationChunkResult = Pick<
    SimulationBatchResult,
    "schemaVersion" | "createdAt" | "summary" | "matches" | "aggregate"
>;
