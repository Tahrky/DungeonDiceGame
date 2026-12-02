import { describe, expect, it } from "vitest";
import { createCustomBoard } from "../src/game/boards";
import { DEFAULT_BOT_STRATEGY_WEIGHTS } from "../src/game/botStrategy";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { createMatchRandomStreams } from "../src/game/random";
import { parseBotDecisionOptions } from "../src/game/botConfiguration";
import {
    generateLegalStrategicActions,
    orderedCandidates,
} from "../src/simulation/strategicActions";
import { decisionActionIdentity } from "../src/simulation/decisionActionIdentity";
import { createInitialState } from "../src/simulation/simulator";
import type { StrategicBotAction } from "../src/simulation/strategicTypes";
import {
    calculateProgressiveWideningLimit,
    calculatePuctScore,
    calculateUctScore,
    normalizeMctsEvaluation,
    runMctsSearch,
    selectPuctChild,
    selectPriorWeighted,
    selectUctExpansionAction,
    selectUctChild,
} from "../src/simulation/mcts";
import type { StrategicDecisionContext } from "../src/simulation/strategicTypes";

function createSearchContext(): {
    context: StrategicDecisionContext;
    randomCalls: () => number;
} {
    const configuration = getDefaultGameConfiguration();
    const streams = createMatchRandomStreams(9127);
    const state = createInitialState(
        {
            games: 1,
            seed: 9127,
            maxTurns: 3,
            profile1: "balanced",
            profile2: "balanced",
            engine1: "mcts",
            engine2: "heuristic",
        },
        configuration,
        1,
        { 1: DEFAULT_BOT_STRATEGY_WEIGHTS, 2: DEFAULT_BOT_STRATEGY_WEIGHTS },
        streams,
    );
    state.reserves[1].invocation = 3;
    let calls = 0;
    const actionRandom = Object.assign(
        () => {
            calls++;
            return streams.actions[1]();
        },
        { getState: streams.actions[1].getState },
    );
    state.actionRandom![1] = actionRandom;
    const monster = configuration.monsters.find(({ id }) => id === "ghost");
    if (!monster) throw new Error("Monstre de test introuvable.");
    return {
        context: {
            state,
            configuration,
            board: createCustomBoard(7, 7),
            deckMonsters: { 1: [monster], 2: [monster] },
        },
        randomCalls: () => calls,
    };
}

describe("recherche MCTS", () => {
    it("prioritizes unvisited actions and safely handles UCT boundaries", () => {
        expect(calculateUctScore(5, 0, 0.2, 0.7)).toBe(Number.POSITIVE_INFINITY);
        expect(calculateUctScore(1, 1, 0.4, 0.7)).toBe(0.4);
    });

    it("keeps heuristic leaf rewards bounded and calibrated independently of terminal outcomes", () => {
        expect(normalizeMctsEvaluation(0)).toBe(0.5);
        expect(normalizeMctsEvaluation(500)).toBeCloseTo(0.7311, 4);
        expect(normalizeMctsEvaluation(-500)).toBeCloseTo(0.2689, 4);
        expect(normalizeMctsEvaluation(10000)).toBeLessThan(1);
        expect(() => normalizeMctsEvaluation(1, 0)).toThrow(RangeError);
    });

    it("uses the acting player's own reward when selecting an adversarial child", () => {
        const children = [
            { value: "A", visits: 10, rewards: [9, 1] as [number, number] },
            { value: "B", visits: 10, rewards: [1, 9] as [number, number] },
        ];
        expect(selectUctChild(children, 1, 20, 0, 0)).toBe("A");
        expect(selectUctChild(children, 2, 20, 0, 0)).toBe("B");
    });

    it("keeps PUCT distinct from UCT and expands according to normalized priors", () => {
        const children = [
            { value: "high-prior", visits: 0, rewards: [0, 0] as [number, number], prior: 0.9 },
            { value: "low-prior", visits: 0, rewards: [0, 0] as [number, number], prior: 0.1 },
        ];
        expect(selectPuctChild(children, 1, 16, 1, 0.99)).toBe("high-prior");
        expect(selectUctChild(children, 1, 16, 1, 0.99)).toBe("low-prior");
        expect(calculatePuctScore(16, 0, 0, 0.5, 2)).toBe(4);
        const perspectives = [
            {
                value: "A",
                visits: 10,
                rewards: [9, 1] as [number, number],
                prior: 0.5,
            },
            {
                value: "B",
                visits: 10,
                rewards: [1, 9] as [number, number],
                prior: 0.5,
            },
        ];
        expect(selectPuctChild(perspectives, 1, 20, 0, 0)).toBe("A");
        expect(selectPuctChild(perspectives, 2, 20, 0, 0)).toBe("B");
        expect(calculateProgressiveWideningLimit(0, 1.5, 0.5, 20, 2)).toBe(2);
        expect(calculateProgressiveWideningLimit(100, 1.5, 0.5, 20, 2)).toBe(15);
        expect(calculateProgressiveWideningLimit(100, 1.5, 0.5, 8, 2)).toBe(8);
        expect(
            selectPriorWeighted(
                [
                    { value: "A", weight: 0.8 },
                    { value: "B", weight: 0.2 },
                ],
                0.79,
            ),
        ).toBe("A");
        expect(
            selectPriorWeighted(
                [
                    { value: "A", weight: 0.8 },
                    { value: "B", weight: 0.2 },
                ],
                0.81,
            ),
        ).toBe("B");
    });

    it("balances UCT expansion by category without depending on candidate ordering", () => {
        const candidates = [
            { value: "z-summon", key: "z-summon", category: "summon" },
            { value: "a-summon", key: "a-summon", category: "summon" },
            { value: "b-attack", key: "b-attack", category: "attack" },
        ];
        const expanded = new Map([
            ["summon", 2],
            ["attack", 0],
        ]);

        expect(selectUctExpansionAction(candidates, expanded, 0.4)).toBe("b-attack");
        expect(selectUctExpansionAction([...candidates].reverse(), expanded, 0.4)).toBe("b-attack");
    });

    it("uses semantic action identities for heuristic-to-root prior matching", () => {
        const { context } = createSearchContext();
        const legalActions = generateLegalStrategicActions(context, 1);
        const ranked = orderedCandidates(context, 1, 16);
        const legalKeys = new Set(legalActions.map(decisionActionIdentity));
        const rankedKeys = new Set(ranked.map(({ action }) => decisionActionIdentity(action)));

        expect(ranked.length).toBeGreaterThan(0);
        expect(ranked.every(({ action }) => legalKeys.has(decisionActionIdentity(action)))).toBe(
            true,
        );
        expect(legalKeys.size).toBe(legalActions.length);

        const firstSummon = ranked.find(({ action }) => action.type === "summon")?.action;
        if (firstSummon?.type === "summon") {
            expect(
                decisionActionIdentity({
                    ...firstSummon,
                    candidateCount: firstSummon.candidateCount + 1,
                }),
            ).toBe(decisionActionIdentity(firstSummon));
            const differentPlacement = legalActions.find(
                (action) =>
                    action.type === "summon" &&
                    action.monsterId === firstSummon.monsterId &&
                    decisionActionIdentity(action) !== decisionActionIdentity(firstSummon),
            );
            expect(differentPlacement).toBeDefined();
        }
        const areaAttack = {
            type: "attack",
            choice: {
                attackerId: "test-monster",
                attackIndex: 0,
                target: { x: 1, y: 1 },
                cells: [
                    { x: 1, y: 1 },
                    { x: 2, y: 1 },
                ],
                score: 0,
                features: {
                    damage: 0,
                    kills: 0,
                    statusDamage: 0,
                    baseDamage: 0,
                    healing: 0,
                    clearedEffects: 0,
                    buffs: 0,
                    cooldownsReduced: 0,
                    friendlyDamage: 0,
                },
            },
        } satisfies Extract<StrategicBotAction, { type: "attack" }>;
        expect(
            decisionActionIdentity({
                ...areaAttack,
                choice: { ...areaAttack.choice, cells: [...areaAttack.choice.cells].reverse() },
            }),
        ).not.toBe(decisionActionIdentity(areaAttack));

        const result = runMctsSearch(context, 1, {
            maxIterations: 5,
            maxTreeNodes: 100,
            selectionPolicy: "puct",
            rolloutPolicy: "random",
            rolloutMaxTurns: 1,
            rolloutMaxActions: 1,
        });
        const rootByKey = new Map(
            result.rootActions.map(({ action, prior }) => [decisionActionIdentity(action), prior]),
        );
        const rankedPrior = rootByKey.get(decisionActionIdentity(ranked[0]!.action));
        const unranked = result.rootActions.find(
            ({ action }) => !rankedKeys.has(decisionActionIdentity(action)),
        );

        expect(result.diagnostics.priorMatchedActionCount).toBe(rankedKeys.size);
        expect(result.diagnostics.priorMissingMatchCount).toBe(0);
        expect(result.diagnostics.priorSum).toBeCloseTo(1);
        expect(rankedPrior).toBeGreaterThan(unranked?.prior ?? 0);
    });

    it("returns a legal fallback when search cannot expand and diagnoses player mismatch", () => {
        const { context } = createSearchContext();
        const legalActions = generateLegalStrategicActions(context, 1);
        const result = runMctsSearch(context, 1, { maxIterations: 0 });

        expect(result.action).not.toBeNull();
        expect(legalActions).toContainEqual(result.action);
        expect(result.diagnostics.fallbackActionCount).toBe(1);
        expect(result.diagnostics.noActionReasons["search-not-started"]).toBe(1);

        const mismatched = runMctsSearch(context, 2, { maxIterations: 0 });
        expect(mismatched.action).toBeNull();
        expect(mismatched.diagnostics.playerMismatchCount).toBe(1);
        expect(mismatched.diagnostics.forcedPassCount).toBe(1);
        expect(mismatched.diagnostics.noActionReasons["player-state-mismatch"]).toBe(1);
    });

    it("keeps a legal root action when time-bounded generation stops early", () => {
        const { context } = createSearchContext();
        context.state.protectFirstDeployment = false;
        const actions = generateLegalStrategicActions(context, 1, () => true);

        expect(actions.length).toBeGreaterThan(0);
        expect(actions.some((action) => action.type === "summon")).toBe(true);
        expect(
            actions.every((action) => action.type === "summon" || action.type === "convert"),
        ).toBe(true);
    });

    it("uses a legal fallback when cancellation interrupts root generation", () => {
        const { context } = createSearchContext();
        context.state.protectFirstDeployment = false;
        context.shouldStop = () => true;
        const legalActions = generateLegalStrategicActions(context, 1);
        const result = runMctsSearch(context, 1, { maxIterations: 4 });

        expect(result.action).not.toBeNull();
        expect(legalActions.map(decisionActionIdentity)).toContain(
            decisionActionIdentity(result.action!),
        );
        expect(result.diagnostics.rootActionGenerationInterrupted).toBe(true);
        expect(result.diagnostics.rootLegalActionCount).toBeGreaterThan(0);
        expect(result.diagnostics.forcedPassCount).toBe(0);
    });

    it("records a legal forced pass when the root truly has no actions", () => {
        const { context } = createSearchContext();
        context.state.reserves[1] = { invocation: 0, attack: 0, movement: 0 };
        context.deckMonsters[1] = [];
        const result = runMctsSearch(context, 1, { maxIterations: 4 });

        expect(result.action).toBeNull();
        expect(result.diagnostics.rootLegalActionCount).toBe(0);
        expect(result.diagnostics.noLegalActionCount).toBe(1);
        expect(result.diagnostics.forcedPassCount).toBe(1);
        expect(result.diagnostics.noActionReasons["no-legal-action"]).toBe(1);
    });

    it("records only genuine rollout passes after checking the complete legal action set", () => {
        const { context } = createSearchContext();
        context.state.reserves[1] = { invocation: 1, attack: 1, movement: 0 };
        context.deckMonsters[1] = [];
        context.deckMonsters[2] = [];
        context.state.reserves[2] = { invocation: 0, attack: 0, movement: 0 };
        expect(generateLegalStrategicActions(context, 1)).toHaveLength(1);

        const result = runMctsSearch(context, 1, {
            maxIterations: 2,
            maxTreeNodes: 20,
            rolloutPolicy: "random",
            rolloutMaxTurns: 1,
            rolloutMaxActions: 8,
        });

        expect(result.diagnostics.rootLegalActionCount).toBe(1);
        expect(result.diagnostics.rolloutNoActionCount).toBeGreaterThan(0);
        expect(result.diagnostics.noLegalActionCount).toBeGreaterThan(0);
        expect(result.diagnostics.treeForcedTurnTransitionCount).toBeGreaterThan(0);
        expect(result.diagnostics.rolloutForcedTurnTransitionCount).toBeGreaterThan(0);
        expect(result.diagnostics.noActionReasons["no-legal-action"]).toBeGreaterThan(0);
    });

    it("validates independent MCTS settings and supports a zero-iteration fallback", () => {
        expect(
            parseBotDecisionOptions({
                engine1: "mcts",
                mctsMaxIterations: 0,
                mctsSelectionPolicy: "puct",
                mctsRolloutPolicy: "softmax",
                mctsRolloutEpsilon: 0.2,
                mctsRolloutTemperature: 0.7,
            })?.engine1,
        ).toBe("mcts");
        expect(parseBotDecisionOptions({ mctsRolloutTemperature: 0 })).toBeNull();
        expect(parseBotDecisionOptions({ progressiveWideningAlpha: 1.1 })).toBeNull();

        const { context } = createSearchContext();
        const fallbackAction = generateLegalStrategicActions(context, 1)[0]!;
        const result = runMctsSearch(context, 1, { maxIterations: 0, fallbackAction });
        expect(result.iterations).toBe(0);
        expect(result.action).toEqual(fallbackAction);
    });

    it("supports opt-in PUCT with deterministic heuristic priors", () => {
        const { context } = createSearchContext();
        const { context: repeatedContext } = createSearchContext();
        const result = runMctsSearch(context, 1, {
            maxIterations: 5,
            maxTreeNodes: 100,
            selectionPolicy: "puct",
            useHeuristicPriors: true,
            rolloutPolicy: "random",
            rolloutMaxTurns: 1,
            rolloutMaxActions: 1,
        });
        const repeated = runMctsSearch(repeatedContext, 1, {
            maxIterations: 5,
            maxTreeNodes: 100,
            selectionPolicy: "puct",
            useHeuristicPriors: true,
            rolloutPolicy: "random",
            rolloutMaxTurns: 1,
            rolloutMaxActions: 1,
        });

        expect(result.iterations).toBe(5);
        expect(result.action).not.toBeNull();
        expect(result.puctSelections).toBeGreaterThan(0);
        expect(result.priorEntropy).toBeGreaterThan(0);
        expect(result.rootActions).toEqual(repeated.rootActions);
        expect(result.rollouts).toBe(result.iterations);
        expect(result.rootActions.reduce((sum, { visits }) => sum + visits, 0)).toBe(
            result.iterations,
        );
        expect(result.rootActionsVisited).toBe(
            result.rootActions.filter(({ visits }) => visits > 0).length,
        );
        const priors = result.rootActions.map(({ prior }) => prior ?? 0);
        expect(priors.every((prior) => Number.isFinite(prior) && prior > 0)).toBe(true);
        expect(priors.reduce((sum, prior) => sum + prior, 0)).toBeCloseTo(1);
        expect(Math.max(...priors)).toBeGreaterThan(Math.min(...priors));
    });

    it("returns a legal deterministic action without consuming the match RNG", () => {
        const { context, randomCalls } = createSearchContext();
        const legalActions = generateLegalStrategicActions(context, 1);
        const settings = {
            maxIterations: 4,
            maxTreeNodes: 100,
            rolloutPolicy: "random" as const,
            rolloutMaxTurns: 1,
            rolloutMaxActions: 2,
            progressiveWideningEnabled: false,
        };

        const first = runMctsSearch(context, 1, settings);
        const second = runMctsSearch(context, 1, settings);

        expect(first.iterations).toBe(4);
        expect(first.action).not.toBeNull();
        expect(legalActions).toContainEqual(first.action);
        expect(second.action).toEqual(first.action);
        expect(second.rootActions).toEqual(first.rootActions);
        expect(context.state.reserves[1].invocation).toBe(3);
        expect(randomCalls()).toBe(0);
    });

    it("uses the explicit fallback and discards an iteration interrupted by the time budget", () => {
        const { context } = createSearchContext();
        const fallbackAction = generateLegalStrategicActions(context, 1)[0]!;
        const result = runMctsSearch(context, 1, {
            maxIterations: 20,
            maxTreeNodes: 100,
            timeBudgetMs: 0.0001,
            fallbackAction,
        });

        expect(result.action).toEqual(fallbackAction);
        expect(result.iterations).toBe(0);
        expect(result.rootActionsVisited).toBe(0);
        expect(result.discardedRollouts).toBe(0);
        expect(result.stopReason).toBe("timeBudget");
    });

    it("rejects invalid search configuration instead of silently falling back", () => {
        const { context } = createSearchContext();

        expect(() => runMctsSearch(context, 1, { rolloutTemperature: 0 })).toThrow(RangeError);
        expect(() => runMctsSearch(context, 1, { rewardScale: Number.POSITIVE_INFINITY })).toThrow(
            RangeError,
        );
    });
});
