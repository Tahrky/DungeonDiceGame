import { describe, expect, it, vi } from "vitest";
import { MONSTERS } from "../src/data/monsters";
import { createPlacedMonster } from "../src/game/monsterActions";
import { getDefaultBoard, getStartingPositions } from "../src/game/boards";
import { createEmptyDiceReserve } from "../src/game/diceResources";
import {
    createCellRenderContext,
    getCellStyle,
    type BoardActions,
} from "../src/scenes/game/boardCellStyle";
import type { GameViewState } from "../src/scenes/game/GameViewState";

function viewState(): GameViewState {
    return {
        currentPlayer: 1,
        turnNumber: 1,
        playerHealth: { 1: 4, 2: 4 },
        playerMaxHealth: 4,
        maxMonstersPerPlayer: 8,
        maxSummonsPerMonster: 2,
        monstersKilledForVictory: 7,
        availableMonsters: [],
        computerOpponent: false,
        onlineGame: false,
        isLocalTurn: true,
        winner: null,
        hasRolled: true,
        rolledDice: [],
        diceReserves: { 1: createEmptyDiceReserve(), 2: createEmptyDiceReserve() },
        actionMode: { type: "idle" },
        selectedMonster: null,
        selectedPattern: 0,
        patternRotation: 0,
        patternMirrored: false,
        patternSelectorExpanded: true,
        invocationMenuOpen: false,
        pendingCells: null,
        lockedPreviewCell: null,
        placedMonsters: [],
        obstacles: [],
        actionHistory: [],
        actionHistoryScrollOffset: 0,
        hoveredCell: { x: 4, y: 5 },
        startingPositions: getStartingPositions(getDefaultBoard()),
        boardOrigin: { x: 0, y: 0 },
    };
}

function boardActions() {
    return {
        canPlace: () => true,
        canMove: () => true,
        canAttack: () => true,
        getMovementCandidates: () => [],
        getAttackCandidates: () => [],
        getAttackRange: () => [],
        getAttackPreview: () => [],
        getMaximumAttackReach: vi.fn(() => [{ x: 8, y: 5 }]),
    } satisfies BoardActions;
}

describe("prévisualisation de portée au sol", () => {
    it.each([1, 2] as const)("affiche la portée en gris clair au survol du joueur %s", (owner) => {
        const state = viewState();
        const monster = createPlacedMonster(
            "hovered",
            MONSTERS[0],
            owner,
            { x: 4, y: 5 },
            [{ x: 4, y: 5 }],
            1,
        );
        state.placedMonsters = [monster];
        const actions = boardActions();
        const context = createCellRenderContext(state, actions);
        expect(actions.getMaximumAttackReach).toHaveBeenCalledWith(monster);
        expect(getCellStyle({ x: 8, y: 5 }, context)).toEqual({ color: 0x7f8e7a, fillAlpha: 1 });
        state.startingTerritories = { 1: [{ x: 8, y: 5 }], 2: [] };
        expect(getCellStyle({ x: 8, y: 5 }, context)).toEqual({ color: 0x966663, fillAlpha: 1 });
        state.hoveredCell = null;
        expect(createCellRenderContext(state, actions).maximumAttackReach.size).toBe(0);
        state.hoveredCell = { x: 4, y: 5 };
        monster.currentHp = 0;
        expect(createCellRenderContext(state, actions).maximumAttackReach.size).toBe(0);
    });

    it("prévisualise le futur monstre depuis le motif puis la case de confirmation survolée", () => {
        const state = viewState();
        state.selectedMonster = MONSTERS[0];
        const actions = boardActions();
        actions.getMaximumAttackReach.mockReturnValue([
            { x: 6, y: 5 },
            { x: 8, y: 5 },
        ]);
        const context = createCellRenderContext(state, actions);
        expect(actions.getMaximumAttackReach).toHaveBeenLastCalledWith(
            expect.objectContaining({
                monster: MONSTERS[0],
                owner: 1,
                position: { x: 4, y: 6 },
                cells: context.previewCells,
            }),
        );
        state.pendingCells = [...context.previewCells];
        state.hoveredCell = { x: 6, y: 5 };
        const pending = createCellRenderContext(state, actions);
        expect(actions.getMaximumAttackReach).toHaveBeenLastCalledWith(
            expect.objectContaining({
                position: { x: 6, y: 5 },
                cells: state.pendingCells,
            }),
        );
        expect(getCellStyle(state.hoveredCell, pending).color).toBe(0xf1cf65);
        expect(state.placedMonsters).toEqual([]);
    });

    it("préserve les couleurs d'action et masque la portée des placements invalides ou distants", () => {
        const state = viewState();
        state.placedMonsters = [
            createPlacedMonster("hovered", MONSTERS[0], 1, { x: 4, y: 5 }, [], 1),
        ];
        state.actionMode = { type: "attack", attackerId: "hovered", attackIndex: 0 };
        const actions: BoardActions = {
            ...boardActions(),
            getAttackRange: () => [{ x: 8, y: 5 }],
        };
        expect(getCellStyle({ x: 8, y: 5 }, createCellRenderContext(state, actions)).color).toBe(
            0xf1cf65,
        );
        state.actionMode = { type: "idle" };
        state.selectedMonster = MONSTERS[0];
        expect(
            createCellRenderContext(state, { ...actions, canPlace: () => false }).maximumAttackReach
                .size,
        ).toBe(0);
        state.onlineGame = true;
        state.isLocalTurn = false;
        expect(createCellRenderContext(state, actions).maximumAttackReach.size).toBe(0);
    });
});
