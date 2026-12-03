import { describe, expect, it } from "vitest";
import { getMaximumAttackReach } from "../src/game/attackReach";
import { createCustomBoard, isBoardCell } from "../src/game/boards";
import { MONSTERS } from "../src/data/monsters";
import { createPlacedMonster } from "../src/game/monsterActions";
import type { Monster, MonsterAttack, PlayerId, Position } from "../src/types/GameTypes";

const board = createCustomBoard(11, 11);
const adjacent: MonsterAttack = {
    name: "Frappe",
    damage: 1,
    cost: 1,
    pattern: { type: "adjacent" },
};

function placed(
    changes: Partial<Monster> = {},
    position: Position = { x: 4, y: 5 },
    cells: Position[] = [position, { x: 5, y: 5 }, { x: 6, y: 5 }],
    owner: PlayerId = 1,
) {
    return createPlacedMonster(
        "test",
        {
            ...MONSTERS[0],
            canPassHostiles: false,
            attacks: [adjacent],
            ...changes,
        },
        owner,
        position,
        cells,
        1,
    );
}

describe("portée maximale déplacement et attaque", () => {
    it("combine les cases atteignables avec la portée de l'attaque pour les deux camps", () => {
        for (const owner of [1, 2] as const) {
            const monster = placed({}, undefined, undefined, owner);
            monster.movementsUsedThisTurn = 1;
            monster.attacksUsedThisTurn = 1;
            monster.attackCooldowns = [4];
            const before = structuredClone(monster);
            const reach = getMaximumAttackReach(board, [monster], [], monster);
            expect(reach.map(({ x, y }) => `${x},${y}`).sort()).toEqual([
                "3,5",
                "4,4",
                "4,5",
                "4,6",
                "5,4",
                "5,5",
                "5,6",
                "6,4",
                "6,5",
                "6,6",
                "7,5",
            ]);
            expect(monster).toEqual(before);
        }
    });

    it("sélectionne l'attaque la plus lointaine en incluant profondeur et largeur de zone", () => {
        const monster = placed({
            movementRange: 0,
            attacks: [
                { ...adjacent, pattern: { type: "radius", range: 3 } },
                { ...adjacent, pattern: { type: "directionalArea", width: 3, depth: 4 } },
            ],
        });
        const reach = getMaximumAttackReach(board, [monster], [], monster);
        expect(reach).toContainEqual({ x: 8, y: 6 });
        // Only the longest-reaching attack is previewed, not the union of all attacks.
        expect(reach).not.toContainEqual({ x: 6, y: 7 });
    });

    it("respecte les chemins, les ennemis et la ligne de vue, sans exiger une cible présente", () => {
        const monster = placed();
        const enemy = { ...placed({}, { x: 5, y: 5 }, [], 2), id: "enemy" };
        expect(getMaximumAttackReach(board, [monster, enemy], [], monster)).not.toContainEqual({
            x: 7,
            y: 5,
        });
        expect(
            getMaximumAttackReach(
                board,
                [monster],
                [{ height: -1, position: { x: 5, y: 5 } }],
                monster,
            ),
        ).not.toContainEqual({ x: 7, y: 5 });

        const archer = placed({
            movementRange: 0,
            attacks: [{ ...adjacent, pattern: { type: "line", range: 4 } }],
        });
        const obstacle = { height: 1 as const, position: { x: 5, y: 5 } };
        expect(getMaximumAttackReach(board, [archer], [], archer)).toContainEqual({ x: 8, y: 5 });
        expect(getMaximumAttackReach(board, [archer], [obstacle], archer)).not.toContainEqual({
            x: 8,
            y: 5,
        });
    });

    it("inclut les déplacements multiples, le vol et le territoire de départ", () => {
        const runner = placed({ movementRange: 1, movementActionsPerTurn: 2 });
        expect(getMaximumAttackReach(board, [runner], [], runner)).toContainEqual({ x: 7, y: 5 });
        const flyer = placed({ flying: true, movementRange: 2 }, undefined, [
            { x: 4, y: 5 },
            { x: 6, y: 5 },
        ]);
        expect(getMaximumAttackReach(board, [flyer], [], flyer)).toContainEqual({ x: 7, y: 5 });
        const guard = placed({}, { x: 1, y: 5 }, [{ x: 1, y: 5 }]);
        expect(getMaximumAttackReach(board, [guard], [], guard, true)).toContainEqual({
            x: 3,
            y: 6,
        });
        expect(getMaximumAttackReach(board, [guard], [], guard, false)).not.toContainEqual({
            x: 3,
            y: 6,
        });
    });

    it("inclut le futur motif sans placer réellement le monstre et limite le saut à sa portée", () => {
        const preview = placed();
        expect(getMaximumAttackReach(board, [], [], preview)).toContainEqual({ x: 7, y: 5 });
        const jumper = placed(
            {
                movementRange: 0,
                attacks: [
                    {
                        ...adjacent,
                        pattern: { type: "jumpArea", range: 2, width: 2, depth: 2 },
                        movesToZone: true,
                    },
                ],
            },
            { x: 9, y: 9 },
        );
        const reach = getMaximumAttackReach(board, [], [], jumper);
        expect(reach.every((cell) => isBoardCell(board, cell))).toBe(true);
        expect(reach).not.toContainEqual({ x: 7, y: 10 });
        expect(reach).toContainEqual({ x: 9, y: 7 });
        const healer = placed({ attacks: [{ ...adjacent, targetsAlliesOnly: true }] });
        expect(getMaximumAttackReach(board, [], [], healer)).toEqual([]);
        preview.currentHp = 0;
        expect(getMaximumAttackReach(board, [], [], preview)).toEqual([]);
    });
});
