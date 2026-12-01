export const ROOT_SEARCH_STATUS_LABELS = {
    notRun: "recherche non lancée",
    excludedQuiet: "écartée à la racine pour position calme",
    excludedBudget: "écartée à la racine par la limite de candidats du budget",
    unreached: "candidate de recherche non atteinte",
    interrupted: "évaluation interrompue",
    partialIteration: "évaluée dans une itération non retenue",
    completedIteration: "évaluée dans une itération retenue",
} as const;

export type RootSearchStatus = keyof typeof ROOT_SEARCH_STATUS_LABELS;

export function isRootSearchStatus(value: unknown): value is RootSearchStatus {
    return typeof value === "string" && Object.hasOwn(ROOT_SEARCH_STATUS_LABELS, value);
}
