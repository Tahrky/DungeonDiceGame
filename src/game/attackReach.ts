import type { BoardObstacle, MonsterAttack, PlacedMonster, Position } from "../types/GameTypes";
import { isAttackCellInRange, isAttackZoneVisible } from "./attackRules";
import { getAttackZoneOptions } from "./attackZones";
import { isBoardCell, type BoardDefinition } from "./boards";
import { getGridDistance, positionKey } from "./geometry";
import {
    applyMonsterMovement,
    getMovementActionsPerTurn,
    getMovementPathMap,
} from "./monsterActions";
import { createMonsterMovementOptions } from "./movementRules";

function getFarthestAttack(monster: PlacedMonster): MonsterAttack | undefined {
    let farthest: MonsterAttack | undefined;
    let maxDistance = -1;
    for (const attack of monster.monster.attacks) {
        if (attack.targetsAlliesOnly) continue;
        const cells = getAttackZoneOptions(
            monster.position,
            monster.facing,
            attack.pattern,
        ).flatMap((zone) => zone.cells);
        const distance = cells.reduce(
            (maximum, cell) =>
                isAttackCellInRange(monster.position, attack, cell)
                    ? Math.max(maximum, getGridDistance(monster.position, cell))
                    : maximum,
            -1,
        );
        if (distance > maxDistance) {
            maxDistance = distance;
            farthest = attack;
        }
    }
    return farthest;
}

function getAttackOrigins(
    board: BoardDefinition,
    monsters: readonly PlacedMonster[],
    obstacles: readonly BoardObstacle[],
    monster: PlacedMonster,
    startingTerritory: boolean,
): PlacedMonster[] {
    const origins = new Map([[`${positionKey(monster.position)}:${monster.facing}`, monster]]);
    let frontier = [monster];
    const blockedCells = [...board.blockedCells, ...obstacles.map(({ position }) => position)];
    for (let step = 0; step < getMovementActionsPerTurn(monster.monster); step++) {
        const next = new Map<string, PlacedMonster>();
        for (const origin of frontier) {
            const options = createMonsterMovementOptions(
                board,
                monsters,
                blockedCells,
                origin,
                origin.position,
                startingTerritory,
            );
            for (const path of getMovementPathMap(options).values()) {
                const moved = {
                    ...origin,
                    turnBuffs: origin.turnBuffs ? { ...origin.turnBuffs } : undefined,
                };
                applyMonsterMovement(moved, path);
                const key = `${positionKey(moved.position)}:${moved.facing}`;
                next.set(key, moved);
                if (!origins.has(key)) origins.set(key, moved);
            }
        }
        frontier = [...next.values()];
        if (frontier.length === 0) break;
    }
    return [...origins.values()];
}

export function getMaximumAttackReach(
    board: BoardDefinition,
    monsters: readonly PlacedMonster[],
    obstacles: readonly BoardObstacle[],
    monster: PlacedMonster,
    startingTerritory = false,
): Position[] {
    const attack = getFarthestAttack(monster);
    if (!attack || monster.currentHp <= 0) return [];

    const placedMonsters = [...monsters.filter(({ id }) => id !== monster.id), monster];
    const cells = new Map<string, Position>();
    for (const origin of getAttackOrigins(
        board,
        placedMonsters,
        obstacles,
        monster,
        startingTerritory,
    )) {
        for (const zone of getAttackZoneOptions(origin.position, origin.facing, attack.pattern)) {
            if (!isAttackZoneVisible({ monsters: placedMonsters, obstacles }, origin, attack, zone))
                continue;
            for (const cell of zone.cells) {
                if (
                    isBoardCell(board, cell) &&
                    isAttackCellInRange(origin.position, attack, cell)
                ) {
                    cells.set(positionKey(cell), cell);
                }
            }
        }
    }
    return [...cells.values()];
}
