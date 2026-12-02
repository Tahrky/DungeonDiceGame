import type { BoardDefinition } from "../game/boards";
import { getStartingPositions } from "../game/boards";
import {
    DEFAULT_BOT_STRATEGY_WEIGHTS,
    chooseBotObjective,
    scoreMonsterForProfile,
} from "../game/botStrategy";
import { convertReservedSymbols } from "../game/diceResources";
import { getGridDistance } from "../game/geometry";
import {
    getInvocationAvailability,
    getInvokedMonsterCount,
    opposingPlayer,
} from "../game/matchRules";
import {
    canUseActionThisTurn,
    getMovementActionsPerTurn,
    getBuffedAttackCost,
} from "../game/monsterActions";
import { createObjectivePlanner } from "../game/botMovement";
import { getMonsterMovementCost, isMonsterAsleep } from "../game/statusEffects";
import type { DiceSymbol, PlayerId } from "../types/GameTypes";
import { evaluateStrategicState, evaluateStrategicStateDecomposed } from "../game/ai";
import {
    getAvailableAttackChoices,
    getLegalAttackCosts,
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
import type {
    CandidateDiversificationOptions,
    ScoredAction,
    StrategicBotAction,
    StrategicDecisionContext,
    StrategicPerformanceCounters,
} from "./strategicTypes";
import { DEFAULT_CANDIDATE_DIVERSIFICATION } from "./strategicTypes";
import { createSearchCacheKey } from "./combat/searchState";
export { getDiceOutcomes } from "./strategicDice";
export type {
    ScoredAction,
    StrategicBotAction,
    StrategicDecisionContext,
    StrategicPerformanceCounters,
} from "./strategicTypes";

export type StrategicActionScoreAdjustment = (
    source: MatchState,
    next: MatchState,
    player: PlayerId,
    action: StrategicBotAction,
) => number;

export const STRATEGIC_SYMBOLS = ["invocation", "attack", "movement"] as const;
const SOURCE_PAIRS: readonly (readonly [DiceSymbol, DiceSymbol])[] = [
    ["invocation", "invocation"],
    ["attack", "attack"],
    ["movement", "movement"],
    ["invocation", "attack"],
    ["invocation", "movement"],
    ["attack", "movement"],
];
const physicalActionCache = new Map<string, StrategicBotAction[]>();
const MAX_PHYSICAL_ACTION_CACHE = 128;

export function clearPhysicalActionCache(): void {
    physicalActionCache.clear();
}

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

function createConversionCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction[] {
    const { state, configuration, deckMonsters } = context;
    const canConvertToInvocation = getInvocationAvailability(
        state.monsters,
        player,
        configuration,
        deckMonsters[player],
    ).canInvoke;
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
            if (
                !convertReservedSymbols(
                    trial,
                    choice.sourceSymbols,
                    choice.targetSymbol,
                    canConvertToInvocation,
                )
            ) {
                continue;
            }
            candidates.push({ type: "convert", player, choice });
        }
    }
    return candidates;
}

function createSummonCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
    allPlacements = false,
    shouldStop?: () => boolean,
): StrategicBotAction[] {
    const { state, configuration, board, deckMonsters } = context;
    const availability = getInvocationAvailability(
        state.monsters,
        player,
        configuration,
        deckMonsters[player],
    );
    if (!availability.canInvoke) {
        return [];
    }
    const eligibleMonsterIds = new Set(availability.eligibleMonsterIds);
    const summonableMonsters = deckMonsters[player].filter(
        (monster) =>
            canSpend(state, player, "invocation", monster.cost) &&
            eligibleMonsterIds.has(monster.id),
    );
    if (summonableMonsters.length === 0) return [];
    const placementDiagnostics =
        state.debug && context.performance
            ? (context.performance.placementSearch ??= { tested: 0, legal: 0, deduplicated: 0 })
            : undefined;
    const placements = findSummonPlacementChoices(
        state,
        board,
        player,
        allPlacements ? Infinity : undefined,
        allPlacements,
        placementDiagnostics,
        shouldStop,
    );
    return summonableMonsters.flatMap((monster) =>
        placements.map((placement) => ({
            type: "summon" as const,
            monsterId: monster.id,
            placement,
            candidateCount: deckMonsters[player].length * placements.length,
        })),
    );
}

function createMovementCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction[] {
    const candidates: StrategicBotAction[] = [];
    const starts = getStartingPositions(context.board);
    const opponent = opposingPlayer(player);
    const enemyPositions = getPlayerMonsters(context.state, opponent).map(
        ({ position }) => position,
    );
    const weights = context.state.strategyWeights?.[player] ?? DEFAULT_BOT_STRATEGY_WEIGHTS;
    for (const monster of getPlayerMonsters(context.state, player)) {
        if (!canMove(monster)) continue;
        const cost = getMonsterMovementCost(monster);
        if (!canSpend(context.state, player, "movement", cost)) continue;
        const objective = chooseBotObjective(
            context.state.tactics[player],
            monster.position,
            starts[opponent],
            enemyPositions,
            starts[player],
        );
        const planner = createObjectivePlanner(
            createMovementOptions(context.state, context.board, monster),
            enemyPositions,
            context.state.tactics[player],
            new Map(),
            weights,
        );
        for (const path of planner.paths.values()) {
            const position = path[path.length - 1];
            if (!position || path.length < 2) continue;
            candidates.push({
                type: "move",
                monsterId: monster.id,
                movement: {
                    position,
                    path,
                    routeProgress: planner.progressAt(objective, position),
                },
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

function createPhysicalActions(
    context: StrategicDecisionContext,
    player: PlayerId,
    allPlacements = false,
    shouldStop?: () => boolean,
    skipSummonsIfStopped = false,
): StrategicBotAction[] {
    const previousPlayer = context.state.currentPlayer;
    context.state.currentPlayer = player;
    try {
        const actions =
            skipSummonsIfStopped && shouldStop?.()
                ? []
                : createSummonCandidates(context, player, allPlacements, shouldStop);
        if (!shouldStop?.() || actions.length === 0) {
            actions.push(...createMovementCandidates(context, player));
        }
        if (!shouldStop?.() || actions.length === 0) {
            actions.push(...createAttackCandidates(context, player));
        }
        return actions;
    } finally {
        context.state.currentPlayer = previousPlayer;
    }
}

function getPhysicalActionCacheKey(context: StrategicDecisionContext, player: PlayerId): string {
    return [
        player,
        context.board.width,
        context.board.height,
        context.board.blockedCells
            .map(({ x, y }) => `${x},${y}`)
            .sort()
            .join(";"),
        context.state.turn,
        context.state.nextMonsterId,
        context.configuration.maxMonstersPerPlayer,
        context.configuration.maxSummonsPerMonster,
        context.state.profiles[player],
        context.state.tactics[player],
        JSON.stringify(context.state.strategyWeights?.[player]),
        JSON.stringify(context.deckMonsters[player]),
        JSON.stringify(context.state.obstacles ?? []),
        context.state.monsters
            .map((monster) =>
                [
                    monster.id,
                    monster.owner,
                    monster.position.x,
                    monster.position.y,
                    monster.currentHp,
                    monster.attacksUsedThisTurn,
                    monster.movementsUsedThisTurn,
                    monster.attackCooldowns.join(","),
                    monster.attackUsesThisTurn.join(","),
                ].join(":"),
            )
            .sort()
            .join("|"),
    ].join("#");
}

function canAffordPhysicalAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    action: StrategicBotAction,
): boolean {
    const { state } = context;
    switch (action.type) {
        case "summon": {
            const monster = context.deckMonsters[player].find(({ id }) => id === action.monsterId);
            return !!monster && state.reserves[player].invocation >= monster.cost;
        }
        case "move":
            return state.reserves[player].movement >= action.cost;
        case "attack": {
            const attacker = state.monsters.find(({ id }) => id === action.choice.attackerId);
            const attack = attacker?.monster.attacks[action.choice.attackIndex];
            return (
                !!attacker &&
                !!attack &&
                state.reserves[player].attack >= getBuffedAttackCost(attacker, attack)
            );
        }
        case "convert":
            return true;
    }
}

function generateActions(
    context: StrategicDecisionContext,
    player: PlayerId,
    shouldStop?: () => boolean,
    skipSummonsIfStopped = false,
): StrategicBotAction[] {
    const key = getPhysicalActionCacheKey(context, player);
    let physical = physicalActionCache.get(key);
    if (!physical) {
        const relaxedReserve = { invocation: 10_000, attack: 10_000, movement: 10_000 };
        const relaxedState = {
            ...context.state,
            reserves: {
                1: player === 1 ? relaxedReserve : context.state.reserves[1],
                2: player === 2 ? relaxedReserve : context.state.reserves[2],
            },
        };
        physical = createPhysicalActions(
            { ...context, state: relaxedState },
            player,
            false,
            shouldStop,
            skipSummonsIfStopped,
        );
        if (!shouldStop?.()) {
            if (physicalActionCache.size >= MAX_PHYSICAL_ACTION_CACHE) {
                const oldest = physicalActionCache.keys().next().value;
                if (oldest !== undefined) physicalActionCache.delete(oldest);
            }
            physicalActionCache.set(key, physical);
        }
    } else {
        physicalActionCache.delete(key);
        physicalActionCache.set(key, physical);
    }
    const conversions = createConversionCandidates(context, player);
    const generationCounts =
        context.state.debug && context.performance
            ? (context.performance.candidateGeneration ??= {
                  raw: {},
                  validated: {},
                  rejected: {},
              })
            : undefined;
    if (!generationCounts) {
        return [
            ...conversions,
            ...physical.filter((action) => canAffordPhysicalAction(context, player, action)),
        ];
    }
    const actions = [...conversions];
    for (const action of conversions) {
        const category = getActionDiversityCategory(action, context, player);
        generationCounts.raw[category] = (generationCounts.raw[category] ?? 0) + 1;
        generationCounts.validated[category] = (generationCounts.validated[category] ?? 0) + 1;
    }
    for (const action of physical) {
        const affordable = canAffordPhysicalAction(context, player, action);
        const category = getActionDiversityCategory(action, context, player);
        generationCounts.raw[category] = (generationCounts.raw[category] ?? 0) + 1;
        const counts = affordable ? generationCounts.validated : generationCounts.rejected;
        counts[category] = (counts[category] ?? 0) + 1;
        if (affordable) actions.push(action);
    }
    return actions;
}

export function generateLegalStrategicActions(
    context: StrategicDecisionContext,
    player: PlayerId,
    shouldStop?: () => boolean,
): StrategicBotAction[] {
    if (context.state.winner !== null || context.state.currentPlayer !== player) return [];
    return [
        ...createConversionCandidates(context, player),
        ...createPhysicalActions(context, player, true, shouldStop),
    ];
}

export function applyStrategicAction(
    context: StrategicDecisionContext,
    source: MatchState,
    action: StrategicBotAction,
): MatchState | null {
    const startedAt = context.performance ? globalThis.performance.now() : 0;
    if (context.performance) context.performance.statesCloned++;
    const state = cloneMatchState(source, true);
    const player = "player" in action ? action.player : state.currentPlayer;
    switch (action.type) {
        case "convert":
            if (
                !convertReservedSymbols(
                    state.reserves[action.player],
                    action.choice.sourceSymbols,
                    action.choice.targetSymbol,
                    getInvocationAvailability(
                        state.monsters,
                        action.player,
                        context.configuration,
                        context.deckMonsters[action.player],
                    ).canInvoke,
                )
            ) {
                if (context.performance) {
                    context.performance.transitionTimeMs =
                        (context.performance.transitionTimeMs ?? 0) +
                        globalThis.performance.now() -
                        startedAt;
                }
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
    if (context.performance) {
        context.performance.transitionTimeMs =
            (context.performance.transitionTimeMs ?? 0) + globalThis.performance.now() - startedAt;
    }
    return state;
}

export function evaluateActionPotential(
    state: MatchState,
    board: BoardDefinition,
    player: PlayerId,
    performance?: StrategicPerformanceCounters,
    invocationAvailability?: Record<PlayerId, boolean>,
): number {
    const startedAt = performance ? globalThis.performance.now() : 0;
    if (performance?.evaluationCache) {
        const key = `${createSearchCacheKey(state, player, 0)}|invocations:${invocationAvailability?.[1] === true},${invocationAvailability?.[2] === true}`;
        const cached = performance.evaluationCache.get(key);
        if (cached !== undefined) {
            performance.evaluationCacheHits = (performance.evaluationCacheHits ?? 0) + 1;
            if (performance.evaluationTimeMs !== undefined) {
                performance.evaluationTimeMs += globalThis.performance.now() - startedAt;
            }
            return cached;
        }
        performance.evaluationCacheMisses = (performance.evaluationCacheMisses ?? 0) + 1;
        const evaluated = calculateActionPotential(
            state,
            board,
            player,
            performance,
            invocationAvailability,
        );
        if (performance.evaluationCache.size >= 512) {
            const oldest = performance.evaluationCache.keys().next().value;
            if (oldest !== undefined) performance.evaluationCache.delete(oldest);
        }
        performance.evaluationCache.set(key, evaluated);
        performance.evaluations++;
        performance.evaluationTimeMs =
            (performance.evaluationTimeMs ?? 0) + globalThis.performance.now() - startedAt;
        return evaluated;
    }
    if (performance) {
        performance.evaluationCacheMisses = (performance.evaluationCacheMisses ?? 0) + 1;
    }
    const evaluated = calculateActionPotential(
        state,
        board,
        player,
        performance,
        invocationAvailability,
    );
    if (performance) {
        performance.evaluations++;
        performance.evaluationTimeMs =
            (performance.evaluationTimeMs ?? 0) + globalThis.performance.now() - startedAt;
    }
    return evaluated;
}

function calculateActionPotential(
    state: MatchState,
    board: BoardDefinition,
    player: PlayerId,
    performance?: StrategicPerformanceCounters,
    invocationAvailability?: Record<PlayerId, boolean>,
): number {
    const reserve = state.reserves[player];
    const invoked = getInvokedMonsterCount(state.monsters, player);
    const invocationPotential = invocationAvailability?.[player] === true
        ? reserve.invocation * 1.5 +
          (reserve.invocation > 0 ? (reserve.invocation >= 3 ? 3 : 1) : 0) +
          (invoked === 0 && reserve.invocation > 0 ? 2 : 0)
        : 0;
    const potential = invocationPotential + reserve.attack * 1.25 + reserve.movement;
    const snapshot = createStrategicSnapshot(state, board, player);
    if (invocationAvailability) {
        snapshot.reserves = {
            1: {
                ...snapshot.reserves[1],
                invocation: invocationAvailability[1] ? snapshot.reserves[1].invocation : 0,
            },
            2: {
                ...snapshot.reserves[2],
                invocation: invocationAvailability[2] ? snapshot.reserves[2].invocation : 0,
            },
        };
    }
    if (state.debug && performance && snapshot.evaluationConfiguration?.mode === "decomposed") {
        performance.lastEvaluationBreakdown = evaluateStrategicStateDecomposed(
            snapshot,
            snapshot.evaluationConfiguration,
        );
        return performance.lastEvaluationBreakdown.total;
    }
    if (snapshot.evaluationConfiguration?.mode === "decomposed") {
        return evaluateStrategicState(snapshot);
    }
    return evaluateStrategicState(snapshot) + potential;
}

export function evaluateContextPotential(
    context: StrategicDecisionContext,
    player: PlayerId,
    performance?: StrategicPerformanceCounters,
): number {
    const invocationAvailability = {
        1: getInvocationAvailability(
            context.state.monsters,
            1,
            context.configuration,
            context.deckMonsters[1],
        ).canInvoke,
        2: getInvocationAvailability(
            context.state.monsters,
            2,
            context.configuration,
            context.deckMonsters[2],
        ).canInvoke,
    };
    return evaluateActionPotential(
        context.state,
        context.board,
        player,
        performance,
        invocationAvailability,
    );
}

export function scoreAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    action: StrategicBotAction,
    scoreAdjustment?: StrategicActionScoreAdjustment,
): ScoredAction | null {
    if (context.performance) context.performance.candidateScored++;
    const next = applyStrategicAction(context, context.state, action);
    if (!next) return null;
    let score = evaluateContextPotential(
        { ...context, state: next },
        player,
        context.performance,
    );
    if (action.type === "move") {
        const before = context.state.monsters.find(({ id }) => id === action.monsterId);
        const enemyStart = getStartingPositions(context.board)[player === 1 ? 2 : 1];
        if (before) {
            score +=
                (getGridDistance(before.position, enemyStart) -
                    getGridDistance(action.movement.position, enemyStart)) *
                6;
        }
        score +=
            getAvailableAttackChoices(next, context.board, action.monsterId, false, true).length *
            4;
        if (
            context.state.experimentalRouteProgress?.[player] === true &&
            context.state.engines?.[player] !== "heuristic" &&
            context.state.engines?.[player] !== "mcts"
        ) {
            const weights =
                context.state.strategyWeights?.[player] ?? DEFAULT_BOT_STRATEGY_WEIGHTS;
            score += action.movement.routeProgress * 4 * weights.movementRoute;
        }
    }
    if (action.type === "convert") {
        const affordableBefore = context.deckMonsters[player].filter((monster) =>
            canSpend(context.state, player, "invocation", monster.cost),
        ).length;
        const affordableAfter = context.deckMonsters[player].filter((monster) =>
            canSpend(next, player, "invocation", monster.cost),
        ).length;
        score += Math.max(0, affordableAfter - affordableBefore) * 16;
        const beforeAttackCosts = getLegalAttackCosts(context.state, context.board);
        score +=
            Math.max(
                0,
                beforeAttackCosts.filter((cost) => cost <= next.reserves[player].attack).length -
                    beforeAttackCosts.filter(
                        (cost) => cost <= context.state.reserves[player].attack,
                    ).length,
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
    if (scoreAdjustment) score += scoreAdjustment(context.state, next, player, action);
    return { action, score };
}

function preScoreAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    action: StrategicBotAction,
): number {
    const enemyStart = getStartingPositions(context.board)[player === 1 ? 2 : 1];
    switch (action.type) {
        case "attack":
            return action.choice.score;
        case "convert": {
            const remaining = { ...context.state.reserves[player] };
            for (const symbol of action.choice.sourceSymbols) remaining[symbol]--;
            remaining[action.choice.targetSymbol]++;
            const invocationUnlocks = context.deckMonsters[player].filter(
                (monster) =>
                    monster.cost > context.state.reserves[player].invocation &&
                    monster.cost <= remaining.invocation,
            ).length;
            const attackUnlocks = getLegalAttackCosts(context.state, context.board).filter(
                (cost) => cost > context.state.reserves[player].attack && cost <= remaining.attack,
            ).length;
            const targetGain =
                remaining[action.choice.targetSymbol] * 2 -
                action.choice.sourceSymbols.reduce(
                    (total, symbol) => total + context.state.reserves[player][symbol],
                    0,
                ) *
                    0.5;
            return targetGain + invocationUnlocks * 20 + attackUnlocks * 12;
        }
        case "summon": {
            const monster = context.deckMonsters[player].find(({ id }) => id === action.monsterId);
            if (!monster) return Number.NEGATIVE_INFINITY;
            const value = scoreMonsterForProfile(
                monster,
                context.state.profiles[player],
                context.state.strategyWeights?.[player] ?? DEFAULT_BOT_STRATEGY_WEIGHTS,
            );
            return (
                value * 5 -
                getGridDistance(action.placement.position, enemyStart) * 0.2 -
                monster.cost
            );
        }
        case "move": {
            const monster = context.state.monsters.find(({ id }) => id === action.monsterId);
            if (!monster) return Number.NEGATIVE_INFINITY;
            return (
                (getGridDistance(monster.position, enemyStart) -
                    getGridDistance(action.movement.position, enemyStart)) *
                    8 +
                action.movement.path.length * 0.05
            );
        }
    }
}

function selectDiverseCandidates(
    candidates: readonly StrategicBotAction[],
    context: StrategicDecisionContext,
    player: PlayerId,
    width: number,
    diversify: boolean,
): StrategicBotAction[] {
    const ranked = candidates
        .map((action) => ({ action, score: preScoreAction(context, player, action) }))
        .sort(
            (first, second) =>
                second.score - first.score || first.action.type.localeCompare(second.action.type),
        );
    return selectDiverseRanked(ranked, context, player, width, diversify).map(
        ({ action }) => action,
    );
}

export function getActionDiversityCategory(
    action: StrategicBotAction,
    context: StrategicDecisionContext,
    player: PlayerId,
): CandidateDiversificationOptions["categoryPriority"][number] {
    if (action.type === "attack") {
        const { features } = action.choice;
        return features.baseDamage > 0 || features.kills > 0 || features.statusDamage > 0
            ? "tactical"
            : "attack";
    }
    if (action.type === "move") {
        const before = context.state.monsters.find(({ id }) => id === action.monsterId);
        const ownBase = getStartingPositions(context.board)[player];
        return before &&
            getGridDistance(action.movement.position, ownBase) <
                getGridDistance(before.position, ownBase)
            ? "defense"
            : "movement";
    }
    return action.type === "summon" ? "summon" : "convert";
}

export function isImmediateWinningAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    action: StrategicBotAction,
): boolean {
    if (action.type !== "attack") return false;
    const opponent = player === 1 ? 2 : 1;
    return (
        (action.choice.features.baseDamage > 0 &&
            action.choice.features.baseDamage >= context.state.health[opponent]) ||
        context.state.monsters.filter(
            (monster) => monster.owner === opponent && monster.currentHp <= 0,
        ).length +
            action.choice.features.kills >=
            context.state.monstersKilledForVictory
    );
}

function isProtectedAction(
    candidate: ScoredAction,
    context: StrategicDecisionContext,
    player: PlayerId,
): boolean {
    if (candidate.action.type !== "attack") return false;
    const opponent = player === 1 ? 2 : 1;
    const { features } = candidate.action.choice;
    return (
        (features.baseDamage > 0 && features.baseDamage >= context.state.health[opponent]) ||
        features.kills > 0
    );
}

export function selectDiverseRanked(
    ranked: readonly ScoredAction[],
    context: StrategicDecisionContext,
    player: PlayerId,
    width: number,
    diversify: boolean,
): ScoredAction[] {
    if (ranked.length <= width) return [...ranked];
    if (!diversify) return ranked.slice(0, width);
    const options = context.diversificationOptions ?? DEFAULT_CANDIDATE_DIVERSIFICATION;
    if (!options.enabled) return ranked.slice(0, width);

    const selected: ScoredAction[] = [];
    const categoryCounts = new Map<string, number>();
    const add = (candidate: ScoredAction): boolean => {
        if (selected.includes(candidate) || selected.length >= width) return false;
        const category = getActionDiversityCategory(candidate.action, context, player);
        const count = categoryCounts.get(category) ?? 0;
        if (count >= options.maxCandidatesPerCategory) return false;
        selected.push(candidate);
        categoryCounts.set(category, count + 1);
        return true;
    };

    if (options.protectTacticalActions) {
        for (const candidate of ranked.filter((item) => isProtectedAction(item, context, player))) {
            add(candidate);
        }
    }

    const categoriesInPosition = new Set(
        ranked.map(({ action }) => getActionDiversityCategory(action, context, player)),
    );
    const targetCategories = Math.min(
        width,
        categoriesInPosition.size,
        Math.max(options.minCategories, 1),
    );
    for (const category of options.categoryPriority) {
        if (selected.length >= width || categoryCounts.size >= targetCategories) break;
        if (!categoriesInPosition.has(category)) continue;
        const best = ranked.find(
            (candidate) =>
                getActionDiversityCategory(candidate.action, context, player) === category &&
                !selected.includes(candidate),
        );
        if (best) add(best);
    }
    while (categoryCounts.size < targetCategories && selected.length < width) {
        const missing = ranked.find(
            (candidate) =>
                !selected.includes(candidate) &&
                !categoryCounts.has(getActionDiversityCategory(candidate.action, context, player)),
        );
        if (!missing) break;
        add(missing);
    }
    for (const candidate of ranked) {
        if (selected.length >= width) break;
        add(candidate);
    }
    return selected;
}

export function orderedCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
    width: number,
    shouldStop?: () => boolean,
    skipSummonsIfStopped = false,
    scoreAdjustment?: StrategicActionScoreAdjustment,
): ScoredAction[] {
    return scorePreselectedCandidates(
        context,
        preselectCandidates(context, player, width, shouldStop, skipSummonsIfStopped),
        width,
        shouldStop,
        scoreAdjustment,
    );
}

export function preselectCandidates(
    context: StrategicDecisionContext,
    player: PlayerId,
    width: number,
    shouldStop?: () => boolean,
    skipSummonsIfStopped = false,
): ScoredAction[] {
    const startedAt = context.performance ? globalThis.performance.now() : 0;
    const generated = generateActions(context, player, shouldStop, skipSummonsIfStopped);
    if (context.performance) context.performance.candidateGenerated += generated.length;
    const deepWidth = Math.min(width, 16);
    const diversificationStartedAt = context.performance ? globalThis.performance.now() : 0;
    const selected = selectDiverseCandidates(
        generated,
        context,
        player,
        deepWidth,
        context.diversifyCandidates !== false,
    );
    if (context.performance) {
        context.performance.diversificationTimeMs =
            (context.performance.diversificationTimeMs ?? 0) +
            globalThis.performance.now() -
            diversificationStartedAt;
    }
    const candidates: ScoredAction[] = [];
    for (const action of selected) {
        if (shouldStop?.() && candidates.length > 0) break;
        candidates.push({ action, score: preScoreAction(context, player, action) });
    }
    if (context.performance) {
        context.performance.actionGenerationTimeMs =
            (context.performance.actionGenerationTimeMs ?? 0) +
            globalThis.performance.now() -
            startedAt;
    }
    return candidates;
}

export function scorePreselectedCandidates(
    context: StrategicDecisionContext,
    candidates: readonly ScoredAction[],
    width: number,
    shouldStop?: () => boolean,
    scoreAdjustment?: StrategicActionScoreAdjustment,
): ScoredAction[] {
    const deepWidth = Math.min(width, 16);
    const scored: ScoredAction[] = [];
    const player = context.state.currentPlayer;
    for (const { action } of candidates.slice(0, deepWidth)) {
        const stopRequested = shouldStop ?? context.shouldStop;
        if (stopRequested?.() && scored.length > 0) break;
        if (stopRequested?.() && scored.length === 0) {
            scored.push({ action, score: preScoreAction(context, player, action) });
            break;
        }
        const candidate = scoreAction(context, player, action, scoreAdjustment);
        if (candidate) scored.push(candidate);
    }
    const ranked = scored.sort(
        (first, second) =>
            second.score - first.score || first.action.type.localeCompare(second.action.type),
    );
    const diversificationStartedAt = context.performance ? globalThis.performance.now() : 0;
    const selected = selectDiverseRanked(
        ranked,
        context,
        context.state.currentPlayer,
        deepWidth,
        context.diversifyCandidates !== false,
    );
    if (context.performance) {
        context.performance.diversificationTimeMs =
            (context.performance.diversificationTimeMs ?? 0) +
            globalThis.performance.now() -
            diversificationStartedAt;
    }
    return selected;
}
