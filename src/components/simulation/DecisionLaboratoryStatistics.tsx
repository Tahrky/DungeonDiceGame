import { useState } from "react";
import type { DecisionScenario } from "../../persistence/decisionScenarioLibrary";
import { summarizeDecisionLaboratory } from "../../simulation/decisionLaboratoryStatistics";
import { summarizeDecisionErrorFamilies } from "../../simulation/decisionErrorTaxonomy";

export function DecisionLaboratoryStatistics({ scenarios }: { scenarios: DecisionScenario[] }) {
    const summary = summarizeDecisionLaboratory(scenarios);
    const [showErrorFamilies, setShowErrorFamilies] = useState(false);
    const errorFamilies = showErrorFamilies ? summarizeDecisionErrorFamilies(scenarios) : [];
    if (summary.analyzedScenarios === 0) return null;

    return (
        <details>
            <summary>Statistiques des scénarios affichés</summary>
            <p>
                {summary.analyzedScenarios} scénarios analysés sur {summary.scenarios} ;{" "}
                {summary.disagreements} désaccords ; {summary.continuations} continuations ;{" "}
                {summary.workUnits} work units ; {(summary.elapsedMs / 1000).toFixed(1)} s.
            </p>
            <p className="simulation-description">
                Dernière analyse de chaque scénario uniquement. Les scénarios dupliqués comptent
                séparément. Le regret moyen est descriptif : ces positions sélectionnées ne
                constituent pas un échantillon représentatif et ne prouvent ni causalité ni
                équivalence.
            </p>
            <ul>
                {Object.entries(summary.engines).map(([engine, stats]) => (
                    <li key={engine}>
                        {engine} : {stats.decisions} décisions ; regret moyen observé{" "}
                        {stats.meanRegret.toFixed(2)} ; {stats.possible} erreurs possibles,{" "}
                        {stats.stronglySuspected} fortement suspectées, {stats.confirmed} confirmées
                        ; catégories{" "}
                        {Object.entries(stats.categories)
                            .map(([category, count]) => `${category} : ${count}`)
                            .join(", ") || "aucune"}
                        .
                    </li>
                ))}
            </ul>
            {summary.families.length > 0 && (
                <details>
                    <summary>Signaux par catégorie de scénario</summary>
                    <p className="simulation-description">
                        Catégories attribuées par l’utilisateur, pas causes diagnostiquées. Les
                        instantanés identiques ne comptent qu’une fois par catégorie. Les étiquettes
                        de confiance restent propres à chaque analyse : elles ne démontrent pas un
                        défaut récurrent dans la population.
                    </p>
                    <ul>
                        {summary.families.map((family) => (
                            <li key={family.category}>
                                {family.category} : {family.positions} positions distinctes ;{" "}
                                {family.decisions} actions choisies distinctes ; {family.confirmed}{" "}
                                confirmées, {family.stronglySuspected} fortement suspectées,{" "}
                                {family.possible} possibles ; regret moyen observé{" "}
                                {family.meanRegret.toFixed(2)}.
                            </li>
                        ))}
                    </ul>
                </details>
            )}
            <details onToggle={(event) => setShowErrorFamilies(event.currentTarget.open)}>
                <summary>Familles d’hypothèses observées</summary>
                <p>
                    Un instantané identique compte une fois. Les positions peuvent être corrélées,
                    sélectionnées ou importées : ces comptages ne démontrent ni récurrence dans la
                    population ni cause commune. Le regret moyen concerne la meilleure action
                    observée, pas nécessairement l’alternative de la famille.
                </p>
                {errorFamilies.length ? (
                    <ul>
                        {errorFamilies.map((family) => (
                            <li key={family.kind}>
                                {family.kind} : {family.positions} positions ; {family.confirmed}{" "}
                                confirmées, {family.stronglySuspected} fortement suspectées,{" "}
                                {family.possible} possibles ; regret moyen{" "}
                                {family.meanRegret.toFixed(2)}.
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>Aucune famille identifiée selon ces critères.</p>
                )}
            </details>
        </details>
    );
}
