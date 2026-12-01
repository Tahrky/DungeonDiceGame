import { describe, expect, it } from "vitest";
import type { StrategicBotAction, ScoredAction } from "../src/simulation/strategicTypes";
import {
    actionFingerprint,
    createSearchOptimizationMemory,
    getSearchOptimizationMode,
    evaluateOpponentResponses,
    orderSearchCandidates,
    resolveSearchOptimizations,
} from "../src/simulation/searchOptimizations";
import { allocateAdaptiveSearch } from "../src/simulation/adaptiveSearch";
import { createStats, type MatchState } from "../src/simulation/matchState";
import { createEmptyDiceReserve } from "../src/game/diceResources";
import { createCustomBoard } from "../src/game/boards";
import {
    selectDiverseRanked,
    type StrategicDecisionContext,
} from "../src/simulation/strategicActions";

function conversion(targetSymbol: "invocation" | "attack" | "movement"): ScoredAction {
    const action: StrategicBotAction = {
        type: "convert",
        player: 1,
        choice: {
            sourceSymbols:
                targetSymbol === "invocation"
                    ? ["attack", "movement"]
                    : ["invocation", targetSymbol === "attack" ? "movement" : "attack"],
            targetSymbol,
        },
    };
    return { action, score: targetSymbol === "movement" ? 10 : 1 };
}

describe("search optimizations", () => {
    it("uses the principal variation before the heuristic score", () => {
        const preferred = conversion("invocation");
        const heuristic = conversion("movement");
        const memory = createSearchOptimizationMemory();
        memory.principalVariation.set("root", actionFingerprint(preferred.action));

        const ordered = orderSearchCandidates(
            [heuristic, preferred],
            2,
            "root",
            memory,
            resolveSearchOptimizations({ moveOrdering: true, principalVariation: true }),
        );

        expect(ordered[0]?.action).toEqual(preferred.action);
    });

    it("does not reuse a killer action absent from the legal candidates", () => {
        const legal = conversion("attack");
        const absent = conversion("movement");
        const memory = createSearchOptimizationMemory();
        memory.killers.set(2, [actionFingerprint(absent.action)]);

        expect(
            orderSearchCandidates(
                [legal],
                2,
                "node",
                memory,
                resolveSearchOptimizations({ killerMoves: true }),
            ),
        ).toEqual([legal]);
    });

    it("keeps adversarial, probabilistic and robust opponent models distinct", () => {
        const responses = [
            { value: -4, prior: 1 },
            { value: 6, prior: 10 },
            { value: 2, prior: 3 },
        ];
        expect(evaluateOpponentResponses(responses, "adversarial")).toBe(-4);
        expect(evaluateOpponentResponses(responses, "probabilistic")).toBeGreaterThan(-4);
        expect(evaluateOpponentResponses(responses, "robust")).toBeGreaterThan(-4);
        expect(evaluateOpponentResponses(responses, "robust")).toBeLessThan(
            evaluateOpponentResponses(responses, "probabilistic"),
        );
    });

    it("provides independent benchmark modes", () => {
        expect(getSearchOptimizationMode("reference")).toEqual(
            expect.objectContaining({
                moveOrdering: false,
                transpositionTable: false,
                lateMoveReduction: false,
            }),
        );
        expect(getSearchOptimizationMode("ordering")).toEqual(
            expect.objectContaining({
                moveOrdering: true,
                transpositionTable: false,
            }),
        );
        expect(getSearchOptimizationMode("transposition")).toEqual(
            expect.objectContaining({
                moveOrdering: false,
                transpositionTable: true,
            }),
        );
        expect(getSearchOptimizationMode("all-quiescence").equivalentActions).toBe(true);
    });

    it("never lets adaptive presets exceed configured search resources", () => {
        const state = {
            adaptiveSearchEnabled: true,
            adaptiveDepthEnabled: true,
            adaptiveWidthEnabled: true,
            adaptiveBudgetEnabled: true,
            profiles: { 1: "balanced", 2: "balanced" },
            tactics: { 1: "balanced", 2: "balanced" },
            reserves: {
                1: createEmptyDiceReserve(),
                2: createEmptyDiceReserve(),
            },
            statistics: { 1: createStats(), 2: createStats() },
        } as unknown as MatchState;

        const allocated = allocateAdaptiveSearch(state, "critical", {
            maxDepth: 2,
            branchWidth: 5,
            nodeBudget: 120,
            timeBudgetMs: 300,
        });

        expect(allocated.maxDepth).toBeLessThanOrEqual(2);
        expect(allocated.branchWidth).toBeLessThanOrEqual(5);
        expect(allocated.nodeBudget).toBeLessThanOrEqual(120);
        expect(allocated.timeBudgetMs).toBeLessThanOrEqual(300);
    });

    it("preserves tactical, movement, summon and economic diversity within the width", () => {
        const context = {
            state: {
                health: { 1: 3, 2: 1 },
                monsters: [
                    {
                        id: "mover",
                        position: { x: 2, y: 4 },
                        cells: [{ x: 2, y: 4 }],
                        owner: 1,
                    },
                ],
            },
            board: createCustomBoard(9, 9),
            diversificationOptions: {
                enabled: true,
                minCategories: 4,
                maxCandidatesPerCategory: 2,
                protectTacticalActions: true,
                categoryPriority: [
                    "tactical",
                    "defense",
                    "attack",
                    "summon",
                    "movement",
                    "convert",
                ],
            },
        } as unknown as StrategicDecisionContext;
        const tactical = {
            action: {
                type: "attack",
                choice: {
                    attackerId: "attacker",
                    attackIndex: 0,
                    target: { x: 7, y: 4 },
                    features: {
                        damage: 2,
                        kills: 0,
                        statusDamage: 0,
                        baseDamage: 1,
                        healing: 0,
                        clearedEffects: 0,
                        buffs: 0,
                        cooldownsReduced: 0,
                        friendlyDamage: 0,
                    },
                    score: 1000,
                },
            },
            score: 1000,
        } as ScoredAction;
        const ranked: ScoredAction[] = [
            tactical,
            conversion("attack"),
            conversion("invocation"),
            {
                action: {
                    type: "summon",
                    monsterId: "ghost",
                    placement: { position: { x: 1, y: 4 }, cells: [{ x: 1, y: 4 }] },
                    candidateCount: 1,
                },
                score: 20,
            },
            {
                action: {
                    type: "move",
                    monsterId: "mover",
                    movement: {
                        position: { x: 3, y: 4 },
                        path: [
                            { x: 2, y: 4 },
                            { x: 3, y: 4 },
                        ],
                        routeProgress: 0,
                    },
                    cost: 1,
                    description: "test",
                },
                score: 10,
            },
        ];

        const selected = selectDiverseRanked(ranked, context, 1, 4, true);

        expect(selected).toHaveLength(4);
        expect(selected).toContain(tactical);
        expect(new Set(selected.map(({ action }) => action.type)).size).toBe(4);
    });
});
