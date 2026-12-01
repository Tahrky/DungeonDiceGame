import { getStartingPositions } from "../boards";
import { getGridDistance, positionKey } from "../geometry";
import { opposingPlayer } from "../matchRules";
import { getAttackZoneOptions, getBuffedAttackCost } from "../monsterActions";
import type { PlayerId, PlacedMonster } from "../../types/GameTypes";
import { livingMonsters } from "./common";
import { getOffenseValue, getSupportValue } from "./monsterValue";
import type { StrategicSnapshot } from "./types";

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
}

export interface StrategicEvaluationContribution {
    raw: number;
    weight: number;
    contribution: number;
}

export interface StrategicEvaluationBreakdown {
    terminal: number;
    components: Record<StrategicEvaluationComponent, StrategicEvaluationContribution>;
    total: number;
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

function territoryValue(monsters: readonly PlacedMonster[]): number {
    return new Set(monsters.flatMap((monster) => monster.cells.map(positionKey))).size;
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
        territoryValue(own) +
        own.reduce(
            (score, monster) =>
                score + Math.max(0, 8 - getGridDistance(monster.position, enemyBase)) * 0.25,
            0,
        );
    const enemyPosition =
        territoryValue(enemies) +
        enemies.reduce(
            (score, monster) =>
                score + Math.max(0, 8 - getGridDistance(monster.position, ownBase)) * 0.25,
            0,
        );
    const ownThreat = affordableThreat(snapshot, player, opponent);
    const enemyThreat = affordableThreat(snapshot, opponent, player);

    return {
        base:
            normalizedDifference(ownBaseHealth, enemyBaseHealth, snapshot.initialHealth) +
            normalizedDifference(ownThreat.base, enemyThreat.base, 6) * 0.5,
        military: normalizedDifference(ownArmy, enemyArmy, Math.max(ownArmy, enemyArmy, 8)),
        positioning: normalizedDifference(ownPosition, enemyPosition, 12),
        offense: normalizedDifference(ownThreat.units, enemyThreat.units, 12),
        defense: normalizedDifference(
            defenseValue(snapshot, player),
            defenseValue(snapshot, opponent),
            8,
        ),
        economy: normalizedDifference(
            economyValue(snapshot, player),
            economyValue(snapshot, opponent),
            6,
        ),
        futurePotential: normalizedDifference(
            futureValue(snapshot, player),
            futureValue(snapshot, opponent),
            6,
        ),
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
    const values = componentValues(snapshot);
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
    };
}
