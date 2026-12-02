import type { PlayerId } from "../types/GameTypes";
import type { BotEngineType } from "../game/botConfiguration";
import { BOT_ENGINE_TYPES } from "./engines";
import { evaluateStrategicStateDecomposed, type StrategicEvaluationBreakdown } from "../game/ai";
import { opposingPlayer } from "../game/matchRules";
import type { DecisionSearchSummary, DecisionTraceSnapshot, TacticalDecisionTrace } from "./types";
import { restoreDecisionPosition, strategicContext } from "./decisionReplay";
import { decisionActionIdentity } from "./decisionActionIdentity";
import { createStrategicSnapshot } from "./matchState";
import { applyStrategicAction, generateLegalStrategicActions } from "./strategicActions";
import { chooseStrategicAction } from "./strategicDecision";
import { describeAction } from "./strategicDecisionTrace";
import type { StrategicBotAction, StrategicDecisionContext } from "./strategicTypes";

export interface ExaminedOpponentAction {
    readonly rootAction: string;
    readonly rootDescription: string;
    readonly selectedRoot: boolean;
    readonly action: string;
    readonly description: string;
    readonly player: PlayerId;
    readonly reserves: DecisionTraceSnapshot["state"]["reserves"][1];
    readonly value: number;
    readonly legalInHypotheticalState: boolean;
}

export interface ComparedEngineDecision {
    readonly engine: BotEngineType;
    readonly effectiveEngine: BotEngineType;
    readonly action: string;
    readonly actionDescription: string;
    readonly candidates: TacticalDecisionTrace["candidates"];
    readonly searchScore?: number;
    readonly searchSummary?: DecisionSearchSummary;
    readonly principalVariation?: TacticalDecisionTrace["principalVariation"];
    readonly searchConfiguration?: TacticalDecisionTrace["searchConfiguration"];
    readonly performance?: TacticalDecisionTrace["performance"];
    readonly examinedOpponentActions?: readonly ExaminedOpponentAction[];
    readonly immediate?: {
        readonly opponentBaseDamage: number;
        readonly ownBaseDamage: number;
        readonly kills: number;
        readonly losses: number;
        readonly reservesAfter: DecisionTraceSnapshot["state"]["reserves"][1];
        readonly winner: PlayerId | null;
        readonly evaluation?: StrategicEvaluationBreakdown;
    };
}

export interface DecisionEngineComparison {
    readonly snapshotVersion: number;
    readonly matchId: number;
    readonly seed: number;
    readonly turn: number;
    readonly player: PlayerId;
    readonly sameInitialState: true;
    readonly decisions: readonly ComparedEngineDecision[];
}

const ENGINE_TYPES = BOT_ENGINE_TYPES;

export function compareDecisionEngines(
    snapshot: DecisionTraceSnapshot,
    options?: { ignoreTimeLimit?: boolean },
): DecisionEngineComparison {
    const decisions = ENGINE_TYPES.map((engine) => {
        const restored = restoreDecisionPosition(snapshot);
        const { state } = restored;
        state.engines = {
            ...(snapshot.state.engines ?? { 1: "heuristic", 2: "heuristic" }),
            [snapshot.player]: engine,
        };
        state.expectiminimax = engine === "minimax" || engine === "hybrid";
        state.decisionTraceLevel = "detailed";
        state.decisionTraces = [];
        const context = strategicContext(restored);
        const examined = new Map<
            string,
            {
                rootAction: StrategicBotAction;
                context: StrategicDecisionContext;
                action: StrategicBotAction;
                value: number;
            }[]
        >();
        context.onOpponentSearchAction = (rootAction, branch, action, value) => {
            if (!Number.isFinite(value)) return;
            const key = decisionActionIdentity(rootAction);
            const entries = examined.get(key) ?? [];
            if (entries.length < 8) entries.push({ rootAction, context: branch, action, value });
            examined.set(key, entries);
        };
        const selected = chooseStrategicAction(context, snapshot.player, options);
        const trace = state.decisionTraces?.at(-1);
        const examinedOpponentActions = [...examined.entries()].flatMap(([rootIdentity, entries]) =>
            entries.map(({ rootAction, context: branch, action, value }) => {
                const player = branch.state.currentPlayer;
                const identity = decisionActionIdentity(action);
                const legal = generateLegalStrategicActions(
                    { ...branch, performance: undefined, shouldStop: undefined },
                    player,
                );
                return {
                    rootAction: rootIdentity,
                    rootDescription: describeAction(rootAction),
                    selectedRoot: rootIdentity === decisionActionIdentity(selected),
                    action: identity,
                    description: describeAction(action),
                    player,
                    reserves: { ...branch.state.reserves[player] },
                    value,
                    legalInHypotheticalState: legal.some(
                        (candidate) => decisionActionIdentity(candidate) === identity,
                    ),
                };
            }),
        );
        const next = selected ? applyStrategicAction(context, state, selected) : null;
        if (selected && !next) throw new Error("L’action choisie ne peut pas être appliquée.");
        const opponent = opposingPlayer(snapshot.player);
        const evaluationConfiguration = state.evaluationConfiguration;
        const immediate = next
            ? {
                  opponentBaseDamage: state.health[opponent] - next.health[opponent],
                  ownBaseDamage: state.health[snapshot.player] - next.health[snapshot.player],
                  kills:
                      next.statistics[snapshot.player].monstersKilled -
                      state.statistics[snapshot.player].monstersKilled,
                  losses:
                      next.statistics[snapshot.player].monstersLost -
                      state.statistics[snapshot.player].monstersLost,
                  reservesAfter: { ...next.reserves[snapshot.player] },
                  winner: next.winner,
                  ...(evaluationConfiguration?.mode === "decomposed"
                      ? {
                            evaluation: evaluateStrategicStateDecomposed(
                                createStrategicSnapshot(next, restored.board, snapshot.player),
                                evaluationConfiguration,
                            ),
                        }
                      : {}),
              }
            : undefined;
        return {
            engine,
            effectiveEngine:
                snapshot.state.profiles[snapshot.player] === "greedy" ? "heuristic" : engine,
            action: decisionActionIdentity(selected),
            actionDescription: selected ? describeAction(selected) : "Fin du tour",
            candidates: trace?.candidates ?? [],
            ...(immediate ? { immediate } : {}),
            ...(trace?.searchScore === undefined ? {} : { searchScore: trace.searchScore }),
            ...(trace?.searchSummary === undefined ? {} : { searchSummary: trace.searchSummary }),
            ...(trace?.principalVariation === undefined
                ? {}
                : { principalVariation: trace.principalVariation }),
            ...(trace?.searchConfiguration === undefined
                ? {}
                : { searchConfiguration: trace.searchConfiguration }),
            ...(trace?.performance === undefined ? {} : { performance: trace.performance }),
            ...(examinedOpponentActions.length ? { examinedOpponentActions } : {}),
        };
    });

    return {
        snapshotVersion: snapshot.schemaVersion,
        matchId: snapshot.matchId,
        seed: snapshot.seed,
        turn: snapshot.turn,
        player: snapshot.player,
        sameInitialState: true,
        decisions,
    };
}
