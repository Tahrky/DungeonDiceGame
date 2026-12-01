import { isPlainRecord } from "../utils/guards";
import type { GameConfiguration } from "./gameConfiguration";
import type { CandidateDiversificationOptions } from "../simulation/strategicTypes";
import {
    DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
    STRATEGIC_EVALUATION_COMPONENTS,
    type StrategicEvaluationConfiguration,
    type StrategicEvaluationWeights,
} from "./ai";
import {
    getSearchOptimizationMode,
    SEARCH_OPTIMIZATION_MODES,
    type SearchOptimizationMode,
    type SearchOptimizationOptions,
} from "../simulation/searchOptimizations";

export type BotEngineType = "heuristic" | "minimax" | "hybrid";

export interface BotDecisionOptions {
    completeAttackPhases?: boolean;
    broaderAttackCandidates?: boolean;
    movementAttackCombos?: boolean;
    nextTurnDiceExpectation?: boolean;
    summonPlacementPairs?: boolean;
    expectiminimax?: boolean;
    expectiminimaxMaxDepth?: number;
    expectiminimaxBranchWidth?: number;
    expectiminimaxNodeBudget?: number;
    strategicTimeBudgetMs?: number;
    adaptiveSearchEnabled?: boolean;
    adaptiveDepthEnabled?: boolean;
    adaptiveWidthEnabled?: boolean;
    adaptiveBudgetEnabled?: boolean;
    maxAdaptiveNodeBudget?: number;
    reservedCriticalNodes?: number;
    maxStrategicActionsPerTurn?: number;
    quiescenceEnabled?: boolean;
    quiescenceMaxDepth?: number;
    quiescenceNodeBudget?: number;
    engine1?: BotEngineType;
    engine2?: BotEngineType;
    searchOptimizations?: Partial<SearchOptimizationOptions>;
    searchOptimizationMode?: SearchOptimizationMode;
    candidateDiversification?: Partial<CandidateDiversificationOptions>;
    evaluationConfiguration?: StrategicEvaluationConfiguration;
}

const OPTION_KEYS = new Set([
    "completeAttackPhases",
    "broaderAttackCandidates",
    "movementAttackCombos",
    "nextTurnDiceExpectation",
    "summonPlacementPairs",
    "expectiminimax",
    "expectiminimaxMaxDepth",
    "expectiminimaxBranchWidth",
    "expectiminimaxNodeBudget",
    "strategicTimeBudgetMs",
    "adaptiveSearchEnabled",
    "adaptiveDepthEnabled",
    "adaptiveWidthEnabled",
    "adaptiveBudgetEnabled",
    "maxAdaptiveNodeBudget",
    "reservedCriticalNodes",
    "maxStrategicActionsPerTurn",
    "quiescenceEnabled",
    "quiescenceMaxDepth",
    "quiescenceNodeBudget",
    "engine1",
    "engine2",
    "searchOptimizations",
    "searchOptimizationMode",
    "candidateDiversification",
    "evaluationConfiguration",
]);

export function parseBotDecisionOptions(value: unknown): BotDecisionOptions | null {
    if (!isPlainRecord(value)) {
        return null;
    }
    for (const [key, option] of Object.entries(value)) {
        if (!OPTION_KEYS.has(key)) return null;
        if (key === "searchOptimizations") {
            if (!isPlainRecord(option)) return null;
            const validKeys = new Set([
                "moveOrdering",
                "principalVariation",
                "killerMoves",
                "historyHeuristic",
                "transpositionTable",
                "evaluationCache",
                "lateMoveReduction",
                "equivalentActions",
                "candidateDiversification",
                "opponentModel",
            ]);
            if (
                Object.entries(option).some(([optimization, enabled]) => {
                    if (!validKeys.has(optimization)) return true;
                    if (optimization === "opponentModel") {
                        return (
                            enabled !== "adversarial" &&
                            enabled !== "probabilistic" &&
                            enabled !== "robust"
                        );
                    }
                    return typeof enabled !== "boolean";
                })
            ) {
                return null;
            }
            continue;
        }
        if (key === "searchOptimizationMode") {
            if (!SEARCH_OPTIMIZATION_MODES.includes(option as SearchOptimizationMode)) return null;
            continue;
        }
        if (key === "candidateDiversification") {
            if (!isPlainRecord(option)) return null;
            const validKeys = new Set([
                "enabled",
                "minCategories",
                "maxCandidatesPerCategory",
                "protectTacticalActions",
                "categoryPriority",
            ]);
            for (const [name, setting] of Object.entries(option)) {
                if (!validKeys.has(name)) return null;
                if (
                    (name === "minCategories" || name === "maxCandidatesPerCategory") &&
                    (!Number.isInteger(setting) || (setting as number) < 1)
                ) {
                    return null;
                }
                if (
                    (name === "enabled" || name === "protectTacticalActions") &&
                    typeof setting !== "boolean"
                ) {
                    return null;
                }
                if (
                    name === "categoryPriority" &&
                    (!Array.isArray(setting) ||
                        setting.some(
                            (category) =>
                                ![
                                    "defense",
                                    "tactical",
                                    "attack",
                                    "movement",
                                    "summon",
                                    "convert",
                                ].includes(category),
                        ))
                ) {
                    return null;
                }
            }
            continue;
        }
        if (key === "evaluationConfiguration") {
            if (!isPlainRecord(option)) return null;
            if (option.mode !== "historical" && option.mode !== "decomposed") return null;
            if (!isPlainRecord(option.weights)) return null;
            const weights = option.weights;
            if (
                Object.entries(weights).some(
                    ([component, weight]) =>
                        !STRATEGIC_EVALUATION_COMPONENTS.includes(
                            component as (typeof STRATEGIC_EVALUATION_COMPONENTS)[number],
                        ) ||
                        typeof weight !== "number" ||
                        !Number.isFinite(weight) ||
                        weight < 0,
                )
            ) {
                return null;
            }
            if (
                !Array.isArray(option.enabledComponents) ||
                option.enabledComponents.some(
                    (component) =>
                        !STRATEGIC_EVALUATION_COMPONENTS.includes(
                            component as (typeof STRATEGIC_EVALUATION_COMPONENTS)[number],
                        ),
                )
            ) {
                return null;
            }
            if (
                option.contextFeatures !== undefined &&
                (!isPlainRecord(option.contextFeatures) ||
                    Object.entries(option.contextFeatures).some(
                        ([feature, enabled]) =>
                            ![
                                "territory",
                                "roles",
                                "synergies",
                                "nonLinearBase",
                                "contextualRisk",
                                "endgameAcceleration",
                            ].includes(feature) || typeof enabled !== "boolean",
                    ))
            ) {
                return null;
            }
            if (
                option.contextCacheMode !== undefined &&
                option.contextCacheMode !== "off" &&
                option.contextCacheMode !== "on" &&
                option.contextCacheMode !== "verify"
            ) {
                return null;
            }
            continue;
        }
        if (key === "engine1" || key === "engine2") {
            if (option !== "heuristic" && option !== "minimax" && option !== "hybrid") return null;
            continue;
        }
        if (
            key === "expectiminimaxMaxDepth" ||
            key === "expectiminimaxBranchWidth" ||
            key === "expectiminimaxNodeBudget" ||
            key === "strategicTimeBudgetMs" ||
            key === "maxAdaptiveNodeBudget" ||
            key === "reservedCriticalNodes" ||
            key === "maxStrategicActionsPerTurn" ||
            key === "quiescenceMaxDepth" ||
            key === "quiescenceNodeBudget"
        ) {
            if (
                !Number.isInteger(option) ||
                (option as number) < (key === "reservedCriticalNodes" ? 0 : 1)
            ) {
                return null;
            }
        } else if (typeof option !== "boolean") {
            return null;
        }
    }
    return {
        ...(value.completeAttackPhases === undefined
            ? {}
            : { completeAttackPhases: value.completeAttackPhases === true }),
        ...(value.broaderAttackCandidates === undefined
            ? {}
            : { broaderAttackCandidates: value.broaderAttackCandidates === true }),
        ...(value.movementAttackCombos === undefined
            ? {}
            : { movementAttackCombos: value.movementAttackCombos === true }),
        ...(value.nextTurnDiceExpectation === undefined
            ? {}
            : { nextTurnDiceExpectation: value.nextTurnDiceExpectation === true }),
        ...(value.summonPlacementPairs === undefined
            ? {}
            : { summonPlacementPairs: value.summonPlacementPairs === true }),
        ...(value.expectiminimax === undefined
            ? {}
            : { expectiminimax: value.expectiminimax === true }),
        ...(value.expectiminimaxMaxDepth === undefined
            ? {}
            : { expectiminimaxMaxDepth: value.expectiminimaxMaxDepth as number }),
        ...(value.expectiminimaxBranchWidth === undefined
            ? {}
            : { expectiminimaxBranchWidth: value.expectiminimaxBranchWidth as number }),
        ...(value.expectiminimaxNodeBudget === undefined
            ? {}
            : { expectiminimaxNodeBudget: value.expectiminimaxNodeBudget as number }),
        ...(value.strategicTimeBudgetMs === undefined
            ? {}
            : { strategicTimeBudgetMs: value.strategicTimeBudgetMs as number }),
        ...(value.adaptiveSearchEnabled === undefined
            ? {}
            : { adaptiveSearchEnabled: value.adaptiveSearchEnabled === true }),
        ...(value.adaptiveDepthEnabled === undefined
            ? {}
            : { adaptiveDepthEnabled: value.adaptiveDepthEnabled === true }),
        ...(value.adaptiveWidthEnabled === undefined
            ? {}
            : { adaptiveWidthEnabled: value.adaptiveWidthEnabled === true }),
        ...(value.adaptiveBudgetEnabled === undefined
            ? {}
            : { adaptiveBudgetEnabled: value.adaptiveBudgetEnabled === true }),
        ...(value.maxAdaptiveNodeBudget === undefined
            ? {}
            : { maxAdaptiveNodeBudget: value.maxAdaptiveNodeBudget as number }),
        ...(value.reservedCriticalNodes === undefined
            ? {}
            : { reservedCriticalNodes: value.reservedCriticalNodes as number }),
        ...(value.maxStrategicActionsPerTurn === undefined
            ? {}
            : { maxStrategicActionsPerTurn: value.maxStrategicActionsPerTurn as number }),
        ...(value.quiescenceEnabled === undefined
            ? {}
            : { quiescenceEnabled: value.quiescenceEnabled === true }),
        ...(value.quiescenceMaxDepth === undefined
            ? {}
            : { quiescenceMaxDepth: value.quiescenceMaxDepth as number }),
        ...(value.quiescenceNodeBudget === undefined
            ? {}
            : { quiescenceNodeBudget: value.quiescenceNodeBudget as number }),
        ...(value.engine1 === undefined ? {} : { engine1: value.engine1 as BotEngineType }),
        ...(value.engine2 === undefined ? {} : { engine2: value.engine2 as BotEngineType }),
        ...(value.searchOptimizations === undefined
            ? {}
            : {
                  searchOptimizations:
                      value.searchOptimizations as Partial<SearchOptimizationOptions>,
              }),
        ...(value.searchOptimizationMode === undefined
            ? {}
            : { searchOptimizationMode: value.searchOptimizationMode as SearchOptimizationMode }),
        ...(value.candidateDiversification === undefined
            ? {}
            : {
                  candidateDiversification:
                      value.candidateDiversification as Partial<CandidateDiversificationOptions>,
              }),
        ...(value.evaluationConfiguration === undefined
            ? {}
            : {
                  evaluationConfiguration: {
                      mode: (value.evaluationConfiguration as StrategicEvaluationConfiguration)
                          .mode,
                      weights: {
                          ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
                          ...(value.evaluationConfiguration as StrategicEvaluationConfiguration)
                              .weights,
                      } as StrategicEvaluationWeights,
                      enabledComponents: [
                          ...(value.evaluationConfiguration as StrategicEvaluationConfiguration)
                              .enabledComponents,
                      ],
                      ...((value.evaluationConfiguration as StrategicEvaluationConfiguration)
                          .contextFeatures
                          ? {
                                contextFeatures: {
                                    ...(
                                        value.evaluationConfiguration as StrategicEvaluationConfiguration
                                    ).contextFeatures!,
                                },
                            }
                          : {}),
                      ...((value.evaluationConfiguration as StrategicEvaluationConfiguration)
                          .contextCacheMode
                          ? {
                                contextCacheMode: (
                                    value.evaluationConfiguration as StrategicEvaluationConfiguration
                                ).contextCacheMode,
                            }
                          : {}),
                  },
              }),
    };
}

export function createBotDecisionSettings(
    configuration: GameConfiguration,
    options: BotDecisionOptions,
) {
    return {
        completeAttackPhases: options.completeAttackPhases === true,
        broaderAttackCandidates: options.broaderAttackCandidates === true,
        movementAttackCombos: options.movementAttackCombos === true,
        summonPlacementPairs: options.summonPlacementPairs === true,
        nextTurnDice: options.nextTurnDiceExpectation
            ? {
                  count: configuration.diceCount,
                  removeInvocationDiceWhenNoMonsters:
                      configuration.removeInvocationDiceWhenNoMonsters,
                  maxMonstersPerPlayer: configuration.maxMonstersPerPlayer,
              }
            : undefined,
        expectiminimax: options.expectiminimax !== false,
        expectiminimaxConfig: {
            maxDepth: options.expectiminimaxMaxDepth ?? 2,
            branchWidth: options.expectiminimaxBranchWidth ?? 5,
            nodeBudget: options.expectiminimaxNodeBudget ?? 250,
        },
        strategicTimeBudgetMs: options.strategicTimeBudgetMs,
        adaptiveSearchEnabled: options.adaptiveSearchEnabled ?? true,
        adaptiveDepthEnabled: options.adaptiveDepthEnabled ?? true,
        adaptiveWidthEnabled: options.adaptiveWidthEnabled ?? true,
        adaptiveBudgetEnabled: options.adaptiveBudgetEnabled ?? true,
        maxAdaptiveNodeBudget: options.maxAdaptiveNodeBudget,
        reservedCriticalNodes: options.reservedCriticalNodes,
        maxStrategicActionsPerTurn: options.maxStrategicActionsPerTurn ?? 24,
        quiescenceEnabled:
            options.searchOptimizationMode === "all" ||
            options.searchOptimizationMode === "phase1" ||
            options.searchOptimizationMode === "diversification" ||
            options.searchOptimizationMode === "diversification-lmr" ||
            options.searchOptimizationMode === "diversification-killer-history" ||
            options.searchOptimizationMode === "diversification-all"
                ? false
                : options.searchOptimizationMode === "all-quiescence" ||
                    options.searchOptimizationMode === "diversification-quiescence"
                  ? true
                  : (options.quiescenceEnabled ?? true),
        quiescenceMaxDepth: options.quiescenceMaxDepth ?? 1,
        quiescenceNodeBudget: options.quiescenceNodeBudget ?? 40,
        searchOptimizations: options.searchOptimizationMode
            ? {
                  ...getSearchOptimizationMode(options.searchOptimizationMode),
                  ...options.searchOptimizations,
              }
            : options.searchOptimizations,
        candidateDiversification: options.candidateDiversification,
        evaluationConfiguration: options.evaluationConfiguration,
    };
}
