// --- Tests de la langue de l'interface (js/i18n.js, Kinet en anglais du 06/12) ---
// Choix de la langue (appareil, réglage, aperçu ?lang=en), t() et tn(),
// dates et nombres, TMDB, réglage de Paramètres et partage entre appareils.
const { createSuite, assert } = require('./helpers/tiny-test');
const { createContext, loadFiles, setState, getState, stubElement, fakeLocalStorage } = require('./helpers/vm-harness');
const { test, run } = createSuite();

function englishContext(languages){
  const ctx = createContext({ navigator: { onLine: true, languages: languages || ['en-US'] } });
  loadFiles(ctx, ['js/i18n-en.js']);
  setState(ctx, { kinetLangCurrent: 'en' });
  return ctx;
}

// Kinet tel qu'avant l'ouverture de l'anglais (I18N_LIVE faux, jusqu'au
// 07/12/2026) : la langue est recalculée comme au chargement de la page.
function closedContext(overrides){
  const ctx = createContext(overrides);
  setState(ctx, { I18N_LIVE: false });
  setState(ctx, { kinetLangCurrent: ctx.resolveLang({
    preview: ctx.i18nStore('kinetLangPreview'), live: false,
    choice: ctx.i18nStore('kinetLang'), languages: ctx.deviceLanguages(),
  }) });
  return ctx;
}

test('langue de l’appareil : la première française ou anglaise décide, sinon anglais', () => {
  const ctx = createContext();
  const d = (l) => ctx.detectDeviceLang(l);
  assert.strictEqual(d(['fr-FR']), 'fr');
  assert.strictEqual(d(['fr-CA', 'en']), 'fr');
  assert.strictEqual(d(['en-US']), 'en');
  assert.strictEqual(d(['en-ZA', 'fr-FR']), 'en');
  assert.strictEqual(d(['de-DE', 'fr-FR']), 'fr', 'un germanophone qui lit le français');
  assert.strictEqual(d(['de-DE']), 'en');
  assert.strictEqual(d(['es', 'it']), 'en');
  assert.strictEqual(d([]), 'fr', 'rien de connu : français');
});

test('ordre de décision : aperçu, puis fermé = français, puis réglage, puis appareil', () => {
  const ctx = createContext();
  const r = (o) => ctx.resolveLang(o);
  assert.strictEqual(r({ preview: 'en', live: false }), 'en', 'aperçu ?lang=en avant l’ouverture');
  assert.strictEqual(r({ live: false, choice: 'en', languages: ['en-US'] }), 'fr', 'fermé : français pour tous');
  assert.strictEqual(r({ live: true, choice: 'fr', languages: ['en-US'] }), 'fr', 'le réglage passe avant l’appareil');
  assert.strictEqual(r({ live: true, choice: null, languages: ['en-GB'] }), 'en');
  assert.strictEqual(r({ live: true, preview: 'fr', choice: 'en' }), 'fr', 'l’aperçu passe avant tout');
});

test('ouvert à tous : un appareil anglais voit Kinet en anglais, un français en français', () => {
  const en = createContext({ navigator: { onLine: true, languages: ['en-US'] } });
  assert.strictEqual(getState(en, 'I18N_LIVE'), true, 'l’anglais est ouvert');
  assert.strictEqual(en.getLang(), 'en');
  assert.strictEqual(en.tmdbLang(), 'en-US');
  assert.strictEqual(en.isLangSettingVisible(), true);
  const fr = createContext({ navigator: { onLine: true, languages: ['fr-FR'] } });
  assert.strictEqual(fr.getLang(), 'fr');
  assert.strictEqual(fr.tmdbLang(), 'fr-FR');
});

test('fermé (I18N_LIVE faux) : un appareil anglais reste en français', () => {
  const ctx = closedContext({ navigator: { onLine: true, languages: ['en-US'] } });
  assert.strictEqual(ctx.getLang(), 'fr');
  assert.strictEqual(ctx.tmdbLang(), 'fr-FR');
  assert.strictEqual(ctx.kinetLocale(), 'fr-FR');
});

test('?lang=en : gardé sur l’appareil (jamais partagé) puis retiré de l’adresse ; ?lang=auto l’efface', () => {
  const store = fakeLocalStorage();
  const replaced = [];
  const ctx = createContext({
    localStorage: store,
    location: { search: '?lang=en&x=1', pathname: '/Kinet/', hash: '#/a-voir' },
    history: { state: null, replaceState(s, t, url){ replaced.push(url); } },
    URLSearchParams,
  });
  assert.strictEqual(ctx.getLang(), 'en');
  assert.strictEqual(store.getItem('kinetLangPreview'), 'en');
  assert.strictEqual(store.getItem('kinetLang'), null, 'rien d’écrit dans la clé partagée');
  assert.deepStrictEqual(replaced, ['/Kinet/?x=1#/a-voir']);
  const ctx2 = createContext({ localStorage: store, location: { search: '?lang=auto', pathname: '/', hash: '' }, history: { replaceState(){} }, URLSearchParams });
  assert.strictEqual(store.getItem('kinetLangPreview'), null);
  assert.strictEqual(ctx2.getLang(), 'fr');
});

test('t() : texte tel quel en français, traduit en anglais, français si la traduction manque', () => {
  const fr = createContext();
  assert.strictEqual(fr.t('Envoi en cours…'), 'Envoi en cours…');
  assert.strictEqual(fr.t('Erreur : {message}', { message: 'oups' }), 'Erreur : oups');
  const en = englishContext();
  assert.strictEqual(en.t('Envoi en cours…'), 'Sending…');
  assert.strictEqual(en.t('Erreur : {message}', { message: 'oops' }), 'Error: oops');
  assert.strictEqual(en.t('Une phrase jamais traduite'), 'Une phrase jamais traduite');
  assert.strictEqual(en.t('Plateformes : {country}', { country: 'France' }), 'Platforms: France');
  assert.strictEqual(en.t('{a} {b}', { a: 0 }), '0 {b}', 'zéro s’écrit, une variable absente reste visible');
});

test('t() avec contexte : clé « texte@@contexte »', () => {
  const en = englishContext();
  en.kinetAddEn({ 'Note@@verbe': 'Rate', 'Note': 'Rating' });
  assert.strictEqual(en.t('Note', null, 'verbe'), 'Rate');
  assert.strictEqual(en.t('Note'), 'Rating');
});

test('tn() : 0 et 1 au singulier en français, 1 seul au singulier en anglais', () => {
  const fr = createContext();
  assert.strictEqual(fr.tn(0, '{n} film', '{n} films'), '0 film');
  assert.strictEqual(fr.tn(1, '{n} film', '{n} films'), '1 film');
  assert.strictEqual(fr.tn(2, '{n} film', '{n} films'), '2 films');
  const en = englishContext();
  en.kinetAddEn({ '{n} film|{n} films': ['{n} film', '{n} films'] });
  assert.strictEqual(en.tn(0, '{n} film', '{n} films'), '0 films');
  assert.strictEqual(en.tn(1, '{n} film', '{n} films'), '1 film');
  assert.strictEqual(en.tn(3, '{n} film', '{n} films', { who: 'x' }), '3 films');
  assert.strictEqual(en.tn(0, '{n} brioche', '{n} brioches'), '0 brioches', 'sans traduction : le français, à la règle anglaise');
});

test('dates et nombres : en-US pour un appareil américain, en-GB pour les autres', () => {
  assert.strictEqual(englishContext(['en-US']).kinetLocale(), 'en-US');
  assert.strictEqual(englishContext(['en']).kinetLocale(), 'en-US');
  assert.strictEqual(englishContext(['en-GB']).kinetLocale(), 'en-GB');
  assert.strictEqual(englishContext(['en-ZA', 'af']).kinetLocale(), 'en-GB');
  assert.strictEqual(englishContext(['de-DE']).kinetLocale(), 'en-GB', 'pas d’anglais : jour avant le mois');
  assert.strictEqual(englishContext().tmdbLang(), 'en-US');
});

test('réglage Langue : fermé, il ne touche que cet appareil (aperçu)', () => {
  const store = fakeLocalStorage();
  const ctx = closedContext({ localStorage: store });
  assert.strictEqual(ctx.isLangSettingVisible(), false, 'caché pour tout le monde');
  assert.strictEqual(ctx.setLangChoice('en'), true, 'la langue affichée change');
  assert.strictEqual(store.getItem('kinetLangPreview'), 'en');
  assert.strictEqual(store.getItem('kinetLang'), null);
  assert.strictEqual(ctx.isLangSettingVisible(), true, 'visible en aperçu');
  assert.strictEqual(ctx.getLangChoice(), 'en');
  assert.strictEqual(ctx.setLangChoice('auto'), false, 'retour au français : déjà affiché');
  assert.strictEqual(store.getItem('kinetLangPreview'), null);
});

test('réglage Langue : après l’ouverture, le choix est partagé et l’aperçu effacé', () => {
  const store = fakeLocalStorage();
  store.setItem('kinetLangPreview', 'en');
  const ctx = createContext({ localStorage: store, navigator: { onLine: true, languages: ['fr-FR'] } });
  setState(ctx, { I18N_LIVE: true });
  assert.strictEqual(ctx.getLangChoice(), 'en', 'l’aperçu en cours est coché');
  ctx.setLangChoice('en');
  assert.strictEqual(store.getItem('kinetLang'), 'en');
  assert.strictEqual(store.getItem('kinetLangPreview'), null);
  ctx.setLangChoice('auto');
  assert.strictEqual(store.getItem('kinetLang'), null, 'Auto : plus de choix enregistré');
});

// Page Paramètres simulée : la rangée Langue et ses trois boutons.
function settingsLangPage(makeContext){
  const store = fakeLocalStorage();
  const row = stubElement({ hidden: false });
  const buttons = ['auto', 'fr', 'en'].map(choice => {
    const attrs = {};
    const listeners = {};
    return { dataset: { langChoice: choice }, setAttribute(k, v){ attrs[k] = v; }, attrs, addEventListener(type, h){ listeners[type] = h; }, click(){ listeners.click(); } };
  });
  const page = { store, row, buttons, reloads: 0 };
  const doc = {
    getElementById: (id) => id === 'settingsLangRow' ? row : stubElement(),
    querySelectorAll: (sel) => sel.includes('data-lang-choice') ? buttons : [],
    querySelector: () => null, addEventListener(){}, body: stubElement(), documentElement: stubElement(),
    createElement: () => stubElement(),
  };
  page.ctx = makeContext({ document: doc, localStorage: store, location: { hash: '', reload(){ page.reloads++; } } });
  loadFiles(page.ctx, ['js/settings.js']);
  return page;
}

test('Paramètres : la rangée Langue est montrée, et choisir l’anglais le partage et recharge la page', async () => {
  const p = settingsLangPage(createContext);
  p.ctx.renderSettingsLang();
  assert.strictEqual(p.row.hidden, false, 'visible pour tout le monde');
  assert.strictEqual(p.buttons[0].attrs['aria-checked'], 'true', 'Auto par défaut');
  p.buttons[2].click(); // English
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(p.store.getItem('kinetLang'), 'en', 'choix partagé entre appareils');
  assert.strictEqual(p.store.getItem('kinetLangPreview'), null);
  assert.strictEqual(p.reloads, 1, 'la page se recharge dans la nouvelle langue');
  assert.strictEqual(p.buttons[2].attrs['aria-checked'], 'true');
});

test('Paramètres, fermé : la rangée Langue est cachée, puis montrée en aperçu, et un choix recharge la page', async () => {
  const p = settingsLangPage(closedContext);
  p.ctx.renderSettingsLang();
  assert.strictEqual(p.row.hidden, true);
  p.buttons[2].click(); // English
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(p.store.getItem('kinetLangPreview'), 'en');
  assert.strictEqual(p.reloads, 1, 'la page se recharge dans la nouvelle langue');
  assert.strictEqual(p.row.hidden, false);
  assert.strictEqual(p.buttons[2].attrs['aria-checked'], 'true');
});

test('partage entre appareils : kinetLang est partagé ; un choix reçu d’un autre appareil recharge la page', () => {
  const store = fakeLocalStorage();
  let reloads = 0;
  const ctx = closedContext({ localStorage: store, navigator: { onLine: true, languages: ['fr-FR'] }, location: { hash: '', reload(){ reloads++; } } });
  loadFiles(ctx, ['js/prefsSync.js']);
  assert.ok(getState(ctx, 'SYNCED_PREF_KEYS').includes('kinetLang'));
  assert.ok(!getState(ctx, 'SYNCED_PREF_KEYS').includes('kinetLangPreview'), 'l’aperçu reste sur l’appareil');
  // Fermé : rien ne se recharge.
  ctx.applyRemotePrefs({ kinetLang: 'en' });
  assert.strictEqual(reloads, 0);
  // Ouvert : un autre appareil a choisi l'anglais.
  const store2 = fakeLocalStorage();
  const ctx2 = createContext({ localStorage: store2, navigator: { onLine: true, languages: ['fr-FR'] }, location: { hash: '', reload(){ reloads++; } } });
  loadFiles(ctx2, ['js/prefsSync.js']);
  setState(ctx2, { I18N_LIVE: true });
  ctx2.applyRemotePrefs({ kinetLang: 'en' });
  assert.strictEqual(store2.getItem('kinetLang'), 'en');
  assert.strictEqual(reloads, 1);
  // La page (pas encore rechargée ici) est en français : recevoir « fr » ne recharge pas.
  ctx2.applyRemotePrefs({ kinetLang: 'fr' });
  assert.strictEqual(reloads, 1, 'même langue que la page affichée');
});

module.exports = run('i18n.test.js');
