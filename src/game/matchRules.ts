import type { Monster, PlacedMonster, PlayerId } from "../types/GameTypes";
import type { GameConfiguration } from "./gameConfiguration";
import { DEFAULT_MONSTERS_KILLED_FOR_VICTORY } from "../data/configuration";

export { DEFAULT_MONSTERS_KILLED_FOR_VICTORY };

export const PLAYER_IDS = [1, 2] as const satisfies readonly PlayerId[];

export function byPlayer<T>(get: (player: PlayerId) => T): Record<PlayerId, T> {
    return { 1: get(1), 2: get(2) };
}

export function opposingPlayer(player: PlayerId): PlayerId {
    return player === 1 ? 2 : 1;
}

export function getInvokedMonsterCount(
    monsters: readonly PlacedMonster[],
    player: PlayerId,
): number {
    return monsters.filter((monster) => monster.owner === player).length;
}

export function getMonsterInvocationCount(
    monsters: readonly PlacedMonster[],
    player: PlayerId,
    monsterId: string,
): number {
    return monsters.filter((placed) => placed.owner === player && placed.monster.id === monsterId)
        .length;
}

export interface InvocationRules {
    maxMonstersPerPlayer: number;
    maxSummonsPerMonster: number;
    removeInvocationDiceWhenNoMonsters: boolean;
}

export interface InvocationAvailability {
    totalLimit: number;
    totalInvoked: number;
    totalRemaining: number;
    perTypeLimit: number;
    invokedByType: Readonly<Record<string, number>>;
    remainingByType: Readonly<Record<string, number>>;
    eligibleMonsterIds: readonly string[];
    canInvoke: boolean;
    canGenerateInvocationSymbol: boolean;
}

export function getInvocationAvailability(
    monsters: readonly PlacedMonster[],
    player: PlayerId,
    rules: InvocationRules,
    deck: readonly Pick<Monster, "id">[],
): InvocationAvailability {
    const totalInvoked = getInvokedMonsterCount(monsters, player);
    const totalRemaining = Math.max(0, rules.maxMonstersPerPlayer - totalInvoked);
    const invokedByType = Object.fromEntries(
        deck.map(({ id }) => [id, getMonsterInvocationCount(monsters, player, id)]),
    );
    const remainingByType = Object.fromEntries(
        deck.map(({ id }) => [
            id,
            Math.max(0, rules.maxSummonsPerMonster - (invokedByType[id] ?? 0)),
        ]),
    );
    const eligibleMonsterIds =
        totalRemaining === 0
            ? []
            : deck
                  .filter(({ id }) => (remainingByType[id] ?? 0) > 0)
                  .map(({ id }) => id);

    return {
        totalLimit: rules.maxMonstersPerPlayer,
        totalInvoked,
        totalRemaining,
        perTypeLimit: rules.maxSummonsPerMonster,
        invokedByType,
        remainingByType,
        eligibleMonsterIds,
        canInvoke: eligibleMonsterIds.length > 0,
        canGenerateInvocationSymbol:
            !shouldRemoveInvocationDice(monsters, player, rules),
    };
}

export function shouldRemoveInvocationDice(
    monsters: readonly PlacedMonster[],
    player: PlayerId,
    rules: Pick<InvocationRules, "maxMonstersPerPlayer" | "removeInvocationDiceWhenNoMonsters">,
): boolean {
    return (
        rules.removeInvocationDiceWhenNoMonsters &&
        getInvokedMonsterCount(monsters, player) >= rules.maxMonstersPerPlayer
    );
}

export function canInvokeMonster(
    monsters: readonly PlacedMonster[],
    player: PlayerId,
    monsterId: string,
    limits: Pick<GameConfiguration, "maxMonstersPerPlayer" | "maxSummonsPerMonster">,
): boolean {
    return (
        getInvocationAvailability(
            monsters,
            player,
            { ...limits, removeInvocationDiceWhenNoMonsters: false },
            [{ id: monsterId }],
        ).canInvoke
    );
}

export function getMonsterEliminationWinner(
    monsters: readonly PlacedMonster[],
    monstersKilledForVictory = DEFAULT_MONSTERS_KILLED_FOR_VICTORY,
): PlayerId | null {
    for (const player of PLAYER_IDS) {
        const opponent = opposingPlayer(player);
        const defeatedMonsters = monsters.filter(
            (monster) => monster.owner === opponent && monster.currentHp <= 0,
        ).length;
        if (defeatedMonsters >= monstersKilledForVictory) return player;
    }

    return null;
}
