import { compareDecisionEngines, type DecisionEngineComparison } from "./decisionComparison";
import { decisionActionIdentity } from "./decisionActionIdentity";
import {
    findConfirmedImmediateWinMiss,
    type ConfirmedDecisionError,
} from "./decisionErrorEvidence";
import {
    createContinuationSeeds,
    DEFAULT_CONTINUATION_ENVIRONMENTS,
    prepareContinuationEnvironment,
    type ContinuationEnvironment,
} from "./decisionContinuationEnvironment";
import {
    continueMatch,
    restoreDecisionPosition,
    resumeDecisionTurn,
    strategicContext,
} from "./decisionReplay";
import { generateLegalStrategicActions } from "./strategicActions";
import { describeAction } from "./strategicDecisionTrace";
import type { BotEngineType, BotProfile, DecisionTraceSnapshot } from "./types";

export interface ContinuationSummary {
    action: string;
    description: string;
    category: string;
    engines: string[];
    games: number;
    wins: number;
    draws: number;
    losses: number;
    meanScore: number;
    meanTurns: number;
    meanBaseDamage: number;
    meanKills: number;
    meanLosses: number;
    meanRemainingResources: number;
    meanOwnedCells: number;
    observedRegret: number;
    regretInterval: [number, number];
    classification: "confirmée" | "fortement suspectée" | "possible" | "non démontrée";
    confirmedError?: ConfirmedDecisionError;
    firstResponses?: Record<string, number>;
    byEnvironment: Array<{
        profile: BotProfile;
        engine: BotEngineType;
        games: number;
        wins: number;
        draws: number;
        losses: number;
        meanScore: number;
    }>;
}

export interface ContinuationReport {
    comparison: DecisionEngineComparison;
    seeds: number[];
    environments: ContinuationEnvironment[];
    outcomes: ContinuationSummary[];
    elapsedMs: number;
    workUnits: number;
    note: string;
}

interface Outcome {
    score: number;
    turns: number;
    baseDamage: number;
    kills: number;
    losses: number;
    resources: number;
    cells: number;
    workUnits: number;
    firstResponse: string;
}

export async function analyzeDecisionContinuations(
    snapshot: DecisionTraceSnapshot,
    sampleCount: number,
    onProgress?: (completed: number, total: number) => void,
    alternativeIdentity?: string,
): Promise<ContinuationReport> {
    if (!Number.isInteger(sampleCount) || sampleCount < 1 || sampleCount > 100) {
        throw new RangeError("Le nombre de seeds doit être compris entre 1 et 100.");
    }
    const startedAt = performance.now();
    const comparison = compareDecisionEngines(snapshot);
    const initial = restoreDecisionPosition(snapshot);
    const legal = generateLegalStrategicActions(strategicContext(initial), snapshot.player);
    const choices = comparison.decisions.reduce<
        Array<{
            action: (typeof legal)[number] | null;
            identity: string;
            description: string;
            engines: string[];
        }>
    >((items, decision) => {
        const existing = items.find(({ identity }) => identity === decision.action);
        if (existing) {
            existing.engines.push(decision.engine);
            return items;
        }
        const action =
            decision.action === "endTurn"
                ? null
                : legal.find((candidate) => decisionActionIdentity(candidate) === decision.action);
        if (action === undefined) {
            throw new Error(
                `L'action ${decision.engine} ne figure pas parmi les actions légales générées.`,
            );
        }
        items.push({
            action,
            identity: decision.action,
            description: decision.actionDescription,
            engines: [decision.engine],
        });
        return items;
    }, []);
    const alternative =
        alternativeIdentity === "endTurn"
            ? null
            : alternativeIdentity
              ? legal.find((action) => decisionActionIdentity(action) === alternativeIdentity)
              : comparison.decisions
                    .flatMap(({ candidates }) => candidates)
                    .map(({ action }) => action)
                    .find(
                        (action) =>
                            action &&
                            !choices.some(
                                ({ identity }) => identity === decisionActionIdentity(action),
                            ) &&
                            legal.some(
                                (candidate) =>
                                    decisionActionIdentity(candidate) ===
                                    decisionActionIdentity(action),
                            ),
                    );
    if (alternativeIdentity && alternative === undefined) {
        throw new Error("L’alternative choisie n’est pas légale dans cet état.");
    }
    if (alternative === null && !choices.some(({ identity }) => identity === "endTurn")) {
        choices.push({
            action: null,
            identity: "endTurn",
            description: "Fin du tour",
            engines: [],
        });
    }
    if (
        alternative &&
        !choices.some(({ identity }) => identity === decisionActionIdentity(alternative))
    ) {
        const identity = decisionActionIdentity(alternative);
        const action = legal.find((candidate) => decisionActionIdentity(candidate) === identity);
        if (action)
            choices.push({
                action,
                identity,
                description: `Alternative ${action.type}`,
                engines: [],
            });
    }
    const seeds = createContinuationSeeds(snapshot.seed, sampleCount);
    const samples: Outcome[][][] = choices.map(() => []);
    const total = choices.length * seeds.length * DEFAULT_CONTINUATION_ENVIRONMENTS.length;
    let completed = 0;
    for (let seedIndex = 0; seedIndex < seeds.length; seedIndex++) {
        for (const environment of DEFAULT_CONTINUATION_ENVIRONMENTS) {
            for (let choiceIndex = 0; choiceIndex < choices.length; choiceIndex++) {
                await new Promise<void>((resolve) => setTimeout(resolve, 0));
                const context = prepareContinuationEnvironment(
                    snapshot,
                    seeds[seedIndex]!,
                    environment,
                );
                const { state } = context;
                const before = snapshot.statistics[snapshot.player];
                resumeDecisionTurn(context, snapshot, choices[choiceIndex]!.action);
                let firstResponse: string | undefined;
                continueMatch(context, snapshot.options, (action) => {
                    firstResponse =
                        action.type === "endTurn" ? "Fin du tour" : describeAction(action);
                });
                const own = state.statistics[snapshot.player];
                const outcome: Outcome = {
                    score: state.winner === null ? 0.5 : state.winner === snapshot.player ? 1 : 0,
                    turns: state.turn - snapshot.turn,
                    baseDamage: own.baseDamage - before.baseDamage,
                    kills: own.monstersKilled - before.monstersKilled,
                    losses: own.monstersLost - before.monstersLost,
                    resources: Object.values(state.reserves[snapshot.player]).reduce(
                        (sum, amount) => sum + amount,
                        0,
                    ),
                    cells: new Set(
                        state.monsters
                            .filter(({ owner }) => owner === snapshot.player)
                            .flatMap(({ cells }) => cells.map(({ x, y }) => `${x},${y}`)),
                    ).size,
                    workUnits:
                        state.statistics[1].searchWorkUnits +
                        state.statistics[2].searchWorkUnits -
                        snapshot.statistics[1].searchWorkUnits -
                        snapshot.statistics[2].searchWorkUnits,
                    firstResponse: firstResponse ?? "Aucune réponse avant la fin ou la limite",
                };
                (samples[choiceIndex]![seedIndex] ??= []).push(outcome);
                onProgress?.(++completed, total);
            }
        }
    }
    const mean = (values: number[]) =>
        values.reduce((sum, value) => sum + value, 0) / values.length;
    const scoresBySeed = samples.map((seedsForAction) =>
        seedsForAction.map((results) => mean(results.map(({ score }) => score))),
    );
    const means = scoresBySeed.map(mean);
    const best = means.indexOf(Math.max(...means));
    const radius = Math.sqrt(
        (2 * Math.log((2 * choices.length * choices.length) / 0.05)) / sampleCount,
    );
    const outcomes = choices.map((choice, index): ContinuationSummary => {
        const results = samples[index]!.flat();
        const regret = means[best]! - means[index]!;
        const confirmedError = findConfirmedImmediateWinMiss(
            strategicContext(initial),
            choice.identity,
            legal,
        );
        return {
            action: choice.identity,
            description: choice.description,
            category: choice.action?.type ?? "endTurn",
            engines: choice.engines,
            games: results.length,
            wins: results.filter(({ score }) => score === 1).length,
            draws: results.filter(({ score }) => score === 0.5).length,
            losses: results.filter(({ score }) => score === 0).length,
            meanScore: means[index]!,
            meanTurns: mean(results.map(({ turns }) => turns)),
            meanBaseDamage: mean(results.map(({ baseDamage }) => baseDamage)),
            meanKills: mean(results.map(({ kills }) => kills)),
            meanLosses: mean(results.map(({ losses }) => losses)),
            meanRemainingResources: mean(results.map(({ resources }) => resources)),
            meanOwnedCells: mean(results.map(({ cells }) => cells)),
            observedRegret: regret,
            regretInterval: [Math.max(0, regret - radius), Math.min(1, regret + radius)],
            classification: confirmedError
                ? "confirmée"
                : regret - radius > 0 && sampleCount >= 10
                  ? "fortement suspectée"
                  : regret > 0
                    ? "possible"
                    : "non démontrée",
            ...(confirmedError ? { confirmedError } : {}),
            firstResponses: results.reduce<Record<string, number>>((counts, result) => {
                counts[result.firstResponse] = (counts[result.firstResponse] ?? 0) + 1;
                return counts;
            }, {}),
            byEnvironment: DEFAULT_CONTINUATION_ENVIRONMENTS.map(
                (environment, environmentIndex) => {
                    const games = samples[index]!.map((sample) => sample[environmentIndex]!);
                    return {
                        ...environment,
                        games: games.length,
                        wins: games.filter(({ score }) => score === 1).length,
                        draws: games.filter(({ score }) => score === 0.5).length,
                        losses: games.filter(({ score }) => score === 0).length,
                        meanScore: mean(games.map(({ score }) => score)),
                    };
                },
            ),
        };
    });
    return {
        comparison,
        seeds,
        environments: DEFAULT_CONTINUATION_ENVIRONMENTS.map((environment) => ({ ...environment })),
        outcomes,
        elapsedMs: performance.now() - startedAt,
        workUnits: samples.flat(2).reduce((sum, outcome) => sum + outcome.workUnits, 0),
        note: "Score : victoire 1, nul 0,5, défaite 0. Intervalle simultané conservateur sous hypothèse de seeds indépendantes sur le regret relatif à la meilleure action observée ; il ne démontre pas l'optimalité. Une erreur confirmée est limitée à une fin de tour alors qu'une attaque légale gagne immédiatement ; les autres classifications restent des suspicions conditionnelles sans diagnostic causal. Après la première action, les décisions du joueur utilisent la politique et les poids du scénario d’origine. Les premières réponses adverses sont celles réellement jouées après le reste du tour et le jet adverse, pas les réponses anticipées par la recherche. Les mêmes seeds ne garantissent pas les mêmes tirages après divergence des branches. Tous les couples profil / moteur sont testés ; les decks restent fixes.",
    };
}
