import { DICE } from "../data/dice";
import type { BoardDefinition } from "../game/boards";
import {
    chooseBotTactic,
    chooseSymbolConversion,
    getLowestProtectedCost,
    scoreMonsterForProfile,
    type BotStrategyWeights,
} from "../game/botStrategy";
import { convertReservedSymbols, rollPlayerDieSymbol } from "../game/diceResources";
import type { GameConfiguration } from "../game/gameConfiguration";
import {
    getInvocationAvailability,
    getInvokedMonsterCount,
    opposingPlayer,
} from "../game/matchRules";
import { canUseActionThisTurn, getMovementActionsPerTurn } from "../game/monsterActions";
import type { DiceSymbol, Monster, PlayerId } from "../types/GameTypes";
import { finishPlayerTurn, getLegalAttackCosts } from "./combat";
import { getMonsterMovementCost, isMonsterAsleep } from "../game/statusEffects";
import { executeAttack } from "./combat/attackExecution";
import { resolveAttackChoice } from "./combat/attackChoices";
import { executeDeploymentAction } from "./deployment";
import { addEvent, getPlayerMonsters, type MatchState } from "./matchState";
import { executeMovement } from "./movement";
import type { BotAction } from "./botAction";
import { chooseStrategicAction } from "./strategicDecision";
import type { StrategicBotAction } from "./strategicTypes";
import type { DecisionTurnProgress } from "./types";

export interface PlayerTurnContext {
    state: MatchState;
    configuration: GameConfiguration;
    board: BoardDefinition;
    random: (() => number) & { getState?: () => number };
    decks: Record<PlayerId, string[]>;
    deckMonsters: Record<PlayerId, Monster[]>;
    strategyWeights: Record<PlayerId, Readonly<BotStrategyWeights>>;
}

function getLowestCost(costs: readonly number[]): number {
    return costs.length > 0 ? Math.min(...costs) : 0;
}

function rollDice(
    { state, configuration, random }: PlayerTurnContext,
    player: PlayerId,
): DiceSymbol[] {
    const rolled = DICE.slice(0, configuration.diceCount).map((die) =>
        rollPlayerDieSymbol(die, state.monsters, player, configuration, (count) =>
            Math.floor(random() * count),
        ),
    );
    state.diceRandomState = random.getState?.();
    for (const symbol of rolled) state.reserves[player][symbol]++;
    return rolled;
}

function getUsableMovementCosts(state: MatchState, player: PlayerId): number[] {
    return getPlayerMonsters(state, player)
        .filter(
            (monster) =>
                !isMonsterAsleep(monster) &&
                canUseActionThisTurn(
                    monster.movementsUsedThisTurn,
                    getMovementActionsPerTurn(monster.monster),
                ),
        )
        .map(getMonsterMovementCost);
}

export function createConversionDecider(
    context: PlayerTurnContext,
    player: PlayerId,
    invocableMonsters: readonly Monster[],
): () => ReturnType<typeof chooseSymbolConversion> {
    const { state, board, strategyWeights } = context;
    const weights = strategyWeights[player];
    const invocationBonus = getInvokedMonsterCount(state.monsters, player) === 0 ? 2 : 0;
    const invocations = invocableMonsters.map((monster) => ({
        cost: monster.cost,
        value:
            Math.max(1, scoreMonsterForProfile(monster, state.profiles[player], weights) + 1) *
                weights.invocationPriority +
            invocationBonus,
    }));
    const attackCosts = getLegalAttackCosts(state, board);
    const movementCosts = getUsableMovementCosts(state, player);
    const reserve = state.reserves[player];

    return () => {
        if (state.currentPlayer !== player) {
            throw new Error("Le décideur de conversion appartient à un autre joueur.");
        }
        const protectedCounts = {
            invocation: getLowestCost(
                invocations
                    .filter(({ cost }) => cost <= reserve.invocation)
                    .map(({ cost }) => cost),
            ),
            attack: getLowestCost(attackCosts.filter((cost) => cost <= reserve.attack)),
            movement: getLowestProtectedCost(
                movementCosts.filter((cost) => cost <= reserve.movement),
            ),
        };
        const opportunities = {
            invocation: invocations.reduce(
                (best, { cost, value }) =>
                    cost > reserve.invocation ? Math.max(best, value) : best,
                0,
            ),
            attack: attackCosts.some((cost) => cost > reserve.attack) ? 1 : 0,
            movement: movementCosts.some((cost) => cost > reserve.movement) ? 1 : 0,
        };
        return chooseSymbolConversion(reserve, opportunities, protectedCounts);
    };
}

function* decideActions(
    context: PlayerTurnContext,
    player: PlayerId,
    progress?: DecisionTurnProgress,
    forcedAction?: StrategicBotAction | null,
): Generator<BotAction> {
    const { state, configuration, board, deckMonsters } = context;
    const stats = state.statistics[player];
    const { summoned, attacks, movements } = progress ?? stats;
    const strategicContext = { state, configuration, board, deckMonsters };
    let decisions = progress?.decisions ?? 0;
    const seenPositions = new Set(progress?.seenPositions);
    let useForcedAction = forcedAction !== undefined;
    let restoredDecision = progress !== undefined;
    while (state.winner === null && decisions < 100) {
        const before = createDecisionPositionKey(state, player);
        if (!restoredDecision && seenPositions.has(before)) state.statistics[player].ineffectiveActions++;
        seenPositions.add(before);
        restoredDecision = false;
        if (state.decisionTraceLevel === "full") {
            state.traceTurnProgress = {
                decisions,
                seenPositions: [...seenPositions],
                summoned,
                attacks,
                movements,
            };
        }
        const action = useForcedAction ? forcedAction : chooseStrategicAction(strategicContext, player);
        useForcedAction = false;
        if (!action) break;
        yield action;
        decisions++;
        if (createDecisionPositionKey(state, player) === before) {
            state.statistics[player].ineffectiveActions++;
            addEvent(state, {
                turn: state.turn,
                player,
                type: "strategy",
                description: "Arrêt de sécurité : la décision sélectionnée n’a pas modifié l’état.",
            });
            break;
        }
    }
    if (decisions >= 100) {
        state.statistics[player].actionsSkippedByReason.decisionSafetyLimit =
            (state.statistics[player].actionsSkippedByReason.decisionSafetyLimit ?? 0) + 1;
        addEvent(state, {
            turn: state.turn,
            player,
            type: "strategy",
            description: "Limite de sécurité des décisions atteinte (100 actions).",
        });
    }

    const hasSummoned = stats.summoned !== summoned;
    const hasAttacked = stats.attacks !== attacks;
    const hasMoved = stats.movements !== movements;
    if (!hasSummoned) stats.turnsWithoutSummon++;
    if (!hasAttacked) stats.turnsWithoutAttack++;
    if (!hasMoved) stats.turnsWithoutMovement++;
    if (!hasSummoned && !hasAttacked && !hasMoved) stats.turnsWithoutUsefulAction++;
}

function createDecisionPositionKey(state: MatchState, player: PlayerId): string {
    const reserve = state.reserves[player];
    return [
        reserve.invocation,
        reserve.attack,
        reserve.movement,
        state.health[1],
        state.health[2],
        ...state.monsters.map((monster) =>
            [
                monster.id,
                monster.position.x,
                monster.position.y,
                monster.currentHp,
                monster.attacksUsedThisTurn,
                monster.movementsUsedThisTurn,
                monster.attackCooldowns.join(","),
            ].join(":"),
        ),
    ].join("|");
}

export function recordBotTurn(
    context: PlayerTurnContext,
    player: PlayerId,
    rolled: readonly DiceSymbol[],
): void {
    const { state, decks } = context;
    const { turn, profiles } = state;
    addEvent(state, {
        turn,
        player,
        type: "dice",
        description: `Dés : ${rolled.join(", ")}. Ressources conservées en réserve.`,
    });
    addEvent(state, {
        turn,
        player,
        type: "strategy",
        description: `Profil « ${profiles[player]} » ; deck : ${decks[player].join(", ")}.`,
    });
    const decision = chooseBotTactic(profiles[player], profiles[opposingPlayer(player)]);
    state.tactics[player] = decision.tactic;
    addEvent(state, {
        turn,
        player,
        type: "strategy",
        description: `Décision stratégique : ${decision.description}.`,
    });
}

export function* decidePlayerTurn(
    context: PlayerTurnContext,
    player: PlayerId,
): Generator<BotAction> {
    yield { type: "roll", player };
    yield* decideActions(context, player);
    yield { type: "endTurn", player };
}

export function* decideRemainingPlayerTurn(
    context: PlayerTurnContext,
    player: PlayerId,
    progress: DecisionTurnProgress,
    forcedAction?: StrategicBotAction | null,
): Generator<BotAction> {
    yield* decideActions(context, player, progress, forcedAction);
    yield { type: "endTurn", player };
}

export function decideNextAction(decider: Iterator<BotAction>): BotAction | null {
    const result = decider.next();
    return result.done ? null : result.value;
}

export function executeBotAction(context: PlayerTurnContext, action: BotAction): void {
    const { state, board, configuration } = context;
    switch (action.type) {
        case "roll":
            recordBotTurn(context, action.player, rollDice(context, action.player));
            return;
        case "convert": {
            const { player, choice } = action;
            if (
                !convertReservedSymbols(
                    state.reserves[player],
                    choice.sourceSymbols,
                    choice.targetSymbol,
                    getInvocationAvailability(
                        state.monsters,
                        player,
                        configuration,
                        context.deckMonsters[player],
                    ).canInvoke,
                )
            ) {
                throw new Error("La conversion de symboles choisie par le bot a échoué.");
            }
            state.statistics[player].conversionLosses++;
            addEvent(state, {
                turn: state.turn,
                player,
                type: "strategy",
                description: `Conversion tactique : ${choice.sourceSymbols.join(" + ")} vers ${choice.targetSymbol}.`,
            });
            return;
        }
        case "summon":
            if (
                !executeDeploymentAction(
                    state,
                    configuration,
                    state.profiles[state.currentPlayer],
                    action,
                    context.deckMonsters[state.currentPlayer],
                )
            ) {
                throw new Error("L'invocation choisie par le bot ne peut pas être payée.");
            }
            return;
        case "attack":
            executeAttack(state, board, resolveAttackChoice(state, action.choice));
            return;
        case "move":
            if (!executeMovement(state, action)) {
                throw new Error("Le déplacement choisi par le bot ne peut pas être payé.");
            }
            return;
        case "endTurn":
            finishPlayerTurn(state, action.player);
    }
}

export function playPlayerTurn(
    context: PlayerTurnContext,
    player: PlayerId,
    onAction?: (action: BotAction) => void,
): void {
    const decider = decidePlayerTurn(context, player);
    for (let action = decideNextAction(decider); action; action = decideNextAction(decider)) {
        onAction?.(action);
        executeBotAction(context, action);
    }
}
