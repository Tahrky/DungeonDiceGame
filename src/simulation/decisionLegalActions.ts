import { opposingPlayer } from "../game/matchRules";
import { decisionActionIdentity } from "./decisionActionIdentity";
import { restoreDecisionPosition, strategicContext } from "./decisionReplay";
import { applyStrategicAction, generateLegalStrategicActions } from "./strategicActions";
import { describeAction } from "./strategicDecisionTrace";
import type { StrategicBotAction } from "./strategicTypes";
import type { DecisionTraceSnapshot } from "./types";

function describeGeneratedAction(action: StrategicBotAction): string {
    const description = describeAction(action);
    const cells =
        action.type === "summon"
            ? action.placement.cells
            : action.type === "move"
              ? action.movement.path
              : action.type === "attack"
                ? action.choice.cells
                : [];
    if (cells.length === 0) return description;
    const label = action.type === "move" ? "trajet" : "cases";
    return `${description} (${label} : ${cells.map(({ x, y }) => `${x},${y}`).join(" ; ")})`;
}

export interface GeneratedActionSummary {
    identity: string;
    description: string;
    category: "summon" | "attack" | "move" | "convert" | "endTurn";
    applicable: boolean;
    immediate: {
        reserveChange: DecisionTraceSnapshot["state"]["reserves"][1];
        opponentBaseDamage: number;
        ownBaseDamage: number;
        kills: number;
        losses: number;
        winner: 1 | 2 | null;
    } | null;
}

export async function inspectGeneratedActions(
    snapshot: DecisionTraceSnapshot,
    onProgress?: (completed: number, total: number) => void,
): Promise<GeneratedActionSummary[]> {
    const restored = restoreDecisionPosition(snapshot);
    const context = strategicContext(restored);
    const state = context.state;
    const player = snapshot.player;
    const opponent = opposingPlayer(player);
    const generated = generateLegalStrategicActions(context, player);
    const unique = new Map(generated.map((action) => [decisionActionIdentity(action), action]));
    const actions = [...unique.entries()];
    const results: GeneratedActionSummary[] = [
        {
            identity: "endTurn",
            description: "Fin du tour",
            category: "endTurn",
            applicable: true,
            immediate: null,
        },
    ];
    for (const [index, [identity, action]] of actions.entries()) {
        if (index % 25 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
        const next = applyStrategicAction(context, state, action);
        results.push({
            identity,
            description: describeGeneratedAction(action),
            category: action.type,
            applicable: next !== null,
            immediate: next
                ? {
                      reserveChange: {
                          invocation:
                              next.reserves[player].invocation - state.reserves[player].invocation,
                          attack: next.reserves[player].attack - state.reserves[player].attack,
                          movement:
                              next.reserves[player].movement - state.reserves[player].movement,
                      },
                      opponentBaseDamage: state.health[opponent] - next.health[opponent],
                      ownBaseDamage: state.health[player] - next.health[player],
                      kills:
                          next.statistics[player].monstersKilled -
                          state.statistics[player].monstersKilled,
                      losses:
                          next.statistics[player].monstersLost -
                          state.statistics[player].monstersLost,
                      winner: next.winner,
                  }
                : null,
        });
        if ((index + 1) % 25 === 0 || index + 1 === actions.length)
            onProgress?.(index + 1, actions.length);
    }
    return results;
}
