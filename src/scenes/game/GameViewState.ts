import type {
    BoardActionMode,
    BoardObstacle,
    DiceReserve,
    GameActionLogEntry,
    Monster,
    PlayerId,
    PlacedMonster,
    Position,
    RolledDie,
} from "../../types/GameTypes";

export interface GameViewState {
    currentPlayer: PlayerId;
    turnNumber: number;
    playerHealth: Record<PlayerId, number>;
    playerMaxHealth: number;
    maxMonstersPerPlayer: number;
    maxSummonsPerMonster: number;
    monstersKilledForVictory: number;
    availableMonsters: Monster[];
    computerOpponent: boolean;
    onlineGame: boolean;
    isLocalTurn: boolean;
    winner: PlayerId | null;
    hasRolled: boolean;
    rolledDice: RolledDie[];
    diceReserves: Record<PlayerId, DiceReserve>;
    actionMode: BoardActionMode;
    selectedMonster: Monster | null;
    selectedPattern: number;
    patternRotation: number;
    patternMirrored: boolean;
    patternSelectorExpanded: boolean;
    invocationMenuOpen: boolean;
    pendingCells: Position[] | null;
    lockedPreviewCell: Position | null;
    placedMonsters: PlacedMonster[];
    obstacles: BoardObstacle[];
    actionHistory: GameActionLogEntry[];
    actionHistoryScrollOffset: number;
    hoveredCell: Position | null;
    startingPositions: Record<PlayerId, Position>;
    startingTerritories?: Record<PlayerId, readonly Position[]>;
    boardOrigin: Position;
}
