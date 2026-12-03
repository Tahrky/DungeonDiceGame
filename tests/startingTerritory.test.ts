import { describe, expect, it, vi } from "vitest";

vi.mock("phaser", () => ({ default: { Scene: class {} } }));

import { getDefaultBoard, getStartingPositions } from "../src/game/boards";
import { analyzeStrategicContext, clearStrategicContextCache } from "../src/game/ai";
import {
    getDefaultGameConfiguration,
    parseGameConfiguration,
    parseSavedMatchConfiguration,
    serializeGameConfiguration,
} from "../src/game/gameConfiguration";
import { createPlacedMonster, getMonsterMovementPath } from "../src/game/monsterActions";
import { getPatternCells } from "../src/game/placement";
import { PLACEMENT_PATTERNS } from "../src/data/placementPatterns";
import { createMatchRandomStreams } from "../src/game/random";
import { GameSceneMovement } from "../src/scenes/GameSceneMovement";
import type { GameHudActions } from "../src/scenes/game/GameHud";
import {
    createCellRenderContext,
    getCellStyle,
    type BoardActions,
} from "../src/scenes/game/boardCellStyle";
import { buildMatchBoard } from "../src/simulation/finalBoard";
import { cloneMatchState, createStrategicSnapshot } from "../src/simulation/matchState";
import { createMovementOptions } from "../src/simulation/movementOptions";
import { createInitialState } from "../src/simulation/simulator";
import { findSummonPlacementChoices } from "../src/simulation/summonPlacement";
import type { PlacedMonster, PlayerId, Position } from "../src/types/GameTypes";

const board = getDefaultBoard();
const starts = getStartingPositions(board);

function createState(enabled: boolean) {
    const configuration = { ...getDefaultGameConfiguration(), startingTerritory: enabled };
    return createInitialState(
        { games: 1, seed: 731, maxTurns: 10, profile1: "balanced", profile2: "balanced" },
        configuration,
        1,
        undefined,
        createMatchRandomStreams(731),
    );
}

class TerritoryScene extends GameSceneMovement {
    protected playComputerTurn(): void {}
    protected drawBoard(): void {}
    protected render(): void {}
    protected get hudActions(): GameHudActions {
        throw new Error("Interface non utilisée par ce test.");
    }

    configure(enabled: boolean): void {
        this.init({
            mode: "local",
            board,
            configuration: { ...getDefaultGameConfiguration(), startingTerritory: enabled },
        });
    }

    canPlace(origin: Position, player: PlayerId): boolean {
        return this.canPlaceMonster(origin, player);
    }

    movement(monster: PlacedMonster, destination: Position) {
        this.placedMonsters = [monster];
        return this.getMovementOptions(monster, destination);
    }

    state() {
        return this.viewState;
    }
}

describe("territoire initial", () => {
    it("active les zones initiales par défaut, les migre et conserve les anciennes parties", () => {
        const configuration = getDefaultGameConfiguration();
        expect(configuration.startingTerritory).toBe(true);
        const legacy: Record<string, unknown> = { ...configuration, version: 9 };
        delete legacy.startingTerritory;
        expect(parseGameConfiguration(legacy)?.startingTerritory).toBe(true);
        expect(parseSavedMatchConfiguration(legacy)?.startingTerritory).toBe(false);
        expect(parseGameConfiguration({ ...configuration, startingTerritory: "true" })).toBeNull();
        configuration.startingTerritory = false;
        expect(
            parseGameConfiguration(JSON.parse(serializeGameConfiguration(configuration))),
        ).toEqual(configuration);
    });
    it("autorise le premier déploiement au bord du réseau initial dans le jeu et la simulation", () => {
        const scene = new TerritoryScene();
        scene.configure(true);
        const state = createState(true);
        const origin = { x: 2, y: starts[1].y - 1 };
        const cells = getPatternCells(PLACEMENT_PATTERNS[0], origin, 0, false);
        expect(scene.canPlace(origin, 1)).toBe(true);
        const placements = findSummonPlacementChoices(state, board, 1, Infinity, true);
        expect(placements).toContainEqual({ position: cells[0], cells });
        expect(
            placements.every(
                ({ cells }) =>
                    !cells.some((cell) => cell.x === starts[1].x && cell.y === starts[1].y),
            ),
        ).toBe(true);

        const enemyOrigin = { x: board.width - 4, y: starts[2].y - 1 };
        expect(scene.canPlace(enemyOrigin, 1)).toBe(false);
        scene.configure(false);
        expect(scene.canPlace(origin, 1)).toBe(false);
        expect(
            findSummonPlacementChoices(createState(false), board, 1, Infinity, true),
        ).not.toContainEqual({ position: cells[0], cells });
    });

    it("permet de parcourir la zone initiale sans rendre la base traversable", () => {
        const state = createState(true);
        const definition = getDefaultGameConfiguration().monsters[0];
        const source = { x: 1, y: starts[1].y };
        const monster = createPlacedMonster(
            "monster-1",
            { ...definition, flying: false, movementRange: 3 },
            1,
            source,
            [source],
            0,
        );
        const destination = { x: 1, y: starts[1].y - 2 };
        state.monsters = [monster];
        const options = { ...createMovementOptions(state, board, monster), destination };
        expect(getMonsterMovementPath(options)).toHaveLength(3);
        expect(getMonsterMovementPath({ ...options, destination: starts[1] })).toEqual([]);
        const scene = new TerritoryScene();
        scene.configure(true);
        expect(scene.movement(monster, destination)).toEqual(options);
        state.startingTerritory = false;
        expect(
            getMonsterMovementPath({
                ...createMovementOptions(state, board, monster),
                destination,
            }),
        ).toEqual([]);
    });

    it("colore et exporte les zones sans ajouter de monstres ni consommer de ressources", () => {
        const scene = new TerritoryScene();
        scene.configure(true);
        const state = createState(true);
        const actions: BoardActions = {
            canPlace: () => false,
            canMove: () => false,
            canAttack: () => false,
            getMovementCandidates: () => [],
            getAttackCandidates: () => [],
            getAttackRange: () => [],
            getAttackPreview: () => [],
            getMaximumAttackReach: () => [],
        };
        const context = createCellRenderContext(scene.state(), actions);
        expect(getCellStyle({ x: 1, y: starts[1].y }, context).color).toBe(
            getCellStyle(starts[1], context).color,
        );
        expect(getCellStyle({ x: board.width - 2, y: starts[2].y }, context).color).toBe(
            getCellStyle(starts[2], context).color,
        );
        const finalBoard = buildMatchBoard(board, state, new Map(), []);
        const rows = finalBoard.rows.join("");
        expect(rows.match(/a/g)).toHaveLength(12);
        expect(rows.match(/b/g)).toHaveLength(12);
        expect(state.monsters).toEqual([]);
        expect(state.reserves[1]).toEqual({ invocation: 0, attack: 0, movement: 0 });
    });

    it("conserve les zones dans les branches de recherche et distingue les contextes d'évaluation", () => {
        clearStrategicContextCache();
        const state = createState(true);
        const branch = cloneMatchState(state, true);
        const snapshot = createStrategicSnapshot(branch, board, 1);
        expect(analyzeStrategicContext(snapshot).territory.controlledCells).toEqual({
            1: 12,
            2: 12,
        });
        expect(
            analyzeStrategicContext({ ...snapshot, startingTerritory: false }).territory
                .controlledCells,
        ).toEqual({ 1: 0, 2: 0 });
    });
});
