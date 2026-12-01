import { runSimulations } from "./simulator";
import type { SimulationWorkerRequest, SimulationWorkerResponse } from "./workerPool";
import type { GameConfiguration } from "../game/gameConfiguration";
import type { SimulationOptions } from "./types";

let initialized: { options: SimulationOptions; configuration: GameConfiguration } | undefined;

self.addEventListener("message", (event: MessageEvent<SimulationWorkerRequest>) => {
    const request = event.data;
    if (request.type === "initialize") {
        initialized = { options: request.options, configuration: request.configuration };
        return;
    }

    if (!initialized) {
        self.postMessage({
            type: "error",
            startIndex: request.startIndex,
            message: "Le worker de simulation n’a pas été initialisé.",
        } satisfies SimulationWorkerResponse);
        return;
    }

    const { options, configuration } = initialized;
    const { startIndex, games } = request;
    try {
        let lastMatchCompletedAt = performance.now();
        let lastProgressAt = lastMatchCompletedAt;
        let lastReportedGames = 0;
        const result = runSimulations(
            { ...options, games },
            configuration,
            undefined,
            startIndex,
            (completedGames) => {
                const completedAt = performance.now();
                const lastMatchTimeMs = completedAt - lastMatchCompletedAt;
                if (
                    completedGames === games ||
                    completedGames - lastReportedGames >= 4 ||
                    completedAt - lastProgressAt >= 200
                ) {
                    self.postMessage({
                        type: "progress",
                        startIndex,
                        completedGames,
                        activeMatch: startIndex + completedGames + 1,
                        lastMatchTimeMs,
                    } satisfies SimulationWorkerResponse);
                    lastReportedGames = completedGames;
                    lastProgressAt = completedAt;
                }
                lastMatchCompletedAt = completedAt;
            },
        );
        const { schemaVersion, createdAt, summary, matches, aggregate } = result;
        self.postMessage({
            type: "complete",
            startIndex,
            result: {
                schemaVersion,
                createdAt,
                summary,
                matches,
                ...(aggregate === undefined ? {} : { aggregate }),
            },
        } satisfies SimulationWorkerResponse);
    } catch (error) {
        self.postMessage({
            type: "error",
            startIndex,
            message: error instanceof Error ? error.message : "Erreur inattendue de simulation.",
        } satisfies SimulationWorkerResponse);
    }
});
