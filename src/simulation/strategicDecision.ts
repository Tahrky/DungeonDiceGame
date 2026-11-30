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
import { assessStrategicCriticality, type StrategicCriticality } from "./strategicCriticality";
import { recordDecision, recordMetrics } from "./strategicDecisionTrace";
import { budgetExhausted, type SearchBudget } from "./strategicSearchBudget";
import {
    actionFingerprint,
    createSearchOptimizationCounters,
    createSearchOptimizationMemory,
    isTacticalCandidate,
    orderSearchCandidates,
    rememberCutoff,
    resolveSearchOptimizations,
} from "./searchOptimizations";

export { applyStrategicAction } from "./strategicActions";
export type { StrategicDecisionContext } from "./strategicActions";

const DECISIVE_SCORE = 100_000;
const MAX_DYNAMIC_CANDIDATES = 48;
const MAX_TRANSPOSITION_ENTRIES = 4096;

function storeTransposition(
    budget: SearchBudget,
    key: string,
    entry: SearchBudget["cache"] extends Map<string, infer Entry> ? Entry : never,
): void {
    if (budget.cache.size >= MAX_TRANSPOSITION_ENTRIES && !budget.cache.has(key)) {
        const oldest = budget.cache.keys().next().value;
        if (oldest !== undefined) budget.cache.delete(oldest);
    }
    budget.cache.delete(key);
    budget.cache.set(key, entry);
}

function searchTurnTransition(
    context: StrategicDecisionContext,
    rootPlayer: PlayerId,
    turnsRemaining: number,
    alpha: number,
    beta: number,
    budget: SearchBudget,
): number {
    const nextPlayer = context.state.currentPlayer === 1 ? 2 : 1;
    if (context.performance) context.performance.statesCloned++;
    const start = cloneMatchState(context.state, true);
    finishPlayerTurn(start, start.currentPlayer);
    beginTurn(start, context.configuration, nextPlayer);
    if (start.winner !== null) {
        return start.winner === rootPlayer ? DECISIVE_SCORE : -DECISIVE_SCORE;
    }
    if (nextPlayer === (context.state.startingPlayer ?? rootPlayer)) start.turn++;
    const remainingAfterTransition =
        nextPlayer === rootPlayer ? Math.max(0, turnsRemaining - 1) : turnsRemaining;
    if (remainingAfterTransition <= 0) {
        return evaluateActionPotential(start, context.board, rootPlayer, context.performance);
    }
    const outcomes = getDiceOutcomes(start, context.configuration, nextPlayer);
    budget.chanceNodes++;
    budget.chanceOutcomes += outcomes.length;
    const availableWork = Math.max(
        0,
        budget.nodeLimit - budget.nodes - (context.performance?.statesCloned ?? 0),
    );
    const responseWidth = Math.min(
        budget.branchWidth,
        budget.nodeLimit < 300 ? 1 : Math.max(1, Math.floor(availableWork / outcomes.length)),
    );
    const responseActions = Math.min(
        context.state.maxStrategicActionsPerTurn ?? 24,
        Math.max(1, Math.floor(availableWork / (outcomes.length * responseWidth))),
    );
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
            replyState.reserves[nextPlayer][symbol] += reserve[symbol];
        }
        const replyContext = { ...context, state: replyState };
        expected +=
            probability *
            searchTurn(
                {
                    ...replyContext,
                    fastSearchCandidates: true,
                    searchBranchWidthLimit: nextPlayer === rootPlayer ? undefined : responseWidth,
                },
                rootPlayer,
                remainingAfterTransition,
                responseActions,
                alpha,
                beta,
                budget,
            );
        probabilityTotal += probability;
    }
    budget.depth = Math.max(budget.depth, turnsRemaining);
    return probabilityTotal === 0
        ? evaluateActionPotential(context.state, context.board, rootPlayer, context.performance)
        : expected / probabilityTotal;
}
function searchQuiescence(
    context: StrategicDecisionContext,
    player: PlayerId,
    depth: number,
    alpha: number,
    beta: number,
    budget: SearchBudget,
): number {
    if (
        depth <= 0 ||
        !budget.quiescenceEnabled ||
        budget.quiescenceNodes >= budget.quiescenceNodeLimit ||
        budgetExhausted(budget)
    ) {
        return evaluateActionPotential(context.state, context.board, player, context.performance);
    }
    const quick = preselectCandidates(
        context,
        context.state.currentPlayer,
        Math.max(3, budget.branchWidth),
    );
    const criticality = assessStrategicCriticality(context, context.state.currentPlayer, quick);
    if (context.performance) {
        context.performance.quiescenceCalls = (context.performance.quiescenceCalls ?? 0) + 1;
    }
    if (criticality.level !== "high" && criticality.level !== "critical") {
        return evaluateActionPotential(context.state, context.board, player, context.performance);
    }
    const maximizing = context.state.currentPlayer === player;
    let value = maximizing ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
    const tactical = quick.filter(isTacticalCandidate);
    if (tactical.length === 0) {
        return evaluateActionPotential(context.state, context.board, player, context.performance);
    }
    const candidates = scorePreselectedCandidates(context, tactical, Math.min(3, tactical.length));
    for (const candidate of candidates) {
        if (budgetExhausted(budget) || budget.quiescenceNodes >= budget.quiescenceNodeLimit) {
            budget.interrupted = true;
            break;
        }
        budget.quiescenceNodes++;
        const next = applyStrategicAction(context, context.state, candidate.action);
        if (!next) continue;
        const evaluated = searchQuiescence(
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
    return value === Number.NEGATIVE_INFINITY || value === Number.POSITIVE_INFINITY
        ? evaluateActionPotential(context.state, context.board, player, context.performance)
        : value;
}

function searchTurn(
    context: StrategicDecisionContext,
    player: PlayerId,
    turnsRemaining: number,
    actionsRemaining: number,
    alpha: number,
    beta: number,
    budget: SearchBudget,
): number {
    if (context.state.winner !== null) {
        budget.leafNodes++;
        return context.state.winner === player ? DECISIVE_SCORE : -DECISIVE_SCORE;
    }
    if (turnsRemaining <= 0) {
        return searchQuiescence(context, player, budget.quiescenceMaxDepth, alpha, beta, budget);
    }
    if (budgetExhausted(budget))
        return evaluateActionPotential(context.state, context.board, player, context.performance);
    budget.depth = Math.max(budget.depth, turnsRemaining);
    const cacheKey = createSearchCacheKey(
        context.state,
        player,
        turnsRemaining * 1000 + actionsRemaining,
    );
    const originalAlpha = alpha;
    const originalBeta = beta;
    const cached = budget.optimizations.transpositionTable ? budget.cache.get(cacheKey) : undefined;
    if (cached !== undefined && cached.depth >= turnsRemaining * 1000 + actionsRemaining) {
        budget.transpositions++;
        if (cached.bound === "exact") return cached.value;
        if (cached.bound === "lower") alpha = Math.max(alpha, cached.value);
        if (cached.bound === "upper") beta = Math.min(beta, cached.value);
        if (beta <= alpha) return cached.value;
        if (cached.bestAction) budget.memory.principalVariation.set(cacheKey, cached.bestAction);
    } else if (budget.optimizations.transpositionTable) {
        budget.transpositionMisses++;
    }
    const maximizing = context.state.currentPlayer === player;
    if (maximizing) budget.maxNodes++;
    else budget.minNodes++;
    const width = Math.min(
        context.searchBranchWidthLimit ?? budget.branchWidth,
        MAX_DYNAMIC_CANDIDATES,
    );
    const candidates =
        actionsRemaining > 0
            ? context.fastSearchCandidates
                ? preselectCandidates(context, context.state.currentPlayer, width)
                : orderedCandidates(context, context.state.currentPlayer, width)
            : [];
    let value = maximizing ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
    const nodeKey = cacheKey;
    const ordered = orderSearchCandidates(
        candidates,
        turnsRemaining * 1000 + actionsRemaining,
        nodeKey,
        budget.memory,
        budget.optimizations,
        budget.optimizationCounters,
    );
    const equivalentStates = new Set<string>();
    let bestAction: string | undefined;
    for (const [candidateIndex, candidate] of ordered.entries()) {
        if (budgetExhausted(budget)) {
            budget.interrupted = true;
            break;
        }
        budget.nodes++;
        const next = applyStrategicAction(context, context.state, candidate.action);
        if (!next) continue;
        if (budget.optimizations.equivalentActions) {
            const resultingStateKey = createSearchCacheKey(
                next,
                player,
                turnsRemaining * 1000 + actionsRemaining - 1,
            );
            if (equivalentStates.has(resultingStateKey)) {
                budget.optimizationCounters.equivalentActionsRemoved++;
                continue;
            }
            equivalentStates.add(resultingStateKey);
        }
        const canReduce =
            budget.optimizations.lateMoveReduction &&
            turnsRemaining > 1 &&
            actionsRemaining > 1 &&
            candidateIndex >= 1 &&
            !isTacticalCandidate(candidate) &&
            actionFingerprint(candidate.action) !== memoryPrincipalVariation(budget, nodeKey);
        let evaluated: number;
        if (canReduce) {
            budget.optimizationCounters.lateMoveReductions++;
            evaluated = searchTurn(
                { ...context, state: next },
                player,
                turnsRemaining,
                0,
                alpha,
                beta,
                budget,
            );
            const verificationRequired = maximizing ? evaluated > alpha : evaluated < beta;
            if (verificationRequired) {
                budget.optimizationCounters.lateMoveVerifications++;
                evaluated = searchTurn(
                    { ...context, state: next },
                    player,
                    turnsRemaining,
                    actionsRemaining - 1,
                    alpha,
                    beta,
                    budget,
                );
                if (evaluated === value || (maximizing ? evaluated > value : evaluated < value)) {
                    budget.optimizationCounters.lateMoveVerificationSuccesses++;
                }
            }
        } else {
            evaluated = searchTurn(
                { ...context, state: next },
                player,
                turnsRemaining,
                actionsRemaining - 1,
                alpha,
                beta,
                budget,
            );
        }
        if (maximizing) {
            if (evaluated > value) {
                value = evaluated;
                bestAction = actionFingerprint(candidate.action);
            }
            alpha = Math.max(alpha, value);
        } else {
            if (evaluated < value) {
                value = evaluated;
                bestAction = actionFingerprint(candidate.action);
            }
            beta = Math.min(beta, value);
        }
        if (beta <= alpha) {
            budget.pruned++;
            rememberCutoff(candidate, turnsRemaining, budget.memory, budget.optimizations);
            break;
        }
    }
    if (!budgetExhausted(budget)) {
        const endTurnValue = searchTurnTransition(
            context,
            player,
            turnsRemaining,
            alpha,
            beta,
            budget,
        );
        value = maximizing ? Math.max(value, endTurnValue) : Math.min(value, endTurnValue);
    }
    if (!budget.interrupted) {
        if (bestAction) budget.memory.principalVariation.set(nodeKey, bestAction);
        if (budget.optimizations.transpositionTable) {
            storeTransposition(budget, cacheKey, {
                value,
                bound: value <= originalAlpha ? "upper" : value >= originalBeta ? "lower" : "exact",
                depth: turnsRemaining * 1000 + actionsRemaining,
                bestAction,
            });
        }
    }
    return value;
}

function searchAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    candidate: ScoredAction,
    depth: number,
    budget: SearchBudget,
    alpha = Number.NEGATIVE_INFINITY,
    beta = Number.POSITIVE_INFINITY,
): number {
    if (budgetExhausted(budget)) {
        budget.interrupted = true;
        return Number.NEGATIVE_INFINITY;
    }
    budget.nodes++;
    const next = applyStrategicAction(context, context.state, candidate.action);
    if (!next) return Number.NEGATIVE_INFINITY;
    return searchTurn(
        { ...context, state: next },
        player,
        depth,
        budget.actionsPerTurn,
        alpha,
        beta,
        budget,
    );
}

function memoryPrincipalVariation(budget: SearchBudget, nodeKey: string): string | undefined {
    return budget.optimizations.principalVariation
        ? budget.memory.principalVariation.get(nodeKey)
        : undefined;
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
    const searchOptimizations = resolveSearchOptimizations(
        context.state.searchOptimizations,
    );
    const counters: StrategicPerformanceCounters = {
        candidateGenerated: 0,
        candidateScored: 0,
        statesCloned: 0,
        evaluations: 0,
        ...(searchOptimizations.evaluationCache
            ? { evaluationCache: new Map() }
            : {}),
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
        actionsPerTurn: context.state.maxStrategicActionsPerTurn ?? 24,
        quiescenceNodes: 0,
        quiescenceNodeLimit: context.state.quiescenceNodeBudget ?? 40,
        quiescenceEnabled: context.state.quiescenceEnabled !== false,
        quiescenceMaxDepth: context.state.quiescenceMaxDepth ?? 1,
        workLimit: nominalConfig.nodeBudget * 64,
        optimizations: searchOptimizations,
        memory: createSearchOptimizationMemory(),
        optimizationCounters: createSearchOptimizationCounters(),
        transpositionMisses: 0,
        maxNodes: 0,
        minNodes: 0,
        chanceNodes: 0,
        chanceOutcomes: 0,
        leafNodes: 0,
        workUnits: 0,
    };
    const decisionContext: StrategicDecisionContext = {
        ...context,
        performance: counters,
        diversifyCandidates: engine !== "minimax",
        shouldStop: () => budgetExhausted(budget),
    };
    let criticality: StrategicCriticality | undefined;
    let allocation: ReturnType<typeof allocateAdaptiveSearch> | undefined;
    let candidates = engine === "heuristic" ? orderedCandidates(decisionContext, player, 48) : [];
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
        budget.quiescenceNodeLimit = allocation.quiescenceNodeBudget;
        budget.quiescenceEnabled = allocation.quiescenceEnabled;
        budget.quiescenceMaxDepth = allocation.quiescenceMaxDepth;
        budget.workLimit = allocation.nodeBudget * 64;
        budget.branchWidth = allocation.branchWidth;
        budget.actionsPerTurn =
            budget.nodeLimit < 180
                ? 0
                : allocation.criticality === "quiet"
                  ? 1
                  : allocation.criticality === "normal"
                    ? 2
                    : 4;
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
                              monster.owner === (player === 1 ? 2 : 1) && monster.currentHp <= 0,
                      ).length +
                          action.choice.features.kills >=
                          context.state.monstersKilledForVictory),
          )
        : undefined;
    if (immediateWin) {
        selected = immediateWin;
    } else if (choosesRandomActions(profile)) {
        selected =
            candidates[
                pickIndex(context.state.actionRandom?.[player]?.() ?? 0, candidates.length)
            ] ?? selected;
    } else if (engine !== "heuristic") {
        const searchCandidates =
            criticality?.level === "quiet" && criticality.decisionUncertainty < 0.75
                ? candidates.slice(0, 1)
                : budget.nodeLimit < 300
                  ? candidates.slice(0, 2)
                  : candidates;
        const targetDepth = allocation?.maxDepth ?? nominalConfig.maxDepth;
        const rootKey = createSearchCacheKey(
            context.state,
            player,
            targetDepth * 1000 + budget.actionsPerTurn,
        );
        for (let depth = 1; depth <= targetDepth; depth++) {
            budget.interrupted = false;
            let iterationSelected: ScoredAction | null = null;
            let iterationScore = Number.NEGATIVE_INFINITY;
            let completed = true;
            const previousBest = selected
                ? actionFingerprint(selected.action)
                : memoryPrincipalVariation(budget, rootKey);
            if (previousBest) {
                budget.memory.principalVariation.set(rootKey, previousBest);
            }
            let alpha = Number.NEGATIVE_INFINITY;
            const ordered = orderSearchCandidates(
                searchCandidates,
                depth,
                rootKey,
                budget.memory,
                budget.optimizations,
                budget.optimizationCounters,
            );
            if (ordered[0] && previousBest === actionFingerprint(ordered[0].action)) {
                budget.optimizationCounters.principalVariationMovesUsed++;
            }
            for (const candidate of ordered) {
                const score = searchAction(
                    decisionContext,
                    player,
                    candidate,
                    depth,
                    budget,
                    alpha,
                    Number.POSITIVE_INFINITY,
                );
                if (budget.interrupted) {
                    completed = false;
                    break;
                }
                if (score > iterationScore) {
                    iterationScore = score;
                    iterationSelected = candidate;
                }
                alpha = Math.max(alpha, score);
            }
            if (completed && iterationSelected) {
                selected = iterationSelected;
                budget.memory.principalVariation.set(
                    rootKey,
                    actionFingerprint(iterationSelected.action),
                );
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
        const baseline = evaluateActionPotential(context.state, context.board, player, counters);
        if (selected === null || selected.score < baseline + 0.001) selected = null;
    }
    const stats = context.state.statistics[player];
    stats.searchDecisions += engine === "heuristic" ? 0 : 1;
    stats.positionsExplored += candidates.length;
    stats.branchesExplored += candidates.length;
    stats.searchNodes += budget.nodes;
    stats.maxSearchDepthReached = Math.max(stats.maxSearchDepthReached, maxDepth);
    stats.transpositionsUsed += budget.transpositions;
    stats.transpositionMisses += budget.transpositionMisses;
    stats.alphaBetaCutoffs += budget.pruned;
    stats.lateMoveReductions += budget.optimizationCounters.lateMoveReductions;
    stats.lateMoveVerifications += budget.optimizationCounters.lateMoveVerifications;
    stats.lateMoveVerificationSuccesses +=
        budget.optimizationCounters.lateMoveVerificationSuccesses;
    stats.equivalentActionsRemoved += budget.optimizationCounters.equivalentActionsRemoved;
    stats.killerMovesUsed += budget.optimizationCounters.killerMovesUsed;
    stats.historyMovesUsed += budget.optimizationCounters.historyMovesUsed;
    stats.principalVariationMovesUsed += budget.optimizationCounters.principalVariationMovesUsed;
    stats.quiescenceNodes += budget.quiescenceNodes;
    stats.maxNodes += budget.maxNodes;
    stats.minNodes += budget.minNodes;
    stats.chanceNodes += budget.chanceNodes;
    stats.chanceOutcomes += budget.chanceOutcomes;
    stats.leafNodes += budget.leafNodes;
    if (context.state.debug) {
        stats.evaluationTimeMs += counters.evaluationTimeMs ?? 0;
        stats.actionGenerationTimeMs += counters.actionGenerationTimeMs ?? 0;
        stats.transitionTimeMs += counters.transitionTimeMs ?? 0;
    }
    const previousDecisions = Math.max(0, stats.searchDecisions - 1);
    stats.averageBranchingFactor =
        (stats.averageBranchingFactor * previousDecisions + candidates.length) /
        Math.max(1, stats.searchDecisions);
    stats.effectiveBranchingFactor =
        (stats.effectiveBranchingFactor * previousDecisions + budget.nodes) /
        Math.max(1, stats.searchDecisions);
    budget.workUnits =
        counters.candidateGenerated +
        counters.candidateScored * 2 +
        counters.statesCloned +
        counters.evaluations;
    stats.searchWorkUnits += budget.workUnits;
    stats.evaluationCacheHits += counters.evaluationCacheHits ?? 0;
    stats.evaluationCacheMisses += counters.evaluationCacheMisses ?? 0;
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
    recordDecision(context, candidates, selected, startedAt, counters, criticality, allocation);
    return selected?.action ?? null;
}
