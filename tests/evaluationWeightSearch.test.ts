import { describe, expect, it } from "vitest";
import { getDefaultBoard } from "../src/game/boards";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import {
    DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
    STRATEGIC_EVALUATION_COMPONENTS,
} from "../src/game/ai";
import {
    MAX_EVALUATION_WEIGHT,
    MIN_EVALUATION_WEIGHT,
    crossoverEvaluationWeights,
    mutateEvaluationWeights,
} from "../src/simulation/training/evaluationWeightSearch";
import { trainEvaluationWeights } from "../src/simulation/training";
import { createSeededRandom } from "../src/game/random";
import type { MatchResult, SimulationBatchResult } from "../src/simulation/types";

describe("evaluation weight search", () => {
    it("mutates and crosses valid weights deterministically", () => {
        const firstRandom = createSeededRandom(42);
        const secondRandom = createSeededRandom(42);
        const mutated = mutateEvaluationWeights(
            { ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS },
            firstRandom,
            1,
        );
        const repeated = mutateEvaluationWeights(
            { ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS },
            secondRandom,
            1,
        );
        const crossed = crossoverEvaluationWeights(mutated, repeated, createSeededRandom(43));

        expect(mutated).toEqual(repeated);
        for (const component of STRATEGIC_EVALUATION_COMPONENTS) {
            expect(mutated[component]).toBeGreaterThanOrEqual(MIN_EVALUATION_WEIGHT);
            expect(mutated[component]).toBeLessThanOrEqual(MAX_EVALUATION_WEIGHT);
            expect(crossed[component]).toBeOneOf([mutated[component], repeated[component]]);
        }
    });

    it("keeps test seeds disjoint and preserves reproducible reports", async () => {
        const runner = async (
            options: Parameters<
                NonNullable<Parameters<typeof trainEvaluationWeights>[0]["simulationRunner"]>
            >[0],
        ): Promise<SimulationBatchResult> => {
            const matches = Array.from({ length: options.games }, (_, index) => ({
                id: index,
                seed: options.seed,
                startingPlayer: index % 2 === 0 ? 1 : 2,
                profiles: {
                    1: options.profile1,
                    2: options.profile2,
                },
                winner: null,
                finishReason: "turnLimit",
                turns: options.maxTurns,
                playerHealth: { 1: 4, 2: 4 },
                statistics: {
                    1: { baseDamage: 0, symbolsSpent: { invocation: 0, attack: 0, movement: 0 } },
                    2: { baseDamage: 0, symbolsSpent: { invocation: 0, attack: 0, movement: 0 } },
                },
                finalBoard: { width: 1, height: 1, rows: [], legend: [] },
                finalMonsters: [],
                remainingResources: {
                    1: { invocation: 0, attack: 0, movement: 0 },
                    2: { invocation: 0, attack: 0, movement: 0 },
                },
                history: [],
            })) as unknown as MatchResult[];
            return {
                schemaVersion: 1,
                createdAt: "fixed",
                options,
                configuration: getDefaultGameConfiguration(),
                board: getDefaultBoard(),
                summary: {
                    matches: options.games,
                    wins: { 1: 0, 2: 0 },
                    winsByStartingPlayer: { 1: 0, 2: 0 },
                    draws: options.games,
                    averageTurns: options.maxTurns,
                    winsByProfile: {},
                },
                matches,
            };
        };
        const options = {
            seed: 731,
            maxTurns: 3,
            trainingSeedCount: 1,
            selectionSeedCount: 1,
            validationSeedCount: 1,
            testSeedCount: 1,
            generations: 1,
            populationSize: 2,
            profile: "balanced" as const,
            opponents: ["offensive" as const],
            engines: ["heuristic" as const],
            simulationRunner: runner,
        };

        const first = await trainEvaluationWeights(
            options,
            getDefaultGameConfiguration(),
            getDefaultBoard(),
        );
        const second = await trainEvaluationWeights(
            options,
            getDefaultGameConfiguration(),
            getDefaultBoard(),
        );
        const optimizationSeeds = [
            ...first.trainingSeeds,
            ...first.selectionSeeds,
            ...first.validationSeeds,
        ];

        expect(first.testSeeds.some((seed) => optimizationSeeds.includes(seed))).toBe(false);
        expect(
            first.generations.map(({ candidates }) => candidates.map(({ weights }) => weights)),
        ).toEqual(
            second.generations.map(({ candidates }) => candidates.map(({ weights }) => weights)),
        );
        expect(first.testImproved).toBe(false);
    });
});
