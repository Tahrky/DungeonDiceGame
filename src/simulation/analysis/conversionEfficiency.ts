import type { MatchResult, SimulationEvent } from "../types";
import type { PlayerId } from "../../types/GameTypes";

export interface ConversionOutcome {
    player: PlayerId;
    turn: number;
    targetSymbol: "invocation" | "attack" | "movement" | "unknown";
    followedBy: "summon" | "attack" | "move" | "none";
}

export function analyzeConversionOutcomes(matches: readonly MatchResult[]): ConversionOutcome[] {
    return matches.flatMap((match) => analyzeMatchConversions(match.history ?? []));
}

function analyzeMatchConversions(history: readonly SimulationEvent[]): ConversionOutcome[] {
    const outcomes: ConversionOutcome[] = [];
    for (let index = 0; index < history.length; index++) {
        const event = history[index]!;
        if (event.type !== "strategy" || !event.description.startsWith("Conversion tactique : ")) {
            continue;
        }
        let followedBy: ConversionOutcome["followedBy"] = "none";
        for (let nextIndex = index + 1; nextIndex < history.length; nextIndex++) {
            const next = history[nextIndex]!;
            if (
                next.turn !== event.turn ||
                next.player !== event.player ||
                next.type === "turnEnd"
            ) {
                break;
            }
            if (next.type === "invocation") {
                followedBy = "summon";
                break;
            }
            if (next.type === "attack") {
                followedBy = "attack";
                break;
            }
            if (next.type === "movement") {
                followedBy = "move";
                break;
            }
        }
        const targetMatch = event.description.match(/ vers (invocation|attack|movement)\.$/);
        outcomes.push({
            player: event.player,
            turn: event.turn,
            targetSymbol: (targetMatch?.[1] as ConversionOutcome["targetSymbol"]) ?? "unknown",
            followedBy,
        });
    }
    return outcomes;
}
