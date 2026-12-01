import type { DecisionScenario } from "../../persistence/decisionScenarioLibrary";
import type { ContinuationReport } from "../../simulation/decisionContinuations";
import { downloadBlob } from "../../utils/browser";
import { classifyDecisionErrors } from "../../simulation/decisionErrorTaxonomy";
import { DecisionErrorFindings } from "./DecisionErrorFindings";

interface DecisionContinuationResultsProps {
    report: ContinuationReport;
    scenario: DecisionScenario | undefined;
}

export function DecisionContinuationResults({
    report,
    scenario,
}: DecisionContinuationResultsProps) {
    return (
        <section aria-labelledby="continuation-title">
            <h4 id="continuation-title">Continuations observées</h4>
            <p className="simulation-description">{report.note}</p>
            <p>
                Adversaires :{" "}
                {report.environments
                    .map(({ profile, engine }) => `${profile} / ${engine}`)
                    .join(", ")}
                .
            </p>
            <p>
                Temps écoulé : {(report.elapsedMs / 1000).toFixed(1)} s ; {report.workUnits} work
                units dans les continuations.
            </p>
            {scenario && <DecisionErrorFindings snapshot={scenario.snapshot} report={report} />}
            <ul>
                {report.outcomes.map((item) => (
                    <li key={item.action}>
                        <strong>{item.description}</strong> (
                        {item.engines.join(", ") || "alternative"}) : {item.wins} victoires,{" "}
                        {item.draws} nuls, {item.losses} défaites ; score{" "}
                        {item.meanScore.toFixed(2)}, regret observé {item.observedRegret.toFixed(2)}{" "}
                        [{item.regretInterval[0].toFixed(2)} ; {item.regretInterval[1].toFixed(2)}]
                        ; catégorie {item.category}, erreur {item.classification} ; dégâts de base{" "}
                        {item.meanBaseDamage.toFixed(1)}, éliminations {item.meanKills.toFixed(1)},
                        pertes {item.meanLosses.toFixed(1)}, cases possédées{" "}
                        {item.meanOwnedCells.toFixed(1)}, ressources{" "}
                        {item.meanRemainingResources.toFixed(1)}, tours supplémentaires{" "}
                        {item.meanTurns.toFixed(1)}.
                        {item.confirmedError && (
                            <p>
                                {item.confirmedError.category} : une attaque légale gagne
                                immédiatement : {item.confirmedError.description}.
                            </p>
                        )}
                        {item.firstResponses && (
                            <details>
                                <summary>Premières réponses adverses observées</summary>
                                <ul>
                                    {Object.entries(item.firstResponses).map(
                                        ([response, count]) => (
                                            <li key={response}>
                                                {response} : {count}
                                            </li>
                                        ),
                                    )}
                                </ul>
                            </details>
                        )}
                        <ul>
                            {item.byEnvironment.map((environment) => (
                                <li key={`${environment.profile}-${environment.engine}`}>
                                    {environment.profile} / {environment.engine} :{" "}
                                    {environment.wins} V, {environment.draws} N,{" "}
                                    {environment.losses} D ; score{" "}
                                    {environment.meanScore.toFixed(2)}.
                                </li>
                            ))}
                        </ul>
                    </li>
                ))}
            </ul>
            <button
                className="secondary-button"
                onClick={() =>
                    downloadBlob(
                        new Blob(
                            [
                                JSON.stringify(
                                    {
                                        scenario,
                                        comparison: report.comparison,
                                        continuations: report,
                                        ...(scenario
                                            ? {
                                                  errorFindings: classifyDecisionErrors(
                                                      scenario.snapshot,
                                                      report,
                                                  ),
                                              }
                                            : {}),
                                    },
                                    null,
                                    2,
                                ),
                            ],
                            {
                                type: "application/json",
                            },
                        ),
                        "analyse-decisionnelle.json",
                    )
                }
            >
                Exporter le rapport JSON
            </button>
        </section>
    );
}
