import type { BoardDefinition } from "../../game/boards";
import type { DiceReserve, Monster, PlayerId } from "../../types/GameTypes";
import type { OutcomeRate } from "../statistics";
import type {
    BotProfile,
    BotEngineType,
    FinalBoard,
    FinalMonster,
    SimulationEvent,
} from "../types";

export interface AnalyzablePlayerStats {
    summoned: number;
    summonedByMonster: Record<string, number>;
    attacks: number;
    symbolsSpent?: DiceReserve;
    conversionLosses?: number;
    turnsWithoutSummon?: number;
    turnsWithoutAttack?: number;
    turnsWithoutMovement?: number;
    turnsWithoutUsefulAction?: number;
    noLegalPlacementTurns?: number;
    stagnantMonsterTurns?: number;
    blockedInvocationAttempts?: number;
    unreachableObjectives?: number;
    actionsSkippedByReason?: Record<string, number>;
    lastMonsterSummonTurn?: number | null;
    damageDealt: number;
    monstersKilled: number;
    monstersLost?: number;
    damageReceived?: number;
    baseDamage: number;
    movements: number;
    unusedResources?: DiceReserve;
    ineffectiveActions?: number;
    decisionsWithoutImpact?: number;
    decisionTimeMs?: number;
    positionsExplored?: number;
    branchesExplored?: number;
    maxSearchDepthReached?: number;
    searchDecisions?: number;
    decisionsChangedBySearch?: number;
    searchNodes?: number;
    searchBudgetReached?: number;
    transpositionsUsed?: number;
    transpositionMisses?: number;
    transpositionExactHits?: number;
    transpositionBoundHits?: number;
    transpositionCutoffs?: number;
    transpositionMovesUsed?: number;
    alphaBetaCutoffs?: number;
    lateMoveReductions?: number;
    lateMoveEligible?: number;
    lateMoveVerifications?: number;
    lateMoveVerificationSuccesses?: number;
    lateMoveVerificationChanges?: number;
    equivalentActionsRemoved?: number;
    killerMovesUsed?: number;
    killerMoveCutoffs?: number;
    historyMovesUsed?: number;
    historyMoveCutoffs?: number;
    principalVariationMovesUsed?: number;
    quiescenceNodes?: number;
    quiescenceLeavesExamined?: number;
    quiescenceLeavesEligible?: number;
    quiescenceSearchesTriggered?: number;
    quiescenceSearchesCompleted?: number;
    quiescenceSearchesInterrupted?: number;
    maxNodes?: number;
    minNodes?: number;
    chanceNodes?: number;
    chanceOutcomes?: number;
    leafNodes?: number;
    evaluationTimeMs?: number;
    actionGenerationTimeMs?: number;
    transitionTimeMs?: number;
    averageBranchingFactor?: number;
    effectiveBranchingFactor?: number;
    searchWorkUnits?: number;
    contextCacheRequests?: number;
    contextCacheHits?: number;
    contextCacheMisses?: number;
    contextCacheCollisions?: number;
    contextKeyTimeMs?: number;
    contextLookupTimeMs?: number;
    contextCalculationTimeMs?: number;
    contextCalculationTimeSavedMs?: number;
    candidateCategoryCounts?: Record<string, number>;
    engineDecisionComparisons?: {
        identicalToHeuristic: number;
        differentFromHeuristic: number;
        transitions: Record<string, number>;
        immediateWinsMissed: number;
    };
    hashingTimeMs?: number;
    transpositionLookupTimeMs?: number;
    diversificationTimeMs?: number;
    lateMoveTimeMs?: number;
    evaluationCacheHits?: number;
    evaluationCacheMisses?: number;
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
    mctsNoActionReasons?: Record<string, number>;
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

export type AnalyzableFinalMonster = Pick<
    FinalMonster,
    "id" | "monsterId" | "name" | "owner" | "hp" | "maxHp" | "position"
> & { symbol?: string };

export interface AnalyzableMatch {
    id: number;
    seed: number;
    startingPlayer: PlayerId;
    profiles: Record<PlayerId, BotProfile>;
    engines?: Record<PlayerId, BotEngineType>;
    decks: Record<PlayerId, string[]>;
    winner: PlayerId | null;
    finishReason: "baseDestroyed" | "monstersEliminated" | "turnLimit";
    turns: number;
    statistics: Record<PlayerId, AnalyzablePlayerStats>;
    remainingResources: Record<PlayerId, DiceReserve>;
    finalBoard?: FinalBoard;
    finalMonsters?: AnalyzableFinalMonster[];
    history?: SimulationEvent[];
    decisionTraces?: Array<{
        turn: number;
        player: PlayerId;
        action: "convert" | "summon" | "move" | "attack" | "endTurn";
        selectedIndex: number;
        searchScore?: number;
        performance?: {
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
        };
    }>;
}

export interface SimulationData {
    configuration: SimulationAnalysisConfiguration;
    board: BoardDefinition;
    matches: AnalyzableMatch[];
}

export type AnalyzableMonster = Pick<Monster, "id" | "name" | "symbol" | "color">;

export interface SimulationAnalysisConfiguration {
    monsters: AnalyzableMonster[];
}

export interface MonsterAttackUsage {
    name: string;
    uses: number;
}

export interface MonsterAnalysis {
    id: string;
    name: string;
    appearances: number;
    matchesSeen: number;
    totalDamage: number;
    directDamage: number;
    damageOverTime: number;
    attacks: number;
    attacksWithDamage: number;
    kills: number;
    movements: number;
    averageMovements: number;
    averageFirstInvocationTurn: number | null;
    resourceCosts: DiceReserve | null;
    attackUsage: MonsterAttackUsage[];
}

export type MatchMonsterAnalysis = AnalyzableFinalMonster & {
    attacks: number;
    totalDamage: number;
    movements: number;
    attackUsage: MonsterAttackUsage[];
};

export interface SimulationAnalytics {
    monsters: MonsterAnalysis[];
    averageTurns: number;
    averageDeployments: Record<PlayerId, number>;
    winsByPlayer: Record<PlayerId, number>;
    playerOutcomes: Record<PlayerId, OutcomeRate>;
    startingPlayerOutcomes: Record<PlayerId, OutcomeRate>;
    profileOutcomes: Partial<Record<BotProfile, OutcomeRate>>;
    winsByFinishReason: { baseDestroyed: number; monstersEliminated: number };
    turnLimitMatches: number;
    draws: number;
    turnDistribution: Array<{ turns: number; matches: number }>;
    winsByProfile: Partial<Record<BotProfile, number>>;
    averageMonstersLost: Record<PlayerId, number>;
    averageDamageReceived: Record<PlayerId, number>;
    averageRemainingResources: Record<PlayerId, number>;
    averageSymbolsSpent: Record<PlayerId, DiceReserve | null>;
    averageConversionLosses: Record<PlayerId, number | null>;
    averageDecisionTimeMs: Record<PlayerId, number>;
    averagePositionsExplored: Record<PlayerId, number>;
}

export interface ProfileAnalytics {
    matchCount: number;
    averageTurns: number | null;
    winRate: number | null;
    winsByPlayer: Record<PlayerId, number>;
    winsByFinishReason: { baseDestroyed: number; monstersEliminated: number };
    draws: number;
    turnDistribution: Array<{ turns: number; matches: number }>;
    monsters: MonsterAnalysis[];
    hasDetailedHistory: boolean;
}
