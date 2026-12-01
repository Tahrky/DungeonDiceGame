import { expect, it } from "vitest";
import { createCustomBoard } from "../src/game/boards";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { createPlacedMonster } from "../src/game/monsterActions";
import { parseDecisionScenarioExport } from "../src/persistence/decisionScenarioImport";
import { analyzeDecisionContinuations } from "../src/simulation/decisionContinuations";
import { classifyDecisionErrors } from "../src/simulation/decisionErrorTaxonomy";
import { runSimulations } from "../src/simulation/simulator";

it("enregistre et importe la preuve d’une victoire immédiate ignorée", async () => {
    const configuration = getDefaultGameConfiguration();
    const board = createCustomBoard(9, 9);
    const match = runSimulations(
        {
            games: 1,
            seed: 731,
            maxTurns: 2,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
        },
        configuration,
        board,
    ).matches[0];
    const captured = match?.decisionTraces?.find(
        (trace) => trace.player === 1 && trace.snapshot,
    )?.snapshot;
    const ghost = configuration.monsters.find(({ id }) => id === "ghost");
    if (!captured || !ghost) throw new Error("Instantané et Fantôme attendus.");
    const snapshot = structuredClone(captured);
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
    const report = await analyzeDecisionContinuations(snapshot, 1, undefined, "endTurn");
    const ending = report.outcomes.find(({ action }) => action === "endTurn");
    expect(ending?.classification).toBe("confirmée");
    expect(ending?.confirmedError?.category).toBe("victoire immédiate ignorée");
    expect(classifyDecisionErrors(snapshot, report)).toContainEqual(
        expect.objectContaining({ kind: "victoire immédiate ignorée", confidence: "confirmée" }),
    );
    const scenario = {
        id: "scenario",
        name: "Victoire",
        description: "",
        categories: ["endgame"],
        snapshot,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        archived: false,
        analyses: [{ id: "analysis", createdAt: "2026-01-01", report }],
    };
    expect(parseDecisionScenarioExport(JSON.parse(JSON.stringify(scenario)))).toEqual(scenario);
    const forged = structuredClone(scenario);
    const forgedOutcome = forged.analyses[0]!.report.outcomes.find(
        ({ action }) => action === "endTurn",
    );
    if (!forgedOutcome?.confirmedError) throw new Error("Preuve attendue.");
    forgedOutcome.confirmedError.winningAction = "attaque inexistante";
    expect(() => parseDecisionScenarioExport(forged)).toThrow(/historique/);
}, 60_000);
