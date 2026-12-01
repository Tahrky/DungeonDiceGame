import { decisionActionIdentity } from "../../simulation/decisionActionIdentity";
import type { DecisionEngineComparison } from "../../simulation/decisionComparison";

export function DecisionAlternativeSelector({
    comparison,
    value,
    onChange,
    disabled,
    extra,
}: {
    comparison: DecisionEngineComparison | null;
    value: string;
    onChange: (value: string) => void;
    disabled: boolean;
    extra?: { identity: string; label: string };
}) {
    if (!comparison) return null;
    const selected = new Set(comparison.decisions.map((decision) => decision.action));
    const alternatives = new Map<string, string>();
    for (const decision of comparison.decisions) {
        for (const candidate of decision.candidates) {
            if (!candidate.action) continue;
            const identity = decisionActionIdentity(candidate.action);
            if (!selected.has(identity)) {
                const action = candidate.action;
                const detail =
                    action.type === "summon"
                        ? ` · cases ${action.placement.cells.map(({ x, y }) => `${x},${y}`).join(" ")}`
                        : action.type === "attack"
                          ? ` · attaque ${action.choice.attackIndex + 1}`
                          : action.type === "move"
                            ? ` · trajet ${action.movement.path.map(({ x, y }) => `${x},${y}`).join(" → ")}`
                            : "";
                alternatives.set(identity, `${candidate.summary ?? action.type}${detail}`);
            }
        }
    }
    if (extra) {
        alternatives.set(
            extra.identity,
            `Action expérimentale : ${extra.label}${selected.has(extra.identity) ? " (choix d’un moteur)" : ""}`,
        );
    }
    if (alternatives.size === 0) return null;
    return (
        <label>
            Alternative à tester
            <select
                value={value}
                onChange={(event) => onChange(event.target.value)}
                disabled={disabled}
            >
                <option value="">Première alternative tracée</option>
                {[...alternatives].map(([identity, label]) => (
                    <option key={identity} value={identity}>
                        {label}
                    </option>
                ))}
            </select>
        </label>
    );
}
