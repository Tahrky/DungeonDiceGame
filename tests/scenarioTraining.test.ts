import { expect, it } from "vitest";
import type { DecisionScenario } from "../src/persistence/decisionScenarioLibrary";
import { BOT_PROFILES } from "../src/game/botStrategy";
import { createCustomBoard } from "../src/game/boards";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { createPlacedMonster } from "../src/game/monsterActions";
import { compareScenarioPolicies } from "../src/simulation/decisionPolicyComparison";
import { runSimulations } from "../src/simulation/simulator";
import { createTrainingSeedPartitions } from "../src/simulation/training";
import {
    trainOnScenarios,
    type ScenarioTrainingRequest,
} from "../src/simulation/training/scenarioTraining";

function fixture(): ScenarioTrainingRequest {
    const configuration = getDefaultGameConfiguration();
    const match = runSimulations(
        {
            games: 1,
            seed: 731,
            maxTurns: 1,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
        },
        configuration,
        createCustomBoard(9, 9),
    ).matches[0];
    const snapshot = match?.decisionTraces?.find(
        (trace) => trace.player === 1 && trace.snapshot,
    )?.snapshot;
    if (!snapshot) throw new Error("Instantané complet attendu.");
    const ghost = configuration.monsters.find(({ id }) => id === "ghost");
    if (!ghost) throw new Error("Fantôme attendu.");
    snapshot.state.health[2] = 1;
    snapshot.state.allowBaseAttackOnSummonTurn = true;
    snapshot.state.reserves[1].attack = 1;
    snapshot.state.monsters = [
        createPlacedMonster(
            "finisher",
            ghost,
            1,
            { x: 7, y: 4 },
            [
                { x: 7, y: 4 },
                { x: 8, y: 4 },
                { x: 8, y: 5 },
            ],
            0,
        ),
    ];
    const scenario: DecisionScenario = {
        id: "scenario",
        name: "Position",
        description: "",
        categories: ["economy"],
        snapshot,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        archived: false,
    };
    return {
        scenarios: [scenario],
        engine: "heuristic",
        groups: ["economy"],
        seed: 12345,
        trainingSeedCount: 1,
        selectionSeedCount: 1,
        validationSeedCount: 1,
        generations: 0,
        populationSize: 1,
        maxTurns: 1,
    };
}

it("entraîne sur les positions et valide sur des parties séparées sans muter le scénario", async () => {
    const request = fixture();
    const original = JSON.stringify(request.scenarios);
    const report = await trainOnScenarios(request);
    const profile = report.profiles.balanced;
    if (!profile) throw new Error("Rapport du profil attendu.");
    const games = (BOT_PROFILES.length - 1) * 2;
    expect(profile.candidateTraining.matches).toBe(games);
    expect(profile.candidateTraining.wins).toBe(games);
    expect(profile.candidateSelection.matches).toBe(games);
    expect(profile.candidateValidation.matches).toBe(games);
    expect(profile.groupsTrained).toEqual(["economy"]);
    expect(report.scenarioTraining.scenarios).toEqual(request.scenarios);
    expect(
        new Set([...report.trainingSeeds, ...report.selectionSeeds, ...report.validationSeeds])
            .size,
    ).toBe(3);
    expect(JSON.stringify(request.scenarios)).toBe(original);
    const comparison = await compareScenarioPolicies(
        request.scenarios,
        report,
        "candidate",
        "heuristic",
        9876,
        1,
        0.05,
    );
    expect(comparison.results).toHaveLength(1);
    expect(comparison.trainingId).toBe(report.trainingId);
}, 120_000);

it("rejette doublons, budgets invalides et validation sur une seed source", async () => {
    const request = fixture();
    await expect(
        trainOnScenarios({
            ...request,
            scenarios: [request.scenarios[0]!, request.scenarios[0]!],
        }),
    ).rejects.toThrow(/identiques/);
    await expect(trainOnScenarios({ ...request, trainingSeedCount: 101 })).rejects.toThrow(
        /budget/i,
    );
    const validationSeed = createTrainingSeedPartitions(request.seed, 1, 1, 1).validationSeeds[0]!;
    const scenario = structuredClone(request.scenarios[0]!);
    scenario.snapshot.seed = validationSeed;
    await expect(trainOnScenarios({ ...request, scenarios: [scenario] })).rejects.toThrow(
        /seed de validation/,
    );
});
