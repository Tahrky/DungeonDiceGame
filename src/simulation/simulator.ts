import { getDefaultBoard, type BoardDefinition } from "../game/boards";
import { createBotDecisionSettings, parseBotDecisionOptions } from "../game/botConfiguration";
import {
    chooseBotTactic,
    DEFAULT_BOT_STRATEGY_WEIGHTS,
    parseBotStrategyWeightMap,
} from "../game/botStrategy";
import { createEmptyDiceReserve } from "../game/diceResources";
import { getDefaultGameConfiguration, type GameConfiguration } from "../game/gameConfiguration";
import { byPlayer, opposingPlayer } from "../game/matchRules";
import { getMonsterSymbol, getUniqueMonsterSymbols } from "../game/monsterSymbols";
import {
    createMatchRandomStreams,
    createSeededRandom,
    type MatchRandomStreams,
} from "../game/random";
import type { Monster, PlacedMonster, PlayerId } from "../types/GameTypes";
import { isPlainRecord } from "../utils/guards";
import { beginTurn } from "./combat";
import { buildMatchBoard } from "./finalBoard";
import { createStats, type MatchState } from "./matchState";
import { playPlayerTurn, type PlayerTurnContext } from "./playerTurn";
import { configurePlayerSearch } from "./playerSearchSettings";
import { chooseDeck } from "./strategies";
import { clearPhysicalActionCache } from "./strategicActions";
import { createTrainingFingerprint } from "./training/versioning";
import {
    BOT_PROFILES,
    type BotProfile,
    type FinalMonster,
    type MatchResult,
    type SimulationBatchResult,
    type SimulationOptions,
} from "./types";

const DECK_SEED_SALTS: Record<PlayerId, number> = { 1: 0x9e3779b9, 2: 0x85ebca6b };

function resolveDeck(
    deck: readonly string[],
    monstersById: ReadonlyMap<string, Monster>,
): Monster[] {
    return deck.map((id) => {
        const monster = monstersById.get(id);
        if (!monster) throw new Error(`Monstre inconnu dans le deck : ${id}`);
        return monster;
    });
}

export function createInitialState(
    options: SimulationOptions,
    configuration: GameConfiguration,
    startingPlayer: PlayerId,
    strategyWeights: MatchState["strategyWeights"],
    randomStreams: MatchRandomStreams,
): MatchState {
    const profiles: Record<PlayerId, BotProfile> = { 1: options.profile1, 2: options.profile2 };
    const decisionTraceLevel =
        options.decisionTraceLevel ?? (options.recordDecisionTraces ? "light" : "none");
    return {
        turn: 1,
        maxTurns: options.maxTurns,
        currentPlayer: startingPlayer,
        startingPlayer,
        debug: options.debug ?? false,
        recordHistory: options.lightweight !== true || options.debug === true,
        ...(options.aggregate ? { recordHistory: false } : {}),
        protectFirstDeployment: configuration.protectFirstDeployment,
        startingTerritory: configuration.startingTerritory,
        ...createBotDecisionSettings(configuration, options),
        strategyWeights,
        decisionTraces: decisionTraceLevel === "none" ? undefined : [],
        decisionTraceLevel,
        profiles,
        engines: byPlayer((player) =>
            player === 1 ? (options.engine1 ?? "heuristic") : (options.engine2 ?? "heuristic"),
        ),
        tactics: byPlayer(
            (player) => chooseBotTactic(profiles[player], profiles[opposingPlayer(player)]).tactic,
        ),
        allowBaseAttackOnSummonTurn: configuration.allowBaseAttackOnSummonTurn,
        winner: null,
        finishReason: "turnLimit",
        health: byPlayer(() => configuration.initialPlayerHealth),
        reserves: byPlayer(() => createEmptyDiceReserve()),
        monsters: [],
        movementStagnation: {},
        attacksThisTurn: byPlayer(() => false),
        history: [],
        statistics: byPlayer(() => createStats()),
        nextMonsterId: 1,
        monstersKilledForVictory: configuration.monstersKilledForVictory,
        actionRandom: randomStreams.actions,
    };
}

function toFinalMonster(
    monster: PlacedMonster,
    monsterSymbols: ReadonlyMap<string, string>,
): FinalMonster {
    return {
        id: monster.id,
        monsterId: monster.monster.id,
        name: monster.monster.name,
        symbol: getMonsterSymbol(monsterSymbols, monster.monster.id),
        owner: monster.owner,
        hp: monster.currentHp,
        maxHp: monster.monster.hp,
        position: monster.position,
        cells: monster.cells,
        statusEffects: monster.statusEffects,
        isCamouflaged: monster.isCamouflaged === true,
        ...(monster.turnBuffs === undefined ? {} : { turnBuffs: monster.turnBuffs }),
    };
}

function createMatch(
    id: number,
    seed: number,
    startingPlayer: PlayerId,
    options: SimulationOptions,
    configuration: GameConfiguration,
    board: BoardDefinition,
    monstersById: ReadonlyMap<string, Monster>,
    monsterSymbols: ReadonlyMap<string, string>,
): MatchResult {
    const optionDecks = { 1: options.deck1, 2: options.deck2 };
    const optionProfiles = { 1: options.profile1, 2: options.profile2 };
    const strategyWeights = byPlayer(
        (player) =>
            options.strategyWeights?.[optionProfiles[player]] ?? DEFAULT_BOT_STRATEGY_WEIGHTS,
    );
    const decks = byPlayer(
        (player) =>
            optionDecks[player] ??
            chooseDeck(
                configuration.monsters,
                optionProfiles[player],
                configuration.deckSize,
                createSeededRandom((seed ^ DECK_SEED_SALTS[player]) >>> 0),
                strategyWeights[player],
            ),
    );
    const randomStreams = createMatchRandomStreams(seed);
    const state = createInitialState(
        options,
        configuration,
        startingPlayer,
        strategyWeights,
        randomStreams,
    );
    if (options.decisionTraceLevel === "full" && id !== 1) {
        state.decisionTraceLevel = "light";
    }
    if (options.decisionTraceLevel === "full" && id === 1) {
        state.traceMatch = {
            id,
            seed,
            decks: { 1: [...decks[1]], 2: [...decks[2]] },
            options: structuredClone(options),
        };
    }
    const context: PlayerTurnContext = {
        state,
        configuration,
        board,
        random: randomStreams.dice,
        decks,
        deckMonsters: byPlayer((player) => resolveDeck(decks[player], monstersById)),
        strategyWeights,
    };
    const turnOrder = [startingPlayer, opposingPlayer(startingPlayer)] as const;
    const turnDurationsMs = options.measureTurnDurations
        ? byPlayer(() => [] as number[])
        : undefined;

    for (let turn = 1; turn <= options.maxTurns && state.winner === null; turn++) {
        state.turn = turn;
        for (const player of turnOrder) {
            if (state.winner !== null) break;
            if (turn > 1 || player !== startingPlayer) beginTurn(state, configuration, player);
            else state.currentPlayer = player;
            if (state.winner !== null) break;
            configurePlayerSearch(state, options, player);
            const startedAt = turnDurationsMs ? performance.now() : 0;
            playPlayerTurn(context, player);
            if (turnDurationsMs) turnDurationsMs[player].push(performance.now() - startedAt);
        }
    }

    const compactOutput = options.lightweight === true && options.debug !== true;
    return {
        id,
        seed,
        startingPlayer,
        profiles: state.profiles,
        engines: state.engines,
        decks,
        winner: state.winner,
        finishReason: state.finishReason,
        turns: state.turn,
        playerHealth: state.health,
        statistics: state.statistics,
        ...(compactOutput
            ? {}
            : {
                  finalBoard: buildMatchBoard(board, state, monsterSymbols, configuration.monsters),
                  finalMonsters: state.monsters.map((monster) =>
                      toFinalMonster(monster, monsterSymbols),
                  ),
              }),
        remainingResources: state.reserves,
        ...(compactOutput ? {} : { history: state.history }),
        ...(state.decisionTraces === undefined ? {} : { decisionTraces: state.decisionTraces }),
        ...(turnDurationsMs ? { turnDurationsMs } : {}),
    };
}

function validateSimulationOptions(options: SimulationOptions, startIndex: number): void {
    if (
        options.decisionTraceLevel !== undefined &&
        !["none", "light", "detailed", "full"].includes(options.decisionTraceLevel)
    ) {
        throw new RangeError("Le niveau de trace de décision est invalide.");
    }
    if (
        options.enginePairs !== undefined &&
        options.enginePairs.some(
            ({ engine1, engine2 }) =>
                !["heuristic", "minimax", "hybrid", "mcts"].includes(engine1) ||
                !["heuristic", "minimax", "hybrid", "mcts"].includes(engine2),
        )
    ) {
        throw new RangeError("Une confrontation contient un moteur invalide.");
    }
    if (
        options.measureTurnDurations !== undefined &&
        typeof options.measureTurnDurations !== "boolean"
    ) {
        throw new RangeError("L’option de mesure des tours est invalide.");
    }
    if (options.lightweight !== undefined && typeof options.lightweight !== "boolean") {
        throw new RangeError("L’option de simulation légère est invalide.");
    }
    if (options.aggregate !== undefined && typeof options.aggregate !== "boolean") {
        throw new RangeError("L’option de simulation agrégée est invalide.");
    }
    if (
        options.strategicTimeBudgetMs !== undefined &&
        (!Number.isInteger(options.strategicTimeBudgetMs) || options.strategicTimeBudgetMs < 1)
    ) {
        throw new RangeError("Le budget temporel stratégique est invalide.");
    }
    if (
        (options.experimentalRouteProgress !== undefined &&
            typeof options.experimentalRouteProgress !== "boolean") ||
        (options.antiStagnationEnabled !== undefined &&
            typeof options.antiStagnationEnabled !== "boolean") ||
        (options.antiStagnationThreshold !== undefined &&
            ![2, 3, 4].includes(options.antiStagnationThreshold)) ||
        (options.antiStagnationIntensity !== undefined &&
            (!Number.isFinite(options.antiStagnationIntensity) ||
                options.antiStagnationIntensity < 0))
    ) {
        throw new RangeError("Les options expérimentales de progression sont invalides.");
    }
    const mctsSettings = Object.fromEntries(
        Object.entries(options).filter(
            ([key]) => key.startsWith("mcts") || key.startsWith("progressiveWidening"),
        ),
    );
    if (parseBotDecisionOptions(mctsSettings) === null) {
        throw new RangeError("La configuration MCTS est invalide.");
    }
    if (options.playerOptions !== undefined) {
        const players: unknown = options.playerOptions;
        if (
            !isPlainRecord(players) ||
            Object.entries(players).some(
                ([player, value]) =>
                    (player !== "1" && player !== "2") ||
                    !isPlainRecord(value) ||
                    Object.entries(value).some(([key, enabled]) =>
                        key === "movementAttackCombos" ||
                        key === "summonPlacementPairs" ||
                        key === "expectiminimax" ||
                        key === "adaptiveSearchEnabled" ||
                        key === "adaptiveDepthEnabled" ||
                        key === "adaptiveWidthEnabled" ||
                        key === "adaptiveBudgetEnabled" ||
                        key === "progressiveWideningEnabled" ||
                        key === "mctsUseHeuristicPriors" ||
                        key === "experimentalRouteProgress" ||
                        key === "antiStagnationEnabled"
                            ? typeof enabled !== "boolean"
                            : key === "antiStagnationThreshold"
                              ? typeof enabled !== "number" ||
                                ![2, 3, 4].includes(enabled)
                              : key === "antiStagnationIntensity"
                                ? typeof enabled !== "number" ||
                                  !Number.isFinite(enabled) ||
                                  enabled < 0
                            : key === "mctsSelectionPolicy"
                            ? enabled !== "uct" && enabled !== "puct"
                            : key === "mctsRolloutPolicy"
                            ? !["random", "heuristic", "epsilonGreedy", "softmax"].includes(
                                  String(enabled),
                              )
                            : key === "mctsRewardMode"
                            ? enabled !== "heuristic" && enabled !== "terminalOnly"
                            : key === "evaluationConfiguration"
                              ? parseBotDecisionOptions({ evaluationConfiguration: enabled }) ===
                                null
                            : key === "mctsExplorationConstant" ||
                                key === "mctsRolloutEpsilon" ||
                                key === "mctsRolloutTemperature" ||
                                key === "mctsRewardScale" ||
                                key === "mctsCPuct" ||
                                key === "progressiveWideningK" ||
                                key === "progressiveWideningAlpha"
                              ? typeof enabled !== "number" ||
                                !Number.isFinite(enabled) ||
                                enabled < 0 ||
                                ((key === "mctsRolloutEpsilon" ||
                                    key === "progressiveWideningAlpha") &&
                                    enabled > 1) ||
                                ((key === "mctsRolloutTemperature" || key === "mctsRewardScale") &&
                                    enabled <= 0)
                              : key === "expectiminimaxMaxDepth" ||
                                  key === "expectiminimaxBranchWidth" ||
                                  key === "expectiminimaxNodeBudget" ||
                                  key === "strategicTimeBudgetMs" ||
                                  key === "maxAdaptiveNodeBudget" ||
                                key === "reservedCriticalNodes" ||
                                key === "mctsMaxIterations" ||
                                key === "mctsTimeBudgetMs" ||
                                key === "mctsMaxTreeNodes" ||
                                key === "mctsRolloutMaxTurns" ||
                                key === "mctsRolloutMaxActions" ||
                                key === "progressiveWideningInitialWidth"
                                ? !Number.isInteger(enabled) ||
                                (enabled as number) <
                                    (key === "reservedCriticalNodes" ||
                                    key === "mctsMaxIterations" ||
                                    key === "mctsTimeBudgetMs"
                                        ? 0
                                        : 1)
                                : true,
                    ),
            )
        ) {
            throw new RangeError("Les options de simulation par joueur sont invalides.");
        }
    }
    if (!Number.isInteger(options.games) || options.games < 1) {
        throw new RangeError("Le nombre de matchs doit être un entier positif.");
    }
    if (!Number.isInteger(options.maxTurns) || options.maxTurns < 1) {
        throw new RangeError("La limite de tours doit être un entier positif.");
    }
    if (options.strategyWeights && !parseBotStrategyWeightMap(options.strategyWeights)) {
        throw new RangeError("Les poids stratégiques sont invalides.");
    }
    if (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 0xffff_ffff) {
        throw new RangeError("La seed doit être un entier non signé de 32 bits.");
    }
    if (
        options.profilePairs?.length === 0 ||
        options.profilePairs?.some(
            ({ profile1, profile2 }) =>
                !BOT_PROFILES.includes(profile1) || !BOT_PROFILES.includes(profile2),
        )
    ) {
        throw new RangeError("La liste des confrontations entre profils est invalide.");
    }
    if (!Number.isSafeInteger(startIndex) || startIndex < 0) {
        throw new RangeError("L’index de départ doit être un entier non négatif.");
    }
}

type MatchSummaryInput = Pick<MatchResult, "winner" | "turns" | "startingPlayer" | "profiles">;

function summarizeMatches(matches: readonly MatchSummaryInput[]): SimulationBatchResult["summary"] {
    const wins: Record<PlayerId, number> = { 1: 0, 2: 0 };
    const winsByStartingPlayer: Record<PlayerId, number> = { 1: 0, 2: 0 };
    const winsByProfile: Partial<Record<BotProfile, number>> = {};
    let draws = 0;
    let totalTurns = 0;
    for (const match of matches) {
        totalTurns += match.turns;
        if (match.winner === null) {
            draws++;
            continue;
        }
        wins[match.winner]++;
        if (match.winner === match.startingPlayer) winsByStartingPlayer[match.startingPlayer]++;
        const winnerProfile = match.profiles[match.winner];
        winsByProfile[winnerProfile] = (winsByProfile[winnerProfile] ?? 0) + 1;
    }
    return {
        matches: matches.length,
        wins,
        winsByStartingPlayer,
        draws,
        averageTurns: totalTurns / matches.length,
        winsByProfile,
    };
}

export function runSimulations(
    options: SimulationOptions,
    configuration = getDefaultGameConfiguration(),
    board = getDefaultBoard(),
    startIndex = 0,
    onMatchComplete?: (completedMatches: number) => void,
): SimulationBatchResult {
    validateSimulationOptions(options, startIndex);
    clearPhysicalActionCache();

    const monstersById = new Map<string, Monster>();
    for (const monster of configuration.monsters) {
        if (!monstersById.has(monster.id)) monstersById.set(monster.id, monster);
    }
    const monsterSymbols = getUniqueMonsterSymbols(configuration.monsters);
    const matchupCount = (options.profilePairs?.length ?? 1) * (options.enginePairs?.length ?? 1);
    const pairedTournament = options.engineTournament === true;
    const matches: MatchResult[] = [];
    const aggregateRecords: NonNullable<SimulationBatchResult["aggregate"]>["records"] = [];
    for (let index = 0; index < options.games; index++) {
        const matchIndex = startIndex + index;
        const profilePairCount = options.profilePairs?.length ?? 1;
        const enginePairCount = options.enginePairs?.length ?? 1;
        const matchupIndex = matchIndex % matchupCount;
        const repetitionIndex = Math.floor(matchIndex / matchupCount);
        const profilePairIndex = matchupIndex % profilePairCount;
        const enginePairIndex = Math.floor(matchupIndex / profilePairCount) % enginePairCount;
        const profilePair = options.profilePairs?.[profilePairIndex];
        const enginePair = options.enginePairs?.[enginePairIndex];
        const match = createMatch(
            matchIndex + 1,
            (options.seed + (pairedTournament ? repetitionIndex : matchIndex)) >>> 0,
            (matchupIndex + repetitionIndex) % 2 === 0 ? 1 : 2,
            {
                ...options,
                ...(profilePair ?? {}),
                ...(enginePair ? { engine1: enginePair.engine1, engine2: enginePair.engine2 } : {}),
            },
            configuration,
            board,
            monstersById,
            monsterSymbols,
        );
        onMatchComplete?.(index + 1);
        if (options.aggregate) {
            aggregateRecords.push({
                id: match.id,
                seed: match.seed,
                startingPlayer: match.startingPlayer,
                profiles: match.profiles,
                engines: match.engines,
                winner: match.winner,
                finishReason: match.finishReason,
                turns: match.turns,
            });
        } else {
            matches.push(match);
        }
    }

    return {
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        fingerprint: createTrainingFingerprint(configuration, board),
        options,
        configuration,
        board,
        summary: summarizeMatches(options.aggregate ? aggregateRecords : matches),
        matches,
        ...(options.aggregate ? { aggregate: { records: aggregateRecords } } : {}),
    };
}

export function runCrossProfileTournament(
    options: Omit<SimulationOptions, "profile1" | "profile2">,
    configuration = getDefaultGameConfiguration(),
    board = getDefaultBoard(),
): Array<{
    profile1: BotProfile;
    profile2: BotProfile;
    result: SimulationBatchResult;
}> {
    return BOT_PROFILES.flatMap((profile1, profileIndex) =>
        BOT_PROFILES.map((profile2, opponentIndex) => ({
            profile1,
            profile2,
            result: runSimulations(
                {
                    ...options,
                    seed:
                        (options.seed +
                            profileIndex * 0x0100_0000 +
                            opponentIndex * 0x0001_0000) >>>
                        0,
                    profile1,
                    profile2,
                },
                configuration,
                board,
            ),
        })),
    );
}
