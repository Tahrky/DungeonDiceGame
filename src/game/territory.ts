import { getStartingPositions, isBoardCell, type BoardDefinition } from "./boards";
import { isSamePosition } from "./geometry";
import type { PlacedMonster, PlayerId, Position } from "../types/GameTypes";

export function getStartingTerritories(
    board: BoardDefinition,
    enabled = false,
): Record<PlayerId, Position[]> {
    const territories: Record<PlayerId, Position[]> = { 1: [], 2: [] };
    if (!enabled) return territories;

    const starts = getStartingPositions(board);
    for (const player of [1, 2] as const) {
        const start = starts[player];
        const direction = player === 1 ? 1 : -1;
        for (const [depth, halfWidth] of [2, 2, 1].entries()) {
            for (let offset = -halfWidth; offset <= halfWidth; offset++) {
                const cell = { x: start.x + direction * depth, y: start.y + offset };
                if (
                    isBoardCell(board, cell) &&
                    !Object.values(starts).some((base) => isSamePosition(base, cell))
                ) {
                    territories[player].push(cell);
                }
            }
        }
    }
    return territories;
}

export function getPlayerTerritory(
    board: BoardDefinition,
    monsters: readonly PlacedMonster[],
    player: PlayerId,
    startingTerritory = false,
): Position[] {
    return [
        ...getStartingTerritories(board, startingTerritory)[player],
        ...monsters.filter((monster) => monster.owner === player).flatMap(({ cells }) => cells),
    ];
}
