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
}

const QUIET_WIDTH = 2;
const QUIET_DEPTH = 1;

function capDepth(depth: number): number {
    return Math.max(1, Math.min(5, depth));
}

function adaptiveBudgetFactor(level: StrategicCriticalityLevel): number {
    switch (level) {
        case "quiet":
            return 0.35;
        case "normal":
            return 1;
        case "high":
            return 1.25;
        case "critical":
            return 1.75;
    }
}

export function allocateAdaptiveSearch(
    state: MatchState,
    criticality: StrategicCriticalityLevel,
    nominal: SearchConfiguration,
): AdaptiveSearchAllocation {
    if (state.adaptiveSearchEnabled === false) {
        return { ...nominal, criticality, usedReserve: false };
    }

    let maxDepth = nominal.maxDepth;
    let branchWidth = nominal.branchWidth;
    let nodeBudget = nominal.nodeBudget;
    let timeBudgetMs = nominal.timeBudgetMs;
    if (state.adaptiveDepthEnabled !== false) {
        maxDepth =
            criticality === "quiet"
                ? Math.min(QUIET_DEPTH, nominal.maxDepth)
                : criticality === "high" || criticality === "critical"
                  ? capDepth(nominal.maxDepth + 1)
                  : nominal.maxDepth;
    }
    if (state.adaptiveWidthEnabled !== false) {
        branchWidth =
            criticality === "quiet"
                ? Math.min(QUIET_WIDTH, nominal.branchWidth)
                : criticality === "high"
                  ? Math.min(8, nominal.branchWidth + 1)
                  : criticality === "critical"
                    ? Math.min(10, nominal.branchWidth + 2)
                    : nominal.branchWidth;
    }
    if (state.adaptiveBudgetEnabled !== false) {
        const cap = Math.max(
            nominal.nodeBudget,
            state.maxAdaptiveNodeBudget ?? nominal.nodeBudget * 2,
        );
        const requested = Math.min(
            cap,
            Math.max(1, Math.ceil(nominal.nodeBudget * adaptiveBudgetFactor(criticality))),
        );
        const spent = state.adaptiveBudgetSpentThisTurn ?? 0;
        const reserve = state.reservedCriticalNodes ?? nominal.nodeBudget;
        const extra = Math.max(0, requested - nominal.nodeBudget);
        const allowedExtra = Math.max(0, reserve - spent);
        nodeBudget =
            extra > 0
                ? Math.min(cap, nominal.nodeBudget + Math.min(extra, allowedExtra))
                : requested;
        timeBudgetMs =
            timeBudgetMs === undefined
                ? undefined
                : Math.max(1, Math.ceil(timeBudgetMs * adaptiveBudgetFactor(criticality)));
    }
    return {
        maxDepth,
        branchWidth,
        nodeBudget,
        ...(timeBudgetMs === undefined ? {} : { timeBudgetMs }),
        criticality,
        usedReserve: nodeBudget > nominal.nodeBudget,
    };
}
