import { compareDecisionEngines, type DecisionEngineComparison } from "./decisionComparison";
import type { DecisionTraceSnapshot } from "./types";

export interface DecisionBudgetComparison {
    timeLimitMs: number;
    nodeOnly: DecisionEngineComparison;
    timeLimited: DecisionEngineComparison;
    note: string;
}

export function compareDecisionBudgets(snapshot: DecisionTraceSnapshot): DecisionBudgetComparison {
    const timeLimitMs = snapshot.state.strategicTimeBudgetMs;
    if (timeLimitMs === undefined || !Number.isFinite(timeLimitMs) || timeLimitMs <= 0) {
        throw new Error("Cet instantané ne contient pas de budget temporel positif à comparer.");
    }
    const nodeOnly = structuredClone(snapshot);
    nodeOnly.state.strategicTimeBudgetMs = undefined;
    const timed = structuredClone(snapshot);
    return {
        timeLimitMs,
        nodeOnly: compareDecisionEngines(nodeOnly, { ignoreTimeLimit: true }),
        timeLimited: compareDecisionEngines(timed),
        note: "Même position et paramètres nominaux, sauf la limite de temps. Les diagnostics et la charge machine peuvent modifier les recherches chronométrées ; cette comparaison ne démontre ni qualité ni causalité.",
    };
}
