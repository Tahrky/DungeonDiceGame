import { describe, expect, it } from "vitest";
import { createAITournamentPairs } from "../src/simulation/workerPool";
import { analyzeEngineTournament } from "../src/simulation/tournament";
import type { MatchResult } from "../src/simulation/types";
import { getDefaultBoard } from "../src/game/boards";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { runSimulations } from "../src/simulation/simulator";
import { analyzeSimulationData, parseSimulationData } from "../src/simulation/analysis";
import { BOT_ENGINE_TYPES } from "../src/simulation/engines";

describe("tournoi des moteurs", () => {
    it("alterne le joueur de départ dès le premier cycle", () => {
        const result = runSimulations(
            {
                games: createAITournamentPairs().length,
                seed: 42,
                maxTurns: 1,
                profile1: "balanced",
                profile2: "balanced",
                enginePairs: createAITournamentPairs(),
                engineTournament: true,
                expectiminimaxMaxDepth: 1,
                expectiminimaxBranchWidth: 1,
                expectiminimaxNodeBudget: 10,
                mctsMaxIterations: 2,
                mctsTimeBudgetMs: 0,
                mctsRolloutPolicy: "random",
                mctsRolloutMaxActions: 2,
                decisionTraceLevel: "detailed",
            },
            getDefaultGameConfiguration(),
            getDefaultBoard(),
        );

        expect(result.matches.filter((match) => match.startingPlayer === 1)).toHaveLength(8);
        expect(result.matches.filter((match) => match.startingPlayer === 2)).toHaveLength(8);
        const data = parseSimulationData(result);
        if (!data) throw new Error("Export du tournoi attendu comme valide.");
        const analytics = analyzeSimulationData(data);
        expect(analytics.startingPlayerOutcomes[1].matches).toBe(8);
        expect(analytics.startingPlayerOutcomes[2].matches).toBe(8);
        const mctsMatch = result.matches.find(
            (match) =>
                (match.engines?.[1] === "mcts" || match.engines?.[2] === "mcts") &&
                ((match.statistics[1].mctsDecisions ?? 0) > 0 ||
                    (match.statistics[2].mctsDecisions ?? 0) > 0),
        );
        if (!mctsMatch) throw new Error("Confrontation MCTS introuvable.");
        const mctsPlayer =
            mctsMatch.statistics[1].mctsDecisions ? 1 : 2;
        expect(mctsMatch.statistics[mctsPlayer].mctsDecisions).toBeGreaterThan(0);
        expect(mctsMatch.statistics[mctsPlayer].mctsIterations).toBeGreaterThan(0);
        const mctsStats = mctsMatch.statistics[mctsPlayer];
        expect(mctsStats.mctsIterations).toBeLessThanOrEqual(mctsStats.mctsIterationBudget ?? 0);
        expect(mctsStats.mctsRootActionsVisited).toBeGreaterThan(0);
        expect(mctsStats.mctsRootLegalActions).toBeGreaterThan(0);
        expect(mctsStats.mctsRootExpandedActions).toBeGreaterThan(0);
        const mctsTrace = mctsMatch.decisionTraces?.find(
            (trace) =>
                trace.player === mctsPlayer &&
                trace.searchSummary?.mctsDiagnostics !== undefined,
        );
        expect(mctsTrace?.searchSummary?.mctsDiagnostics?.rootLegalActionCount).toBeGreaterThan(0);
        expect(
            (mctsStats.mctsRootActionsVisited ?? 0) +
                (mctsStats.mctsRootActionsUnvisited ?? 0),
        ).toBe(mctsStats.mctsRootActionCount);
        expect(mctsStats.mctsElapsedMs).toBeGreaterThan(0);
    });

    it("génère toutes les confrontations ordonnées des moteurs disponibles", () => {
        expect(createAITournamentPairs()).toEqual(
            BOT_ENGINE_TYPES.flatMap((engine1) =>
                BOT_ENGINE_TYPES.map((engine2) => ({ engine1, engine2 })),
            ),
        );
    });

    it("compte les victoires, nuls et points de classement", () => {
        const matches = [
            {
                winner: 1,
                startingPlayer: 1,
                turns: 10,
                engines: { 1: "heuristic", 2: "minimax" },
            },
            {
                winner: null,
                startingPlayer: 2,
                turns: 20,
                engines: { 1: "hybrid", 2: "heuristic" },
            },
        ] as unknown as MatchResult[];

        const ranking = analyzeEngineTournament(matches);
        const heuristic = ranking.find(({ engine }) => engine === "heuristic")!;
        expect(heuristic.played).toBe(2);
        expect(heuristic.wins).toBe(1);
        expect(heuristic.draws).toBe(1);
        expect(heuristic.points).toBe(1.5);
    });

    it("joue le même nombre de parties et partage les mêmes seeds entre moteurs", () => {
        const result = runSimulations(
            {
                games: 32,
                seed: 731,
                maxTurns: 1,
                profile1: "balanced",
                profile2: "balanced",
                enginePairs: createAITournamentPairs(),
                engineTournament: true,
                expectiminimaxMaxDepth: 1,
                expectiminimaxBranchWidth: 1,
                expectiminimaxNodeBudget: 10,
                mctsMaxIterations: 2,
                mctsTimeBudgetMs: 0,
                mctsRolloutPolicy: "random",
                mctsRolloutMaxActions: 2,
            },
            getDefaultGameConfiguration(),
            getDefaultBoard(),
        );
        const countByEngine = new Map<string, number>();
        const seedCounts = new Map<number, number>();
        for (const match of result.matches) {
            seedCounts.set(match.seed, (seedCounts.get(match.seed) ?? 0) + 1);
            for (const engine of Object.values(match.engines ?? {})) {
                countByEngine.set(engine, (countByEngine.get(engine) ?? 0) + 1);
            }
        }

        expect(countByEngine.get("heuristic")).toBe(16);
        expect(countByEngine.get("minimax")).toBe(16);
        expect(countByEngine.get("hybrid")).toBe(16);
        expect(countByEngine.get("mcts")).toBe(16);
        expect([...seedCounts.values()]).toEqual([16, 16]);
        expect(result.matches.filter((match) => match.startingPlayer === 1)).toHaveLength(16);
        expect(result.matches.filter((match) => match.startingPlayer === 2)).toHaveLength(16);
    });
});
