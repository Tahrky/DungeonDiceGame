import { choosesRandomActions } from "../game/botStrategy";
import { pickIndex } from "../game/random";
import type { PlayerId } from "../types/GameTypes";
import { finishPlayerTurn, beginTurn } from "./combat/turnFlow";
import { createSearchCacheKey } from "./combat/searchState";
import { cloneMatchState } from "./matchState";
import {
    STRATEGIC_SYMBOLS,
    applyStrategicAction,
    evaluateActionPotential,
    getDiceOutcomes,
    orderedCandidates,
    type ScoredAction,
    type StrategicBotAction,
    type StrategicDecisionContext,
} from "./strategicActions";

export { applyStrategicAction } from "./strategicActions";
export type { StrategicDecisionContext } from "./strategicActions";

interface SearchResult {
    score: number;
    nodes: number;
    depth: number;
    pruned: number;
}

interface SearchBudget {
    remaining: number;
    nodes: number;
    depth: number;
    pruned: number;
    transpositions: number;
    cache: Map<string, number>;
}

const DECISIVE_SCORE = 100_000;
const MAX_DYNAMIC_CANDIDATES = 48;

function evaluateOpponentReply(
    context: StrategicDecisionContext,
    rootPlayer: PlayerId,
    depth: number,
    budget: SearchBudget,
): number {
    const opponent = rootPlayer === 1 ? 2 : 1;
    const start = cloneMatchState(context.state);
    finishPlayerTurn(start, rootPlayer);
    beginTurn(start, context.configuration, opponent);
    if (start.winner !== null) {
        return start.winner === rootPlayer ? DECISIVE_SCORE : -DECISIVE_SCORE;
    }
    const outcomes = getDiceOutcomes(start, context.configuration, opponent);
    const width = context.state.expectiminimaxConfig?.branchWidth ?? 5;
    let expected = 0;
    let probabilityTotal = 0;
    for (const { reserve, probability } of outcomes) {
        if (budget.remaining <= 0) break;
        const replyState = cloneMatchState(start);
        for (const symbol of STRATEGIC_SYMBOLS) {
            replyState.reserves[opponent][symbol] += reserve[symbol];
        }
        const replyContext = { ...context, state: replyState };
        const candidates = orderedCandidates(replyContext, opponent, width);
        let worst = evaluateActionPotential(replyState, context.board, rootPlayer);
        for (const candidate of candidates) {
            if (budget.remaining <= 0) break;
            budget.remaining--;
            budget.nodes++;
            const branch = applyStrategicAction(replyContext, replyState, candidate.action);
            if (!branch) continue;
            worst = Math.min(
                worst,
                evaluateActionPotential(branch, context.board, rootPlayer),
            );
        }
        expected += probability * worst;
        probabilityTotal += probability;
    }
    budget.depth = Math.max(budget.depth, depth);
    return probabilityTotal === 0
        ? evaluateActionPotential(context.state, context.board, rootPlayer)
        : expected / probabilityTotal;
}

function searchSequence(
    context: StrategicDecisionContext,
    player: PlayerId,
    depth: number,
    alpha: number,
    beta: number,
    budget: SearchBudget,
): number {
    if (context.state.winner !== null) {
        return context.state.winner === player ? DECISIVE_SCORE : -DECISIVE_SCORE;
    }
    if (depth <= 0 || budget.remaining <= 0) {
        return evaluateOpponentReply(context, player, budget.depth + 1, budget);
    }
    budget.depth = Math.max(budget.depth, depth);
    const cacheKey = createSearchCacheKey(context.state, player, depth);
    const cached = budget.cache.get(cacheKey);
    if (cached !== undefined) {
        budget.transpositions++;
        return cached;
    }
    const maximizing = context.state.currentPlayer === player;
    const width = Math.min(
        context.state.expectiminimaxConfig?.branchWidth ?? 5,
        MAX_DYNAMIC_CANDIDATES,
    );
    const candidates = orderedCandidates(context, context.state.currentPlayer, width);
    if (candidates.length === 0) return evaluateActionPotential(context.state, context.board, player);

    let value = maximizing ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
        if (budget.remaining <= 0) break;
        budget.remaining--;
        budget.nodes++;
        const next = applyStrategicAction(context, context.state, candidate.action);
        if (!next) continue;
        const evaluated = searchSequence(
            { ...context, state: next },
            player,
            depth - 1,
            alpha,
            beta,
            budget,
        );
        if (maximizing) {
            value = Math.max(value, evaluated);
            alpha = Math.max(alpha, value);
        } else {
            value = Math.min(value, evaluated);
            beta = Math.min(beta, value);
        }
        if (beta <= alpha) {
            budget.pruned++;
            break;
        }
    }
    budget.cache.set(cacheKey, value);
    return value;
}

function searchAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    candidate: ScoredAction,
): SearchResult {
    const next = applyStrategicAction(context, context.state, candidate.action);
    if (!next) return { score: Number.NEGATIVE_INFINITY, nodes: 0, depth: 0, pruned: 0 };
    const config = context.state.expectiminimaxConfig ?? {
        maxDepth: 2,
        branchWidth: 5,
        nodeBudget: 250,
    };
    const budget: SearchBudget = {
        remaining: Math.max(0, config.nodeBudget - 1),
        nodes: 1,
        depth: 1,
        pruned: 0,
        transpositions: 0,
        cache: new Map(),
    };
    const score = searchSequence(
        { ...context, state: next },
        player,
        Math.max(0, config.maxDepth - 1),
        Number.NEGATIVE_INFINITY,
        Number.POSITIVE_INFINITY,
        budget,
    );
    context.state.statistics[player].transpositionsUsed += budget.transpositions;
    return { score, nodes: budget.nodes, depth: budget.depth, pruned: budget.pruned };
}

export function describeAction(action: StrategicBotAction): string {
    switch (action.type) {
        case "convert":
            return `${action.choice.sourceSymbols.join("+")} vers ${action.choice.targetSymbol}`;
        case "summon":
            return `${action.monsterId} en ${action.placement.position.x},${action.placement.position.y}`;
        case "move":
            return `${action.monsterId} vers ${action.movement.position.x},${action.movement.position.y}`;
        case "attack":
            return `${action.choice.attackerId} attaque ${action.choice.target.x},${action.choice.target.y}`;
    }
}

function recordDecision(
    context: StrategicDecisionContext,
    candidates: readonly ScoredAction[],
    selected: ScoredAction | null,
): void {
    const state = context.state;
    if (!state.decisionTraces) return;
    state.decisionTraces.push({
        turn: state.turn,
        player: state.currentPlayer,
        action: selected?.action.type ?? "endTurn",
        candidates: candidates.map(({ action, score }, selectedIndex) => ({
            attackerMonsterId: action.type === "attack" ? action.choice.attackerId : "",
            attackIndex: action.type === "attack" ? action.choice.attackIndex : -1,
            target:
                action.type === "move"
                    ? action.movement.position
                    : action.type === "attack"
                      ? action.choice.target
                      : action.type === "summon"
                        ? action.placement.position
                        : { x: 0, y: 0 },
            features:
                action.type === "attack"
                    ? action.choice.features
                    : {
                          damage: 0,
                          kills: 0,
                          statusDamage: 0,
                          baseDamage: 0,
                          healing: 0,
                          clearedEffects: 0,
                          buffs: 0,
                          cooldownsReduced: 0,
                          friendlyDamage: 0,
                      },
            actionType: action.type,
            score,
            selected: selected?.action === action,
            summary: describeAction(action),
            selectedIndex,
        })),
        selectedIndex: selected
            ? candidates.findIndex(({ action }) => action === selected.action)
            : -1,
    });
}

export function chooseStrategicAction(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction | null {
    const startedAt = context.state.debug ? performance.now() : 0;
    const profile = context.state.profiles[player];
    const configuredEngine = context.state.engines?.[player] ?? "heuristic";
    const engine = profile === "greedy" ? "heuristic" : configuredEngine;
    const config = context.state.expectiminimaxConfig ?? {
        maxDepth: 2,
        branchWidth: 5,
        nodeBudget: 250,
    };
    const width = engine === "hybrid" ? Math.max(1, config.branchWidth * 2) : config.branchWidth;
    const candidates = orderedCandidates(context, player, engine === "heuristic" ? 48 : width);
    if (candidates.length === 0) return null;

    let selected: ScoredAction | null = candidates[0] ?? null;
    let searchedNodes = 0;
    let maxDepth = 0;
    let pruned = 0;
    if (choosesRandomActions(profile)) {
        selected =
            candidates[pickIndex(context.state.actionRandom?.[player]?.() ?? 0, candidates.length)] ??
            selected;
    } else if (engine !== "heuristic") {
        let bestScore = Number.NEGATIVE_INFINITY;
        for (const candidate of candidates) {
            if (searchedNodes >= config.nodeBudget) {
                context.state.statistics[player].searchBudgetReached++;
                break;
            }
            const result = searchAction(context, player, candidate);
            searchedNodes += result.nodes;
            maxDepth = Math.max(maxDepth, result.depth);
            pruned += result.pruned;
            if (result.score > bestScore) {
                bestScore = result.score;
                selected = candidate;
            }
        }
    }

    const baseline = evaluateActionPotential(context.state, context.board, player);
    if (selected === null || selected.score < baseline + 0.001) selected = null;
    const stats = context.state.statistics[player];
    stats.searchDecisions += engine === "heuristic" ? 0 : 1;
    stats.positionsExplored += candidates.length;
    stats.branchesExplored += candidates.length;
    stats.searchNodes += searchedNodes;
    stats.maxSearchDepthReached = Math.max(stats.maxSearchDepthReached, maxDepth);
    if (context.state.debug) {
        stats.actionsSkippedByReason.prunedBranches =
            (stats.actionsSkippedByReason.prunedBranches ?? 0) + pruned;
    }
    recordMetrics(context, candidates, selected, searchedNodes, maxDepth, pruned, startedAt);
    recordDecision(context, candidates, selected);
    return selected?.action ?? null;
}

function recordMetrics(
    context: StrategicDecisionContext,
    candidates: readonly ScoredAction[],
    selected: ScoredAction | null,
    nodes: number,
    maxDepth: number,
    pruned: number,
    startedAt: number,
): void {
    if (!selected) return;
    const stats = context.state.statistics[context.state.currentPlayer];
    const metrics = (stats.strategicDecisions ??= {});
    const category = selected.action.type;
    const current = metrics[category] ?? {
        decisions: 0,
        candidates: 0,
        nodes: 0,
        maxDepth: 0,
        pruned: 0,
        changedFromHeuristic: 0,
        selectedScore: 0,
        decisionTimeMs: 0,
    };
    current.decisions++;
    current.candidates += candidates.length;
    current.nodes += nodes;
    current.maxDepth = Math.max(current.maxDepth, maxDepth);
    current.pruned += pruned;
    current.changedFromHeuristic += selected.action === candidates[0]?.action ? 0 : 1;
    current.selectedScore += selected.score;
    if (context.state.debug) current.decisionTimeMs += performance.now() - startedAt;
    metrics[category] = current;
}
