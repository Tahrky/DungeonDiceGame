# Questions ouvertes de game design

Ces questions ne sont pas résolues par les règles ou les données du dépôt.

1. **Quelle priorité doit recevoir la destruction de la base face à l’élimination des monstres ?**
    - Importance : sélection entre une pression immédiate et une victoire par élimination.
    - Composant : survie des bases, puissance militaire, terminal.
    - Conséquences : un poids élevé accélère les attaques de base ; un poids faible favorise le contrôle d’armée.

2. **Un point de vie de base a-t-il la même valeur en début et en fin de partie ?**
    - Importance : gestion du risque selon le nombre de tours restants.
    - Composant : survie des bases.
    - Conséquences : la protection peut être constante ou devenir plus urgente près du dernier PV.

3. **Quels monstres sont considérés comme défensifs, et dans quelles formations ?**
    - Importance : une unité lente et résistante peut valoir plus près de sa base.
    - Composant : puissance militaire et défense.
    - Conséquences : changement des priorités d’invocation, placement et échange.

4. **Quelles unités le bot peut-il sacrifier légitimement pour sauver une base ?**
    - Importance : les décisions d’échange exigent une hiérarchie de valeur non déductible du coût.
    - Composant : défense et puissance militaire.
    - Conséquences : échanges conservateurs ou agressifs.

5. **Quel risque est acceptable pour accélérer une victoire ?**
    - Importance : distinction entre une victoire rapide, une victoire certaine mais lente et une ligne risquée.
    - Composant : terminal, offense et potentiel futur.
    - Conséquences : préférence pour pression immédiate ou robustesse.

6. **Le contrôle territorial doit-il primer sur la sécurité des routes vers la base ?**
    - Importance : arbitrage entre expansion et repli.
    - Composant : positionnement et défense.
    - Conséquences : avancée précoce ou gardes de chokepoint.

7. **Quand faut-il conserver des dés plutôt que les dépenser ?**
    - Importance : la réserve transforme les dés en options futures.
    - Composant : économie et potentiel futur.
    - Conséquences : tours économes ou pression continue.

8. **Quels monstres sont censés fonctionner en synergie ?**
    - Importance : le code expose les capacités, mais pas la doctrine de composition.
    - Composant : puissance militaire et potentiel futur.
    - Conséquences : bonus d’invocation, placement et positionnement de formation.

9. **La mobilité doit-elle être valorisée comme une sécurité, une capacité offensive ou les deux ?**
    - Importance : le mouvement évite les menaces et ouvre les attaques.
    - Composant : positionnement, défense et futur.
    - Conséquences : différence entre avance, patrouille et repli.

10. **Une attaque qui force des ressources adverses est-elle déjà un succès si elle ne fait aucun dégât ?**
    - Importance : évaluer menace, zone de déni et contrainte.
    - Composant : offense et potentiel futur.
    - Conséquences : agressivité positionnelle malgré absence de dégâts immédiats.

11. **Quel modèle d’adversaire le jeu souhaite-t-il représenter ?**
    - Importance : adversarial, probabiliste et robuste produisent des décisions différentes.
    - Composant : recherche MIN et évaluation des réponses.
    - Conséquences : prudence maximale contre tout joueur, exploitation d’un style connu ou compromis.

12. **Les profils doivent-ils partager la même philosophie de victoire ?**
    - Importance : séparer les pondérations historiques de personnalité et d’évaluation.
    - Composant : profils, poids d’évaluation et sélection tactique.
    - Conséquences : profils réellement distincts ou seulement des priorités d’action différentes.

13. **Quels comportements attend-on d’un adversaire humain par rapport à un bot historique ?**
    - Importance : le modèle probabiliste ne doit pas supposer une politique non justifiée.
    - Composant : modèle adverse expérimental.
    - Conséquences : optimisation contre erreurs humaines, robustesse ou jeu parfait.

14. **Existe-t-il des cases ou routes stratégiques implicitement plus importantes que les autres ?**
    - Importance : le plateau courant ne porte pas d’étiquettes de zone.
    - Composant : positionnement et contrôle territorial.
    - Conséquences : poids spécifiques aux passages, pas seulement distance et visibilité.

15. **À partir de quel nombre de tours restants faut-il privilégier une stratégie de victoire rapide ?**
    - Importance : le potentiel futur perd de valeur près de `maxTurns`.
    - Composant : terminal et potentiel futur.
    - Conséquences : horizon de stratégie dynamique.
