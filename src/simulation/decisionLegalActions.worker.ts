import { inspectGeneratedActions } from "./decisionLegalActions";
import type { DecisionTraceSnapshot } from "./types";

self.addEventListener("message", (event: MessageEvent<DecisionTraceSnapshot>) => {
    void inspectGeneratedActions(event.data, (completed, total) =>
        self.postMessage({ type: "progress", completed, total }),
    ).then(
        (report) => self.postMessage({ type: "complete", report }),
        (error: unknown) =>
            self.postMessage({
                type: "error",
                message: error instanceof Error ? error.message : "Erreur inattendue d’inventaire.",
            }),
    );
});
