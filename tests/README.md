# Tests

Suite de tests de régression pour Kinet — nés d'une session de correction de
bugs (import Letterboxd, matching TMDB, pagination), formalisés ici pour
que ces bugs précis ne reviennent pas silencieusement plus tard.

**Aucune dépendance npm** : cohérent avec le reste du projet (100%
vanilla, sans build). Node seul suffit (18+ pour `fetch` global, utilisé
par le test live).

## Lancer les tests

```
node tests/run-all.js
```

Sort en code 1 si un test échoue (utilisable par un futur hook CI ou
pre-push). Chaque fichier `*.test.js` peut aussi se lancer seul :

```
node tests/letterboxd-import.test.js
```

## Tests d'écrans (`tests/e2e/ecrans.spec.js`)

```
npm run test:ecrans
```

Ouvre Kinet connecté avec des données de démonstration
(`tests/e2e/donnees-demo.js`, une petite base en mémoire : rien n'atteint
Supabase) et parcourt les pages et fenêtres principales sur PC et téléphone,
en thème sombre et clair. Échoue sur une erreur JavaScript, une page plus
large que l'écran, « undefined » ou « NaN » affiché, ou un texte sous 3:1 de
contraste. Captures dans `test-results/ecrans/`. Environ 2 minutes ; les
affiches viennent de TMDB, il faut donc du réseau. À lancer avant de pousser
un changement visible. Une nouvelle page ou fenêtre s'ajoute aux listes
`PAGES` / `FENETRES` en tête du fichier.

## Kinet en anglais (`i18n-coverage.test.js`, `e2e/anglais.spec.js`)

Chaque texte de l'interface passe par `t()` (js/i18n.js), avec la phrase
française pour clé et sa traduction dans `js/i18n-en.js`.
`tests/i18n-coverage.test.js` lit le code avec l'analyseur de Vite
(`scripts/i18n-scan.js`) : chaque `t()` et chaque texte d'index.html des
zones traduites doit avoir sa traduction, sans orphelin ni tiret cadratin,
et les fichiers terminés ne doivent plus contenir de français hors `t()`.
Pour voir ce qui manque :

```
node scripts/i18n-scan.js manquants
node scripts/i18n-scan.js francais js/fichier.js
```

`npx playwright test tests/e2e/anglais.spec.js` vérifie que la langue suit
l'appareil (navigateur anglais : anglais, français : français), la page de
connexion et le réglage Langue. `tests/e2e/anglais-fenetres.spec.js` ouvre en
anglais les fenêtres que `ecrans.spec.js` ne visite pas (visite guidée,
assistant, Ton année et ADN en image, Note rapide, moments cachés).
Les tests Playwright tournent dans un navigateur `fr-FR` par défaut
(`playwright.config.js`).
`KINET_LANG=en npm run test:ecrans` parcourt tous les écrans en anglais
(PC sombre, téléphone clair) avec les mêmes vérifications, et liste les
lignes visibles qui ressemblent encore à du français dans
`test-results/ecrans-en/francais-*.txt`.
Le harnais (`vm-harness.js`) charge `js/i18n.js` dans chaque contexte : en
français, `t()` rend son texte, donc les tests existants n'ont rien à faire.

## Fichiers `*.live.js`

`tests/tmdb-matching.live.js` interroge la VRAIE API TMDB (nécessite
`js/tmdbConfig.js`, déjà présent dans ce repo, + un accès réseau). **Pas**
exécuté par `run-all.js` — trop lent/flaky pour un lancement systématique,
et une réponse TMDB peut légitimement changer avec le temps (popularité
d'un film qui évolue). À lancer à la main :

```
node tests/tmdb-matching.live.js
```

ponctuellement, ou si un nouveau mismatch d'import est signalé — c'est
exactement comme ça que le bug "The Handmaiden importé sous le mauvais
film" a été diagnostiqué (voir le commentaire en tête de ce fichier).

## Comment ça marche

- `tests/helpers/vm-harness.js` — charge un ou plusieurs fichiers `js/*.js`
  dans un `vm.createContext()` avec des stubs DOM minimalistes (pas de
  jsdom : juste assez pour que le wiring `document.getElementById('x')
  .addEventListener(...)` exécuté en bas de chaque fichier au chargement ne
  plante pas). Un test qui a besoin d'un comportement DOM précis enrichit
  son propre contexte plutôt que d'alourdir ce module partagé.
- `tests/helpers/tiny-test.js` — micro-framework (`test(name, fn)` +
  `run(label)`), fn peut être `async`. Pas de assertion library dédiée :
  `assert` du cœur de Node suffit.
- `tests/fixtures/` — données figées (ex. une vraie réponse TMDB capturée
  en session) pour des tests hors-ligne, déterministes, reproductibles.

### Pièges vm à connaître

- **Realms différents** : du code exécuté dans un `vm.createContext()`
  produit des objets/tableaux dont le prototype vient d'un **autre realm**
  que celui du fichier de test lui-même — `assert.deepStrictEqual` les
  considère différents même avec un contenu identique. Repasser par
  `JSON.parse(JSON.stringify(actual))` avant de comparer (voir
  `deepEqualAcrossRealms` dans `letterboxd-import.test.js`) contourne le
  problème en comparant la structure, peu importe quel realm l'a produite.
- **`let` de script masque une propriété de contexte du même nom** : un
  fichier `js/*.js` qui déclare lui-même `let proposals = []` en haut de
  fichier écrase, AU CHARGEMENT, toute valeur du même nom passée à
  `createContext({ proposals: [...] })` — la liaison lexicale du `let`
  prend le dessus sur la propriété d'objet. Utiliser `setState(ctx, {
  proposals: [...] })` (vm-harness.js) **après** `loadFiles()` : ça assigne
  sans redéclarer, donc la résolution de portée retrouve la bonne liaison
  et la mute pour de vrai (voir `proposals-voting.test.js`).
- **Lire un `let` de script depuis le test échoue pour la même raison** :
  une fois le fichier chargé, `ctx.watchedEpisodeExtras` (accès direct côté
  hôte) ne renvoie RIEN pour une variable `let`/`const` top-level — seules
  les fonctions déclarées avec `function` deviennent des propriétés de
  l'objet contexte. Utiliser `getState(ctx, 'watchedEpisodeExtras')`
  (vm-harness.js) pour récupérer la vraie référence ; comme c'est un objet,
  la mutation faite par les fonctions testées (exécutées dans le contexte)
  reste visible depuis cette référence côté hôte, sans avoir besoin de la
  relire à chaque fois (voir `episode-notes.test.js`).
- **Un helper de js/ui.js utilisé dans le wiring de bas de fichier d'UN
  AUTRE fichier fait planter son chargement isolé** : la répasse anti
  double-soumission a ajouté `withSubmitGuard(btn, handler)` (js/ui.js) au
  wiring de bas de fichier de series.js/proposals.js/watchlist.js — un
  test qui charge l'un de ces fichiers SANS js/ui.js (le cas courant :
  charger juste le fichier testé) plante au chargement
  (`ReferenceError: withSubmitGuard is not defined`), pas dans le test
  lui-même. `createContext()` (vm-harness.js) fournit désormais un stub
  passe-plat par défaut (`(btn, handler) => handler`) pour couvrir ce cas
  automatiquement ; un test qui veut vraiment exercer le comportement de
  garde (bouton désactivé pendant l'appel) passe sa propre implémentation
  via les `overrides` de `createContext()`, qui prend le dessus sur le
  défaut.

- **Simuler un vrai geste utilisateur (plusieurs événements liés dans le
  temps)** : les `addEventListener()` par défaut de `stubDocument()`/
  `createContext()` sont des no-op — parfaits pour qu'un simple wiring de
  bas de fichier ne plante pas au chargement, inutilisables pour un test
  qui doit vraiment redéclencher un handler (ex. la séquence touchstart/
  touchmove/touchend du tirer-pour-rafraîchir, js/ui.js). `stubEventTarget()`
  (vm-harness.js) stocke les handlers pour de vrai et expose `dispatch(type,
  event)` pour les invoquer avec l'objet event de son choix (voir
  `pull-to-refresh.test.js`). Piège associé : le `classList` par défaut de
  `stubElement()` est TOUJOURS un no-op (`toggle()` ne fait rien,
  `contains()` renvoie toujours `false`) — un test qui a besoin qu'un état
  posé par `classList.toggle()` soit relu plus tard par `classList.contains()`
  (ex. la classe "ready" posée pendant le tirer, relue au relâchement) doit
  fournir son propre `classList` basé sur un vrai `Set`, sans quoi le test
  échoue silencieusement (le code testé n'a pourtant rien de cassé).

- **Un contexte vm frais n'a PAS `setTimeout`/`clearTimeout`** : contrairement
  à ce qu'on pourrait croire, `vm.createContext({})` ne les pose pas
  automatiquement (ce sont des globals Node, pas JS pur) — n'importe quel
  code chargé qui en appelle un AU MOMENT DE SON EXÉCUTION (pas juste à la
  déclaration d'une fonction) plante en `ReferenceError`. Trouvé en testant
  `showUndoToast()` (js/ui.js, toast d'annulation v2.8), qui pose un
  `setTimeout` dès son premier appel. `createContext()` fournit désormais
  les vraies fonctions hôte par défaut (elles marchent très bien depuis un
  contexte vm — un timer posé dedans retombe normalement sur la boucle
  d'événements Node), plus un `requestAnimationFrame` qui exécute le
  callback tout de suite (pas de vraie frame de rendu en test).
- **Un `document.createElement()` par défaut renvoie un élément dont
  `querySelector()` répond toujours `null`** : suffisant pour un rendu de
  liste qui s'arrête avant sa boucle (ex. `renderWatchlist()` avec une
  liste vidée, voir `quick-rate.test.js`), plante en
  `Cannot read properties of null (reading 'addEventListener')` dès qu'une
  fonction de rendu construit au moins une ligne pour de vrai et interroge
  aussitôt `row.querySelector('[data-action=...]').addEventListener(...)`
  (ex. `remove-with-undo.test.js`, où il reste toujours un item après le
  retrait testé). Un test dans ce cas fournit son propre `createElement()`
  dont l'élément a un `querySelector()` renvoyant un stub non-null — le
  contenu réel des lignes n'a pas besoin d'être exact, juste de ne pas
  planter.

- **`document.documentElement` (`<html>`) manquait du stub partagé** —
  setTheme() (js/ui.js, thème clair en option) le lit dès le chargement du
  fichier (`document.documentElement.dataset.theme = ...`) : tout test
  chargeant js/ui.js plantait (`Cannot read properties of undefined
  (reading 'dataset')`) tant que `stubDocument()` n'exposait pas cette
  propriété. Ajoutée à `stubDocument()` (vm-harness.js) — mais un test qui
  construit son PROPRE objet `document` à la main (au lieu d'appeler
  `stubDocument()`), comme `pull-to-refresh.test.js`, doit encore l'ajouter
  lui-même (`documentElement: stubElement()`), le correctif partagé ne le
  couvre pas automatiquement.

## Ajouter un test

Un nouveau bug corrigé mérite un test qui l'aurait attrapé — pas
obligatoire pour tout, mais systématique pour un bug qui a atteint la
production (comme ceux couverts ici). Un nouveau fichier `xxx.test.js`
dans ce dossier est automatiquement ramassé par `run-all.js` — pas besoin
de l'y référencer à la main.
