import { getUniqueMonsterSymbols } from "../../game/monsterSymbols";
import { buildMatchBoard } from "../../simulation/finalBoard";
import type { DecisionTraceSnapshot } from "../../simulation/types";
import { SimulationBoard } from "./SimulationBoard";

export function DecisionSnapshotView({ snapshot }: { snapshot: DecisionTraceSnapshot }) {
    const monsters = snapshot.state.monsters.map((placed) => ({
        id: placed.id,
        monsterId: placed.monster.id,
        name: placed.monster.name,
        owner: placed.owner,
        hp: placed.currentHp,
        maxHp: placed.monster.hp,
        position: placed.position,
    }));
    const match = {
        id: snapshot.matchId,
        finalBoard: buildMatchBoard(
            snapshot.board,
            snapshot.state,
            getUniqueMonsterSymbols(snapshot.configuration.monsters),
            snapshot.configuration.monsters,
        ),
        finalMonsters: monsters,
    };
    return (
        <details>
            <summary>État initial du scénario</summary>
            <p className="simulation-description">
                {snapshot.versions
                    ? `Versions : règles ${snapshot.versions.rules}, simulateur ${snapshot.versions.simulator}, évaluation ${snapshot.versions.evaluation}.`
                    : "Versions détaillées absentes : la compatibilité avec le code d’origine n’est pas vérifiable."}
            </p>
            <p>
                Tour {snapshot.turn} · joueur {snapshot.player} · PV des bases : J1{" "}
                {snapshot.state.health[1]}, J2 {snapshot.state.health[2]}.
            </p>
            <p>
                Réserves J1 : {JSON.stringify(snapshot.state.reserves[1])} · J2 :{" "}
                {JSON.stringify(snapshot.state.reserves[2])}.
            </p>
            <SimulationBoard
                match={match}
                configuration={snapshot.configuration}
                label={`Plateau initial du scénario ${snapshot.matchId}`}
            />
            <ul>
                {snapshot.state.monsters.map((monster) => (
                    <li key={monster.id}>
                        J{monster.owner} {monster.monster.name} ({monster.id}) : {monster.currentHp}
                        /{monster.monster.hp} PV, position {monster.position.x},{monster.position.y}
                        , attaques utilisées {monster.attacksUsedThisTurn}, mouvements utilisés{" "}
                        {monster.movementsUsedThisTurn}, recharges [
                        {monster.attackCooldowns.join(", ")}], effets{" "}
                        {monster.statusEffects.map((effect) => effect.type).join(", ") || "aucun"}.
                    </li>
                ))}
            </ul>
        </details>
    );
}
