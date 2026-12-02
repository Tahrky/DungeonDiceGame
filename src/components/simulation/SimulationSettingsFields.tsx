import { NumberField, ProfileSelect, SelectField, ToggleField } from "../common/FormFields";
import { CROSS_PROFILE_MATCHUP_COUNT } from "../../simulation/workerPool";
import { ADAPTIVE_SEARCH_PRESETS } from "../../simulation/adaptiveSearch";
import type { SimulationFormChange, SimulationFormValues } from "./simulationForm";

interface SimulationSettingsFieldsProps {
    readonly values: SimulationFormValues;
    readonly onChange: SimulationFormChange;
}

function PlayerSearchSettings({
    player,
    engine,
    values,
    onChange,
}: {
    readonly player: 1 | 2;
    readonly engine: SimulationFormValues["engine1"];
    readonly values: SimulationFormValues;
    readonly onChange: SimulationFormChange;
}) {
    if (engine === "heuristic") return null;
    const field = <Suffix extends "1" | "2">(name: string, suffix: Suffix) =>
        `${name}${suffix}` as keyof SimulationFormValues;
    const suffix = String(player) as "1" | "2";
    const adaptiveKey = field("adaptiveSearchEnabled", suffix);
    const adaptive = values[adaptiveKey] as boolean;
    const get = (name: string) => values[field(name, suffix)] as string;
    const getBoolean = (name: string) => values[field(name, suffix)] as boolean;
    const changeString = (name: string) => (value: string) => onChange(field(name, suffix), value);
    const changeBoolean = (name: string) => (value: boolean) =>
        onChange(field(name, suffix), value);

    if (engine === "mcts") {
        return (
            <section>
                <h4>Recherche du joueur {player} — MCTS</h4>
                <div className="settings-grid">
                    <NumberField
                        label="Itérations MCTS"
                        min={0}
                        max={100000}
                        value={get("mctsMaxIterations")}
                        onChange={changeString("mctsMaxIterations")}
                    />
                    <NumberField
                        label="Budget MCTS (ms, 0 = désactivé)"
                        min={0}
                        max={60000}
                        value={get("mctsTimeBudgetMs")}
                        onChange={changeString("mctsTimeBudgetMs")}
                    />
                    <NumberField
                        label="Nœuds maximum"
                        min={1}
                        max={100000}
                        value={get("mctsMaxTreeNodes")}
                        onChange={changeString("mctsMaxTreeNodes")}
                    />
                    <SelectField
                        label="Sélection"
                        value={get("mctsSelectionPolicy")}
                        onChange={(value) =>
                            onChange(
                                field("mctsSelectionPolicy", suffix),
                                value as "uct" | "puct",
                            )
                        }
                    >
                        <option value="uct">UCT</option>
                        <option value="puct">PUCT</option>
                    </SelectField>
                    <NumberField
                        label="Constante cPUCT"
                        min={0}
                        max={100}
                        step={0.1}
                        value={get("mctsCPuct")}
                        onChange={changeString("mctsCPuct")}
                    />
                    <ToggleField
                        label="Priors heuristiques"
                        checked={getBoolean("mctsUseHeuristicPriors")}
                        onChange={changeBoolean("mctsUseHeuristicPriors")}
                    />
                    <SelectField
                        label="Politique de rollout"
                        value={get("mctsRolloutPolicy")}
                        onChange={(value) =>
                            onChange(
                                field("mctsRolloutPolicy", suffix),
                                value as SimulationFormValues["mctsRolloutPolicy1"],
                            )
                        }
                    >
                        <option value="random">Aléatoire</option>
                        <option value="heuristic">Heuristique diversifiée</option>
                        <option value="epsilonGreedy">Epsilon-greedy</option>
                        <option value="softmax">Softmax</option>
                    </SelectField>
                    <NumberField
                        label="Horizon rollout (tours)"
                        min={1}
                        max={100}
                        value={get("mctsRolloutMaxTurns")}
                        onChange={changeString("mctsRolloutMaxTurns")}
                    />
                    <NumberField
                        label="Actions maximum par rollout"
                        min={1}
                        max={10000}
                        value={get("mctsRolloutMaxActions")}
                        onChange={changeString("mctsRolloutMaxActions")}
                    />
                    <NumberField
                        label="Epsilon"
                        min={0}
                        max={1}
                        step={0.05}
                        value={get("mctsRolloutEpsilon")}
                        onChange={changeString("mctsRolloutEpsilon")}
                    />
                    <NumberField
                        label="Température Softmax"
                        min={0.01}
                        max={100}
                        step={0.1}
                        value={get("mctsRolloutTemperature")}
                        onChange={changeString("mctsRolloutTemperature")}
                    />
                    <SelectField
                        label="Évaluation à l’horizon"
                        value={get("mctsRewardMode")}
                        onChange={(value) =>
                            onChange(
                                field("mctsRewardMode", suffix),
                                value as "heuristic" | "terminalOnly",
                            )
                        }
                    >
                        <option value="heuristic">Heuristique calibrée</option>
                        <option value="terminalOnly">Résultats terminaux seuls</option>
                    </SelectField>
                    <NumberField
                        label="Échelle de récompense heuristique"
                        min={1}
                        max={10000}
                        value={get("mctsRewardScale")}
                        onChange={changeString("mctsRewardScale")}
                    />
                    <ToggleField
                        label="Progressive widening"
                        checked={getBoolean("progressiveWideningEnabled")}
                        onChange={changeBoolean("progressiveWideningEnabled")}
                    />
                    <NumberField
                        label="Progressive widening k"
                        min={0}
                        max={100}
                        step={0.1}
                        value={get("progressiveWideningK")}
                        onChange={changeString("progressiveWideningK")}
                    />
                    <NumberField
                        label="Progressive widening alpha"
                        min={0}
                        max={1}
                        step={0.05}
                        value={get("progressiveWideningAlpha")}
                        onChange={changeString("progressiveWideningAlpha")}
                    />
                    <NumberField
                        label="Largeur initiale"
                        min={1}
                        max={10000}
                        value={get("progressiveWideningInitialWidth")}
                        onChange={changeString("progressiveWideningInitialWidth")}
                    />
                </div>
                <p className="simulation-description">
                    Ces options sont propres au joueur. Les rollouts utilisent les évaluations du
                    profil du joueur qui agit; PUCT est distinct d’UCT et guide aussi l’expansion.
                </p>
            </section>
        );
    }

    return (
        <section>
            <h4>
                Recherche du joueur {player} — {engine === "hybrid" ? "hybride" : "Minimax"}
            </h4>
            <ToggleField
                label="Recherche adaptative selon la criticité"
                checked={adaptive}
                onChange={(value) => onChange(adaptiveKey, value)}
            />
            {!adaptive && (
                <div className="settings-grid">
                    <NumberField
                        label="Profondeur maximale"
                        min={1}
                        max={10}
                        value={get("expectiminimaxMaxDepth")}
                        onChange={changeString("expectiminimaxMaxDepth")}
                    />
                    <NumberField
                        label="Largeur des branches"
                        min={1}
                        max={50}
                        value={get("expectiminimaxBranchWidth")}
                        onChange={changeString("expectiminimaxBranchWidth")}
                    />
                    <NumberField
                        label="Budget de nœuds"
                        min={1}
                        max={100000}
                        value={get("expectiminimaxNodeBudget")}
                        onChange={changeString("expectiminimaxNodeBudget")}
                    />
                    <NumberField
                        label="Budget temporel (ms)"
                        min={1}
                        max={60000}
                        value={get("strategicTimeBudgetMs")}
                        onChange={changeString("strategicTimeBudgetMs")}
                    />
                    <NumberField
                        label="Plafond adaptatif de nœuds"
                        min={1}
                        max={100000}
                        value={get("maxAdaptiveNodeBudget")}
                        onChange={changeString("maxAdaptiveNodeBudget")}
                    />
                    <NumberField
                        label="Réserve critique par tour"
                        min={0}
                        max={100000}
                        value={get("reservedCriticalNodes")}
                        onChange={changeString("reservedCriticalNodes")}
                    />
                </div>
            )}
            {adaptive && (
                <div className="simulation-description">
                    <p>
                        Les paramètres sont automatiquement déterminés par le moteur ; les valeurs
                        manuelles sont conservées mais ne sont pas utilisées.
                    </p>
                    {Object.entries(ADAPTIVE_SEARCH_PRESETS).map(([level, preset]) => (
                        <span key={level}>
                            {level}: {preset.maxDepth} pli(s), largeur {preset.branchWidth},{" "}
                            {preset.nodeBudget} nœuds, {preset.timeBudgetMs} ms.{" "}
                        </span>
                    ))}
                </div>
            )}
        </section>
    );
}

export function SimulationSettingsFields({ values, onChange }: SimulationSettingsFieldsProps) {
    const { crossProfileMode, recordDecisionTraces } = values;
    const countKey = crossProfileMode ? "repetitionCount" : "gameCount";
    const bind =
        <Key extends keyof SimulationFormValues>(key: Key) =>
        (value: SimulationFormValues[Key]) =>
            onChange(key, value);
    const adaptive = values.adaptiveSearchEnabled;

    return (
        <>
            <div className="settings-grid">
                {values.simulationMode === "classic" && !crossProfileMode && (
                    <>
                        <ProfileSelect
                            label="Profil du joueur 1"
                            value={values.profile1}
                            onChange={bind("profile1")}
                        />
                        <ProfileSelect
                            label="Profil du joueur 2"
                            value={values.profile2}
                            onChange={bind("profile2")}
                        />
                    </>
                )}
                <NumberField
                    label={
                        values.simulationMode !== "classic"
                            ? "Parties par confrontation (1–1 000)"
                            : crossProfileMode
                              ? "Nombre de répétitions (1–1 000)"
                              : "Nombre de matchs (1–1 000)"
                    }
                    min={1}
                    max={1000}
                    value={values[countKey]}
                    onChange={bind(countKey)}
                />
                <NumberField
                    label="Seed (reproductibilité)"
                    min={0}
                    max={4294967295}
                    value={values.seed}
                    onChange={bind("seed")}
                />
                <NumberField
                    label="Limite de tours par match"
                    min={1}
                    max={1000}
                    value={values.maxTurns}
                    onChange={bind("maxTurns")}
                />
            </div>
            <SelectField
                label="Mode de simulation"
                value={values.simulationMode}
                onChange={(value) =>
                    bind("simulationMode")(value as SimulationFormValues["simulationMode"])
                }
            >
                <option value="classic">Simulation classique</option>
                <option value="engineTournament">Tournoi des IA</option>
                <option value="engineProfileTournament">Tournoi moteurs × profils</option>
            </SelectField>
            {values.simulationMode === "classic" && (
                <div className="settings-grid">
                    <SelectField
                        label="Moteur du joueur 1"
                        value={values.engine1}
                        onChange={(value) => bind("engine1")(value as typeof values.engine1)}
                    >
                        <option value="heuristic">Heuristique</option>
                        <option value="minimax">Minimax / Expectiminimax</option>
                        <option value="hybrid">Hybride</option>
                        <option value="mcts">MCTS</option>
                    </SelectField>
                    <SelectField
                        label="Moteur du joueur 2"
                        value={values.engine2}
                        onChange={(value) => bind("engine2")(value as typeof values.engine2)}
                    >
                        <option value="heuristic">Heuristique</option>
                        <option value="minimax">Minimax / Expectiminimax</option>
                        <option value="hybrid">Hybride</option>
                        <option value="mcts">MCTS</option>
                    </SelectField>
                </div>
            )}
            {values.simulationMode === "classic" && crossProfileMode && (
                <p className="simulation-description">
                    Chaque répétition fait s’affronter chaque paire de profils dans les deux sens
                    (J1 puis J2), soit {CROSS_PROFILE_MATCHUP_COUNT} matchs.
                </p>
            )}
            {values.simulationMode !== "classic" && (
                <p className="simulation-description">
                    Chaque confrontation reçoit le même nombre de parties, avec les positions de
                    départ alternées. Le nombre total de matchs est multiplié par le nombre de
                    confrontations.
                </p>
            )}
            {values.simulationMode === "classic" && (
                <ToggleField
                    label="Confrontation complète des profils"
                    checked={crossProfileMode}
                    onChange={bind("crossProfileMode")}
                />
            )}
            <ToggleField
                label="Enregistrer les évolutions des bots"
                checked={recordDecisionTraces}
                onChange={bind("recordDecisionTraces")}
            />
            {recordDecisionTraces && (
                <>
                    <SelectField
                        label="Détail des traces de décision"
                        value={values.decisionTraceLevel}
                        onChange={(value) =>
                            bind("decisionTraceLevel")(
                                value as SimulationFormValues["decisionTraceLevel"],
                            )
                        }
                    >
                        <option value="light">Léger — actions et scores</option>
                        <option value="detailed">Détaillé — actions candidates complètes</option>
                        <option value="full">Complet — état rejouable et graines aléatoires</option>
                    </SelectField>
                    <p className="simulation-description">
                        Le mode complet augmente fortement la taille des résultats. Réservez-le aux
                        parties que vous souhaitez analyser ou rejouer.
                    </p>
                </>
            )}
            <ToggleField
                label="Simulation légère sans historique détaillé"
                checked={values.lightweight}
                onChange={bind("lightweight")}
            />
            <ToggleField
                label="Activer les détails IA dans l’historique"
                checked={values.debug}
                onChange={bind("debug")}
            />
            <ToggleField
                label="Activer la recherche Minimax/Expectiminimax"
                checked={values.expectiminimax}
                onChange={bind("expectiminimax")}
            />
            {values.expectiminimax && values.simulationMode !== "classic" && (
                <>
                    <ToggleField
                        label="Recherche adaptative selon la criticité"
                        checked={values.adaptiveSearchEnabled}
                        onChange={bind("adaptiveSearchEnabled")}
                    />
                    {!adaptive && (
                        <div className="settings-grid">
                            <NumberField
                                label="Profondeur de recherche (1–10 tours)"
                                min={1}
                                max={10}
                                value={values.expectiminimaxMaxDepth}
                                onChange={bind("expectiminimaxMaxDepth")}
                            />
                            <NumberField
                                label="Largeur des branches (1–50)"
                                min={1}
                                max={50}
                                value={values.expectiminimaxBranchWidth}
                                onChange={bind("expectiminimaxBranchWidth")}
                            />
                            <NumberField
                                label="Budget de nœuds (1–100 000)"
                                min={1}
                                max={100000}
                                value={values.expectiminimaxNodeBudget}
                                onChange={bind("expectiminimaxNodeBudget")}
                            />
                            <NumberField
                                label="Budget temporel par décision (ms)"
                                min={1}
                                max={60000}
                                value={values.strategicTimeBudgetMs}
                                onChange={bind("strategicTimeBudgetMs")}
                            />
                            <NumberField
                                label="Plafond adaptatif de nœuds"
                                min={1}
                                max={100000}
                                value={values.maxAdaptiveNodeBudget}
                                onChange={bind("maxAdaptiveNodeBudget")}
                            />
                            <NumberField
                                label="Réserve critique par tour"
                                min={0}
                                max={100000}
                                value={values.reservedCriticalNodes}
                                onChange={bind("reservedCriticalNodes")}
                            />
                        </div>
                    )}
                </>
            )}
            {values.expectiminimax && values.simulationMode !== "classic" && adaptive && (
                <div className="simulation-description">
                    <p>
                        Les paramètres de recherche sont automatiquement déterminés par le moteur
                        selon la criticité de la situation. Les valeurs manuelles ne sont pas
                        utilisées.
                    </p>
                    <div className="settings-grid">
                        {Object.entries(ADAPTIVE_SEARCH_PRESETS).map(([level, preset]) => (
                            <div key={level} className="settings-field">
                                <strong>
                                    {level === "quiet"
                                        ? "Situation calme"
                                        : level === "normal"
                                          ? "Situation normale"
                                          : level === "high"
                                            ? "Situation tactique"
                                            : "Situation critique"}
                                </strong>
                                <span>
                                    {preset.maxDepth} pli(s), largeur {preset.branchWidth},{" "}
                                    {preset.nodeBudget} nœuds, {preset.timeBudgetMs} ms
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            {(values.expectiminimax ||
                values.engine1 === "mcts" ||
                values.engine2 === "mcts") &&
                values.simulationMode === "classic" && (
                    <>
                        <PlayerSearchSettings
                            player={1}
                            engine={values.engine1}
                            values={values}
                            onChange={onChange}
                        />
                        <PlayerSearchSettings
                            player={2}
                            engine={values.engine2}
                            values={values}
                            onChange={onChange}
                        />
                    </>
            )}
            {recordDecisionTraces && (
                <p className="simulation-description">
                    Les attaques examinées, leurs scores et les choix retenus seront inclus dans
                    l’export JSON.
                </p>
            )}
        </>
    );
}
