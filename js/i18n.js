// --- Langue de l'interface (Kinet en anglais, 06/12/2026) ---
// La phrase française sert de clé : t('Voir moins') rend « Voir moins » en
// français et « Show less » en anglais, lu dans le dictionnaire js/i18n-en.js.
// Un texte sans traduction reste en français : rien ne disparaît jamais.
// Le code reste lisible en français, et les tests qui vérifient une phrase
// française passent tels quels (en français, t() rend son texte).
//
//   t('Voir plus ({n})', { n: 3 })        variables entre accolades
//   tn(n, '{n} film', '{n} films')        pluriel (0 est singulier en français,
//                                          pluriel en anglais : géré ici)
//   t('Note', null, 'verbe')              même mot, deux sens : un contexte,
//                                          clé « Note@@verbe » dans le dictionnaire
//
// Ce qu'écrivent les gens (commentaires, avis, noms de listes, pseudos) ne
// passe jamais par t() : il n'est donc jamais traduit.
//
// Choix de la langue, dans l'ordre (resolveLang) :
//  1. ?lang=en ou ?lang=fr dans l'adresse : gardé sur cet appareil seulement
//     (kinetLangPreview, jamais partagé), ?lang=auto l'efface. A servi à voir
//     l'anglais avant son ouverture ; reste utile pour les tests.
//  2. Si I18N_LIVE est faux : français pour tout le monde. Vrai depuis le
//     07/12/2026 : l'anglais est ouvert à tous.
//  3. Le choix fait dans Paramètres (kinetLang, partagé entre appareils par
//     js/prefsSync.js). Seul un choix fait à la main est gardé : la langue
//     devinée n'est jamais enregistrée, sinon Kinet ouvert une fois sur le
//     téléphone anglais d'un ami passerait tous tes appareils en anglais.
//  4. La langue de l'appareil : la première française ou anglaise de
//     navigator.languages ; ni l'une ni l'autre : anglais ; rien de connu :
//     français.
// La langue est fixée au chargement : en changer recharge la page, ce qui
// redessine tout, données TMDB comprises.
//
// Les variables sont en `var` : le harnais de test charge ce fichier dans
// chaque contexte, et un test peut le recharger sans erreur de redéclaration.

var I18N_LIVE = true;
var LANG_KEY = 'kinetLang';
var LANG_PREVIEW_KEY = 'kinetLangPreview';
var KINET_EN = {};
var kinetEnConflicts = [];   // même clé traduite deux fois différemment (vu par les tests)

function kinetAddEn(entries){
  Object.keys(entries).forEach(k => {
    if(Object.prototype.hasOwnProperty.call(KINET_EN, k) && JSON.stringify(KINET_EN[k]) !== JSON.stringify(entries[k])){
      kinetEnConflicts.push(k);
    }
    KINET_EN[k] = entries[k];
  });
}

function i18nStore(key, value){
  try{
    if(typeof localStorage === 'undefined') return null;
    if(value === undefined) return localStorage.getItem(key);
    if(value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  }catch(e){}
  return null;
}

function deviceLanguages(){
  try{
    if(typeof navigator === 'undefined' || !navigator) return [];
    if(Array.isArray(navigator.languages) && navigator.languages.length) return navigator.languages.slice();
    return navigator.language ? [navigator.language] : [];
  }catch(e){ return []; }
}

// 'fr' ou 'en' d'après la liste des langues de l'appareil.
function detectDeviceLang(langs){
  const list = (langs || []).map(l => String(l || '').toLowerCase()).filter(Boolean);
  for(const l of list){
    if(l.startsWith('fr')) return 'fr';
    if(l.startsWith('en')) return 'en';
  }
  return list.length ? 'en' : 'fr';
}

function isLangCode(v){ return v === 'fr' || v === 'en'; }

function resolveLang(opts){
  const o = opts || {};
  if(isLangCode(o.preview)) return o.preview;
  if(!o.live) return 'fr';
  if(isLangCode(o.choice)) return o.choice;
  return detectDeviceLang(o.languages);
}

// ?lang=en|fr|auto : posé une fois, puis retiré de l'adresse.
function readLangFromUrl(){
  try{
    if(typeof location === 'undefined' || !location.search) return;
    const params = new URLSearchParams(location.search);
    if(!params.has('lang')) return;
    const v = String(params.get('lang') || '').toLowerCase();
    i18nStore(LANG_PREVIEW_KEY, isLangCode(v) ? v : null);
    params.delete('lang');
    if(typeof history !== 'undefined' && history.replaceState){
      const q = params.toString();
      history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
    }
  }catch(e){}
}

readLangFromUrl();

var kinetLangCurrent = resolveLang({
  preview: i18nStore(LANG_PREVIEW_KEY),
  live: I18N_LIVE,
  choice: i18nStore(LANG_KEY),
  languages: deviceLanguages(),
});

function getLang(){ return kinetLangCurrent; }

// Réglage de Paramètres : 'auto', 'fr' ou 'en'.
// Un aperçu ?lang= passe avant tout sur cet appareil (resolveLang) : c'est
// donc lui qui est coché, même une fois l'anglais ouvert.
function getLangChoice(){
  const preview = i18nStore(LANG_PREVIEW_KEY);
  if(isLangCode(preview)) return preview;
  const v = I18N_LIVE ? i18nStore(LANG_KEY) : null;
  return isLangCode(v) ? v : 'auto';
}

// La rangée « Langue » se montre une fois l'anglais ouvert à tous, ou quand
// on le regarde déjà par ?lang=en.
function isLangSettingVisible(){
  return I18N_LIVE || isLangCode(i18nStore(LANG_PREVIEW_KEY));
}

// Avant l'ouverture, le réglage ne touche que cet appareil (aperçu) ; après,
// il est partagé (kinetLang, js/prefsSync.js) et l'aperçu est effacé.
// Renvoie true si la langue affichée change (l'appelant recharge la page).
function setLangChoice(choice){
  const v = isLangCode(choice) ? choice : null;
  if(I18N_LIVE){
    i18nStore(LANG_KEY, v);
    i18nStore(LANG_PREVIEW_KEY, null);
  }else{
    i18nStore(LANG_PREVIEW_KEY, v);
  }
  const next = resolveLang({ preview: i18nStore(LANG_PREVIEW_KEY), live: I18N_LIVE, choice: i18nStore(LANG_KEY), languages: deviceLanguages() });
  return next !== kinetLangCurrent;
}

// Dates et nombres : fr-FR, ou l'anglais de l'appareil. en-US pour un
// appareil américain (ou « en » tout court), en-GB pour tous les autres
// (britannique, sud-africain, australien... et ceux qui n'ont pas d'anglais :
// jour avant le mois, comme presque partout).
function kinetLocale(){
  if(kinetLangCurrent !== 'en') return 'fr-FR';
  const en = deviceLanguages().map(l => String(l).toLowerCase()).find(l => l.startsWith('en'));
  return en === 'en' || en === 'en-us' ? 'en-US' : 'en-GB';
}

// Paramètre language= des appels TMDB.
function tmdbLang(){ return kinetLangCurrent === 'en' ? 'en-US' : 'fr-FR'; }

function fillI18n(text, vars){
  if(!vars) return text;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m));
}

function t(text, vars, ctx){
  let out = text;
  if(kinetLangCurrent === 'en'){
    const hit = KINET_EN[ctx ? text + '@@' + ctx : text];
    if(typeof hit === 'string') out = hit;
  }
  return fillI18n(out, vars);
}

function tn(n, one, many, vars){
  const v = Object.assign({ n }, vars || {});
  const num = Math.abs(Number(n) || 0);
  if(kinetLangCurrent === 'en'){
    const hit = KINET_EN[one + '|' + many];
    if(Array.isArray(hit)) return fillI18n(num === 1 ? hit[0] : hit[1], v);
    return fillI18n(num === 1 ? one : many, v);
  }
  return fillI18n(num < 2 ? one : many, v);
}

// --- Le français écrit dans index.html --- index.html reste en français. En
// anglais, translatePage() le parcourt une fois au chargement (appelée à la
// fin de js/i18n-en.js, avant les autres scripts) : chaque texte et chaque
// attribut ci-dessous est cherché dans le même dictionnaire.
// Une phrase coupée par des balises (« Un lien vient de partir à <b></b>.
// Ouvre-le… ») porte data-i18n : sa clé est son texte avec {0}, {1}… à la
// place de ses éléments enfants, qui sont replacés tels quels (ids et
// écouteurs gardés) ; le texte de ces enfants se traduit à part.
// translate="no" (et tout ce qui est dedans) n'est jamais touché.
var I18N_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

function i18nKey(s){ return String(s).replace(/\s+/g, ' ').trim(); }

function i18nMixedKey(el){
  let i = 0;
  const parts = [];
  el.childNodes.forEach(node => {
    if(node.nodeType === 3) parts.push(node.nodeValue);
    else if(node.nodeType === 1) parts.push(`{${i++}}`);
  });
  return i18nKey(parts.join(''));
}

function translateMixed(el){
  const hit = KINET_EN[i18nMixedKey(el)];
  if(typeof hit !== 'string') return;
  const kids = Array.from(el.childNodes).filter(n => n.nodeType === 1);
  const frag = document.createDocumentFragment();
  hit.split(/(\{\d+\})/).forEach(piece => {
    const m = piece.match(/^\{(\d+)\}$/);
    if(m){ if(kids[+m[1]]) frag.appendChild(kids[+m[1]]); }
    else if(piece) frag.appendChild(document.createTextNode(piece));
  });
  // Un espace autour de la phrase d'origine reste (il sépare souvent de l'élément voisin).
  const first = el.firstChild && el.firstChild.nodeType === 3 && /^\s/.test(el.firstChild.nodeValue) ? ' ' : '';
  const last = el.lastChild && el.lastChild.nodeType === 3 && /\s$/.test(el.lastChild.nodeValue) ? ' ' : '';
  el.textContent = '';
  if(first) el.appendChild(document.createTextNode(first));
  el.appendChild(frag);
  if(last) el.appendChild(document.createTextNode(last));
}

function translateTextNode(node){
  const raw = node.nodeValue;
  const key = i18nKey(raw);
  if(!key) return;
  const hit = KINET_EN[key];
  if(typeof hit !== 'string') return;
  const lead = raw.match(/^\s*/)[0];
  const trail = raw.match(/\s*$/)[0];
  node.nodeValue = (lead ? ' ' : '') + hit + (trail ? ' ' : '');
}

function translatePage(root){
  if(kinetLangCurrent !== 'en' || typeof document === 'undefined' || !document.createTreeWalker) return;
  const scope = root || document.body;
  if(!root){
    document.documentElement.lang = 'en';
    const title = KINET_EN[i18nKey(document.title)];
    if(typeof title === 'string') document.title = title;
    document.querySelectorAll('meta[name="description"], meta[property="og:description"], meta[property="og:title"]').forEach(m => {
      const hit = KINET_EN[i18nKey(m.getAttribute('content') || '')];
      if(typeof hit === 'string') m.setAttribute('content', hit);
    });
  }
  const skip = 'script, style, svg, [translate="no"]';
  const mixed = Array.from(scope.querySelectorAll('[data-i18n]')).filter(el => !el.closest(skip));
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode(node){
      const parent = node.parentElement;
      if(!parent || parent.closest(skip) || parent.hasAttribute('data-i18n')) return NodeFilter.FILTER_REJECT;
      return /\S/.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while(walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(translateTextNode);
  mixed.forEach(translateMixed);
  scope.querySelectorAll(I18N_ATTRS.map(a => `[${a}]`).join(',')).forEach(el => {
    if(el.closest('[translate="no"]')) return;
    I18N_ATTRS.forEach(a => {
      const v = el.getAttribute(a);
      if(!v) return;
      const hit = KINET_EN[i18nKey(v)];
      if(typeof hit === 'string') el.setAttribute(a, hit);
    });
  });
}

// Appelée par js/i18n-en.js une fois le dictionnaire chargé.
function kinetI18nReady(){
  try{ translatePage(); }catch(e){ console.error(e); }
}
