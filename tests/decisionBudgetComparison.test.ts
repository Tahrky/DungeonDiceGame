import { expect, it } from "vitest";
import { compareDecisionBudgets } from "../src/simulation/decisionBudgetComparison";
import { runSimulations } from "../src/simulation/simulator";

it.each([false, true])("compare les budgets sans réactiver le délai (adaptatif : %s)", (adaptive) => {
    const match = runSimulations({
        games: 1,
        seed: 731,
        maxTurns: 2,
        profile1: "balanced",
        profile2: "balanced",
        decisionTraceLevel: "full",
        strategicTimeBudgetMs: 20,
    }).matches[0];
    const snapshot = match?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
    if (!snapshot) throw new Error("Instantané de décision complet attendu.");
    snapshot.state.adaptiveSearchEnabled = adaptive;
    snapshot.state.expectiminimaxConfig = { maxDepth: 1, branchWidth: 2, nodeBudget: 60 };
    const original = JSON.stringify(snapshot);

    const report = compareDecisionBudgets(snapshot);
    expect(report.timeLimitMs).toBe(20);
    expect(report.nodeOnly.seed).toBe(snapshot.seed);
    expect(report.timeLimited.seed).toBe(snapshot.seed);
    const nodes = report.nodeOnly.decisions.find(({ engine }) => engine === "minimax");
    const timed = report.timeLimited.decisions.find(({ engine }) => engine === "minimax");
    expect(nodes?.searchConfiguration?.timeBudgetMs).toBeUndefined();
    expect(nodes?.searchSummary?.limitReason).not.toBe("time");
    expect(timed?.searchConfiguration?.timeBudgetMs).toBe(20);
    expect(nodes?.searchConfiguration?.nodeBudget).toBe(timed?.searchConfiguration?.nodeBudget);
    expect(nodes?.searchConfiguration?.branchWidth).toBe(timed?.searchConfiguration?.branchWidth);
    expect(nodes?.searchConfiguration?.maxDepth).toBe(timed?.searchConfiguration?.maxDepth);
    for (const decision of [nodes, timed]) {
        const breakdown = decision?.searchSummary?.workBreakdown;
        if (!breakdown) throw new Error("Décomposition des work units attendue.");
        expect(decision?.searchSummary?.workUnits).toBe(
            breakdown.candidateGenerated +
                2 * breakdown.candidateScored +
                breakdown.statesCloned +
                breakdown.evaluations,
        );
    }
    expect(JSON.stringify(snapshot)).toBe(original);

    delete snapshot.state.strategicTimeBudgetMs;
    expect(() => compareDecisionBudgets(snapshot)).toThrow(/budget temporel positif/);
});
