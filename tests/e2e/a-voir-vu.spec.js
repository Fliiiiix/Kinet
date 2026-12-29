// --- Un film vu quitte À voir, quel que soit le chemin (demande de Flix, 29/12) ---
// De vrais clics dans le navigateur, sur les données de démonstration
// (tests/e2e/donnees-demo.js, aucune écriture dans Supabase). À voir y
// contient Interstellar et After Yang (jamais vus), Solaris (au catalogue mais
// sans note) et Contact (déjà noté, donc à revoir).
// Lancer : npx playwright test tests/e2e/a-voir-vu.spec.js
const path = require('path');
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => typeof showApp === 'function' && typeof removeSeenFromWatchlist === 'function');
  await page.waitForTimeout(1000);
  await page.addScriptTag({ path: path.join(__dirname, 'donnees-demo.js') });
  await page.evaluate(() => window.__kinetDemo());
  // Le remplacement d'une note déjà donnée demande confirmation : on accepte.
  page.on('dialog', d => d.accept());
});

const enBase = (page, titre) => page.evaluate(t => ({
  aVoir: __db.watchlist.filter(w => w.tmdb_id === __demo[t].id).length,
  catalogue: __db.films.filter(f => f.user_id !== 'u-sam' && f.user_id !== 'u-navy' && f.tmdb_id === __demo[t].id).length,
}), titre);
const ligne = (page, titre) => page.locator('#wlList .wl-row', { hasText: titre });

async function ouvrirAVoir(page){
  await page.evaluate(() => { location.hash = '#/watchlist'; });
  await expect(page.locator('#wlList .wl-row').first()).toBeVisible();
}
async function menuAVoir(page, titre, choix){
  await ouvrirAVoir(page);
  await ligne(page, titre).locator('.row-more-btn').click();
  await page.getByText(choix, { exact: true }).last().click();
}
async function noteDirecte(page){
  await page.locator('#ntBody [data-nt-direct]').click();
  await page.locator('[data-nt-direct-range]').fill('4');
  await page.locator('#saveBtn').click();
}
async function ouvrirFiche(page, titre){
  await page.evaluate(t => { location.hash = '#/film/' + __demo[t].id; }, titre);
  await expect(page.locator('#filmDetailRateBtn')).toBeVisible();
  await expect(page.locator('#filmDetailAvis')).not.toBeEmpty();
}
async function verifierParti(page, titre){
  await expect.poll(() => enBase(page, titre)).toEqual({ aVoir: 0, catalogue: 1 });
  await ouvrirAVoir(page);
  await expect(ligne(page, titre)).toHaveCount(0);
}

test('À voir, « Note rapide »', async ({ page }) => {
  await menuAVoir(page, 'Interstellar', 'Note rapide');
  await page.locator('#quickRateSave').click();
  await verifierParti(page, 'Interstellar');
});

test('À voir, « Noter avec la grille »', async ({ page }) => {
  await menuAVoir(page, 'Interstellar', 'Noter avec la grille');
  await noteDirecte(page);
  await verifierParti(page, 'Interstellar');
});

test('depuis la fiche du film', async ({ page }) => {
  await ouvrirFiche(page, 'After Yang');
  await page.locator('#filmDetailRateBtn').click();
  await noteDirecte(page);
  await verifierParti(page, 'After Yang');
});

test('film déjà au catalogue mais sans note, noté depuis sa fiche', async ({ page }) => {
  await ouvrirFiche(page, 'Solaris');
  await page.locator('#filmDetailRateBtn').click();
  await noteDirecte(page);
  await verifierParti(page, 'Solaris');
});

test('film déjà au catalogue, « Note rapide » : ni resté dans À voir, ni en double', async ({ page }) => {
  await menuAVoir(page, 'Solaris', 'Note rapide');
  await page.locator('#quickRateSave').click();
  await verifierParti(page, 'Solaris');
});

test('film déjà au catalogue, « Noter avec la grille »', async ({ page }) => {
  await menuAVoir(page, 'Contact', 'Noter avec la grille');
  await noteDirecte(page);
  await verifierParti(page, 'Contact');
});

test('« + Je l\'ai revu » sur la fiche', async ({ page }) => {
  await ouvrirFiche(page, 'Contact');
  await page.locator('[data-avis-rewatch]').click();
  await verifierParti(page, 'Contact');
});

test('« + Je l\'ai revu » dans la fenêtre de notation', async ({ page }) => {
  await ouvrirFiche(page, 'Contact');
  await page.locator('#filmDetailRateBtn').click();
  await page.locator('[data-nt-rewatch]').click();
  await expect.poll(() => enBase(page, 'Contact')).toEqual({ aVoir: 0, catalogue: 1 });
});

test('import Letterboxd d\'un film vu', async ({ page }) => {
  await page.evaluate(() => importLetterboxdRatings([{ Name: 'Interstellar', Year: '2014', Rating: '4.5', Date: '2026-12-01' }]));
  await verifierParti(page, 'Interstellar');
});

test('corriger la note d\'un film qu\'on veut revoir le laisse dans À voir', async ({ page }) => {
  await ouvrirFiche(page, 'Contact');
  await page.locator('#filmDetailRateBtn').click();
  await noteDirecte(page).catch(() => {});
  await expect.poll(() => page.evaluate(() => __db.films.find(f => f.id === 12).manual_note)).toBe(4);
  expect(await enBase(page, 'Contact')).toEqual({ aVoir: 1, catalogue: 1 });
});
