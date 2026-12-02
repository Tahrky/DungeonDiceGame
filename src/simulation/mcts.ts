import { opposingPlayer } from "../game/matchRules";
import { createSeededRandom, pickIndex } from "../game/random";
import type { PlayerId } from "../types/GameTypes";
import { beginTurn, finishPlayerTurn } from "./combat/turnFlow";
import { createSearchCacheKey } from "./combat/searchState";
import { cloneMatchState } from "./matchState";
import {
    applyStrategicAction,
    evaluateActionPotential,
    generateLegalStrategicActions,
    getDiceOutcomes,
    orderedCandidates,
} from "./strategicActions";
import type { StrategicBotAction, StrategicDecisionContext } from "./strategicTypes";

export type MctsRolloutPolicy = "random" | "heuristic" | "epsilonGreedy";

export interface MctsConfiguration {
    maxIterations: number;
    timeBudgetMs?: number;
    maxTreeNodes: number;
    explorationConstant: number;
    rolloutPolicy: MctsRolloutPolicy;
    rolloutMaxTurns: number;
    rolloutMaxActions: number;
    progressiveWideningEnabled: boolean;
    progressiveWideningK: number;
    progressiveWideningAlpha: number;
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
    nodes: number;
    depth: number;
}

interface DecisionNode {
    kind: "decision";
    player: PlayerId;
    visits: number;
    rewards: [number, number];
    actions?: StrategicBotAction[];
    priors?: Map<string, number>;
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
    progressiveWideningEnabled: true,
    progressiveWideningK: 1.5,
    progressiveWideningAlpha: 0.5,
    epsilon: 0.1,
    selectionPolicy: "uct",
    cPuct: 1,
    useHeuristicPriors: true,
};

function createDecisionNode(player: PlayerId): DecisionNode {
    return {
        kind: "decision",
        player,
        visits: 0,
        rewards: [0, 0],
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
    return (
        childMeanReward +
        explorationConstant * Math.sqrt(Math.log(parentVisits) / childVisits)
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

function actionKey(action: StrategicBotAction): string {
    return JSON.stringify(action);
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

function normalizeEvaluation(value: number): number {
    return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, value / 100))));
}

function evaluateState(
    context: StrategicDecisionContext,
    rootPlayer: PlayerId,
): [number, number] {
    const terminal = getTerminalRewards(context.state);
    if (terminal) return terminal;
    if (
        context.state.maxTurns !== undefined &&
        context.state.turn > context.state.maxTurns
    ) {
        return [0.5, 0.5];
    }
    const score = normalizeEvaluation(
        evaluateActionPotential(context.state, context.board, rootPlayer, context.performance),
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
    if (
        state.maxTurns !== undefined &&
        state.turn > state.maxTurns
    ) {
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
        let bestScore = Number.NEGATIVE_INFINITY;
        let best: [string, DecisionNode][] = [];
        for (const [key, child] of entries) {
            const prior = node.priors?.get(key) ?? 1 / Math.max(1, node.actions?.length ?? 1);
            const value =
                child.visits === 0 ? 0 : child.rewards[node.player - 1] / child.visits;
            const score =
                value +
                configuration.cPuct *
                    prior *
                    Math.sqrt(node.visits) /
                    (1 + child.visits);
            if (score > bestScore) {
                bestScore = score;
                best = [[key, child]];
            } else if (score === bestScore) {
                best.push([key, child]);
            }
        }
        return best[pickIndex(random(), best.length)] ?? null;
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
): Map<string, number> {
    const ranked = orderedCandidates(context, player, 16);
    const raw = new Map(ranked.map(({ action }, index) => [actionKey(action), 1 / (index + 1)]));
    const unrankedPrior = 1 / (ranked.length + 1);
    const total = actions.reduce(
        (sum, action) => sum + (raw.get(actionKey(action)) ?? unrankedPrior),
        0,
    );
    return new Map(
        actions.map((action) => [
            actionKey(action),
            (raw.get(actionKey(action)) ?? unrankedPrior) / total,
        ]),
    );
}

function createChanceNode(
    context: StrategicDecisionContext,
    player: PlayerId,
): ChanceNode {
    const state = cloneMatchState(context.state, true);
    finishPlayerTurn(state, player);
    const nextPlayer = opposingPlayer(player);
    if (nextPlayer === state.startingPlayer) state.turn++;
    const turnLimitReached =
        state.maxTurns !== undefined && state.turn > state.maxTurns;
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

function chooseRolloutAction(
    context: StrategicDecisionContext,
    configuration: MctsConfiguration,
    random: () => number,
): StrategicBotAction | null {
    const useRandom =
        configuration.rolloutPolicy === "random" ||
        (configuration.rolloutPolicy === "epsilonGreedy" && random() < configuration.epsilon);
    if (useRandom) {
        const actions = generateLegalStrategicActions(context, context.state.currentPlayer);
        if (actions.length === 0) return null;
        return actions[pickIndex(random(), actions.length)] ?? null;
    }
    const ranked = orderedCandidates(context, context.state.currentPlayer, 16);
    return ranked[0]?.action ?? null;
}

function rollout(
    context: StrategicDecisionContext,
    rootPlayer: PlayerId,
    configuration: MctsConfiguration,
    random: () => number,
): { rewards: [number, number]; actions: number; depth: number; interrupted: boolean } {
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
        const action = chooseRolloutAction(context, configuration, random);
        if (!action) {
            const advanced = advanceTurn(context, random);
            context.state = advanced.state;
            transitions++;
            if (context.state.winner !== null || advanced.chanceOutcomes === 0) break;
            continue;
        }
        const next = applyStrategicAction(context, context.state, action);
        if (!next) throw new Error("Le rollout MCTS a généré une action non applicable.");
        context.state = next;
        actions++;
        depth++;
    }
    return {
        rewards: evaluateState(context, rootPlayer),
        actions,
        depth,
        interrupted:
            context.state.winner === null &&
            ((actions >= configuration.rolloutMaxActions &&
                context.state.turn - startTurn < configuration.rolloutMaxTurns) ||
                transitions >= transitionLimit),
    };
}

export function runMctsSearch(
    source: StrategicDecisionContext,
    player: PlayerId,
    overrides: Partial<MctsConfiguration> = {},
): MctsSearchResult {
    const configuration = { ...DEFAULT_CONFIGURATION, ...overrides };
    const startedAt = performance.now();
    const deadline =
        configuration.timeBudgetMs === undefined || configuration.timeBudgetMs === 0
            ? Number.POSITIVE_INFINITY
            : startedAt + configuration.timeBudgetMs;
    const rootContext = { ...source, state: cloneMatchState(source.state, true) };
    const root = createDecisionNode(player);
    root.actions = generateLegalStrategicActions(rootContext, player).sort((a, b) =>
        actionKey(a).localeCompare(actionKey(b)),
    );
    if (root.actions.length === 0) {
        return {
            action: null,
            rootActions: [],
            iterations: 0,
            iterationBudget: configuration.maxIterations,
            decisionNodes: 1,
            chanceNodes: 0,
            rollouts: 0,
            interruptedRollouts: 0,
            rolloutActions: 0,
            nodes: 1,
            depth: 0,
        };
    }
    if (
        configuration.maxIterations === 0 ||
        configuration.maxTreeNodes <= 1 ||
        performance.now() >= deadline
    ) {
        return {
            action:
                root.actions.find(
                    (action) =>
                        actionKey(action) ===
                        (configuration.fallbackAction
                            ? actionKey(configuration.fallbackAction)
                            : ""),
                ) ??
                root.actions[0] ??
                null,
            rootActions: root.actions.map((action) => ({ action, visits: 0, value: 0 })),
            iterations: 0,
            iterationBudget: configuration.maxIterations,
            decisionNodes: 1,
            chanceNodes: 0,
            rollouts: 0,
            interruptedRollouts: 0,
            rolloutActions: 0,
            nodes: 1,
            depth: 0,
        };
    }
    const random = createSeededRandom(stateSeed(source, player));
    let iterations = 0;
    let decisionNodes = 1;
    let chanceNodes = 0;
    let rollouts = 0;
    let interruptedRollouts = 0;
    let rolloutActions = 0;
    let maxDepth = 0;

    while (
        iterations < configuration.maxIterations &&
        decisionNodes + chanceNodes < configuration.maxTreeNodes &&
        performance.now() < deadline &&
        !source.shouldStop?.()
    ) {
        const context = { ...source, state: cloneMatchState(source.state, true) };
        const path: SearchNode[] = [root];
        let node = root;
        let expanded = false;
        let traversalDepth = 0;

        while (
            context.state.winner === null &&
            traversalDepth < configuration.maxTreeNodes
        ) {
            if (node.actions === undefined) {
                node.actions = generateLegalStrategicActions(context, node.player).sort((a, b) =>
                    actionKey(a).localeCompare(actionKey(b)),
                );
            }
            if (
                node.priors === undefined &&
                configuration.selectionPolicy === "puct" &&
                configuration.useHeuristicPriors &&
                node.actions.length > 0
            ) {
                node.priors = createActionPriors(context, node.player, node.actions);
            }
            if (node.actions.length === 0) {
                if (!node.forcedChance) {
                    node.forcedChance = createChanceNode(context, node.player);
                    chanceNodes++;
                }
                const chance = node.forcedChance;
                if (chance.outcomes.length === 0) break;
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
                chance.outcomeVisits.set(
                    outcomeIndex,
                    (chance.outcomeVisits.get(outcomeIndex) ?? 0) + 1,
                );
                path.push(chance);
                const key = String(outcomeIndex);
                let child = chance.children.get(key);
                if (!child) {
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
                ? Math.max(
                      1,
                      Math.ceil(
                          configuration.progressiveWideningK *
                              Math.max(1, node.visits) ** configuration.progressiveWideningAlpha,
                      ),
                  )
                : Number.POSITIVE_INFINITY;
            const unexpanded = node.actions.filter(
                (action) => !node.children.has(actionKey(action)),
            );
            if (
                unexpanded.length > 0 &&
                node.children.size < wideningLimit &&
                decisionNodes + chanceNodes < configuration.maxTreeNodes
            ) {
                const action = unexpanded[pickIndex(random(), unexpanded.length)];
                if (!action) break;
                const next = applyStrategicAction(context, context.state, action);
                if (!next) throw new Error("MCTS a généré une action stratégique illégale.");
                context.state = next;
                const child = createDecisionNode(context.state.currentPlayer);
                node.children.set(actionKey(action), child);
                decisionNodes++;
                node = child;
                path.push(child);
                traversalDepth++;
                expanded = true;
                break;
            }

            const selected = selectChild(node, configuration, random);
            if (!selected) break;
            const [key, child] = selected;
            const action = node.actions.find((candidate) => actionKey(candidate) === key);
            if (!action) throw new Error("Action MCTS introuvable dans le nœud de décision.");
            const next = applyStrategicAction(context, context.state, action);
            if (!next) throw new Error("MCTS a généré une action stratégique illégale.");
            context.state = next;
            node = child;
            path.push(child);
            traversalDepth++;
        }

        const result = rollout(context, player, configuration, random);
        rollouts++;
        if (result.interrupted) interruptedRollouts++;
        rolloutActions += result.actions;
        maxDepth = Math.max(maxDepth, traversalDepth + result.depth);
        for (const visited of path) {
            visited.visits++;
            visited.rewards[0] += result.rewards[0];
            visited.rewards[1] += result.rewards[1];
        }
        iterations++;
    }

    const rootActions = root.actions.map((action) => {
        const child = root.children.get(actionKey(action));
        return {
            action,
            visits: child?.visits ?? 0,
            value: child && child.visits > 0 ? child.rewards[player - 1] / child.visits : 0,
        };
    });
    const selected = [...rootActions].sort(
        (first, second) =>
            second.visits - first.visits ||
            second.value - first.value ||
            actionKey(first.action).localeCompare(actionKey(second.action)),
    )[0];
    return {
        action: selected?.visits ? selected.action : null,
        rootActions,
        iterations,
        iterationBudget: configuration.maxIterations,
        decisionNodes,
        chanceNodes,
        rollouts,
        interruptedRollouts,
        rolloutActions,
        nodes: decisionNodes + chanceNodes,
        depth: maxDepth,
    };
}
