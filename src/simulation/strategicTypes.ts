import type { BoardDefinition } from "../game/boards";
import type { GameConfiguration } from "../game/gameConfiguration";
import type { Monster, PlayerId } from "../types/GameTypes";
import type { BotAction } from "./botAction";
import type { MatchState } from "./matchState";

export type StrategicBotAction = Exclude<BotAction, { type: "roll" | "endTurn" }>;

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
}

export interface ScoredAction {
    action: StrategicBotAction;
    score: number;
}
