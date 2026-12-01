import type { AdaptiveSearchAllocation } from "./adaptiveSearch";
import type {
    ScoredAction,
    StrategicBotAction,
    StrategicDecisionContext,
    StrategicPerformanceCounters,
} from "./strategicActions";
import type { StrategicCriticality } from "./strategicCriticality";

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

export function recordDecision(
    context: StrategicDecisionContext,
    candidates: readonly ScoredAction[],
    selected: ScoredAction | null,
    startedAt: number,
    counters: StrategicPerformanceCounters,
    criticality?: StrategicCriticality,
    allocation?: AdaptiveSearchAllocation,
    searchScore?: number,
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
        ...(searchScore === undefined ? {} : { searchScore }),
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
                      quiescenceCalls: counters.quiescenceCalls ?? 0,
                      evaluationTimeMs: counters.evaluationTimeMs ?? 0,
                      actionGenerationTimeMs: counters.actionGenerationTimeMs ?? 0,
                      transitionTimeMs: counters.transitionTimeMs ?? 0,
                      evaluationCacheHits: counters.evaluationCacheHits ?? 0,
                      evaluationCacheMisses: counters.evaluationCacheMisses ?? 0,
                      candidateCategories: counters.candidateCategories ?? {},
                      hashingTimeMs: counters.hashingTimeMs ?? 0,
                      transpositionLookupTimeMs: counters.transpositionLookupTimeMs ?? 0,
                      diversificationTimeMs: counters.diversificationTimeMs ?? 0,
                      lateMoveTimeMs: counters.lateMoveTimeMs ?? 0,
                      ...(counters.lastEvaluationBreakdown
                          ? { evaluationBreakdown: counters.lastEvaluationBreakdown }
                          : {}),
                  },
              }
            : {}),
    });
}

export function recordMetrics(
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
        quiescenceCalls: 0,
        evaluationTimeMs: 0,
        actionGenerationTimeMs: 0,
        transitionTimeMs: 0,
        evaluationCacheHits: 0,
        evaluationCacheMisses: 0,
    };
    current.decisions++;
    current.candidates += candidates.length;
    current.nodes += nodes;
    current.maxDepth = Math.max(current.maxDepth, maxDepth);
    current.pruned += pruned;
    current.changedFromHeuristic += selected.action === candidates[0]?.action ? 0 : 1;
    current.selectedScore += selected.score;
    current.candidateGenerated = (current.candidateGenerated ?? 0) + counters.candidateGenerated;
    current.candidateScored = (current.candidateScored ?? 0) + counters.candidateScored;
    current.statesCloned = (current.statesCloned ?? 0) + counters.statesCloned;
    current.evaluations = (current.evaluations ?? 0) + counters.evaluations;
    current.routeAnalyses = (current.routeAnalyses ?? 0) + (counters.routeAnalyses ?? 0);
    current.cacheHits = (current.cacheHits ?? 0) + (counters.cacheHits ?? 0);
    current.cacheMisses = (current.cacheMisses ?? 0) + (counters.cacheMisses ?? 0);
    current.quiescenceCalls = (current.quiescenceCalls ?? 0) + (counters.quiescenceCalls ?? 0);
    if (context.state.debug) {
        current.evaluationTimeMs =
            (current.evaluationTimeMs ?? 0) + (counters.evaluationTimeMs ?? 0);
        current.actionGenerationTimeMs =
            (current.actionGenerationTimeMs ?? 0) + (counters.actionGenerationTimeMs ?? 0);
        current.transitionTimeMs =
            (current.transitionTimeMs ?? 0) + (counters.transitionTimeMs ?? 0);
    }
    current.evaluationCacheHits =
        (current.evaluationCacheHits ?? 0) + (counters.evaluationCacheHits ?? 0);
    current.evaluationCacheMisses =
        (current.evaluationCacheMisses ?? 0) + (counters.evaluationCacheMisses ?? 0);
    if (context.state.debug) current.decisionTimeMs += performance.now() - startedAt;
    metrics[category] = current;
}
