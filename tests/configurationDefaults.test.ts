import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const simulationDefaults = vi.hoisted(() => {
    function initialSeed(): number | null {
        return null;
    }

    return {
        profile1: "tracker",
        profile2: "defensive",
        crossProfileMode: true,
        gameCount: 42,
        repetitionCount: 3,
        seed: initialSeed(),
        maxTurns: 47,
        debug: true,
        recordDecisionTraces: true,
        lightweight: false,
        expectiminimax: true,
        expectiminimaxMaxDepth: 2,
        expectiminimaxBranchWidth: 5,
        expectiminimaxNodeBudget: 250,
        simulationMode: "classic",
        engine1: "heuristic",
        engine2: "heuristic",
    };
});

vi.mock("../src/data/configuration", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../src/data/configuration")>();
    return {
        ...actual,
        GAME_OPTIONS: {
            ...actual.GAME_OPTIONS,
            protectFirstDeployment: { default: false },
        },
        DEFAULT_BOARD_PRESET_ID: "tall-arena",
        SIMULATION_DEFAULTS: simulationDefaults,
        SIMULATION_CLI_DEFAULTS: { games: 12, profile: "support" },
    };
});

import {
    buildSimulationOptions,
    createInitialFormValues,
} from "../src/components/simulation/simulationForm";
import { SimulationSettingsFields } from "../src/components/simulation/SimulationSettingsFields";
import { getBoardPresets, getDefaultBoard } from "../src/game/boards";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { parseSimulationArguments } from "../src/simulation/cli/arguments";

afterEach(() => {
    simulationDefaults.seed = null;
    vi.restoreAllMocks();
});

describe("configuration centralisée", () => {
    it("utilise les règles et le plateau par défaut sans renommer les plateaux", () => {
        expect(getDefaultGameConfiguration().protectFirstDeployment).toBe(false);
        expect(getDefaultBoard().id).toBe("tall-arena");
        expect(getBoardPresets().map((board) => board.id)).toEqual([
            "wide-arena",
            "tall-arena",
            "square-arena",
            "bastion",
        ]);
    });

    it("applique les réglages et cases du formulaire, avec une seed dynamique", () => {
        vi.spyOn(Date, "now").mockReturnValue(123456);
        expect(createInitialFormValues()).toEqual({
            profile1: "tracker",
            profile2: "defensive",
            crossProfileMode: true,
            gameCount: "42",
            repetitionCount: "3",
            seed: "123456",
            maxTurns: "47",
            debug: true,
            recordDecisionTraces: true,
            decisionTraceLevel: "light",
            lightweight: false,
            expectiminimax: true,
            expectiminimaxMaxDepth: "2",
            expectiminimaxMaxDepth1: "2",
            expectiminimaxMaxDepth2: "2",
            expectiminimaxBranchWidth: "5",
            expectiminimaxBranchWidth1: "5",
            expectiminimaxBranchWidth2: "5",
            expectiminimaxNodeBudget: "250",
            expectiminimaxNodeBudget1: "250",
            expectiminimaxNodeBudget2: "250",
            strategicTimeBudgetMs: "250",
            strategicTimeBudgetMs1: "250",
            strategicTimeBudgetMs2: "250",
            adaptiveSearchEnabled: true,
            adaptiveSearchEnabled1: true,
            adaptiveSearchEnabled2: true,
            maxAdaptiveNodeBudget: "1000",
            maxAdaptiveNodeBudget1: "1000",
            maxAdaptiveNodeBudget2: "1000",
            reservedCriticalNodes: "500",
            reservedCriticalNodes1: "500",
            reservedCriticalNodes2: "500",
            simulationMode: "classic",
            engine1: "heuristic",
            engine2: "heuristic",
        });
    });

    it("respecte une seed fixe et les défauts distincts de la CLI", () => {
        simulationDefaults.seed = 987;
        vi.spyOn(Date, "now").mockReturnValue(123456);
        expect(createInitialFormValues().seed).toBe("987");
        const { options } = parseSimulationArguments([], getDefaultGameConfiguration());
        expect(options).toMatchObject({
            games: 12,
            seed: 987,
            maxTurns: 47,
            profile1: "support",
            profile2: "support",
        });
        simulationDefaults.seed = null;
        expect(parseSimulationArguments([], getDefaultGameConfiguration()).options.seed).toBe(
            123456,
        );
        expect(
            parseSimulationArguments(["--seed", "99"], getDefaultGameConfiguration()).options.seed,
        ).toBe(99);
        expect(
            parseSimulationArguments(["--workers", "2"], getDefaultGameConfiguration()).options,
        ).not.toHaveProperty("workers");
    });

    it("masque uniquement les champs du joueur piloté par la recherche adaptative", () => {
        const values = { ...createInitialFormValues() };
        values.engine1 = "minimax";
        values.engine2 = "hybrid";
        values.expectiminimaxMaxDepth1 = "3";
        values.expectiminimaxMaxDepth2 = "6";
        values.adaptiveSearchEnabled1 = true;
        values.adaptiveSearchEnabled2 = false;

        const markup = renderToStaticMarkup(
            createElement(SimulationSettingsFields, {
                values,
                onChange: () => undefined,
            }),
        );
        expect(markup).toContain("Recherche du joueur 1 — Minimax");
        expect(markup).toContain("Recherche du joueur 2 — hybride");
        expect(markup).not.toContain("Budget de nœuds</label>");
        expect(markup).toContain('value="6"');
        expect(markup).toContain("Budget temporel (ms)");
        expect(markup).toContain("Les paramètres sont automatiquement déterminés par le moteur");

        const built = buildSimulationOptions(values);
        if ("error" in built) throw new Error(built.error);
        expect(built.options.playerOptions?.[1]).toMatchObject({
            adaptiveSearchEnabled: true,
            expectiminimaxMaxDepth: 3,
        });
        expect(built.options.playerOptions?.[2]).toMatchObject({
            adaptiveSearchEnabled: false,
            expectiminimaxMaxDepth: 6,
        });
        expect(values.expectiminimaxMaxDepth1).toBe("3");
        expect(values.expectiminimaxMaxDepth2).toBe("6");
    });
});
