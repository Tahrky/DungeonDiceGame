import { describe, expect, it } from "vitest";
import { createCustomBoard } from "../src/game/boards";
import type { BotEngineType } from "../src/game/botConfiguration";
import { DEFAULT_BOT_STRATEGY_WEIGHTS } from "../src/game/botProfiles";
import { createEmptyDiceReserve } from "../src/game/diceResources";
import { getDefaultGameConfiguration } from "../src/game/gameConfiguration";
import { createPlacedMonster } from "../src/game/monsterActions";
import {
    chooseStrategicAction,
    searchQuiescence,
    applyStrategicAction,
    type StrategicDecisionContext,
} from "../src/simulation/strategicDecision";
import {
    evaluateContextPotential,
    generateLegalStrategicActions,
    getDiceOutcomes,
    scoreAction,
} from "../src/simulation/strategicActions";
import { findConfirmedImmediateWinMiss } from "../src/simulation/decisionErrorEvidence";
import { decisionActionIdentity } from "../src/simulation/decisionActionIdentity";
import { ADAPTIVE_SEARCH_PRESETS, allocateAdaptiveSearch } from "../src/simulation/adaptiveSearch";
import { cloneMatchState, createStats, type MatchState } from "../src/simulation/matchState";
import { finishPlayerTurn } from "../src/simulation/combat/turnFlow";
import { configurePlayerSearch } from "../src/simulation/playerSearchSettings";
import type { SimulationOptions } from "../src/simulation/types";
import type { SearchBudget } from "../src/simulation/strategicSearchBudget";
import {
    createSearchOptimizationCounters,
    createSearchOptimizationMemory,
    resolveSearchOptimizations,
} from "../src/simulation/searchOptimizations";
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
    context.state.monsters.push(createPlacedMonster(id, monster, owner, { x, y }, cells, 1));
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

    describe("diagnostics de génération des candidats", () => {
        it("compte les candidats bruts, validés et rejetés par catégorie en mode debug", () => {
            const context = createContext("heuristic");
            context.state.debug = true;
            context.state.reserves[1].invocation = 2;

            chooseStrategicAction(context, 1);

            const counts = context.state.decisionTraces?.[0]?.performance?.candidateGeneration;
            expect(counts).toBeDefined();
            for (const category of Object.keys(counts?.raw ?? {})) {
                expect(counts?.raw[category]).toBe(
                    (counts?.validated[category] ?? 0) + (counts?.rejected[category] ?? 0),
                );
            }
            expect(counts?.raw.summon).toBeGreaterThan(0);
        });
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
        const nextAction = chooseStrategicAction({ ...context, state: converted }, 1);
        expect(nextAction?.type).toBeDefined();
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
        expect(action.movement.routeProgress).toBeGreaterThan(0);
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
        expect(
            context.state.decisionTraces?.[0]?.candidates.some(
                ({ actionType }) => actionType === "move",
            ),
        ).toBe(true);
    });
});

it("partage le budget entre tous les candidats et conserve une décision si le temps manque", () => {
    const context = createContext("minimax");
    context.state.adaptiveSearchEnabled = false;
    context.state.expectiminimaxConfig = { maxDepth: 3, branchWidth: 6, nodeBudget: 10 };
    context.state.strategicTimeBudgetMs = 1;
    addMonster(context, "attacker", "ghost", 1, 3, 3);
    addMonster(context, "target", "ghost", 2, 4, 3);
    context.state.reserves[1].attack = 1;

    expect(chooseStrategicAction(context, 1)?.type).toBeDefined();
    const metrics = context.state.statistics[1].strategicDecisions;
    const allocation = Object.values(metrics ?? {}).reduce(
        (total, value) => total + (value?.statesCloned ?? 0),
        0,
    );
    expect(context.state.statistics[1].searchNodes + allocation).toBeLessThanOrEqual(10);
});

it("enregistre la limite temporelle observée dans la trace", () => {
    const context = createContext("minimax");
    context.state.adaptiveSearchEnabled = false;
    context.state.strategicTimeBudgetMs = 0;
    context.state.reserves[1].attack = 2;
    chooseStrategicAction(context, 1);
    expect(context.state.decisionTraces?.[0]?.searchSummary?.limitReason).toBe("time");
});

it("distingue les candidats écartés à la racine sans changer la décision", () => {
    const traced = createContext("minimax");
    const ordinary = createContext("minimax");
    for (const context of [traced, ordinary]) {
        context.state.adaptiveSearchEnabled = false;
        context.state.expectiminimaxConfig = { maxDepth: 1, branchWidth: 6, nodeBudget: 120 };
        context.state.reserves[1].invocation = 3;
    }
    ordinary.state.decisionTraces = undefined;
    traced.state.decisionTraceLevel = "detailed";

    const selected = chooseStrategicAction(traced, 1);
    expect(decisionActionIdentity(selected)).toBe(
        decisionActionIdentity(chooseStrategicAction(ordinary, 1)),
    );
    const candidates = traced.state.decisionTraces?.[0]?.candidates ?? [];
    expect(candidates.length).toBeGreaterThan(2);
    expect(
        candidates.some(
            ({ rootSearchStatus }) =>
                rootSearchStatus === "excludedBudget" || rootSearchStatus === "excludedQuiet",
        ),
    ).toBe(true);
    expect(
        candidates.every(({ rootSearchStatus }) => rootSearchStatus !== undefined),
    ).toBe(true);
    const trace = traced.state.decisionTraces?.[0];
    if (trace?.searchScore !== undefined)
        expect(trace.principalVariation?.steps[0]?.action).toBe(decisionActionIdentity(selected));
});

it("limite les candidats des traces légères tout en gardant la décision choisie", () => {
    const context = createContext("heuristic");
    context.state.decisionTraceLevel = "light";
    context.state.reserves[1].invocation = 3;

    const selected = chooseStrategicAction(context, 1);
    const trace = context.state.decisionTraces?.[0];

    expect(trace?.candidates).toHaveLength(5);
    expect(trace?.candidates.filter(({ selected: isSelected }) => isSelected)).toHaveLength(1);
    expect(trace?.candidates.find(({ selected: isSelected }) => isSelected)?.actionType).toBe(
        selected?.type,
    );
    expect(trace?.candidates.every(({ summary }) => Boolean(summary))).toBe(true);
});

it("n'altère jamais l'état réel pendant la génération ou la recherche", () => {
    const context = createContext("minimax");
    addMonster(context, "attacker", "ghost", 1, 3, 3);
    addMonster(context, "target", "ghost", 2, 4, 3);
    context.state.reserves[1].attack = 2;
    context.state.reserves[1].movement = 2;
    const before = structuredClone({
        reserves: context.state.reserves,
        health: context.state.health,
        monsters: context.state.monsters,
    });

    chooseStrategicAction(context, 1);

    expect({
        reserves: context.state.reserves,
        health: context.state.health,
        monsters: context.state.monsters,
    }).toEqual(before);
});

it("capture les réponses adverses examinées sans modifier la décision", () => {
    const makeContext = () => {
        const context = createContext("minimax");
        context.configuration = { ...context.configuration, diceCount: 0 };
        context.state.adaptiveSearchEnabled = false;
        context.state.expectiminimaxConfig = { maxDepth: 1, branchWidth: 2, nodeBudget: 2000 };
        context.state.reserves[1].attack = 2;
        context.state.reserves[2].attack = 2;
        return context;
    };
    const expected = chooseStrategicAction(makeContext(), 1);
    const context = makeContext();
    const replies: { root: string; legal: boolean; player: PlayerId }[] = [];
    context.onOpponentSearchAction = (root, branch, action) => {
        replies.push({
            root: decisionActionIdentity(root),
            legal: generateLegalStrategicActions(
                { ...branch, performance: undefined, shouldStop: undefined },
                branch.state.currentPlayer,
            ).some((legal) => decisionActionIdentity(legal) === decisionActionIdentity(action)),
            player: branch.state.currentPlayer,
        });
    };
    const actual = chooseStrategicAction(context, 1);
    expect(decisionActionIdentity(actual)).toBe(decisionActionIdentity(expected));
    expect(replies.length).toBeGreaterThan(0);
    expect(replies.some(({ root }) => root === decisionActionIdentity(actual))).toBe(true);
    expect(replies.every(({ legal, player }) => legal && player === 2)).toBe(true);
});

it("exécute une victoire immédiate sans consommer de budget de recherche", () => {
    const context = createContext("minimax");
    context.state.health[2] = 1;
    addMonster(context, "finisher", "ghost", 1, 7, 4);
    context.state.reserves[1].attack = 1;
    context.state.statistics[1].turnsSinceLastAttack = 4;
    context.state.antiStagnation = {
        1: { enabled: true, threshold: 2, intensity: 10_000 },
    };

    expect(chooseStrategicAction(context, 1)?.type).toBe("attack");
    const trace = context.state.decisionTraces?.[0];
    expect(trace?.criticality).toBe("critical");
    expect(trace?.criticalityReasons).toContain("victoire immédiate disponible");
    expect(context.state.statistics[1].searchNodes).toBe(0);
    expect(context.state.statistics[1].antiStagnationTriggers).toBe(0);
});

it("applique le bonus de progression aux moteurs expérimentaux, sans modifier HEURISTIC", () => {
    const minimax = createContext("minimax");
    addMonster(minimax, "traveler", "ghost", 1, 1, 4);
    minimax.state.reserves[1].movement = 1;
    const move = generateLegalStrategicActions(minimax, 1).find((action) => action.type === "move");
    if (move?.type !== "move") throw new Error("Déplacement attendu.");

    minimax.state.experimentalRouteProgress = { 1: true };
    const withProgress = scoreAction(minimax, 1, move);
    const withoutProgress = scoreAction(minimax, 1, {
        ...move,
        movement: { ...move.movement, routeProgress: 0 },
    });
    expect(withProgress).not.toBeNull();
    expect(withoutProgress).not.toBeNull();
    expect(withProgress!.score - withoutProgress!.score).toBeCloseTo(
        move.movement.routeProgress * 4 * DEFAULT_BOT_STRATEGY_WEIGHTS.movementRoute,
    );

    const heuristic = createContext("heuristic");
    addMonster(heuristic, "traveler", "ghost", 1, 1, 4);
    heuristic.state.reserves[1].movement = 1;
    const heuristicMove = generateLegalStrategicActions(heuristic, 1).find(
        (action) => action.type === "move",
    );
    if (heuristicMove?.type !== "move") throw new Error("Déplacement attendu.");
    heuristic.state.experimentalRouteProgress = { 1: true };
    const heuristicWithSetting = scoreAction(heuristic, 1, heuristicMove);
    const heuristicWithoutSetting = scoreAction(heuristic, 1, {
        ...heuristicMove,
        movement: { ...heuristicMove.movement, routeProgress: 0 },
    });
    expect(heuristicWithSetting?.score).toBe(heuristicWithoutSetting?.score);
});

it("déclenche l'anti-stagnation et choisit une avancée sûre après le seuil", () => {
    const context = createContext("minimax");
    addMonster(context, "traveler", "ghost", 1, 1, 4);
    context.state.reserves[1].movement = 1;
    context.state.statistics[1].turnsSinceLastAttack = 2;
    context.state.antiStagnation = {
        1: { enabled: true, threshold: 2, intensity: 10_000 },
    };

    const action = chooseStrategicAction(context, 1);

    expect(action?.type).toBe("move");
    if (action?.type === "move") expect(action.movement.routeProgress).toBeGreaterThan(0);
    expect(context.state.statistics[1].antiStagnationTriggers).toBe(1);
    expect(context.state.statistics[1].progressionActionsSelected).toBe(1);
});

it("copie et met à jour le compteur des tours depuis la dernière attaque", () => {
    const state = createState("minimax");
    state.attacksThisTurn = { 1: false, 2: false };
    state.statistics[1].turnsSinceLastAttack = 2;

    const clone = cloneMatchState(state);
    expect(clone.statistics[1].turnsSinceLastAttack).toBe(2);
    finishPlayerTurn(state, 1);
    expect(state.statistics[1].turnsSinceLastAttack).toBe(3);

    state.attacksThisTurn![1] = true;
    finishPlayerTurn(state, 1);
    expect(state.statistics[1].turnsSinceLastAttack).toBe(0);
    expect(state.attacksThisTurn![1]).toBe(false);
});

it("applique les options anti-stagnation globales avec priorité aux réglages par joueur", () => {
    const context = createContext("minimax");
    const options: SimulationOptions = {
        games: 1,
        seed: 1,
        maxTurns: 1,
        profile1: "balanced",
        profile2: "balanced",
        experimentalRouteProgress: true,
        antiStagnationEnabled: true,
        antiStagnationThreshold: 2,
        antiStagnationIntensity: 9,
        playerOptions: {
            1: { experimentalRouteProgress: false, antiStagnationThreshold: 4 },
        },
    };

    configurePlayerSearch(context.state, options, 1);
    configurePlayerSearch(context.state, options, 2);

    expect(context.state.experimentalRouteProgress).toEqual({ 1: false, 2: true });
    expect(context.state.antiStagnation).toEqual({
        1: { enabled: true, threshold: 4, intensity: 9 },
        2: { enabled: true, threshold: 2, intensity: 9 },
    });
});

it("confirme uniquement une fin de tour qui ignore une attaque légale immédiatement gagnante", () => {
    const context = createContext("minimax");
    context.state.health[2] = 1;
    addMonster(context, "finisher", "ghost", 1, 7, 4);
    context.state.reserves[1].attack = 1;
    const legal = generateLegalStrategicActions(context, 1);
    const before = structuredClone({
        health: context.state.health,
        monsters: context.state.monsters,
        reserves: context.state.reserves,
    });

    const evidence = findConfirmedImmediateWinMiss(context, "endTurn", legal);
    expect(evidence?.category).toBe("victoire immédiate ignorée");
    expect(evidence?.winningAction).toBeDefined();
    expect(findConfirmedImmediateWinMiss(context, evidence!.winningAction, legal)).toBeUndefined();
    expect({
        health: context.state.health,
        monsters: context.state.monsters,
        reserves: context.state.reserves,
    }).toEqual(before);
    context.state.health[2] = 2;
    expect(findConfirmedImmediateWinMiss(context, "endTurn", legal)).toBeUndefined();
    context.state.health[2] = 1;
    context.state.reserves[1].attack = 0;
    expect(
        findConfirmedImmediateWinMiss(
            context,
            "endTurn",
            generateLegalStrategicActions(context, 1),
        ),
    ).toBeUndefined();
});

it("réduit le calcul des positions calmes mais réserve du budget aux situations tactiques", () => {
    const quiet = createContext("minimax");
    quiet.board = createCustomBoard(15, 9);
    addMonster(quiet, "traveler", "ghost", 1, 1, 4);
    quiet.state.reserves[1].movement = 1;
    quiet.state.expectiminimaxConfig = { maxDepth: 3, branchWidth: 6, nodeBudget: 120 };
    chooseStrategicAction(quiet, 1);

    const trace = quiet.state.decisionTraces?.[0];
    expect(trace?.criticality).toBe("quiet");
    expect(trace?.searchConfiguration?.maxDepth).toBe(1);
    expect(trace?.searchConfiguration?.branchWidth).toBe(2);
    expect(trace?.searchConfiguration?.nodeBudget).toBeLessThan(120);
    expect(trace?.searchSummary?.nodeBudget).toBe(28);
    expect(trace?.searchSummary?.nominalNodeBudget).toBe(120);
    expect(trace?.searchSummary?.workBudget).toBe(28 * 64);
});

it("conserve la totalité de la distribution exacte des dés", () => {
    const context = createContext("minimax");
    const outcomes = getDiceOutcomes(context.state, context.configuration, 2);

    expect(outcomes.length).toBeGreaterThan(12);
    expect(outcomes.reduce((total, outcome) => total + outcome.probability, 0)).toBeCloseTo(1, 12);
});

it("retire les invocations des probabilités uniquement au plafond total", () => {
    const context = createContext("minimax");
    context.configuration = { ...context.configuration, maxMonstersPerPlayer: 1 };
    addMonster(context, "used-slot", "ghost", 2, 6, 4);

    const capped = getDiceOutcomes(context.state, context.configuration, 2);

    expect(capped.every(({ reserve }) => reserve.invocation === 0)).toBe(true);
    expect(capped.reduce((total, outcome) => total + outcome.probability, 0)).toBeCloseTo(1, 12);

    context.configuration = {
        ...context.configuration,
        removeInvocationDiceWhenNoMonsters: false,
    };
    const historical = getDiceOutcomes(context.state, context.configuration, 2);
    expect(historical.some(({ reserve }) => reserve.invocation > 0)).toBe(true);
});

it("refuse les conversions vers invocation et leur valeur après épuisement du plafond", () => {
    const context = createContext("heuristic");
    context.configuration = { ...context.configuration, maxMonstersPerPlayer: 1 };
    addMonster(context, "used-slot", "ghost", 1, 1, 4);
    const dead = context.state.monsters.find(({ id }) => id === "used-slot");
    if (!dead) throw new Error("Monstre de test introuvable.");
    dead.currentHp = 0;
    context.state.reserves[1] = { invocation: 0, attack: 4, movement: 2 };

    const legal = generateLegalStrategicActions(context, 1);
    expect(
        legal.filter((action) => action.type === "convert").every(
            (action) => action.choice.targetSymbol !== "invocation",
        ),
    ).toBe(true);
    expect(
        applyStrategicAction(context, context.state, {
            type: "convert",
            player: 1,
            choice: { sourceSymbols: ["attack", "attack"], targetSymbol: "invocation" },
        }),
    ).toBeNull();

    const withoutReserve = evaluateContextPotential(context, 1);
    context.state.reserves[1].invocation = 10;
    expect(evaluateContextPotential(context, 1)).toBe(withoutReserve);
});

it("complète un tour adverse exact lorsque le budget l’autorise", () => {
    const context = createContext("minimax");
    context.state.reserves[1].invocation = 1;
    context.state.expectiminimaxConfig = { maxDepth: 1, branchWidth: 1, nodeBudget: 120 };
    context.state.adaptiveSearchEnabled = false;

    expect(chooseStrategicAction(context, 1)?.type).toBe("summon");
    expect(context.state.statistics[1].maxSearchDepthReached).toBe(1);
});

it("ignore les valeurs manuelles en adaptatif mais les respecte en mode fixe", () => {
    const context = createContext("minimax");
    const manual = { maxDepth: 7, branchWidth: 19, nodeBudget: 300, timeBudgetMs: 900 };
    context.state.adaptiveSearchEnabled = true;
    expect(allocateAdaptiveSearch(context.state, "normal", manual)).toMatchObject(
        ADAPTIVE_SEARCH_PRESETS.normal,
    );

    context.state.adaptiveSearchEnabled = false;
    expect(allocateAdaptiveSearch(context.state, "normal", manual)).toMatchObject(manual);
});

it("déclenche la quiescence sur une victoire tactique immédiate", () => {
    const context = createContext("minimax");
    context.state.health[2] = 1;
    context.state.reserves[1].attack = 1;
    addMonster(context, "finisher", "ghost", 1, 7, 4);
    const performance = {
        candidateGenerated: 0,
        candidateScored: 0,
        statesCloned: 0,
        evaluations: 0,
    };
    const budget: SearchBudget = {
        nodeLimit: 250,
        nodes: 0,
        depth: 0,
        pruned: 0,
        transpositions: 0,
        cache: new Map(),
        deadline: Number.POSITIVE_INFINITY,
        interrupted: false,
        performance,
        branchWidth: 5,
        actionsPerTurn: 2,
        quiescenceNodes: 0,
        quiescenceNodeLimit: 40,
        quiescenceEnabled: true,
        quiescenceMaxDepth: 1,
        workLimit: 16_000,
        optimizations: resolveSearchOptimizations(undefined),
        memory: createSearchOptimizationMemory(),
        optimizationCounters: createSearchOptimizationCounters(),
        transpositionMisses: 0,
        transpositionExactHits: 0,
        transpositionBoundHits: 0,
        transpositionCutoffs: 0,
        transpositionMovesUsed: 0,
        maxNodes: 0,
        minNodes: 0,
        chanceNodes: 0,
        chanceOutcomes: 0,
        leafNodes: 0,
        workUnits: 0,
        quiescenceLeavesExamined: 0,
        quiescenceLeavesEligible: 0,
        quiescenceSearchesTriggered: 0,
        quiescenceSearchesCompleted: 0,
        quiescenceSearchesInterrupted: 0,
    };

    const score = searchQuiescence(
        { ...context, performance },
        1,
        1,
        Number.NEGATIVE_INFINITY,
        Number.POSITIVE_INFINITY,
        budget,
    );

    expect(score).toBe(100_000);
    expect(budget.quiescenceSearchesTriggered).toBe(1);
    expect(budget.quiescenceSearchesCompleted).toBe(1);
});

it("détecte des candidats LMR à profondeur 2 sans réduire les actions tactiques", () => {
    const context = createContext("minimax");
    context.state.adaptiveSearchEnabled = false;
    context.state.expectiminimaxConfig = {
        maxDepth: 2,
        branchWidth: 5,
        nodeBudget: 250,
    };
    context.state.reserves[1].invocation = 3;
    context.state.reserves[1].movement = 2;
    context.state.reserves[1].attack = 2;
    addMonster(context, "mover", "ghost", 1, 3, 3);
    addMonster(context, "target", "ghost", 2, 6, 3);

    chooseStrategicAction(context, 1);

    expect(context.state.statistics[1].lateMoveEligible).toBeGreaterThan(0);
    expect(context.state.statistics[1].lateMoveReductions).toBeGreaterThan(0);
});
