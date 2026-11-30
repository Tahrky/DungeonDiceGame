export interface ExpectiminimaxConfig {
    maxDepth: number;
    branchWidth: number;
    nodeBudget: number;
}

export interface ChanceOutcome<T> {
    outcome: T;
    probability: number;
}

export interface SearchContext {
    nodes: number;
    budgetReached: boolean;
    transpositions: number;
}

export function maxValue<T>(branches: readonly T[], evaluate: (branch: T) => number): number {
    if (branches.length === 0) return Number.NEGATIVE_INFINITY;
    let best = Number.NEGATIVE_INFINITY;
    for (const branch of branches) best = Math.max(best, evaluate(branch));
    return best;
}

export function minValue<T>(branches: readonly T[], evaluate: (branch: T) => number): number {
    if (branches.length === 0) return Number.POSITIVE_INFINITY;
    let best = Number.POSITIVE_INFINITY;
    for (const branch of branches) best = Math.min(best, evaluate(branch));
    return best;
}

export function chanceValue<T>(
    outcomes: readonly ChanceOutcome<T>[],
    evaluate: (outcome: T) => number,
): number {
    let totalProbability = 0;
    let result = 0;
    for (const { outcome, probability } of outcomes) {
        if (!Number.isFinite(probability) || probability < 0) {
            throw new RangeError("Les probabilités CHANCE doivent être finies et positives.");
        }
        if (probability <= 0) continue;
        totalProbability += probability;
        result += probability * evaluate(outcome);
    }
    if (totalProbability === 0) return 0;
    if (Math.abs(totalProbability - 1) > 1e-9) {
        throw new RangeError("La distribution CHANCE doit totaliser exactement 1.");
    }
    return result;
}

export function alphaBetaValue<T>(
    node: T,
    depth: number,
    maximizing: boolean,
    children: (node: T) => readonly T[],
    evaluate: (node: T) => number,
    alpha = Number.NEGATIVE_INFINITY,
    beta = Number.POSITIVE_INFINITY,
): number {
    const successors = children(node);
    if (depth <= 0 || successors.length === 0) return evaluate(node);
    if (maximizing) {
        let value = Number.NEGATIVE_INFINITY;
        for (const child of successors) {
            value = Math.max(
                value,
                alphaBetaValue(child, depth - 1, false, children, evaluate, alpha, beta),
            );
            alpha = Math.max(alpha, value);
            if (beta <= alpha) break;
        }
        return value;
    }
    let value = Number.POSITIVE_INFINITY;
    for (const child of successors) {
        value = Math.min(
            value,
            alphaBetaValue(child, depth - 1, true, children, evaluate, alpha, beta),
        );
        beta = Math.min(beta, value);
        if (beta <= alpha) break;
    }
    return value;
}

export function shouldStopSearch(context: SearchContext, config: ExpectiminimaxConfig): boolean {
    if (context.nodes >= config.nodeBudget) {
        context.budgetReached = true;
        return true;
    }
    return false;
}
