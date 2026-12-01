import type { DecisionScenarioAnalysis } from "../../persistence/decisionScenarioLibrary";

export function DecisionScenarioHistory({
    analyses,
    selectedId,
    disabled,
    onSelect,
}: {
    analyses: readonly DecisionScenarioAnalysis[];
    selectedId: string;
    disabled: boolean;
    onSelect: (id: string, analysis: DecisionScenarioAnalysis | undefined) => void;
}) {
    if (analyses.length === 0) return null;
    return (
        <label className="simulation-field">
            Historique des analyses
            <select
                value={selectedId}
                disabled={disabled}
                onChange={(event) =>
                    onSelect(
                        event.target.value,
                        analyses.find(({ id }) => id === event.target.value),
                    )
                }
            >
                <option value="">Choisir une analyse</option>
                {analyses.map(({ id, createdAt, report }) => (
                    <option key={id} value={id}>
                        {createdAt} · {report.seeds.length} seeds · {report.outcomes.length} actions
                    </option>
                ))}
            </select>
        </label>
    );
}
