# Dungeon Dice

Consultez la [documentation technique](docs/TECHNICAL.md) pour l’architecture, les règles de
données, le développement et les détails du multijoueur.

## Partie locale à deux joueurs

Depuis le menu, choisissez **Jouer à deux en local**. Les deux joueurs jouent à tour de rôle sur
le même écran et utilisent le deck sauvegardé sur cet appareil, ou le deck par défaut.

## Multijoueur avec Ably et Vercel

Le prototype utilise Ably Realtime pour les salles, la présence des joueurs et la synchronisation des tours. Vercel fournit `/api/ably-token`, qui échange la clé secrète Ably contre un jeton limité au canal de la salle.

### Configuration

1. Dans le tableau de bord Ably, ouvrez votre application et copiez une clé API depuis **API Keys**.
2. Dans Vercel, ouvrez le projet, puis **Settings → Environment Variables**. Ajoutez `ABLY_API_KEY` avec la clé Ably comme valeur et activez les environnements nécessaires. Ne préfixez pas cette variable par `VITE_`.
3. Redéployez le projet pour que la fonction Vercel puisse lire cette variable.
4. En local, créez un fichier `.env.local` à la racine contenant `ABLY_API_KEY=...` (ne le commitez jamais), puis lancez `npm run dev`. Vite sert aussi la fonction `/api/ably-token` pendant le développement.

### Lancer une partie

1. Ouvrez l’application dans deux navigateurs ou profils distincts.
2. Dans le premier, choisissez **Créer ou rejoindre une salle**, puis partagez le code affiché.
3. Dans le second, choisissez le même bouton et entrez le code reçu.
4. La partie démarre automatiquement lorsque les deux joueurs sont connectés. Chaque joueur joue son tour depuis son propre navigateur.

Chaque joueur utilise le deck sauvegardé sur son appareil, ou le deck par défaut.

## Règles personnalisées

Dans **Options → Configurer les règles**, le nombre de dés est réglable de 2 à 8. La limite
totale d’invocations, la limite par type de monstre (2 par défaut) et le nombre de monstres adverses
à tuer pour gagner sont réglables séparément. La limite par type compte aussi les monstres éliminés.
Le deck doit contenir au moins le nombre total d’invocations divisé par la limite par type, arrondi
à l’entier supérieur, avec un minimum de trois types. Les règles et les profils de monstres peuvent être exportés dans un fichier
JSON séparé, puis réimportés depuis cet écran. La configuration enregistrée est aussi partagée par
l’hôte au démarrage d’une partie en ligne. Dans un profil JSON, `targetsSelf: true` permet à un sort
de soutien (`targetsAlliesOnly: true`) de cibler aussi son lanceur; `clearsStatusEffects: true`
dissipe les effets de statut de la cible. `highAltitude: true` réserve le monstre aux attaques à
distance ou aux attaques des monstres volants; `flying: true` seul ne protège pas des attaques au
corps à corps.

L’option **Pré-déployer une zone de départ** est cochée par défaut. Chaque joueur commence avec
une zone de sa couleur : 5 cases sur la ligne de sa base, 5 sur la suivante vers le centre et
3 sur la troisième (13 avec la base). Les cases autour de la base fonctionnent comme le territoire
déployé : déplacement et chevauchement des motifs alliés autorisés, déploiement adverse interdit.
Aucun monstre ni coût d’invocation n’est ajouté. Les bots et leurs simulations utilisent ces zones
pour étendre leur réseau et évaluer leurs positions défensives. Les cases hors plateau ou bloquées
sont exclues. Les anciennes parties sauvegardées conservent leur territoire d’origine.

Au survol d’un monstre allié ou adverse, une zone gris clair indique sa portée offensive maximale :
déplacements autorisés par le terrain, puis attaque portant le plus loin (distance en cases,
zone d’effet comprise). Cette indication ignore les dés, les recharges et les actions déjà
dépensées ; elle ne garantit pas qu’une attaque soit immédiatement jouable. Les sorts ciblant
uniquement les alliés sont exclus. Pendant une invocation, la même zone est calculée depuis
la case de monstre la plus proche du pointeur dans le motif, en incluant le futur territoire.
Les couleurs de placement, d’attaque et de déplacement restent prioritaires.

Dans **Options → Effacer les données locales**, confirmez pour supprimer les réglages, le deck et
les sauvegardes de parties et simulations, puis recharger les valeurs de la version servie.
Fermez d’abord les autres onglets du jeu. Cette action ne met pas à jour le dépôt Git et ne vide
pas le cache HTTP du navigateur.

## Simulations

Le laboratoire de simulation est accessible depuis **Options → Simulations** ou avec la touche
**S** sur l’écran d’accueil.

Les simulations classiques permettent de choisir indépendamment le moteur heuristique,
Minimax/Expectiminimax ou hybride de chaque joueur. Le laboratoire propose aussi les modes
« Tournoi des IA » et « Tournoi moteurs × profils ». La même comparaison peut être lancée sans
interface :

```sh
npm run simulate -- --engine-tournament --games 100 --seed 731
```

Le moteur MCTS peut aussi être sélectionné individuellement et configuré pour les simulations :

```sh
npm run simulate -- --engine1 mcts --mcts-iterations 100 --mcts-rollout-policy heuristic --mcts-selection-policy uct
```

Les rollouts `random`, `heuristic` et `epsilonGreedy` utilisent un générateur aléatoire local à la recherche; `softmax` est une variante expérimentale réglable par `--mcts-rollout-temperature`. UCT reste la sélection par défaut et équilibre l’expansion par catégorie d’action, indépendamment des priors. PUCT (`--mcts-selection-policy puct`) utilise les priors heuristiques pour orienter sélection et expansion, tout en conservant une masse d’exploration pour chaque action légale. `--mcts-pw-k`, `--mcts-pw-alpha` et `--mcts-pw-width` règlent le progressive widening. La limite temporelle par défaut est de 100 ms; `--mcts-time-budget 0` la désactive pour une recherche à nombre d’itérations fixe.

Les actions de déplacement exposent leur progression vers l’objectif courant. MCTS l’utilise dans ses priors et ses rollouts non aléatoires; Minimax et Hybrid peuvent activer le bonus expérimental `experimentalRouteProgress`. HEURISTIC conserve ses poids historiques. Le garde-fou anti-stagnation est désactivé par défaut; `--anti-stagnation` l’active, `--anti-stagnation-threshold` règle le seuil (2, 3 ou 4 tours sans attaque) et `--anti-stagnation-intensity` définit la tolérance de score pour une avancée. Une victoire immédiate reste prioritaire et une défense critique n’est pas écartée. Ces options sont aussi configurables par joueur via `playerOptions` dans l’API de simulation.

Si le classement préliminaire d’un rollout ne trouve pas de candidat, MCTS revérifie l’ensemble légal complet avant de faire avancer le tour; un nœud sans action est traité de la même façon dans l’arbre. Avec un budget temporel, MCTS évalue directement la feuille plutôt que de démarrer un nouveau classement synchrone lorsqu’il reste moins de 95 ms. L’énumération racine peut être partielle à l’échéance, mais ne s’interrompt qu’après avoir trouvé une action légale; la trace le signale. Une recherche interrompue sans branche visitée renvoie une action légale si l’état en contient. Les traces détaillées enregistrent la couverture racine, les correspondances de priors, les replis, les passes forcées et leurs causes, ainsi que les budgets et durées réellement observés. Aucune campagne de résultats ne doit être interprétée sans contrôler les seeds, l’alternance des positions et les budgets réellement utilisés.

## Sprites animés

Les spritesheets peuvent être organisées en grille (comme le golem) ou sur une seule ligne (comme le chevalier). Chaque frame doit avoir les dimensions indiquées par `frameWidth` et `frameHeight` dans `src/data/monsterSprites.ts` (180 × 180 actuellement). Le jeu détecte automatiquement le nombre de frames dans chaque image à partir de la texture chargée; il n’est pas nécessaire de le renseigner dans la configuration. Le nombre de frames peut donc varier selon l’action.

Pour enregistrer un monstre ou une action, il faut toutefois ajouter ses chemins de fichiers et sa fréquence d’animation dans `MONSTER_SPRITES`. Les fichiers sont actuellement fournis dans les quatre orientations (`000`, `090`, `180`, `270`) avec la convention de nommage de `directionalFiles`.

### Limites du prototype

L’hôte conserve et calcule l’état de la partie, puis le diffuse à l’adversaire. Cela permet de tester le multijoueur, mais ce n’est pas une protection contre la triche : l’état et les coups ne sont pas validés par un serveur de jeu. La partie ne peut pas être reprise si l’hôte se déconnecte. Pour une version de production, ajoutez l’authentification des joueurs, une validation serveur des actions et un stockage persistant.
