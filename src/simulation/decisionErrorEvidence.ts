import { decisionActionIdentity } from "./decisionActionIdentity";
import {
    applyStrategicAction,
    type StrategicBotAction,
    type StrategicDecisionContext,
} from "./strategicActions";
import { describeAction } from "./strategicDecisionTrace";

export interface ConfirmedDecisionError {
    category: "victoire immédiate ignorée";
    winningAction: string;
    description: string;
}

export function findConfirmedImmediateWinMiss(
    context: StrategicDecisionContext,
    actionIdentity: string,
    legalActions: readonly StrategicBotAction[],
    expectedWinningAction?: string,
): ConfirmedDecisionError | undefined {
    if (actionIdentity !== "endTurn") return undefined;
    for (const action of legalActions) {
        if (action.type !== "attack") continue;
        const identity = decisionActionIdentity(action);
        if (expectedWinningAction !== undefined && identity !== expectedWinningAction) continue;
        const next = applyStrategicAction(context, context.state, action);
        if (next?.winner === context.state.currentPlayer) {
            return {
                category: "victoire immédiate ignorée",
                winningAction: identity,
                description: describeAction(action),
            };
        }
    }
    return undefined;
}
