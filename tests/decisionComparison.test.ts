import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DecisionAlternativeSelector } from "../src/components/simulation/DecisionAlternativeSelector";
import { DEFAULT_STRATEGIC_EVALUATION_CONFIGURATION } from "../src/game/ai";
import { getDecisionScenarioSignature } from "../src/persistence/decisionScenarioLibrary";
import { parseDecisionScenarioExport } from "../src/persistence/decisionScenarioImport";
import { compareDecisionEngines } from "../src/simulation/decisionComparison";
import { analyzeDecisionContinuations } from "../src/simulation/decisionContinuations";
import { summarizeDecisionLaboratory } from "../src/simulation/decisionLaboratoryStatistics";
import { prepareDecisionWeightExperiment } from "../src/simulation/decisionWeightExperiment";
import { createTrainingFingerprint } from "../src/simulation/training/versioning";
import { decisionActionIdentity } from "../src/simulation/decisionActionIdentity";
import {
    continueMatch,
    restoreDecisionPosition,
    resumeDecisionTurn,
} from "../src/simulation/decisionReplay";
import { runSimulations } from "../src/simulation/simulator";
import { generateLegalStrategicActions } from "../src/simulation/strategicActions";
import { executeBotAction } from "../src/simulation/playerTurn";
import { BOT_ENGINE_TYPES } from "../src/simulation/engines";

describe("comparaison décisionnelle sur état identique", () => {
    it("évalue tous les moteurs depuis le même instantané sans le muter", () => {
        const result = runSimulations({
            games: 1,
            seed: 731,
            maxTurns: 10,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
        });

        const snapshot = result.matches[0]?.decisionTraces?.find(
            (trace) => trace.snapshot !== undefined,
        )?.snapshot;
        if (!snapshot) throw new Error("Instantané de décision complet attendu.");
        const original = JSON.stringify(snapshot);

        const comparison = compareDecisionEngines(snapshot);

        expect(comparison).toMatchObject({
            seed: 731,
            player: snapshot.player,
            sameInitialState: true,
        });
        expect(comparison.decisions.map(({ engine }) => engine)).toEqual(BOT_ENGINE_TYPES);
        expect(
            comparison.decisions.every(({ actionDescription }) => actionDescription.length > 0),
        ).toBe(true);
        expect(JSON.stringify(snapshot)).toBe(original);
        const selectedAction = comparison.decisions[0]!;
        const selector = renderToStaticMarkup(
            createElement(DecisionAlternativeSelector, {
                comparison: {
                    ...comparison,
                    decisions: comparison.decisions.map((decision) => ({
                        ...decision,
                        candidates: [],
                    })),
                },
                value: selectedAction.action,
                extra: { identity: selectedAction.action, label: selectedAction.actionDescription },
                onChange: () => undefined,
                disabled: false,
            }),
        );
        expect(selector).toContain("Action expérimentale");
        expect(selector).toContain("selected");
        const weights = snapshot.state.strategyWeights?.[snapshot.player];
        if (!weights) throw new Error("Poids historiques attendus.");
        const profile = snapshot.state.profiles[snapshot.player];
        const candidate = { ...weights, baseDamage: weights.baseDamage === 1 ? 1.1 : 1 };
        const metadata = {
            ...createTrainingFingerprint(snapshot.configuration, snapshot.board),
            schemaVersion: 2,
        };
        const report = {
            trainingId: "test",
            weights: { [profile]: weights },
            profiles: { [profile]: { metadata, candidateWeights: candidate } },
        };
        const experiment = prepareDecisionWeightExperiment(snapshot, report, "candidate");
        expect(experiment.snapshot.state.strategyWeights?.[snapshot.player]).toEqual(candidate);
        expect(experiment.trainingId).toBe("test");
        expect(
            prepareDecisionWeightExperiment(snapshot, report, "selected").snapshot.state
                .strategyWeights?.[snapshot.player],
        ).toEqual(weights);
        expect(snapshot.state.strategyWeights?.[snapshot.player]).toEqual(weights);
        expect(JSON.stringify(snapshot)).toBe(original);
        expect(() =>
            prepareDecisionWeightExperiment(snapshot, { ...report, profiles: {} }, "candidate"),
        ).toThrow(/poids complets|non compatible/);
        const wrongVersion = {
            ...report,
            profiles: {
                [profile]: {
                    metadata: { ...metadata, boardHash: "autre" },
                    candidateWeights: candidate,
                },
            },
        };
        expect(() => prepareDecisionWeightExperiment(snapshot, wrongVersion, "candidate")).toThrow(
            /non compatible/,
        );
    });

    it("rejoue une position capturée jusqu'au même résultat sans modifier l'instantané", () => {
        const result = runSimulations({
            games: 1,
            seed: 731,
            maxTurns: 5,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
        });
        const match = result.matches[0];
        const snapshot = match?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
        if (!match || !snapshot) throw new Error("Instantané de décision complet attendu.");
        const original = JSON.stringify(snapshot);
        const context = restoreDecisionPosition(snapshot);

        resumeDecisionTurn(context, snapshot);
        const responses: string[] = [];
        continueMatch(context, snapshot.options, (action) => responses.push(action.type));

        expect(responses).toHaveLength(1);
        expect(responses[0]).not.toBe("roll");
        expect(context.state.winner).toBe(match.winner);
        expect(context.state.finishReason).toBe(match.finishReason);
        expect(context.state.turn).toBe(match.turns);
        expect(context.state.health).toEqual(match.playerHealth);
        expect(context.state.reserves).toEqual(match.remainingResources);
        expect(
            context.state.monsters.map(({ id, currentHp, position }) => ({
                id,
                currentHp,
                position,
            })),
        ).toEqual(
            match.finalMonsters.map(({ id, hp, position }) => ({ id, currentHp: hp, position })),
        );
        expect(JSON.stringify(snapshot)).toBe(original);
    });

    it("rejoue aussi une décision du second joueur et rejette une action falsifiée", () => {
        const match = runSimulations({
            games: 1,
            seed: 731,
            maxTurns: 2,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
        }).matches[0];
        const snapshot = match?.decisionTraces?.find(
            (trace) => trace.player === 2 && trace.snapshot,
        )?.snapshot;
        if (!match || !snapshot) throw new Error("Instantané du joueur 2 attendu.");
        const replay = restoreDecisionPosition(snapshot);
        resumeDecisionTurn(replay, snapshot);
        continueMatch(replay, snapshot.options);
        expect(replay.state.health).toEqual(match.playerHealth);
        expect(replay.state.reserves).toEqual(match.remainingResources);
        expect(replay.state.winner).toBe(match.winner);

        const illegal = {
            type: "convert" as const,
            player: snapshot.player,
            choice: {
                sourceSymbols: ["attack", "attack"] as ["attack", "attack"],
                targetSymbol: "attack" as const,
            },
        };
        expect(() =>
            resumeDecisionTurn(restoreDecisionPosition(snapshot), snapshot, illegal),
        ).toThrow(/légale/);
        const missingRandomState = structuredClone(snapshot);
        delete missingRandomState.randomState.dice;
        expect(() => restoreDecisionPosition(missingRandomState)).toThrow(/incomplet/);
    });

    it("rejoue les profils aléatoires avec leurs flux d'actions et options par joueur", () => {
        const match = runSimulations({
            games: 1,
            seed: 319,
            maxTurns: 3,
            profile1: "random-strategy",
            profile2: "balanced",
            playerOptions: {
                1: { movementAttackCombos: true },
                2: { movementAttackCombos: false },
            },
            decisionTraceLevel: "full",
        }).matches[0];
        if (!match) throw new Error("Match attendu.");
        const snapshots = [1, 2].map(
            (player) =>
                match.decisionTraces?.find((trace) => trace.player === player && trace.snapshot)
                    ?.snapshot,
        );
        for (const snapshot of snapshots) {
            if (!snapshot) throw new Error("Instantané de chaque joueur attendu.");
            const replay = restoreDecisionPosition(snapshot);
            resumeDecisionTurn(replay, snapshot);
            continueMatch(replay, snapshot.options);
            expect(replay.state.winner).toBe(match.winner);
            expect(replay.state.health).toEqual(match.playerHealth);
            expect(replay.state.reserves).toEqual(match.remainingResources);
            expect(
                replay.state.monsters.map(({ id, currentHp, position }) => ({
                    id,
                    currentHp,
                    position,
                })),
            ).toEqual(
                match.finalMonsters.map(({ id, hp, position }) => ({
                    id,
                    currentHp: hp,
                    position,
                })),
            );
        }
    });

    it("rejette une définition de monstre modifiée et normalise l'ordre des clés", () => {
        const match = runSimulations({
            games: 1,
            seed: 731,
            maxTurns: 1,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
        }).matches[0];
        const snapshot = match?.decisionTraces?.find(
            (trace) => trace.snapshot && trace.snapshot.state.monsters.length > 0,
        )?.snapshot;
        if (!snapshot) throw new Error("Instantané avec monstre attendu.");
        const reordered = {
            ...snapshot,
            state: {
                ...snapshot.state,
                health: { 2: snapshot.state.health[2], 1: snapshot.state.health[1] },
            },
        };
        expect(getDecisionScenarioSignature(snapshot)).toBe(
            getDecisionScenarioSignature(reordered),
        );
        if (!snapshot.versions) throw new Error("Versions détaillées attendues.");
        const incompatible = {
            ...snapshot,
            versions: { ...snapshot.versions, simulator: "ancien" },
        };
        expect(() => restoreDecisionPosition(incompatible)).toThrow(/version incompatible/);
        const legacy = structuredClone(snapshot);
        delete legacy.versions;
        expect(() => restoreDecisionPosition(legacy)).not.toThrow();
        const tampered = structuredClone(snapshot);
        tampered.state.monsters[0]!.monster.hp++;
        expect(() => restoreDecisionPosition(tampered)).toThrow(/Monstre ou placement invalide/);
        const invalidEffect = structuredClone(snapshot);
        invalidEffect.state.monsters[0]!.statusEffects = JSON.parse("[null]");
        expect(() => restoreDecisionPosition(invalidEffect)).toThrow(
            /Monstre ou placement invalide/,
        );
        const poisoned = structuredClone(snapshot);
        const poison = poisoned.configuration.monsters
            .flatMap((monster) => monster.attacks)
            .map((attack) => attack.statusEffect)
            .find((effect) => effect?.type === "damageOverTime");
        if (!poison || poison.type !== "damageOverTime") throw new Error("Poison attendu.");
        const placed = poisoned.state.monsters[0]!;
        placed.statusEffects = [{ ...poison, remainingTurns: poison.duration }];
        placed.attackCooldowns[0] = 1;
        const restored = restoreDecisionPosition(poisoned);
        expect(restored.state.monsters[0]!.statusEffects).toEqual(placed.statusEffects);
        expect(restored.state.monsters[0]!.attackCooldowns).toEqual(placed.attackCooldowns);
        restored.state.monsters[0]!.statusEffects.length = 0;
        expect(placed.statusEffects).toHaveLength(1);
    });

    it("apparie des continuations indépendantes sans altérer la position", async () => {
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
        const original = JSON.stringify(snapshot);
        const progress: number[] = [];
        const comparison = compareDecisionEngines(snapshot);
        const position = restoreDecisionPosition(snapshot);
        const legalAlternatives = generateLegalStrategicActions(
            {
                state: position.state,
                board: position.board,
                configuration: position.configuration,
                deckMonsters: position.deckMonsters,
            },
            snapshot.player,
        );
        const alternative = legalAlternatives.findLast((action) =>
            comparison.decisions.every(
                (decision) => decision.action !== decisionActionIdentity(action),
            ),
        );
        if (!alternative) throw new Error("Alternative légale attendue.");
        const identity = decisionActionIdentity(alternative);
        const report = await analyzeDecisionContinuations(
            snapshot,
            1,
            (completed) => progress.push(completed),
            identity,
        );
        expect(report.outcomes.some((outcome) => outcome.action === identity)).toBe(true);
        const endTurnReport = await analyzeDecisionContinuations(snapshot, 1, undefined, "endTurn");
        expect(endTurnReport.outcomes.some((outcome) => outcome.action === "endTurn")).toBe(true);
        await expect(
            analyzeDecisionContinuations(snapshot, 1, undefined, "illégale"),
        ).rejects.toThrow(/pas légale/);
        expect(report.seeds).toHaveLength(1);
        expect(report.environments).toHaveLength(9);
        expect(report.outcomes.length).toBeGreaterThan(0);
        expect(
            report.outcomes.some((outcome) =>
                Object.keys(outcome.firstResponses ?? {}).some(
                    (response) => response !== "Aucune réponse avant la fin ou la limite",
                ),
            ),
        ).toBe(true);
        expect(progress.at(-1)).toBe(report.outcomes.length * 9);
        for (const outcome of report.outcomes) {
            expect(outcome.games).toBe(9);
            expect(outcome.byEnvironment).toHaveLength(9);
            expect(outcome.byEnvironment.every(({ games }) => games === 1)).toBe(true);
            expect(outcome.wins + outcome.draws + outcome.losses).toBe(9);
            expect(Object.values(outcome.firstResponses ?? {}).reduce((a, b) => a + b, 0)).toBe(9);
            expect(outcome.regretInterval[0]).toBeLessThanOrEqual(outcome.observedRegret);
            expect(outcome.regretInterval[1]).toBeGreaterThanOrEqual(outcome.observedRegret);
            expect(["possible", "non démontrée"]).toContain(outcome.classification);
        }
        expect(report.elapsedMs).toBeGreaterThan(0);
        expect(report.workUnits).toBeGreaterThanOrEqual(0);
        expect(JSON.stringify(snapshot)).toBe(original);
        const scenario = {
            id: "scenario",
            name: "Scénario",
            description: "",
            categories: [],
            snapshot,
            createdAt: "2026-01-01",
            updatedAt: "2026-01-01",
            archived: false,
            analyses: [
                { id: "old", createdAt: "2026-01-01", report: { ...report, workUnits: 999999 } },
                { id: "latest", createdAt: "2026-01-02", report },
            ],
        };
        const statistics = summarizeDecisionLaboratory([scenario]);
        expect(statistics.analyzedScenarios).toBe(1);
        expect(statistics.workUnits).toBe(report.workUnits);
        expect(statistics.continuations).toBe(report.outcomes.length * 9);
        expect(statistics.disagreements).toBe(
            new Set(report.comparison.decisions.map(({ action }) => action)).size > 1 ? 1 : 0,
        );
        expect(Object.values(statistics.engines).map(({ decisions }) => decisions)).toEqual(
            BOT_ENGINE_TYPES.map(() => 1),
        );
        const tagged = { ...scenario, categories: ["economy"] as const };
        const family = summarizeDecisionLaboratory([tagged, { ...tagged, id: "duplicate" }])
            .families[0];
        expect(family?.positions).toBe(1);
        expect(family?.decisions).toBe(
            new Set(report.comparison.decisions.map(({ action }) => action)).size,
        );
        expect(parseDecisionScenarioExport(JSON.parse(JSON.stringify(scenario)))).toEqual(scenario);
        const decision = report.comparison.decisions[0]!;
        const inconsistentReply = {
            ...scenario,
            analyses: [
                scenario.analyses[0],
                {
                    ...scenario.analyses[1],
                    report: {
                        ...report,
                        comparison: {
                            ...report.comparison,
                            decisions: [
                                {
                                    ...decision,
                                    examinedOpponentActions: [
                                        {
                                            rootAction: decision.action,
                                            rootDescription: decision.actionDescription,
                                            selectedRoot: false,
                                            action: "fake",
                                            description: "fake",
                                            player: snapshot.player === 1 ? 2 : 1,
                                            reserves: { attack: 0, invocation: 0, movement: 0 },
                                            value: 0,
                                            legalInHypotheticalState: false,
                                        },
                                    ],
                                },
                                ...report.comparison.decisions.slice(1),
                            ],
                        },
                    },
                },
            ],
        };
        expect(() => parseDecisionScenarioExport(inconsistentReply)).toThrow(/historique/);
        const unsupportedConfirmation = structuredClone(scenario);
        unsupportedConfirmation.analyses[1]!.report.outcomes[0]!.classification = "confirmée";
        expect(() => parseDecisionScenarioExport(unsupportedConfirmation)).toThrow(/historique/);
        const invalidLimit = JSON.parse(JSON.stringify(scenario));
        invalidLimit.analyses[1].report.comparison.decisions[0].searchSummary.limitReason = "autre";
        expect(() => parseDecisionScenarioExport(invalidLimit)).toThrow(/historique/);
        const invalidWork = JSON.parse(JSON.stringify(scenario));
        invalidWork.analyses[1].report.comparison.decisions[0].searchSummary.workBreakdown.evaluations++;
        expect(() => parseDecisionScenarioExport(invalidWork)).toThrow(/historique/);
        const invalidRootStatus = JSON.parse(JSON.stringify(scenario));
        invalidRootStatus.analyses[1].report.comparison.decisions[0].candidates[0].rootSearchStatus =
            "autre";
        expect(() => parseDecisionScenarioExport(invalidRootStatus)).toThrow(/historique/);
        const invalidVariation = JSON.parse(JSON.stringify(scenario));
        invalidVariation.analyses[1].report.comparison.decisions[0].principalVariation = {
            steps: [{ action: "wrong", description: "incorrect" }],
            stop: "endTurn",
        };
        expect(() => parseDecisionScenarioExport(invalidVariation)).toThrow(/historique/);
        const invalid = structuredClone(scenario);
        invalid.analyses[1]!.report.outcomes[0]!.meanScore = NaN;
        expect(() => parseDecisionScenarioExport(invalid)).toThrow(/historique/);
        const inconsistent = structuredClone(scenario);
        inconsistent.analyses[1]!.report.outcomes[0]!.wins++;
        expect(() => parseDecisionScenarioExport(inconsistent)).toThrow(/historique/);
        const wrongPosition = {
            ...scenario,
            analyses: [
                {
                    ...scenario.analyses[1]!,
                    report: {
                        ...report,
                        comparison: {
                            ...report.comparison,
                            matchId: report.comparison.matchId + 1,
                        },
                    },
                },
            ],
        };
        expect(() => parseDecisionScenarioExport(wrongPosition)).toThrow(/historique/);
        const context = restoreDecisionPosition(snapshot);
        const legal = generateLegalStrategicActions(
            {
                state: context.state,
                board: context.board,
                configuration: context.configuration,
                deckMonsters: context.deckMonsters,
            },
            snapshot.player,
        );
        expect(
            report.outcomes.every(
                ({ action }) =>
                    action === "endTurn" ||
                    legal.some((candidate) => decisionActionIdentity(candidate) === action),
            ),
        ).toBe(true);
    }, 60_000);

    it("reconstruit l'action forcée plutôt que de faire confiance à ses métadonnées", () => {
        const match = runSimulations({
            games: 1,
            seed: 731,
            maxTurns: 1,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
        }).matches[0];
        const snapshot = match?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
        if (!snapshot) throw new Error("Instantané attendu.");
        const first = restoreDecisionPosition(snapshot);
        const actions = generateLegalStrategicActions(
            {
                state: first.state,
                board: first.board,
                configuration: first.configuration,
                deckMonsters: first.deckMonsters,
            },
            snapshot.player,
        );
        const summon = actions.find((action) => action.type === "summon");
        if (!summon || summon.type !== "summon") throw new Error("Invocation légale attendue.");
        const second = restoreDecisionPosition(snapshot);
        resumeDecisionTurn(first, snapshot, summon);
        resumeDecisionTurn(second, snapshot, { ...summon, candidateCount: 999999 });
        expect(second.state.reserves).toEqual(first.state.reserves);
        expect(second.state.monsters).toEqual(first.state.monsters);
    });

    it("explique l'état immédiat de l'action choisie sans le confondre avec la recherche", () => {
        const match = runSimulations({
            games: 1,
            seed: 731,
            maxTurns: 1,
            profile1: "balanced",
            profile2: "defensive",
            decisionTraceLevel: "full",
            evaluationConfiguration: {
                ...DEFAULT_STRATEGIC_EVALUATION_CONFIGURATION,
                mode: "decomposed",
            },
        }).matches[0];
        const snapshot = match?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
        if (!snapshot) throw new Error("Instantané attendu.");
        const comparison = compareDecisionEngines(snapshot);
        const chosen = comparison.decisions[0];
        if (!chosen?.immediate?.evaluation) throw new Error("Évaluation immédiate attendue.");
        const context = restoreDecisionPosition(snapshot);
        const action = generateLegalStrategicActions(
            {
                state: context.state,
                board: context.board,
                configuration: context.configuration,
                deckMonsters: context.deckMonsters,
            },
            snapshot.player,
        ).find((candidate) => decisionActionIdentity(candidate) === chosen.action);
        if (!action) throw new Error("Action légale attendue.");
        executeBotAction(context, action);
        expect(chosen.immediate.reservesAfter).toEqual(context.state.reserves[snapshot.player]);
        expect(chosen.immediate.winner).toBe(context.state.winner);
        const evaluation = chosen.immediate.evaluation;
        expect(evaluation.total).toBeCloseTo(
            evaluation.terminal +
                Object.values(evaluation.components).reduce(
                    (sum, item) => sum + item.contribution,
                    0,
                ),
        );
    });
});
