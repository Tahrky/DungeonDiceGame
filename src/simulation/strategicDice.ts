import { DICE } from "../data/dice";
import { getRollableDieFaces } from "../game/diceResources";
import type { GameConfiguration } from "../game/gameConfiguration";
import { getInvokedMonsterCount } from "../game/matchRules";
import type { DiceSymbol, PlayerId } from "../types/GameTypes";
import type { MatchState } from "./matchState";

export interface DiceOutcome {
    reserve: Record<DiceSymbol, number>;
    probability: number;
}

const diceOutcomeCache = new Map<string, DiceOutcome[]>();

export function getDiceOutcomes(
    state: MatchState,
    configuration: GameConfiguration,
    player: PlayerId,
): DiceOutcome[] {
    const excludeInvocation =
        configuration.removeInvocationDiceWhenNoMonsters &&
        getInvokedMonsterCount(state.monsters, player) >= configuration.maxMonstersPerPlayer;
    const dice = DICE.slice(0, configuration.diceCount);
    const cacheKey = dice
        .map((die) => getRollableDieFaces(die, excludeInvocation).join(","))
        .join("|");
    const cached = diceOutcomeCache.get(cacheKey);
    if (cached) return cached;

    let outcomes: DiceOutcome[] = [
        { reserve: { invocation: 0, attack: 0, movement: 0 }, probability: 1 },
    ];
    for (const die of dice) {
        const faces = getRollableDieFaces(die, excludeInvocation);
        const expanded: DiceOutcome[] = [];
        for (const outcome of outcomes) {
            for (const symbol of faces) {
                const reserve = { ...outcome.reserve, [symbol]: outcome.reserve[symbol] + 1 };
                const existing = expanded.find(
                    (candidate) =>
                        candidate.reserve.invocation === reserve.invocation &&
                        candidate.reserve.attack === reserve.attack &&
                        candidate.reserve.movement === reserve.movement,
                );
                const probability = outcome.probability / faces.length;
                if (existing) existing.probability += probability;
                else expanded.push({ reserve, probability });
            }
        }
        outcomes = expanded;
    }
    const sorted = outcomes.sort((first, second) => second.probability - first.probability);
    diceOutcomeCache.set(cacheKey, sorted);
    return sorted;
}
