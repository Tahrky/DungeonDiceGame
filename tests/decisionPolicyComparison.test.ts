import { describe, expect, it } from "vitest";
import type { DecisionScenario } from "../src/persistence/decisionScenarioLibrary";
import { createContinuationSeeds } from "../src/simulation/decisionContinuationEnvironment";
import {
    assessNonRegression,
    compareScenarioPolicies,
} from "../src/simulation/decisionPolicyComparison";
import { runSimulations } from "../src/simulation/simulator";
import { createTrainingFingerprint } from "../src/simulation/training/versioning";

function fixture() {
    const batch = runSimulations({
        games: 1,
        seed: 731,
        maxTurns: 2,
        profile1: "balanced",
        profile2: "defensive",
        decisionTraceLevel: "full",
    });
    const snapshot = batch.matches[0]?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
    if (!snapshot) throw new Error("Instantané complet attendu.");
    const profile = snapshot.state.profiles[snapshot.player];
    const weights = snapshot.state.strategyWeights?.[snapshot.player];
    if (!weights) throw new Error("Poids historiques attendus.");
    const partitions = { trainingSeeds: [1], selectionSeeds: [11], validationSeeds: [21] };
    const metadata = {
        ...createTrainingFingerprint(snapshot.configuration, snapshot.board),
        schemaVersion: 2,
        ...partitions,
    };
    const report = {
        trainingId: "test",
        ...partitions,
        weights: { [profile]: weights },
        profiles: { [profile]: { metadata, candidateWeights: { ...weights } } },
    };
    const scenario: DecisionScenario = {
        id: "one",
        name: "Première position",
        description: "",
        categories: ["special"],
        snapshot,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        archived: false,
    };
    return { scenario, report, profile };
}

describe("comparaison appariée de politiques", () => {
    it("rejoue plusieurs scénarios avec les mêmes seeds sans modifier les états", async () => {
        const { scenario, report } = fixture();
        const scenarios = [scenario, { ...scenario, id: "two", name: "Copie" }];
        const original = JSON.stringify(scenarios);
        const progress: number[] = [];
        const result = await compareScenarioPolicies(
            scenarios,
            report,
            "candidate",
            "heuristic",
            98765,
            1,
            0.05,
            (completed) => progress.push(completed),
        );
        expect(result.results).toHaveLength(2);
        expect(result.seeds).toEqual(createContinuationSeeds(98765, 1));
        expect(result.trainingReport).toEqual(report);
        expect(progress.at(-1)).toBe(36);
        for (const item of result.results) {
            expect(item.baseline).toEqual(item.experimental);
            expect(item.baseline.wins + item.baseline.draws + item.baseline.losses).toBe(9);
            expect(item.firstActionDisagreements).toBe(0);
            expect(item.byEnvironment).toHaveLength(9);
            expect(
                item.byEnvironment.every(
                    (entry) => entry.baseline.meanScore === entry.experimental.meanScore,
                ),
            ).toBe(true);
            expect(item.meanDifference).toBe(0);
            expect(item.interval).toEqual([-1, 1]);
            expect(item.interpretation).toBe("non concluant");
            expect(item.nonRegression).toBe("non concluante");
        }
        expect(JSON.stringify(scenarios)).toBe(original);
    }, 60_000);

    it("rejette les partitions absentes ou les seeds de test déjà utilisées", async () => {
        const { scenario, report, profile } = fixture();
        const testSeed = createContinuationSeeds(98765, 1)[0]!;
        await expect(
            compareScenarioPolicies(
                [scenario],
                { ...report, trainingSeeds: [testSeed] },
                "candidate",
                "heuristic",
                98765,
                1,
                0.05,
            ),
        ).rejects.toThrow(/seeds de test/);
        const profileOverlap = {
            ...report,
            profiles: {
                [profile]: {
                    ...report.profiles[profile]!,
                    metadata: {
                        ...report.profiles[profile]!.metadata,
                        validationSeeds: [testSeed - 1],
                    },
                },
            },
        };
        await expect(
            compareScenarioPolicies(
                [scenario],
                profileOverlap,
                "candidate",
                "heuristic",
                98765,
                1,
                0.05,
            ),
        ).rejects.toThrow(/seeds de test/);
        await expect(
            compareScenarioPolicies(
                [scenario],
                { ...report, selectionSeeds: undefined },
                "candidate",
                "heuristic",
                98765,
                1,
                0.05,
            ),
        ).rejects.toThrow(/Partition selectionSeeds/);
    });

    it("applique la marge uniquement lorsque l’intervalle exclut le seuil", () => {
        expect(assessNonRegression([-0.04, 0.2], 0.05)).toBe("compatible avec la marge");
        expect(assessNonRegression([-0.2, -0.06], 0.05)).toBe("dégradation au-delà de la marge");
        expect(assessNonRegression([-0.05, 0.1], 0.05)).toBe("non concluante");
    });
});
