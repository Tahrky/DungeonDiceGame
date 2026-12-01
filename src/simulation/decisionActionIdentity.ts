import type { Position } from "../types/GameTypes";
import type { StrategicBotAction } from "./strategicTypes";

function cell(position: Position): string {
    return `${position.x},${position.y}`;
}

export function decisionActionIdentity(action: StrategicBotAction | null): string {
    if (!action) return "endTurn";
    switch (action.type) {
        case "convert":
            return JSON.stringify([
                action.type,
                action.player,
                [...action.choice.sourceSymbols].sort(),
                action.choice.targetSymbol,
            ]);
        case "summon":
            return JSON.stringify([
                action.type,
                action.monsterId,
                cell(action.placement.position),
                action.placement.cells.map(cell).sort(),
            ]);
        case "move":
            return JSON.stringify([action.type, action.monsterId, action.movement.path.map(cell)]);
        case "attack":
            return JSON.stringify([
                action.type,
                action.choice.attackerId,
                action.choice.attackIndex,
                cell(action.choice.target),
                action.choice.cells.map(cell).sort(),
            ]);
    }
}
