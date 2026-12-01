import {
    trainOnScenarios,
    type ScenarioTrainingReport,
    type ScenarioTrainingRequest,
} from "./training/scenarioTraining";

self.addEventListener("message", (event: MessageEvent<ScenarioTrainingRequest>) => {
    void trainOnScenarios(event.data).then(
        (report: ScenarioTrainingReport) => self.postMessage({ type: "complete", report }),
        (error: unknown) =>
            self.postMessage({
                type: "error",
                message:
                    error instanceof Error ? error.message : "Erreur inattendue d’entraînement.",
            }),
    );
});
