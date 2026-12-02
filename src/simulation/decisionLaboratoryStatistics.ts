import {
    getDecisionScenarioSignature,
    type DecisionScenario,
    type DecisionScenarioCategory,
} from "../persistence/decisionScenarioLibrary";
import type { BotEngineType } from "./types";
import { BOT_ENGINE_TYPES } from "./engines";
import type { ContinuationReport } from "./decisionContinuations";

const ENGINES: readonly BotEngineType[] = BOT_ENGINE_TYPES;

export interface EngineLaboratoryStatistics {
    decisions: number;
    meanRegret: number;
    possible: number;
    confirmed: number;
    stronglySuspected: number;
    categories: Record<string, number>;
}

export interface DecisionLaboratoryStatistics {
    scenarios: number;
    analyzedScenarios: number;
    disagreements: number;
    continuations: number;
    workUnits: number;
    elapsedMs: number;
    engines: Record<BotEngineType, EngineLaboratoryStatistics>;
    families: Array<{
        category: DecisionScenarioCategory;
        positions: number;
        decisions: number;
        confirmed: number;
        stronglySuspected: number;
        possible: number;
        meanRegret: number;
    }>;
}

export function summarizeDecisionLaboratory(
    scenarios: readonly DecisionScenario[],
): DecisionLaboratoryStatistics {
    const engines = Object.fromEntries(
        ENGINES.map((engine) => [
            engine,
            {
                decisions: 0,
                meanRegret: 0,
                possible: 0,
                confirmed: 0,
                stronglySuspected: 0,
                categories: {},
            },
        ]),
    ) as Record<BotEngineType, EngineLaboratoryStatistics>;
    const summary: DecisionLaboratoryStatistics = {
        scenarios: scenarios.length,
        analyzedScenarios: 0,
        disagreements: 0,
        continuations: 0,
        workUnits: 0,
        elapsedMs: 0,
        engines,
        families: [],
    };
    const positions = new Map<
        string,
        {
            category: DecisionScenarioCategory;
            report: ContinuationReport;
            timestamp: string;
        }
    >();

    for (const scenario of scenarios) {
        const analysis = scenario.analyses?.at(-1);
        if (!analysis) continue;
        const { report, createdAt: timestamp } = analysis;
        const signature = getDecisionScenarioSignature(scenario.snapshot);
        for (const category of scenario.categories) {
            const key = `${category}:${signature}`;
            const existing = positions.get(key);
            if (!existing || timestamp > existing.timestamp) {
                positions.set(key, { category, report, timestamp });
            }
        }
        summary.analyzedScenarios++;
        summary.disagreements +=
            new Set(report.comparison.decisions.map(({ action }) => action)).size > 1 ? 1 : 0;
        summary.continuations += report.outcomes.reduce(
            (total, outcome) => total + outcome.games,
            0,
        );
        summary.workUnits += report.workUnits;
        summary.elapsedMs += report.elapsedMs;
        for (const decision of report.comparison.decisions) {
            const outcome = report.outcomes.find(({ action }) => action === decision.action);
            if (!outcome) continue;
            const stats = engines[decision.engine];
            stats.decisions++;
            stats.meanRegret += outcome.observedRegret;
            stats.possible += outcome.classification === "possible" ? 1 : 0;
            stats.confirmed += outcome.classification === "confirmée" ? 1 : 0;
            stats.stronglySuspected += outcome.classification === "fortement suspectée" ? 1 : 0;
            stats.categories[outcome.category] = (stats.categories[outcome.category] ?? 0) + 1;
        }
    }

    for (const stats of Object.values(engines)) {
        if (stats.decisions > 0) stats.meanRegret /= stats.decisions;
    }
    const families = new Map<
        DecisionScenarioCategory,
        DecisionLaboratoryStatistics["families"][number]
    >();
    for (const { category, report } of positions.values()) {
        const family = families.get(category) ?? {
            category,
            positions: 0,
            decisions: 0,
            confirmed: 0,
            stronglySuspected: 0,
            possible: 0,
            meanRegret: 0,
        };
        family.positions++;
        const selected = new Set(report.comparison.decisions.map(({ action }) => action));
        for (const outcome of report.outcomes) {
            if (!selected.has(outcome.action)) continue;
            family.decisions++;
            family.confirmed += outcome.classification === "confirmée" ? 1 : 0;
            family.stronglySuspected += outcome.classification === "fortement suspectée" ? 1 : 0;
            family.possible += outcome.classification === "possible" ? 1 : 0;
            family.meanRegret += outcome.observedRegret;
        }
        families.set(category, family);
    }
    summary.families = [...families.values()]
        .map((family) => ({
            ...family,
            meanRegret: family.decisions ? family.meanRegret / family.decisions : 0,
        }))
        .sort(
            (a, b) =>
                b.confirmed - a.confirmed ||
                b.stronglySuspected - a.stronglySuspected ||
                b.possible - a.possible,
        );
    return summary;
}
