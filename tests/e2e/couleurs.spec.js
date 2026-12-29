// --- Ambiances de couleur (Paramètres, « Couleurs », 30/12) ---
// Choisie d'un clic, gardée à la réouverture, et posée avant le premier
// affichage (petit script en tête d'index.html) pour ne pas s'ouvrir en noir.
// Lancer : npx playwright test tests/e2e/couleurs.spec.js
const path = require('path');
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });
const fond = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
async function demo(page){
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof showApp === 'function' && typeof setMood === 'function');
  await page.waitForTimeout(1000);
  await page.addScriptTag({ path: path.join(__dirname, 'donnees-demo.js') });
  await page.evaluate(() => window.__kinetDemo());
}

test('Couleurs : un clic change toute la page, gardé à la réouverture', async ({ page }) => {
  await demo(page);
  await page.evaluate(() => { location.hash = '#/parametres'; });
  await page.getByRole('radio', { name: 'Velours' }).click();
  await expect(page.locator('#settingsMoodSub')).toHaveText('Velours');
  expect(await fond(page)).toBe('rgb(34, 8, 15)');
  await page.locator('[data-theme-choice="light"]').click();
  expect(await fond(page)).toBe('rgb(247, 228, 228)');
  await page.goto('/index.html');
  expect(await fond(page)).toBe('rgb(247, 228, 228)');
  await page.evaluate(() => setMood('kinet'));
  expect(await fond(page)).toBe('rgb(244, 242, 236)');
});

test('Couleurs : déjà là avant le script de l\'app', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('kinetMood', 'minuit'); localStorage.setItem('kinetTheme', 'light'); });
  await page.route(/\/(js|assets)\/.*\.js/, route => route.abort());
  await page.goto('/index.html');
  expect(await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.mood])).toEqual(['light', 'minuit']);
});
