import {
    DEFAULT_STRATEGIC_EVALUATION_WEIGHTS,
    STRATEGIC_EVALUATION_COMPONENTS,
    type StrategicEvaluationWeights,
} from "../../game/ai";
import { pickIndex, shuffle } from "../../game/random";

export const MIN_EVALUATION_WEIGHT = 0;
export const MAX_EVALUATION_WEIGHT = 3;

export function equalEvaluationWeights(
    first: StrategicEvaluationWeights,
    second: StrategicEvaluationWeights,
): boolean {
    return STRATEGIC_EVALUATION_COMPONENTS.every(
        (component) => first[component] === second[component],
    );
}

export function mutateEvaluationWeights(
    source: StrategicEvaluationWeights,
    random: () => number,
    generation: number,
): StrategicEvaluationWeights {
    const result = { ...source };
    const changed = generation <= 2 ? 2 : 1;
    const steps = generation <= 2 ? [-0.5, -0.25, 0.25, 0.5] : [-0.25, 0.25];
    const keys = shuffle(STRATEGIC_EVALUATION_COMPONENTS, random);
    for (const component of keys.slice(0, changed)) {
        result[component] = Math.max(
            MIN_EVALUATION_WEIGHT,
            Math.min(
                MAX_EVALUATION_WEIGHT,
                source[component] + steps[pickIndex(random(), steps.length)]!,
            ),
        );
    }
    return result;
}

export function crossoverEvaluationWeights(
    first: StrategicEvaluationWeights,
    second: StrategicEvaluationWeights,
    random: () => number,
): StrategicEvaluationWeights {
    return Object.fromEntries(
        STRATEGIC_EVALUATION_COMPONENTS.map((component) => [
            component,
            random() < 0.5 ? first[component] : second[component],
        ]),
    ) as StrategicEvaluationWeights;
}

export function createEvaluationInitialPopulation(
    populationSize: number,
    random: () => number,
): StrategicEvaluationWeights[] {
    const population: StrategicEvaluationWeights[] = [{ ...DEFAULT_STRATEGIC_EVALUATION_WEIGHTS }];
    while (population.length < populationSize) {
        population.push(mutateEvaluationWeights(DEFAULT_STRATEGIC_EVALUATION_WEIGHTS, random, 1));
    }
    return population;
}
