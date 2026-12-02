import type {
    DiceReserve,
    DiceSymbol,
    DieDefinition,
    PlacedMonster,
    PlayerId,
    RolledDie,
} from "../types/GameTypes";
import {
    shouldRemoveInvocationDice,
    type InvocationRules,
} from "./matchRules";

export const SYMBOL_CONVERSION_RULES = Object.freeze({
    sourceSymbolsRequired: 2,
    convertedSymbolsProduced: 1,
    sourceAndTargetMustDiffer: true,
    reservePersistsBetweenTurns: true,
});

export function getRollableDieFaces(
    die: DieDefinition,
    excludeInvocation: boolean,
): readonly DiceSymbol[] {
    return excludeInvocation ? die.faces.filter((symbol) => symbol !== "invocation") : die.faces;
}

export function getPlayerRollableDieFaces(
    die: DieDefinition,
    monsters: readonly PlacedMonster[],
    player: PlayerId,
    rules: Pick<InvocationRules, "maxMonstersPerPlayer" | "removeInvocationDiceWhenNoMonsters">,
): readonly DiceSymbol[] {
    return getRollableDieFaces(die, shouldRemoveInvocationDice(monsters, player, rules));
}

export function rollDieSymbol(
    die: DieDefinition,
    excludeInvocation: boolean,
    chooseIndex: (faceCount: number) => number,
): DiceSymbol {
    const faces = getRollableDieFaces(die, excludeInvocation);
    if (faces.length === 0) throw new Error(`Le dé ${die.id} ne possède aucune face disponible.`);
    const index = chooseIndex(faces.length);
    if (!Number.isInteger(index) || index < 0 || index >= faces.length) {
        throw new RangeError("L'indice de la face du dé est invalide.");
    }
    return faces[index]!;
}

export function rollPlayerDieSymbol(
    die: DieDefinition,
    monsters: readonly PlacedMonster[],
    player: PlayerId,
    rules: Pick<InvocationRules, "maxMonstersPerPlayer" | "removeInvocationDiceWhenNoMonsters">,
    chooseIndex: (faceCount: number) => number,
): DiceSymbol {
    return rollDieSymbol(die, shouldRemoveInvocationDice(monsters, player, rules), chooseIndex);
}

export function createEmptyDiceReserve(): DiceReserve {
    return { invocation: 0, attack: 0, movement: 0 };
}

export function addSymbolsToReserve(reserve: DiceReserve, amountPerSymbol: number): void {
    if (!Number.isInteger(amountPerSymbol) || amountPerSymbol < 0) {
        throw new RangeError("Le nombre de symboles à ajouter doit être un entier positif.");
    }

    reserve.invocation += amountPerSymbol;
    reserve.attack += amountPerSymbol;
    reserve.movement += amountPerSymbol;
}

export function getAvailableSymbolCount(
    symbol: DiceSymbol,
    rolledDice: readonly RolledDie[],
    reserve: DiceReserve,
): number {
    const rolledCount = rolledDice.filter(
        (die) => die.symbol === symbol && die.status === "available",
    ).length;
    return rolledCount + reserve[symbol];
}

export function storeRolledDie(
    rolledDice: RolledDie[],
    dieIndex: number,
    reserve: DiceReserve,
): boolean {
    const die = rolledDice[dieIndex];
    if (!die || die?.status !== "available") return false;

    die.status = "stored";
    reserve[die.symbol]++;
    return true;
}

export function storeRemainingDice(rolledDice: RolledDie[], reserve: DiceReserve): void {
    for (const die of rolledDice) {
        if (die.status !== "available") continue;

        die.status = "stored";
        reserve[die.symbol]++;
    }
}

export function spendSymbols(
    symbol: DiceSymbol,
    amount: number,
    rolledDice: RolledDie[],
    reserve: DiceReserve,
): boolean {
    if (!Number.isInteger(amount) || amount < 0) return false;
    if (getAvailableSymbolCount(symbol, rolledDice, reserve) < amount) return false;

    let remaining = amount;
    for (const die of rolledDice) {
        if (remaining === 0) break;
        if (die.symbol !== symbol || die.status !== "available") continue;

        die.status = "spent";
        remaining--;
    }

    if (remaining > 0) reserve[symbol] -= remaining;
    return true;
}

export function convertReservedSymbols(
    reserve: DiceReserve,
    selectedSymbols: readonly DiceSymbol[],
    targetSymbol: DiceSymbol,
    canConvertToInvocation = true,
): boolean {
    if (selectedSymbols.length !== SYMBOL_CONVERSION_RULES.sourceSymbolsRequired) return false;
    const [firstSymbol, secondSymbol] = selectedSymbols;
    if (!firstSymbol || !secondSymbol) return false;
    if (
        SYMBOL_CONVERSION_RULES.sourceAndTargetMustDiffer &&
        selectedSymbols.includes(targetSymbol)
    ) {
        return false;
    }
    if (targetSymbol === "invocation" && !canConvertToInvocation) return false;
    if (firstSymbol === secondSymbol) {
        if (reserve[firstSymbol] < 2) return false;
    } else if (reserve[firstSymbol] < 1 || reserve[secondSymbol] < 1) {
        return false;
    }

    reserve[firstSymbol]--;
    reserve[secondSymbol]--;
    reserve[targetSymbol] += SYMBOL_CONVERSION_RULES.convertedSymbolsProduced;
    return true;
}
