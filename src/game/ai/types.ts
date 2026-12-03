import type { BotProfile, BotStrategyWeights, BotTactic } from "../botStrategy";
import type { BoardDefinition } from "../boards";
import type { DiceReserve, PlacedMonster, PlayerId, Position } from "../../types/GameTypes";
import type { StrategicEvaluationConfiguration } from "./strategicEvaluation";
import type { MonsterRole } from "./strategicContext";

export interface StrategicSnapshot {
    board: BoardDefinition;
    startingTerritory?: boolean;
    blockedCells?: readonly Position[];
    health: Record<PlayerId, number>;
    initialHealth: number;
    monsters: readonly PlacedMonster[];
    reserves: Record<PlayerId, DiceReserve>;
    profile: BotProfile;
    tactics: Record<PlayerId, BotTactic>;
    currentPlayer: PlayerId;
    turn: number;
    maxTurns?: number;
    monsterRoleOverrides?: Record<string, Partial<Record<MonsterRole, number>>>;
    strategyWeights?: Readonly<BotStrategyWeights>;
    evaluationConfiguration?: Readonly<StrategicEvaluationConfiguration>;
}

export interface RoleAssignment {
    monsterId: string;
    role: "advance" | "hold" | "defend" | "intercept" | "support" | "patrol";
    target?: Position;
}
