import { describe, expect, it } from "vitest";
import { budgetExhausted } from "../src/simulation/strategicSearchBudget";

describe("motif de limite de recherche", () => {
    function budget() {
        return {
            nodes: 0,
            nodeLimit: 10,
            workLimit: 100,
            deadline: Number.POSITIVE_INFINITY,
            performance: {
                candidateGenerated: 0,
                candidateScored: 0,
                statesCloned: 0,
                evaluations: 0,
            },
            limitReason: undefined as "nodes" | "work" | "time" | undefined,
        };
    }

    it("distingue les limites de nœuds, de travail et de temps", () => {
        const nodeBudget = budget();
        nodeBudget.nodes = 10;
        expect(budgetExhausted(nodeBudget)).toBe(true);
        expect(nodeBudget.limitReason).toBe("nodes");

        const workBudget = budget();
        workBudget.performance.candidateScored = 50;
        expect(budgetExhausted(workBudget)).toBe(true);
        expect(workBudget.limitReason).toBe("work");

        const timeBudget = budget();
        timeBudget.deadline = 0;
        expect(budgetExhausted(timeBudget)).toBe(true);
        expect(timeBudget.limitReason).toBe("time");
    });

    it("conserve le premier motif constaté sans signaler de limite prématurée", () => {
        const remaining = budget();
        expect(budgetExhausted(remaining)).toBe(false);
        expect(remaining.limitReason).toBeUndefined();
        remaining.deadline = 0;
        expect(budgetExhausted(remaining)).toBe(true);
        remaining.nodes = remaining.nodeLimit;
        expect(budgetExhausted(remaining)).toBe(true);
        expect(remaining.limitReason).toBe("time");
    });
});
