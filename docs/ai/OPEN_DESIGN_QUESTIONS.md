# Questions ouvertes de game design

## Décisions déjà résolues — Phase 5

- Destruction de base et élimination d’unités sont équivalentes ; le bot doit choisir la voie la plus accessible.
- Le contrôle territorial est une priorité majeure mais doit rester dynamique selon le plateau.
- Un sacrifice peut être rationnel s’il produit une victoire, protège plusieurs unités ou ouvre une zone/voie de victoire.
- Le risque dépend du rapport de force : protection quand l’IA est en avance, recherche de renversement quand elle est en retard.
- La sécurité de base dépend du profil, sans jamais ignorer une défaite immédiate.
- La valeur du potentiel futur diminue à l’approche de `maxTurns`.
- La mobilité a une valeur offensive et défensive ; elle ne doit être comptée que si un itinéraire et des ressources existent.

Ces points sont désormais intégrés comme principes de l’évaluation expérimentale et ne sont plus des questions ouvertes.

Ces questions ne sont pas résolues par les règles ou les données du dépôt.

1. **Un point de vie de base doit-il garder exactement la même valeur malgré les phases de partie ?**
    - Importance : gestion du risque selon le nombre de tours restants.
    - Composant : survie des bases.
    - Conséquences : la protection peut être constante ou devenir plus urgente près du dernier PV.

2. **Quels monstres possèdent des exceptions stratégiques que leurs caractéristiques ne permettent pas de déduire ?**
    - Importance : une unité lente et résistante peut valoir plus près de sa base.
    - Composant : puissance militaire et défense.
    - Conséquences : changement des priorités d’invocation, placement et échange.

3. **Quelles unités le bot peut-il sacrifier légitimement pour sauver une base ?**
    - Importance : les décisions d’échange exigent une hiérarchie de valeur non déductible du coût.
    - Composant : défense et puissance militaire.
    - Conséquences : échanges conservateurs ou agressifs.

4. **Quel risque est acceptable pour accélérer une victoire ?**
    - Importance : distinction entre une victoire rapide, une victoire certaine mais lente et une ligne risquée.
    - Composant : terminal, offense et potentiel futur.
    - Conséquences : préférence pour pression immédiate ou robustesse.

5. **Quand faut-il conserver des dés plutôt que les dépenser au-delà des besoins calculables ?**
    - Importance : la réserve transforme les dés en options futures.
    - Composant : économie et potentiel futur.
    - Conséquences : tours économes ou pression continue.

6. **Quelles synergies sont intentionnelles mais non déductibles de leurs données d’attaque ?**
    - Importance : le code expose les capacités, mais pas la doctrine de composition.
    - Composant : puissance militaire et potentiel futur.
    - Conséquences : bonus d’invocation, placement et positionnement de formation.

7. **Une attaque qui force des ressources adverses est-elle déjà un succès si elle ne fait aucun dégât ?**
    - Importance : évaluer menace, zone de déni et contrainte.
    - Composant : offense et potentiel futur.
    - Conséquences : agressivité positionnelle malgré absence de dégâts immédiats.

8. **Quel modèle d’adversaire le jeu souhaite-t-il représenter ?**
    - Importance : adversarial, probabiliste et robuste produisent des décisions différentes.
    - Composant : recherche MIN et évaluation des réponses.
    - Conséquences : prudence maximale contre tout joueur, exploitation d’un style connu ou compromis.

9. **Les profils doivent-ils partager la même philosophie de victoire ?**
    - Importance : séparer les pondérations historiques de personnalité et d’évaluation.
    - Composant : profils, poids d’évaluation et sélection tactique.
    - Conséquences : profils réellement distincts ou seulement des priorités d’action différentes.

10. **Quels comportements attend-on d’un adversaire humain par rapport à un bot historique ?**
    - Importance : le modèle probabiliste ne doit pas supposer une politique non justifiée.
    - Composant : modèle adverse expérimental.
    - Conséquences : optimisation contre erreurs humaines, robustesse ou jeu parfait.

11. **Existe-t-il des cases ou routes stratégiques implicitement plus importantes que les autres ?**
    - Importance : le plateau courant ne porte pas d’étiquettes de zone.
    - Composant : positionnement et contrôle territorial.
    - Conséquences : poids spécifiques aux passages, pas seulement distance et visibilité.
