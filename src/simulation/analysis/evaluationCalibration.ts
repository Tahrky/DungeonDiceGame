import type { PlayerId } from "../../types/GameTypes";
import type { MatchResult } from "../types";

export interface EvaluationCalibrationPoint {
    matchId: number;
    player: PlayerId;
    turn: number;
    turnsRemaining: number;
    score: number;
    outcome: 0 | 0.5 | 1;
}

export interface EvaluationCalibrationMetrics {
    points: number;
    directionalAccuracy: number | null;
    meanWinningScore: number | null;
    meanDrawScore: number | null;
    meanLosingScore: number | null;
    pointBiserialCorrelation: number | null;
}

export function collectEvaluationCalibration(
    matches: readonly MatchResult[],
): EvaluationCalibrationPoint[] {
    return matches.flatMap((match) =>
        (match.decisionTraces ?? []).flatMap((trace) =>
            trace.searchScore === undefined
                ? []
                : [
                      {
                          matchId: match.id,
                          player: trace.player,
                          turn: trace.turn,
                          turnsRemaining: Math.max(0, match.turns - trace.turn),
                          score: trace.searchScore,
                          outcome:
                              match.winner === null
                                  ? (0.5 as const)
                                  : match.winner === trace.player
                                    ? (1 as const)
                                    : (0 as const),
                      },
                  ],
        ),
    );
}

function average(values: readonly number[]): number | null {
    return values.length === 0
        ? null
        : values.reduce((total, value) => total + value, 0) / values.length;
}

export function analyzeEvaluationCalibration(
    points: readonly EvaluationCalibrationPoint[],
): EvaluationCalibrationMetrics {
    const decisive = points.filter(({ outcome }) => outcome !== 0.5);
    const directional = decisive.filter(
        ({ score, outcome }) => (score > 0 && outcome === 1) || (score < 0 && outcome === 0),
    );
    const winning = points.filter(({ outcome }) => outcome === 1).map(({ score }) => score);
    const drawn = points.filter(({ outcome }) => outcome === 0.5).map(({ score }) => score);
    const losing = points.filter(({ outcome }) => outcome === 0).map(({ score }) => score);
    const meanScore = average(points.map(({ score }) => score));
    const meanOutcome = average(points.map(({ outcome }) => outcome));
    let correlation: number | null = null;
    if (
        points.length >= 2 &&
        meanScore !== null &&
        meanOutcome !== null
    ) {
        const covariance = points.reduce(
            (total, point) =>
                total + (point.score - meanScore) * (point.outcome - meanOutcome),
            0,
        );
        const scoreVariance = points.reduce(
            (total, point) => total + (point.score - meanScore) ** 2,
            0,
        );
        const outcomeVariance = points.reduce(
            (total, point) => total + (point.outcome - meanOutcome) ** 2,
            0,
        );
        const denominator = Math.sqrt(scoreVariance * outcomeVariance);
        if (denominator > 0) correlation = covariance / denominator;
    }
    return {
        points: points.length,
        directionalAccuracy:
            decisive.length === 0 ? null : directional.length / decisive.length,
        meanWinningScore: average(winning),
        meanDrawScore: average(drawn),
        meanLosingScore: average(losing),
        pointBiserialCorrelation: correlation,
    };
}

