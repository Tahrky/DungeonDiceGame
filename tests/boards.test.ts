import { describe, expect, it } from "vitest";

import { GAME_CONFIG } from "../src/data/configuration";
import {
    createCustomBoard,
    getBoardOrigin,
    getBoardPreset,
    getRandomBoard,
    getStartingPositions,
    getTestBoard,
    isBoardCell,
    parseBoardDefinition,
    resolveBoardSelection,
} from "../src/game/boards";
import { getStartingTerritories } from "../src/game/territory";

describe("plateaux", () => {
    it("pré-déploie les lignes 5 / 5 / 3 en miroir sans occuper la base", () => {
        const board = getBoardPreset("wide-arena");
        const zones = getStartingTerritories(board, true);
        expect(zones[1]).toEqual([
            { x: 0, y: 5 },
            { x: 0, y: 6 },
            { x: 0, y: 8 },
            { x: 0, y: 9 },
            { x: 1, y: 5 },
            { x: 1, y: 6 },
            { x: 1, y: 7 },
            { x: 1, y: 8 },
            { x: 1, y: 9 },
            { x: 2, y: 6 },
            { x: 2, y: 7 },
            { x: 2, y: 8 },
        ]);
        expect(zones[2]).toEqual(zones[1].map(({ x, y }) => ({ x: 18 - x, y })));
        expect(getStartingTerritories(board, false)).toEqual({ 1: [], 2: [] });
    });

    it("exclut les obstacles et les cases hors plateau des zones initiales", () => {
        const blockedCells = [
            { x: 1, y: 5 },
            { x: 17, y: 5 },
        ];
        const board = createCustomBoard(19, 7, blockedCells);
        const zones = getStartingTerritories(board, true);
        for (const cells of Object.values(zones)) {
            expect(cells.every((cell) => isBoardCell(board, cell))).toBe(true);
        }
        expect(zones[1]).not.toContainEqual(blockedCells[0]);
        expect(zones[2]).not.toContainEqual(blockedCells[1]);
    });
    it("fournit le plateau de test compact en 11 par 7", () => {
        expect(getTestBoard()).toMatchObject({
            width: 11,
            height: 7,
            blockedCells: [],
        });
    });

    it("fournit des plateaux de tailles différentes et un masque irrégulier", () => {
        expect(getBoardPreset("wide-arena")).toMatchObject({ width: 19, height: 15 });
        expect(getBoardPreset("tall-arena")).toMatchObject({ width: 15, height: 19 });
        expect(getBoardPreset("square-arena")).toMatchObject({ width: 17, height: 17 });
        const bastion = getBoardPreset("bastion");
        expect(isBoardCell(bastion, { x: 0, y: 0 })).toBe(false);
        expect(isBoardCell(bastion, { x: 0, y: 7 })).toBe(true);
    });

    it("tire un plateau reproductible et copie les définitions prédéfinies", () => {
        expect(getRandomBoard(() => 0.26).id).toBe("tall-arena");

        const first = getBoardPreset("bastion");
        first.blockedCells[0].x = 5;
        expect(getBoardPreset("bastion").blockedCells[0].x).toBe(0);
    });

    it("valide les dimensions personnalisées, les cases bloquées et les départs", () => {
        const board = createCustomBoard(12, 10, [{ x: 4, y: 4 }]);
        expect(isBoardCell(board, { x: 4, y: 4 })).toBe(false);
        expect(getStartingPositions(board)).toEqual({
            1: { x: 0, y: 5 },
            2: { x: 11, y: 5 },
        });
        expect(resolveBoardSelection({ type: "custom", width: 12, height: 10 })).toMatchObject({
            width: 12,
            height: 10,
        });
        expect(() => createCustomBoard(5, 5)).toThrow();
        expect(
            parseBoardDefinition({
                id: "invalid",
                width: 12,
                height: 10,
                blockedCells: [{ x: 12, y: 4 }],
            }),
        ).toBeNull();
    });

    it("refuse un plateau séparé en zones déconnectées", () => {
        const wall = Array.from({ length: 7 }, (_, y) => ({ x: 3, y }));
        expect(() => createCustomBoard(7, 7, wall)).toThrow();
    });

    it("repositionne les plateaux autour du même centre de scène", () => {
        const origin = getBoardOrigin(getBoardPreset("wide-arena"));
        expect(origin).toEqual({
            x: GAME_CONFIG.boardOffsetX,
            y: GAME_CONFIG.boardOffsetY,
        });
    });
});
