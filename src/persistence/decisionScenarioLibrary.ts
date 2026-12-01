import { isRecord } from "../utils/guards";
import type { DecisionTraceSnapshot } from "../simulation/types";
import { validateDecisionSnapshot } from "../simulation/decisionReplay";
import type { ContinuationReport } from "../simulation/decisionContinuations";
import { canonicalJson } from "../simulation/training/versioning";
import {
    deleteRecord,
    getRecord,
    putRecord,
    runTransaction,
    DECISION_SCENARIO_STORE,
} from "./indexedDb";

export type DecisionScenarioCategory =
    | "combat"
    | "defense"
    | "economy"
    | "summon"
    | "mobility"
    | "territory"
    | "synergy"
    | "endgame"
    | "special";

export interface DecisionScenario {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly categories: readonly DecisionScenarioCategory[];
    readonly snapshot: DecisionTraceSnapshot;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly archived: boolean;
    readonly analyses?: readonly DecisionScenarioAnalysis[];
}

export interface DecisionScenarioAnalysis {
    readonly id: string;
    readonly createdAt: string;
    readonly report: ContinuationReport;
}

export interface SaveDecisionScenarioInput {
    readonly name: string;
    readonly description?: string;
    readonly categories?: readonly DecisionScenarioCategory[];
    readonly snapshot: DecisionTraceSnapshot;
}

export interface IncompatibleDecisionScenario {
    readonly id: string | null;
    readonly name: string;
    readonly raw: unknown;
}

function isScenarioCategory(value: unknown): value is DecisionScenarioCategory {
    return (
        typeof value === "string" &&
        [
            "combat",
            "defense",
            "economy",
            "summon",
            "mobility",
            "territory",
            "synergy",
            "endgame",
            "special",
        ].includes(value)
    );
}

function isDecisionSnapshot(value: unknown): value is DecisionTraceSnapshot {
    return (
        isRecord(value) &&
        value.schemaVersion === 2 &&
        Number.isInteger(value.matchId) &&
        Number.isInteger(value.seed) &&
        Number.isInteger(value.turn) &&
        (value.player === 1 || value.player === 2) &&
        isRecord(value.board) &&
        isRecord(value.configuration) &&
        isRecord(value.options) &&
        isRecord(value.turnProgress) &&
        isRecord(value.statistics) &&
        isRecord(value.decks) &&
        Array.isArray(value.decks[1]) &&
        Array.isArray(value.decks[2]) &&
        isRecord(value.randomState) &&
        isRecord(value.randomState.actions) &&
        isRecord(value.state) &&
        Array.isArray(value.state.monsters) &&
        isRecord(value.state.health) &&
        isRecord(value.state.reserves)
    );
}

export function parseDecisionScenario(value: unknown): DecisionScenario | null {
    if (
        !isRecord(value) ||
        typeof value.id !== "string" ||
        typeof value.name !== "string" ||
        typeof value.description !== "string" ||
        !Array.isArray(value.categories) ||
        !value.categories.every(isScenarioCategory) ||
        !isDecisionSnapshot(value.snapshot) ||
        typeof value.createdAt !== "string" ||
        typeof value.updatedAt !== "string" ||
        typeof value.archived !== "boolean" ||
        (value.analyses !== undefined &&
            (!Array.isArray(value.analyses) ||
                !value.analyses.every(
                    (analysis) =>
                        isRecord(analysis) &&
                        typeof analysis.id === "string" &&
                        typeof analysis.createdAt === "string" &&
                        isRecord(analysis.report) &&
                        isRecord(analysis.report.comparison) &&
                        Array.isArray(analysis.report.outcomes) &&
                        Array.isArray(analysis.report.seeds) &&
                        Array.isArray(analysis.report.environments),
                )))
    ) {
        return null;
    }
    return value as unknown as DecisionScenario;
}

export function getDecisionScenarioSignature(snapshot: DecisionTraceSnapshot): string {
    return canonicalJson(snapshot);
}

function isReplayableScenario(scenario: DecisionScenario | null): scenario is DecisionScenario {
    if (!scenario) return false;
    try {
        validateDecisionSnapshot(scenario.snapshot);
        return true;
    } catch {
        return false;
    }
}

export async function listDecisionScenarioLibrary(includeArchived = false): Promise<{
    scenarios: DecisionScenario[];
    incompatible: IncompatibleDecisionScenario[];
}> {
    const records = await runTransaction<unknown[]>(
        DECISION_SCENARIO_STORE,
        "readonly",
        {
            error: "Impossible de lire la bibliothèque de scénarios.",
            abort: "La lecture de la bibliothèque de scénarios a échoué.",
        },
        (transaction) => transaction.objectStore(DECISION_SCENARIO_STORE).getAll(),
    );
    const scenarios: DecisionScenario[] = [];
    const incompatible: IncompatibleDecisionScenario[] = [];
    for (const record of records) {
        const scenario = parseDecisionScenario(record);
        if (isReplayableScenario(scenario)) scenarios.push(scenario);
        else {
            incompatible.push({
                id: isRecord(record) && typeof record.id === "string" ? record.id : null,
                name:
                    isRecord(record) && typeof record.name === "string" ? record.name : "Sans nom",
                raw: record,
            });
        }
    }
    return {
        scenarios: scenarios
            .filter((scenario) => includeArchived || !scenario.archived)
            .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
        incompatible,
    };
}

export async function deleteIncompatibleDecisionScenario(id: string): Promise<void> {
    await runTransaction(
        DECISION_SCENARIO_STORE,
        "readwrite",
        {
            error: "Impossible de supprimer le scénario incompatible.",
            abort: "Le scénario est introuvable ou est désormais compatible.",
        },
        (transaction) => {
            const store = transaction.objectStore(DECISION_SCENARIO_STORE);
            const request = store.get(id);
            request.onsuccess = () => {
                if (
                    request.result === undefined ||
                    isReplayableScenario(parseDecisionScenario(request.result))
                ) {
                    transaction.abort();
                } else {
                    store.delete(id);
                }
            };
            return undefined;
        },
    );
}

export async function saveDecisionScenario(
    input: SaveDecisionScenarioInput,
): Promise<{ scenario: DecisionScenario; duplicate: boolean }> {
    if (!isDecisionSnapshot(input.snapshot)) {
        throw new TypeError("L’état du scénario est incomplet ou incompatible.");
    }
    validateDecisionSnapshot(input.snapshot);
    if (input.categories?.some((item) => !isScenarioCategory(item))) {
        throw new TypeError("Le scénario contient une catégorie inconnue.");
    }
    if (!input.name.trim()) throw new RangeError("Le nom du scénario ne peut pas être vide.");
    const { scenarios: existing } = await listDecisionScenarioLibrary(true);
    const signature = getDecisionScenarioSignature(input.snapshot);
    const categories = [...new Set(input.categories ?? [])].sort();
    const duplicate = existing.find(
        (scenario) =>
            getDecisionScenarioSignature(scenario.snapshot) === signature &&
            scenario.name === input.name.trim() &&
            scenario.description === (input.description?.trim() ?? "") &&
            canonicalJson([...scenario.categories].sort()) === canonicalJson(categories),
    );
    if (duplicate) return { scenario: duplicate, duplicate: true };

    const timestamp = new Date().toISOString();
    const scenario: DecisionScenario = {
        id: crypto.randomUUID(),
        name: input.name.trim(),
        description: input.description?.trim() ?? "",
        categories,
        snapshot: structuredClone(input.snapshot),
        createdAt: timestamp,
        updatedAt: timestamp,
        archived: false,
    };
    if (!scenario.name) throw new RangeError("Le nom du scénario ne peut pas être vide.");
    await putRecord(DECISION_SCENARIO_STORE, scenario);
    return { scenario, duplicate: false };
}

export async function duplicateDecisionScenario(
    id: string,
    name: string,
): Promise<DecisionScenario> {
    const source = parseDecisionScenario(await getRecord(DECISION_SCENARIO_STORE, id));
    if (!source) throw new Error("Le scénario à dupliquer est introuvable ou invalide.");
    const timestamp = new Date().toISOString();
    const duplicate: DecisionScenario = {
        ...source,
        id: crypto.randomUUID(),
        name: name.trim(),
        createdAt: timestamp,
        updatedAt: timestamp,
        archived: false,
    };
    if (!duplicate.name) throw new RangeError("Le nom du scénario ne peut pas être vide.");
    await putRecord(DECISION_SCENARIO_STORE, duplicate);
    return duplicate;
}

export async function saveDecisionScenarioAnalysis(
    id: string,
    report: ContinuationReport,
): Promise<DecisionScenario> {
    let updated: DecisionScenario | undefined;
    await runTransaction(
        DECISION_SCENARIO_STORE,
        "readwrite",
        {
            error: "Impossible d’enregistrer l’analyse du scénario.",
            abort: "L’enregistrement de l’analyse a été interrompu ou le scénario est invalide.",
        },
        (transaction) => {
            const store = transaction.objectStore(DECISION_SCENARIO_STORE);
            const request = store.get(id);
            request.onsuccess = () => {
                const scenario = parseDecisionScenario(request.result);
                if (
                    !scenario ||
                    report.comparison.snapshotVersion !== scenario.snapshot.schemaVersion ||
                    report.comparison.matchId !== scenario.snapshot.matchId ||
                    report.comparison.seed !== scenario.snapshot.seed ||
                    report.comparison.turn !== scenario.snapshot.turn ||
                    report.comparison.player !== scenario.snapshot.player
                ) {
                    transaction.abort();
                    return;
                }
                const createdAt = new Date().toISOString();
                updated = {
                    ...scenario,
                    updatedAt: createdAt,
                    analyses: [
                        ...(scenario.analyses ?? []),
                        {
                            id: crypto.randomUUID(),
                            createdAt,
                            report: structuredClone(report),
                        },
                    ],
                };
                store.put(updated);
            };
            return undefined;
        },
    );
    if (!updated) throw new Error("L’analyse n’a pas été enregistrée.");
    return updated;
}

export async function archiveDecisionScenario(id: string, archived = true): Promise<void> {
    const scenario = parseDecisionScenario(await getRecord(DECISION_SCENARIO_STORE, id));
    if (!scenario) throw new Error("Le scénario à archiver est introuvable ou invalide.");
    await putRecord(DECISION_SCENARIO_STORE, {
        ...scenario,
        archived,
        updatedAt: new Date().toISOString(),
    });
}

export async function deleteDecisionScenario(id: string): Promise<void> {
    const scenario = await getRecord(DECISION_SCENARIO_STORE, id);
    if (scenario === undefined) throw new Error("Le scénario à supprimer est introuvable.");
    if (!parseDecisionScenario(scenario)) throw new Error("Le scénario à supprimer est invalide.");
    await deleteRecord(DECISION_SCENARIO_STORE, id);
}

export function createDecisionScenarioJsonBlob(scenario: DecisionScenario): Blob {
    return new Blob([`${JSON.stringify(scenario, null, 2)}\n`], {
        type: "application/json",
    });
}
