import { expect, it } from "vitest";
import type { DecisionScenario } from "../src/persistence/decisionScenarioLibrary";
import { decisionActionIdentity } from "../src/simulation/decisionActionIdentity";
import { compareDecisionEngines } from "../src/simulation/decisionComparison";
import type {
    ContinuationReport,
    ContinuationSummary,
} from "../src/simulation/decisionContinuations";
import {
    classifyDecisionErrors,
    summarizeDecisionErrorFamilies,
} from "../src/simulation/decisionErrorTaxonomy";
import { restoreDecisionPosition, strategicContext } from "../src/simulation/decisionReplay";
import { runSimulations } from "../src/simulation/simulator";
import { generateLegalStrategicActions } from "../src/simulation/strategicActions";

it("identifie une hypothèse conditionnelle et déduplique les positions", () => {
    const match = runSimulations({
        games: 1,
        seed: 731,
        maxTurns: 1,
        profile1: "balanced",
        profile2: "defensive",
        decisionTraceLevel: "full",
    }).matches[0];
    const snapshot = match?.decisionTraces?.find(
        (trace) => trace.player === 1 && trace.snapshot,
    )?.snapshot;
    if (!snapshot) throw new Error("Instantané attendu.");
    snapshot.state.reserves[1] = { invocation: 4, attack: 2, movement: 0 };
    const legal = generateLegalStrategicActions(
        strategicContext(restoreDecisionPosition(snapshot)),
        1,
    );
    const conversion = legal.find((action) => action.type === "convert");
    const summon = legal.find((action) => action.type === "summon");
    if (!conversion || !summon) throw new Error("Conversion et invocation légales attendues.");
    const conversionId = decisionActionIdentity(conversion);
    const summonId = decisionActionIdentity(summon);
    const comparison = compareDecisionEngines(snapshot);
    const outcome = (action: string, category: string, meanScore: number): ContinuationSummary => ({
        action,
        category,
        description: category,
        engines: [],
        games: 90,
        wins: 0,
        draws: 90,
        losses: 0,
        meanScore,
        meanTurns: 0,
        meanBaseDamage: 0,
        meanKills: 0,
        meanLosses: 0,
        meanRemainingResources: 0,
        meanOwnedCells: 0,
        observedRegret: 0,
        regretInterval: [0, 1],
        classification: "non démontrée",
        byEnvironment: [],
    });
    const report: ContinuationReport = {
        comparison: {
            ...comparison,
            decisions: comparison.decisions.map((decision) => ({
                ...decision,
                action: conversionId,
            })),
        },
        seeds: Array.from({ length: 10 }, (_, index) => index),
        environments: [],
        outcomes: [
            {
                ...outcome(conversionId, "convert", 0.5),
                observedRegret: 0.25,
                regretInterval: [0.1, 0.5],
                classification: "fortement suspectée",
            },
            outcome(summonId, "summon", 0.75),
        ],
        elapsedMs: 1,
        workUnits: 1,
        note: "",
    };
    expect(classifyDecisionErrors(snapshot, report)).toMatchObject([
        { kind: "conversion plutôt qu’invocation", confidence: "fortement suspectée" },
    ]);
    const tradeoffs = {
        ...report,
        outcomes: [
            { ...report.outcomes[0]!, meanLosses: 2, meanOwnedCells: 12 },
            { ...report.outcomes[1]!, meanLosses: 1, meanOwnedCells: 8 },
        ],
    };
    expect(classifyDecisionErrors(snapshot, tradeoffs)).toMatchObject([
        { kind: "conversion plutôt qu’invocation", confidence: "fortement suspectée" },
        { kind: "pertes plus élevées en continuation", confidence: "possible" },
        { kind: "occupation supérieure avec score inférieur", confidence: "possible" },
    ]);
    const scenario: DecisionScenario = {
        id: "scenario",
        name: "Position",
        description: "",
        categories: ["economy"],
        snapshot,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        archived: false,
        analyses: [{ id: "a", createdAt: "2026-01-01", report }],
    };
    expect(summarizeDecisionErrorFamilies([scenario, { ...scenario, id: "copy" }])).toMatchObject([
        { kind: "conversion plutôt qu’invocation", positions: 1, stronglySuspected: 1 },
    ]);
    const nonBest = {
        ...report,
        outcomes: [...report.outcomes, outcome("endTurn", "endTurn", 0.9)],
    };
    expect(classifyDecisionErrors(snapshot, nonBest)[0]?.confidence).toBe("possible");
    const forged = {
        ...report,
        outcomes: [report.outcomes[0]!, { ...report.outcomes[1]!, action: "fake" }],
    };
    expect(classifyDecisionErrors(snapshot, forged)).toEqual([]);
});
