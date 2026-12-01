import type { DecisionScenario } from "../persistence/decisionScenarioLibrary";
import { compareScenarioPolicies, type PolicyComparisonReport } from "./decisionPolicyComparison";
import type { BotEngineType } from "./types";

export interface PolicyComparisonRequest {
    scenarios: DecisionScenario[];
    trainingReport: unknown;
    source: "candidate" | "selected";
    engine: BotEngineType;
    testSeed: number;
    sampleCount: number;
    nonRegressionMargin: number;
}

export type PolicyComparisonResponse =
    | { type: "progress"; completed: number; total: number }
    | { type: "complete"; report: PolicyComparisonReport }
    | { type: "error"; message: string };

self.addEventListener("message", (event: MessageEvent<PolicyComparisonRequest>) => {
    const request = event.data;
    void compareScenarioPolicies(
        request.scenarios,
        request.trainingReport,
        request.source,
        request.engine,
        request.testSeed,
        request.sampleCount,
        request.nonRegressionMargin,
        (completed, total) => {
            self.postMessage({
                type: "progress",
                completed,
                total,
            } satisfies PolicyComparisonResponse);
        },
    ).then(
        (report) =>
            self.postMessage({ type: "complete", report } satisfies PolicyComparisonResponse),
        (error: unknown) =>
            self.postMessage({
                type: "error",
                message: error instanceof Error ? error.message : "Erreur inattendue d’analyse.",
            } satisfies PolicyComparisonResponse),
    );
});
