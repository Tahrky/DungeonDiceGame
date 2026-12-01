import { analyzeDecisionContinuations, type ContinuationReport } from "./decisionContinuations";
import type { DecisionTraceSnapshot } from "./types";

export interface DecisionAnalysisRequest {
    snapshot: DecisionTraceSnapshot;
    sampleCount: number;
    alternativeIdentity?: string;
}

export type DecisionAnalysisResponse =
    | { type: "progress"; completed: number; total: number }
    | { type: "complete"; report: ContinuationReport }
    | { type: "error"; message: string };

self.addEventListener("message", (event: MessageEvent<DecisionAnalysisRequest>) => {
    void analyzeDecisionContinuations(
        event.data.snapshot,
        event.data.sampleCount,
        (completed, total) => {
            self.postMessage({
                type: "progress",
                completed,
                total,
            } satisfies DecisionAnalysisResponse);
        },
        event.data.alternativeIdentity,
    ).then(
        (report) =>
            self.postMessage({ type: "complete", report } satisfies DecisionAnalysisResponse),
        (error: unknown) =>
            self.postMessage({
                type: "error",
                message: error instanceof Error ? error.message : "Erreur inattendue d’analyse.",
            } satisfies DecisionAnalysisResponse),
    );
});
