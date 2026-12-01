import type { DecisionPrincipalVariation } from "../../simulation/decisionPrincipalVariation";

export function DecisionPrincipalVariationView({
    variation,
}: {
    variation: DecisionPrincipalVariation;
}) {
    return (
        <details>
            <summary>Fragment de ligne de recherche, même tour</summary>
            <p>
                Choix du modèle dans les nœuds explorés, pas une prédiction : les valeurs peuvent
                être des bornes et les dés futurs ne sont pas résumés par une seule branche.
            </p>
            <ol>
                {variation.steps.map((step, index) => (
                    <li key={`${step.action}-${index}`}>{step.description}</li>
                ))}
            </ol>
            <p>
                {variation.stop === "endTurn"
                    ? "Arrêt à la fin du tour, avant les tirages futurs."
                    : variation.stop === "terminal"
                      ? "Position terminale atteinte."
                      : "Suite indisponible : cache, budget ou feuille."}
            </p>
        </details>
    );
}
