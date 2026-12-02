import type { BoardDefinition } from "../game/boards";
import type { GameConfiguration } from "../game/gameConfiguration";
import type { Monster, PlayerId } from "../types/GameTypes";
import type { BotAction } from "./botAction";
import type { MatchState } from "./matchState";
import type { StrategicEvaluationBreakdown } from "../game/ai";
import type { PlacementSearchDiagnostics } from "../game/placementSearchContext";

export type StrategicBotAction = Exclude<BotAction, { type: "roll" | "endTurn" }>;

export type StrategicCandidateCategory =
    | "defense"
    | "tactical"
    | "attack"
    | "movement"
    | "summon"
    | "convert";

export interface CandidateGenerationCounts {
    raw: Partial<Record<StrategicCandidateCategory, number>>;
    validated: Partial<Record<StrategicCandidateCategory, number>>;
    rejected: Partial<Record<StrategicCandidateCategory, number>>;
}

export interface CandidateDiversificationOptions {
    enabled: boolean;
    minCategories: number;
    maxCandidatesPerCategory: number;
    protectTacticalActions: boolean;
    categoryPriority: readonly StrategicCandidateCategory[];
}

export const DEFAULT_CANDIDATE_DIVERSIFICATION: Readonly<CandidateDiversificationOptions> = {
    enabled: true,
    minCategories: 2,
    maxCandidatesPerCategory: 4,
    protectTacticalActions: true,
    categoryPriority: ["tactical", "defense", "attack", "summon", "movement", "convert"],
};

export interface StrategicDecisionContext {
    state: MatchState;
    configuration: GameConfiguration;
    board: BoardDefinition;
    deckMonsters: Record<PlayerId, Monster[]>;
    performance?: StrategicPerformanceCounters;
    shouldStop?: () => boolean;
    diversifyCandidates?: boolean;
    fastSearchCandidates?: boolean;
    searchBranchWidthLimit?: number;
    diversificationOptions?: CandidateDiversificationOptions;
    searchRootAction?: StrategicBotAction;
    onOpponentSearchAction?: (
        rootAction: StrategicBotAction,
        context: StrategicDecisionContext,
        action: StrategicBotAction,
        value: number,
    ) => void;
}

export interface StrategicPerformanceCounters {
    candidateGenerated: number;
    candidateScored: number;
    statesCloned: number;
    evaluations: number;
    routeAnalyses?: number;
    cacheHits?: number;
    cacheMisses?: number;
    quiescenceCalls?: number;
    evaluationTimeMs?: number;
    actionGenerationTimeMs?: number;
    transitionTimeMs?: number;
    evaluationCache?: Map<string, number>;
    evaluationCacheHits?: number;
    evaluationCacheMisses?: number;
    candidateCategories?: Record<string, number>;
    candidateGeneration?: CandidateGenerationCounts;
    placementSearch?: PlacementSearchDiagnostics;
    hashingTimeMs?: number;
    transpositionLookupTimeMs?: number;
    diversificationTimeMs?: number;
    lateMoveTimeMs?: number;
    lastEvaluationBreakdown?: StrategicEvaluationBreakdown;
    contextCacheRequests?: number;
    contextCacheHits?: number;
    contextCacheMisses?: number;
    contextCacheCollisions?: number;
    contextKeyTimeMs?: number;
    contextLookupTimeMs?: number;
    contextCalculationTimeMs?: number;
    contextCalculationTimeSavedMs?: number;
}

export interface ScoredAction {
    action: StrategicBotAction;
    score: number;
    mctsVisits?: number;
    mctsPrior?: number;
}
