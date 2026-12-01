# Decision analysis laboratory

## Current implementation

Simulation decision traces are opt-in. The simulation form and CLI support four levels:

- `none`: do not retain decision traces.
- `light`: retain the existing compact candidate summaries and performance counters.
- `detailed`: also retain each candidate action in serializable form.
- `full`: also capture a versioned decision snapshot for each strategic decision.

The legacy `recordDecisionTraces: true` option remains equivalent to `light` unless an
explicit `decisionTraceLevel` is provided. Use `--decision-trace-level full` in the CLI
or select the full level in the simulation laboratory. Full snapshots are limited to match
ID 1 in a batch; other matches retain light traces, preventing a large tournament from
silently retaining full states for every decision. Use a single-match batch to analyze it;
snapshots include the board, game configuration, decks, current resources and monsters,
relevant search/evaluation settings, and available dice/action PRNG states.

Each snapshot has schema version `2`; its enclosing trace uses schema version `2`.
`engineVersion` identifies the snapshot-producing code line; new snapshots also store the
existing rules, simulator and evaluation version identifiers. Explicitly incompatible
identifiers are rejected. Older schema 2 snapshots without these identifiers remain
loadable but the interface warns that their detailed compatibility cannot be checked.
Candidate heuristic scores
and completed root-search scores are stored separately. Some search scores are alpha-beta
bounds rather than exact values, so they do not establish an exact candidate ranking. The
trace does not claim that candidates omitted by generation or pruning were illegal.
New traces record whether the first observed search limit was nodes, work or time.
Reaching a limit does not necessarily mean a completed iteration was interrupted, and
simultaneous limits are reported in node, work, then time order.
Detailed and full traces retain the work-unit components even when debug timing is disabled:
generated candidates + 2 × scored candidates + state clones + evaluations. These are counts,
not attribution of CPU time to evaluation features.
For each retained root candidate, traces also distinguish a search not run, candidates
excluded by the quiet-position or low-budget root limit, candidates not reached, interrupted
evaluations, and evaluations from iterations retained or not retained by the engine.
This only describes the root search: it does not explain earlier candidate-generation
exclusions or individual alpha-beta pruning deeper in the tree. Diagnostic collection can
affect searches constrained by wall-clock time.
Detailed and full traces retain a bounded fragment of the selected search line within the
current player's turn, when an iteration was retained. It follows choices recorded at
visited maximizing nodes and stops at turn end, terminal states, or unavailable nodes.
It is not a forecast or a complete expectiminimax principal variation: a cache hit, budget,
leaf or the bounded diagnostic map may prevent reconstruction, and future dice outcomes
are distributions rather than one representative line. Imported fragments receive structural
checks but are not independently replayed.
Version identifiers are not content hashes and depend on maintainers updating them; replay
across later code changes is therefore not guaranteed.

## Scenario library

The « Analyse décisionnelle » tab shows decisions recorded in the most recently generated
simulation. Full snapshots can be saved into the browser's IndexedDB scenario library,
categorized with multiple labels and a description, duplicated, archived/restored, deleted,
and exported or imported as JSON. Completed
counterfactual reports are stored atomically with the scenario and can be reopened through
its analysis history. Snapshot signatures normalize object-key order. Saving an identical
snapshot with different descriptive metadata preserves the additional information; exact
duplicates are reused. Imported records preserve their history but receive a new local ID.
Import validates structural consistency, not the authenticity of reported results. This library
is local to the browser and is cleared by the existing local-data reset action.

For a saved full snapshot, the laboratory can run HEURISTIC, MINIMAX, and HYBRID from
independently reconstructed copies of that exact decision state. Each copy receives the same
configuration, profile, weights, search limits, and restored random-stream states. The output
compares selected actions, candidate priorities, completed search values, immediate simulated
effects and search metrics. For the decomposed evaluation it also shows the components after
the selected action; this is not the final search score or a causal explanation.
It is a same-state decision comparison, not a game continuation or evidence that one action
has a better eventual outcome. Profiles that explicitly force heuristic play (such as
`greedy`) are labeled with their effective engine.

On demand, a cancellable worker reconstructs the strategic generator's distinct actions
and the option to end the turn. It reports whether each generated action applies, its
immediate resource changes, base damage, kills, losses and winner; end-of-turn effects
are not simulated in this inventory. When a comparison is
available, traced candidate priorities and search scores are displayed alongside each
action, and any applicable action can be selected for continuation. This is a replay,
not the historical trace: the diagnostic generator includes all legal spawn cells for each
valid deployment footprint, independently of tactical ranking, but does not enumerate every
legal movement path. The ordinary engines retain their existing candidate selection. An
absence from a candidate trace does not identify a pruning reason. Search scores may be
alpha-beta bounds. Generating the inventory does not modify the recorded snapshot or run
inside an ordinary simulation.

For each searched root action, the comparison also retains up to eight first actions actually
examined at hypothetical opposing-turn nodes. Their resource reserves and search values are
shown, and each action is checked afterwards against freshly generated legal actions in that
hypothetical state. The search may have modeled additional actions by the original player
before the opposing turn; rolls and positions are hypothetical, and transposition hits,
pruning, interrupted searches and the per-root cap leave the list incomplete. Values may be
alpha-beta bounds and do not establish which threat caused a decision. A legality result in
an imported report is structurally validated but not rechecked against its original search state,
which is not retained. These diagnostics add work during the comparison and may affect
time-limited searches; they are not enabled in ordinary simulations.

For a selected scenario, the ablation tool compares historical evaluation, contextual
evaluation with territory and synergies explicitly enabled, separate territory-off and
synergy-off variants, and a variant with both disabled. Each variant runs all three engines on an independent copy of the same
position and retains the original search budgets. It displays the selected actions, work
units and their generated/scored/cloned/evaluated counters; one of these actions can be
selected for the existing paired continuations. Subsequent play in that action experiment
uses the scenario's own policy, not the ablated policy. The search trees and time-budget
interruptions can differ even on the same initial state: cost differences do not by
themselves establish a causal component or improved decision quality.

The loader requires all three PRNG states, the original options and turn progress. Schema 1
snapshots lack this information and are rejected rather than silently reconstructed. There is
no migration for schema 1: incompatible local records are displayed separately and can be
exported or explicitly removed without blocking compatible records. Records whose IDs are not
strings can be exported but require an IndexedDB tool for removal. Do not clear local data
without preserving anything needed. Validation checks structural consistency, not complete
historical legality or provenance.

## Counterfactual continuations

The scenario panel can run the three selected actions plus a distinct generated alternative,
if available. After comparing engines, the user may select a traced alternative; otherwise the
first distinct traced alternative is used. It is checked against freshly generated legal
actions. Forced actions are matched by semantic identity to newly generated
legal actions; serialized scores and effects are never trusted for execution. Each branch
reconstructs independent state and dice/action streams and resumes the turn before playing to
the original turn limit. Each sampled seed is paired with all nine combinations of balanced,
offensive and defensive profiles and heuristic, minimax and hybrid engines. The original decks
remain fixed for every combination; they are not optimized for the substituted profile. The
browser runs the analysis in an independently cancellable worker.

Results report wins/draws/losses, score (1/0.5/0), additional turns, base damage, kills,
losses, remaining resources, and distinct owned deployment cells, not a strategic territory
evaluation. For each branch the first action actually played by the opponent is counted after
the current player finishes the turn and the opponent rolls. This is an observed response,
not the response anticipated by a search, and no response is reported when the game or turn
limit ends first. Regret is the score gap from the best observed candidate, not the theoretical
optimum. The displayed simultaneous conservative interval uses a bounded Hoeffding estimate
over per-seed averages and assumes independent sampled seeds. Seeds are pseudorandom and
reproducible; this assumption and very small samples limit interpretation. Sharing seeds does
not guarantee the same events after branches consume different numbers of random draws.
Time-limited searches may also vary between runs. The JSON report can be exported from the
panel. The action type is reported as a broad category, not a causal diagnosis. A positive
observed regret is labeled a possible error; a positive simultaneous lower bound with at least
ten seeds is labeled strongly suspected, conditional on the sampling assumption. An observed
zero is labeled not demonstrated, not correct. A confirmed « victoire immédiate ignorée » is
reported only for ending the turn when a freshly generated legal attack wins immediately on a
simulated copy. Its action is included as evidence. This does not classify other actions or
infer a cause from match outcomes. Imported confirmations are rechecked against freshly
generated legal actions on the saved state; the saved state and the reported match results
remain unauthenticated.

The library summarizes the latest analysis of each displayed scenario: disagreements,
continuation cost, and action types and observed regret by requested engine. Duplicated
scenarios are counted separately. These selected positions are not a representative sample,
and the aggregate neither establishes causality nor proves equivalence between engines.
Signals can also be grouped by the user's scenario categories. That view deduplicates identical
full snapshots within each category and counts distinct actions selected by the engines; it is
descriptive rather than a causal or population-level claim about recurring errors.

The evidence-based taxonomy additionally reports verified missed immediate wins and conditional
hypotheses when a conversion is compared with a legal summon, or when a legal attack target,
summon/placement or movement alternative has a higher observed score. It checks alternatives
against actions freshly generated in the original state. A hypothesis is strongly suspected
only when its alternative is also the best observed action, the simultaneous regret lower
bound is positive, and at least ten distinct seeds were sampled. Otherwise a positive observed
difference is only possible. Neither level attributes the difference to the named feature.
When a lower-scoring action also has higher mean losses or more owned cells in the sampled
continuations, separate possible descriptive signals are reported for the same action.
They compare averages only: they neither establish that a sacrifice occurred nor that the
territory evaluation was overvalued, and their differences have no confidence interval.
Families count selected actions once per identical snapshot and retain the strongest signal
per family and position. Selected or correlated positions and unauthenticated imported
reports prevent population-level recurrence claims. Pairs not covered by these criteria,
including alleged overvaluation of territory or synergies and claims about sacrifices, are
not automatically diagnosed.

## Interpretation limits

- Candidate `score` is the action-priority estimate; `searchScore` is the root value from a
  completed search iteration. They are not observed outcomes or win probabilities.
- A trace currently records generated/scored candidates, not a complete list of every legal
  action, exclusion reason, or a full principal-variation tree.
- Tactical attack-choice traces remain compact and do not yet include a full decision
  snapshot.
- A single match result does not establish that a decision was an error.
- The replay and continuation paths run in the simulator, not as an interactive game replay.
- The continuation matrix does not enumerate every legal alternative, cover every opponent
  style or model, or guarantee equivalent random events across branches.
- Causal attribution and the remaining fine-grained error subcategories are not implemented;
  the reported families are conditional hypotheses rather than verified causes.

## Existing training tools

The existing offline `--train-bots` command supports opt-in groups `combat`, `economy`,
`placement` and `movement` via `--training-groups`; it separates training, selection and
validation seeds and writes a new versioned report rather than changing the historical weights.
`--train-evaluation` independently optimizes the experimental evaluation and provides
`--test-seeds`. A saved scenario can optionally import a compatible `--train-bots` report and
compare each engine's current decision using either its experimental candidate or the weights
selected by training. The comparison changes only the acting player's weights on a copy. An
experimental action can be selected for paired continuations, but later decisions use the
scenario's historical policy: this evaluates that first action, not the trained policy as a
whole.

The separate policy comparison runs the historical and experimental policies throughout each
continuation on up to 20 displayed scenarios. A worker pairs both policies on the same explicit
test seeds and all nine opponent profile/engine combinations. It rejects missing training,
selection or validation seed partitions and rejects generated test seeds overlapping those
partitions or their successive match seeds, including profile metadata. Exact fingerprint
matches and complete weights are required for every scenario before any continuation runs.
Scenarios, original and experimental weights, test seeds, counts and intervals are included in
the export; duplicate scenarios are counted independently. Nothing is automatically promoted.

Each scenario reports the score difference, a simultaneous conservative Hoeffding interval
over per-seed averages and a user-selected non-regression margin. An interval wholly above
minus the margin is compatible with that margin under the sampling assumptions; an interval
wholly below it indicates a suspected loss beyond the margin. Otherwise the result is
inconclusive. With 100 or fewer seeds and a small margin the interval is often too wide to
establish non-regression. The calculation does not prove that the selected positions are
independent, representative or previously unseen during training, nor authenticate the
imported report. Common seeds do not ensure identical random events after divergence, and
time-limited searches can vary. The scenario-training control reuses this optimizer and its selected parameter groups. It
trains and selects weights using continuations from up to 20 distinct displayed snapshots
sharing the same profile, board and configuration. Each position is evaluated for both
match seeds against every other bot profile with a heuristic opponent; the chosen engine
plays the scenario's acting player. Training and selection use distinct seeds but the same
positions, so selection is not an independent test of generalization to new positions.
Validation instead runs the existing optimizer's full-game benchmark on separate seeds.
It rejects validation seeds that would reproduce a saved source match. The exported report
includes the snapshots, engine, groups, partitions, candidate weights and before/after
metrics, and can be loaded in the policy comparison. The worker is cancellable and does not
modify the historical weights.

The optimizer's existing validation statistic treats its match results as observations;
shared seeds and matchups limit the independence of those observations. Its internal
promotion criterion is not proof of improvement or strategic non-regression. Compare the
exported candidate against historical policies using independent test seeds and held-out
scenarios before treating it as a correction. Selecting a group remains a manual hypothesis,
not a causal diagnosis, and validation alone is not scenario-level non-regression.

## Phase 5 exploratory comparison

The retained `phase5-decisions-historical.json` and `phase5-decisions-contextual.json`
experiments each contain 12 Minimax-versus-Minimax matches, seed 9301, a 10-turn limit,
250 nodes and a 1,000 ms decision limit. The two runs have matching initial seeds, decks,
starting players and configuration fingerprints. Only player 1 uses the contextual
evaluation in the second run. Player 1 recorded 2 wins, 1 loss and 9 draws in the historical
run, versus 1 win, 6 losses and 5 draws in the contextual run. This small, time-limited
sample is descriptive, not evidence that individual decisions were improved or degraded.
The old traces have no full snapshots, and positions can diverge after an earlier decision.

For player 1, work units increased from 1,657,339 to 1,750,071. Their observed difference
is +98,548 generated candidates, +1,078 weighted scored candidates, −3,209 cloned states
and −3,685 evaluations, totaling +92,732 work units. These are aggregate differences across
339 versus 327 decisions, not a causal attribution to a Phase 5 component; different states
and timing can change the search tree. Evaluation time increased from 7,969 ms to 31,604 ms,
but elapsed time and work units measure different things and these runs predate the Phase 6
cache experiment.

The traces do not establish which decisions improved or degraded on the same position,
whether territorial control or synergies are overvalued, whether sacrifices are excessive,
or whether the extra information is useful. Monster losses alone are not sacrifices.
Targeted same-state ablations and independent continuations are needed before diagnosing
or changing any weight.

Three exploratory 12-match ablations used the same seeds, starting players, decks and
configuration fingerprint as the contextual trace run. Player 1 recorded 0 wins, 6 losses
and 6 draws with territory disabled; 2 wins, 5 losses and 5 draws with synergies disabled;
and 1 win, 6 losses and 5 draws with both disabled. These runs did not record decision
traces, unlike the contextual reference, and all searches were time-limited. Their trajectories
and available search time can differ, so these small samples do not demonstrate whether
territory or synergies are overvalued or identify a causal component of the extra work.

### Same-state diagnostic positions

A later diagnostic captured the first decision of each player in six heuristic-versus-heuristic
matches (seeds 8801–8806, balanced versus defensive, four-turn limit). Each of the 12 full
snapshots was replayed using historical, contextual, territory-off and synergy-off evaluations
with the same search settings (500 nominal nodes, adaptive search and 250 ms). Contextual
evaluation explicitly enabled both territory and synergies. Two positions come from each match,
so these are not 12 independent games.

On these positions, contextual versus historical evaluation changed 3 of 12 Minimax choices,
6 of 12 Hybrid choices and 9 of 12 Heuristic choices. Disabling territory or synergies
individually did not change any selected action relative to contextual evaluation in this
small sample. The three Minimax disagreements were:

| Seed, player | Historical action                       | Contextual action                     |
| ------------ | --------------------------------------- | ------------------------------------- |
| 8801, 1      | Summon thief at 1,7                     | Convert attack + attack to invocation |
| 8803, 1      | Convert attack + movement to invocation | Convert attack + attack to invocation |
| 8806, 1      | Convert movement + movement to attack   | Convert attack + attack to movement   |

These are observed disagreements, not yet improvements or errors. For Minimax, historical
and contextual runs both recorded 4,183 work units;
their instrumented evaluation times totaled about 18.9 ms and 66.3 ms respectively. For
Hybrid, work units rose from 4,593 to 4,667: +48 generated candidates, +0 weighted scored
candidates, +17 clones and +9 evaluations. These are descriptive differences between search
executions, not causal allocations to territory or synergies. Work units count evaluations,
not the time taken by their internal features; timings are sensitive to machine load and
instrumentation. The sample neither establishes strategic improvement nor estimates the
frequency or value of sacrifices.

For each of those three Minimax disagreements, four paired continuation seeds were run against
the nine opponent profile/engine combinations. Both the historical and contextual first
actions produced 0 wins, 36 draws and 0 losses per position; an additional alternative was
also tested for seed 8806. The 252 continuations cost 844,017 work units and approximately
195.5 seconds in total. Later decisions followed the captured scenario's heuristic policy,
not either complete Minimax policy. The four-turn limit produces mostly censored draws, and
the regret interval is [0, 1] for both actions: this does not establish equivalence, improvement
or degradation for any of the three decisions. Four seeds, not 36, are the paired sampling
units per action.

For seed 8801, a separate exploratory continuation extended the captured four-turn limit to
12 turns in both the replayed state and its options. It forced the two actions selected in the
original four-turn comparison; it did not establish that either engine would select the same
action with a 12-turn horizon. With ten continuation seeds and nine opponent profile/engine
combinations per action, the historical summon produced 34 wins, 34 draws and 22 losses
(mean score 0.567), versus 23 wins, 16 draws and 51 losses (mean score 0.344) for the
contextual conversion. Draws include matches still unresolved at the limit. The observed
regret of the conversion is 0.222, but its conservative interval remains [0, 1]: this is a
possible disadvantage under the scenario's subsequent heuristic policy, not a demonstrated
Phase 5 regression or evidence about the other decisions. The ten seeds, rather than the
90 individual continuations per action, are the paired sampling units. This 180-continuation experiment
used approximately 3,365,736 work units and 374 seconds; timed search and differing random
consumption can affect outcomes. Its JSON report is retained as
`phase7-longer-continuations-8801-10seeds.json` in the session workspace.

## Small diagnostic benchmark

A second bounded check used eight matches per opponent profile (balanced, offensive and
defensive), paired seed 731, fixed decks and board, and four starts from each side. Minimax
with contextual evaluation and Phase 6 cache played player 1 against Heuristic player 2.
Search used a fixed 500-node limit; the separate real-time campaign added a 250 ms deadline.
All 48 matches reached the four-turn limit as draws, so this is not a strategic comparison:

| Opponent  | Node-only nodes / work units | Time-limited nodes / work units |
| --------- | ---------------------------: | ------------------------------: |
| balanced  |             48,803 / 433,897 |                  9,973 / 88,484 |
| offensive |             45,255 / 372,074 |                  8,932 / 64,093 |
| defensive |             45,169 / 485,472 |                  8,669 / 74,060 |

These are sums for player 1, not equal-position comparisons after play diverges. The generic
budget-reached counter does not distinguish deadlines from node-limit interruptions.

The same six configurations were also run for eight matches each with a ten-turn limit.
Player 1's results were 1 win and 7 draws against balanced, and 8 draws against each other
profile, in both campaigns. The totals below cover all 24 matches in each campaign:

| Measure, Minimax player | Node-only | Time-limited |
| ----------------------- | --------: | -----------: |
| Nodes                   |   416,776 |       53,180 |
| Work units              | 3,894,162 |      466,199 |
| Decisions               |       847 |          841 |
| Budget-reached flags    |       791 |          831 |

With only one decisive match per campaign, these data do not establish strategic superiority,
error frequencies, or equivalent decisions. The time-limited runs are sensitive to machine
load; other validation processes overlapped the experiments. The full artifacts are retained
in the session workspace under `phase7-extended-*.json`.

Two separate smoke campaigns were run using seed 731, two matches, two turns, balanced
Minimax versus defensive Heuristic, a fixed 500-node budget, experimental contextual
evaluation, synergies disabled and the context cache enabled.
The first had no time limit; the second had a 250 ms limit per decision. These two-match
experiments are not a strategic benchmark and cannot establish decision quality, error
frequency, or the effect of Phase 5. Both ended in two draws at the turn limit.

| Measure, Minimax player       |     Node-only | Time-limited |
| ----------------------------- | ------------: | -----------: |
| Search decisions              |             7 |            7 |
| Nodes                         |         3,263 |          709 |
| Work units                    |        47,312 |        4,217 |
| Generated candidates          |        35,793 |        2,205 |
| Scored candidates             |            65 |           50 |
| Cloned states                 |         8,052 |        1,407 |
| Evaluations                   |         3,337 |          505 |
| Context cache hits / requests | 3,063 / 3,337 |    398 / 505 |

Work units use `generated + 2 × scored + cloned + evaluations`. The extra 43,095 units in
this particular node-only run consist of 33,588 generated candidates, 30 weighted scored
candidates, 6,645 clones and 2,832 evaluations. This compares budget modes, not Phase 5 versus
its reference, and must not be used to attribute Phase 5's overhead. Timing limits and
short runs influence the paths explored; node-limit and deadline interruptions are not
separately attributed in these aggregate results.

The scenario interface also offers an on-demand, cancellable comparison between a node-only
replay and a replay using the snapshot's recorded positive time budget. It keeps the other
nominal settings, suppresses adaptive time presets in the node-only replay, and displays the
newly recorded work-unit components and first observed limits. A work-unit cap can still
interrupt the node-only replay. Adaptive presets may make the effective deadline shorter than
the recorded nominal deadline in the timed replay; the interface shows the effective value.
These are individual same-position technical measurements, not the statistically
powered game campaigns described above; diagnostic collection, fixed execution order and
machine load can affect the timed replay.

## Next validation stages

Before using trace evidence to change strategy weights, extend the opponent matrix, validate
larger independent samples, and implement error categories with confidence labels and
regression scenarios.

Keep historical engines and weights as immutable references. Any experimental correction
must remain opt-in and be evaluated on held-out seeds and scenarios.
