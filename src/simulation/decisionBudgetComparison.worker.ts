import { compareDecisionBudgets } from "./decisionBudgetComparison";
import type { DecisionTraceSnapshot } from "./types";

self.addEventListener("message", (event: MessageEvent<DecisionTraceSnapshot>) => {
    try {
        self.postMessage({ type: "complete", report: compareDecisionBudgets(event.data) });
    } catch (error: unknown) {
        self.postMessage({
            type: "error",
            message: error instanceof Error ? error.message : "Comparaison des budgets impossible.",
        });
    }
});
