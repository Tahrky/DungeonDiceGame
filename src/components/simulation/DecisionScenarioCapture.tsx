import { useState } from "react";
import type { DecisionScenarioCategory } from "../../persistence/decisionScenarioLibrary";

export const DECISION_SCENARIO_CATEGORIES: readonly DecisionScenarioCategory[] = [
    "combat",
    "defense",
    "economy",
    "summon",
    "mobility",
    "territory",
    "synergy",
    "endgame",
    "special",
];

export function DecisionScenarioCapture({
    disabled,
    onSave,
}: {
    disabled: boolean;
    onSave: (input: {
        name: string;
        description: string;
        categories: DecisionScenarioCategory[];
    }) => void;
}) {
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [categories, setCategories] = useState<DecisionScenarioCategory[]>(["special"]);

    return (
        <div className="simulation-file-actions">
            <input
                aria-label="Nom du scénario"
                placeholder="Nom du scénario"
                value={name}
                onChange={(event) => setName(event.target.value)}
            />
            <input
                aria-label="Description du scénario"
                placeholder="Description facultative"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
            />
            <label>
                Catégories du scénario
                <select
                    multiple
                    value={categories}
                    onChange={(event) =>
                        setCategories(
                            DECISION_SCENARIO_CATEGORIES.filter((category) =>
                                Array.from(event.target.selectedOptions).some(
                                    (option) => option.value === category,
                                ),
                            ),
                        )
                    }
                >
                    {DECISION_SCENARIO_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                            {category}
                        </option>
                    ))}
                </select>
            </label>
            <button
                className="secondary-button"
                onClick={() => onSave({ name, description, categories })}
                disabled={disabled}
            >
                Sauvegarder l’état complet
            </button>
        </div>
    );
}
