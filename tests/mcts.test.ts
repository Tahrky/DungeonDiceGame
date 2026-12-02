import { describe, expect, it } from "vitest";
import { createCustomBoard } from "../src/game/boards";
import { DEFAULT_BOT_STRATEGY_WEIGHTS } from "../src/game/botStrategy";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { createMatchRandomStreams } from "../src/game/random";
import { parseBotDecisionOptions } from "../src/game/botConfiguration";
import { generateLegalStrategicActions } from "../src/simulation/strategicActions";
import { createInitialState } from "../src/simulation/simulator";
import { calculateUctScore, runMctsSearch, selectUctChild } from "../src/simulation/mcts";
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

    it("uses the acting player's own reward when selecting an adversarial child", () => {
        const children = [
            { value: "A", visits: 10, rewards: [9, 1] as [number, number] },
            { value: "B", visits: 10, rewards: [1, 9] as [number, number] },
        ];
        expect(selectUctChild(children, 1, 20, 0, 0)).toBe("A");
        expect(selectUctChild(children, 2, 20, 0, 0)).toBe("B");
    });

    it("validates independent MCTS settings and supports a zero-iteration fallback", () => {
        expect(
            parseBotDecisionOptions({
                engine1: "mcts",
                mctsMaxIterations: 0,
                mctsSelectionPolicy: "puct",
                mctsRolloutPolicy: "epsilonGreedy",
                mctsRolloutEpsilon: 0.2,
            })?.engine1,
        ).toBe("mcts");
        expect(parseBotDecisionOptions({ progressiveWideningAlpha: 1.1 })).toBeNull();

        const { context } = createSearchContext();
        const result = runMctsSearch(context, 1, { maxIterations: 0 });
        expect(result.iterations).toBe(0);
        expect(generateLegalStrategicActions(context, 1)).toContainEqual(result.action);
    });

    it("supports opt-in PUCT with deterministic heuristic priors", () => {
        const { context } = createSearchContext();
        const { context: repeatedContext } = createSearchContext();
        const result = runMctsSearch(context, 1, {
            maxIterations: 2,
            maxTreeNodes: 100,
            selectionPolicy: "puct",
            useHeuristicPriors: true,
            rolloutPolicy: "random",
            rolloutMaxTurns: 1,
            rolloutMaxActions: 1,
        });
        const repeated = runMctsSearch(repeatedContext, 1, {
            maxIterations: 2,
            maxTreeNodes: 100,
            selectionPolicy: "puct",
            useHeuristicPriors: true,
            rolloutPolicy: "random",
            rolloutMaxTurns: 1,
            rolloutMaxActions: 1,
        });

        expect(result.iterations).toBe(2);
        expect(result.action).not.toBeNull();
        expect(result.rootActions).toEqual(repeated.rootActions);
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
});
