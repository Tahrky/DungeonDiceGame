import type { MatchState } from "./matchState";
import type { StrategicCriticalityLevel } from "./strategicCriticality";

export interface SearchConfiguration {
    maxDepth: number;
    branchWidth: number;
    nodeBudget: number;
    timeBudgetMs?: number;
}

export interface AdaptiveSearchAllocation extends SearchConfiguration {
    criticality: StrategicCriticalityLevel;
    usedReserve: boolean;
    quiescenceEnabled: boolean;
    quiescenceMaxDepth: number;
    quiescenceNodeBudget: number;
}

export const ADAPTIVE_SEARCH_PRESETS: Readonly<
    Record<
        StrategicCriticalityLevel,
        Omit<AdaptiveSearchAllocation, "criticality" | "usedReserve">
    >
> = {
    quiet: {
        maxDepth: 1,
        branchWidth: 2,
        nodeBudget: 28,
        timeBudgetMs: 40,
        quiescenceEnabled: false,
        quiescenceMaxDepth: 0,
        quiescenceNodeBudget: 0,
    },
    normal: {
        maxDepth: 2,
        branchWidth: 5,
        nodeBudget: 80,
        timeBudgetMs: 120,
        quiescenceEnabled: true,
        quiescenceMaxDepth: 1,
        quiescenceNodeBudget: 24,
    },
    high: {
        maxDepth: 3,
        branchWidth: 6,
        nodeBudget: 120,
        timeBudgetMs: 220,
        quiescenceEnabled: true,
        quiescenceMaxDepth: 2,
        quiescenceNodeBudget: 40,
    },
    critical: {
        maxDepth: 4,
        branchWidth: 8,
        nodeBudget: 160,
        timeBudgetMs: 350,
        quiescenceEnabled: true,
        quiescenceMaxDepth: 3,
        quiescenceNodeBudget: 64,
    },
};

export function allocateAdaptiveSearch(
    state: MatchState,
    criticality: StrategicCriticalityLevel,
    nominal: SearchConfiguration,
): AdaptiveSearchAllocation {
    if (state.adaptiveSearchEnabled === false) {
        return {
            ...nominal,
            quiescenceEnabled: state.quiescenceEnabled ?? true,
            quiescenceMaxDepth: state.quiescenceMaxDepth ?? 1,
            quiescenceNodeBudget: state.quiescenceNodeBudget ?? 40,
            criticality,
            usedReserve: false,
        };
    }
    const preset = ADAPTIVE_SEARCH_PRESETS[criticality];
    const spent = state.adaptiveBudgetSpentThisTurn ?? 0;
    const reserveAvailable = Math.max(0, ADAPTIVE_SEARCH_PRESETS.critical.nodeBudget - spent);
    const nodeBudget =
        criticality === "critical" || criticality === "high"
            ? Math.min(preset.nodeBudget, reserveAvailable)
            : preset.nodeBudget;
    return {
        ...preset,
        nodeBudget: Math.max(1, nodeBudget),
        criticality,
        usedReserve: criticality === "high" || criticality === "critical",
    };
}
