// --- Tests du thème clair en option (js/ui.js) ---
// Retour utilisateur : "Thème clair en option" — sombre par défaut, un
// simple bouton l'active/le désactive, jamais de suivi automatique du
// système. getTheme()/setTheme() suivent le même principe que
// getViewMode()/setViewMode() (grille/liste) : préférence PAR APPAREIL
// (localStorage), jamais synchronisée à Supabase.
const { createSuite, assert } = require('./helpers/tiny-test');
const { createContext, loadFiles, getState, stubDocument, stubElement, fakeLocalStorage } = require('./helpers/vm-harness');
const { test, run } = createSuite();

function buildContext(){
  const toggle = stubElement({ checked: false });
  const html = stubElement();
  const doc = stubDocument({ lightThemeToggle: toggle });
  doc.documentElement = html;
  const ctx = createContext({ document: doc, localStorage: fakeLocalStorage() });
  loadFiles(ctx, ['js/ui.js']);
  return { ctx, toggle, html };
}

test('getTheme() : "dark" par défaut (aucune préférence enregistrée)', () => {
  const { ctx } = buildContext();
  assert.strictEqual(ctx.getTheme(), 'dark');
});

test('getTheme() : relit "light" une fois enregistré, ignore toute autre valeur', () => {
  const { ctx } = buildContext();
  ctx.setTheme('light');
  assert.strictEqual(ctx.getTheme(), 'light');
  ctx.setTheme('n\'importe quoi');
  assert.strictEqual(ctx.getTheme(), 'dark', 'toute valeur qui n\'est pas exactement "light" retombe sur "dark"');
});

test('setTheme() : pose data-theme sur <html> (document.documentElement), pas sur <body>', () => {
  const { ctx, html } = buildContext();
  ctx.setTheme('light');
  assert.strictEqual(html.dataset.theme, 'light');
});

test('setTheme() : synchronise la case à cocher du profil (#lightThemeToggle)', () => {
  const { ctx, toggle } = buildContext();
  ctx.setTheme('light');
  assert.strictEqual(toggle.checked, true);
  ctx.setTheme('dark');
  assert.strictEqual(toggle.checked, false);
});

test('setTheme() : appelée automatiquement au chargement avec la préférence déjà enregistrée', () => {
  // Un deuxième contexte, avec localStorage pré-rempli AVANT le chargement
  // du fichier (setTheme(getTheme()) tourne dès le chargement de js/ui.js,
  // comme setViewMode(getViewMode()) juste au-dessus dans le même fichier).
  const toggle = stubElement({ checked: false });
  const html = stubElement();
  const doc = stubDocument({ lightThemeToggle: toggle });
  doc.documentElement = html;
  const storage = fakeLocalStorage();
  storage.setItem('kinetTheme', 'light');
  const ctx = createContext({ document: doc, localStorage: storage });
  loadFiles(ctx, ['js/ui.js']);
  assert.strictEqual(html.dataset.theme, 'light');
  assert.strictEqual(toggle.checked, true);
});

// Audit design (skill mobile-native) : la barre de statut/chrome du
// navigateur suit <meta name="theme-color">, qui restait figée sur le
// sombre même après être passé en thème clair (une seule balise statique,
// jamais mise à jour) — voir MOODS, js/ui.js.
// getAttribute/setAttribute du stub par défaut sont des no-op (renvoient
// toujours null, voir tests/README.md) — un vrai stockage est nécessaire
// ici pour vérifier la valeur posée par setTheme().
function stubMetaWithRealAttributes(){
  const attrs = {};
  return stubElement({
    setAttribute: (name, value) => { attrs[name] = value; },
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
  });
}

test('setTheme() : met à jour <meta name="theme-color"> avec la couleur du thème actif', () => {
  const toggle = stubElement({ checked: false });
  const html = stubElement();
  const metaThemeColor = stubMetaWithRealAttributes();
  const doc = stubDocument({ lightThemeToggle: toggle });
  doc.documentElement = html;
  doc.querySelector = (sel) => (sel === 'meta[name="theme-color"]' ? metaThemeColor : null);
  const ctx = createContext({ document: doc, localStorage: fakeLocalStorage() });
  loadFiles(ctx, ['js/ui.js']);

  ctx.setTheme('light');
  assert.strictEqual(metaThemeColor.getAttribute('content'), '#f4f2ec');
  ctx.setTheme('dark');
  assert.strictEqual(metaThemeColor.getAttribute('content'), '#0a0a0a');
  // La barre du navigateur suit aussi l'ambiance de couleur.
  ctx.setMood('minuit');
  assert.strictEqual(metaThemeColor.getAttribute('content'), '#0a1330');
});

test('setTheme() : balise <meta name="theme-color"> absente du DOM -> ne plante pas (repli défensif)', () => {
  const { ctx } = buildContext(); // querySelector() par défaut renvoie null, voir tests/README.md
  assert.doesNotThrow(() => ctx.setTheme('light'));
});

// --- Ambiances de couleur (demande de Flix, 30/12) ---
test('setMood() : posée sur <html>, gardée, « kinet » ou une inconnue = l\'ambiance de départ', () => {
  const { ctx, html } = buildContext();
  assert.strictEqual(ctx.getMood(), 'kinet');
  assert.strictEqual(html.dataset.mood, undefined);
  ctx.setMood('velours');
  assert.strictEqual(ctx.getMood(), 'velours');
  assert.strictEqual(html.dataset.mood, 'velours');
  ctx.setTheme('light');
  assert.strictEqual(html.dataset.mood, 'velours', 'changer de thème garde l\'ambiance');
  ctx.setMood('constructor');
  assert.strictEqual(ctx.getMood(), 'kinet');
  assert.strictEqual(html.dataset.mood, undefined);
});

// Lisibilité, lue dans css/style.css : une couleur retouchée à la main qui
// rendrait un texte illisible fait échouer ce test.
const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
function tokens(selector){
  const at = css.indexOf(selector + '{');
  assert.ok(at >= 0, selector);
  const body = css.slice(at + selector.length + 1, css.indexOf('\n}', at));
  return Object.fromEntries(Array.from(body.matchAll(/(--[\w-]+):\s*([^;]+);/g)).map(m => [m[1], m[2].trim()]));
}
function contrast(a, b){
  const lum = (hex) => {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('ambiances : textes, accent et notes lisibles, en sombre et en clair', () => {
  const { ctx } = buildContext();
  const moods = getState(ctx, 'MOODS');
  const root = tokens(':root');
  const light = Object.assign({}, root, tokens(':root[data-theme="light"]'));
  Object.keys(moods).filter(m => m !== 'kinet').forEach(m => {
    const themes = {
      dark: Object.assign({}, root, tokens(`[data-mood="${m}"]`)),
      light: Object.assign({}, light, tokens(`[data-theme="light"][data-mood="${m}"], [data-theme="light"] [data-mood="${m}"]`)),
    };
    Object.keys(themes).forEach(theme => {
      const v = themes[theme];
      assert.strictEqual(moods[m][theme], v['--ink-surface'], `${m} ${theme} : même fond dans js/ui.js et css/style.css`);
      const check = (name, min) => ['--ink-surface', '--surface', '--surface-2'].forEach(bg => {
        const r = contrast(v[name], v[bg]);
        assert.ok(r >= min, `${m} ${theme} : ${name} sur ${bg} = ${r.toFixed(2)}:1, il faut ${min}:1`);
      });
      ['--text-1', '--text-2', '--accent'].forEach(n => check(n, 4.5));
      check('--text-3', 3);
      ['--note-low', '--note-mid', '--note-high'].forEach(n => check(n, 4));
      assert.ok(contrast(v['--accent-ink'], v['--accent']) >= 4.5, `${m} ${theme} : texte sur l'accent`);
    });
  });
});

module.exports = run('theme.test.js');
