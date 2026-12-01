import type { DecisionAnalysisRequest } from "../../simulation/decisionAnalysis.worker";
import type { ContinuationReport } from "../../simulation/decisionContinuations";
import type { PolicyComparisonRequest } from "../../simulation/decisionPolicyComparison.worker";
import type { PolicyComparisonReport } from "../../simulation/decisionPolicyComparison";
import type { EvaluationAblationReport } from "../../simulation/decisionEvaluationAblations";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import type { GeneratedActionSummary } from "../../simulation/decisionLegalActions";
import type { DecisionBudgetComparison } from "../../simulation/decisionBudgetComparison";
import type {
    ScenarioTrainingReport,
    ScenarioTrainingRequest,
} from "../../simulation/training/scenarioTraining";

type WorkerResponse<Report> =
    | { type: "progress"; completed: number; total: number }
    | { type: "complete"; report: Report }
    | { type: "error"; message: string };

export function runDecisionAnalysisWorker(
    request: DecisionAnalysisRequest,
    signal: AbortSignal,
    onProgress: (completed: number, total: number) => void,
): Promise<ContinuationReport> {
    return runWorker<DecisionAnalysisRequest, ContinuationReport>(
        () =>
            new Worker(new URL("../../simulation/decisionAnalysis.worker.ts", import.meta.url), {
                type: "module",
            }),
        request,
        signal,
        onProgress,
    );
}

export function runPolicyComparisonWorker(
    request: PolicyComparisonRequest,
    signal: AbortSignal,
    onProgress: (completed: number, total: number) => void,
): Promise<PolicyComparisonReport> {
    return runWorker<PolicyComparisonRequest, PolicyComparisonReport>(
        () =>
            new Worker(
                new URL("../../simulation/decisionPolicyComparison.worker.ts", import.meta.url),
                {
                    type: "module",
                },
            ),
        request,
        signal,
        onProgress,
    );
}

export function runEvaluationAblationWorker(
    snapshot: DecisionTraceSnapshot,
    signal: AbortSignal,
): Promise<EvaluationAblationReport> {
    return runWorker<DecisionTraceSnapshot, EvaluationAblationReport>(
        () =>
            new Worker(
                new URL("../../simulation/decisionEvaluationAblations.worker.ts", import.meta.url),
                {
                    type: "module",
                },
            ),
        snapshot,
        signal,
        () => undefined,
    );
}

export function runScenarioTrainingWorker(
    request: ScenarioTrainingRequest,
    signal: AbortSignal,
): Promise<ScenarioTrainingReport> {
    return runWorker<ScenarioTrainingRequest, ScenarioTrainingReport>(
        () =>
            new Worker(new URL("../../simulation/scenarioTraining.worker.ts", import.meta.url), {
                type: "module",
            }),
        request,
        signal,
        () => undefined,
    );
}

export function runGeneratedActionsWorker(
    snapshot: DecisionTraceSnapshot,
    signal: AbortSignal,
    onProgress: (completed: number, total: number) => void,
): Promise<GeneratedActionSummary[]> {
    return runWorker<DecisionTraceSnapshot, GeneratedActionSummary[]>(
        () =>
            new Worker(new URL("../../simulation/decisionLegalActions.worker.ts", import.meta.url), {
                type: "module",
            }),
        snapshot,
        signal,
        onProgress,
    );
}

export function runBudgetComparisonWorker(
    snapshot: DecisionTraceSnapshot,
    signal: AbortSignal,
): Promise<DecisionBudgetComparison> {
    return runWorker<DecisionTraceSnapshot, DecisionBudgetComparison>(
        () =>
            new Worker(
                new URL("../../simulation/decisionBudgetComparison.worker.ts", import.meta.url),
                { type: "module" },
            ),
        snapshot,
        signal,
        () => undefined,
    );
}

function runWorker<Request, Report>(
    createWorker: () => Worker,
    request: Request,
    signal: AbortSignal,
    onProgress: (completed: number, total: number) => void,
): Promise<Report> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(new DOMException("Analyse annulée.", "AbortError"));
            return;
        }
        const worker = createWorker();
        const cleanup = () => {
            signal.removeEventListener("abort", cancel);
            worker.terminate();
        };
        const cancel = () => {
            cleanup();
            reject(new DOMException("Analyse annulée.", "AbortError"));
        };
        signal.addEventListener("abort", cancel, { once: true });
        worker.onmessage = (event: MessageEvent<WorkerResponse<Report>>) => {
            const response = event.data;
            if (response.type === "progress") {
                onProgress(response.completed, response.total);
            } else {
                cleanup();
                if (response.type === "complete") resolve(response.report);
                else reject(new Error(response.message));
            }
        };
        worker.onerror = (event) => {
            cleanup();
            reject(new Error(event.message || "Le worker d’analyse a échoué."));
        };
        worker.onmessageerror = () => {
            cleanup();
            reject(new Error("Le résultat du worker d’analyse est illisible."));
        };
        try {
            worker.postMessage(request);
        } catch (error) {
            cleanup();
            reject(error);
        }
    });
}
