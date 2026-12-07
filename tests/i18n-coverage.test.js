// --- Couverture des traductions anglaises (Kinet en anglais, 06/12) ---
// Lit le code avec scripts/i18n-scan.js (l'analyseur de Vite) :
// - chaque t('…') et tn(…) de js/ a sa traduction dans js/i18n-en.js ;
// - chaque texte d'index.html des zones déjà traduites aussi ;
// - aucune traduction ne traîne sans usage, aucune n'est donnée deux fois
//   différemment, les {variables} et {0}, {1} correspondent, pas de tiret
//   cadratin ;
// - les fichiers terminés n'ont plus de français écrit hors t().
// Pour voir ce qui manque : node scripts/i18n-scan.js manquants
const fs = require('fs');
const path = require('path');
const { createSuite, assert } = require('./helpers/tiny-test');
const scan = require('../scripts/i18n-scan');
const { test, run } = createSuite();

// Zones d'index.html déjà traduites : toute la page depuis le lot 2.
const HTML_SCOPE = '*';
// Fichiers de js/ terminés : plus aucun français hors t().
const DONE_FILES = ['js/i18n.js', 'js/auth.js', 'js/settings.js', 'js/prefsSync.js', 'js/share.js',
  'js/app.js', 'js/filmDetail.js', 'js/notation.js', 'js/ui.js', 'js/globalSearch.js', 'js/data.js',
  'js/prediction.js', 'js/activityState.js', 'js/journal.js',
  'js/series.js', 'js/watchlist.js', 'js/upcoming.js', 'js/streamingTop.js', 'js/suggestions.js', 'js/tmdb.js',
  'js/friends.js', 'js/groups.js', 'js/proposals.js', 'js/lists.js', 'js/top.js', 'js/publicProfile.js', 'js/invites.js', 'js/activity.js',
  'js/profile.js', 'js/profilePage.js', 'js/stats.js', 'js/achievements.js', 'js/tcg.js', 'js/album.js', 'js/recap.js', 'js/dna.js',
  'js/admin.js', 'js/chatbot.js', 'js/feedback.js', 'js/happenings.js', 'js/importExternal.js', 'js/traktImport.js',
  'js/backup.js', 'js/offline.js', 'js/offlinePrep.js', 'js/pwa.js', 'js/onboarding.js', 'js/changelog.js'];

const { en, conflicts } = scan.loadDictionary();
const js = scan.allJsKeys();
const html = scan.allHtmlKeys();
const htmlInScope = html.filter(k => HTML_SCOPE === '*' || k.ids.some(id => HTML_SCOPE.includes(id)));

const vars = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(' ');
const show = (list) => list.slice(0, 25).join('\n    ') + (list.length > 25 ? `\n    … et ${list.length - 25} autres` : '');

test('chaque t() et tn() de js/ a sa traduction anglaise', () => {
  const missing = js.keys.filter(k => en[k.key] === undefined).map(k => `${k.file}:${k.line}  ${k.key}`);
  assert.ok(missing.length === 0, `Sans traduction :\n    ${show(missing)}`);
});

test('t() et tn() reçoivent une phrase écrite telle quelle (vérifiable)', () => {
  assert.ok(js.dynamic.length === 0, `Clé calculée :\n    ${show(js.dynamic.map(d => `${d.file}:${d.line}`))}`);
});

test('chaque texte des zones traduites d’index.html a sa traduction', () => {
  const missing = htmlInScope.filter(k => en[k.key] === undefined).map(k => `index.html:${k.line} (${k.kind}, #${k.id})  ${k.key}`);
  assert.ok(missing.length === 0, `Sans traduction :\n    ${show(missing)}`);
});

test('aucune traduction sans usage', () => {
  const used = new Set([...js.keys.map(k => k.key), ...html.map(k => k.key)]);
  const orphans = Object.keys(en).filter(k => !used.has(k));
  assert.ok(orphans.length === 0, `Plus utilisées :\n    ${show(orphans)}`);
});

test('aucune phrase traduite deux fois différemment', () => {
  assert.ok(conflicts.length === 0, `En double :\n    ${show(conflicts)}`);
});

test('les {variables} et les pluriels correspondent', () => {
  const bad = [];
  Object.keys(en).forEach(key => {
    const value = en[key];
    if(key.includes('|') && Array.isArray(value)){
      const [one, many] = key.split('|');
      if(value.length !== 2) bad.push(`${key} : deux formes attendues`);
      else{
        if(vars(value[0]) && vars(value[0]) !== vars(one) && vars(value[0]) !== vars(many)) bad.push(`${key} → ${value[0]}`);
        if(vars(value[1]) !== vars(many)) bad.push(`${key} → ${value[1]}`);
      }
      return;
    }
    if(typeof value !== 'string'){ bad.push(`${key} : texte attendu`); return; }
    const k = key.replace(/@@[^@]*$/, '');
    if(vars(k) !== vars(value)) bad.push(`${key} → ${value}`);
  });
  assert.ok(bad.length === 0, `Variables différentes :\n    ${show(bad)}`);
});

test('pas de tiret cadratin dans les traductions', () => {
  const dashes = Object.keys(en).filter(k => JSON.stringify(en[k]).includes('—'));
  assert.ok(dashes.length === 0, `Tiret cadratin :\n    ${show(dashes)}`);
});

test('les fichiers terminés n’ont plus de français hors t()', () => {
  const left = [];
  DONE_FILES.forEach(f => {
    scan.findFrenchOutsideT(fs.readFileSync(path.join(scan.ROOT, f), 'utf8'), f).forEach(r => left.push(`${r.file}:${r.line}  ${r.text}`));
  });
  assert.ok(left.length === 0, `Français hors t() :\n    ${show(left)}`);
});

// Un rappel « t => … » ou « const t = … » cache la fonction t() : l'appel
// plante au premier clic (bug des saisons de séries, lot 4).
test('aucun t() caché par une variable locale t', () => {
  const hidden = [];
  scan.jsFiles().forEach(p => {
    const rel = 'js/' + path.basename(p);
    scan.findShadowedT(fs.readFileSync(p, 'utf8'), rel).forEach(r => hidden.push(`${r.file}:${r.line}`));
  });
  assert.ok(hidden.length === 0, `t() caché :\n    ${show(hidden)}`);
  assert.ok(scan.findShadowedT('[1].map(t => t("x"));', 'x.js').length === 1, 'le détecteur ne voit plus les rappels');
});

module.exports = run('i18n-coverage.test.js');
