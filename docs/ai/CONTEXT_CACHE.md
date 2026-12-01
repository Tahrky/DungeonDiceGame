# Cache du contexte stratégique

## Trois couches

1. **Plateau statique** : dimensions, cellules bloquées, graphe orthogonal et points d’articulation. Cache LRU partagé borné à 32 configurations.
2. **Contexte objectif dynamique** : territoire, rôles fondamentaux, synergies actuellement calculables, rapport de force et proximité de fin de partie. Il ne dépend ni des profils ni des poids d’évaluation.
3. **Évaluation pondérée** : applique les poids, les composants activés, le profil, le risque contextuel et les priorités terminales. Cette couche n’est pas stockée dans le cache objectif.

## Clé normalisée

La version 3 de la signature inclut uniquement les dépendances réellement utilisées par le contexte :

- version du contexte ;
- dimensions et blocages du plateau ;
- joueur observé ;
- tour et limite de tours ;
- points de vie des bases ;
- monstres triés par identifiant ;
- type de monstre ;
- propriétaire ;
- position ;
- caractère vivant/mort ;
- éventuels ajustements manuels des rôles.

Les profils, tactiques et poids sont exclus afin de permettre la réutilisation entre joueurs/configurations. Les ressources, recharges, statuts et buff sont exclus tant que le contexte objectif ne les consomme pas ; ils restent dans l’état de recherche et dans l’évaluation pondérée.

## Sécurité

- La recherche utilise la signature canonique complète comme clé d’égalité.
- Un hash 32 bits FNV-1a sert uniquement au suivi des collisions.
- Deux signatures différentes ne partagent jamais le même contexte, même si leurs hash sont égaux.
- Une collision incrémente `contextCacheCollisions`.
- Aucun contexte n’est modifié après insertion.

## Portée et éviction

- 1024 entrées dynamiques maximum.
- Éviction LRU par suppression et remise en tête lors d’un hit.
- Caches réinitialisables par `clearStrategicContextCache`.
- Modes : `off`, `on`, `verify`.
- `verify` recalcule le contexte sur chaque hit et refuse toute divergence.

## Instrumentation

Par joueur :

- requêtes ;
- hits / misses ;
- collisions ;
- temps de clé, lookup et calcul ;
- temps de calcul économisé.

Les statistiques de temps sont enregistrées en mode debug afin de ne pas rendre les exports massifs non déterministes.

## Résultat technique observé

Sur le benchmark Phase 6, 12 matchs appariés :

- hit rate : 95,9 % ;
- temps d’évaluation : 42,8 s → 32,8 s ;
- calcul de contexte : 15,0 s → 0,9 s ;
- coût de clé : 2,86 s ;
- lookup : 0,31 s ;
- collisions : 0.

Le cache n’est pas considéré comme rentable sur le seul nombre de hits. Son gain net de temps et la conformité off/on/verify sont les critères.
