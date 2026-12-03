import { getStartingPositions } from "../game/boards";
import { createTerritoryExpansionScorer } from "../game/botPlacement";
import { DEFAULT_BOT_STRATEGY_WEIGHTS, chooseBotObjective } from "../game/botStrategy";
import { getGridDistance } from "../game/geometry";
import { getPlayerTerritory } from "../game/territory";
import { opposingPlayer } from "../game/matchRules";
import { getMovementPathMap } from "../game/monsterActions";
import { createMovementOptions } from "./movementOptions";
import { createSeededRandom, pickIndex } from "../game/random";
import type { PlayerId } from "../types/GameTypes";
import { decisionActionIdentity } from "./decisionActionIdentity";
import { beginTurn, finishPlayerTurn } from "./combat/turnFlow";
import { createSearchCacheKey } from "./combat/searchState";
import { cloneMatchState, getPlayerMonsters } from "./matchState";
import type { MctsDiagnostics, MctsNoActionReason } from "./types";
import {
    applyStrategicAction,
    evaluateContextPotential,
    generateLegalStrategicActions,
    getActionDiversityCategory,
    getDiceOutcomes,
    isImmediateWinningAction,
    orderedCandidates,
    type StrategicActionScoreAdjustment,
} from "./strategicActions";
import type { StrategicBotAction, StrategicDecisionContext } from "./strategicTypes";

export type MctsRolloutPolicy = "random" | "heuristic" | "epsilonGreedy" | "softmax";

export type MctsStopReason =
    "iterations" | "timeBudget" | "treeLimit" | "cancelled" | "noLegalActions";

export interface MctsConfiguration {
    maxIterations: number;
    timeBudgetMs?: number;
    maxTreeNodes: number;
    explorationConstant: number;
    rolloutPolicy: MctsRolloutPolicy;
    rolloutMaxTurns: number;
    rolloutMaxActions: number;
    rolloutTemperature: number;
    rewardMode: "heuristic" | "terminalOnly";
    rewardScale: number;
    progressiveWideningEnabled: boolean;
    progressiveWideningK: number;
    progressiveWideningAlpha: number;
    progressiveWideningInitialWidth: number;
    epsilon: number;
    selectionPolicy: "uct" | "puct";
    cPuct: number;
    useHeuristicPriors: boolean;
    fallbackAction?: StrategicBotAction;
}

export interface MctsRootAction {
    action: StrategicBotAction;
    visits: number;
    value: number;
    prior?: number;
}

export interface MctsSearchResult {
    action: StrategicBotAction | null;
    rootActions: MctsRootAction[];
    iterations: number;
    iterationBudget: number;
    decisionNodes: number;
    chanceNodes: number;
    rollouts: number;
    interruptedRollouts: number;
    rolloutActions: number;
    rolloutTurns: number;
    timeBudgetMs?: number;
    discardedRollouts: number;
    puctSelections: number;
    rootActionCount: number;
    rootActionsVisited: number;
    rootActionsRepeated: number;
    rootActionsUnvisited: number;
    priorEntropy: number;
    elapsedMs: number;
    stopReason: MctsStopReason;
    nodes: number;
    depth: number;
    diagnostics: MctsDiagnostics;
}

interface DecisionNode {
    kind: "decision";
    player: PlayerId;
    visits: number;
    rewards: [number, number];
    actions?: StrategicBotAction[];
    actionKeys?: string[];
    actionsByKey?: Map<string, StrategicBotAction>;
    actionCategories?: Map<string, string>;
    priors?: Map<string, number>;
    invalidActions: Set<string>;
    children: Map<string, DecisionNode>;
    forcedChance?: ChanceNode;
}

interface ChanceNode {
    kind: "chance";
    visits: number;
    rewards: [number, number];
    outcomes: ReturnType<typeof getDiceOutcomes>;
    outcomeVisits: Map<number, number>;
    children: Map<string, DecisionNode>;
}

type SearchNode = DecisionNode | ChanceNode;

const DEFAULT_CONFIGURATION: MctsConfiguration = {
    maxIterations: 100,
    maxTreeNodes: 2500,
    explorationConstant: 0.7,
    rolloutPolicy: "heuristic",
    rolloutMaxTurns: 2,
    rolloutMaxActions: 48,
    rolloutTemperature: 1,
    rewardMode: "heuristic",
    rewardScale: 500,
    progressiveWideningEnabled: true,
    progressiveWideningK: 1.5,
    progressiveWideningAlpha: 0.5,
    progressiveWideningInitialWidth: 2,
    epsilon: 0.1,
    selectionPolicy: "uct",
    cPuct: 1,
    useHeuristicPriors: true,
};
// Keep headroom for the synchronous candidate ranking used to start a rollout.
const MIN_ROLLOUT_ACTION_SELECTION_BUDGET_MS = 95;
const MIN_TREE_EXPANSION_BUDGET_MS = 30;

function validateConfiguration(configuration: MctsConfiguration): void {
    if (!Number.isInteger(configuration.maxIterations) || configuration.maxIterations < 0) {
        throw new RangeError("Le nombre d’itérations MCTS doit être un entier positif ou nul.");
    }
    if (
        configuration.timeBudgetMs !== undefined &&
        (!Number.isFinite(configuration.timeBudgetMs) || configuration.timeBudgetMs < 0)
    ) {
        throw new RangeError("Le budget temporel MCTS doit être fini et positif ou nul.");
    }
    if (!Number.isInteger(configuration.maxTreeNodes) || configuration.maxTreeNodes < 1) {
        throw new RangeError("Le nombre maximal de nœuds MCTS doit être un entier positif.");
    }
    if (
        !Number.isFinite(configuration.explorationConstant) ||
        configuration.explorationConstant < 0 ||
        !Number.isFinite(configuration.cPuct) ||
        configuration.cPuct < 0
    ) {
        throw new RangeError("Les constantes d’exploration MCTS doivent être positives ou nulles.");
    }
    if (
        !["random", "heuristic", "epsilonGreedy", "softmax"].includes(
            configuration.rolloutPolicy,
        ) ||
        !["uct", "puct"].includes(configuration.selectionPolicy) ||
        !["heuristic", "terminalOnly"].includes(configuration.rewardMode)
    ) {
        throw new RangeError("La politique MCTS spécifiée est invalide.");
    }
    if (
        !Number.isInteger(configuration.rolloutMaxTurns) ||
        configuration.rolloutMaxTurns < 1 ||
        !Number.isInteger(configuration.rolloutMaxActions) ||
        configuration.rolloutMaxActions < 1
    ) {
        throw new RangeError("Les limites des rollouts MCTS doivent être des entiers positifs.");
    }
    if (
        !Number.isFinite(configuration.rolloutTemperature) ||
        configuration.rolloutTemperature <= 0 ||
        !Number.isFinite(configuration.rewardScale) ||
        configuration.rewardScale <= 0
    ) {
        throw new RangeError("Les échelles MCTS doivent être finies et strictement positives.");
    }
    if (
        !Number.isFinite(configuration.epsilon) ||
        configuration.epsilon < 0 ||
        configuration.epsilon > 1 ||
        !Number.isFinite(configuration.progressiveWideningK) ||
        configuration.progressiveWideningK < 0 ||
        !Number.isFinite(configuration.progressiveWideningAlpha) ||
        configuration.progressiveWideningAlpha < 0 ||
        configuration.progressiveWideningAlpha > 1 ||
        !Number.isInteger(configuration.progressiveWideningInitialWidth) ||
        configuration.progressiveWideningInitialWidth < 1
    ) {
        throw new RangeError("Les paramètres de diversification MCTS sont invalides.");
    }
}

function createDecisionNode(player: PlayerId): DecisionNode {
    return {
        kind: "decision",
        player,
        visits: 0,
        rewards: [0, 0],
        invalidActions: new Set(),
        children: new Map(),
    };
}

export function calculateUctScore(
    parentVisits: number,
    childVisits: number,
    childMeanReward: number,
    explorationConstant: number,
): number {
    if (childVisits <= 0) return Number.POSITIVE_INFINITY;
    if (parentVisits <= 1) return childMeanReward;
    return childMeanReward + explorationConstant * Math.sqrt(Math.log(parentVisits) / childVisits);
}

export function calculatePuctScore(
    parentVisits: number,
    childVisits: number,
    childMeanReward: number,
    prior: number,
    cPuct: number,
): number {
    return (
        childMeanReward + (cPuct * prior * Math.sqrt(Math.max(0, parentVisits))) / (1 + childVisits)
    );
}

export function calculateProgressiveWideningLimit(
    visits: number,
    k: number,
    alpha: number,
    actionCount: number,
    initialWidth = 1,
): number {
    return Math.min(
        actionCount,
        Math.max(1, initialWidth, Math.ceil(k * Math.max(1, visits) ** alpha)),
    );
}

export interface UctChildStatistics<T> {
    value: T;
    visits: number;
    rewards: [number, number];
}

export function selectUctChild<T>(
    children: readonly UctChildStatistics<T>[],
    player: PlayerId,
    parentVisits: number,
    explorationConstant: number,
    randomValue: number,
): T | null {
    let bestScore = Number.NEGATIVE_INFINITY;
    let best: T[] = [];
    for (const child of children) {
        const score = calculateUctScore(
            parentVisits,
            child.visits,
            child.visits === 0 ? 0 : child.rewards[player - 1] / child.visits,
            explorationConstant,
        );
        if (score > bestScore) {
            bestScore = score;
            best = [child.value];
        } else if (score === bestScore) {
            best.push(child.value);
        }
    }
    return best.length > 0 ? (best[pickIndex(randomValue, best.length)] ?? null) : null;
}

export function selectPuctChild<T>(
    children: readonly (UctChildStatistics<T> & { prior: number })[],
    player: PlayerId,
    parentVisits: number,
    cPuct: number,
    randomValue: number,
): T | null {
    let bestScore = Number.NEGATIVE_INFINITY;
    let best: T[] = [];
    for (const child of children) {
        const score = calculatePuctScore(
            parentVisits,
            child.visits,
            child.visits === 0 ? 0 : child.rewards[player - 1] / child.visits,
            child.prior,
            cPuct,
        );
        if (score > bestScore) {
            bestScore = score;
            best = [child.value];
        } else if (score === bestScore) {
            best.push(child.value);
        }
    }
    return best.length > 0 ? (best[pickIndex(randomValue, best.length)] ?? null) : null;
}

export function selectPriorWeighted<T>(
    candidates: readonly { value: T; weight: number }[],
    randomValue: number,
): T | null {
    const valid = candidates.filter(({ weight }) => Number.isFinite(weight) && weight > 0);
    const total = valid.reduce((sum, { weight }) => sum + weight, 0);
    if (valid.length === 0 || !Number.isFinite(total) || total <= 0) return null;
    let target = Math.min(1 - Number.EPSILON, Math.max(0, randomValue)) * total;
    for (const { value, weight } of valid) {
        target -= weight;
        if (target < 0) return value;
    }
    return valid.at(-1)?.value ?? null;
}

export function selectUctExpansionAction<T>(
    candidates: readonly { value: T; key: string; category: string }[],
    expandedCategoryCounts: ReadonlyMap<string, number>,
    randomValue: number,
): T | null {
    if (candidates.length === 0) return null;
    const availableCategories = new Set(candidates.map(({ category }) => category));
    const leastExpandedCount = Math.min(
        ...[...availableCategories].map((category) => expandedCategoryCounts.get(category) ?? 0),
    );
    const balancedCandidates = candidates
        .filter(
            ({ category }) => (expandedCategoryCounts.get(category) ?? 0) === leastExpandedCount,
        )
        .sort((first, second) => first.key.localeCompare(second.key));
    return balancedCandidates[pickIndex(randomValue, balancedCandidates.length)]?.value ?? null;
}

function actionKey(action: StrategicBotAction): string {
    return decisionActionIdentity(action);
}

function setNodeActions(
    node: DecisionNode,
    actions: readonly StrategicBotAction[],
    context: StrategicDecisionContext,
): void {
    const byKey = new Map(actions.map((action) => [actionKey(action), action]));
    const entries = [...byKey.entries()].sort(([first], [second]) => first.localeCompare(second));
    node.actionKeys = entries.map(([key]) => key);
    node.actions = entries.map(([, action]) => action);
    node.actionsByKey = new Map(entries);
    node.actionCategories = new Map(
        entries.map(([key, action]) => [
            key,
            getActionDiversityCategory(action, context, node.player),
        ]),
    );
}

function stateSeed(context: StrategicDecisionContext, player: PlayerId): number {
    const key = `${context.state.traceMatch?.seed ?? context.state.diceRandomState ?? 0};${context.state.turn};${player};${createSearchCacheKey(context.state, player, 0)}`;
    let hash = 0x811c9dc5;
    for (let index = 0; index < key.length; index++) {
        hash = Math.imul(hash ^ key.charCodeAt(index), 0x01000193);
    }
    return hash >>> 0;
}

function getTerminalRewards(state: StrategicDecisionContext["state"]): [number, number] | null {
    if (state.winner !== null) return state.winner === 1 ? [1, 0] : [0, 1];
    return null;
}

export function normalizeMctsEvaluation(value: number, scale = 500): number {
    if (!Number.isFinite(value) || !Number.isFinite(scale) || scale <= 0) {
        throw new RangeError(
            "L’échelle d’évaluation MCTS doit être finie et strictement positive.",
        );
    }
    return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, value / scale))));
}

const MCTS_TERRITORY_EXPANSION_SCALE = 0.05;
const MCTS_FUTURE_LANDING_WEIGHT = 0.75;
const MCTS_MAX_FORWARD_LANDINGS = 4;
const MCTS_MOVEMENT_ROUTE_WEIGHT = 4;

export function createMctsProgressionScoreAdjustment(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicActionScoreAdjustment {
    const starts = getStartingPositions(context.board);
    const opponent = opposingPlayer(player);
    const enemies = getPlayerMonsters(context.state, opponent);
    const enemyPositions = enemies.map(({ position }) => position);
    const tactic = context.state.tactics[player];
    const weights = context.state.strategyWeights?.[player] ?? DEFAULT_BOT_STRATEGY_WEIGHTS;
    const expansionObjective = chooseBotObjective(
        tactic,
        starts[player],
        starts[opponent],
        enemyPositions,
        starts[player],
    );
    const ownedCells = getPlayerTerritory(
        context.board,
        context.state.monsters,
        player,
        context.state.startingTerritory,
    );
    const scoreExpansion = createTerritoryExpansionScorer(
        player,
        ownedCells,
        starts[player],
        expansionObjective,
    );
    return (source, next, _, action) => {
        if (action.type === "summon") {
            const territoryGain =
                scoreExpansion(action.placement.cells) *
                MCTS_TERRITORY_EXPANSION_SCALE *
                weights.territoryExpansion;
            const summoned = next.monsters.find(
                (monster) =>
                    monster.owner === player &&
                    !source.monsters.some(({ id }) => id === monster.id),
            );
            if (!summoned) return territoryGain;

            const objective = chooseBotObjective(
                tactic,
                summoned.position,
                starts[opponent],
                enemyPositions,
                starts[player],
            );
            const movementOptions = createMovementOptions(next, context.board, summoned);
            const paths = getMovementPathMap({
                ...movementOptions,
                range: Math.min(1, movementOptions.range ?? 1),
            });
            const currentDistance = getGridDistance(summoned.position, objective);
            let forwardLandings = 0;
            for (const path of paths.values()) {
                const landing = path[path.length - 1];
                if (landing && getGridDistance(landing, objective) < currentDistance) {
                    forwardLandings++;
                }
            }
            return (
                territoryGain +
                Math.min(forwardLandings, MCTS_MAX_FORWARD_LANDINGS) *
                    MCTS_FUTURE_LANDING_WEIGHT *
                    weights.movementRoute
            );
        }

        if (action.type !== "move") return 0;
        return action.movement.routeProgress * MCTS_MOVEMENT_ROUTE_WEIGHT * weights.movementRoute;
    };
}

function evaluateState(
    context: StrategicDecisionContext,
    rootPlayer: PlayerId,
    configuration: MctsConfiguration,
): [number, number] {
    const terminal = getTerminalRewards(context.state);
    if (terminal) return terminal;
    if (context.state.maxTurns !== undefined && context.state.turn > context.state.maxTurns) {
        return [0.5, 0.5];
    }
    if (configuration.rewardMode === "terminalOnly") return [0.5, 0.5];
    const score = normalizeMctsEvaluation(
        evaluateContextPotential(context, rootPlayer, context.performance),
        configuration.rewardScale,
    );
    return rootPlayer === 1 ? [score, 1 - score] : [1 - score, score];
}

function sampleIndex(probabilities: readonly number[], random: () => number): number {
    const target = random();
    let cumulative = 0;
    for (let index = 0; index < probabilities.length; index++) {
        cumulative += probabilities[index]!;
        if (target < cumulative) return index;
    }
    return probabilities.length - 1;
}

function advanceTurn(
    context: StrategicDecisionContext,
    random: () => number,
): { state: StrategicDecisionContext["state"]; chanceOutcomes: number } {
    const state = cloneMatchState(context.state, true);
    const previousPlayer = state.currentPlayer;
    const nextPlayer = opposingPlayer(previousPlayer);
    finishPlayerTurn(state, previousPlayer);
    if (nextPlayer === state.startingPlayer) state.turn++;
    if (state.maxTurns !== undefined && state.turn > state.maxTurns) {
        return { state, chanceOutcomes: 0 };
    }
    beginTurn(state, context.configuration, nextPlayer);
    if (state.winner !== null) return { state, chanceOutcomes: 0 };
    const outcomes = getDiceOutcomes(state, context.configuration, nextPlayer);
    const outcomeIndex = sampleIndex(
        outcomes.map(({ probability }) => probability),
        random,
    );
    const outcome = outcomes[outcomeIndex];
    if (!outcome) throw new Error("Aucun résultat de dés disponible pour la transition MCTS.");
    for (const symbol of ["invocation", "attack", "movement"] as const) {
        state.reserves[nextPlayer][symbol] += outcome.reserve[symbol];
    }
    return { state, chanceOutcomes: outcomes.length };
}

function selectChild(
    node: DecisionNode,
    configuration: MctsConfiguration,
    random: () => number,
): [string, DecisionNode] | null {
    const entries = [...node.children.entries()];
    if (configuration.selectionPolicy === "puct") {
        return selectPuctChild(
            entries.map(([value, child]) => ({
                value: [value, child] as [string, DecisionNode],
                visits: child.visits,
                rewards: child.rewards,
                prior: node.priors?.get(value) ?? 1 / Math.max(1, node.actions?.length ?? 1),
            })),
            node.player,
            node.visits,
            configuration.cPuct,
            random(),
        );
    }
    return selectUctChild(
        entries.map(([value, child]) => ({
            value: [value, child] as [string, DecisionNode],
            visits: child.visits,
            rewards: child.rewards,
        })),
        node.player,
        node.visits,
        configuration.explorationConstant,
        random(),
    );
}

function createActionPriors(
    context: StrategicDecisionContext,
    player: PlayerId,
    actions: readonly StrategicBotAction[],
): {
    priors: Map<string, number>;
    rankedActionCount: number;
    matchedActionCount: number;
    missingMatchCount: number;
    priorSum: number;
} {
    const ranked = orderedCandidates(
        context,
        player,
        16,
        context.shouldStop,
        true,
        createMctsProgressionScoreAdjustment(context, player),
    );
    const rankedWeights = new Map<string, number>();
    ranked.forEach(({ action }, index) => {
        const key = actionKey(action);
        if (!rankedWeights.has(key)) rankedWeights.set(key, 1 / Math.sqrt(index + 1));
    });
    const actionKeys = new Set(actions.map(actionKey));
    const matchedWeights = new Map([...rankedWeights].filter(([key]) => actionKeys.has(key)));
    const totalRankedWeight = [...matchedWeights.values()].reduce((sum, weight) => sum + weight, 0);
    const rankedMass = totalRankedWeight > 0 ? 0.9 : 0;
    const explorationFloor = actions.length > 0 ? (1 - rankedMass) / actions.length : 0;
    const priors = new Map(
        actions.map((action) => [
            actionKey(action),
            (totalRankedWeight > 0
                ? ((matchedWeights.get(actionKey(action)) ?? 0) / totalRankedWeight) * rankedMass
                : 0) + explorationFloor,
        ]),
    );
    return {
        priors,
        rankedActionCount: rankedWeights.size,
        matchedActionCount: matchedWeights.size,
        missingMatchCount: rankedWeights.size - matchedWeights.size,
        priorSum: [...priors.values()].reduce((sum, prior) => sum + prior, 0),
    };
}

function selectExpansionAction(
    context: StrategicDecisionContext,
    node: DecisionNode,
    configuration: MctsConfiguration,
    random: () => number,
): StrategicBotAction | null {
    const unexpanded = (node.actionKeys ?? [])
        .filter((key) => !node.children.has(key) && !node.invalidActions.has(key))
        .flatMap((key) => {
            const action = node.actionsByKey?.get(key);
            return action ? [{ key, action }] : [];
        });
    if (unexpanded.length === 0) return null;
    const expandedCategoryCounts = new Map<string, number>();
    for (const key of node.children.keys()) {
        const category = node.actionCategories?.get(key);
        if (!category) continue;
        expandedCategoryCounts.set(category, (expandedCategoryCounts.get(category) ?? 0) + 1);
    }
    if (configuration.selectionPolicy === "uct") {
        return selectUctExpansionAction(
            unexpanded.map(({ action, key }) => ({
                value: action,
                key,
                category:
                    node.actionCategories?.get(key) ??
                    getActionDiversityCategory(action, context, node.player),
            })),
            expandedCategoryCounts,
            random(),
        );
    }
    const weighted = unexpanded.map(({ action, key }) => {
        const category =
            node.actionCategories?.get(key) ??
            getActionDiversityCategory(action, context, node.player);
        const categoryBalance = 1 / Math.sqrt(1 + (expandedCategoryCounts.get(category) ?? 0));
        const prior = node.priors?.get(key) ?? 1 / Math.max(1, node.actions?.length ?? 1);
        const tacticalBonus = isImmediateWinningAction(context, node.player, action) ? 10 : 1;
        return {
            value: action,
            weight: Math.max(Number.MIN_VALUE, prior) * categoryBalance * tacticalBonus,
        };
    });
    return selectPriorWeighted(weighted, random());
}

function createChanceNode(context: StrategicDecisionContext, player: PlayerId): ChanceNode {
    const state = cloneMatchState(context.state, true);
    finishPlayerTurn(state, player);
    const nextPlayer = opposingPlayer(player);
    if (nextPlayer === state.startingPlayer) state.turn++;
    const turnLimitReached = state.maxTurns !== undefined && state.turn > state.maxTurns;
    if (!turnLimitReached) beginTurn(state, context.configuration, nextPlayer);
    return {
        kind: "chance",
        visits: 0,
        rewards: [0, 0],
        outcomeVisits: new Map(),
        outcomes:
            turnLimitReached || state.winner !== null
                ? []
                : getDiceOutcomes(state, context.configuration, nextPlayer),
        children: new Map(),
    };
}

function selectChanceOutcome(chance: ChanceNode, random: () => number): number {
    return sampleIndex(
        chance.outcomes.map(({ probability }) => probability),
        random,
    );
}

function recordNoActionReason(diagnostics: MctsDiagnostics, reason: MctsNoActionReason): void {
    diagnostics.noActionReasons[reason] = (diagnostics.noActionReasons[reason] ?? 0) + 1;
}

interface RolloutActionSelection {
    action: StrategicBotAction | null;
    candidateCount: number;
    candidateGenerationEmpty: boolean;
    interrupted?: boolean;
}

function chooseRolloutAction(
    context: StrategicDecisionContext,
    configuration: MctsConfiguration,
    random: () => number,
): RolloutActionSelection {
    if (configuration.rolloutPolicy === "random") {
        const actions = generateLegalStrategicActions(
            context,
            context.state.currentPlayer,
            context.shouldStop,
        );
        return {
            action: actions[pickIndex(random(), actions.length)] ?? null,
            candidateCount: actions.length,
            candidateGenerationEmpty: false,
        };
    }
    const ranked = orderedCandidates(
        context,
        context.state.currentPlayer,
        16,
        context.shouldStop,
        true,
        createMctsProgressionScoreAdjustment(context, context.state.currentPlayer),
    );
    if (ranked.length === 0) {
        if (context.shouldStop?.()) {
            return {
                action: null,
                candidateCount: 0,
                candidateGenerationEmpty: false,
                interrupted: true,
            };
        }
        const legalActions = generateLegalStrategicActions(context, context.state.currentPlayer);
        return {
            action: legalActions[pickIndex(random(), legalActions.length)] ?? null,
            candidateCount: legalActions.length,
            candidateGenerationEmpty: legalActions.length > 0,
        };
    }
    if (configuration.rolloutPolicy === "epsilonGreedy") {
        const exploring = random() < configuration.epsilon;
        const plausible = exploring
            ? ranked.slice(1, Math.min(ranked.length, 9))
            : ranked.slice(0, Math.min(ranked.length, 3));
        const choices = plausible.length > 0 ? plausible : ranked;
        const minimumScore = Math.min(...choices.map(({ score }) => score));
        const maximumScore = Math.max(...choices.map(({ score }) => score));
        const scoreRange = Math.max(1, maximumScore - minimumScore);
        return {
            action:
                selectPriorWeighted(
                    choices.map((candidate) => ({
                        value: candidate.action,
                        weight: 0.1 + (candidate.score - minimumScore) / scoreRange,
                    })),
                    random(),
                ) ?? ranked[0]!.action,
            candidateCount: choices.length,
            candidateGenerationEmpty: false,
        };
    }
    if (configuration.rolloutPolicy === "heuristic") {
        return {
            action:
                selectPriorWeighted(
                    ranked.map(({ action }, index) => ({
                        value: action,
                        weight: 1 / Math.sqrt(index + 1),
                    })),
                    random(),
                ) ?? ranked[0]!.action,
            candidateCount: ranked.length,
            candidateGenerationEmpty: false,
        };
    }

    const bestScore = ranked[0]!.score;
    return {
        action:
            selectPriorWeighted(
                ranked.map(({ action, score }) => ({
                    value: action,
                    weight: Math.exp(
                        Math.max(-50, (score - bestScore) / configuration.rolloutTemperature),
                    ),
                })),
                random(),
            ) ?? ranked[0]!.action,
        candidateCount: ranked.length,
        candidateGenerationEmpty: false,
    };
}

function rollout(
    context: StrategicDecisionContext,
    rootPlayer: PlayerId,
    configuration: MctsConfiguration,
    random: () => number,
    deadline: number,
    diagnostics: MctsDiagnostics,
): {
    rewards: [number, number];
    actions: number;
    depth: number;
    turns: number;
    interrupted: boolean;
    timedOut: boolean;
} {
    const startTurn = context.state.turn;
    let actions = 0;
    let depth = 0;
    let transitions = 0;
    const transitionLimit = configuration.rolloutMaxTurns * 2 + 1;
    while (
        context.state.winner === null &&
        actions < configuration.rolloutMaxActions &&
        context.state.turn - startTurn < configuration.rolloutMaxTurns &&
        transitions < transitionLimit
    ) {
        if (performance.now() >= deadline) {
            return {
                rewards: evaluateState(context, rootPlayer, configuration),
                actions,
                depth,
                turns: context.state.turn - startTurn,
                interrupted: true,
                timedOut: true,
            };
        }
        if (
            Number.isFinite(deadline) &&
            deadline - performance.now() < MIN_ROLLOUT_ACTION_SELECTION_BUDGET_MS
        ) {
            return {
                rewards: evaluateState(context, rootPlayer, configuration),
                actions,
                depth,
                turns: context.state.turn - startTurn,
                interrupted: true,
                timedOut: false,
            };
        }
        const selectionStartedAt = performance.now();
        const selection = chooseRolloutAction(context, configuration, random);
        diagnostics.rolloutActionSelectionElapsedMs += performance.now() - selectionStartedAt;
        if (selection.interrupted) {
            return {
                rewards: evaluateState(context, rootPlayer, configuration),
                actions,
                depth,
                turns: context.state.turn - startTurn,
                interrupted: true,
                timedOut: false,
            };
        }
        if (performance.now() >= deadline) {
            return {
                rewards: evaluateState(context, rootPlayer, configuration),
                actions,
                depth,
                turns: context.state.turn - startTurn,
                interrupted: true,
                timedOut: true,
            };
        }
        diagnostics.rolloutCandidateActionCount += selection.candidateCount;
        if (selection.candidateGenerationEmpty) {
            diagnostics.rolloutNoActionCount++;
            diagnostics.fallbackActionCount++;
            recordNoActionReason(diagnostics, "candidate-generation-empty");
        }
        let action = selection.action;
        if (!action) {
            if (!selection.candidateGenerationEmpty) diagnostics.rolloutNoActionCount++;
            diagnostics.noLegalActionCount++;
            diagnostics.rolloutForcedTurnTransitionCount++;
            recordNoActionReason(diagnostics, "no-legal-action");
            const advanced = advanceTurn(context, random);
            context.state = advanced.state;
            transitions++;
            if (context.state.winner !== null || advanced.chanceOutcomes === 0) break;
            continue;
        }
        let next = applyStrategicAction(context, context.state, action);
        if (!next) {
            diagnostics.invalidActionCount++;
            recordNoActionReason(diagnostics, "invalid-selected-action");
            const legalActions = generateLegalStrategicActions(
                context,
                context.state.currentPlayer,
            );
            diagnostics.rolloutCandidateActionCount += legalActions.length;
            const invalidKey = actionKey(action);
            for (const candidate of legalActions) {
                if (actionKey(candidate) === invalidKey) continue;
                next = applyStrategicAction(context, context.state, candidate);
                if (next) {
                    action = candidate;
                    diagnostics.fallbackActionCount++;
                    break;
                }
                diagnostics.invalidActionCount++;
                recordNoActionReason(diagnostics, "invalid-selected-action");
            }
            if (!next) {
                throw new Error(
                    "Le rollout MCTS n’a trouvé aucune action applicable parmi les actions légales générées.",
                );
            }
        }
        context.state = next;
        actions++;
        depth++;
    }
    return {
        rewards: evaluateState(context, rootPlayer, configuration),
        actions,
        depth,
        turns: context.state.turn - startTurn,
        interrupted:
            context.state.winner === null &&
            ((actions >= configuration.rolloutMaxActions &&
                context.state.turn - startTurn < configuration.rolloutMaxTurns) ||
                transitions >= transitionLimit),
        timedOut: false,
    };
}

export function runMctsSearch(
    source: StrategicDecisionContext,
    player: PlayerId,
    overrides: Partial<MctsConfiguration> = {},
): MctsSearchResult {
    const configuration = { ...DEFAULT_CONFIGURATION, ...overrides };
    validateConfiguration(configuration);
    const startedAt = performance.now();
    const deadline =
        configuration.timeBudgetMs === undefined || configuration.timeBudgetMs === 0
            ? Number.POSITIVE_INFINITY
            : startedAt + configuration.timeBudgetMs;
    const diagnostics: MctsDiagnostics = {
        turn: source.state.turn,
        player,
        profile: source.state.profiles[player],
        phase: "strategic",
        resources: { ...source.state.reserves[player] },
        selectionPolicy: configuration.selectionPolicy,
        useHeuristicPriors: configuration.useHeuristicPriors,
        rolloutPolicy: configuration.rolloutPolicy,
        rewardMode: configuration.rewardMode,
        rewardScale: configuration.rewardScale,
        progressiveWideningEnabled: configuration.progressiveWideningEnabled,
        progressiveWideningK: configuration.progressiveWideningK,
        progressiveWideningAlpha: configuration.progressiveWideningAlpha,
        progressiveWideningInitialWidth: configuration.progressiveWideningInitialWidth,
        rootSearchSetupElapsedMs: 0,
        rootActionGenerationElapsedMs: 0,
        rootActionPreparationElapsedMs: 0,
        rootActionSelectionElapsedMs: 0,
        rolloutActionSelectionElapsedMs: 0,
        rootActionGenerationInterrupted: false,
        fallbackActionElapsedMs: 0,
        rootLegalActionCount: 0,
        rootExpandedActionCount: 0,
        rootVisitedActionCount: 0,
        rootUnvisitedActionCount: 0,
        rolloutCandidateActionCount: 0,
        rolloutNoActionCount: 0,
        noLegalActionCount: 0,
        playerMismatchCount: 0,
        invalidActionCount: 0,
        searchInterruptedBeforeFirstExpansion: 0,
        fallbackActionCount: 0,
        forcedPassCount: 0,
        treeForcedTurnTransitionCount: 0,
        rolloutForcedTurnTransitionCount: 0,
        priorMatchedActionCount: 0,
        priorMissingMatchCount: 0,
        priorSum: 0,
        rootActionCategories: {},
        noActionReasons: {},
    };
    const random = createSeededRandom(stateSeed(source, player));
    const searchContext = {
        ...source,
        state: cloneMatchState(source.state, true),
        shouldStop: () => performance.now() >= deadline || !!source.shouldStop?.(),
    };
    const root = createDecisionNode(player);
    let rootGenerationStopObserved = false;
    const rootGenerationStartedAt = performance.now();
    diagnostics.rootSearchSetupElapsedMs = rootGenerationStartedAt - startedAt;
    const generatedRootActions = generateLegalStrategicActions(searchContext, player, () => {
        const shouldStop = performance.now() >= deadline || !!source.shouldStop?.();
        rootGenerationStopObserved ||= shouldStop;
        return shouldStop;
    });
    diagnostics.rootActionGenerationElapsedMs = performance.now() - rootGenerationStartedAt;
    diagnostics.rootActionGenerationInterrupted =
        rootGenerationStopObserved && generatedRootActions.length > 0;
    const rootActionPreparationStartedAt = performance.now();
    diagnostics.rootLegalActionCount = generatedRootActions.length;
    setNodeActions(root, generatedRootActions, searchContext);
    if (searchContext.state.currentPlayer !== player) {
        diagnostics.playerMismatchCount++;
        recordNoActionReason(diagnostics, "player-state-mismatch");
    } else if (root.actions.length === 0) {
        diagnostics.noLegalActionCount++;
        recordNoActionReason(diagnostics, "no-legal-action");
    }
    for (const key of root.actionKeys ?? []) {
        const category = root.actionCategories?.get(key);
        if (!category) continue;
        diagnostics.rootActionCategories[category] =
            (diagnostics.rootActionCategories[category] ?? 0) + 1;
    }
    diagnostics.rootActionPreparationElapsedMs = performance.now() - rootActionPreparationStartedAt;
    const makeResult = (
        action: StrategicBotAction | null,
        rootActions: MctsRootAction[],
        metrics: {
            iterations: number;
            decisionNodes: number;
            chanceNodes: number;
            rollouts: number;
            interruptedRollouts: number;
            rolloutActions: number;
            rolloutTurns: number;
            discardedRollouts: number;
            puctSelections: number;
            depth: number;
            stopReason: MctsStopReason;
        },
    ): MctsSearchResult => {
        const visited = rootActions.filter(({ visits }) => visits > 0).length;
        const priorEntropy = rootActions.reduce(
            (entropy, { prior }) => entropy - (prior && prior > 0 ? prior * Math.log(prior) : 0),
            0,
        );
        diagnostics.rootExpandedActionCount = root.children.size;
        diagnostics.rootVisitedActionCount = visited;
        diagnostics.rootUnvisitedActionCount = rootActions.length - visited;
        diagnostics.priorSum = rootActions.reduce((sum, { prior }) => sum + (prior ?? 0), 0);
        return {
            action,
            rootActions,
            iterations: metrics.iterations,
            iterationBudget: configuration.maxIterations,
            ...(configuration.timeBudgetMs === undefined
                ? {}
                : { timeBudgetMs: configuration.timeBudgetMs }),
            decisionNodes: metrics.decisionNodes,
            chanceNodes: metrics.chanceNodes,
            rollouts: metrics.rollouts,
            interruptedRollouts: metrics.interruptedRollouts,
            rolloutActions: metrics.rolloutActions,
            rolloutTurns: metrics.rolloutTurns,
            discardedRollouts: metrics.discardedRollouts,
            puctSelections: metrics.puctSelections,
            rootActionCount: rootActions.length,
            rootActionsVisited: visited,
            rootActionsRepeated: rootActions.filter(({ visits }) => visits > 1).length,
            rootActionsUnvisited: rootActions.length - visited,
            priorEntropy,
            elapsedMs: performance.now() - startedAt,
            stopReason: metrics.stopReason,
            nodes: metrics.decisionNodes + metrics.chanceNodes,
            depth: metrics.depth,
            diagnostics: {
                ...diagnostics,
                rootActionCategories: { ...diagnostics.rootActionCategories },
                noActionReasons: { ...diagnostics.noActionReasons },
            },
        };
    };
    const emptyMetrics = (stopReason: MctsStopReason) => ({
        iterations: 0,
        decisionNodes: 1,
        chanceNodes: 0,
        rollouts: 0,
        interruptedRollouts: 0,
        rolloutActions: 0,
        rolloutTurns: 0,
        discardedRollouts: 0,
        puctSelections: 0,
        depth: 0,
        stopReason,
    });
    if (root.actions.length === 0) {
        diagnostics.forcedPassCount++;
        return makeResult(null, [], emptyMetrics("noLegalActions"));
    }
    const fallbackAction = (): StrategicBotAction => {
        const fallbackStartedAt = performance.now();
        try {
            const preferred = configuration.fallbackAction
                ? root.actions.find(
                      (action) => actionKey(action) === actionKey(configuration.fallbackAction!),
                  )
                : undefined;
            const start = preferred ? 0 : pickIndex(random(), root.actions.length);
            const ordered = preferred
                ? [
                      preferred,
                      ...root.actions.filter(
                          (action) => actionKey(action) !== actionKey(preferred),
                      ),
                  ]
                : [...root.actions.slice(start), ...root.actions.slice(0, start)];
            for (const action of ordered) {
                if (applyStrategicAction(searchContext, searchContext.state, action)) return action;
                diagnostics.invalidActionCount++;
                recordNoActionReason(diagnostics, "invalid-selected-action");
            }
            throw new Error(
                "MCTS a généré des actions racine, mais aucune ne peut être appliquée.",
            );
        } finally {
            diagnostics.fallbackActionElapsedMs += performance.now() - fallbackStartedAt;
        }
    };
    if (
        configuration.maxIterations === 0 ||
        configuration.maxTreeNodes <= 1 ||
        performance.now() >= deadline
    ) {
        const stopReason =
            performance.now() >= deadline
                ? "timeBudget"
                : configuration.maxIterations === 0
                  ? "iterations"
                  : "treeLimit";
        recordNoActionReason(
            diagnostics,
            stopReason === "timeBudget" ? "search-interrupted" : "search-not-started",
        );
        recordNoActionReason(diagnostics, "no-root-child-visited");
        if (stopReason === "timeBudget") {
            diagnostics.searchInterruptedBeforeFirstExpansion++;
        }
        const action = fallbackAction();
        diagnostics.fallbackActionCount++;
        return makeResult(
            action,
            root.actions.map((action) => ({
                action,
                visits: 0,
                value: 0,
                ...(root.priors?.get(actionKey(action)) === undefined
                    ? {}
                    : { prior: root.priors.get(actionKey(action))! }),
            })),
            emptyMetrics(stopReason),
        );
    }
    if (configuration.selectionPolicy === "puct") {
        if (configuration.useHeuristicPriors) {
            const priorResult = createActionPriors(searchContext, player, root.actions);
            root.priors = priorResult.priors;
            diagnostics.priorMatchedActionCount = priorResult.matchedActionCount;
            diagnostics.priorMissingMatchCount = priorResult.missingMatchCount;
        } else {
            root.priors = new Map(
                root.actions.map((action) => [actionKey(action), 1 / root.actions.length]),
            );
        }
    }
    let iterations = 0;
    let decisionNodes = 1;
    let chanceNodes = 0;
    let rollouts = 0;
    let interruptedRollouts = 0;
    let rolloutActions = 0;
    let rolloutTurns = 0;
    let discardedRollouts = 0;
    let puctSelections = 0;
    let maxDepth = 0;
    let stopReason: MctsStopReason = "iterations";

    while (iterations < configuration.maxIterations && !source.shouldStop?.()) {
        if (performance.now() >= deadline) {
            stopReason = "timeBudget";
            break;
        }
        const context = {
            ...source,
            state: cloneMatchState(source.state, true),
            shouldStop: () => performance.now() >= deadline || !!source.shouldStop?.(),
        };
        const path: SearchNode[] = [root];
        const chanceOutcomes: { node: ChanceNode; index: number }[] = [];
        let node = root;
        let expanded = false;
        let traversalDepth = 0;
        let traversalTimedOut = false;

        while (context.state.winner === null && traversalDepth < configuration.maxTreeNodes) {
            if (performance.now() >= deadline) {
                traversalTimedOut = true;
                break;
            }
            if (node.actions === undefined) {
                const generatedActions = generateLegalStrategicActions(
                    context,
                    node.player,
                    context.shouldStop,
                );
                setNodeActions(node, generatedActions, context);
                if (performance.now() >= deadline) {
                    traversalTimedOut = true;
                    break;
                }
            }
            if (
                node.priors === undefined &&
                configuration.selectionPolicy === "puct" &&
                configuration.useHeuristicPriors &&
                node.actions.length > 0
            ) {
                node.priors = createActionPriors(context, node.player, node.actions).priors;
                if (performance.now() >= deadline) {
                    traversalTimedOut = true;
                    break;
                }
            }
            if (node.actions.length === 0) {
                if (context.state.currentPlayer !== node.player) {
                    diagnostics.playerMismatchCount++;
                    recordNoActionReason(diagnostics, "player-state-mismatch");
                    break;
                }
                diagnostics.noLegalActionCount++;
                recordNoActionReason(diagnostics, "no-legal-action");
                if (!node.forcedChance) {
                    if (decisionNodes + chanceNodes >= configuration.maxTreeNodes) break;
                    node.forcedChance = createChanceNode(context, node.player);
                    chanceNodes++;
                }
                const chance = node.forcedChance;
                if (chance.outcomes.length === 0) break;
                diagnostics.forcedPassCount++;
                diagnostics.treeForcedTurnTransitionCount++;
                const outcomeIndex = selectChanceOutcome(chance, random);
                const outcome = chance.outcomes[outcomeIndex];
                if (!outcome) break;
                finishPlayerTurn(context.state, node.player);
                const nextPlayer = opposingPlayer(node.player);
                if (nextPlayer === context.state.startingPlayer) context.state.turn++;
                if (
                    context.state.maxTurns !== undefined &&
                    context.state.turn > context.state.maxTurns
                ) {
                    break;
                }
                beginTurn(context.state, context.configuration, nextPlayer);
                if (context.state.winner !== null) {
                    break;
                }
                for (const symbol of ["invocation", "attack", "movement"] as const) {
                    context.state.reserves[nextPlayer][symbol] += outcome.reserve[symbol];
                }
                path.push(chance);
                chanceOutcomes.push({ node: chance, index: outcomeIndex });
                const key = String(outcomeIndex);
                let child = chance.children.get(key);
                if (!child) {
                    if (decisionNodes + chanceNodes >= configuration.maxTreeNodes) break;
                    child = createDecisionNode(nextPlayer);
                    chance.children.set(key, child);
                    decisionNodes++;
                    expanded = true;
                }
                node = child;
                path.push(child);
                traversalDepth++;
                if (expanded) break;
                continue;
            }

            const wideningLimit = configuration.progressiveWideningEnabled
                ? calculateProgressiveWideningLimit(
                      node.visits,
                      configuration.progressiveWideningK,
                      configuration.progressiveWideningAlpha,
                      node.actions.length,
                      configuration.progressiveWideningInitialWidth,
                  )
                : Number.POSITIVE_INFINITY;
            const unexpanded = node.actions.filter(
                (action) =>
                    !node.children.has(actionKey(action)) &&
                    !node.invalidActions.has(actionKey(action)),
            );
            if (
                unexpanded.length > 0 &&
                node.children.size < wideningLimit &&
                decisionNodes + chanceNodes < configuration.maxTreeNodes
            ) {
                const selectionStartedAt = performance.now();
                const action = selectExpansionAction(context, node, configuration, random);
                diagnostics.rootActionSelectionElapsedMs += performance.now() - selectionStartedAt;
                if (!action) break;
                if (
                    Number.isFinite(deadline) &&
                    deadline - performance.now() < MIN_TREE_EXPANSION_BUDGET_MS
                ) {
                    traversalTimedOut = true;
                    break;
                }
                const next = applyStrategicAction(context, context.state, action);
                if (!next) {
                    node.invalidActions.add(actionKey(action));
                    diagnostics.invalidActionCount++;
                    recordNoActionReason(diagnostics, "invalid-selected-action");
                    continue;
                }
                context.state = next;
                const child = createDecisionNode(context.state.currentPlayer);
                node.children.set(actionKey(action), child);
                decisionNodes++;
                node = child;
                path.push(child);
                traversalDepth++;
                break;
            }

            if (configuration.selectionPolicy === "puct") puctSelections++;
            const selected = selectChild(node, configuration, random);
            if (!selected) break;
            const [key, child] = selected;
            const action = node.actionsByKey?.get(key);
            if (!action) throw new Error("Action MCTS introuvable dans le nœud de décision.");
            const next = applyStrategicAction(context, context.state, action);
            if (!next) {
                node.children.delete(key);
                node.invalidActions.add(key);
                diagnostics.invalidActionCount++;
                recordNoActionReason(diagnostics, "invalid-selected-action");
                continue;
            }
            context.state = next;
            node = child;
            path.push(child);
            traversalDepth++;
        }

        if (traversalTimedOut) {
            discardedRollouts++;
            stopReason = "timeBudget";
            break;
        }
        const result = rollout(context, player, configuration, random, deadline, diagnostics);
        if (result.timedOut) {
            discardedRollouts++;
            stopReason = "timeBudget";
            break;
        }
        rollouts++;
        if (result.interrupted) interruptedRollouts++;
        rolloutActions += result.actions;
        rolloutTurns += result.turns;
        maxDepth = Math.max(maxDepth, traversalDepth + result.depth);
        for (const { node: chance, index } of chanceOutcomes) {
            chance.outcomeVisits.set(index, (chance.outcomeVisits.get(index) ?? 0) + 1);
        }
        for (const visited of path) {
            visited.visits++;
            visited.rewards[0] += result.rewards[0];
            visited.rewards[1] += result.rewards[1];
        }
        iterations++;
        if (performance.now() >= deadline) {
            stopReason = "timeBudget";
            break;
        }
    }

    if (source.shouldStop?.() && stopReason === "iterations") stopReason = "cancelled";
    const rootActions = root.actions.map((action) => {
        const child = root.children.get(actionKey(action));
        return {
            action,
            visits: child?.visits ?? 0,
            value: child && child.visits > 0 ? child.rewards[player - 1] / child.visits : 0,
            ...(root.priors?.get(actionKey(action)) === undefined
                ? {}
                : { prior: root.priors.get(actionKey(action))! }),
        };
    });
    const selected = [...rootActions].sort(
        (first, second) =>
            second.visits - first.visits ||
            second.value - first.value ||
            actionKey(first.action).localeCompare(actionKey(second.action)),
    )[0];
    let action = selected?.visits ? selected.action : null;
    if (!action) {
        recordNoActionReason(diagnostics, "no-root-child-visited");
        if (stopReason === "timeBudget" || stopReason === "cancelled") {
            recordNoActionReason(diagnostics, "search-interrupted");
            if (root.children.size === 0) {
                diagnostics.searchInterruptedBeforeFirstExpansion++;
            }
        } else if (iterations === 0) {
            recordNoActionReason(diagnostics, "search-not-started");
        }
        action = fallbackAction();
        diagnostics.fallbackActionCount++;
    }
    return makeResult(action, rootActions, {
        iterations,
        decisionNodes,
        chanceNodes,
        rollouts,
        interruptedRollouts,
        rolloutActions,
        rolloutTurns,
        discardedRollouts,
        puctSelections,
        depth: maxDepth,
        stopReason,
    });
}
