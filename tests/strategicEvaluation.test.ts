import { describe, expect, it } from "vitest";
import { createCustomBoard } from "../src/game/boards";
import {
    DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
    STRATEGIC_EVALUATION_COMPONENTS,
    evaluateStrategicStateDecomposed,
    type StrategicEvaluationConfiguration,
    type StrategicSnapshot,
} from "../src/game/ai";
import { createEmptyDiceReserve } from "../src/game/diceResources";
import { evaluateStrategicState } from "../src/game/ai";
import { parseBotDecisionOptions } from "../src/game/botConfiguration";

function snapshot(health: StrategicSnapshot["health"] = { 1: 4, 2: 4 }): StrategicSnapshot {
    return {
        board: createCustomBoard(9, 9),
        health,
        initialHealth: 4,
        monsters: [],
        reserves: {
            1: createEmptyDiceReserve(),
            2: createEmptyDiceReserve(),
        },
        profile: "balanced",
        tactics: { 1: "balanced", 2: "balanced" },
        currentPlayer: 1,
        turn: 1,
    };
}

function configuration(
    enabledComponents: readonly (typeof STRATEGIC_EVALUATION_COMPONENTS)[number][] = STRATEGIC_EVALUATION_COMPONENTS,
): StrategicEvaluationConfiguration {
    return {
        mode: "decomposed",
        weights: { ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS },
        enabledComponents,
    };
}

describe("strategic evaluation", () => {
    it("keeps terminal outcomes above every non-terminal position", () => {
        const brokenBase = snapshot({ 1: 4, 2: 0 });
        const normal = snapshot();

        expect(evaluateStrategicStateDecomposed(brokenBase, configuration()).total).toBe(100_000);
        expect(evaluateStrategicStateDecomposed(normal, configuration()).total).toBeLessThan(
            100_000,
        );
    });

    it("is antisymmetric from the root player's perspective", () => {
        const first = snapshot({ 1: 4, 2: 2 });
        const swapped = {
            ...first,
            currentPlayer: 2,
        } satisfies StrategicSnapshot;

        const config = configuration();
        expect(evaluateStrategicStateDecomposed(first, config).total).toBeCloseTo(
            -evaluateStrategicStateDecomposed(swapped, config).total,
        );
    });

    it("allows each component to be enabled independently", () => {
        const state = snapshot({ 1: 4, 2: 2 });
        const baseOnly = evaluateStrategicStateDecomposed(state, configuration(["base"]));

        expect(baseOnly.components.base.contribution).not.toBe(0);
        expect(
            STRATEGIC_EVALUATION_COMPONENTS.filter((component) => component !== "base").every(
                (component) => baseOnly.components[component].contribution === 0,
            ),
        ).toBe(true);
    });

    it("preserves the historical evaluator unless the experimental mode is selected", () => {
        const state = snapshot({ 1: 4, 2: 2 });
        const historical = evaluateStrategicState(state);

        expect(
            evaluateStrategicState({
                ...state,
                evaluationConfiguration: {
                    ...configuration(),
                    mode: "historical",
                },
            }),
        ).toBe(historical);
        expect(
            evaluateStrategicState({
                ...state,
                evaluationConfiguration: configuration(),
            }),
        ).not.toBe(historical);
    });

    it("does not linearly reward unusable economic resources", () => {
        const withoutArmy = snapshot();
        withoutArmy.reserves[1].attack = 4;
        const withAttackReserve = evaluateStrategicStateDecomposed(
            withoutArmy,
            configuration(["economy"]),
        ).components.economy;

        const opponentHasArmy = {
            ...snapshot(),
            currentPlayer: 1,
            reserves: {
                1: { invocation: 0, attack: 0, movement: 0 },
                2: { invocation: 0, attack: 4, movement: 0 },
            },
        } satisfies StrategicSnapshot;
        const opponentReserve = evaluateStrategicStateDecomposed(
            opponentHasArmy,
            configuration(["economy"]),
        ).components.economy;

        expect(withAttackReserve.contribution).toBe(0);
        expect(opponentReserve.contribution).toBe(0);
    });

    it("parses independent evaluation weights without mutating historical defaults", () => {
        const parsed = parseBotDecisionOptions({
            evaluationConfiguration: {
                mode: "decomposed",
                weights: { base: 2, defense: 1.5 },
                enabledComponents: ["base", "defense"],
            },
        });

        expect(parsed?.evaluationConfiguration).toEqual({
            mode: "decomposed",
            weights: {
                ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
                base: 2,
                defense: 1.5,
            },
            enabledComponents: ["base", "defense"],
        });
        expect(
            parseBotDecisionOptions({
                evaluationConfiguration: {
                    mode: "decomposed",
                    weights: { base: -1 },
                    enabledComponents: ["base"],
                },
            }),
        ).toBeNull();
    });
});
