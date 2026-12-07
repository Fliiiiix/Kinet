// --- Kinet en anglais : les fenêtres que tests/e2e/ecrans.spec.js n'ouvre pas (07/12) ---
// Visite guidée, assistant, « Ton année » et ADN en image, Note rapide,
// moments cachés : chaque fenêtre ouverte en anglais avec les données de
// démonstration, sans erreur et sans phrase française hors contenu de démo.
// Captures dans test-results/anglais/.
// Lancer : npx playwright test tests/e2e/anglais-fenetres.spec.js
const path = require('path');
const { test, expect } = require('@playwright/test');
const { looksFrench } = require('../../scripts/i18n-scan');

const DONNEES = path.join(__dirname, 'donnees-demo.js');
const SORTIE = path.join(__dirname, '..', '..', 'test-results', 'anglais');

// Textes de la démo (titres, pseudos, avis) : du contenu, jamais traduit.
const CONTENU_DEMO = /Sam l'ami|Léa|Amélie|Conseillé par Sam|Flix \(démo\)|Dilwale|Ciné du dimanche/;

async function ouvrir(browser){
  const context = await browser.newContext({ baseURL: 'http://localhost:8765', locale: 'en-US', serviceWorkers: 'block', viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(String(e.message)));
  await page.goto('/index.html?lang=en');
  await page.waitForTimeout(1200);
  await page.addScriptTag({ path: DONNEES });
  await page.evaluate(() => window.__kinetDemo());
  await page.waitForTimeout(1500);
  return { context, page, erreurs };
}

// Lignes visibles des fenêtres ouvertes (.overlay.open, .onboarding-*) qui ont l'air françaises.
async function francaisVisible(page, selector){
  const lignes = await page.evaluate((sel) => Array.from(document.querySelectorAll(sel))
    .filter(el => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
    .flatMap(el => (el.innerText || '').split('\n').map(s => s.trim()).filter(Boolean)), selector);
  return lignes.filter(l => looksFrench(l) && !CONTENU_DEMO.test(l));
}

test('fenêtres en anglais : visite, assistant, Ton année, ADN, Note rapide, moments cachés', async ({ browser }) => {
  const { context, page, erreurs } = await ouvrir(browser);
  const releve = {};

  // Visite guidée : accueil, une étape, fin.
  await page.evaluate(() => startOnboarding({ replay: true }));
  await page.waitForTimeout(600);
  releve.visite = await francaisVisible(page, '[class*="onboarding"]');
  await page.screenshot({ path: path.join(SORTIE, 'fenetre-visite.png') });
  await page.evaluate(() => { const b = document.querySelector('[data-onb-act="welcome-start"]'); if(b) b.click(); });
  await page.waitForTimeout(600);
  releve.visiteEtape = await francaisVisible(page, '[class*="onboarding"]');
  await page.screenshot({ path: path.join(SORTIE, 'fenetre-visite-etape.png') });
  await page.evaluate(() => { const b = document.querySelector('[data-onb-act="skip"]'); if(b) b.click(); });
  await page.waitForTimeout(600);

  // Assistant : accueil, suggestions, une réponse.
  await page.evaluate(() => openChatbotModal());
  await page.waitForTimeout(500);
  await page.evaluate(() => envoyerQuestion('My average rating'));
  await page.waitForTimeout(900);
  releve.assistant = await francaisVisible(page, '#chatbotOverlay');
  await expect(page.locator('#chatbotMessages .chatbot-msg-bot').last()).toContainText('Your average rating is');
  await page.screenshot({ path: path.join(SORTIE, 'fenetre-assistant.png') });
  await page.evaluate(() => closeChatbotModal());
  await page.waitForTimeout(500);

  // Ton année en image, puis l'ADN en image.
  await page.evaluate(() => openRecap());
  await page.waitForTimeout(1500);
  releve.tonAnnee = await francaisVisible(page, '#recapOverlay');
  await page.screenshot({ path: path.join(SORTIE, 'fenetre-ton-annee.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.evaluate(() => openDnaImage());
  await page.waitForTimeout(1500);
  releve.adn = await francaisVisible(page, '#recapOverlay');
  await page.screenshot({ path: path.join(SORTIE, 'fenetre-adn.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // Note rapide depuis À voir.
  await page.evaluate(() => { location.hash = '#/a-voir'; });
  await page.waitForTimeout(1200);
  await page.evaluate(() => openQuickRate(watchlist[0]));
  await page.waitForTimeout(800);
  releve.noteRapide = await francaisVisible(page, '.overlay.open');
  await page.screenshot({ path: path.join(SORTIE, 'fenetre-note-rapide.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // Deux moments cachés : un message court et une fenêtre.
  await page.evaluate(() => runSevenHappening());
  await page.waitForTimeout(800);
  releve.momentSeven = await francaisVisible(page, '.overlay.open');
  await page.screenshot({ path: path.join(SORTIE, 'fenetre-moment-seven.png') });
  await page.evaluate(() => document.querySelectorAll('.overlay.open [data-close]').forEach(b => b.click()));
  await page.waitForTimeout(500);
  await page.evaluate(() => runMissionImpossibleHappening());
  await page.waitForTimeout(800);
  releve.momentMission = await francaisVisible(page, '.overlay.open');

  for(const [nom, lignes] of Object.entries(releve)) expect(lignes, nom).toEqual([]);
  expect(erreurs).toEqual([]);
  await context.close();
});
