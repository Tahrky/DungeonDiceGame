import type { StrategicPerformanceCounters } from "./strategicTypes";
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

export function budgetExhausted(budget: SearchBudget): boolean {
    const work =
        budget.performance.candidateGenerated +
        budget.performance.candidateScored * 2 +
        budget.performance.statesCloned +
        budget.performance.evaluations;
    return (
        budget.nodes >= budget.nodeLimit ||
        work >= budget.workLimit ||
        performance.now() >= budget.deadline
    );
}
