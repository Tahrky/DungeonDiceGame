import { getStartingPositions } from "../boards";
import { getGridDistance, positionKey } from "../geometry";
import { opposingPlayer } from "../matchRules";
import { getPlayerTerritory } from "../territory";
import { getAttackZoneOptions, getBuffedAttackCost } from "../monsterActions";
import type { PlayerId, PlacedMonster } from "../../types/GameTypes";
import { livingMonsters } from "./common";
import { getOffenseValue, getSupportValue } from "./monsterValue";
import type { StrategicSnapshot } from "./types";
import { analyzeStrategicContext, type StrategicContextAnalysis } from "./strategicContext";

export const STRATEGIC_EVALUATION_COMPONENTS = [
    "base",
    "military",
    "positioning",
    "offense",
    "defense",
    "economy",
    "futurePotential",
] as const;

export type StrategicEvaluationComponent = (typeof STRATEGIC_EVALUATION_COMPONENTS)[number];
export type StrategicEvaluationWeights = Record<StrategicEvaluationComponent, number>;

export interface StrategicEvaluationConfiguration {
    mode: "historical" | "decomposed";
    weights: StrategicEvaluationWeights;
    enabledComponents: readonly StrategicEvaluationComponent[];
    contextFeatures?: Readonly<StrategicContextFeatures>;
    contextCacheMode?: "off" | "on" | "verify";
}

export interface StrategicContextFeatures {
    territory: boolean;
    roles: boolean;
    synergies: boolean;
    nonLinearBase: boolean;
    contextualRisk: boolean;
    endgameAcceleration: boolean;
}

export const DEFAULT_STRATEGIC_CONTEXT_FEATURES: Readonly<StrategicContextFeatures> = Object.freeze(
    {
        territory: true,
        roles: true,
        synergies: false,
        nonLinearBase: true,
        contextualRisk: true,
        endgameAcceleration: true,
    },
);

export interface StrategicEvaluationContribution {
    raw: number;
    weight: number;
    contribution: number;
}

export interface StrategicEvaluationBreakdown {
    terminal: number;
    components: Record<StrategicEvaluationComponent, StrategicEvaluationContribution>;
    total: number;
    context?: StrategicContextAnalysis;
}

export const DEFAULT_STRATEGIC_EVALUATION_WEIGHTS: Readonly<StrategicEvaluationWeights> =
    Object.freeze(
        Object.fromEntries(
            STRATEGIC_EVALUATION_COMPONENTS.map((component) => [component, 1]),
        ) as StrategicEvaluationWeights,
    );

export const DEFAULT_STRATEGIC_EVALUATION_CONFIGURATION: Readonly<StrategicEvaluationConfiguration> =
    Object.freeze({
        mode: "historical",
        weights: DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
        enabledComponents: STRATEGIC_EVALUATION_COMPONENTS,
        contextFeatures: DEFAULT_STRATEGIC_CONTEXT_FEATURES,
    });

const TERMINAL_SCORE = 100_000;

function normalizedDifference(own: number, opponent: number, scale: number): number {
    return Math.tanh((own - opponent) / Math.max(scale, 1));
}

function armyValue(monsters: readonly PlacedMonster[]): number {
    return monsters.reduce((total, monster) => {
        const healthRatio = monster.currentHp / Math.max(1, monster.monster.hp);
        const staticValue =
            getOffenseValue(monster.monster) * 1.5 + getSupportValue(monster.monster);
        return total + staticValue * (0.35 + healthRatio * 0.65);
    }, 0);
}

function territoryValue(
    snapshot: StrategicSnapshot,
    monsters: readonly PlacedMonster[],
    player: PlayerId,
): number {
    return new Set(
        getPlayerTerritory(snapshot.board, monsters, player, snapshot.startingTerritory).map(
            positionKey,
        ),
    ).size;
}

function affordableThreat(
    snapshot: StrategicSnapshot,
    player: PlayerId,
    opponent: PlayerId,
): { base: number; units: number } {
    let base = 0;
    let units = 0;
    const targets = livingMonsters(snapshot, opponent);
    const enemyBase = getStartingPositions(snapshot.board)[opponent];
    for (const monster of livingMonsters(snapshot, player)) {
        for (const [attackIndex, attack] of monster.monster.attacks.entries()) {
            if (
                (monster.attacksUsedThisTurn ?? 0) >= (monster.monster.attackActionsPerTurn ?? 1) ||
                (monster.attackUsesThisTurn[attackIndex] ?? 0) >= (attack.usesPerTurn ?? 1) ||
                (monster.attackCooldowns[attackIndex] ?? 0) > 0 ||
                snapshot.reserves[player].attack < getBuffedAttackCost(monster, attack)
            ) {
                continue;
            }
            for (const zone of getAttackZoneOptions(
                monster.position,
                monster.facing,
                attack.pattern,
                attack.targetsSelf,
            )) {
                if (attack.targetsAlliesOnly) continue;
                if (zone.cells.some((cell) => cell.x === enemyBase.x && cell.y === enemyBase.y)) {
                    base += attack.damage * 1.5;
                }
                for (const target of targets) {
                    if (
                        !zone.cells.some((cell) =>
                            target.cells.some((owned) => owned.x === cell.x && owned.y === cell.y),
                        )
                    ) {
                        continue;
                    }
                    units +=
                        attack.damage +
                        (attack.damage >= target.currentHp ? 3 : 0) +
                        (attack.statusEffect ? 0.5 : 0);
                }
            }
        }
    }
    return { base, units };
}

function defenseValue(snapshot: StrategicSnapshot, player: PlayerId): number {
    const ownBase = getStartingPositions(snapshot.board)[player];
    return livingMonsters(snapshot, player).reduce((score, monster) => {
        const distance = getGridDistance(monster.position, ownBase);
        return score + monster.currentHp * Math.max(0, 1 - distance / 7);
    }, 0);
}

function economyValue(snapshot: StrategicSnapshot, player: PlayerId): number {
    const reserve = snapshot.reserves[player];
    const own = livingMonsters(snapshot, player);
    const usableAttack = own.some((monster) =>
        monster.monster.attacks.some(
            (attack) => reserve.attack >= getBuffedAttackCost(monster, attack),
        ),
    )
        ? reserve.attack
        : 0;
    const usefulInvocation =
        own.length === 0 && reserve.invocation > 0 ? reserve.invocation * 1.5 : reserve.invocation;
    return usableAttack * 1.25 + usefulInvocation + reserve.movement * 0.75;
}

function futureValue(snapshot: StrategicSnapshot, player: PlayerId): number {
    const reserve = snapshot.reserves[player];
    return livingMonsters(snapshot, player).reduce(
        (score, monster) =>
            score +
            Math.min(reserve.movement, monster.monster.movementRange) * 0.75 +
            monster.monster.attacks.filter((_, index) => (monster.attackCooldowns[index] ?? 0) <= 1)
                .length *
                0.5,
        0,
    );
}

function componentValues(
    snapshot: StrategicSnapshot,
    configuration: StrategicEvaluationConfiguration,
    context: StrategicContextAnalysis,
): Record<StrategicEvaluationComponent, number> {
    const player = snapshot.currentPlayer;
    const opponent = opposingPlayer(player);
    const own = livingMonsters(snapshot, player);
    const enemies = livingMonsters(snapshot, opponent);
    const ownBaseHealth = snapshot.health[player];
    const enemyBaseHealth = snapshot.health[opponent];
    const ownBase = getStartingPositions(snapshot.board)[player];
    const enemyBase = getStartingPositions(snapshot.board)[opponent];
    const ownArmy = armyValue(own);
    const enemyArmy = armyValue(enemies);
    const ownPosition =
        territoryValue(snapshot, own, player) +
        own.reduce(
            (score, monster) =>
                score + Math.max(0, 8 - getGridDistance(monster.position, enemyBase)) * 0.25,
            0,
        );
    const enemyPosition =
        territoryValue(snapshot, enemies, opponent) +
        enemies.reduce(
            (score, monster) =>
                score + Math.max(0, 8 - getGridDistance(monster.position, ownBase)) * 0.25,
            0,
        );
    const ownThreat = affordableThreat(snapshot, player, opponent);
    const enemyThreat = affordableThreat(snapshot, opponent, player);
    const features = {
        ...DEFAULT_STRATEGIC_CONTEXT_FEATURES,
        ...configuration.contextFeatures,
    };
    const ownBaseRisk = (1 - ownBaseHealth / Math.max(1, snapshot.initialHealth)) ** 2;
    const enemyBaseRisk = (1 - enemyBaseHealth / Math.max(1, snapshot.initialHealth)) ** 2;
    const profileDefense =
        snapshot.profile === "defensive" || snapshot.tactics[player] === "defense"
            ? 1.25
            : snapshot.profile === "offensive" || snapshot.tactics[player] === "offense"
              ? 0.85
              : 1;
    const riskMultiplier =
        context.riskLevel === "comeback" ? 1.2 : context.riskLevel === "protect" ? 0.9 : 1;
    const endgameMultiplier =
        context.turnsRemaining === null
            ? 1
            : Math.max(0.15, Math.min(1, context.turnsRemaining / 5));

    return {
        base:
            (features.nonLinearBase
                ? enemyBaseRisk - ownBaseRisk
                : normalizedDifference(ownBaseHealth, enemyBaseHealth, snapshot.initialHealth)) +
            normalizedDifference(ownThreat.base, enemyThreat.base, 6) * 0.5,
        military:
            normalizedDifference(ownArmy, enemyArmy, Math.max(ownArmy, enemyArmy, 8)) +
            (features.synergies
                ? normalizedDifference(context.synergy[player], context.synergy[opponent], 5) * 0.2
                : 0) +
            (features.roles
                ? normalizedDifference(
                      new Set(context.roles[player].flatMap(({ dominantRoles }) => dominantRoles))
                          .size,
                      new Set(context.roles[opponent].flatMap(({ dominantRoles }) => dominantRoles))
                          .size,
                      4,
                  ) * 0.1
                : 0),
        positioning: normalizedDifference(
            ownPosition +
                (features.territory ? context.territory.territorialScore[player] * 0.75 : 0),
            enemyPosition +
                (features.territory ? context.territory.territorialScore[opponent] * 0.75 : 0),
            14,
        ),
        offense:
            normalizedDifference(ownThreat.units, enemyThreat.units, 12) *
            (features.contextualRisk ? riskMultiplier : 1),
        defense:
            normalizedDifference(
                defenseValue(snapshot, player),
                defenseValue(snapshot, opponent),
                8,
            ) * (features.contextualRisk ? profileDefense : 1),
        economy: normalizedDifference(
            economyValue(snapshot, player),
            economyValue(snapshot, opponent),
            6,
        ),
        futurePotential:
            normalizedDifference(
                futureValue(snapshot, player),
                futureValue(snapshot, opponent),
                6,
            ) * (features.endgameAcceleration ? endgameMultiplier : 1),
    };
}

export function evaluateStrategicStateDecomposed(
    snapshot: StrategicSnapshot,
    configuration: StrategicEvaluationConfiguration,
): StrategicEvaluationBreakdown {
    const player = snapshot.currentPlayer;
    const opponent = opposingPlayer(player);
    const terminal =
        snapshot.health[opponent] <= 0
            ? TERMINAL_SCORE
            : snapshot.health[player] <= 0
              ? -TERMINAL_SCORE
              : 0;
    const context = analyzeStrategicContext(snapshot, configuration.contextCacheMode ?? "off");
    const values = componentValues(snapshot, configuration, context);
    const components = Object.fromEntries(
        STRATEGIC_EVALUATION_COMPONENTS.map((component) => {
            const enabled = configuration.enabledComponents.includes(component);
            const raw = terminal === 0 && enabled ? values[component] : 0;
            const weight = configuration.weights[component];
            return [component, { raw, weight, contribution: raw * weight }];
        }),
    ) as StrategicEvaluationBreakdown["components"];
    return {
        terminal,
        components,
        total:
            terminal +
            STRATEGIC_EVALUATION_COMPONENTS.reduce(
                (total, component) => total + components[component].contribution,
                0,
            ),
        context,
    };
}
