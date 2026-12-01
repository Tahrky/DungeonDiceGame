import {
    compareEvaluationAblations,
    type EvaluationAblationReport,
} from "./decisionEvaluationAblations";
import type { DecisionTraceSnapshot } from "./types";

type Response =
    { type: "complete"; report: EvaluationAblationReport } | { type: "error"; message: string };

self.addEventListener("message", (event: MessageEvent<DecisionTraceSnapshot>) => {
    try {
        self.postMessage({
            type: "complete",
            report: compareEvaluationAblations(event.data),
        } satisfies Response);
    } catch (error) {
        self.postMessage({
            type: "error",
            message: error instanceof Error ? error.message : "Erreur inattendue d’analyse.",
        } satisfies Response);
    }
});
