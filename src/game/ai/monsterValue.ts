import type { Monster } from "../../types/GameTypes";

const supportCache = new WeakMap<Monster, number>();
const offenseCache = new WeakMap<Monster, number>();

export function getSupportValue(monster: Monster): number {
    const cached = supportCache.get(monster);
    if (cached !== undefined) return cached;
    const value = monster.attacks.reduce((total, attack) => {
        if (!attack.targetsAlliesOnly) return total;
        return (
            total +
            (attack.healAmount ?? 0) * 2 +
            (attack.cooldownReduction ?? 0) +
            (attack.movementRangeBonus ?? 0) +
            (attack.movementCostReduction ?? 0) +
            (attack.attackDamageBonus ?? 0) * 2 +
            (attack.attackCostReduction ?? 0) +
            (attack.clearsStatusEffects ? 1 : 0)
        );
    }, 0);
    supportCache.set(monster, value);
    return value;
}

export function getOffenseValue(monster: Monster): number {
    const cached = offenseCache.get(monster);
    if (cached !== undefined) return cached;
    const value = monster.attacks.reduce(
        (total, attack) =>
            total +
            (attack.damage +
                (attack.statusEffect?.type === "damageOverTime"
                    ? attack.statusEffect.damagePerTurn
                    : 0)) /
                Math.max(1, attack.cost),
        0,
    );
    offenseCache.set(monster, value);
    return value;
}
