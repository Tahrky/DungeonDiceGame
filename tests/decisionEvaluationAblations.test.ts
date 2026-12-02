import { expect, it } from "vitest";
import { compareEvaluationAblations } from "../src/simulation/decisionEvaluationAblations";
import { runSimulations } from "../src/simulation/simulator";
import { BOT_ENGINE_TYPES } from "../src/simulation/engines";

it("compare les ablations sur des copies du même état sans activer de poids globalement", () => {
    const match = runSimulations({
        games: 1,
        seed: 731,
        maxTurns: 1,
        profile1: "balanced",
        profile2: "defensive",
        decisionTraceLevel: "full",
    }).matches[0];
    const snapshot = match?.decisionTraces?.find(({ snapshot }) => snapshot)?.snapshot;
    if (!snapshot) throw new Error("Instantané de décision attendu.");
    const original = JSON.stringify(snapshot);
    const result = compareEvaluationAblations(snapshot);
    expect(result.variants.map(({ id }) => id)).toEqual([
        "historical",
        "contextual",
        "no-territory",
        "no-synergy",
        "neither",
    ]);
    expect(result.variants[0]!.configuration.mode).toBe("historical");
    expect(result.variants[1]!.configuration.contextFeatures).toMatchObject({
        territory: true,
        synergies: true,
    });
    expect(result.variants[2]!.configuration.contextFeatures).toMatchObject({
        territory: false,
        synergies: true,
    });
    expect(result.variants[3]!.configuration.contextFeatures).toMatchObject({
        territory: true,
        synergies: false,
    });
    expect(result.variants[4]!.configuration.contextFeatures).toMatchObject({
        territory: false,
        synergies: false,
    });
    for (const { comparison } of result.variants) {
        expect(comparison.sameInitialState).toBe(true);
        expect(comparison.seed).toBe(snapshot.seed);
        expect(comparison.player).toBe(snapshot.player);
        expect(comparison.decisions.map(({ engine }) => engine)).toEqual(BOT_ENGINE_TYPES);
    }
    expect(JSON.stringify(snapshot)).toBe(original);
}, 60_000);
