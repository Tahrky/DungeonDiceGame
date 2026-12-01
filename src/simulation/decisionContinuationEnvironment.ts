import { DEFAULT_BOT_STRATEGY_WEIGHTS, chooseBotTactic } from "../game/botStrategy";
import { opposingPlayer } from "../game/matchRules";
import { createSeededRandom } from "../game/random";
import { restoreDecisionPosition } from "./decisionReplay";
import type { BotEngineType, BotProfile, DecisionTraceSnapshot } from "./types";

export interface ContinuationEnvironment {
    profile: BotProfile;
    engine: BotEngineType;
}

export const DEFAULT_CONTINUATION_ENVIRONMENTS: readonly ContinuationEnvironment[] = (
    ["balanced", "offensive", "defensive"] as const
).flatMap((profile) =>
    (["heuristic", "minimax", "hybrid"] as const).map((engine) => ({ profile, engine })),
);

export function createContinuationSeeds(seed: number, count: number): number[] {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
        throw new RangeError("La seed doit être un entier non signé de 32 bits.");
    }
    if (!Number.isInteger(count) || count < 1 || count > 100) {
        throw new RangeError("Le nombre de seeds doit être compris entre 1 et 100.");
    }
    const random = createSeededRandom(seed);
    return Array.from({ length: count }, () => Math.floor(random() * 0x1_0000_0000));
}

export function prepareContinuationEnvironment(
    snapshot: DecisionTraceSnapshot,
    seed: number,
    environment: ContinuationEnvironment,
) {
    const context = restoreDecisionPosition(snapshot, seed);
    const { state } = context;
    const opponent = opposingPlayer(snapshot.player);
    state.profiles[opponent] = environment.profile;
    state.engines = {
        ...state.engines,
        1: state.engines?.[1] ?? "heuristic",
        2: state.engines?.[2] ?? "heuristic",
        [opponent]: environment.engine,
    };
    context.strategyWeights[opponent] =
        snapshot.options.strategyWeights?.[environment.profile] ?? DEFAULT_BOT_STRATEGY_WEIGHTS;
    state.strategyWeights = context.strategyWeights;
    state.tactics[opponent] = chooseBotTactic(
        environment.profile,
        state.profiles[snapshot.player],
    ).tactic;
    state.tactics[snapshot.player] = chooseBotTactic(
        state.profiles[snapshot.player],
        environment.profile,
    ).tactic;
    return context;
}
