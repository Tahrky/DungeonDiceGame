import { choosesRandomActions } from "../game/botStrategy";
import { pickIndex } from "../game/random";
import { getRouteAnalysisPerformanceMetrics } from "../game/routeAnalysis";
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
    preselectCandidates,
    scorePreselectedCandidates,
    type ScoredAction,
    type StrategicBotAction,
    type StrategicDecisionContext,
    type StrategicPerformanceCounters,
} from "./strategicActions";
import { allocateAdaptiveSearch } from "./adaptiveSearch";
import {
    assessStrategicCriticality,
    type StrategicCriticality,
} from "./strategicCriticality";

export { applyStrategicAction } from "./strategicActions";
export type { StrategicDecisionContext } from "./strategicActions";

interface SearchBudget {
    nodeLimit: number;
    nodes: number;
    depth: number;
    pruned: number;
    transpositions: number;
    cache: Map<string, TranspositionEntry>;
    deadline: number;
    interrupted: boolean;
    performance: StrategicPerformanceCounters;
    branchWidth: number;
}

interface TranspositionEntry {
    value: number;
    bound: "exact" | "lower" | "upper";
}

const DECISIVE_SCORE = 100_000;
const MAX_DYNAMIC_CANDIDATES = 48;

function budgetExhausted(budget: SearchBudget): boolean {
    return (
        budget.nodes + budget.performance.statesCloned >= budget.nodeLimit ||
        performance.now() >= budget.deadline
    );
}

function evaluateOpponentReply(
    context: StrategicDecisionContext,
    rootPlayer: PlayerId,
    depth: number,
    budget: SearchBudget,
): number {
    const opponent = rootPlayer === 1 ? 2 : 1;
    if (context.performance) context.performance.statesCloned++;
    const start = cloneMatchState(context.state, true);
    finishPlayerTurn(start, rootPlayer);
    beginTurn(start, context.configuration, opponent);
    if (start.winner !== null) {
        return start.winner === rootPlayer ? DECISIVE_SCORE : -DECISIVE_SCORE;
    }
    const outcomes = getDiceOutcomes(start, context.configuration, opponent);
    const width = budget.branchWidth;
    let expected = 0;
    let probabilityTotal = 0;
    for (const { reserve, probability } of outcomes) {
        if (budgetExhausted(budget)) {
            budget.interrupted = true;
            break;
        }
        if (context.performance) context.performance.statesCloned++;
        const replyState = cloneMatchState(start, true);
        for (const symbol of STRATEGIC_SYMBOLS) {
            replyState.reserves[opponent][symbol] += reserve[symbol];
        }
        const replyContext = { ...context, state: replyState };
        const candidates = orderedCandidates(replyContext, opponent, width);
        let worst = evaluateActionPotential(
            replyState,
            context.board,
            rootPlayer,
            context.performance,
        );
        for (const candidate of candidates) {
            if (budgetExhausted(budget)) {
                budget.interrupted = true;
                break;
            }
            budget.nodes++;
            const branch = applyStrategicAction(replyContext, replyState, candidate.action);
            if (!branch) continue;
            worst = Math.min(
                worst,
                evaluateActionPotential(
                    branch,
                    context.board,
                    rootPlayer,
                    context.performance,
                ),
            );
        }
        expected += probability * worst;
        probabilityTotal += probability;
    }
    budget.depth = Math.max(budget.depth, depth);
    return probabilityTotal === 0
        ? evaluateActionPotential(
              context.state,
              context.board,
              rootPlayer,
              context.performance,
          )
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
    if (depth <= 0 || budgetExhausted(budget)) {
        return evaluateOpponentReply(context, player, budget.depth + 1, budget);
    }
    budget.depth = Math.max(budget.depth, depth);
    const cacheKey = createSearchCacheKey(context.state, player, depth);
    const cached = budget.cache.get(cacheKey);
    if (cached !== undefined) {
        budget.transpositions++;
        if (cached.bound === "exact") return cached.value;
        if (cached.bound === "lower") alpha = Math.max(alpha, cached.value);
        if (cached.bound === "upper") beta = Math.min(beta, cached.value);
        if (beta <= alpha) return cached.value;
    }
    const originalAlpha = alpha;
    const originalBeta = beta;
    const maximizing = context.state.currentPlayer === player;
    const width = Math.min(budget.branchWidth, MAX_DYNAMIC_CANDIDATES);
    const candidates = orderedCandidates(context, context.state.currentPlayer, width);
    if (candidates.length === 0) {
        return evaluateActionPotential(
            context.state,
            context.board,
            player,
            context.performance,
        );
    }
    let value = maximizing ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
        if (budgetExhausted(budget)) {
            budget.interrupted = true;
            break;
        }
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
    if (!budget.interrupted) {
        budget.cache.set(cacheKey, {
            value,
            bound: value <= originalAlpha ? "upper" : value >= originalBeta ? "lower" : "exact",
        });
    }
    return value;
}

function searchAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    candidate: ScoredAction,
    depth: number,
    budget: SearchBudget,
): number {
    if (budgetExhausted(budget)) {
        budget.interrupted = true;
        return Number.NEGATIVE_INFINITY;
    }
    budget.nodes++;
    const next = applyStrategicAction(context, context.state, candidate.action);
    if (!next) return Number.NEGATIVE_INFINITY;
    return searchSequence(
        { ...context, state: next },
        player,
        Math.max(0, depth - 1),
        Number.NEGATIVE_INFINITY,
        Number.POSITIVE_INFINITY,
        budget,
    );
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
    startedAt: number,
    counters: StrategicPerformanceCounters,
    criticality?: StrategicCriticality,
    allocation?: ReturnType<typeof allocateAdaptiveSearch>,
): void {
    const state = context.state;
    if (!state.decisionTraces) return;
    state.decisionTraces.push({
        turn: state.turn,
        player: state.currentPlayer,
        action: selected?.action.type ?? "endTurn",
        ...(criticality
            ? {
                  criticality: criticality.level,
                  criticalityScore: criticality.score,
                  criticalityReasons: criticality.reasons,
                  searchConfiguration: allocation,
              }
            : {}),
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
        ...(context.state.debug
            ? {
                  performance: {
                      candidateGenerated: counters.candidateGenerated,
                      candidateScored: counters.candidateScored,
                      statesCloned: counters.statesCloned,
                      evaluations: counters.evaluations,
                      routeAnalyses: counters.routeAnalyses ?? 0,
                      cacheHits: counters.cacheHits ?? 0,
                      cacheMisses: counters.cacheMisses ?? 0,
                      searchTimeMs: performance.now() - startedAt,
                  },
              }
            : {}),
    });
}

export function chooseStrategicAction(
    context: StrategicDecisionContext,
    player: PlayerId,
): StrategicBotAction | null {
    const startedAt = performance.now();
    const routeMetricsBefore = context.state.debug ? getRouteAnalysisPerformanceMetrics() : null;
    const profile = context.state.profiles[player];
    const configuredEngine = context.state.engines?.[player] ?? "heuristic";
    const engine = profile === "greedy" ? "heuristic" : configuredEngine;
    const nominalConfig = context.state.expectiminimaxConfig ?? {
        maxDepth: 2,
        branchWidth: 5,
        nodeBudget: 250,
    };
    const counters: StrategicPerformanceCounters = {
        candidateGenerated: 0,
        candidateScored: 0,
        statesCloned: 0,
        evaluations: 0,
    };
    const budget: SearchBudget = {
        nodeLimit: nominalConfig.nodeBudget,
        nodes: 0,
        depth: 0,
        pruned: 0,
        transpositions: 0,
        cache: new Map(),
        deadline:
            context.state.strategicTimeBudgetMs === undefined
                ? Number.POSITIVE_INFINITY
                : startedAt + context.state.strategicTimeBudgetMs,
        interrupted: false,
        performance: counters,
        branchWidth: nominalConfig.branchWidth,
    };
    const decisionContext: StrategicDecisionContext = {
        ...context,
        performance: counters,
        diversifyCandidates: engine !== "minimax",
        shouldStop: () => budgetExhausted(budget),
    };
    let criticality: StrategicCriticality | undefined;
    let allocation: ReturnType<typeof allocateAdaptiveSearch> | undefined;
    let candidates =
        engine === "heuristic"
            ? orderedCandidates(decisionContext, player, 48)
            : [];
    if (engine !== "heuristic") {
        const preselected = preselectCandidates(
            decisionContext,
            player,
            Math.min(10, Math.max(6, nominalConfig.branchWidth + 2)),
        );
        criticality = assessStrategicCriticality(decisionContext, player, preselected);
        allocation = allocateAdaptiveSearch(context.state, criticality.level, {
            ...nominalConfig,
            ...(context.state.strategicTimeBudgetMs === undefined
                ? {}
                : { timeBudgetMs: context.state.strategicTimeBudgetMs }),
        });
        budget.nodeLimit = allocation.nodeBudget;
        budget.branchWidth = allocation.branchWidth;
        if (allocation.timeBudgetMs !== undefined) {
            budget.deadline = startedAt + allocation.timeBudgetMs;
        }
        candidates = scorePreselectedCandidates(
            decisionContext,
            preselected,
            allocation.branchWidth,
        );
    }
    if (candidates.length === 0) return null;

    let selected: ScoredAction | null = candidates[0] ?? null;
    let maxDepth = 0;
    const immediateWin = criticality?.immediateWinAvailable
        ? candidates.find(
              ({ action }) =>
                  action.type === "attack" &&
                  ((action.choice.features.baseDamage > 0 &&
                      action.choice.features.baseDamage >=
                          context.state.health[player === 1 ? 2 : 1]) ||
                      context.state.monsters.filter(
                          (monster) =>
                              monster.owner === (player === 1 ? 2 : 1) &&
                              monster.currentHp <= 0,
                      ).length +
                          action.choice.features.kills >=
                          context.state.monstersKilledForVictory),
          )
        : undefined;
    if (immediateWin) {
        selected = immediateWin;
    } else if (choosesRandomActions(profile)) {
        selected =
            candidates[pickIndex(context.state.actionRandom?.[player]?.() ?? 0, candidates.length)] ??
            selected;
    } else if (engine !== "heuristic") {
        for (let depth = 1; depth <= (allocation?.maxDepth ?? nominalConfig.maxDepth); depth++) {
            budget.interrupted = false;
            let iterationSelected: ScoredAction | null = null;
            let iterationScore = Number.NEGATIVE_INFINITY;
            let completed = true;
            for (const candidate of candidates) {
                const score = searchAction(decisionContext, player, candidate, depth, budget);
                if (budget.interrupted) {
                    completed = false;
                    break;
                }
                if (score > iterationScore) {
                    iterationScore = score;
                    iterationSelected = candidate;
                }
            }
            if (completed && iterationSelected) {
                selected = iterationSelected;
                maxDepth = Math.max(maxDepth, depth);
            } else {
                break;
            }
            if (budgetExhausted(budget)) break;
            if (
                criticality?.level === "quiet" &&
                depth === 1 &&
                criticality.decisionUncertainty < 0.5
            ) {
                break;
            }
        }
    }

    if (engine === "heuristic") {
        const baseline = evaluateActionPotential(
            context.state,
            context.board,
            player,
            counters,
        );
        if (selected === null || selected.score < baseline + 0.001) selected = null;
    }
    const stats = context.state.statistics[player];
    stats.searchDecisions += engine === "heuristic" ? 0 : 1;
    stats.positionsExplored += candidates.length;
    stats.branchesExplored += candidates.length;
    stats.searchNodes += budget.nodes;
    stats.maxSearchDepthReached = Math.max(stats.maxSearchDepthReached, maxDepth);
    stats.transpositionsUsed += budget.transpositions;
    if (engine !== "heuristic") {
        context.state.adaptiveBudgetSpentThisTurn =
            (context.state.adaptiveBudgetSpentThisTurn ?? 0) +
            Math.max(0, budget.nodes + counters.statesCloned - nominalConfig.nodeBudget);
    }
    if (budget.interrupted) stats.searchBudgetReached++;
    if (context.state.debug) {
        stats.actionsSkippedByReason.prunedBranches =
            (stats.actionsSkippedByReason.prunedBranches ?? 0) + budget.pruned;
        const routeMetricsAfter = getRouteAnalysisPerformanceMetrics();
        if (routeMetricsBefore) {
            counters.routeAnalyses =
                routeMetricsAfter.routeAnalyses - routeMetricsBefore.routeAnalyses;
            counters.cacheHits = routeMetricsAfter.cacheHits - routeMetricsBefore.cacheHits;
            counters.cacheMisses = routeMetricsAfter.cacheMisses - routeMetricsBefore.cacheMisses;
        }
    }
    recordMetrics(
        context,
        candidates,
        selected,
        budget.nodes,
        maxDepth,
        budget.pruned,
        startedAt,
        counters,
    );
    recordDecision(
        context,
        candidates,
        selected,
        startedAt,
        counters,
        criticality,
        allocation,
    );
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
    counters: StrategicPerformanceCounters,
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
        candidateGenerated: 0,
        candidateScored: 0,
        statesCloned: 0,
        evaluations: 0,
        routeAnalyses: 0,
        cacheHits: 0,
        cacheMisses: 0,
    };
    current.decisions++;
    current.candidates += candidates.length;
    current.nodes += nodes;
    current.maxDepth = Math.max(current.maxDepth, maxDepth);
    current.pruned += pruned;
    current.changedFromHeuristic += selected.action === candidates[0]?.action ? 0 : 1;
    current.selectedScore += selected.score;
    current.candidateGenerated =
        (current.candidateGenerated ?? 0) + counters.candidateGenerated;
    current.candidateScored = (current.candidateScored ?? 0) + counters.candidateScored;
    current.statesCloned = (current.statesCloned ?? 0) + counters.statesCloned;
    current.evaluations = (current.evaluations ?? 0) + counters.evaluations;
    current.routeAnalyses = (current.routeAnalyses ?? 0) + (counters.routeAnalyses ?? 0);
    current.cacheHits = (current.cacheHits ?? 0) + (counters.cacheHits ?? 0);
    current.cacheMisses = (current.cacheMisses ?? 0) + (counters.cacheMisses ?? 0);
    if (context.state.debug) current.decisionTimeMs += performance.now() - startedAt;
    metrics[category] = current;
}
