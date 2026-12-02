import { isRecord } from "../utils/guards";
import {
    restoreDecisionPosition,
    strategicContext,
    validateDecisionSnapshot,
} from "../simulation/decisionReplay";
import { findConfirmedImmediateWinMiss } from "../simulation/decisionErrorEvidence";
import { generateLegalStrategicActions } from "../simulation/strategicActions";
import { isRootSearchStatus } from "../simulation/decisionRootSearch";
import { BOT_ENGINE_TYPES } from "../simulation/engines";
import { canonicalJson } from "../simulation/training/versioning";
import type { ContinuationSummary } from "../simulation/decisionContinuations";
import type { DecisionScenario } from "./decisionScenarioLibrary";
import { listDecisionScenarioLibrary, parseDecisionScenario } from "./decisionScenarioLibrary";
import { DECISION_SCENARIO_STORE, putRecord } from "./indexedDb";

const isFiniteNumber = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);
const isEngine = (value: unknown) =>
    value === "heuristic" || value === "minimax" || value === "hybrid" || value === "mcts";
const isOptionalNumber = (value: unknown) => value === undefined || isFiniteNumber(value);

function isComparison(value: unknown): boolean {
    if (
        !isRecord(value) ||
        !isFiniteNumber(value.snapshotVersion) ||
        !isFiniteNumber(value.matchId) ||
        !isFiniteNumber(value.seed) ||
        !isFiniteNumber(value.turn) ||
        (value.player !== 1 && value.player !== 2) ||
        value.sameInitialState !== true ||
        !Array.isArray(value.decisions) ||
        value.decisions.length !== BOT_ENGINE_TYPES.length
    )
        return false;

    return (
        value.decisions.every((decision) => {
            if (
                !isRecord(decision) ||
                !isEngine(decision.engine) ||
                !isEngine(decision.effectiveEngine) ||
                typeof decision.action !== "string" ||
                typeof decision.actionDescription !== "string" ||
                !isOptionalNumber(decision.searchScore) ||
                !Array.isArray(decision.candidates) ||
                !decision.candidates.every(
                    (candidate) =>
                        isRecord(candidate) &&
                        isFiniteNumber(candidate.score) &&
                        isOptionalNumber(candidate.searchScore) &&
                        (candidate.rootSearchStatus === undefined ||
                            isRootSearchStatus(candidate.rootSearchStatus)) &&
                        (candidate.summary === undefined ||
                            typeof candidate.summary === "string") &&
                        (candidate.actionType === undefined ||
                            typeof candidate.actionType === "string"),
                )
            )
                return false;
            if (
                decision.examinedOpponentActions !== undefined &&
                (!Array.isArray(decision.examinedOpponentActions) ||
                    decision.examinedOpponentActions.length > 80 ||
                    !decision.examinedOpponentActions.every(
                        (reply) =>
                            isRecord(reply) &&
                            typeof reply.rootAction === "string" &&
                            typeof reply.rootDescription === "string" &&
                            typeof reply.selectedRoot === "boolean" &&
                            reply.selectedRoot === (reply.rootAction === decision.action) &&
                            typeof reply.action === "string" &&
                            typeof reply.description === "string" &&
                            (reply.player === 1 || reply.player === 2) &&
                            reply.player !== value.player &&
                            isRecord(reply.reserves) &&
                            ["invocation", "attack", "movement"].every(
                                (key) =>
                                    Number.isInteger(reply.reserves[key]) &&
                                    Number(reply.reserves[key]) >= 0,
                            ) &&
                            isFiniteNumber(reply.value) &&
                            typeof reply.legalInHypotheticalState === "boolean",
                    ))
            )
                return false;
            if (
                decision.searchSummary !== undefined &&
                (!isRecord(decision.searchSummary) ||
                    !isFiniteNumber(decision.searchSummary.nodes) ||
                    !isFiniteNumber(decision.searchSummary.depthReached) ||
                    !isOptionalNumber(decision.searchSummary.nominalNodeBudget) ||
                    !isOptionalNumber(decision.searchSummary.workBudget) ||
                    (decision.searchSummary.limitReason !== undefined &&
                        (typeof decision.searchSummary.limitReason !== "string" ||
                            !["nodes", "work", "time"].includes(decision.searchSummary.limitReason))))
            )
                return false;
            const breakdown = isRecord(decision.searchSummary)
                ? decision.searchSummary.workBreakdown
                : undefined;
            if (
                breakdown !== undefined &&
                (!isRecord(breakdown) ||
                    !["candidateGenerated", "candidateScored", "statesCloned", "evaluations"].every(
                        (key) => Number.isInteger(breakdown[key]) && Number(breakdown[key]) >= 0,
                    ) ||
                    !isRecord(decision.searchSummary) ||
                    decision.searchSummary.workUnits !==
                        Number(breakdown.candidateGenerated) +
                            2 * Number(breakdown.candidateScored) +
                            Number(breakdown.statesCloned) +
                            Number(breakdown.evaluations))
            )
                return false;
            if (
                decision.principalVariation !== undefined &&
                (!isRecord(decision.principalVariation) ||
                    typeof decision.principalVariation.stop !== "string" ||
                    !["endTurn", "terminal", "unavailable"].includes(decision.principalVariation.stop) ||
                    !Array.isArray(decision.principalVariation.steps) ||
                    decision.principalVariation.steps.length < 1 ||
                    decision.principalVariation.steps.length > 25 ||
                    !decision.principalVariation.steps.every(
                        (step) =>
                            isRecord(step) &&
                            typeof step.action === "string" &&
                            typeof step.description === "string",
                    ) ||
                    decision.principalVariation.steps[0]?.action !== decision.action)
            )
                return false;
            if (decision.immediate === undefined) return true;
            if (
                !isRecord(decision.immediate) ||
                !["opponentBaseDamage", "ownBaseDamage", "kills", "losses"].every((key) =>
                    isFiniteNumber(decision.immediate[key]),
                ) ||
                !isRecord(decision.immediate.reservesAfter)
            )
                return false;
            const evaluation = decision.immediate.evaluation;
            return (
                evaluation === undefined ||
                (isRecord(evaluation) &&
                    isFiniteNumber(evaluation.total) &&
                    isRecord(evaluation.components) &&
                    Object.values(evaluation.components).every(
                        (component) =>
                            isRecord(component) &&
                            isFiniteNumber(component.raw) &&
                            isFiniteNumber(component.weight) &&
                            isFiniteNumber(component.contribution),
                    ))
            );
        }) &&
        new Set(value.decisions.map((decision) => decision.engine)).size === BOT_ENGINE_TYPES.length
    );
}

function isReport(value: unknown, snapshot: DecisionScenario["snapshot"]): boolean {
    if (
        !isRecord(value) ||
        !isComparison(value.comparison) ||
        !isRecord(value.comparison) ||
        value.comparison.snapshotVersion !== snapshot.schemaVersion ||
        value.comparison.matchId !== snapshot.matchId ||
        value.comparison.seed !== snapshot.seed ||
        value.comparison.turn !== snapshot.turn ||
        value.comparison.player !== snapshot.player ||
        !Array.isArray(value.seeds) ||
        value.seeds.length < 1 ||
        value.seeds.length > 100 ||
        !value.seeds.every(isFiniteNumber) ||
        !Array.isArray(value.environments) ||
        value.environments.length < 1 ||
        !value.environments.every(
            (environment) =>
                isRecord(environment) &&
                typeof environment.profile === "string" &&
                isEngine(environment.engine),
        ) ||
        !Array.isArray(value.outcomes) ||
        value.outcomes.length < 1 ||
        !isFiniteNumber(value.elapsedMs) ||
        !isFiniteNumber(value.workUnits) ||
        typeof value.note !== "string"
    )
        return false;
    if (
        !value.outcomes.every(
            (outcome): outcome is ContinuationSummary =>
                isRecord(outcome) &&
                typeof outcome.action === "string" &&
                typeof outcome.description === "string" &&
                typeof outcome.category === "string" &&
                ["summon", "attack", "move", "convert", "endTurn"].includes(outcome.category) &&
                Array.isArray(outcome.engines) &&
                outcome.engines.every(isEngine) &&
                [
                    "games",
                    "wins",
                    "draws",
                    "losses",
                    "meanScore",
                    "meanTurns",
                    "meanBaseDamage",
                    "meanKills",
                    "meanLosses",
                    "meanRemainingResources",
                    "meanOwnedCells",
                    "observedRegret",
                ].every((key) => isFiniteNumber(outcome[key])) &&
                Array.isArray(outcome.regretInterval) &&
                outcome.regretInterval.length === 2 &&
                outcome.regretInterval.every(isFiniteNumber) &&
                typeof outcome.classification === "string" &&
                ["confirmée", "fortement suspectée", "possible", "non démontrée"].includes(
                    outcome.classification,
                ) &&
                (outcome.confirmedError === undefined
                    ? outcome.classification !== "confirmée"
                    : outcome.classification === "confirmée" &&
                      outcome.action === "endTurn" &&
                      isRecord(outcome.confirmedError) &&
                      outcome.confirmedError.category === "victoire immédiate ignorée" &&
                      typeof outcome.confirmedError.winningAction === "string" &&
                      typeof outcome.confirmedError.description === "string") &&
                (outcome.firstResponses === undefined ||
                    (isRecord(outcome.firstResponses) &&
                        Object.values(outcome.firstResponses).every(
                            (count) => Number.isInteger(count) && Number(count) >= 0,
                        ))) &&
                Array.isArray(outcome.byEnvironment) &&
                outcome.byEnvironment.every(
                    (environment) =>
                        isRecord(environment) &&
                        typeof environment.profile === "string" &&
                        isEngine(environment.engine) &&
                        ["games", "wins", "draws", "losses", "meanScore"].every((key) =>
                            isFiniteNumber(environment[key]),
                        ),
                ),
        )
    )
        return false;
    const outcomes = value.outcomes;
    const confirmed = outcomes.filter((outcome) => outcome.confirmedError !== undefined);
    if (confirmed.length > 0) {
        const context = strategicContext(restoreDecisionPosition(snapshot));
        const legal = generateLegalStrategicActions(context, snapshot.player);
        if (
            confirmed.some((outcome) => {
                const evidence = outcome.confirmedError!;
                const verified = findConfirmedImmediateWinMiss(
                    context,
                    outcome.action,
                    legal,
                    evidence.winningAction,
                );
                return !verified || verified.description !== evidence.description;
            })
        )
            return false;
    }
    const expectedGames = value.seeds.length * value.environments.length;
    const seedCount = value.seeds.length;
    const environmentCount = value.environments.length;
    const decisions = value.comparison.decisions;
    if (
        !Array.isArray(decisions) ||
        new Set(outcomes.map((item) => item.action)).size !== outcomes.length
    ) {
        return false;
    }
    return (
        decisions.every(
            (decision) =>
                isRecord(decision) &&
                outcomes.some((outcome) => outcome.action === decision.action),
        ) &&
        outcomes.every((outcome) => {
            const { games, wins, draws, losses, meanScore, observedRegret, regretInterval } =
                outcome;
            if (
                ![games, wins, draws, losses].every(
                    (count) => Number.isInteger(count) && count >= 0,
                ) ||
                games !== expectedGames ||
                wins + draws + losses !== games ||
                meanScore < 0 ||
                meanScore > 1 ||
                Math.abs(meanScore - (wins + draws * 0.5) / games) > 1e-10 ||
                observedRegret < 0 ||
                observedRegret > 1 ||
                regretInterval[0] < 0 ||
                regretInterval[1] > 1 ||
                regretInterval[0] > observedRegret ||
                regretInterval[1] < observedRegret
            )
                return false;
            if (
                outcome.byEnvironment.length !== environmentCount ||
                outcome.byEnvironment.some(
                    (environment) =>
                        ![
                            environment.games,
                            environment.wins,
                            environment.draws,
                            environment.losses,
                        ].every((count) => Number.isInteger(count) && count >= 0) ||
                        environment.games !== seedCount ||
                        environment.wins + environment.draws + environment.losses !== seedCount ||
                        Math.abs(
                            environment.meanScore -
                                (environment.wins + environment.draws * 0.5) / seedCount,
                        ) > 1e-10,
                )
            )
                return false;
            return (
                outcome.firstResponses === undefined ||
                Object.values(outcome.firstResponses).reduce((sum, count) => sum + count, 0) ===
                    games
            );
        })
    );
}

export function parseDecisionScenarioExport(value: unknown): DecisionScenario {
    const scenario = parseDecisionScenario(value);
    if (!scenario) throw new Error("Ce fichier n’est pas un scénario compatible.");
    validateDecisionSnapshot(scenario.snapshot);
    if (
        !scenario.analyses?.every(({ report }) => isReport(report, scenario.snapshot)) &&
        scenario.analyses !== undefined
    ) {
        throw new Error("L’historique d’analyse est invalide ou incompatible avec le scénario.");
    }
    return scenario;
}

export async function importDecisionScenario(
    value: unknown,
): Promise<{ scenario: DecisionScenario; duplicate: boolean }> {
    const imported = parseDecisionScenarioExport(value);
    const comparable = ({
        name,
        description,
        categories,
        snapshot,
        analyses,
        archived,
    }: DecisionScenario) =>
        canonicalJson({
            name,
            description,
            categories,
            snapshot,
            analyses: analyses ?? [],
            archived,
        });
    const signature = comparable(imported);
    const existing = (await listDecisionScenarioLibrary(true)).scenarios.find(
        (scenario) => comparable(scenario) === signature,
    );
    if (existing) return { scenario: existing, duplicate: true };
    const scenario = { ...structuredClone(imported), id: crypto.randomUUID() };
    await putRecord(DECISION_SCENARIO_STORE, scenario);
    return { scenario, duplicate: false };
}
