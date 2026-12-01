import {
    deleteIncompatibleDecisionScenario,
    type IncompatibleDecisionScenario,
} from "../../persistence/decisionScenarioLibrary";
import { downloadBlob } from "../../utils/browser";
import { getErrorMessage } from "../../utils/errors";

export function IncompatibleDecisionScenarios({
    records,
    disabled,
    onChange,
    onError,
}: {
    records: IncompatibleDecisionScenario[];
    disabled: boolean;
    onChange: () => Promise<void>;
    onError: (message: string) => void;
}) {
    if (records.length === 0) return null;
    return (
        <section aria-label="Scénarios incompatibles">
            <p role="alert">
                {records.length} scénario(s) incompatible(s) ne peuvent pas être rejoués.
                Exportez-les avant toute suppression si vous souhaitez les conserver.
            </p>
            <ul>
                {records.map((record, index) => (
                    <li key={record.id ?? index}>
                        {record.name} ({record.id ?? "identifiant non pris en charge"})
                        <button
                            className="secondary-button"
                            disabled={disabled}
                            onClick={() => {
                                try {
                                    downloadBlob(
                                        new Blob([JSON.stringify(record.raw, null, 2)], {
                                            type: "application/json",
                                        }),
                                        `scenario-incompatible-${index + 1}.json`,
                                    );
                                } catch (error) {
                                    onError(
                                        getErrorMessage(
                                            error,
                                            "Impossible d’exporter le scénario.",
                                        ),
                                    );
                                }
                            }}
                        >
                            Exporter
                        </button>
                        {record.id !== null && (
                            <button
                                className="secondary-button"
                                disabled={disabled}
                                onClick={() => {
                                    const id = record.id;
                                    if (id === null) return;
                                    void deleteIncompatibleDecisionScenario(id)
                                        .then(onChange)
                                        .catch((error: unknown) =>
                                            onError(
                                                getErrorMessage(
                                                    error,
                                                    "Impossible de supprimer le scénario.",
                                                ),
                                            ),
                                        );
                                }}
                            >
                                Supprimer le scénario incompatible
                            </button>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
