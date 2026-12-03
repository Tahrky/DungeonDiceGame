import type { BoardDefinition } from "../boards";
import { getStartingPositions } from "../boards";
import { getOrthogonalNeighbors, getGridDistance, positionKey } from "../geometry";
import { opposingPlayer } from "../matchRules";
import { getStartingTerritories } from "../territory";
import type { Monster, PlacedMonster, PlayerId, Position } from "../../types/GameTypes";
import { livingMonsters } from "./common";
import type { StrategicSnapshot } from "./types";

export type MonsterRole =
    | "tank"
    | "melee"
    | "ranged"
    | "mobile"
    | "control"
    | "support"
    | "healer"
    | "disruptor"
    | "territory";

export interface MonsterRoleScores {
    monsterId: string;
    scores: Record<MonsterRole, number>;
    dominantRoles: MonsterRole[];
}

export interface TerritorialAnalysis {
    accessibleCells: number;
    articulationPoints: number;
    controlledCells: Record<PlayerId, number>;
    contestedCells: number;
    territorialScore: Record<PlayerId, number>;
}

export interface StrategicContextAnalysis {
    territory: TerritorialAnalysis;
    roles: Record<PlayerId, MonsterRoleScores[]>;
    synergy: Record<PlayerId, number>;
    forceBalance: number;
    riskLevel: "protect" | "balanced" | "convert" | "comeback";
    turnsRemaining: number | null;
}

interface BoardGraph {
    cells: Position[];
    neighbors: Map<string, string[]>;
    articulationPoints: Set<string>;
}

const graphCache = new Map<string, BoardGraph>();
const MAX_STATIC_GRAPH_CACHE = 32;
const MAX_DYNAMIC_CONTEXT_CACHE = 1024;
const CONTEXT_VERSION = 3;

interface DynamicContextEntry {
    hash: string;
    signature: string;
    context: StrategicContextAnalysis;
    calculationTimeMs: number;
}

export interface StrategicContextCacheStats {
    requests: number;
    hits: number;
    misses: number;
    collisions: number;
    equalityChecks: number;
    keyTimeMs: number;
    lookupTimeMs: number;
    calculationTimeMs: number;
    calculationTimeSavedMs: number;
    entries: number;
    signatureBytes: number;
    evictions: number;
}

const dynamicContextCache = new Map<string, DynamicContextEntry>();
const hashSignatures = new Map<string, Set<string>>();
const contextCacheStats: StrategicContextCacheStats = {
    requests: 0,
    hits: 0,
    misses: 0,
    collisions: 0,
    equalityChecks: 0,
    keyTimeMs: 0,
    lookupTimeMs: 0,
    calculationTimeMs: 0,
    calculationTimeSavedMs: 0,
    entries: 0,
    signatureBytes: 0,
    evictions: 0,
};
const ROLES: readonly MonsterRole[] = [
    "tank",
    "melee",
    "ranged",
    "mobile",
    "control",
    "support",
    "healer",
    "disruptor",
    "territory",
];

function boardKey(board: BoardDefinition): string {
    return [board.width, board.height, board.blockedCells.map(positionKey).sort().join(";")].join(
        "#",
    );
}

function createBoardGraph(board: BoardDefinition): BoardGraph {
    const blocked = new Set(board.blockedCells.map(positionKey));
    const cells: Position[] = [];
    for (let y = 0; y < board.height; y++) {
        for (let x = 0; x < board.width; x++) {
            const position = { x, y };
            if (!blocked.has(positionKey(position))) cells.push(position);
        }
    }
    const available = new Set(cells.map(positionKey));
    const neighbors = new Map(
        cells.map((cell) => [
            positionKey(cell),
            getOrthogonalNeighbors(cell)
                .filter((neighbor) => available.has(positionKey(neighbor)))
                .map(positionKey),
        ]),
    );
    const articulationPoints = findArticulationPoints(neighbors);
    return { cells, neighbors, articulationPoints };
}

function getBoardGraph(board: BoardDefinition): BoardGraph {
    const key = boardKey(board);
    let graph = graphCache.get(key);
    if (!graph) {
        graph = createBoardGraph(board);
        if (graphCache.size >= MAX_STATIC_GRAPH_CACHE) {
            const oldest = graphCache.keys().next().value;
            if (oldest !== undefined) graphCache.delete(oldest);
        }
        graphCache.set(key, graph);
    }
    return graph;
}

function findArticulationPoints(neighbors: ReadonlyMap<string, string[]>): Set<string> {
    const result = new Set<string>();
    const discovery = new Map<string, number>();
    const low = new Map<string, number>();
    let time = 0;
    const visit = (node: string, parent?: string) => {
        discovery.set(node, time);
        low.set(node, time++);
        let children = 0;
        for (const adjacent of neighbors.get(node) ?? []) {
            if (!discovery.has(adjacent)) {
                children++;
                visit(adjacent, node);
                low.set(node, Math.min(low.get(node)!, low.get(adjacent)!));
                if (
                    (parent === undefined && children > 1) ||
                    (parent !== undefined &&
                        discovery.get(node)! <= low.get(adjacent)! &&
                        parent !== node)
                ) {
                    result.add(node);
                }
            } else if (adjacent !== parent) {
                low.set(node, Math.min(low.get(node)!, discovery.get(adjacent)!));
            }
        }
    };
    for (const node of neighbors.keys()) {
        if (!discovery.has(node)) visit(node);
    }
    return result;
}

function roleScores(monster: Monster): Record<MonsterRole, number> {
    const attacks = monster.attacks;
    const maxRange = Math.max(
        0,
        ...attacks.map(({ pattern }) =>
            "range" in pattern ? pattern.range : pattern.type === "adjacent" ? 1 : 0,
        ),
    );
    const hasSupport = attacks.some(
        (attack) =>
            attack.targetsAlliesOnly ||
            attack.healAmount ||
            attack.cooldownReduction ||
            attack.attackDamageBonus ||
            attack.attackCostReduction ||
            attack.movementRangeBonus ||
            attack.movementCostReduction,
    );
    const control = attacks.some((attack) => attack.statusEffect);
    const area = attacks.filter(
        (attack) =>
            attack.pattern.type !== "adjacent" &&
            (attack.hitsAllies === true ||
                attack.pattern.type === "directionalArea" ||
                attack.pattern.type === "selfRadius"),
    ).length;
    return {
        tank: Math.min(3, monster.hp / 3 + (monster.armor ?? 0)),
        melee: attacks.some((attack) => attack.pattern.type === "adjacent" || maxRange <= 1)
            ? 1
            : 0,
        ranged: maxRange > 1 ? Math.min(2, maxRange / 3) : 0,
        mobile: Math.min(
            2,
            monster.movementRange / 2 +
                (monster.movementActionsPerTurn ?? 1) -
                1 +
                (monster.canPassHostiles || monster.flying ? 0.5 : 0),
        ),
        control: control ? 1.5 : area > 0 ? 0.5 : 0,
        support: hasSupport ? 2 : 0,
        healer: attacks.some((attack) => (attack.healAmount ?? 0) > 0) ? 2 : 0,
        disruptor:
            attacks.some((attack) => attack.statusEffect?.type === "sleep") ||
            (monster.bonusDamageFromBehind ?? 0) > 0
                ? 1.5
                : 0,
        territory: Math.min(
            2,
            monster.movementRange * 0.25 + (monster.canPassHostiles || monster.flying ? 1 : 0),
        ),
    };
}

export function detectMonsterRoles(monster: Monster): MonsterRoleScores {
    const scores = roleScores(monster);
    const threshold = Math.max(...Object.values(scores)) * 0.7;
    return {
        monsterId: monster.id,
        scores,
        dominantRoles: ROLES.filter((role) => scores[role] >= threshold && scores[role] > 0),
    };
}

function distanceToClosest(position: Position, monsters: readonly PlacedMonster[]): number {
    return monsters.length === 0
        ? Number.POSITIVE_INFINITY
        : Math.min(...monsters.map((monster) => getGridDistance(position, monster.position)));
}

export function analyzeTerritory(snapshot: StrategicSnapshot): TerritorialAnalysis {
    const graph = getBoardGraph({
        ...snapshot.board,
        blockedCells: [...snapshot.board.blockedCells, ...(snapshot.blockedCells ?? [])],
    });
    const starts = getStartingPositions(snapshot.board);
    const own = livingMonsters(snapshot, snapshot.currentPlayer);
    const opponent = livingMonsters(snapshot, opposingPlayer(snapshot.currentPlayer));
    const startingCells = getStartingTerritories(snapshot.board, snapshot.startingTerritory);
    const startingKeys = {
        1: new Set(startingCells[1].map(positionKey)),
        2: new Set(startingCells[2].map(positionKey)),
    };
    const controlledCells = { 1: 0, 2: 0 } as Record<PlayerId, number>;
    const territorialScore = { 1: 0, 2: 0 } as Record<PlayerId, number>;
    let contestedCells = 0;
    for (const cell of graph.cells) {
        const key = positionKey(cell);
        const ownDistance = startingKeys[snapshot.currentPlayer].has(key)
            ? 0
            : distanceToClosest(cell, own);
        const enemyDistance = startingKeys[opposingPlayer(snapshot.currentPlayer)].has(key)
            ? 0
            : distanceToClosest(cell, opponent);
        const closest = Math.min(ownDistance, enemyDistance);
        if (!Number.isFinite(closest)) continue;
        const staticValue =
            1 +
            (graph.articulationPoints.has(positionKey(cell)) ? 1.5 : 0) +
            Math.max(
                0,
                6 - Math.abs(getGridDistance(cell, starts[1]) - getGridDistance(cell, starts[2])),
            ) *
                0.1;
        if (ownDistance <= 2 && ownDistance + 1 < enemyDistance) {
            controlledCells[snapshot.currentPlayer]++;
            territorialScore[snapshot.currentPlayer] += staticValue;
        } else if (enemyDistance <= 2 && enemyDistance + 1 < ownDistance) {
            const enemyPlayer = opposingPlayer(snapshot.currentPlayer);
            controlledCells[enemyPlayer]++;
            territorialScore[enemyPlayer] += staticValue;
        } else if (ownDistance <= 3 && enemyDistance <= 3) {
            contestedCells++;
        }
    }
    return {
        accessibleCells: graph.cells.length,
        articulationPoints: graph.articulationPoints.size,
        controlledCells,
        contestedCells,
        territorialScore,
    };
}

export function analyzeSynergy(snapshot: StrategicSnapshot, player: PlayerId): number {
    const allies = livingMonsters(snapshot, player);
    let score = 0;
    for (const supporter of allies) {
        const supportAttacks = supporter.monster.attacks.filter(
            (attack) =>
                attack.targetsAlliesOnly &&
                (attack.healAmount ||
                    attack.clearsStatusEffects ||
                    attack.cooldownReduction ||
                    attack.attackDamageBonus ||
                    attack.attackCostReduction ||
                    attack.movementRangeBonus ||
                    attack.movementCostReduction),
        );
        for (const attack of supportAttacks) {
            const reach = "range" in attack.pattern ? attack.pattern.range : 1;
            const beneficiaries = allies.filter(
                (ally) =>
                    ally.id !== supporter.id &&
                    getGridDistance(supporter.position, ally.position) <= reach,
            );
            score +=
                beneficiaries.length *
                (1 +
                    (attack.healAmount ? 0.5 : 0) +
                    (attack.attackDamageBonus ? 0.5 : 0) +
                    (attack.cooldownReduction ? 0.5 : 0));
        }
    }
    return score;
}

function calculateStrategicContext(snapshot: StrategicSnapshot): StrategicContextAnalysis {
    const opponent = opposingPlayer(snapshot.currentPlayer);
    const starts = getStartingPositions(snapshot.board);
    const territory = analyzeTerritory(snapshot);
    const contextualRoles = (player: PlayerId) =>
        livingMonsters(snapshot, player).map(({ id, monster, position }) => {
            const detected = detectMonsterRoles(monster);
            const scores = { ...detected.scores };
            for (const [role, adjustment] of Object.entries(
                snapshot.monsterRoleOverrides?.[monster.id] ?? {},
            )) {
                const typedRole = role as MonsterRole;
                if (typeof adjustment === "number") scores[typedRole] += adjustment;
            }
            if (getGridDistance(position, starts[player]) <= 5 && scores.tank > 0) {
                scores.tank += 0.5;
            }
            if (
                getGridDistance(position, starts[opposingPlayer(player)]) <= 5 &&
                scores.melee + scores.ranged > 0
            ) {
                scores.territory += 0.25;
            }
            const threshold = Math.max(...Object.values(scores)) * 0.7;
            return {
                ...detected,
                monsterId: id,
                scores,
                dominantRoles: ROLES.filter(
                    (role) => scores[role] >= threshold && scores[role] > 0,
                ),
            };
        });
    const roles = {
        [snapshot.currentPlayer]: contextualRoles(snapshot.currentPlayer),
        [opponent]: contextualRoles(opponent),
    } as Record<PlayerId, MonsterRoleScores[]>;
    const synergy = {
        [snapshot.currentPlayer]: analyzeSynergy(snapshot, snapshot.currentPlayer),
        [opponent]: analyzeSynergy(snapshot, opponent),
    } as Record<PlayerId, number>;
    const forceBalance =
        territory.territorialScore[snapshot.currentPlayer] -
        territory.territorialScore[opponent] +
        (snapshot.health[snapshot.currentPlayer] - snapshot.health[opponent]) * 2 +
        (livingMonsters(snapshot, snapshot.currentPlayer).length -
            livingMonsters(snapshot, opponent).length);
    const turnsRemaining =
        snapshot.maxTurns === undefined ? null : Math.max(0, snapshot.maxTurns - snapshot.turn);
    const riskLevel =
        forceBalance > 3
            ? turnsRemaining !== null && turnsRemaining <= 3
                ? "convert"
                : "protect"
            : forceBalance < -3
              ? "comeback"
              : "balanced";
    return {
        territory,
        roles,
        synergy,
        forceBalance,
        riskLevel,
        turnsRemaining,
    };
}

function hashSignature(value: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index++) {
        hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
}

function createContextSignature(snapshot: StrategicSnapshot): string {
    return JSON.stringify({
        version: CONTEXT_VERSION,
        board: [
            snapshot.board.width,
            snapshot.board.height,
            [...snapshot.board.blockedCells, ...(snapshot.blockedCells ?? [])]
                .map(positionKey)
                .sort(),
        ],
        player: snapshot.currentPlayer,
        startingTerritory: snapshot.startingTerritory === true,
        turn: snapshot.turn,
        maxTurns: snapshot.maxTurns ?? null,
        health: snapshot.health,
        monsters: snapshot.monsters
            .map((monster) => ({
                id: monster.id,
                monsterId: monster.monster.id,
                owner: monster.owner,
                position: monster.position,
                alive: monster.currentHp > 0,
            }))
            .sort((first, second) => first.id.localeCompare(second.id)),
        roleOverrides: snapshot.monsterRoleOverrides ?? null,
    });
}

function evictContextIfNeeded(): void {
    if (dynamicContextCache.size < MAX_DYNAMIC_CONTEXT_CACHE) return;
    const oldest = dynamicContextCache.keys().next().value;
    if (oldest === undefined) return;
    const removed = dynamicContextCache.get(oldest)!;
    dynamicContextCache.delete(oldest);
    const bucket = hashSignatures.get(removed.hash);
    bucket?.delete(removed.signature);
    if (bucket?.size === 0) hashSignatures.delete(removed.hash);
    contextCacheStats.evictions++;
}

function storeContext(entry: DynamicContextEntry): void {
    evictContextIfNeeded();
    dynamicContextCache.delete(entry.signature);
    dynamicContextCache.set(entry.signature, entry);
    const signatures = hashSignatures.get(entry.hash) ?? new Set<string>();
    if (signatures.size > 0 && !signatures.has(entry.signature)) {
        contextCacheStats.collisions++;
    }
    signatures.add(entry.signature);
    hashSignatures.set(entry.hash, signatures);
    contextCacheStats.signatureBytes = [...dynamicContextCache.keys()].reduce(
        (total, key) => total + key.length * 2,
        0,
    );
}

export function clearStrategicContextCache(): void {
    dynamicContextCache.clear();
    hashSignatures.clear();
    contextCacheStats.entries = 0;
    contextCacheStats.signatureBytes = 0;
}

export function resetStrategicContextCacheStats(): void {
    Object.assign(contextCacheStats, {
        requests: 0,
        hits: 0,
        misses: 0,
        collisions: 0,
        equalityChecks: 0,
        keyTimeMs: 0,
        lookupTimeMs: 0,
        calculationTimeMs: 0,
        calculationTimeSavedMs: 0,
        entries: dynamicContextCache.size,
        signatureBytes: contextCacheStats.signatureBytes,
        evictions: 0,
    });
}

export function getStrategicContextCacheStats(): Readonly<StrategicContextCacheStats> {
    return { ...contextCacheStats, entries: dynamicContextCache.size };
}

export function analyzeStrategicContext(
    snapshot: StrategicSnapshot,
    cacheMode: "off" | "on" | "verify" = "off",
): StrategicContextAnalysis {
    contextCacheStats.requests++;
    if (cacheMode === "off") {
        const startedAt = performance.now();
        const result = calculateStrategicContext(snapshot);
        contextCacheStats.calculationTimeMs += performance.now() - startedAt;
        return result;
    }

    const keyStartedAt = performance.now();
    const signature = createContextSignature(snapshot);
    const hash = hashSignature(signature);
    contextCacheStats.keyTimeMs += performance.now() - keyStartedAt;
    const lookupStartedAt = performance.now();
    const cached = dynamicContextCache.get(signature);
    contextCacheStats.lookupTimeMs += performance.now() - lookupStartedAt;
    contextCacheStats.equalityChecks++;
    if (cached) {
        dynamicContextCache.delete(signature);
        dynamicContextCache.set(signature, cached);
        contextCacheStats.hits++;
        contextCacheStats.calculationTimeSavedMs += cached.calculationTimeMs;
        if (cacheMode === "verify") {
            const calculated = calculateStrategicContext(snapshot);
            if (JSON.stringify(calculated) !== JSON.stringify(cached.context)) {
                throw new Error("Le cache de contexte stratégique a produit un état incohérent.");
            }
        }
        return cached.context;
    }

    const calculateStartedAt = performance.now();
    const calculated = calculateStrategicContext(snapshot);
    const calculationTimeMs = performance.now() - calculateStartedAt;
    contextCacheStats.calculationTimeMs += calculationTimeMs;
    contextCacheStats.misses++;
    storeContext({ hash, signature, context: calculated, calculationTimeMs });
    return calculated;
}
