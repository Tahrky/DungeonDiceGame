import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DecisionEngineComparisonView } from "../src/components/simulation/DecisionEngineComparisonView";
import { compareDecisionEngines } from "../src/simulation/decisionComparison";
import { decisionActionIdentity } from "../src/simulation/decisionActionIdentity";
import { restoreDecisionPosition, strategicContext } from "../src/simulation/decisionReplay";
import { applyStrategicAction, generateLegalStrategicActions } from "../src/simulation/strategicActions";
import { runSimulations } from "../src/simulation/simulator";

it("rapporte les réponses adverses examinées et leur légalité conditionnelle", () => {
    const match = runSimulations({
        games: 1,
        seed: 731,
        maxTurns: 3,
        profile1: "balanced",
        profile2: "balanced",
        decisionTraceLevel: "full",
    }).matches[0];
    const recorded = match?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
    if (!recorded) throw new Error("Instantané de décision complet attendu.");
    const snapshot = structuredClone(recorded);
    snapshot.configuration.diceCount = 2;
    snapshot.state.monsters = [];
    snapshot.state.reserves[1] = { invocation: 0, attack: 2, movement: 0 };
    snapshot.state.reserves[2] = { invocation: 0, attack: 2, movement: 0 };
    snapshot.state.adaptiveSearchEnabled = false;
    snapshot.state.expectiminimaxConfig = { maxDepth: 1, branchWidth: 2, nodeBudget: 2000 };
    delete snapshot.state.strategicTimeBudgetMs;
    const original = JSON.stringify(snapshot);

    const comparison = compareDecisionEngines(snapshot);
    const minimax = comparison.decisions.find((decision) => decision.engine === "minimax");
    const replies = minimax?.examinedOpponentActions ?? [];

    expect(replies.length).toBeGreaterThan(0);
    expect(replies.some((reply) => reply.selectedRoot)).toBe(true);
    expect(replies.every((reply) => reply.player !== snapshot.player)).toBe(true);
    expect(replies.every((reply) => reply.legalInHypotheticalState)).toBe(true);
    const variation = minimax?.principalVariation;
    expect(variation?.steps[0]?.action).toBe(minimax?.action);
    const context = strategicContext(restoreDecisionPosition(snapshot));
    for (const step of variation?.steps ?? []) {
        const action = generateLegalStrategicActions(context, snapshot.player).find(
            (candidate) => decisionActionIdentity(candidate) === step.action,
        );
        if (!action) throw new Error("Action de la ligne principale absente des actions générées.");
        const next = applyStrategicAction(context, context.state, action);
        if (!next) throw new Error("Action de la ligne principale non applicable.");
        context.state = next;
    }
    expect(JSON.stringify(snapshot)).toBe(original);
    const markup = renderToStaticMarkup(
        createElement(DecisionEngineComparisonView, { comparison }),
    );
    expect(markup).toContain("Réponses adverses examinées");
    expect(markup).toContain("légale dans cet état hypothétique");
});
