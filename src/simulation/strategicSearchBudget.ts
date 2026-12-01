import type { StrategicPerformanceCounters } from "./strategicTypes";
import type { PrincipalSearchNode } from "./decisionPrincipalVariation";
import type {
    SearchOptimizationCounters,
    SearchOptimizationMemory,
    SearchOptimizationOptions,
} from "./searchOptimizations";

export interface TranspositionEntry {
    value: number;
    bound: "exact" | "lower" | "upper";
    depth: number;
    bestAction?: string;
}

export interface SearchBudget {
    nodeLimit: number;
    nodes: number;
    depth: number;
    pruned: number;
    transpositions: number;
    cache: Map<string, TranspositionEntry>;
    deadline: number;
    interrupted: boolean;
    limitReason?: "nodes" | "work" | "time";
    principalNodes?: Map<string, PrincipalSearchNode>;
    performance: StrategicPerformanceCounters;
    branchWidth: number;
    actionsPerTurn: number;
    quiescenceNodes: number;
    quiescenceNodeLimit: number;
    quiescenceEnabled: boolean;
    quiescenceMaxDepth: number;
    workLimit: number;
    optimizations: SearchOptimizationOptions;
    memory: SearchOptimizationMemory;
    optimizationCounters: SearchOptimizationCounters;
    transpositionMisses: number;
    transpositionExactHits: number;
    transpositionBoundHits: number;
    transpositionCutoffs: number;
    transpositionMovesUsed: number;
    maxNodes: number;
    minNodes: number;
    chanceNodes: number;
    chanceOutcomes: number;
    leafNodes: number;
    workUnits: number;
    quiescenceLeavesExamined: number;
    quiescenceLeavesEligible: number;
    quiescenceSearchesTriggered: number;
    quiescenceSearchesCompleted: number;
    quiescenceSearchesInterrupted: number;
}

export function budgetExhausted(
    budget: Pick<
        SearchBudget,
        "nodes" | "nodeLimit" | "performance" | "workLimit" | "deadline" | "limitReason"
    >,
): boolean {
    const work =
        budget.performance.candidateGenerated +
        budget.performance.candidateScored * 2 +
        budget.performance.statesCloned +
        budget.performance.evaluations;
    if (budget.nodes >= budget.nodeLimit) {
        budget.limitReason ??= "nodes";
        return true;
    }
    if (work >= budget.workLimit) {
        budget.limitReason ??= "work";
        return true;
    }
    if (performance.now() >= budget.deadline) {
        budget.limitReason ??= "time";
        return true;
    }
    return false;
}
