import type { DecisionEngineComparison } from "../../simulation/decisionComparison";
import { ROOT_SEARCH_STATUS_LABELS } from "../../simulation/decisionRootSearch";
import { DecisionPrincipalVariationView } from "./DecisionPrincipalVariationView";

export function DecisionEngineComparisonView({
    comparison,
}: {
    comparison: DecisionEngineComparison;
}) {
    return (
        <section aria-labelledby="engine-comparison-title">
            <h4 id="engine-comparison-title">Comparaison sur le même état</h4>
            <p className="simulation-description">
                Seed {comparison.seed} · match {comparison.matchId} · tour {comparison.turn} ·
                joueur {comparison.player}. Les évaluations et les scores de recherche ne sont pas
                des résultats de continuation. Les valeurs de recherche peuvent être des bornes
                alpha-bêta et ne constituent pas un classement exact.
            </p>
            <ul>
                {comparison.decisions.map((decision) => (
                    <li key={decision.engine}>
                        <strong>{decision.engine}</strong>
                        {decision.effectiveEngine !== decision.engine
                            ? " (profil greedy : l’implémentation utilise l’heuristique)"
                            : ""}
                        : {decision.actionDescription}
                        {decision.searchScore === undefined
                            ? ""
                            : ` · score Minimax ${decision.searchScore.toFixed(2)}`}
                        {decision.searchSummary
                            ? ` · ${decision.searchSummary.nodes} nœuds, profondeur ${decision.searchSummary.depthReached}`
                            : ""}
                        {decision.searchSummary?.limitReason
                            ? ` · limite atteinte : ${{ nodes: "nœuds", work: "travail", time: "temps" }[decision.searchSummary.limitReason]}`
                            : ""}
                        {decision.immediate && (
                            <details>
                                <summary>Conséquences immédiates simulées</summary>
                                <p>
                                    Dégâts à la base adverse :{" "}
                                    {decision.immediate.opponentBaseDamage} ; dégâts à sa base :{" "}
                                    {decision.immediate.ownBaseDamage} ; éliminations :{" "}
                                    {decision.immediate.kills} ; pertes :{" "}
                                    {decision.immediate.losses}. Réserves après action :{" "}
                                    {JSON.stringify(decision.immediate.reservesAfter)}.
                                    {decision.immediate.winner
                                        ? ` Victoire immédiate du joueur ${decision.immediate.winner}.`
                                        : ""}
                                </p>
                                {decision.immediate.evaluation && (
                                    <>
                                        <p>
                                            Évaluation décomposée après cette action (pas le score
                                            de recherche) :{" "}
                                            {decision.immediate.evaluation.total.toFixed(2)}.
                                        </p>
                                        <ul>
                                            {Object.entries(
                                                decision.immediate.evaluation.components,
                                            ).map(([name, value]) => (
                                                <li key={name}>
                                                    {name} : {value.raw.toFixed(2)} ×{" "}
                                                    {value.weight.toFixed(2)}
                                                    {" = "}
                                                    {value.contribution.toFixed(2)}
                                                </li>
                                            ))}
                                        </ul>
                                    </>
                                )}
                            </details>
                        )}
                        {decision.principalVariation && (
                            <DecisionPrincipalVariationView variation={decision.principalVariation} />
                        )}
                        {decision.candidates.length > 0 && (
                            <details>
                                <summary>{decision.candidates.length} candidats tracés</summary>
                                <ol>
                                    {decision.candidates.map((candidate, index) => (
                                        <li
                                            key={`${candidate.summary ?? candidate.actionType}-${index}`}
                                        >
                                            {candidate.summary ?? candidate.actionType} — priorité{" "}
                                            {candidate.score.toFixed(2)}
                                            {candidate.searchScore === undefined
                                                ? ""
                                                : ` · recherche ${candidate.searchScore.toFixed(2)}`}
                                            {candidate.rootSearchStatus
                                                ? ` · ${ROOT_SEARCH_STATUS_LABELS[candidate.rootSearchStatus]}`
                                                : ""}
                                            {candidate.selected ? " · choisie" : ""}
                                        </li>
                                    ))}
                                </ol>
                            </details>
                        )}
                        {decision.effectiveEngine !== "heuristic" && (
                            <details>
                                <summary>
                                    Réponses adverses examinées (
                                    {decision.examinedOpponentActions?.length ?? 0})
                                </summary>
                                <p>
                                    Premières actions de tours adverses hypothétiques examinées
                                    après chaque action candidate et d’éventuelles autres actions.
                                    Les dés et la position sont simulés ; cette liste limitée n’est
                                    ni exhaustive ni une preuve que l’adversaire jouera ces actions.
                                    Les scores peuvent être des bornes alpha-bêta. La vérification
                                    de légalité enregistrée n’est pas revalidée à l’import.
                                </p>
                                {decision.examinedOpponentActions?.length ? (
                                    <ul>
                                        {decision.examinedOpponentActions.map((reply, index) => (
                                            <li key={`${reply.action}-${index}`}>
                                                Après {reply.rootDescription}
                                                {reply.selectedRoot ? " (choisie)" : ""} :{" "}
                                                {reply.description} · joueur {reply.player} ·
                                                réserves {JSON.stringify(reply.reserves)} · score{" "}
                                                {reply.value.toFixed(2)} ·{" "}
                                                {reply.legalInHypotheticalState
                                                    ? "légale dans cet état hypothétique"
                                                    : "absente des actions légales de cet état"}
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p>
                                        Aucune réponse capturée : la recherche peut avoir été
                                        limitée, interrompue ou servie par le cache.
                                    </p>
                                )}
                            </details>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
