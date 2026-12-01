import { describe, expect, it } from "vitest";
import { decisionActionIdentity } from "../src/simulation/decisionActionIdentity";
import { prepareContinuationEnvironment } from "../src/simulation/decisionContinuationEnvironment";
import { inspectGeneratedActions } from "../src/simulation/decisionLegalActions";
import {
    restoreDecisionPosition,
    resumeDecisionTurn,
    strategicContext,
} from "../src/simulation/decisionReplay";
import { generateLegalStrategicActions } from "../src/simulation/strategicActions";
import { runSimulations } from "../src/simulation/simulator";

describe("inventaire des actions générées", () => {
    it("reconstruit toutes les identités générées et leurs variations sans modifier l'instantané", async () => {
        const match = runSimulations({
            games: 1,
            seed: 731,
            maxTurns: 3,
            profile1: "balanced",
            profile2: "balanced",
            decisionTraceLevel: "full",
        }).matches[0];
        const snapshot = match?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
        if (!snapshot) throw new Error("Instantané de décision complet attendu.");
        snapshot.state.monsters = [];
        snapshot.state.reserves[snapshot.player] = { invocation: 0, attack: 2, movement: 0 };
        const original = JSON.stringify(snapshot);
        const context = strategicContext(restoreDecisionPosition(snapshot));
        const identities = new Set(
            generateLegalStrategicActions(context, snapshot.player).map(decisionActionIdentity),
        );
        const report = await inspectGeneratedActions(snapshot);
        expect(new Set(report.map(({ identity }) => identity))).toEqual(
            new Set(["endTurn", ...identities]),
        );
        const conversions = report.filter(({ category }) => category === "convert");
        expect(conversions.length).toBeGreaterThan(0);
        expect(conversions.every(({ applicable }) => applicable)).toBe(true);
        expect(
            conversions.some(
                ({ immediate }) =>
                    immediate?.reserveChange.attack === -2 &&
                    immediate.reserveChange.invocation === 1,
            ),
        ).toBe(true);
        expect(JSON.stringify(snapshot)).toBe(original);

        snapshot.state.reserves[snapshot.player] = { invocation: 0, attack: 0, movement: 0 };
        expect(await inspectGeneratedActions(snapshot)).toMatchObject([
            { identity: "endTurn", applicable: true, immediate: null },
        ]);
    });

    it("conserve tous les points d'invocation légaux quand le profil adverse change", () => {
        const match = runSimulations({
            games: 1,
            seed: 817203884,
            maxTurns: 3,
            profile1: "cheap",
            profile2: "offensive",
            decisionTraceLevel: "full",
        }).matches[0];
        const snapshot = match?.decisionTraces?.find((trace) => trace.snapshot)?.snapshot;
        if (!snapshot) throw new Error("Instantané de décision complet attendu.");
        const original = generateLegalStrategicActions(
            strategicContext(restoreDecisionPosition(snapshot)),
            snapshot.player,
        ).filter((action) => action.type === "summon");
        const first = original[0];
        if (!first) throw new Error("Invocation attendue.");
        const sameFootprint = original.filter(
            (action) =>
                action.monsterId === first.monsterId &&
                action.placement.cells.map(({ x, y }) => `${x},${y}`).sort().join(";") ===
                    first.placement.cells.map(({ x, y }) => `${x},${y}`).sort().join(";"),
        );
        expect(new Set(sameFootprint.map(({ placement }) => `${placement.position.x},${placement.position.y}`)).size)
            .toBeGreaterThan(1);

        const continuation = prepareContinuationEnvironment(snapshot, 17, {
            profile: "defensive",
            engine: "heuristic",
        });
        const current = new Set(
            generateLegalStrategicActions(strategicContext(continuation), snapshot.player).map(
                decisionActionIdentity,
            ),
        );
        expect(original.every((action) => current.has(decisionActionIdentity(action)))).toBe(true);
        const alternative = sameFootprint.at(-1);
        if (!alternative) throw new Error("Autre point d'invocation attendu.");
        expect(() => resumeDecisionTurn(continuation, snapshot, alternative)).not.toThrow();
    });
});
