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
  // Sur grand écran, le menu se ferme dès que la page défile (js/ui.js) : juste
  // après l'arrivée sur À voir, la page peut encore se placer. On le rouvre.
  await expect(async () => {
    if(await page.locator('.row-menu').count() === 0) await ligne(page, titre).locator('.row-more-btn').click({ timeout: 2000 });
    await page.locator('.row-menu-item', { hasText: choix }).click({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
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

// --- « Je l'ai vu », sans note (30/12) ---
const visionnages = (page, titre) => page.evaluate(t => {
  const ids = __db.films.filter(f => f.user_id !== 'u-sam' && f.user_id !== 'u-navy' && f.tmdb_id === __demo[t].id).map(f => f.id);
  return __db.viewings.filter(v => ids.includes(v.film_id)).length;
}, titre);

test('À voir, « Je l\'ai vu » : film jamais vu, entre au catalogue sans note', async ({ page }) => {
  await menuAVoir(page, 'Interstellar', 'Je l\'ai vu');
  await expect(ligne(page, 'Interstellar')).toHaveCount(0);
  await expect.poll(() => enBase(page, 'Interstellar'), { timeout: 15000 }).toEqual({ aVoir: 0, catalogue: 1 });
  expect(await page.evaluate(() => __db.films.find(f => f.tmdb_id === __demo.Interstellar.id && f.user_id === 'u-me').manual_note)).toBeFalsy();
  expect(await visionnages(page, 'Interstellar')).toBe(1);
});

test('À voir, « Je l\'ai vu » : film déjà au catalogue, un visionnage de plus et sa note gardée', async ({ page }) => {
  const [avant, note] = [await visionnages(page, 'Contact'), await page.evaluate(() => __db.films.find(f => f.id === 12).manual_note)];
  await menuAVoir(page, 'Contact', 'Je l\'ai vu');
  await expect.poll(() => enBase(page, 'Contact'), { timeout: 15000 }).toEqual({ aVoir: 0, catalogue: 1 });
  expect(await visionnages(page, 'Contact')).toBe(avant + 1);
  expect(await page.evaluate(() => __db.films.find(f => f.id === 12).manual_note)).toBe(note);
});

test('À voir, « Je l\'ai vu » puis « Annuler » : tout redevient comme avant', async ({ page }) => {
  await menuAVoir(page, 'Interstellar', 'Je l\'ai vu');
  await page.getByRole('button', { name: 'Annuler' }).last().click();
  await expect(ligne(page, 'Interstellar')).toHaveCount(1);
  await expect.poll(() => enBase(page, 'Interstellar')).toEqual({ aVoir: 1, catalogue: 0 });
  expect(await visionnages(page, 'Interstellar')).toBe(0);
});

test('À voir, « Je l\'ai vu », page quittée avant la fin du toast : le retrait se termine à la visite suivante', async ({ page }) => {
  await menuAVoir(page, 'Interstellar', 'Je l\'ai vu');
  await expect(ligne(page, 'Interstellar')).toHaveCount(0);
  // Comme une page rouverte : plus de toast en cours, la liste relue en base.
  await page.evaluate(() => { seenUndoable.clear(); return loadWatchlist(); });
  await expect.poll(() => enBase(page, 'Interstellar')).toEqual({ aVoir: 0, catalogue: 1 });
});

// --- Mes abonnements depuis Paramètres, À voir vide (amie de Flix, iPad, 30/12) ---
test('Paramètres, « Mes abonnements » avec À voir vide : les plateformes sont là et se cochent', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.evaluate(() => { __db.watchlist.length = 0; return loadWatchlist(); });
  await page.evaluate(() => { location.hash = '#/parametres'; });
  await page.locator('#settingsSubsBtn').click();
  const netflix = page.locator('#wlSubsChips [data-service="netflix"]');
  await expect(netflix).toBeVisible();
  await expect(page.locator('#wlSubsChips .wl-sub-chip').nth(4)).toBeVisible();
  await netflix.click();
  await expect(page.locator('#wlSubsChips [data-service="netflix"]')).toHaveAttribute('aria-pressed', 'true');
});

// --- Recherche hors de Films et Séries, demandes d'ami, survols (30/12) ---
test('Amis : la recherche trouve un film et un ami, la demande envoyée se voit', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/amis'; });
  await expect(page.locator('#friendRequestsOutSection')).toBeVisible();
  await expect(page.locator('#friendRequestsOutSection')).toContainText('Tom');
  await page.locator('#pageSearchInput').fill('sam');
  await expect(page.locator('#pageSuggest')).toContainText('Sam');
  await page.locator('#pageSearchInput').fill('contact');
  await expect(page.locator('#pageSuggest')).toContainText('Contact');
});

test('Amis : « Voir plus » et « + Ajouter un ami » réagissent pareil au survol, sans lueur', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/amis'; });
  await expect(page.locator('#friendRequestsOutSection')).toBeVisible();
  // « Voir plus » n'existe qu'avec une longue liste : on en pose un.
  await page.evaluate(() => document.querySelector('#amisPage').insertAdjacentHTML('beforeend', '<button class="btn secondary list-toggle-btn" id="essaiVoirPlus">Voir plus (10)</button>'));
  const survol = async (sel) => {
    await page.locator(sel).first().hover();
    await page.waitForTimeout(400);
    return page.locator(sel).first().evaluate(el => { const cs = getComputedStyle(el); return [cs.color, cs.boxShadow, cs.backgroundColor, cs.borderTopWidth]; });
  };
  const voirPlus = await survol('#essaiVoirPlus');
  expect(voirPlus.slice(1)).toEqual(['none', 'rgba(0, 0, 0, 0)', '0px']);
  expect((await survol('#amisPage .create-disclosure > summary'))[0]).toBe(voirPlus[0]);
});
