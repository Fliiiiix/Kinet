// --- Kinet en anglais : l'outil qui vérifie les traductions (06/12/2026) ---
// Utilisé par tests/i18n-coverage.test.js, et à la main :
//
//   node scripts/i18n-scan.js manquants        textes sans traduction anglaise (squelette JSON)
//   node scripts/i18n-scan.js francais js/x.js  textes français écrits hors t() dans un fichier
//   node scripts/i18n-scan.js orphelins        traductions qui ne servent plus
//
// Les fichiers js/ sont lus avec l'analyseur JavaScript de Vite (oxc, via
// rolldown/utils, déjà installé avec Vite) : on sait ainsi exactement quelles
// chaînes sont passées à t() ou tn(), et lesquelles ne le sont pas.
// index.html est lu par un petit lecteur maison (il est écrit à la main,
// régulier) qui reproduit ce que translatePage() (js/i18n.js) traduit.
//
// Pour garder exprès un texte en français dans le code (mots-clés de
// recherche, contenu analysé, données envoyées en base...), un commentaire
// « i18n-ignore » sur sa ligne, ou un bloc entre « i18n-ignore-start » et
// « i18n-ignore-end ».

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

// ---------- Dictionnaire ----------

function loadDictionary(){
  const ctx = vm.createContext({ console });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/i18n.js'), 'utf8'), ctx, { filename: 'js/i18n.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/i18n-en.js'), 'utf8'), ctx, { filename: 'js/i18n-en.js' });
  return { en: ctx.KINET_EN, conflicts: Array.from(ctx.kinetEnConflicts) };
}

// ---------- JavaScript ----------

function parseJs(code, file){
  const { parseSync } = require('rolldown/utils');
  const res = parseSync(file, code);
  if(res.errors && res.errors.length) throw new Error(`${file} : ${res.errors[0].message}`);
  return res;
}

function lineOf(code, pos){
  let n = 1;
  for(let i = 0; i < pos && i < code.length; i++) if(code.charCodeAt(i) === 10) n++;
  return n;
}

function walk(node, visit, parent){
  if(!node || typeof node !== 'object') return;
  if(Array.isArray(node)){ node.forEach(n => walk(n, visit, parent)); return; }
  if(typeof node.type !== 'string') return;
  if(visit(node, parent) === false) return;
  for(const k in node){
    if(k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue;
    const v = node[k];
    if(v && typeof v === 'object') walk(v, visit, node);
  }
}

function calleeName(call){
  const c = call.callee;
  if(!c) return '';
  if(c.type === 'Identifier') return c.name;
  if(c.type === 'MemberExpression' || c.type === 'StaticMemberExpression'){
    const obj = c.object && c.object.type === 'Identifier' ? c.object.name : '';
    const prop = c.property && (c.property.name || c.property.value) || '';
    return obj ? `${obj}.${prop}` : `.${prop}`;
  }
  return '';
}

// Valeur d'une chaîne écrite telle quelle : 'x', "x" ou `x` sans ${}.
function staticString(node){
  if(!node) return null;
  if((node.type === 'Literal' || node.type === 'StringLiteral') && typeof node.value === 'string') return node.value;
  if(node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

// Clés passées à t() et tn() dans un fichier.
function collectJsKeys(code, file){
  const keys = [];
  const dynamic = [];
  const { program } = parseJs(code, file);
  walk(program, (node) => {
    if(node.type !== 'CallExpression') return;
    const name = calleeName(node);
    if(name === 't'){
      const text = staticString(node.arguments[0]);
      const ctx = staticString(node.arguments[2]);
      if(text == null){ dynamic.push({ file, line: lineOf(code, node.start) }); return; }
      keys.push({ key: ctx ? `${text}@@${ctx}` : text, kind: 't', file, line: lineOf(code, node.start) });
    }else if(name === 'tn'){
      const one = staticString(node.arguments[1]);
      const many = staticString(node.arguments[2]);
      if(one == null || many == null){ dynamic.push({ file, line: lineOf(code, node.start) }); return; }
      keys.push({ key: `${one}|${many}`, kind: 'tn', file, line: lineOf(code, node.start) });
    }
  });
  return { keys, dynamic };
}

// --- Reconnaître du français ---
const ACCENT = /[àâäçéèêëîïôöûùüÿœæ]/i;
// Mots qui ne comptent que dans une phrase (deux mots ou plus).
const FR_GLUE = new Set(('le la les un une des du de au aux ton ta tes ce cet cette ces pas et ou en pour avec sur dans plus '
  + 'aucun aucune tu te toi mon ma mes sa ses nous vous leur leurs qui que quoi est sont sans par chez ne il elle y').split(' '));
// Mots d'interface qui suffisent seuls.
const FR_WORDS = new Set(('hors ligne reprendre cherche ajoute ajouter supprimer retirer noter fermer annuler enregistrer envoyer partager modifier choisir suivre '
  + 'retour suivant valider renvoyer changer voir tout tous toutes rien merci oui non bientot vu vus vue chercher recherche '
  + 'erreur chargement connexion compte lien amis ami groupe groupes liste listes saison saisons jour jours mois semaine '
  + 'semaines heure heures aujourd hier demain ouvrir copier coller importer exporter restaurer sauvegarder plateformes '
  + 'abonnements critiques critique acteur acteurs realisateur moyenne parametres profil statistiques cartes journal '
  + 'avis aide compris continuer commencer terminer reessaie reessayer patiente '
  + 'je directe revu revoir afficher masquer cacher trier filtrer achat nouveau nouvelle nouveaux premier premiere '
  + 'prochain prochaine encore maintenant ensuite alors mais donc quand pourquoi ici jamais toujours souvent '
  + 'peut faut veux fois bravo partout salut bonjour accepter refuser rejoindre quitter nom titre pays langue clair '
  + 'sombre sons tri ordre favoris revus jeu ressenti aimer noté notée notés aime aimes ouvre ferme garde enlever vider effacer tard definir musique mille autre bande annonce suivre suivie suivies suivis toi moi inconnu inconnue objectif paliers fabriquer')
  .split(' '));
// Noms qui restent tels quels dans les deux langues.
const NEUTRAL = new Set('tmdb kinet imdb letterboxd json csv ok top admin flix vs'.split(' '));

function looksFrench(text){
  const s = String(text);
  if(!/\p{L}{2,}/u.test(s)) return false;
  if(ACCENT.test(s)) return true;
  const words = (s.toLowerCase().match(/\p{L}+/gu) || []);
  if(words.some(w => FR_WORDS.has(w))) return true;
  return words.length >= 2 && words.some(w => FR_GLUE.has(w)) && /\s/.test(s.trim());
}

// Ce qui ressemble à du code : sélecteurs, classes, clés, adresses.
function looksLikeCode(s){
  const v = s.trim();
  if(!v) return true;
  if(/^(https?:|data:|mailto:|\/|\.\/|#\/)/.test(v)) return true;
  // Police de canvas : « 700 26px 'Instrument Sans', sans-serif ».
  if(/^(\d{3} )?\d*px '[^']+'(, (sans-)?serif)?$/.test(v)) return true;
  // Sélecteur CSS : « #avisPage [data-avis-kind] », « .ls-tile ».
  if(/^[#.][A-Za-z_][\w-]*([ >+~]*([#.]?[\w-]+|\[[\w-]+(="?[^"\]]*"?)?\]))*$/.test(v)) return true;
  if(/^[\w$.#\-\[\]=:>~*+,()"'@%/ ]+$/.test(v) && !/[A-Z][a-z]/.test(v) && !/\s\w+\s\w+\s/.test(v) && (/[-_.#\[\]=:]/.test(v) || !/\s/.test(v))) return true;
  return false;
}

const ATTR_TEXT = /\s(title|aria-label|placeholder|alt|data-tip)\s*=\s*"([^"]*)"/g;

function ignoredLines(code, comments){
  const lines = new Set();
  let blockStart = null;
  (comments || []).forEach(c => {
    const v = c.value || '';
    const line = lineOf(code, c.start);
    if(/i18n-ignore-start/.test(v)) blockStart = line;
    else if(/i18n-ignore-end/.test(v)){ if(blockStart != null) for(let l = blockStart; l <= line; l++) lines.add(l); blockStart = null; }
    else if(/i18n-ignore/.test(v)) lines.add(line);
  });
  return lines;
}

// Ne regarde pas dedans : t() et tn() (déjà traduits), journaux, dictionnaire.
const SKIP_CALLS = /^(t|tn|kinetAddEn|console\.\w+|require|logError|logEvent|reportError|\.toLocaleUpperCase|\.toLocaleLowerCase)$/;

function findFrenchOutsideT(code, file){
  const out = [];
  const { program, comments } = parseJs(code, file);
  const ignored = ignoredLines(code, comments);
  const report = (node, text) => {
    const line = lineOf(code, node.start);
    if(ignored.has(line)) return;
    out.push({ file, line, text: text.replace(/\s+/g, ' ').trim().slice(0, 90) });
  };
  walk(program, (node, parent) => {
    if(node.type === 'CallExpression' && SKIP_CALLS.test(calleeName(node))) return false;
    if(node.type === 'ImportDeclaration') return false;
    if((node.type === 'Literal' || node.type === 'StringLiteral') && typeof node.value === 'string'){
      if(parent && (parent.type === 'Property' || parent.type === 'ObjectProperty') && parent.key === node && !parent.computed) return;
      const v = node.value;
      if(/<[a-z!/]/i.test(v)){
        checkMarkup(v, node);
        return;
      }
      if(!looksLikeCode(v) && looksFrench(v)) report(node, v);
      return;
    }
    if(node.type === 'TemplateLiteral' && !(parent && parent.type === 'TaggedTemplateExpression')){
      const joined = node.quasis.map(q => q.value.cooked == null ? q.value.raw : q.value.cooked).join('\u0000');
      checkMarkup(joined, node);
    }
  });
  function checkMarkup(s, node){
    // Attributs de texte dans les balises.
    for(const m of s.matchAll(ATTR_TEXT)){
      const val = m[2].replace(/\u0000/g, ' ');
      // Un title ou aria-label est lu tel quel : un seul mot écrit en dur suffit.
      const words = (val.match(/\p{L}{2,}/gu) || []).some(w => !NEUTRAL.has(w.toLowerCase()));
      if(words || looksFrench(val)) report(node, `${m[1]}="${val}"`);
    }
    const hasTags = /<[a-z!/][^>]*>/i.test(s);
    const text = s.replace(/<[^>]*>/g, '\u0000');
    text.split('\u0000').forEach(piece => {
      // Entre deux balises, des mots sont du texte visible, même sans accent.
      const words = hasTags && /^[\p{L}\p{N}'’ ,!?:;+…«»()]+$/u.test(piece.trim().replace(/(\p{L})-(\p{L})/gu, '$1$2'))
        && (piece.match(/\p{L}{2,}/gu) || []).some(w => !NEUTRAL.has(w.toLowerCase()));
      if(words || (!looksLikeCode(piece) && looksFrench(piece))) report(node, piece);
    });
  }
  return out;
}

// ---------- index.html ----------

const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Set(['script', 'style', 'svg', 'textarea']);
const HTML_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

function decodeEntities(s){
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…', middot: '·', times: '×', rarr: '→', larr: '←', eacute: 'é', egrave: 'è', agrave: 'à' };
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if(e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return named[e] != null ? named[e] : m;
  });
}

function parseAttrs(tag){
  const attrs = {};
  const re = /([^\s=\/>]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  const body = tag.replace(/^<\/?[^\s>\/]+/, '').replace(/\/?>$/, '');
  let m;
  while((m = re.exec(body))) attrs[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '');
  return attrs;
}

const i18nKey = (s) => String(s).replace(/\s+/g, ' ').trim();
const hasWords = (s) => /\p{L}{2,}/u.test(s);

// Textes et attributs qu'translatePage() cherchera dans le dictionnaire.
// Chaque entrée dit dans quel élément (id le plus proche) elle se trouve.
function collectHtmlKeys(html){
  const src = html.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const out = [];
  const stack = []; // { tag, attrs, id, no, mixed, parts, kids }
  const nearestId = () => { for(let i = stack.length - 1; i >= 0; i--) if(stack[i].attrs.id) return stack[i].attrs.id; return ''; };
  const ancestorIds = () => stack.map(e => e.attrs.id).filter(Boolean);
  const blocked = () => stack.some(e => e.no || RAW.has(e.tag));
  const add = (key, kind, pos) => {
    if(!key || !hasWords(key)) return;
    out.push({ key, kind, id: nearestId(), ids: ancestorIds(), line: lineOf(src, pos) });
  };
  const re = /<\/?[a-zA-Z][^>]*>|[^<]+|</g;
  let m;
  while((m = re.exec(src))){
    const tok = m[0];
    const top = stack[stack.length - 1];
    if(tok.startsWith('</')){
      const tag = tok.slice(2).replace(/[\s>].*$/s, '').toLowerCase();
      // Referme jusqu'à la balise correspondante.
      for(let i = stack.length - 1; i >= 0; i--){
        if(stack[i].tag === tag){
          const closed = stack.splice(i);
          const el = closed[0];
          if(el.mixed && !blocked() && !el.no) add(i18nKey(el.parts.join('')), 'mixte', el.pos);
          break;
        }
      }
      continue;
    }
    if(tok.startsWith('<') && tok.length > 1){
      const tag = tok.slice(1).replace(/[\s>\/].*$/s, '').toLowerCase();
      const attrs = parseAttrs(tok);
      if(top && top.mixed) top.parts.push(`{${top.kids++}}`);
      const no = attrs.translate === 'no';
      if(!blocked() && !no){
        if(tag === 'meta' && (attrs.name === 'description' || attrs.property === 'og:description' || attrs.property === 'og:title')) add(i18nKey(attrs.content || ''), 'meta', m.index);
        HTML_ATTRS.forEach(a => { if(attrs[a]) add(i18nKey(attrs[a]), a, m.index); });
      }
      if(!VOID.has(tag) && !tok.endsWith('/>')){
        stack.push({ tag, attrs, no, mixed: 'data-i18n' in attrs, parts: [], kids: 0, pos: m.index });
      }
      continue;
    }
    // Texte
    if(!top || blocked()) continue;
    const text = decodeEntities(tok);
    if(top.mixed){ top.parts.push(text); continue; }
    add(i18nKey(text), top.tag === 'title' ? 'title' : 'texte', m.index);
  }
  return out;
}

// ---------- Ensemble ----------

function jsFiles(){
  return fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'i18n-en.js').map(f => `js/${f}`);
}

function allJsKeys(){
  const keys = [];
  const dynamic = [];
  jsFiles().forEach(f => {
    const r = collectJsKeys(fs.readFileSync(path.join(ROOT, f), 'utf8'), f);
    keys.push(...r.keys);
    dynamic.push(...r.dynamic);
  });
  return { keys, dynamic };
}

function allHtmlKeys(){
  return collectHtmlKeys(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
}

// t() appelé là où une variable locale s'appelle t (paramètre `t => …`,
// `const t`, `catch(t)`, `for(const t of …)`) : l'appel vise cette variable,
// pas la traduction, et plante. Liste ces appels.
function findShadowedT(code, file){
  const { program } = parseJs(code, file);
  const out = [];
  const hasT = (p) => {
    if(!p || typeof p !== 'object') return false;
    switch(p.type){
      case 'Identifier': return p.name === 't';
      case 'AssignmentPattern': return hasT(p.left);
      case 'RestElement': return hasT(p.argument);
      case 'ArrayPattern': return (p.elements || []).some(hasT);
      case 'ObjectPattern': return (p.properties || []).some(pr => hasT(pr.value || pr.argument));
      case 'FormalParameter': return hasT(p.pattern);
      case 'VariableDeclaration': return p.declarations.some(d => hasT(d.id));
      default: return false;
    }
  };
  const visit = (node, shadow) => {
    if(!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    if(Array.isArray(node.params) && node.params.some(hasT)) shadow = true;
    if(node.type === 'CatchClause' && hasT(node.param)) shadow = true;
    if(/^For(Of|In)?Statement$/.test(node.type) && (hasT(node.left) || hasT(node.init))) shadow = true;
    if((node.type === 'BlockStatement' || node.type === 'Program') && node.body.some(hasT)) shadow = true;
    if(shadow && node.type === 'CallExpression' && node.callee && node.callee.type === 'Identifier' && node.callee.name === 't'){
      out.push({ file, line: lineOf(code, node.start) });
    }
    for(const k of Object.keys(node)){
      const v = node[k];
      if(Array.isArray(v)) v.forEach(c => visit(c, shadow));
      else if(v && typeof v === 'object') visit(v, shadow);
    }
  };
  visit(program, false);
  return out;
}

module.exports = { loadDictionary, collectJsKeys, collectHtmlKeys, findFrenchOutsideT, findShadowedT, looksFrench, allJsKeys, allHtmlKeys, jsFiles, i18nKey, ROOT };

if(require.main === module){
  const [cmd, arg] = process.argv.slice(2);
  if(cmd === 'manquants'){
    const { en } = loadDictionary();
    const { keys } = allJsKeys();
    const html = allHtmlKeys().filter(k => !arg || k.ids.includes(arg));
    const missing = {};
    [...keys.filter(k => !arg || k.file === arg), ...(arg && arg.startsWith('js/') ? [] : html)].forEach(k => {
      if(en[k.key] === undefined) missing[k.key] = k.kind === 'tn' ? ['', ''] : '';
    });
    console.log(JSON.stringify(missing, null, 2));
  }else if(cmd === 'francais'){
    const files = arg ? [arg] : jsFiles();
    files.forEach(f => findFrenchOutsideT(fs.readFileSync(path.join(ROOT, f), 'utf8'), f)
      .forEach(r => console.log(`${r.file}:${r.line}  ${r.text}`)));
  }else if(cmd === 'orphelins'){
    const { en } = loadDictionary();
    const used = new Set([...allJsKeys().keys.map(k => k.key), ...allHtmlKeys().map(k => k.key)]);
    Object.keys(en).filter(k => !used.has(k)).forEach(k => console.log(k));
  }else{
    console.log('node scripts/i18n-scan.js manquants [js/fichier.js | id] | francais [js/fichier.js] | orphelins');
  }
}
