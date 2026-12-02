import { resolve } from "node:path";
import { TRAINING_DEFAULTS } from "../../data/configuration";
import type { BoardDefinition } from "../../game/boards";
import type { GameConfiguration } from "../../game/gameConfiguration";
import { trainBotStrategies, trainEvaluationWeights, type TrainedProfileReport } from "../training";
import type { TrainingSimulationRunner } from "../training/metrics";
import { BOT_PROFILES } from "../types";
import type { BotEngineType } from "../../game/botConfiguration";
import {
    getOptionalValue,
    parseProfileList,
    parseTrainingMode,
    parseWeightGroups,
    readIntegerOption,
    readOption,
} from "./arguments";
import { loadPreviousWeights, writeNewJsonFile } from "./files";

function formatProfileResult(profile: string, result: TrainedProfileReport): string {
    const { lower, upper } = result.candidateVsReference.confidenceInterval;
    const decision = result.validationImproved
        ? "candidat retenu"
        : `poids ${result.promotedFrom} conservés`;
    return (
        `${profile} : validation ${result.baselineValidation.score.toFixed(3)} → ` +
        `${result.candidateValidation.score.toFixed(3)}; ` +
        `delta apparié ${result.candidateVsReference.mean.toFixed(3)} ` +
        `[${lower.toFixed(3)}, ${upper.toFixed(3)}]; ${decision}`
    );
}

export async function runBotTraining(
    args: string[],
    configuration: GameConfiguration,
    board: BoardDefinition,
    simulationRunner: TrainingSimulationRunner,
): Promise<void> {
    const initializationMode = parseTrainingMode(
        readOption(args, "--training-mode", TRAINING_DEFAULTS.initializationMode),
    );
    const profiles = parseProfileList(
        readOption(args, "--training-profiles", BOT_PROFILES.join(",")),
    );
    const previousWeights = await loadPreviousWeights(getOptionalValue(args, "--previous-weights"));
    const groupsValue = getOptionalValue(args, "--training-groups");
    const report = await trainBotStrategies({
        seed: readIntegerOption(args, "--seed", TRAINING_DEFAULTS.seed, 0, 0xffff_ffff),
        maxTurns: readIntegerOption(args, "--max-turns", TRAINING_DEFAULTS.maxTurns, 1, 10000),
        trainingSeedCount: readIntegerOption(
            args,
            "--training-seeds",
            TRAINING_DEFAULTS.trainingSeedCount,
            1,
            100,
        ),
        selectionSeedCount: readIntegerOption(
            args,
            "--selection-seeds",
            TRAINING_DEFAULTS.selectionSeedCount,
            1,
            100,
        ),
        validationSeedCount: readIntegerOption(
            args,
            "--validation-seeds",
            TRAINING_DEFAULTS.validationSeedCount,
            1,
            100,
        ),
        generations: readIntegerOption(
            args,
            "--generations",
            TRAINING_DEFAULTS.generations,
            0,
            100,
        ),
        populationSize: readIntegerOption(
            args,
            "--population",
            initializationMode === "hybrid"
                ? TRAINING_DEFAULTS.hybridPopulationSize
                : TRAINING_DEFAULTS.populationSize,
            1,
            100,
        ),
        profiles,
        initializationMode,
        previousWeights,
        allowIncompatibleTransfer: args.includes("--allow-incompatible-transfer"),
        ...(groupsValue === undefined ? {} : { groups: parseWeightGroups(groupsValue) }),
        configuration,
        board,
        simulationRunner,
        onNotice: (message) => console.warn(`Avertissement : ${message}`),
        onProfileComplete: (profile, result) => console.log(formatProfileResult(profile, result)),
    });
    const output = getOptionalValue(args, "--output");
    const outputPath = await writeNewJsonFile(
        resolve(output ?? `simulation-results/bot-training-${report.trainingId}.json`),
        report,
        output === undefined,
    );
    console.log(
        `Entraînement ${report.trainingId} terminé en ${report.elapsedMs.toFixed(0)} ms. ` +
            `Rapport : ${outputPath}`,
    );
}

export async function runEvaluationTraining(
    args: string[],
    configuration: GameConfiguration,
    board: BoardDefinition,
    simulationRunner: TrainingSimulationRunner,
): Promise<void> {
    const startedAt = performance.now();
    const report = await trainEvaluationWeights(
        {
            seed: readIntegerOption(args, "--seed", TRAINING_DEFAULTS.seed, 0, 0xffff_ffff),
            maxTurns: readIntegerOption(args, "--max-turns", TRAINING_DEFAULTS.maxTurns, 1, 10000),
            trainingSeedCount: readIntegerOption(
                args,
                "--training-seeds",
                TRAINING_DEFAULTS.trainingSeedCount,
                1,
                100,
            ),
            selectionSeedCount: readIntegerOption(
                args,
                "--selection-seeds",
                TRAINING_DEFAULTS.selectionSeedCount,
                1,
                100,
            ),
            validationSeedCount: readIntegerOption(
                args,
                "--validation-seeds",
                TRAINING_DEFAULTS.validationSeedCount,
                1,
                100,
            ),
            testSeedCount: readIntegerOption(args, "--test-seeds", 2, 1, 100),
            generations: readIntegerOption(
                args,
                "--generations",
                TRAINING_DEFAULTS.generations,
                0,
                100,
            ),
            populationSize: readIntegerOption(
                args,
                "--population",
                TRAINING_DEFAULTS.populationSize,
                1,
                100,
            ),
            profile: readProfileOption(args),
            ...(getOptionalValue(args, "--evaluation-opponents") === undefined
                ? {}
                : {
                      opponents: parseProfileList(
                          getOptionalValue(args, "--evaluation-opponents")!,
                      ),
                  }),
            ...(getOptionalValue(args, "--evaluation-engines") === undefined
                ? {}
                : {
                      engines: readEvaluationEngines(args),
                  }),
            simulationRunner,
        },
        configuration,
        board,
    );
    const output = getOptionalValue(args, "--output");
    const outputPath = await writeNewJsonFile(
        resolve(output ?? `simulation-results/evaluation-training-${report.id}.json`),
        report,
        output === undefined,
    );
    console.log(
        `Optimisation d’évaluation ${report.id} terminée en ${(
            performance.now() - startedAt
        ).toFixed(0)} ms. Rapport : ${outputPath}`,
    );
}

function readProfileOption(args: string[]) {
    const profiles = parseProfileList(readOption(args, "--training-profiles", "balanced"));
    if (profiles.length !== 1) {
        throw new Error("L’optimisation d’évaluation accepte exactement un profil.");
    }
    return profiles[0]!;
}

function readEvaluationEngines(args: string[]): BotEngineType[] {
    const values = (getOptionalValue(args, "--evaluation-engines") ?? "")
        .split(",")
        .map((value) => value.trim());
    if (
        values.length === 0 ||
        values.some(
            (value) =>
                value !== "heuristic" &&
                value !== "minimax" &&
                value !== "hybrid" &&
                value !== "mcts",
        )
    ) {
        throw new Error("--evaluation-engines attend heuristic, minimax, hybrid ou mcts.");
    }
    return values as BotEngineType[];
}
