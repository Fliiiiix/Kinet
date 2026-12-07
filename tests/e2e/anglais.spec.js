// --- Kinet en anglais, vu dans un vrai navigateur (06/12) ---
// L'anglais est ouvert à tous depuis le 07/12 (I18N_LIVE, js/i18n.js) : la
// langue suit l'appareil, ?lang=en la force sur cet appareil. Ces tests
// vérifient la page de connexion et la rangée Langue des Paramètres, avec
// les données de démonstration.
// Lancer : npx playwright test tests/e2e/anglais.spec.js
const path = require('path');
const { test, expect } = require('@playwright/test');

const DONNEES = path.join(__dirname, 'donnees-demo.js');

// Exécutée dans la page : les lignes visibles d'un bloc qui ont l'air françaises.
function lignesFrancaises(selector){
  const el = document.querySelector(selector);
  if(!el) return ['bloc introuvable : ' + selector];
  const mots = /\b(le|la|les|des|du|ton|ta|tes|pour|avec|sans|dans|sur|et|ou|un|une|connexion|lien|regarde|compte)\b/i;
  return (el.innerText || '').split('\n').map(s => s.trim()).filter(Boolean)
    .filter(l => /[àâçéèêëîïôûùœ]/i.test(l) || mots.test(l));
}

async function ouvrir(browser, url, opts = {}){
  const context = await browser.newContext({ baseURL: 'http://localhost:8765', locale: opts.locale || 'en-US', serviceWorkers: 'block', viewport: opts.viewport || { width: 1280, height: 860 } });
  const page = await context.newPage();
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(String(e.message)));
  await page.goto(url);
  await page.waitForTimeout(1500);
  return { context, page, erreurs };
}

test('ouvert à tous : la langue suit l’appareil, sans ?lang', async ({ browser }) => {
  const anglais = await ouvrir(browser, '/index.html');
  await expect(anglais.page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(anglais.page.locator('.auth-headline')).toHaveText('Your scorecard, your films, your shows.');
  expect(anglais.erreurs).toEqual([]);
  await anglais.context.close();
  const francais = await ouvrir(browser, '/index.html', { locale: 'fr-FR' });
  await expect(francais.page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(francais.page.locator('.auth-headline')).toHaveText('Ta grille, tes films, tes séries.');
  expect(francais.erreurs).toEqual([]);
  await francais.context.close();
});

test('?lang=en : la page de connexion est en anglais, l’adresse est nettoyée', async ({ browser }) => {
  for(const viewport of [{ width: 1280, height: 860 }, { width: 375, height: 812 }]){
    const { context, page, erreurs } = await ouvrir(browser, '/index.html?lang=en', { viewport });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.auth-headline')).toHaveText('Your scorecard, your films, your shows.');
    await expect(page.locator('#authSendBtn')).toHaveText('Email me a sign-in link');
    await expect(page.locator('#authEmail')).toHaveAttribute('placeholder', 'you@email.com');
    expect(await page.evaluate(lignesFrancaises, '#authContainer')).toEqual([]);
    expect(page.url()).not.toContain('lang=');
    // Écran « Regarde tes mails » : la phrase coupée par l'adresse garde son élément.
    await page.evaluate(() => showAuthSent('sam@example.com'));
    await expect(page.locator('.auth-sent-text')).toHaveText('A sign-in link is on its way to sam@example.com. Open it on this device. Check your spam folder too.');
    expect(await page.evaluate(lignesFrancaises, '#authContainer')).toEqual([]);
    await page.screenshot({ path: path.join(__dirname, '..', '..', 'test-results', 'anglais', `connexion-${viewport.width}.png`) });
    // Gardé sur l'appareil : un rechargement sans ?lang reste en anglais.
    await page.goto('/index.html');
    await page.waitForTimeout(800);
    await expect(page.locator('.auth-headline')).toHaveText('Your scorecard, your films, your shows.');
    expect(erreurs).toEqual([]);
    await context.close();
  }
});

test('?lang=en : la rangée Langue apparaît dans Paramètres et ramène au français', async ({ browser }) => {
  const { context, page, erreurs } = await ouvrir(browser, '/index.html?lang=en');
  await page.addScriptTag({ path: DONNEES });
  await page.evaluate(() => window.__kinetDemo());
  await page.waitForTimeout(1500);
  await page.evaluate(() => { location.hash = '#/parametres'; });
  await page.waitForTimeout(1500);
  const row = page.locator('#settingsLangRow');
  await expect(row).toBeVisible();
  await expect(row.locator('.pp-row-title')).toHaveText('Language');
  await expect(row.locator('[data-lang-choice="en"]')).toHaveAttribute('aria-checked', 'true');
  await expect(row.locator('[data-lang-choice="fr"]')).toHaveText('Français');
  await page.screenshot({ path: path.join(__dirname, '..', '..', 'test-results', 'anglais', 'parametres-langue.png') });
  // ?lang=en est un aperçu : un vrai choix l'efface et passe en français.
  await Promise.all([page.waitForEvent('load'), row.locator('[data-lang-choice="fr"]').click()]);
  await page.waitForTimeout(1000);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  expect(await page.evaluate(() => localStorage.getItem('kinetLangPreview'))).toBeNull();
  expect(erreurs).toEqual([]);
  await context.close();
});
