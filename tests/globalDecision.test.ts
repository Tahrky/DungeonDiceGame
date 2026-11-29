import { describe, expect, it } from "vitest";
import { createCustomBoard } from "../src/game/boards";
import type { BotEngineType } from "../src/game/botConfiguration";
import { DEFAULT_BOT_STRATEGY_WEIGHTS } from "../src/game/botProfiles";
import { createEmptyDiceReserve } from "../src/game/diceResources";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { createPlacedMonster } from "../src/game/monsterActions";
import {
    applyStrategicAction,
    chooseStrategicAction,
    type StrategicDecisionContext,
} from "../src/simulation/strategicDecision";
import { createStats, type MatchState } from "../src/simulation/matchState";
import type { Monster, PlayerId } from "../src/types/GameTypes";

const ENGINES: readonly BotEngineType[] = ["heuristic", "minimax", "hybrid"];

function createState(engine: BotEngineType): MatchState {
    return {
        turn: 2,
        currentPlayer: 1,
        profiles: { 1: "balanced", 2: "balanced" },
        engines: { 1: engine, 2: engine },
        tactics: { 1: "balanced", 2: "balanced" },
        allowBaseAttackOnSummonTurn: true,
        protectFirstDeployment: false,
        winner: null,
        finishReason: "turnLimit",
        health: { 1: 3, 2: 3 },
        reserves: { 1: createEmptyDiceReserve(), 2: createEmptyDiceReserve() },
        monsters: [],
        movementStagnation: {},
        history: [],
        statistics: { 1: createStats(), 2: createStats() },
        nextMonsterId: 1,
        monstersKilledForVictory: 7,
        strategyWeights: {
            1: DEFAULT_BOT_STRATEGY_WEIGHTS,
            2: DEFAULT_BOT_STRATEGY_WEIGHTS,
        },
        expectiminimaxConfig: { maxDepth: 2, branchWidth: 4, nodeBudget: 120 },
        decisionTraces: [],
    };
}

function getMonster(id: string): Monster {
    const monster = getDefaultGameConfiguration().monsters.find((candidate) => candidate.id === id);
    if (!monster) throw new Error(`Monstre introuvable : ${id}`);
    return monster;
}

function createContext(engine: BotEngineType): StrategicDecisionContext {
    const configuration = getDefaultGameConfiguration();
    const ghost = getMonster("ghost");
    const archer = getMonster("archer");
    return {
        state: createState(engine),
        configuration,
        board: createCustomBoard(9, 9),
        deckMonsters: { 1: [ghost, archer], 2: [ghost, archer] },
    };
}

function addMonster(
    context: StrategicDecisionContext,
    id: string,
    monsterId: string,
    owner: PlayerId,
    x: number,
    y: number,
): void {
    const monster = getMonster(monsterId);
    const cells = [
        { x, y },
        { x: Math.min(8, x + 1), y },
        { x: Math.min(8, x + 2), y },
        { x, y: Math.min(8, y + 1) },
        { x: Math.min(8, x + 1), y: Math.min(8, y + 1) },
        { x: Math.min(8, x + 2), y: Math.min(8, y + 1) },
    ];
    context.state.monsters.push(
        createPlacedMonster(id, monster, owner, { x, y }, cells, 1),
    );
    context.state.nextMonsterId++;
}

describe.each(ENGINES)("moteur stratégique %s", (engine) => {
    it("compare les unités et leurs placements lors d'une invocation", () => {
        const context = createContext(engine);
        context.state.reserves[1].invocation = 2;

        const action = chooseStrategicAction(context, 1);

        expect(action?.type).toBe("summon");
        expect(
            context.state.decisionTraces?.[0]?.candidates
                .filter(({ actionType }) => actionType === "summon")
                .map(({ attackerMonsterId }) => attackerMonsterId),
        ).toContain("");
    });

    it("convertit uniquement pour débloquer une attaque utile", () => {
        const context = createContext(engine);
        context.configuration = { ...context.configuration, maxMonstersPerPlayer: 1 };
        addMonster(context, "attacker", "ghost", 1, 3, 3);
        addMonster(context, "target", "ghost", 2, 4, 3);
        context.state.reserves[1].invocation = 2;

        const conversion = chooseStrategicAction(context, 1);
        expect(conversion?.type).toBe("convert");
        if (!conversion) throw new Error("Conversion attendue.");

        const converted = applyStrategicAction(context, context.state, conversion);
        if (!converted) throw new Error("Conversion invalide.");
        expect(chooseStrategicAction({ ...context, state: converted }, 1)?.type).toBe("attack");
    });

    it("sélectionne une destination légale parmi tous les chemins", () => {
        const context = createContext(engine);
        addMonster(context, "traveler", "ghost", 1, 1, 4);
        context.state.reserves[1].movement = 1;

        const action = chooseStrategicAction(context, 1);

        expect(action?.type).toBe("move");
        if (action?.type !== "move") return;
        expect(action.movement.path[0]).toEqual({ x: 1, y: 4 });
        expect(action.movement.path.length).toBeGreaterThan(1);
    });

    it("compare les attaques avec les autres catégories dans le même espace", () => {
        const context = createContext(engine);
        addMonster(context, "attacker", "ghost", 1, 3, 3);
        addMonster(context, "target", "ghost", 2, 4, 3);
        context.configuration = { ...context.configuration, maxMonstersPerPlayer: 1 };
        context.state.reserves[1].attack = 1;
        context.state.reserves[1].movement = 1;
        context.state.expectiminimaxConfig!.branchWidth = 20;

        const action = chooseStrategicAction(context, 1);

        expect(action?.type).toBe("attack");
        expect(context.state.decisionTraces?.[0]?.candidates.some(
            ({ actionType }) => actionType === "move",
        )).toBe(true);
    });
});
