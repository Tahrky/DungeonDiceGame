import type { StrategicPerformanceCounters } from "./strategicTypes";

export interface TranspositionEntry {
    value: number;
    bound: "exact" | "lower" | "upper";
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
