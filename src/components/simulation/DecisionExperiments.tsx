import type { DecisionEngineComparison } from "../../simulation/decisionComparison";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import { DecisionEvaluationAblations } from "./DecisionEvaluationAblations";
import { DecisionBudgetComparison } from "./DecisionBudgetComparison";
import { DecisionGeneratedActions } from "./DecisionGeneratedActions";
import { DecisionWeightExperiment } from "./DecisionWeightExperiment";

export function DecisionExperiments(props: {
    snapshot: DecisionTraceSnapshot;
    disabled: boolean;
    comparison: DecisionEngineComparison | null;
    onTestAction: (baseline: DecisionEngineComparison, action: string, description: string) => void;
}) {
    return (
        <>
            <DecisionGeneratedActions {...props} />
            <DecisionBudgetComparison {...props} />
            <DecisionWeightExperiment {...props} />
            <DecisionEvaluationAblations {...props} />
        </>
    );
}
