import { isBoardCell, parseBoardDefinition } from "../game/boards";
import {
    BOT_PROFILES,
    BOT_STRATEGY_WEIGHT_KEYS,
    parseBotStrategyWeightMap,
} from "../game/botStrategy";
import { parseSavedMatchConfiguration } from "../game/gameConfiguration";
import { parseBotDecisionOptions } from "../game/botConfiguration";
import { isStatusEffectColor } from "../game/statusEffects";
import { byPlayer, opposingPlayer } from "../game/matchRules";
import {
    createMatchRandomStreams,
    isMatchRandomState,
    restoreMatchRandomStreams,
} from "../game/random";
import type { PlayerId } from "../types/GameTypes";
import { isRecord } from "../utils/guards";
import { beginTurn } from "./combat/turnFlow";
import { configurePlayerSearch } from "./playerSearchSettings";
import { decisionActionIdentity } from "./decisionActionIdentity";
import {
    decideRemainingPlayerTurn,
    executeBotAction,
    playPlayerTurn,
    type PlayerTurnContext,
} from "./playerTurn";
import { createInitialState } from "./simulator";
import { createStats } from "./matchState";
import { clearPhysicalActionCache, generateLegalStrategicActions } from "./strategicActions";
import type { BotAction } from "./botAction";
import type { StrategicBotAction, StrategicDecisionContext } from "./strategicTypes";
import {
    canonicalJson,
    EVALUATION_VERSION,
    RULES_ENGINE_VERSION,
    SIMULATOR_VERSION,
} from "./training/versioning";
import type { DecisionTraceSnapshot } from "./types";

function validStatusEffect(value: unknown): boolean {
    if (!isRecord(value) || !isStatusEffectColor(value.color)) return false;
    const remaining = value.remainingTurns;
    if (
        !(Number.isInteger(remaining) && Number(remaining) >= 0) &&
        remaining !== "untilDeath" &&
        remaining !== "untilMove" &&
        remaining !== "untilTurnEnd"
    )
        return false;
    if (
        value.source !== undefined &&
        (!isRecord(value.source) ||
            typeof value.source.id !== "string" ||
            typeof value.source.monsterId !== "string" ||
            typeof value.source.name !== "string" ||
            (value.source.owner !== 1 && value.source.owner !== 2))
    )
        return false;
    if (value.type === "movementSlow") {
        return (
            Number.isFinite(value.movementRangeBonus) &&
            Number.isFinite(value.movementCostReduction)
        );
    }
    if (value.type === "sleep")
        return Number.isInteger(value.duration) && Number(value.duration) >= 1;
    return (
        value.type === "damageOverTime" &&
        Number.isFinite(value.damagePerTurn) &&
        (value.duration === "untilDeath" ||
            (Number.isInteger(value.duration) && Number(value.duration) >= 1))
    );
}

export function validateDecisionSnapshot(snapshot: DecisionTraceSnapshot): void {
    const mctsOptions = Object.fromEntries(
        Object.entries(snapshot?.state ?? {}).filter(
            ([key]) => key.startsWith("mcts") || key.startsWith("progressiveWidening"),
        ),
    );
    if (
        snapshot.schemaVersion !== 2 ||
        snapshot.engineVersion !== "dungeon-dice-ai-phase7-v2" ||
        (snapshot.versions !== undefined &&
            (!isRecord(snapshot.versions) ||
                snapshot.versions.rules !== RULES_ENGINE_VERSION ||
                snapshot.versions.simulator !== SIMULATOR_VERSION ||
                snapshot.versions.evaluation !== EVALUATION_VERSION)) ||
        !snapshot.options ||
        !snapshot.turnProgress ||
        !snapshot.statistics ||
        !snapshot.state ||
        !snapshot.state.strategyWeights ||
        parseBotDecisionOptions(mctsOptions) === null ||
        !isMatchRandomState(snapshot.randomState)
    ) {
        throw new Error("Instantané incomplet ou version incompatible : rejeu impossible.");
    }
    const board = parseBoardDefinition(snapshot.board);
    if (
        !board ||
        !parseSavedMatchConfiguration(snapshot.configuration) ||
        (snapshot.state.startingTerritory !== undefined &&
            typeof snapshot.state.startingTerritory !== "boolean") ||
        (snapshot.player !== 1 && snapshot.player !== 2) ||
        (snapshot.state.startingPlayer !== 1 && snapshot.state.startingPlayer !== 2) ||
        snapshot.player !== snapshot.state.currentPlayer ||
        snapshot.turn !== snapshot.state.turn ||
        !Number.isInteger(snapshot.turn) ||
        snapshot.turn < 1 ||
        !Number.isInteger(snapshot.state.maxTurns) ||
        snapshot.state.maxTurns! < snapshot.turn ||
        snapshot.options.maxTurns !== snapshot.state.maxTurns ||
        snapshot.options.profile1 !== snapshot.state.profiles?.[1] ||
        snapshot.options.profile2 !== snapshot.state.profiles?.[2] ||
        !Number.isInteger(snapshot.turnProgress.decisions) ||
        snapshot.turnProgress.decisions < 0 ||
        snapshot.turnProgress.decisions >= 100 ||
        ![
            snapshot.turnProgress.summoned,
            snapshot.turnProgress.attacks,
            snapshot.turnProgress.movements,
        ].every((value) => Number.isInteger(value) && value >= 0) ||
        !Array.isArray(snapshot.turnProgress.seenPositions) ||
        !snapshot.turnProgress.seenPositions.every((item) => typeof item === "string") ||
        !Array.isArray(snapshot.state.monsters) ||
        !snapshot.decks ||
        !snapshot.state.health ||
        !snapshot.state.reserves ||
        !isRecord(snapshot.state.profiles) ||
        !isRecord(snapshot.state.tactics) ||
        !isRecord(snapshot.state.movementStagnation) ||
        !Number.isInteger(snapshot.state.nextMonsterId) ||
        snapshot.state.nextMonsterId < 1
    ) {
        throw new Error("Configuration ou progression de l’instantané invalide.");
    }
    const ids = new Set<string>();
    const positions = new Set<string>();
    for (const monster of snapshot.state.monsters) {
        const definition =
            isRecord(monster) && isRecord(monster.monster)
                ? snapshot.configuration.monsters.find((item) => item.id === monster.monster.id)
                : undefined;
        if (
            !isRecord(monster) ||
            typeof monster.id !== "string" ||
            ids.has(monster.id) ||
            (monster.owner !== 1 && monster.owner !== 2) ||
            !isRecord(monster.monster) ||
            !definition ||
            canonicalJson(definition) !== canonicalJson(monster.monster) ||
            !Number.isFinite(monster.currentHp) ||
            monster.currentHp > monster.monster.hp ||
            !isRecord(monster.position) ||
            !isBoardCell(board, monster.position) ||
            !Array.isArray(monster.cells) ||
            monster.cells.some((cell) => !isRecord(cell) || !isBoardCell(board, cell)) ||
            !Array.isArray(monster.statusEffects) ||
            !monster.statusEffects.every(validStatusEffect) ||
            !Array.isArray(monster.attackCooldowns) ||
            !Array.isArray(monster.attackUsesThisTurn) ||
            ![
                ...monster.attackCooldowns,
                ...monster.attackUsesThisTurn,
                monster.attacksUsedThisTurn,
                monster.movementsUsedThisTurn,
            ].every((value) => Number.isInteger(value) && value >= 0) ||
            !["north", "east", "south", "west"].includes(monster.facing) ||
            (monster.turnBuffs !== undefined &&
                (!isRecord(monster.turnBuffs) ||
                    Object.values(monster.turnBuffs).some((value) => !Number.isFinite(value))))
        ) {
            throw new Error("Monstre ou placement invalide dans l’instantané.");
        }
        ids.add(monster.id);
        const key = `${monster.position.x},${monster.position.y}`;
        if (monster.currentHp > 0 && positions.has(key)) {
            throw new Error("Deux monstres vivants occupent la même case.");
        }
        if (monster.currentHp > 0) positions.add(key);
    }
    for (const player of [1, 2] as const) {
        if (
            !snapshot.statistics[player] ||
            !Array.isArray(snapshot.decks[player]) ||
            !BOT_PROFILES.includes(snapshot.state.profiles?.[player]) ||
            !isRecord(snapshot.state.strategyWeights[player]) ||
            !BOT_STRATEGY_WEIGHT_KEYS.every((key) =>
                Number.isFinite(snapshot.state.strategyWeights![player][key]),
            ) ||
            !parseBotStrategyWeightMap({
                [snapshot.state.profiles[player]]: snapshot.state.strategyWeights[player],
            }) ||
            !snapshot.state.tactics?.[player] ||
            !snapshot.state.reserves[player] ||
            snapshot.decks[player].some(
                (id) => !snapshot.configuration.monsters.some((monster) => monster.id === id),
            ) ||
            !Number.isFinite(snapshot.state.health[player]) ||
            snapshot.state.health[player] <= 0 ||
            !(["invocation", "attack", "movement"] as const).every((key) => {
                const amount = snapshot.state.reserves[player][key];
                return Number.isInteger(amount) && amount >= 0;
            }) ||
            !Object.entries(createStats()).every(([key, defaultValue]) => {
                const value =
                    snapshot.statistics[player][key as keyof (typeof snapshot.statistics)[1]];
                return typeof defaultValue === "number"
                    ? typeof value === "number" && Number.isFinite(value)
                    : defaultValue === null
                      ? value === null || (typeof value === "number" && Number.isFinite(value))
                      : isRecord(value);
            })
        ) {
            throw new Error("Joueur, ressources ou deck invalide dans l’instantané.");
        }
    }
}

export function restoreDecisionPosition(
    snapshot: DecisionTraceSnapshot,
    continuationSeed?: number,
): PlayerTurnContext {
    validateDecisionSnapshot(snapshot);
    clearPhysicalActionCache();
    if (
        continuationSeed !== undefined &&
        (!Number.isInteger(continuationSeed) ||
            continuationSeed < 0 ||
            continuationSeed > 0xffffffff)
    ) {
        throw new RangeError("La seed de continuation doit être un entier non signé de 32 bits.");
    }
    const configuration = parseSavedMatchConfiguration(snapshot.configuration);
    if (!configuration) throw new Error("La configuration de l’instantané est invalide.");
    const board = structuredClone(snapshot.board);
    const streams =
        continuationSeed === undefined
            ? restoreMatchRandomStreams({
                  dice: snapshot.randomState.dice!,
                  actions: {
                      1: snapshot.randomState.actions[1]!,
                      2: snapshot.randomState.actions[2]!,
                  },
              })
            : createMatchRandomStreams(continuationSeed);
    const strategyWeights = structuredClone(snapshot.state.strategyWeights!);
    const state = createInitialState(
        snapshot.options,
        configuration,
        snapshot.state.startingPlayer ?? snapshot.player,
        strategyWeights,
        streams,
    );
    Object.assign(state, structuredClone(snapshot.state));
    state.statistics = structuredClone(snapshot.statistics);
    state.actionRandom = streams.actions;
    state.decisionTraces = undefined;
    state.decisionTraceLevel = "none";
    state.traceMatch = undefined;
    state.traceTurnProgress = undefined;
    state.history = [];
    const decks = structuredClone(snapshot.decks);
    const deckMonsters = byPlayer((player) =>
        decks[player].map((id) => {
            const monster = configuration.monsters.find((candidate) => candidate.id === id);
            if (!monster) throw new Error(`Le monstre de scénario « ${id} » est introuvable.`);
            return monster;
        }),
    );
    return {
        state,
        configuration,
        board,
        random: streams.dice,
        decks,
        deckMonsters,
        strategyWeights,
    };
}

export function resumeDecisionTurn(
    context: PlayerTurnContext,
    snapshot: DecisionTraceSnapshot,
    forcedAction?: StrategicBotAction | null,
    onAction?: (action: BotAction) => void,
): void {
    let legalAction = forcedAction;
    if (forcedAction !== undefined && forcedAction !== null) {
        const identity = decisionActionIdentity(forcedAction);
        legalAction = generateLegalStrategicActions(
            strategicContext(context),
            snapshot.player,
        ).find((action) => decisionActionIdentity(action) === identity);
        if (!legalAction) throw new Error("L'action forcée n'est pas légale dans cet état.");
    }
    for (const action of decideRemainingPlayerTurn(
        context,
        snapshot.player,
        snapshot.turnProgress,
        legalAction,
    )) {
        onAction?.(action);
        executeBotAction(context, action);
    }
}

export function continueMatch(
    context: PlayerTurnContext,
    options: DecisionTraceSnapshot["options"],
    onFirstOpponentAction?: (action: Exclude<BotAction, { type: "roll" }>) => void,
): void {
    const state = context.state;
    const startingPlayer = state.startingPlayer;
    if (startingPlayer === undefined || state.maxTurns === undefined) {
        throw new Error("Ordre ou limite de tours manquant pour la continuation.");
    }
    let player: PlayerId = opposingPlayer(state.currentPlayer);
    let firstOpponentTurn = true;
    while (state.winner === null) {
        if (player === startingPlayer) state.turn++;
        if (state.turn > state.maxTurns) {
            state.turn = state.maxTurns;
            break;
        }
        beginTurn(state, context.configuration, player);
        if (state.winner !== null) break;
        configurePlayerSearch(state, options, player);
        let reported = false;
        const observe =
            firstOpponentTurn && onFirstOpponentAction
                ? (action: BotAction) => {
                      if (reported || action.type === "roll") return;
                      reported = true;
                      onFirstOpponentAction(action);
                  }
                : undefined;
        playPlayerTurn(context, player, observe);
        firstOpponentTurn = false;
        player = opposingPlayer(player);
    }
}

export function strategicContext(context: PlayerTurnContext): StrategicDecisionContext {
    return {
        state: context.state,
        board: context.board,
        configuration: context.configuration,
        deckMonsters: context.deckMonsters,
    };
}
