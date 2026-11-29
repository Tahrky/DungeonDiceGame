import { DICE } from "../data/dice";
import type { BoardDefinition } from "../game/boards";
import { getStartingPositions } from "../game/boards";
import {
    DEFAULT_BOT_STRATEGY_WEIGHTS,
    scoreMonsterForProfile,
} from "../game/botStrategy";
import { convertReservedSymbols, getRollableDieFaces } from "../game/diceResources";
import { getGridDistance } from "../game/geometry";
import type { GameConfiguration } from "../game/gameConfiguration";
import { canInvokeMonster, getInvokedMonsterCount } from "../game/matchRules";
import {
    canUseActionThisTurn,
    getMovementActionsPerTurn,
    getMovementPathMap,
} from "../game/monsterActions";
import { getMonsterMovementCost, isMonsterAsleep } from "../game/statusEffects";
import type { DiceSymbol, Monster, PlayerId } from "../types/GameTypes";
import { evaluateStrategicState } from "../game/ai";
import type { BotAction } from "./botAction";
import {
    getAvailableAttackChoices,
    resolveAttackChoice,
    serializeAttackChoice,
    type AttackChoice,
} from "./combat/attackChoices";
import { executeAttack } from "./combat/attackExecution";
import { executeDeploymentAction } from "./deployment";
import {
    canSpend,
    cloneMatchState,
    createStrategicSnapshot,
    getPlayerMonsters,
    type MatchState,
} from "./matchState";
import { createMovementOptions } from "./movementOptions";
import { executeMovement } from "./movement";
import { findSummonPlacementChoices } from "./summonPlacement";

export type StrategicBotAction = Exclude<BotAction, { type: "roll" | "endTurn" }>;

export interface StrategicDecisionContext {
    state: MatchState;
    configuration: GameConfiguration;
    board: BoardDefinition;
    deckMonsters: Record<PlayerId, Monster[]>;
}

export interface ScoredAction {
    action: StrategicBotAction;
    score: number;
}

export interface DiceOutcome {
    reserve: Record<DiceSymbol, number>;
    probability: number;
}

export const STRATEGIC_SYMBOLS = ["invocation", "attack", "movement"] as const;
const SOURCE_PAIRS: readonly (readonly [DiceSymbol, DiceSymbol])[] = [
    ["invocation", "invocation"],
    ["attack", "attack"],
    ["movement", "movement"],
    ["invocation", "attack"],
    ["invocation", "movement"],
    ["attack", "movement"],
];

function canMove(monster: MatchState["monsters"][number]): boolean {
    return (
        monster.currentHp > 0 &&
        !isMonsterAsleep(monster) &&
        canUseActionThisTurn(
            monster.movementsUsedThisTurn,
            getMovementActionsPerTurn(monster.monster),
        )
    );
}

function createConversionCandidates(state: MatchState, player: PlayerId): StrategicBotAction[] {
    const reserve = state.reserves[player];
    const candidates: StrategicBotAction[] = [];
    for (const targetSymbol of STRATEGIC_SYMBOLS) {
        for (const sourceSymbols of SOURCE_PAIRS) {
            if (sourceSymbols.includes(targetSymbol)) continue;
            const choice = {
                sourceSymbols: [...sourceSymbols] as [DiceSymbol, DiceSymbol],
                targetSymbol,
            };
            const trial = { ...reserve };
            if (!convertReservedSymbols(trial, choice.sourceSymbols, choice.targetSymbol)) continue;
            candidates.push({ type: "convert", player, choice });
        }
    }
    return candidates;
}

function createSummonCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction[] {
    const { state, configuration, board, deckMonsters } = context;
    if (getInvokedMonsterCount(state.monsters, player) >= configuration.maxMonstersPerPlayer) {
        return [];
    }
    const placements = findSummonPlacementChoices(state, board, player);
    return deckMonsters[player].flatMap((monster) => {
        if (
            !canSpend(state, player, "invocation", monster.cost) ||
            !canInvokeMonster(state.monsters, player, monster.id, configuration)
        ) {
            return [];
        }
        return placements.map((placement) => ({
            type: "summon" as const,
            monsterId: monster.id,
            placement,
            candidateCount: deckMonsters[player].length * placements.length,
        }));
    });
}

function createMovementCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction[] {
    const candidates: StrategicBotAction[] = [];
    for (const monster of getPlayerMonsters(context.state, player)) {
        if (!canMove(monster)) continue;
        const cost = getMonsterMovementCost(monster);
        if (!canSpend(context.state, player, "movement", cost)) continue;
        for (const path of getMovementPathMap(
            createMovementOptions(context.state, context.board, monster),
        ).values()) {
            const position = path[path.length - 1];
            if (!position || path.length < 2) continue;
            candidates.push({
                type: "move",
                monsterId: monster.id,
                movement: { position, path, routeProgress: 0 },
                cost,
                description: "Déplacement sélectionné après évaluation stratégique globale.",
            });
        }
    }
    return candidates;
}

export function createAttackCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction[] {
    if (context.state.currentPlayer !== player) return [];
    return getAvailableAttackChoices(context.state, context.board, undefined, false, true).map(
        (choice) => ({ type: "attack" as const, choice: serializeAttackChoice(choice) }),
    );
}

function generateActions(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction[] {
    const previousPlayer = context.state.currentPlayer;
    context.state.currentPlayer = player;
    const actions = [
        ...createConversionCandidates(context.state, player),
        ...createSummonCandidates(context, player),
        ...createMovementCandidates(context, player),
        ...createAttackCandidates(context, player),
    ];
    context.state.currentPlayer = previousPlayer;
    return actions;
}

export function applyStrategicAction(
    context: StrategicDecisionContext,
    source: MatchState,
    action: StrategicBotAction,
): MatchState | null {
    const state = cloneMatchState(source);
    const player = "player" in action ? action.player : state.currentPlayer;
    switch (action.type) {
        case "convert":
            if (
                !convertReservedSymbols(
                    state.reserves[action.player],
                    action.choice.sourceSymbols,
                    action.choice.targetSymbol,
                )
            ) {
                return null;
            }
            break;
        case "summon":
            if (
                !executeDeploymentAction(
                    state,
                    context.configuration,
                    state.profiles[player],
                    action,
                    context.deckMonsters[player],
                )
            ) {
                return null;
            }
            break;
        case "move":
            if (!executeMovement(state, action)) return null;
            break;
        case "attack":
            executeAttack(
                state,
                context.board,
                resolveAttackChoice(state, action.choice) as AttackChoice,
            );
            break;
    }
    return state;
}

export function evaluateActionPotential(
    state: MatchState,
    board: BoardDefinition,
    player: PlayerId,
): number {
    const reserve = state.reserves[player];
    const invoked = getInvokedMonsterCount(state.monsters, player);
    let potential = reserve.invocation * 1.5 + reserve.attack * 1.25 + reserve.movement;
    if (reserve.invocation > 0) potential += reserve.invocation >= 3 ? 3 : 1;
    if (invoked === 0 && reserve.invocation > 0) potential += 2;
    return evaluateStrategicState(createStrategicSnapshot(state, board, player)) + potential;
}

export function getDiceOutcomes(
    state: MatchState,
    configuration: GameConfiguration,
    player: PlayerId,
): DiceOutcome[] {
    const excludeInvocation =
        configuration.removeInvocationDiceWhenNoMonsters &&
        getInvokedMonsterCount(state.monsters, player) >= configuration.maxMonstersPerPlayer;
    const dice = DICE.slice(0, configuration.diceCount);
    let outcomes = [{ reserve: { invocation: 0, attack: 0, movement: 0 }, probability: 1 }];
    for (const die of dice) {
        const faces = getRollableDieFaces(die, excludeInvocation);
        const expanded: DiceOutcome[] = [];
        for (const outcome of outcomes) {
            for (const symbol of faces) {
                const reserve = { ...outcome.reserve, [symbol]: outcome.reserve[symbol] + 1 };
                const existing = expanded.find(
                    (candidate) =>
                        candidate.reserve.invocation === reserve.invocation &&
                        candidate.reserve.attack === reserve.attack &&
                        candidate.reserve.movement === reserve.movement,
                );
                const probability = outcome.probability / faces.length;
                if (existing) existing.probability += probability;
                else expanded.push({ reserve, probability });
            }
        }
        outcomes = expanded;
    }
    return outcomes.sort((first, second) => second.probability - first.probability).slice(0, 12);
}

export function scoreAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    action: StrategicBotAction,
): ScoredAction | null {
    const next = applyStrategicAction(context, context.state, action);
    if (!next) return null;
    let score = evaluateActionPotential(next, context.board, player);
    if (action.type === "move") {
        const before = context.state.monsters.find(({ id }) => id === action.monsterId);
        const enemyStart = getStartingPositions(context.board)[player === 1 ? 2 : 1];
        if (before) {
            score +=
                (getGridDistance(before.position, enemyStart) -
                    getGridDistance(action.movement.position, enemyStart)) *
                6;
        }
        score += createAttackCandidates({ ...context, state: next }, player).length * 4;
    }
    if (action.type === "convert") {
        const affordableBefore = context.deckMonsters[player].filter((monster) =>
            canSpend(context.state, player, "invocation", monster.cost),
        ).length;
        const affordableAfter = context.deckMonsters[player].filter((monster) =>
            canSpend(next, player, "invocation", monster.cost),
        ).length;
        score += Math.max(0, affordableAfter - affordableBefore) * 16;
        score +=
            Math.max(
                0,
                createAttackCandidates({ ...context, state: next }, player).length -
                    createAttackCandidates(context, player).length,
            ) * 8;
    }
    if (action.type === "summon") {
        const monster = context.deckMonsters[player].find(({ id }) => id === action.monsterId);
        if (monster) {
            score +=
                scoreMonsterForProfile(
                    monster,
                    context.state.profiles[player],
                    context.state.strategyWeights?.[player] ?? DEFAULT_BOT_STRATEGY_WEIGHTS,
                ) * 0.1;
        }
    }
    return { action, score };
}

export function orderedCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
    width: number,
): ScoredAction[] {
    return generateActions(context, player)
        .map((action) => scoreAction(context, player, action))
        .filter((candidate): candidate is ScoredAction => candidate !== null)
        .sort(
            (first, second) =>
                second.score - first.score ||
                first.action.type.localeCompare(second.action.type),
        )
        .slice(0, width);
}
