import { describe, expect, it } from "vitest";
import { createCustomBoard } from "../src/game/boards";
import {
    DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
    STRATEGIC_EVALUATION_COMPONENTS,
    evaluateStrategicStateDecomposed,
    type StrategicEvaluationConfiguration,
    type StrategicSnapshot,
    analyzeTerritory,
    detectMonsterRoles,
    analyzeSynergy,
    analyzeStrategicContext,
    clearStrategicContextCache,
    getStrategicContextCacheStats,
    resetStrategicContextCacheStats,
} from "../src/game/ai";
import { createEmptyDiceReserve } from "../src/game/diceResources";
import { evaluateStrategicState } from "../src/game/ai";
import { parseBotDecisionOptions } from "../src/game/botConfiguration";
import { createPlacedMonster } from "../src/game/monsterActions";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";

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

    it("increases the marginal cost as a base approaches destruction", () => {
        const full = evaluateStrategicStateDecomposed(
            snapshot({ 1: 4, 2: 4 }),
            configuration(["base"]),
        ).components.base.contribution;
        const wounded = evaluateStrategicStateDecomposed(
            snapshot({ 1: 3, 2: 4 }),
            configuration(["base"]),
        ).components.base.contribution;
        const critical = evaluateStrategicStateDecomposed(
            snapshot({ 1: 2, 2: 4 }),
            configuration(["base"]),
        ).components.base.contribution;

        expect(Math.abs(critical - wounded)).toBeGreaterThan(Math.abs(wounded - full));
    });

    it("detects multi-role monsters and legal support synergy", () => {
        const monsters = getDefaultGameConfiguration().monsters;
        const priest = monsters.find(({ id }) => id === "priest")!;
        const knight = monsters.find(({ id }) => id === "black-knight")!;
        const ghost = monsters.find(({ id }) => id === "ghost")!;
        const priestRoles = detectMonsterRoles(priest);

        expect(priestRoles.dominantRoles).toContain("support");
        expect(detectMonsterRoles(knight).dominantRoles).toContain("tank");
        expect(detectMonsterRoles(ghost).dominantRoles).toContain("mobile");

        const placedPriest = createPlacedMonster(
            "priest",
            priest,
            1,
            { x: 2, y: 2 },
            [{ x: 2, y: 2 }],
            1,
        );
        const placedGhost = createPlacedMonster(
            "ghost",
            ghost,
            1,
            { x: 3, y: 2 },
            [{ x: 3, y: 2 }],
            1,
        );
        const state = {
            ...snapshot(),
            monsters: [placedPriest, placedGhost],
        };

        expect(analyzeSynergy(state, 1)).toBeGreaterThan(0);
    });

    it("derives territorial chokepoints from board connectivity", () => {
        const board = {
            ...createCustomBoard(9, 9),
            blockedCells: [
                { x: 0, y: 4 },
                { x: 1, y: 4 },
                { x: 2, y: 4 },
                { x: 3, y: 4 },
                { x: 5, y: 4 },
                { x: 6, y: 4 },
                { x: 7, y: 4 },
                { x: 8, y: 4 },
            ],
        };
        const state = snapshot();
        state.board = board;

        const territory = analyzeTerritory(state);

        expect(territory.accessibleCells).toBe(73);
        expect(territory.articulationPoints).toBeGreaterThan(0);
    });

    it("reduces future potential when the end of the match approaches", () => {
        const early = snapshot();
        early.reserves[1].movement = 2;
        early.maxTurns = 10;
        early.turn = 2;
        const ghost = getDefaultGameConfiguration().monsters.find(({ id }) => id === "ghost")!;
        early.monsters = [
            createPlacedMonster("future", ghost, 1, { x: 3, y: 4 }, [{ x: 3, y: 4 }], 1),
        ];
        const late = {
            ...early,
            turn: 9,
            reserves: {
                1: { ...early.reserves[1] },
                2: { ...early.reserves[2] },
            },
        };
        const config = configuration(["futurePotential"]);

        expect(
            evaluateStrategicStateDecomposed(early, config).components.futurePotential.contribution,
        ).toBeGreaterThan(
            evaluateStrategicStateDecomposed(late, config).components.futurePotential.contribution,
        );
    });

    it("reuses objective contexts across profiles without changing evaluations", () => {
        clearStrategicContextCache();
        resetStrategicContextCacheStats();
        const state = snapshot({ 1: 4, 2: 3 });
        state.monsters = [
            createPlacedMonster(
                "unit",
                getDefaultGameConfiguration().monsters.find(({ id }) => id === "ghost")!,
                1,
                { x: 2, y: 4 },
                [{ x: 2, y: 4 }],
                1,
            ),
        ];

        const first = analyzeStrategicContext(state, "on");
        const second = analyzeStrategicContext({ ...state, profile: "offensive" }, "on");
        const stats = getStrategicContextCacheStats();

        expect(second).toEqual(first);
        expect(stats.hits).toBe(1);
        expect(stats.misses).toBe(1);
    });

    it("invalidates context keys for objective position fields only", () => {
        clearStrategicContextCache();
        resetStrategicContextCacheStats();
        const state = snapshot();

        analyzeStrategicContext(state, "on");
        analyzeStrategicContext({ ...state, health: { 1: 3, 2: 4 } }, "on");
        const resourceIndependent = analyzeStrategicContext(
            {
                ...state,
                reserves: {
                    1: { invocation: 1, attack: 0, movement: 0 },
                    2: { ...state.reserves[2] },
                },
            },
            "on",
        );
        const monster = createPlacedMonster(
            "moved",
            getDefaultGameConfiguration().monsters.find(({ id }) => id === "ghost")!,
            1,
            { x: 3, y: 4 },
            [{ x: 3, y: 4 }],
            1,
        );
        analyzeStrategicContext({ ...state, monsters: [monster] }, "on");

        expect(resourceIndependent).toEqual(analyzeStrategicContext(state, "on"));
        expect(getStrategicContextCacheStats().misses).toBe(3);
    });

    it("produces identical decompositions with cache off, on and verify", () => {
        clearStrategicContextCache();
        const state = snapshot({ 1: 4, 2: 2 });
        const base = configuration(["base", "positioning", "military"]);
        const withoutCache = evaluateStrategicStateDecomposed(state, {
            ...base,
            contextCacheMode: "off",
        });
        const withCache = evaluateStrategicStateDecomposed(state, {
            ...base,
            contextCacheMode: "on",
        });
        const verified = evaluateStrategicStateDecomposed(state, {
            ...base,
            contextCacheMode: "verify",
        });

        expect(withCache).toEqual(withoutCache);
        expect(verified).toEqual(withoutCache);
    });

    it("bounds dynamic context memory with LRU eviction", () => {
        clearStrategicContextCache();
        resetStrategicContextCacheStats();
        const state = snapshot();
        for (let turn = 1; turn <= 1030; turn++) {
            analyzeStrategicContext({ ...state, turn }, "on");
        }
        const stats = getStrategicContextCacheStats();

        expect(stats.entries).toBeLessThanOrEqual(1024);
        expect(stats.evictions).toBeGreaterThan(0);
    });
});
