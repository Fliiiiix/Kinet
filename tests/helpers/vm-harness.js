// --- Harnais minimal pour exécuter les modules js/*.js de Kinet hors
// navigateur (Node pur, aucune dépendance npm — cohérent avec le reste du
// projet, 100% vanilla, sans build). Beaucoup de fichiers js/ font du
// wiring en bas de fichier (document.getElementById('x').addEventListener(
// ...)) exécuté immédiatement au chargement : les stubs ci-dessous
// suffisent pour que ça ne plante pas, sans essayer de simuler un vrai DOM
// (pas de jsdom, pas de dépendance). Un test qui a besoin d'un comportement
// DOM précis (lire un textContent, etc.) enrichit son propre stub avant de
// charger le fichier concerné plutôt que d'alourdir ce module partagé.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function stubElement(overrides = {}){
  const el = {
    addEventListener(){}, removeEventListener(){},
    classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
    setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
    style: {}, dataset: {},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    appendChild(){}, click(){}, focus(){}, blur(){},
    textContent: '', innerHTML: '', value: '', checked: false,
  };
  return Object.assign(el, overrides);
}

// document.getElementById par défaut : renvoie un stub générique pour
// N'IMPORTE QUEL id demandé (les fichiers js/ interrogent des dizaines
// d'ids au chargement) — un test précis peut passer sa propre `elements`
// map pour des ids qu'il veut vraiment inspecter/piloter.
function stubDocument(elements = {}){
  return {
    getElementById: (id) => elements[id] || stubElement(),
    addEventListener(){}, removeEventListener(){},
    querySelectorAll(){ return []; }, querySelector(){ return null; },
    createElement(){ return stubElement(); },
    body: stubElement(),
    // documentElement (<html>) : ajouté pour setTheme() (js/ui.js, thème
    // clair en option) qui pose data-theme dessus au chargement — sans ce
    // stub, TOUT fichier chargeant js/ui.js plante (dataset sur undefined).
    documentElement: stubElement(),
  };
}

// Contrairement aux addEventListener() no-op de stubDocument()/createContext()
// (suffisants pour le wiring habituel, qui n'a jamais besoin d'être
// redéclenché depuis un test), un test qui simule un VRAI geste utilisateur
// (ex. la séquence touchstart/touchmove/touchend du tirer-pour-rafraîchir,
// js/ui.js) a besoin que les handlers soient réellement stockés et
// invocables — dispatch(type, event) appelle chaque listener enregistré
// pour ce type, dans l'ordre d'ajout, avec l'objet event fourni tel quel
// (pas de vraie classe Event : le code testé ne lit que les propriétés
// qu'on lui donne, ex. `e.touches[0].clientY`).
function stubEventTarget(){
  const listeners = {};
  return {
    addEventListener(type, handler){
      (listeners[type] = listeners[type] || []).push(handler);
    },
    removeEventListener(type, handler){
      if(!listeners[type]) return;
      listeners[type] = listeners[type].filter(h => h !== handler);
    },
    dispatch(type, event){
      (listeners[type] || []).forEach(h => h(event));
    },
  };
}

function fakeLocalStorage(){
  const store = {};
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { for(const k in store) delete store[k]; },
  };
}

// Charge un ou plusieurs fichiers js/ RELATIFS à la racine du repo, dans
// l'ordre donné, sur le MÊME contexte vm (comme index.html les charge tous
// dans le même scope global) — nécessaire quand un fichier lit une
// fonction/variable définie par un autre (ex. importExternal.js attend
// showToast(), normalizeSearch() de js/app.js).
function loadFiles(context, relPaths){
  for(const relPath of relPaths){
    const code = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
    vm.runInContext(code, context, { filename: relPath });
  }
}

function createContext(overrides = {}){
  const base = {
    console,
    // Sons (js/sound.js) : pas chargés dans la plupart des contextes de test,
    // mais appelés par watchlist.js / app.js / tcg.js. No-op ici, pour que
    // les tests de logique ne dépendent pas de l'audio.
    playTone(){}, playRouletteTick(){}, playRouletteWin(){}, playCardFlip(){},
    playRarityReveal(){}, playChatbotBlip(){}, playSuccessChime(){}, playDustChime(){},
    playPopChime(){}, playDeleteTone(){},
    document: stubDocument(),
    localStorage: fakeLocalStorage(),
    window: { addEventListener(){}, removeEventListener(){}, matchMedia: () => ({ matches: false, addEventListener(){} }) },
    location: { hash: '' },
    navigator: { onLine: true },
    // Stub par défaut de withSubmitGuard (js/ui.js) : plusieurs fichiers
    // (series.js, proposals.js, watchlist.js...) l'appellent dans leur
    // wiring de bas de fichier depuis la répasse anti double-soumission,
    // mais les tests qui chargent ces fichiers isolément (sans js/ui.js)
    // planteraient sinon au chargement (ReferenceError). Un test qui
    // veut vraiment exercer le comportement de garde (désactivation du
    // bouton) passe sa propre implémentation via overrides plutôt que
    // celle-ci, qui se contente de dérouler le handler tel quel.
    withSubmitGuard: (btn, handler) => handler,
    // uiIcon (js/data.js, pictos au trait de l'interface) : appelée dans
    // les gabarits HTML de nombreux fichiers ; un test qui ne charge pas
    // js/data.js reçoit une chaîne vide plutôt qu'un ReferenceError. Un
    // test qui charge data.js récupère la vraie fonction (elle remplace
    // celle-ci au chargement).
    uiIcon: () => '',
    // isOfflineMode (js/offline.js) : lu directement (pas via une fonction)
    // par plusieurs fichiers depuis la file d'attente hors ligne (retour
    // utilisateur, js/offlineQueue.js — toggle favori/épisode, retirer un
    // item watchlist/journal) — un test qui charge l'un de CES fichiers
    // seul, sans js/offline.js, plante en ReferenceError sans ce stub (une
    // variable jamais déclarée dans le contexte, pas juste undefined).
    // false par défaut : la plupart des tests exercent le chemin "en
    // ligne" ; un test qui veut vraiment le chemin hors ligne le
    // réassigne via setState(ctx, { isOfflineMode: true }).
    isOfflineMode: false,
    // setTimeout/clearTimeout : un contexte vm frais n'a PAS ces globals
    // (contrairement à ce qu'on pourrait croire — Node ne les pose que sur
    // le contexte réel, pas sur les sandbox créées par vm.createContext),
    // donc n'importe quel code chargé qui en appelle un au moment de son
    // exécution (pas juste à la déclaration d'une fonction) plante en
    // ReferenceError sans ça. Les vraies fonctions hôte marchent très bien
    // ici (un timer posé depuis le contexte retombe normalement sur la
    // boucle d'événements Node) — inutile de les simuler.
    setTimeout, clearTimeout,
    // requestAnimationFrame : pas de vraie boucle de rendu en test, on
    // exécute juste le callback tout de suite plutôt que d'attendre une
    // frame qui n'arrivera jamais.
    requestAnimationFrame: (cb) => cb(),
  };
  const ctx = Object.assign(base, overrides);
  const context = vm.createContext(ctx);
  // Langue (js/i18n.js, Kinet en anglais du 06/12) : t(), tn(), kinetLocale(),
  // tmdbLang() sont appelés partout dans js/. index.html le charge avant tout
  // le reste ; ici aussi, dans chaque contexte. Sans dictionnaire et sans
  // ?lang=en, la langue est le français : t() rend son texte tel quel, donc
  // les tests qui vérifient une phrase française restent valables. Un test de
  // l'anglais charge js/i18n-en.js et passe kinetLangCurrent à 'en' (setState).
  vm.runInContext(fs.readFileSync(path.join(REPO_ROOT, 'js/i18n.js'), 'utf8'), context, { filename: 'js/i18n.js' });
  return context;
}

// Assigne l'état interne (`let x = ...` en haut d'un fichier js/) d'un
// contexte APRÈS l'avoir chargé — un `let` de script top-level crée une
// liaison lexicale qui MASQUE une éventuelle propriété du même nom déjà
// posée sur l'objet contexte (donc la passer à createContext() AVANT de
// charger le fichier ne sert à rien, elle est écrasée par le `let x = ...`
// du fichier au chargement). En assignant SANS mot-clé (`x = valeur;`,
// exécuté dans le contexte via cette fonction) plutôt qu'en re-déclarant,
// la résolution de portée retrouve la bonne liaison `let` et la mute pour
// de vrai. `valeur` est passée via une propriété temporaire du contexte
// (jamais masquée puisque jamais déclarée par un `let` du fichier chargé).
function setState(context, values){
  for(const key in values){
    const tempKey = `__set_${key}`;
    context[tempKey] = values[key];
    vm.runInContext(`${key} = ${tempKey};`, context);
    delete context[tempKey];
  }
}

// Lit l'état interne (`let x = ...`) d'un contexte APRÈS chargement — même
// raison que setState() ci-dessus : un `let` de script top-level ne devient
// PAS une propriété de l'objet contexte (contrairement à une fonction
// déclarée avec `function`, elle bien exposée), donc `context.x` depuis le
// realm hôte ne lit rien pour une variable `let`/`const`. On exécute la
// simple expression `x` DANS le contexte pour retrouver la bonne liaison
// lexicale.
function getState(context, key){
  return vm.runInContext(key, context);
}

module.exports = { createContext, loadFiles, setState, getState, stubElement, stubDocument, stubEventTarget, fakeLocalStorage, REPO_ROOT };
