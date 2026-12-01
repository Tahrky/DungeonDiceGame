import type { PlayerId } from "../types/GameTypes";
import { createSearchCacheKey } from "./combat/searchState";
import { decisionActionIdentity } from "./decisionActionIdentity";
import { applyStrategicAction } from "./strategicActions";
import { describeAction } from "./strategicDecisionTrace";
import type { StrategicBotAction, StrategicDecisionContext } from "./strategicTypes";

export interface PrincipalSearchNode {
    action: StrategicBotAction | null;
    remainingActions: number;
}

export interface DecisionPrincipalVariation {
    steps: { action: string; description: string }[];
    stop: "endTurn" | "terminal" | "unavailable";
}

export function buildDecisionPrincipalVariation(
    context: StrategicDecisionContext,
    player: PlayerId,
    root: StrategicBotAction,
    depth: number,
    remainingActions: number,
    nodes: ReadonlyMap<string, PrincipalSearchNode>,
): DecisionPrincipalVariation {
    const steps = [{ action: decisionActionIdentity(root), description: describeAction(root) }];
    const diagnostic = { ...context, performance: undefined };
    let state = applyStrategicAction(diagnostic, context.state, root);
    if (!state) throw new Error("Impossible de rejouer l’action racine de la ligne principale.");
    while (state.winner === null) {
        const key = createSearchCacheKey(state, player, depth * 1000 + remainingActions);
        const node = nodes.get(key);
        if (!node) return { steps, stop: "unavailable" };
        if (!node.action) return { steps, stop: "endTurn" };
        if (node.remainingActions >= remainingActions)
            throw new Error("Ligne principale incohérente : nombre d’actions non décroissant.");
        const next = applyStrategicAction(diagnostic, state, node.action);
        if (!next) throw new Error("Impossible de rejouer une action de la ligne principale.");
        steps.push({ action: decisionActionIdentity(node.action), description: describeAction(node.action) });
        state = next;
        remainingActions = node.remainingActions;
    }
    return { steps, stop: "terminal" };
}
