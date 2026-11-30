import { describe, expect, it } from "vitest";
import type { StrategicBotAction, ScoredAction } from "../src/simulation/strategicTypes";
import {
    actionFingerprint,
    createSearchOptimizationMemory,
    getSearchOptimizationMode,
    orderSearchCandidates,
    resolveSearchOptimizations,
} from "../src/simulation/searchOptimizations";
import { allocateAdaptiveSearch } from "../src/simulation/adaptiveSearch";
import { createStats, type MatchState } from "../src/simulation/matchState";
import { createEmptyDiceReserve } from "../src/game/diceResources";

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
});
