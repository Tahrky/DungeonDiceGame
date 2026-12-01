import {
    DEFAULT_STRATEGIC_EVALUATION_CONFIGURATION,
    DEFAULT_STRATEGIC_CONTEXT_FEATURES,
    type StrategicEvaluationConfiguration,
} from "../game/ai";
import { compareDecisionEngines, type DecisionEngineComparison } from "./decisionComparison";
import type { DecisionTraceSnapshot } from "./types";

export interface EvaluationAblationReport {
    snapshot: DecisionTraceSnapshot;
    variants: Array<{
        id: "historical" | "contextual" | "no-territory" | "no-synergy" | "neither";
        label: string;
        configuration: StrategicEvaluationConfiguration;
        comparison: DecisionEngineComparison;
    }>;
    elapsedMs: number;
    note: string;
}

export function compareEvaluationAblations(
    snapshot: DecisionTraceSnapshot,
): EvaluationAblationReport {
    const startedAt = performance.now();
    const base =
        snapshot.state.evaluationConfiguration ?? DEFAULT_STRATEGIC_EVALUATION_CONFIGURATION;
    const contextual = {
        ...base,
        mode: "decomposed" as const,
        contextFeatures: {
            ...DEFAULT_STRATEGIC_CONTEXT_FEATURES,
            ...base.contextFeatures,
            territory: true,
            synergies: true,
        },
    };
    const settings = [
        {
            id: "historical" as const,
            label: "Historique",
            configuration: { ...base, mode: "historical" as const },
        },
        { id: "contextual" as const, label: "Contextuel", configuration: contextual },
        {
            id: "no-territory" as const,
            label: "Sans territoire",
            configuration: {
                ...contextual,
                contextFeatures: { ...contextual.contextFeatures, territory: false },
            },
        },
        {
            id: "no-synergy" as const,
            label: "Sans synergies",
            configuration: {
                ...contextual,
                contextFeatures: { ...contextual.contextFeatures, synergies: false },
            },
        },
        {
            id: "neither" as const,
            label: "Sans territoire ni synergies",
            configuration: {
                ...contextual,
                contextFeatures: {
                    ...contextual.contextFeatures,
                    territory: false,
                    synergies: false,
                },
            },
        },
    ];
    const variants = settings.map(({ id, label, configuration }) => {
        const copy = structuredClone(snapshot);
        copy.state.evaluationConfiguration = configuration;
        return { id, label, configuration, comparison: compareDecisionEngines(copy) };
    });
    return {
        snapshot: structuredClone(snapshot),
        variants,
        elapsedMs: performance.now() - startedAt,
        note: "Comparaison sur un même état initial, sans modifier la partie ni les budgets. Le mode contextuel active explicitement territoire et synergies pour cette expérience seulement. Les scores et les changements de décision ne démontrent ni amélioration ni causalité. Les arbres explorés et les interruptions temporelles peuvent différer ; testez les actions par continuations appariées avant de conclure.",
    };
}
