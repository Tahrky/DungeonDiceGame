import { BOT_STRATEGY_WEIGHT_KEYS, parseBotStrategyWeightMap } from "../game/botStrategy";
import { isRecord } from "../utils/guards";
import { restoreDecisionPosition } from "./decisionReplay";
import { readPreviousWeights } from "./training/previousWeights";
import { compareTrainingCompatibility, createTrainingFingerprint } from "./training/versioning";
import type { DecisionTraceSnapshot } from "./types";

export function prepareDecisionWeightExperiment(
    snapshot: DecisionTraceSnapshot,
    report: unknown,
    source: "candidate" | "selected",
): { snapshot: DecisionTraceSnapshot; trainingId?: string } {
    restoreDecisionPosition(snapshot);
    const previous = readPreviousWeights(report);
    const profile = snapshot.state.profiles[snapshot.player];
    const profileReport =
        isRecord(report) && isRecord(report.profiles) ? report.profiles[profile] : undefined;
    const weights =
        source === "candidate"
            ? isRecord(profileReport)
                ? profileReport.candidateWeights
                : undefined
            : isRecord(report) && isRecord(report.weights)
              ? report.weights[profile]
              : undefined;
    if (
        !isRecord(weights) ||
        !BOT_STRATEGY_WEIGHT_KEYS.every((key) => Number.isFinite(weights[key]))
    ) {
        throw new Error(`Le rapport ne contient pas les poids complets du profil « ${profile} ».`);
    }
    const candidate = parseBotStrategyWeightMap({ [profile]: weights })?.[profile];
    if (!candidate) throw new Error(`Les poids du profil « ${profile} » sont invalides.`);
    const compatibility = compareTrainingCompatibility(
        previous.metadata[profile],
        createTrainingFingerprint(snapshot.configuration, snapshot.board),
    );
    if (compatibility.level !== "exact") {
        throw new Error(
            `Rapport d’entraînement non compatible (${compatibility.level}) : ${compatibility.differences.join(", ")}.`,
        );
    }
    const copy = structuredClone(snapshot);
    if (!copy.state.strategyWeights) throw new Error("Les poids du scénario sont absents.");
    copy.state.strategyWeights[snapshot.player] = { ...candidate };
    return {
        snapshot: copy,
        ...(previous.trainingId === undefined ? {} : { trainingId: previous.trainingId }),
    };
}
