import { runSimulations } from "./simulator";
import type { SimulationWorkerRequest, SimulationWorkerResponse } from "./workerPool";

self.addEventListener("message", (event: MessageEvent<SimulationWorkerRequest>) => {
    const { options, configuration, startIndex } = event.data;
    try {
        let lastCompletedAt = performance.now();
        const result = runSimulations(options, configuration, undefined, startIndex, (completedGames) => {
            const completedAt = performance.now();
            self.postMessage({
                type: "progress",
                startIndex,
                completedGames,
                activeMatch: startIndex + completedGames + 1,
                lastMatchTimeMs: completedAt - lastCompletedAt,
            } satisfies SimulationWorkerResponse);
            lastCompletedAt = completedAt;
        });
        self.postMessage({
            type: "complete",
            startIndex,
            result,
        } satisfies SimulationWorkerResponse);
    } catch (error) {
        self.postMessage({
            type: "error",
            startIndex,
            message: error instanceof Error ? error.message : "Erreur inattendue de simulation.",
        } satisfies SimulationWorkerResponse);
    }
});
