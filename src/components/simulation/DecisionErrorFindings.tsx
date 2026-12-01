import { useState } from "react";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import type { ContinuationReport } from "../../simulation/decisionContinuations";
import { classifyDecisionErrors } from "../../simulation/decisionErrorTaxonomy";

export function DecisionErrorFindings({
    snapshot,
    report,
}: {
    snapshot: DecisionTraceSnapshot;
    report: ContinuationReport;
}) {
    const [open, setOpen] = useState(false);
    const findings = open ? classifyDecisionErrors(snapshot, report) : [];
    return (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>Hypothèses par famille d’erreur</summary>
            <p>
                Les alternatives sont revérifiées dans l’état initial. Une différence de score
                observée suggère une piste, pas sa cause ; le niveau fortement suspecté dépend des
                hypothèses statistiques du rapport. Les pertes seules ne prouvent pas un sacrifice.
                Territoire et synergies ne sont pas diagnostiqués par ces critères.
            </p>
            {findings.length ? (
                <ul>
                    {findings.map((finding) => (
                        <li key={`${finding.kind}:${finding.action}`}>
                            {finding.kind} — {finding.confidence} : {finding.description} ; regret
                            observé {finding.observedRegret.toFixed(2)}.
                        </li>
                    ))}
                </ul>
            ) : (
                <p>Aucune hypothèse étayée par les critères disponibles.</p>
            )}
        </details>
    );
}
