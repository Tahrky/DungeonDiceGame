import type { StrategicBotAction, ScoredAction } from "./strategicTypes";

export interface SearchOptimizationOptions {
    moveOrdering: boolean;
    principalVariation: boolean;
    killerMoves: boolean;
    historyHeuristic: boolean;
    transpositionTable: boolean;
    evaluationCache: boolean;
    lateMoveReduction: boolean;
    equivalentActions: boolean;
    candidateDiversification: boolean;
    opponentModel: "adversarial" | "probabilistic" | "robust";
}

export const DEFAULT_SEARCH_OPTIMIZATIONS: Readonly<SearchOptimizationOptions> = {
    moveOrdering: true,
    principalVariation: true,
    killerMoves: true,
    historyHeuristic: true,
    transpositionTable: true,
    evaluationCache: true,
    lateMoveReduction: true,
    equivalentActions: true,
    candidateDiversification: false,
    opponentModel: "adversarial",
};

export type SearchOptimizationMode =
    | "reference"
    | "phase1"
    | "ordering"
    | "transposition"
    | "ordering-transposition"
    | "diversification"
    | "diversification-quiescence"
    | "diversification-lmr"
    | "diversification-killer-history"
    | "diversification-all"
    | "all"
    | "all-quiescence";

export const SEARCH_OPTIMIZATION_MODES: readonly SearchOptimizationMode[] = [
    "reference",
    "phase1",
    "ordering",
    "transposition",
    "ordering-transposition",
    "diversification",
    "diversification-quiescence",
    "diversification-lmr",
    "diversification-killer-history",
    "diversification-all",
    "all",
    "all-quiescence",
];

export function getSearchOptimizationMode(mode: SearchOptimizationMode): SearchOptimizationOptions {
    const disabled: SearchOptimizationOptions = {
        moveOrdering: false,
        principalVariation: false,
        killerMoves: false,
        historyHeuristic: false,
        transpositionTable: false,
        evaluationCache: false,
        lateMoveReduction: false,
        equivalentActions: false,
        candidateDiversification: false,
        opponentModel: "adversarial",
    };
    switch (mode) {
        case "ordering":
            return { ...disabled, moveOrdering: true, principalVariation: true };
        case "transposition":
            return { ...disabled, transpositionTable: true };
        case "ordering-transposition":
            return {
                ...disabled,
                moveOrdering: true,
                principalVariation: true,
                transpositionTable: true,
            };
        case "all":
        case "all-quiescence":
            return { ...DEFAULT_SEARCH_OPTIMIZATIONS };
        case "phase1":
            return { ...DEFAULT_SEARCH_OPTIMIZATIONS, candidateDiversification: false };
        case "diversification":
            return {
                ...disabled,
                moveOrdering: true,
                principalVariation: true,
                transpositionTable: true,
                evaluationCache: true,
                equivalentActions: true,
                candidateDiversification: true,
            };
        case "diversification-quiescence":
            return getSearchOptimizationMode("diversification");
        case "diversification-lmr":
            return {
                ...getSearchOptimizationMode("diversification"),
                lateMoveReduction: true,
            };
        case "diversification-killer-history":
            return {
                ...getSearchOptimizationMode("diversification"),
                killerMoves: true,
                historyHeuristic: true,
            };
        case "diversification-all":
            return { ...DEFAULT_SEARCH_OPTIMIZATIONS, candidateDiversification: true };
        case "reference":
            return disabled;
    }
}

export function evaluateOpponentResponses(
    responses: readonly { value: number; prior: number }[],
    model: SearchOptimizationOptions["opponentModel"],
): number {
    if (responses.length === 0) return 0;
    const worst = Math.min(...responses.map(({ value }) => value));
    if (model === "adversarial") return worst;
    const maximum = Math.max(...responses.map(({ prior }) => prior));
    const weights = responses.map(({ prior }) => Math.exp((prior - maximum) / 10));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const expected =
        responses.reduce((sum, response, index) => sum + response.value * weights[index]!, 0) /
        Math.max(total, 1);
    return model === "probabilistic" ? expected : worst * 0.75 + expected * 0.25;
}

export interface SearchOptimizationMemory {
    principalVariation: Map<string, string>;
    killers: Map<number, string[]>;
    history: Map<string, number>;
}

export interface SearchOptimizationCounters {
    killerMovesUsed: number;
    killerMoveCutoffs: number;
    historyMovesUsed: number;
    historyMoveCutoffs: number;
    lateMoveReductions: number;
    lateMoveEligible: number;
    lateMoveVerifications: number;
    lateMoveVerificationSuccesses: number;
    lateMoveVerificationChanges: number;
    equivalentActionsRemoved: number;
    principalVariationMovesUsed: number;
}

export function createSearchOptimizationMemory(): SearchOptimizationMemory {
    return {
        principalVariation: new Map(),
        killers: new Map(),
        history: new Map(),
    };
}

export function createSearchOptimizationCounters(): SearchOptimizationCounters {
    return {
        killerMovesUsed: 0,
        killerMoveCutoffs: 0,
        historyMovesUsed: 0,
        historyMoveCutoffs: 0,
        lateMoveReductions: 0,
        lateMoveEligible: 0,
        lateMoveVerifications: 0,
        lateMoveVerificationSuccesses: 0,
        lateMoveVerificationChanges: 0,
        equivalentActionsRemoved: 0,
        principalVariationMovesUsed: 0,
    };
}

export function resolveSearchOptimizations(
    configured: Partial<SearchOptimizationOptions> | undefined,
): SearchOptimizationOptions {
    return { ...DEFAULT_SEARCH_OPTIMIZATIONS, ...configured };
}

export function actionFingerprint(action: StrategicBotAction): string {
    return JSON.stringify(action);
}

export function historyCategory(action: StrategicBotAction): string {
    switch (action.type) {
        case "attack":
            return action.choice.features.kills > 0
                ? "attack:kill"
                : action.choice.features.baseDamage > 0
                  ? "attack:base"
                  : "attack";
        case "move":
            return "move";
        case "summon":
            return `summon:${action.monsterId}`;
        case "convert":
            return `convert:${action.choice.targetSymbol}`;
    }
}

export function isTacticalCandidate(candidate: ScoredAction): boolean {
    if (candidate.action.type !== "attack") return false;
    const { features } = candidate.action.choice;
    return features.kills > 0 || features.baseDamage > 0 || features.statusDamage > 0;
}

export function orderSearchCandidates(
    candidates: readonly ScoredAction[],
    depth: number,
    nodeKey: string,
    memory: SearchOptimizationMemory,
    options: SearchOptimizationOptions,
    counters?: SearchOptimizationCounters,
): ScoredAction[] {
    const principalVariation = options.principalVariation
        ? memory.principalVariation.get(nodeKey)
        : undefined;
    const killers = options.killerMoves ? (memory.killers.get(depth) ?? []) : [];
    const history = options.historyHeuristic ? memory.history : undefined;
    const ordered = [...candidates].sort((first, second) => {
        const firstKey = actionFingerprint(first.action);
        const secondKey = actionFingerprint(second.action);
        const priority = (candidate: ScoredAction, key: string): number => {
            let value = options.moveOrdering ? candidate.score : 0;
            if (key === principalVariation) value += 1_000_000;
            const killerIndex = killers.indexOf(key);
            if (killerIndex >= 0) value += 100_000 - killerIndex * 1_000;
            value += (history?.get(historyCategory(candidate.action)) ?? 0) / 100;
            return value;
        };
        return priority(second, secondKey) - priority(first, firstKey);
    });
    const first = ordered[0];
    if (first && counters) {
        const key = actionFingerprint(first.action);
        if (options.killerMoves && killers.includes(key)) counters.killerMovesUsed++;
        if (
            options.historyHeuristic &&
            (memory.history.get(historyCategory(first.action)) ?? 0) > 0
        ) {
            counters.historyMovesUsed++;
        }
    }
    return ordered;
}

export function rememberCutoff(
    action: ScoredAction,
    depth: number,
    memory: SearchOptimizationMemory,
    options: SearchOptimizationOptions,
): void {
    const fingerprint = actionFingerprint(action.action);
    if (options.killerMoves) {
        const current = memory.killers.get(depth) ?? [];
        memory.killers.set(
            depth,
            [fingerprint, ...current.filter((key) => key !== fingerprint)].slice(0, 2),
        );
    }
    if (options.historyHeuristic) {
        const category = historyCategory(action.action);
        const updated = Math.min(10_000, (memory.history.get(category) ?? 0) + depth * depth);
        memory.history.set(category, updated);
        for (const [key, value] of memory.history) {
            memory.history.set(key, value * 0.98);
        }
    }
}
