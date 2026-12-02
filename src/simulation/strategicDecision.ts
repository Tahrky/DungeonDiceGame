import { choosesRandomActions } from "../game/botStrategy";
import { pickIndex } from "../game/random";
import { getRouteAnalysisPerformanceMetrics } from "../game/routeAnalysis";
import type { PlayerId } from "../types/GameTypes";
import { finishPlayerTurn, beginTurn } from "./combat/turnFlow";
import { createSearchCacheKey } from "./combat/searchState";
import { cloneMatchState } from "./matchState";
import { decisionActionIdentity } from "./decisionActionIdentity";
import {
    STRATEGIC_SYMBOLS,
    applyStrategicAction,
    evaluateContextPotential,
    getActionDiversityCategory,
    getDiceOutcomes,
    isImmediateWinningAction,
    orderedCandidates,
    preselectCandidates,
    scorePreselectedCandidates,
    type ScoredAction,
    type StrategicBotAction,
    type StrategicDecisionContext,
    type StrategicPerformanceCounters,
} from "./strategicActions";
import { runMctsSearch } from "./mcts";
import { allocateAdaptiveSearch } from "./adaptiveSearch";
import { assessStrategicCriticality, type StrategicCriticality } from "./strategicCriticality";
import { createDecisionSnapshot, recordDecision, recordMetrics } from "./strategicDecisionTrace";
import { budgetExhausted, type SearchBudget } from "./strategicSearchBudget";
import type { RootSearchStatus } from "./decisionRootSearch";
import {
    buildDecisionPrincipalVariation,
    type PrincipalSearchNode,
} from "./decisionPrincipalVariation";
import { DEFAULT_CANDIDATE_DIVERSIFICATION } from "./strategicTypes";
import { getStrategicContextCacheStats } from "../game/ai";
import type { MctsNoActionReason } from "./types";
import {
    actionFingerprint,
    createSearchOptimizationCounters,
    createSearchOptimizationMemory,
    isTacticalCandidate,
    historyCategory,
    orderSearchCandidates,
    rememberCutoff,
    resolveSearchOptimizations,
    evaluateOpponentResponses,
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
        return searchQuiescence(
            { ...context, state: start },
            rootPlayer,
            budget.quiescenceMaxDepth,
            alpha,
            beta,
            budget,
        );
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
                nextPlayer !== rootPlayer,
            );
        probabilityTotal += probability;
    }
    budget.depth = Math.max(budget.depth, turnsRemaining);
    return probabilityTotal === 0
        ? evaluateContextPotential(context, rootPlayer, context.performance)
        : expected / probabilityTotal;
}
export function searchQuiescence(
    context: StrategicDecisionContext,
    player: PlayerId,
    depth: number,
    alpha: number,
    beta: number,
    budget: SearchBudget,
): number {
    if (context.state.winner !== null) {
        budget.quiescenceLeavesExamined++;
        budget.leafNodes++;
        return context.state.winner === player ? DECISIVE_SCORE : -DECISIVE_SCORE;
    }
    if (
        depth <= 0 ||
        !budget.quiescenceEnabled ||
        budget.quiescenceNodes >= budget.quiescenceNodeLimit ||
        budgetExhausted(budget)
    ) {
        budget.quiescenceLeavesExamined++;
        return evaluateContextPotential(context, player, context.performance);
    }
    budget.quiescenceLeavesExamined++;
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
        return evaluateContextPotential(context, player, context.performance);
    }
    const maximizing = context.state.currentPlayer === player;
    const tactical = quick.filter(isTacticalCandidate);
    if (tactical.length === 0) {
        return evaluateContextPotential(context, player, context.performance);
    }
    budget.quiescenceLeavesEligible++;
    budget.quiescenceSearchesTriggered++;
    const interruptedBefore = budget.quiescenceSearchesInterrupted;
    let value = evaluateContextPotential(context, player, context.performance);
    if (maximizing) alpha = Math.max(alpha, value);
    else beta = Math.min(beta, value);
    const candidates = scorePreselectedCandidates(context, tactical, Math.min(3, tactical.length));
    for (const candidate of candidates) {
        if (budgetExhausted(budget) || budget.quiescenceNodes >= budget.quiescenceNodeLimit) {
            budget.interrupted = true;
            budget.quiescenceSearchesInterrupted++;
            break;
        }
        budget.nodes++;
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
    if (interruptedBefore === budget.quiescenceSearchesInterrupted) {
        budget.quiescenceSearchesCompleted++;
    }
    return value === Number.NEGATIVE_INFINITY || value === Number.POSITIVE_INFINITY
        ? evaluateContextPotential(context, player, context.performance)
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
    firstOpponentAction = false,
): number {
    if (context.state.winner !== null) {
        budget.leafNodes++;
        return context.state.winner === player ? DECISIVE_SCORE : -DECISIVE_SCORE;
    }
    if (turnsRemaining <= 0) {
        return searchQuiescence(context, player, budget.quiescenceMaxDepth, alpha, beta, budget);
    }
    if (budgetExhausted(budget))
        return evaluateContextPotential(context, player, context.performance);
    budget.depth = Math.max(budget.depth, turnsRemaining);
    const hashingStartedAt = globalThis.performance.now();
    const cacheKey = createSearchCacheKey(
        context.state,
        player,
        turnsRemaining * 1000 + actionsRemaining,
    );
    if (context.performance) {
        context.performance.hashingTimeMs =
            (context.performance.hashingTimeMs ?? 0) +
            globalThis.performance.now() -
            hashingStartedAt;
    }
    const originalAlpha = alpha;
    const originalBeta = beta;
    const lookupStartedAt = globalThis.performance.now();
    const cached = budget.optimizations.transpositionTable ? budget.cache.get(cacheKey) : undefined;
    if (context.performance) {
        context.performance.transpositionLookupTimeMs =
            (context.performance.transpositionLookupTimeMs ?? 0) +
            globalThis.performance.now() -
            lookupStartedAt;
    }
    if (cached !== undefined && cached.depth >= turnsRemaining * 1000 + actionsRemaining) {
        budget.transpositions++;
        if (cached.bound === "exact") {
            budget.transpositionExactHits++;
            return cached.value;
        }
        budget.transpositionBoundHits++;
        if (cached.bound === "lower") alpha = Math.max(alpha, cached.value);
        if (cached.bound === "upper") beta = Math.min(beta, cached.value);
        if (beta <= alpha) {
            budget.transpositionCutoffs++;
            return cached.value;
        }
        if (cached.bestAction) {
            budget.transpositionMovesUsed++;
            budget.memory.principalVariation.set(cacheKey, cached.bestAction);
        }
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
    let principalNode: PrincipalSearchNode | undefined;
    const modeledOpponent = !maximizing && budget.optimizations.opponentModel !== "adversarial";
    const opponentResponses: { value: number; prior: number }[] = [];
    for (const [candidateIndex, candidate] of ordered.entries()) {
        if (budgetExhausted(budget)) {
            budget.interrupted = true;
            break;
        }
        budget.nodes++;
        const next = applyStrategicAction(context, context.state, candidate.action);
        if (!next) continue;
        if (budget.optimizations.equivalentActions) {
            const duplicateHashStartedAt = globalThis.performance.now();
            const resultingStateKey = createSearchCacheKey(
                next,
                player,
                turnsRemaining * 1000 + actionsRemaining - 1,
            );
            if (context.performance) {
                context.performance.hashingTimeMs =
                    (context.performance.hashingTimeMs ?? 0) +
                    globalThis.performance.now() -
                    duplicateHashStartedAt;
            }
            if (equivalentStates.has(resultingStateKey)) {
                budget.optimizationCounters.equivalentActionsRemoved++;
                continue;
            }
            equivalentStates.add(resultingStateKey);
        }
        const reductionEligible =
            budget.optimizations.lateMoveReduction &&
            turnsRemaining >= 1 &&
            actionsRemaining > 1 &&
            candidateIndex >= 1 &&
            !isTacticalCandidate(candidate) &&
            actionFingerprint(candidate.action) !== memoryPrincipalVariation(budget, nodeKey);
        if (reductionEligible) budget.optimizationCounters.lateMoveEligible++;
        const canReduce = reductionEligible;
        let evaluated: number;
        let remainingAfter = actionsRemaining - 1;
        if (canReduce) {
            const reductionStartedAt = globalThis.performance.now();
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
            if (!verificationRequired) remainingAfter = 0;
            if (verificationRequired) {
                const reducedValue = evaluated;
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
                if (Math.abs(evaluated - reducedValue) > 1e-9) {
                    budget.optimizationCounters.lateMoveVerificationChanges++;
                }
            }
            if (context.performance) {
                context.performance.lateMoveTimeMs =
                    (context.performance.lateMoveTimeMs ?? 0) +
                    globalThis.performance.now() -
                    reductionStartedAt;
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
        if (firstOpponentAction && context.searchRootAction && !budget.interrupted) {
            context.onOpponentSearchAction?.(
                context.searchRootAction,
                context,
                candidate.action,
                evaluated,
            );
        }
        if (maximizing) {
            if (evaluated > value) {
                value = evaluated;
                bestAction = actionFingerprint(candidate.action);
                if (budget.principalNodes)
                    principalNode = { action: candidate.action, remainingActions: remainingAfter };
            }
            alpha = Math.max(alpha, value);
        } else {
            if (modeledOpponent) {
                opponentResponses.push({ value: evaluated, prior: candidate.score });
            }
            if (evaluated < value) {
                value = evaluated;
                bestAction = actionFingerprint(candidate.action);
            }
            if (!modeledOpponent) beta = Math.min(beta, value);
        }
        if (!modeledOpponent && beta <= alpha) {
            budget.pruned++;
            const fingerprint = actionFingerprint(candidate.action);
            if (budget.memory.killers.get(turnsRemaining)?.includes(fingerprint)) {
                budget.optimizationCounters.killerMoveCutoffs++;
            }
            if ((budget.memory.history.get(historyCategory(candidate.action)) ?? 0) > 0) {
                budget.optimizationCounters.historyMoveCutoffs++;
            }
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
        if (modeledOpponent) {
            opponentResponses.push({ value: endTurnValue, prior: 0 });
        } else {
            if (
                budget.principalNodes &&
                maximizing &&
                (maximizing ? endTurnValue > value : endTurnValue < value)
            )
                principalNode = { action: null, remainingActions: 0 };
            value = maximizing ? Math.max(value, endTurnValue) : Math.min(value, endTurnValue);
        }
    }
    if (modeledOpponent && opponentResponses.length > 0) {
        value = evaluateOpponentResponses(opponentResponses, budget.optimizations.opponentModel);
    }
    if (!budget.interrupted) {
        if (
            principalNode &&
            budget.principalNodes &&
            (budget.principalNodes.size < 4096 || budget.principalNodes.has(nodeKey))
        )
            budget.principalNodes.set(nodeKey, principalNode);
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
        {
            ...context,
            state: next,
            ...(context.onOpponentSearchAction ? { searchRootAction: candidate.action } : {}),
        },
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

function chooseAntiStagnationAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    candidates: readonly ScoredAction[],
    criticality?: StrategicCriticality,
): ScoredAction | undefined {
    const options = context.state.antiStagnation?.[player];
    const stats = context.state.statistics[player];
    if (
        !options?.enabled ||
        stats.turnsSinceLastAttack < options.threshold ||
        candidates.length === 0
    ) {
        return undefined;
    }

    stats.antiStagnationTriggers++;
    const baseline = evaluateContextPotential(context, player);
    const safeCandidates = candidates.filter(({ score }) => score >= baseline - options.intensity);
    const selectBest = (actions: readonly ScoredAction[]) =>
        [...actions].sort((first, second) => second.score - first.score)[0];

    if (criticality?.level === "critical") {
        const defense = selectBest(
            candidates.filter(
                ({ action }) => getActionDiversityCategory(action, context, player) === "defense",
            ),
        );
        if (defense) return defense;
    }

    const favorableAttack = selectBest(
        safeCandidates.filter(
            ({ action }) => action.type === "attack" && action.choice.score > 0,
        ),
    );
    if (favorableAttack) return favorableAttack;

    const advances = candidates.filter(
        ({ action, score }) =>
            action.type === "move" &&
            action.movement.routeProgress > 0 &&
            score >= baseline - options.intensity,
    );
    const bestAdvance = [...advances].sort(
        (first, second) => {
            const firstProgress =
                first.action.type === "move" ? first.action.movement.routeProgress : 0;
            const secondProgress =
                second.action.type === "move" ? second.action.movement.routeProgress : 0;
            return secondProgress - firstProgress || second.score - first.score;
        },
    )[0];
    if (bestAdvance) {
        stats.progressionActionsSelected++;
        return bestAdvance;
    }

    if (
        candidates.some(
            ({ action }) => action.type === "move" && action.movement.routeProgress > 0,
        )
    ) {
        stats.progressionActionsRejected++;
    } else {
        stats.turnsWithoutProgressAvailable++;
    }
    return undefined;
}

export function chooseStrategicAction(
    context: StrategicDecisionContext,
    player: PlayerId,
    options?: { ignoreTimeLimit?: boolean },
): StrategicBotAction | null {
    const traceSnapshot =
        context.state.decisionTraceLevel === "full" ? createDecisionSnapshot(context) : undefined;
    const startedAt = performance.now();
    const contextCacheBefore = getStrategicContextCacheStats();
    const routeMetricsBefore = context.state.debug ? getRouteAnalysisPerformanceMetrics() : null;
    const profile = context.state.profiles[player];
    const configuredEngine = context.state.engines?.[player] ?? "heuristic";
    const engine =
        profile === "greedy" && configuredEngine !== "mcts" ? "heuristic" : configuredEngine;
    const nominalConfig = context.state.expectiminimaxConfig ?? {
        maxDepth: 2,
        branchWidth: 5,
        nodeBudget: 250,
    };
    const searchOptimizations = resolveSearchOptimizations(context.state.searchOptimizations);
    const counters: StrategicPerformanceCounters = {
        candidateGenerated: 0,
        candidateScored: 0,
        statesCloned: 0,
        evaluations: 0,
        ...(searchOptimizations.evaluationCache ? { evaluationCache: new Map() } : {}),
    };
    const budget: SearchBudget = {
        nodeLimit: nominalConfig.nodeBudget,
        nodes: 0,
        depth: 0,
        pruned: 0,
        transpositions: 0,
        cache: new Map(),
        deadline:
            options?.ignoreTimeLimit || context.state.strategicTimeBudgetMs === undefined
                ? Number.POSITIVE_INFINITY
                : startedAt + context.state.strategicTimeBudgetMs,
        interrupted: false,
        ...(context.state.decisionTraces &&
        (context.state.decisionTraceLevel === "detailed" ||
            context.state.decisionTraceLevel === "full")
            ? { principalNodes: new Map<string, PrincipalSearchNode>() }
            : {}),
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
    const decisionContext: StrategicDecisionContext = {
        ...context,
        performance: counters,
        diversifyCandidates: searchOptimizations.candidateDiversification || engine !== "minimax",
        diversificationOptions: {
            ...DEFAULT_CANDIDATE_DIVERSIFICATION,
            ...context.state.candidateDiversification,
            enabled:
                (searchOptimizations.candidateDiversification || engine !== "minimax") &&
                context.state.candidateDiversification?.enabled !== false,
        },
        shouldStop: () => budgetExhausted(budget),
    };
    let criticality: StrategicCriticality | undefined;
    let allocation: ReturnType<typeof allocateAdaptiveSearch> | undefined;
    let mctsResult: ReturnType<typeof runMctsSearch> | undefined;
    let candidates = engine === "heuristic" ? orderedCandidates(decisionContext, player, 48) : [];
    if (engine === "mcts") {
        const maxIterations = context.state.mctsMaxIterations ?? 100;
        const timeBudget = context.state.mctsTimeBudgetMs ?? context.state.strategicTimeBudgetMs;
        mctsResult = runMctsSearch({ ...decisionContext, shouldStop: undefined }, player, {
            maxIterations,
            ...(options?.ignoreTimeLimit || timeBudget === undefined
                ? {}
                : { timeBudgetMs: timeBudget }),
            maxTreeNodes: context.state.mctsMaxTreeNodes ?? 2500,
            explorationConstant: context.state.mctsExplorationConstant ?? 0.7,
            selectionPolicy: context.state.mctsSelectionPolicy ?? "uct",
            cPuct: context.state.mctsCPuct ?? 1,
            useHeuristicPriors: context.state.mctsUseHeuristicPriors ?? true,
            rolloutPolicy: context.state.mctsRolloutPolicy ?? "heuristic",
            rolloutMaxTurns: context.state.mctsRolloutMaxTurns ?? 2,
            rolloutMaxActions: context.state.mctsRolloutMaxActions ?? 48,
            rolloutTemperature: context.state.mctsRolloutTemperature ?? 1,
            rewardMode: context.state.mctsRewardMode ?? "heuristic",
            rewardScale: context.state.mctsRewardScale ?? 500,
            epsilon: context.state.mctsRolloutEpsilon ?? 0.1,
            progressiveWideningEnabled: context.state.progressiveWideningEnabled ?? true,
            progressiveWideningK: context.state.progressiveWideningK ?? 1.5,
            progressiveWideningInitialWidth: context.state.progressiveWideningInitialWidth ?? 2,
            progressiveWideningAlpha: context.state.progressiveWideningAlpha ?? 0.5,
        });
        const rankedRootActions = [...mctsResult.rootActions].sort(
            (first, second) =>
                second.visits - first.visits ||
                second.value - first.value ||
                decisionActionIdentity(first.action).localeCompare(
                    decisionActionIdentity(second.action),
                ),
        );
        const tracedRootActions = rankedRootActions.slice(0, MAX_DYNAMIC_CANDIDATES);
        const protectedWin = mctsResult.rootActions.find(({ action }) =>
            isImmediateWinningAction(decisionContext, player, action),
        );
        if (
            protectedWin &&
            !tracedRootActions.some(
                ({ action }) =>
                    decisionActionIdentity(action) === decisionActionIdentity(protectedWin.action),
            )
        ) {
            tracedRootActions[tracedRootActions.length - 1] = {
                ...protectedWin,
                value: 1,
            };
        }
        if (
            !protectedWin &&
            mctsResult.action &&
            !tracedRootActions.some(
                ({ action }) =>
                    decisionActionIdentity(action) === decisionActionIdentity(mctsResult!.action),
            )
        ) {
            const selectedRoot = rankedRootActions.find(
                ({ action }) =>
                    decisionActionIdentity(action) === decisionActionIdentity(mctsResult!.action),
            );
            if (selectedRoot) tracedRootActions[tracedRootActions.length - 1] = selectedRoot;
        }
        candidates = tracedRootActions.map(({ action, value, visits, prior }) => ({
            action,
            score: value,
            mctsVisits: visits,
            ...(prior === undefined ? {} : { mctsPrior: prior }),
        }));
        budget.nodes = mctsResult.nodes;
        budget.depth = mctsResult.depth;
        budget.maxNodes = mctsResult.decisionNodes;
        budget.chanceNodes = mctsResult.chanceNodes;
        budget.leafNodes = mctsResult.rollouts;
        counters.candidateGenerated = mctsResult.rootActions.length;
    } else if (engine !== "heuristic") {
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
        if (options?.ignoreTimeLimit) delete allocation.timeBudgetMs;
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
    if (candidates.length === 0 && engine !== "mcts") return null;
    counters.candidateCategories = Object.fromEntries(
        candidates.map((candidate) => [
            getActionDiversityCategory(candidate.action, decisionContext, player),
            0,
        ]),
    );
    for (const candidate of candidates) {
        const category = getActionDiversityCategory(candidate.action, decisionContext, player);
        counters.candidateCategories[category] = (counters.candidateCategories[category] ?? 0) + 1;
    }
    const categoryStats = context.state.statistics[player];
    categoryStats.candidateCategoryCounts ??= {};
    for (const [category, count] of Object.entries(counters.candidateCategories)) {
        categoryStats.candidateCategoryCounts[category] =
            (categoryStats.candidateCategoryCounts[category] ?? 0) + count;
    }

    let selected: ScoredAction | null = candidates[0] ?? null;
    let selectedSearchScore: number | undefined;
    const rootSearchScores = new Map<string, number>();
    for (const { action, value } of mctsResult?.rootActions ?? []) {
        rootSearchScores.set(JSON.stringify(action), value);
    }
    const rootSearchStatuses = context.state.decisionTraces
        ? new Map<StrategicBotAction, RootSearchStatus>(
              candidates.map(({ action }) => [action, "notRun"]),
          )
        : undefined;
    let maxDepth = 0;
    const immediateWin =
        engine === "mcts" || criticality?.immediateWinAvailable
            ? candidates.find(({ action }) =>
                  isImmediateWinningAction(decisionContext, player, action),
              )
            : undefined;
    const antiStagnationAction = immediateWin
        ? undefined
        : chooseAntiStagnationAction(context, player, candidates, criticality);
    if (immediateWin) {
        selected = immediateWin;
    } else if (antiStagnationAction) {
        selected = antiStagnationAction;
    } else if (engine !== "mcts" && choosesRandomActions(profile)) {
        selected =
            candidates[
                pickIndex(context.state.actionRandom?.[player]?.() ?? 0, candidates.length)
            ] ?? selected;
    } else if (engine === "mcts") {
        selected =
            candidates.find(
                ({ action }) =>
                    decisionActionIdentity(action) ===
                    (mctsResult?.action ? decisionActionIdentity(mctsResult.action) : ""),
            ) ?? selected;
        selectedSearchScore = selected?.score;
    } else if (engine !== "heuristic") {
        const quietRootLimit =
            criticality?.level === "quiet" && criticality.decisionUncertainty < 0.75;
        const searchCandidates = quietRootLimit
            ? candidates.slice(0, 1)
            : budget.nodeLimit < 300
              ? candidates.slice(0, 2)
              : candidates;
        if (rootSearchStatuses) {
            const included = new Set(searchCandidates);
            for (const candidate of candidates) {
                rootSearchStatuses.set(
                    candidate.action,
                    included.has(candidate)
                        ? "unreached"
                        : quietRootLimit
                          ? "excludedQuiet"
                          : "excludedBudget",
                );
            }
        }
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
            const iterationScores = new Map<string, number>();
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
                const previouslyCompleted =
                    rootSearchStatuses?.get(candidate.action) === "completedIteration";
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
                    if (!previouslyCompleted)
                        rootSearchStatuses?.set(candidate.action, "interrupted");
                    completed = false;
                    break;
                }
                if (!previouslyCompleted)
                    rootSearchStatuses?.set(candidate.action, "partialIteration");
                iterationScores.set(JSON.stringify(candidate.action), score);
                if (score > iterationScore) {
                    iterationScore = score;
                    iterationSelected = candidate;
                }
                alpha = Math.max(alpha, score);
            }
            if (completed && iterationSelected) {
                for (const candidate of ordered)
                    rootSearchStatuses?.set(candidate.action, "completedIteration");
                selected = iterationSelected;
                selectedSearchScore = iterationScore;
                rootSearchScores.clear();
                for (const [action, score] of iterationScores) {
                    rootSearchScores.set(action, score);
                }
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

    const stats = context.state.statistics[player];
    if (mctsResult) {
        stats.mctsDecisions = (stats.mctsDecisions ?? 0) + 1;
        stats.mctsIterations = (stats.mctsIterations ?? 0) + mctsResult.iterations;
        stats.mctsIterationBudget = (stats.mctsIterationBudget ?? 0) + mctsResult.iterationBudget;
        stats.mctsElapsedMs = (stats.mctsElapsedMs ?? 0) + mctsResult.elapsedMs;
        stats.mctsTimeBudgetMs = (stats.mctsTimeBudgetMs ?? 0) + (mctsResult.timeBudgetMs ?? 0);
        stats.mctsDecisionNodes = (stats.mctsDecisionNodes ?? 0) + mctsResult.decisionNodes;
        stats.mctsChanceNodes = (stats.mctsChanceNodes ?? 0) + mctsResult.chanceNodes;
        stats.mctsRollouts = (stats.mctsRollouts ?? 0) + mctsResult.rollouts;
        stats.mctsRolloutsInterrupted =
            (stats.mctsRolloutsInterrupted ?? 0) + mctsResult.interruptedRollouts;
        stats.mctsRolloutsDiscarded =
            (stats.mctsRolloutsDiscarded ?? 0) + mctsResult.discardedRollouts;
        stats.mctsRolloutActions = (stats.mctsRolloutActions ?? 0) + mctsResult.rolloutActions;
        stats.mctsRolloutTurns = (stats.mctsRolloutTurns ?? 0) + mctsResult.rolloutTurns;
        stats.mctsDepthReached = Math.max(stats.mctsDepthReached ?? 0, mctsResult.depth);
        stats.mctsRootActionCount = (stats.mctsRootActionCount ?? 0) + mctsResult.rootActionCount;
        stats.mctsRootActionsVisited =
            (stats.mctsRootActionsVisited ?? 0) + mctsResult.rootActionsVisited;
        stats.mctsRootActionsRepeated =
            (stats.mctsRootActionsRepeated ?? 0) + mctsResult.rootActionsRepeated;
        stats.mctsRootActionsUnvisited =
            (stats.mctsRootActionsUnvisited ?? 0) + mctsResult.rootActionsUnvisited;
        stats.mctsPuctSelections = (stats.mctsPuctSelections ?? 0) + mctsResult.puctSelections;
        stats.mctsPriorEntropy = (stats.mctsPriorEntropy ?? 0) + mctsResult.priorEntropy;
        const diagnostics = mctsResult.diagnostics;
        stats.mctsRootLegalActions =
            (stats.mctsRootLegalActions ?? 0) + diagnostics.rootLegalActionCount;
        stats.mctsRootExpandedActions =
            (stats.mctsRootExpandedActions ?? 0) + diagnostics.rootExpandedActionCount;
        stats.mctsRolloutCandidates =
            (stats.mctsRolloutCandidates ?? 0) + diagnostics.rolloutCandidateActionCount;
        stats.mctsRolloutNoActions =
            (stats.mctsRolloutNoActions ?? 0) + diagnostics.rolloutNoActionCount;
        stats.mctsNoLegalActions = (stats.mctsNoLegalActions ?? 0) + diagnostics.noLegalActionCount;
        stats.mctsPlayerMismatches =
            (stats.mctsPlayerMismatches ?? 0) + diagnostics.playerMismatchCount;
        stats.mctsInvalidActions = (stats.mctsInvalidActions ?? 0) + diagnostics.invalidActionCount;
        stats.mctsSearchInterruptedBeforeFirstExpansion =
            (stats.mctsSearchInterruptedBeforeFirstExpansion ?? 0) +
            diagnostics.searchInterruptedBeforeFirstExpansion;
        stats.mctsFallbackActions =
            (stats.mctsFallbackActions ?? 0) + diagnostics.fallbackActionCount;
        stats.mctsForcedPasses = (stats.mctsForcedPasses ?? 0) + diagnostics.forcedPassCount;
        stats.mctsTreeForcedTurnTransitions =
            (stats.mctsTreeForcedTurnTransitions ?? 0) + diagnostics.treeForcedTurnTransitionCount;
        stats.mctsRolloutForcedTurnTransitions =
            (stats.mctsRolloutForcedTurnTransitions ?? 0) +
            diagnostics.rolloutForcedTurnTransitionCount;
        stats.mctsPriorMatchedActions =
            (stats.mctsPriorMatchedActions ?? 0) + diagnostics.priorMatchedActionCount;
        stats.mctsPriorMissingMatches =
            (stats.mctsPriorMissingMatches ?? 0) + diagnostics.priorMissingMatchCount;
        stats.mctsNoActionReasons ??= {};
        for (const [reason, count] of Object.entries(diagnostics.noActionReasons) as [
            MctsNoActionReason,
            number,
        ][]) {
            stats.mctsNoActionReasons[reason] = (stats.mctsNoActionReasons[reason] ?? 0) + count;
        }
    }
    const contextCacheAfter = getStrategicContextCacheStats();
    counters.contextCacheRequests = contextCacheAfter.requests - contextCacheBefore.requests;
    counters.contextCacheHits = contextCacheAfter.hits - contextCacheBefore.hits;
    counters.contextCacheMisses = contextCacheAfter.misses - contextCacheBefore.misses;
    counters.contextCacheCollisions = contextCacheAfter.collisions - contextCacheBefore.collisions;
    counters.contextKeyTimeMs = contextCacheAfter.keyTimeMs - contextCacheBefore.keyTimeMs;
    counters.contextLookupTimeMs = contextCacheAfter.lookupTimeMs - contextCacheBefore.lookupTimeMs;
    counters.contextCalculationTimeMs =
        contextCacheAfter.calculationTimeMs - contextCacheBefore.calculationTimeMs;
    counters.contextCalculationTimeSavedMs =
        contextCacheAfter.calculationTimeSavedMs - contextCacheBefore.calculationTimeSavedMs;
    if (engine === "heuristic") {
        const baseline = evaluateContextPotential(context, player, counters);
        if (selected === null || selected.score < baseline + 0.001) selected = null;
    } else if (selected) {
        const heuristic = candidates[0];
        const comparison = (stats.engineDecisionComparisons ??= {
            identicalToHeuristic: 0,
            differentFromHeuristic: 0,
            transitions: {},
            immediateWinsMissed: 0,
        });
        if (
            heuristic &&
            actionFingerprint(selected.action) === actionFingerprint(heuristic.action)
        ) {
            comparison.identicalToHeuristic++;
        } else if (heuristic) {
            comparison.differentFromHeuristic++;
            const transition = `${heuristic.action.type}->${selected.action.type}`;
            comparison.transitions[transition] = (comparison.transitions[transition] ?? 0) + 1;
            const immediateWinAvailable = candidates.some(
                ({ action }) =>
                    action.type === "attack" &&
                    action.choice.features.baseDamage > 0 &&
                    action.choice.features.baseDamage >= context.state.health[player === 1 ? 2 : 1],
            );
            if (
                immediateWinAvailable &&
                !(
                    selected.action.type === "attack" &&
                    selected.action.choice.features.baseDamage >=
                        context.state.health[player === 1 ? 2 : 1]
                )
            ) {
                comparison.immediateWinsMissed++;
            }
        }
    }
    stats.searchDecisions += engine === "heuristic" ? 0 : 1;
    stats.positionsExplored += candidates.length;
    stats.branchesExplored += candidates.length;
    stats.searchNodes += budget.nodes;
    stats.maxSearchDepthReached = Math.max(stats.maxSearchDepthReached, maxDepth);
    stats.transpositionsUsed += budget.transpositions;
    stats.transpositionMisses += budget.transpositionMisses;
    stats.transpositionExactHits += budget.transpositionExactHits;
    stats.transpositionBoundHits += budget.transpositionBoundHits;
    stats.transpositionCutoffs += budget.transpositionCutoffs;
    stats.transpositionMovesUsed += budget.transpositionMovesUsed;
    stats.alphaBetaCutoffs += budget.pruned;
    stats.lateMoveReductions += budget.optimizationCounters.lateMoveReductions;
    stats.lateMoveEligible += budget.optimizationCounters.lateMoveEligible;
    stats.lateMoveVerifications += budget.optimizationCounters.lateMoveVerifications;
    stats.lateMoveVerificationSuccesses +=
        budget.optimizationCounters.lateMoveVerificationSuccesses;
    stats.lateMoveVerificationChanges += budget.optimizationCounters.lateMoveVerificationChanges;
    stats.equivalentActionsRemoved += budget.optimizationCounters.equivalentActionsRemoved;
    stats.killerMovesUsed += budget.optimizationCounters.killerMovesUsed;
    stats.killerMoveCutoffs += budget.optimizationCounters.killerMoveCutoffs;
    stats.historyMovesUsed += budget.optimizationCounters.historyMovesUsed;
    stats.historyMoveCutoffs += budget.optimizationCounters.historyMoveCutoffs;
    stats.principalVariationMovesUsed += budget.optimizationCounters.principalVariationMovesUsed;
    stats.quiescenceNodes += budget.quiescenceNodes;
    stats.quiescenceLeavesExamined += budget.quiescenceLeavesExamined;
    stats.quiescenceLeavesEligible += budget.quiescenceLeavesEligible;
    stats.quiescenceSearchesTriggered += budget.quiescenceSearchesTriggered;
    stats.quiescenceSearchesCompleted += budget.quiescenceSearchesCompleted;
    stats.quiescenceSearchesInterrupted += budget.quiescenceSearchesInterrupted;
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
    stats.contextCacheRequests += counters.contextCacheRequests ?? 0;
    stats.contextCacheHits += counters.contextCacheHits ?? 0;
    stats.contextCacheMisses += counters.contextCacheMisses ?? 0;
    stats.contextCacheCollisions += counters.contextCacheCollisions ?? 0;
    if (context.state.debug) {
        stats.contextKeyTimeMs += counters.contextKeyTimeMs ?? 0;
        stats.contextLookupTimeMs += counters.contextLookupTimeMs ?? 0;
        stats.contextCalculationTimeMs += counters.contextCalculationTimeMs ?? 0;
        stats.contextCalculationTimeSavedMs += counters.contextCalculationTimeSavedMs ?? 0;
    }
    stats.evaluationCacheHits += counters.evaluationCacheHits ?? 0;
    stats.evaluationCacheMisses += counters.evaluationCacheMisses ?? 0;
    if (context.state.debug) {
        stats.hashingTimeMs += counters.hashingTimeMs ?? 0;
        stats.transpositionLookupTimeMs += counters.transpositionLookupTimeMs ?? 0;
        stats.diversificationTimeMs += counters.diversificationTimeMs ?? 0;
        stats.lateMoveTimeMs += counters.lateMoveTimeMs ?? 0;
    }
    if (engine !== "heuristic" && engine !== "mcts") {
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
        selectedSearchScore,
        rootSearchScores,
        traceSnapshot,
        {
            depthReached: maxDepth,
            nodes: budget.nodes,
            workUnits: budget.workUnits,
            pruned: budget.pruned,
            nodeBudget: budget.nodeLimit,
            nominalNodeBudget: nominalConfig.nodeBudget,
            workBudget: budget.workLimit,
            interrupted: budget.interrupted,
            ...(budget.limitReason === undefined ? {} : { limitReason: budget.limitReason }),
            ...(context.state.decisionTraceLevel === "detailed" ||
            context.state.decisionTraceLevel === "full"
                ? {
                      workBreakdown: {
                          candidateGenerated: counters.candidateGenerated,
                          candidateScored: counters.candidateScored,
                          statesCloned: counters.statesCloned,
                          evaluations: counters.evaluations,
                      },
                  }
                : {}),
            ...(mctsResult
                ? {
                      mctsIterations: mctsResult.iterations,
                      mctsIterationBudget: mctsResult.iterationBudget,
                      mctsRollouts: mctsResult.rollouts,
                      mctsRolloutsInterrupted: mctsResult.interruptedRollouts,
                      mctsRolloutsDiscarded: mctsResult.discardedRollouts,
                      mctsDecisionNodes: mctsResult.decisionNodes,
                      mctsChanceNodes: mctsResult.chanceNodes,
                      mctsElapsedMs: mctsResult.elapsedMs,
                      mctsTimeBudgetMs: mctsResult.timeBudgetMs,
                      mctsRootActionCount: mctsResult.rootActionCount,
                      mctsRootActionsVisited: mctsResult.rootActionsVisited,
                      mctsRootActionsRepeated: mctsResult.rootActionsRepeated,
                      mctsRootActionsUnvisited: mctsResult.rootActionsUnvisited,
                      mctsPuctSelections: mctsResult.puctSelections,
                      mctsPriorEntropy: mctsResult.priorEntropy,
                      mctsRolloutMeanActions:
                          mctsResult.rollouts > 0
                              ? mctsResult.rolloutActions / mctsResult.rollouts
                              : 0,
                      mctsRolloutMeanTurns:
                          mctsResult.rollouts > 0
                              ? mctsResult.rolloutTurns / mctsResult.rollouts
                              : 0,
                      mctsStopReason: mctsResult.stopReason,
                      mctsDiagnostics: mctsResult.diagnostics,
                  }
                : {}),
        },
        rootSearchStatuses,
    );
    if (selected && selectedSearchScore !== undefined && budget.principalNodes) {
        const trace = context.state.decisionTraces?.at(-1);
        if (trace)
            trace.principalVariation = buildDecisionPrincipalVariation(
                decisionContext,
                player,
                selected.action,
                maxDepth,
                budget.actionsPerTurn,
                budget.principalNodes,
            );
    }
    return selected?.action ?? null;
}
