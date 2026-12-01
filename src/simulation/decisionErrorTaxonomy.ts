import {
    getDecisionScenarioSignature,
    type DecisionScenario,
} from "../persistence/decisionScenarioLibrary";
import { decisionActionIdentity } from "./decisionActionIdentity";
import type { ContinuationReport } from "./decisionContinuations";
import { findConfirmedImmediateWinMiss } from "./decisionErrorEvidence";
import { restoreDecisionPosition, strategicContext } from "./decisionReplay";
import { generateLegalStrategicActions } from "./strategicActions";
import type { StrategicBotAction } from "./strategicTypes";
import type { DecisionTraceSnapshot } from "./types";

export type ErrorHypothesisKind =
    | "victoire immédiate ignorée"
    | "conversion plutôt qu’invocation"
    | "autre cible d’attaque"
    | "autre invocation ou placement"
    | "autre déplacement"
    | "pertes plus élevées en continuation"
    | "occupation supérieure avec score inférieur";

export interface DecisionErrorFinding {
    kind: ErrorHypothesisKind;
    confidence: "confirmée" | "fortement suspectée" | "possible";
    action: string;
    alternative: string;
    description: string;
    observedRegret: number;
}

function hypothesis(
    action: StrategicBotAction,
    alternative: StrategicBotAction,
): ErrorHypothesisKind | undefined {
    if (action.type === "convert" && alternative.type === "summon")
        return "conversion plutôt qu’invocation";
    if (
        action.type === "attack" &&
        alternative.type === "attack" &&
        (action.choice.target.x !== alternative.choice.target.x ||
            action.choice.target.y !== alternative.choice.target.y)
    )
        return "autre cible d’attaque";
    if (action.type === "summon" && alternative.type === "summon")
        return "autre invocation ou placement";
    if (action.type === "move" && alternative.type === "move") return "autre déplacement";
    return undefined;
}

export function classifyDecisionErrors(
    snapshot: DecisionTraceSnapshot,
    report: ContinuationReport,
): DecisionErrorFinding[] {
    const candidates = report.outcomes.filter(
        (outcome) => outcome.confirmedError || outcome.observedRegret > 0,
    );
    if (candidates.length === 0) return [];
    const context = strategicContext(restoreDecisionPosition(snapshot));
    const legal = generateLegalStrategicActions(context, snapshot.player);
    const actions = new Map(legal.map((action) => [decisionActionIdentity(action), action]));
    const results: DecisionErrorFinding[] = [];
    for (const outcome of candidates) {
        if (outcome.confirmedError) {
            const evidence = findConfirmedImmediateWinMiss(
                context,
                outcome.action,
                legal,
                outcome.confirmedError.winningAction,
            );
            if (evidence && evidence.description === outcome.confirmedError.description) {
                results.push({
                    kind: "victoire immédiate ignorée",
                    confidence: "confirmée",
                    action: outcome.action,
                    alternative: evidence.winningAction,
                    description: evidence.description,
                    observedRegret: outcome.observedRegret,
                });
            }
            continue;
        }
        const alternatives = report.outcomes
            .filter(
                (other) =>
                    other.meanScore > outcome.meanScore &&
                    (other.action === "endTurn" || actions.has(other.action)),
            )
            .sort((a, b) => b.meanScore - a.meanScore);
        const action = actions.get(outcome.action);
        const best = action
            ? alternatives.find((other) => {
                  const alternative = actions.get(other.action);
                  return alternative && hypothesis(action, alternative);
              })
            : undefined;
        const alternativeAction = best && actions.get(best.action);
        const kind = action && alternativeAction && hypothesis(action, alternativeAction);
        if (kind && best) {
            const independentSeeds =
                report.seeds.length >= 10 && new Set(report.seeds).size === report.seeds.length;
            const bestObservedScore = Math.max(...report.outcomes.map((item) => item.meanScore));
            results.push({
                kind,
                confidence:
                    independentSeeds &&
                    best.meanScore === bestObservedScore &&
                    outcome.regretInterval[0] > 0
                        ? "fortement suspectée"
                        : "possible",
                action: outcome.action,
                alternative: best.action,
                description: `${outcome.description} → ${best.description}`,
                observedRegret: outcome.observedRegret,
            });
        }
        const bestObserved = alternatives[0];
        if (!bestObserved || (outcome.action !== "endTurn" && !action)) continue;
        if (outcome.meanLosses > bestObserved.meanLosses) {
            results.push({
                kind: "pertes plus élevées en continuation",
                confidence: "possible",
                action: outcome.action,
                alternative: bestObserved.action,
                description: `Pertes moyennes ${outcome.meanLosses.toFixed(2)} contre ${bestObserved.meanLosses.toFixed(2)} ; différence observée, pas preuve d’un sacrifice.`,
                observedRegret: outcome.observedRegret,
            });
        }
        if (outcome.meanOwnedCells > bestObserved.meanOwnedCells) {
            results.push({
                kind: "occupation supérieure avec score inférieur",
                confidence: "possible",
                action: outcome.action,
                alternative: bestObserved.action,
                description: `Cases possédées moyennes ${outcome.meanOwnedCells.toFixed(2)} contre ${bestObserved.meanOwnedCells.toFixed(2)} ; occupation observée, pas preuve de survalorisation territoriale.`,
                observedRegret: outcome.observedRegret,
            });
        }
    }
    return results;
}

export interface DecisionErrorFamily {
    kind: ErrorHypothesisKind;
    positions: number;
    confirmed: number;
    stronglySuspected: number;
    possible: number;
    meanRegret: number;
}

export function summarizeDecisionErrorFamilies(
    scenarios: readonly DecisionScenario[],
): DecisionErrorFamily[] {
    const positions = new Map<string, { scenario: DecisionScenario; timestamp: string }>();
    for (const scenario of scenarios) {
        const analysis = scenario.analyses?.at(-1);
        if (!analysis) continue;
        const key = getDecisionScenarioSignature(scenario.snapshot);
        const previous = positions.get(key);
        if (!previous || analysis.createdAt > previous.timestamp)
            positions.set(key, { scenario, timestamp: analysis.createdAt });
    }
    const families = new Map<ErrorHypothesisKind, DecisionErrorFamily>();
    for (const { scenario } of positions.values()) {
        const report = scenario.analyses!.at(-1)!.report;
        const selected = new Set(report.comparison.decisions.map((decision) => decision.action));
        const findings = classifyDecisionErrors(scenario.snapshot, report).filter((finding) =>
            selected.has(finding.action),
        );
        for (const kind of new Set(findings.map((finding) => finding.kind))) {
            const family = families.get(kind) ?? {
                kind,
                positions: 0,
                confirmed: 0,
                stronglySuspected: 0,
                possible: 0,
                meanRegret: 0,
            };
            const sameKind = findings.filter((finding) => finding.kind === kind);
            family.positions++;
            if (sameKind.some((finding) => finding.confidence === "confirmée")) family.confirmed++;
            else if (sameKind.some((finding) => finding.confidence === "fortement suspectée"))
                family.stronglySuspected++;
            else family.possible++;
            family.meanRegret += Math.max(...sameKind.map((finding) => finding.observedRegret));
            families.set(kind, family);
        }
    }
    return [...families.values()]
        .map((family) => ({ ...family, meanRegret: family.meanRegret / family.positions }))
        .sort(
            (a, b) =>
                b.confirmed - a.confirmed ||
                b.stronglySuspected - a.stronglySuspected ||
                b.positions - a.positions ||
                b.meanRegret - a.meanRegret,
        );
}
