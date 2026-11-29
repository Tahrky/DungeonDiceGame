import { getStartingPositions } from "../game/boards";
import { getOffenseValue, getSupportValue } from "../game/ai/monsterValue";
import { getGridDistance } from "../game/geometry";
import type { PlayerId } from "../types/GameTypes";
import { getAvailableAttackChoices } from "./combat/attackChoices";
import type { ScoredAction, StrategicDecisionContext } from "./strategicActions";
import { getPlayerMonsters } from "./matchState";

export type StrategicCriticalityLevel = "quiet" | "normal" | "high" | "critical";

export interface StrategicCriticality {
    level: StrategicCriticalityLevel;
    score: number;
    reasons: string[];
    immediateWinAvailable: boolean;
    immediateLossThreat: boolean;
    playerHealthThreatened: boolean;
    importantUnitThreatened: boolean;
    decisiveKillAvailable: boolean;
    tacticalOpportunity: boolean;
    decisionUncertainty: number;
}

interface ThreatSummary {
    immediateLoss: boolean;
    healthThreatened: boolean;
    importantUnitThreatened: boolean;
    decisiveKill: boolean;
}

function analyzeThreats(context: StrategicDecisionContext, player: PlayerId): ThreatSummary {
    const opponent = player === 1 ? 2 : 1;
    const previousPlayer = context.state.currentPlayer;
    let choices: ReturnType<typeof getAvailableAttackChoices>;
    try {
        context.state.currentPlayer = opponent;
        choices = getAvailableAttackChoices(
            context.state,
            context.board,
            undefined,
            false,
            true,
        );
    } finally {
        context.state.currentPlayer = previousPlayer;
    }

    const own = getPlayerMonsters(context.state, player);
    let healthThreatened = false;
    let importantUnitThreatened = false;
    let decisiveKill = false;
    for (const choice of choices) {
        if (
            choice.features.baseDamage > 0 &&
            choice.features.baseDamage >= context.state.health[player]
        ) {
            healthThreatened = true;
        }
        for (const monster of own) {
            const distance = getGridDistance(monster.position, choice.target);
            if (distance > 1 || !choice.features.damage) continue;
            const value =
                monster.currentHp * 2 +
                getOffenseValue(monster.monster) * 3 +
                getSupportValue(monster.monster);
            if (choice.features.damage >= monster.currentHp && value >= 8) {
                importantUnitThreatened = true;
            }
            if (choice.features.kills > 0) decisiveKill = true;
        }
    }
    const lostUnits = context.state.monsters.filter(
        (monster) => monster.owner === player && monster.currentHp <= 0,
    ).length;
    const eliminationLoss =
        lostUnits + Math.max(0, ...choices.map(({ features }) => features.kills)) >=
        context.state.monstersKilledForVictory;
    return {
        immediateLoss: healthThreatened || eliminationLoss,
        healthThreatened,
        importantUnitThreatened,
        decisiveKill,
    };
}

function normalizedUncertainty(candidates: readonly ScoredAction[]): number {
    const [first, second] = [...candidates]
        .sort((left, right) => right.score - left.score)
        .slice(0, 2);
    if (!first || !second) return 0;
    const scale = Math.max(1, Math.abs(first.score), Math.abs(second.score));
    return Math.max(0, 1 - Math.abs(first.score - second.score) / scale);
}

export function assessStrategicCriticality(
    context: StrategicDecisionContext,
    player: PlayerId,
    candidates: readonly ScoredAction[],
): StrategicCriticality {
    const opponent = player === 1 ? 2 : 1;
    const threat = analyzeThreats(context, player);
    const attacks = candidates.filter((candidate) => candidate.action.type === "attack");
    const immediateWinAvailable = attacks.some((candidate) => {
        if (candidate.action.type !== "attack") return false;
        const { features } = candidate.action.choice;
        return (
            (features.baseDamage > 0 && features.baseDamage >= context.state.health[opponent]) ||
            (context.state.monsters.filter(
                (monster) => monster.owner === opponent && monster.currentHp <= 0,
            ).length +
                features.kills >=
                context.state.monstersKilledForVictory)
        );
    });
    const decisiveKillAvailable = attacks.some(({ action }) =>
        action.type === "attack" ? action.choice.features.kills > 0 : false,
    );
    const tacticalOpportunity =
        decisiveKillAvailable ||
        candidates.some(
            ({ action }) =>
                action.type === "move" &&
                getGridDistance(
                    action.movement.position,
                    getStartingPositions(context.board)[opponent],
                ) <= 5,
        );
    const decisionUncertainty = normalizedUncertainty(candidates);
    const reasons: string[] = [];
    if (immediateWinAvailable) reasons.push("victoire immédiate disponible");
    if (threat.immediateLoss) reasons.push("défaite immédiate possible");
    if (threat.healthThreatened) reasons.push("base menacée");
    if (threat.importantUnitThreatened) reasons.push("unité importante exposée");
    if (decisiveKillAvailable) reasons.push("élimination décisive disponible");
    if (tacticalOpportunity) reasons.push("opportunité tactique");
    if (decisionUncertainty >= 0.9 && candidates.length > 1) {
        reasons.push("choix proches");
    }

    let score = decisionUncertainty * 0.2;
    if (tacticalOpportunity) score += 0.2;
    if (threat.importantUnitThreatened) score += 0.3;
    if (threat.healthThreatened || decisiveKillAvailable) score += 0.4;
    if (immediateWinAvailable || threat.immediateLoss) score = 1;
    const level: StrategicCriticalityLevel =
        immediateWinAvailable || threat.immediateLoss
            ? "critical"
            : score >= 0.65
              ? "high"
              : score >= 0.3
                ? "normal"
                : "quiet";
    return {
        level,
        score: Math.min(1, score),
        reasons,
        immediateWinAvailable,
        immediateLossThreat: threat.immediateLoss,
        playerHealthThreatened: threat.healthThreatened,
        importantUnitThreatened: threat.importantUnitThreatened,
        decisiveKillAvailable,
        tacticalOpportunity,
        decisionUncertainty,
    };
}
