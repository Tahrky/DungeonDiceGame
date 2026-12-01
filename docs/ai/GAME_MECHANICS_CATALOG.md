# Catalogue des mécaniques de Dungeon Dice

Statuts :

- **CONFIRMÉ** : vérifié directement dans le code ou un test de parité.
- **INFÉRÉ** : conséquence cohérente de plusieurs mécanismes, sans règle écrite dédiée.
- **INCONNU** : décision de game design non déductible du dépôt.

## Plateau et géométrie

| Mécanique        | Statut       | Règle vérifiée                                                                                                                                                                                 | Sources                                                                          |
| ---------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Plateau standard | **CONFIRMÉ** | 19 × 15 cases dans la configuration de base. Les laboratoires peuvent charger d’autres dimensions.                                                                                             | `src/data/configuration.ts`, `src/game/boards.ts`                                |
| Cases de départ  | **CONFIRMÉ** | Déterminées à partir des cases ouvertes les plus à gauche et à droite, au plus proche du centre vertical.                                                                                      | `src/game/boards.ts`                                                             |
| Obstacles        | **CONFIRMÉ** | Une case peut avoir une hauteur `-1` ou `1`. La hauteur 1 bloque la ligne de vue ; toute case bloquée interdit le déplacement.                                                                 | `src/types/GameTypes.ts`, `src/game/attackRules.ts`, `src/game/movementPaths.ts` |
| Distance         | **CONFIRMÉ** | La distance Manhattan est utilisée pour les portées ; les chemins utilisent quatre voisins orthogonaux et un BFS.                                                                              | `src/game/geometry.ts`, `src/game/movementPaths.ts`                              |
| Accessibilité    | **CONFIRMÉ** | Le déplacement n’emprunte que les cases déployées, sauf capacités de vol/passage spécifiées, et évite obstacles, hors-plateau et hostiles non traversables.                                    | `src/game/movementPaths.ts`, `src/simulation/movementOptions.ts`                 |
| Ligne de vue     | **CONFIRMÉ** | Les attaques directes peuvent être bloquées par les obstacles de hauteur 1 et les monstres vivants. Les zones directionnelles, de zone, de saut ou de rayon sont exemptées selon leurs règles. | `src/game/attackRules.ts`                                                        |

## Dés, ressources et tour

| Mécanique        | Statut       | Règle vérifiée                                                                                                                                                                                   | Sources                                                                                                  |
| ---------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Dés              | **CONFIRMÉ** | Huit dés standards disponibles ; cinq lancés par défaut. Chaque dé a 3 faces Invocation, 2 Attaque et 1 Déplacement.                                                                             | `src/data/dice.ts`, `src/data/configuration.ts`                                                          |
| Réserves         | **CONFIRMÉ** | Les trois symboles sont conservés séparément dans la réserve des joueurs.                                                                                                                        | `src/game/diceResources.ts`, `src/types/GameTypes.ts`                                                    |
| Conversion       | **CONFIRMÉ** | Deux symboles identiques ou différents peuvent être convertis en un symbole cible, hors conversion sans changement.                                                                              | `src/game/diceResources.ts`, `src/simulation/strategicActions.ts`                                        |
| Consommation     | **CONFIRMÉ** | Invocation, attaque et déplacement dépensent leur symbole correspondant.                                                                                                                         | `src/simulation/deployment.ts`, `src/simulation/combat/attackExecution.ts`, `src/simulation/movement.ts` |
| Valeur des dés   | **INFÉRÉ**   | Une ressource n’est utile que si elle débloque une action légale, une attaque, une invocation ou un déplacement. Cette valeur marginale est représentée par l’évaluateur décomposé expérimental. | `src/game/ai/strategicEvaluation.ts`                                                                     |
| Limite de partie | **CONFIRMÉ** | Une simulation s’arrête à `maxTurns` sur un match nul si aucune condition de victoire n’est atteinte.                                                                                            | `src/simulation/simulator.ts`                                                                            |

## Monstres

Les données ci-dessous proviennent directement de `src/data/monsters.ts`.

| Identifiant  | Coût |  PV | Mouvement | Particularités confirmées                                               |
| ------------ | ---: | --: | --------: | ----------------------------------------------------------------------- |
| ghost        |    1 |   3 |         2 | Traverse les hostiles ; attaque 3 au corps à corps.                     |
| slime        |    1 |   2 |         1 | Deux attaques par tour ; saut de zone avec délai.                       |
| spectre      |    2 |   3 |         2 | Armure 1, vol, attaque de rayon et attaque autour de soi.               |
| archer       |    2 |   2 |         1 | Portée 3/4 ; tir puissant avec recharge initiale.                       |
| pirate       |    3 |   3 |         1 | Armure 1 ; zone directionnelle touchant les alliés.                     |
| thief        |    3 |   3 |         3 | Deux déplacements ; bonus de dos +3 ; camouflage après une élimination. |
| swamp-thing  |    4 |   6 |         2 | Armure 1 ; poison persistant jusqu’à la mort.                           |
| black-knight |    4 |   9 |         2 | Armure 2 ; deux actions d’attaque ; coût de mouvement 2.                |
| shaman       |    4 |   5 |         2 | Soutien de mouvement et de combat temporaire ; deux actions d’attaque.  |
| priest       |    4 |   7 |         2 | Soin, dissipation et réduction de recharge.                             |
| arbalétrier  |    4 |   5 |         1 | Ralentissement déclenché par son tir ; sommeil avec recharge.           |
| frost-mage   |    5 |   7 |         2 | Ligne multidirectionnelle et zone de givre touchant les alliés.         |
| reaper       |    5 |   6 |         2 | Armure 1 ; cône/zône directionnelle 5 × 2 touchant les alliés.          |

Sources : `src/data/monsters.ts`, `src/game/monsterActions.ts`, `src/game/statusEffects.ts`.

## Attaques

### Formes

**CONFIRMÉ** : adjacent, ligne, zone, zone directionnelle, rayon personnel, saut de zone et rayon circulaire sont représentés dans `AttackPattern`.

Sources : `src/types/GameTypes.ts`, `src/game/attackZones.ts`.

### Résolution

1. Validation de la cible et de l’attaque.
2. Paiement du coût.
3. Enregistrement de l’utilisation, orientation, recharge et consommation des bonus.
4. Résolution partagée par la scène et le simulateur.
5. Mitigation d’armure.
6. Application des dégâts, statuts, soutien, déplacement de zone et camouflage.
7. Mise à jour de la base ou de la condition d’élimination.

**CONFIRMÉ** : la scène et le simulateur appellent tous deux `resolveAttack`.

Sources : `src/game/combatResolution.ts`, `src/scenes/GameSceneAttackExecution.ts`, `src/simulation/combat/attackExecution.ts`.

### Mécaniques confirmées

- Dégâts effectifs `max(0, dégâts - armure)`.
- Dégâts excédentaires mesurés séparément.
- Dégâts de zone sur tous les monstres légaux des cellules touchées.
- Dégâts alliés uniquement si `hitsAllies`.
- Bonus de dos pour les attaques qui ciblent directement une unité.
- Camouflage : une unité camouflée ne peut être ciblée directement, sauf attaque de zone.
- Attaque de soutien : soin, dissipation, réduction de recharge ou bonus temporaire.
- Recharges initiales, recharges après utilisation, nombre d’utilisations par attaque et nombre d’actions par tour.

Sources : `src/game/attackRules.ts`, `src/game/monsterActions.ts`, `src/game/statusEffects.ts`, `tests/combatParity.test.ts`.

## Mouvement

| Mécanique        | Statut       | Règle vérifiée                                                                       |
| ---------------- | ------------ | ------------------------------------------------------------------------------------ |
| Portée           | **CONFIRMÉ** | Définie par le monstre, modifiable par bonus/slow.                                   |
| Coût             | **CONFIRMÉ** | 1 par défaut, `movementCost` ou réduction temporaire.                                |
| Nombre d’actions | **CONFIRMÉ** | Une par défaut, plusieurs si configuré.                                              |
| Chemin           | **CONFIRMÉ** | BFS orthogonal sur les cellules déployées ; aucune téléportation dans le simulateur. |
| Traversée        | **CONFIRMÉ** | Vol et `canPassHostiles` autorisent le passage dans certains cas.                    |
| Camouflage       | **CONFIRMÉ** | Un mouvement réel dissipe le camouflage du Voleur.                                   |
| Ralentissement   | **CONFIRMÉ** | Affecte portée/coût puis est retiré au mouvement.                                    |

Sources : `src/game/movementPaths.ts`, `src/game/monsterActions.ts`, `src/game/statusEffects.ts`, `src/simulation/movement.ts`.

## Invocation et placement

- **CONFIRMÉ** : chaque placement contient exactement six cases uniques dans le plateau.
- **CONFIRMÉ** : collision interdite avec les cases occupées, sauf chevauchement explicitement autorisé par le contexte.
- **CONFIRMÉ** : au moins une case du motif touche orthogonalement le territoire déjà connecté.
- **CONFIRMÉ** : rotations et miroirs des motifs sont disponibles.
- **CONFIRMÉ** : limites par joueur et par type de monstre.
- **CONFIRMÉ** : la réserve Invocation doit couvrir le coût.
- **CONFIRMÉ** : l’invocation crée un monstre orienté vers l’adversaire et initialise PV, recharges, utilisations et tour d’invocation.

Sources : `src/data/placementPatterns.ts`, `src/game/placement.ts`, `src/simulation/summonPlacement.ts`, `src/simulation/deployment.ts`.

## Statuts et règles spéciales

| Effet                | Application                                               | Durée / conséquence                                       | Statut       |
| -------------------- | --------------------------------------------------------- | --------------------------------------------------------- | ------------ |
| Dégâts dans le temps | Appliqué par une attaque ; remplace l’effet du même type. | S’applique au début du tour ; peut durer jusqu’à la mort. | **CONFIRMÉ** |
| Sommeil              | Appliqué par une attaque.                                 | Empêche d’agir ; est décrémenté en fin de tour.           | **CONFIRMÉ** |
| Ralentissement       | Dérivé d’un malus de mouvement/portée.                    | Jusqu’au prochain mouvement.                              | **CONFIRMÉ** |
| Buff temporaire      | Soin de soutien, déplacement ou attaque.                  | Consommé lors de l’action correspondante.                 | **CONFIRMÉ** |
| Armure               | Attribut statique du monstre.                             | Soustraite à chaque dégât.                                | **CONFIRMÉ** |
| Vol / haute altitude | Attribut du monstre/cible.                                | Altère traversée et possibilité de ciblage.               | **CONFIRMÉ** |
| Camouflage           | Déclenché par une élimination du Voleur.                  | Dissipé par action, mouvement ou prise de dégâts.         | **CONFIRMÉ** |

Sources : `src/game/statusEffects.ts`, `src/game/monsterActions.ts`, `src/game/attackRules.ts`.

## Conditions de victoire

- **CONFIRMÉ** : base adverse réduite à 0 ⇒ victoire par base.
- **CONFIRMÉ** : seuil configurable de monstres adverses éliminés ⇒ victoire par élimination.
- **CONFIRMÉ** : limite de tours ⇒ match nul.
- **CONFIRMÉ** : les monstres à PV nul restent dans l’état pour les compteurs et la condition d’élimination.

Sources : `src/game/matchRules.ts`, `src/simulation/combat/attackExecution.ts`, `src/simulation/combat/turnFlow.ts`.

## Fidélité jeu/simulateur

- **CONFIRMÉ** : combat, armure, dos, zone, soutien, statuts, soins, camouflage, recharges et base utilisent les mêmes helpers/résolveurs.
- **CONFIRMÉ** : le test différentiel compare la même action et le même attaquant entre `GameSceneAttackExecution` et `executeAttack`.
- **CONFIRMÉ** : les déplacements du jeu et de la simulation utilisent `movementPaths` et `monsterActions`.
- **INFÉRÉ** : certains écarts de métriques peuvent subsister sans changer l’état fonctionnel, car le simulateur enrichit l’historique et les statistiques.
- **INCONNU** : aucune autorité externe ne définit des priorités stratégiques ou des pondérations “officielles”.

## Modèles d’adversaire

- **CONFIRMÉ** : `adversarial` conserve le comportement MIN historique.
- **CONFIRMÉ** : `probabilistic` pondère les réponses MIN par un softmax du classement heuristique légal.
- **CONFIRMÉ** : `robust` mélange 75 % du pire résultat et 25 % de l’espérance probabiliste.
- **CONFIRMÉ** : ces modèles concernent les décisions adverses, jamais les nœuds CHANCE des dés.
- **INFÉRÉ** : l’équivalence entre le classement heuristique et une probabilité de choix humaine n’est pas démontrée ; le modèle reste expérimental.

## Calibration de l’évaluation

Les traces de recherche conservent `searchScore` lorsque l’itération itérative est terminée. L’analyse peut calculer la cohérence du signe avec le résultat final, les moyennes par victoire/nul/défaite et une corrélation point-bisérielle. Le score n’est jamais transformé en probabilité de victoire.

Source : `src/simulation/analysis/evaluationCalibration.ts`.
