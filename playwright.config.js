// Tests de bout en bout (npm run test:e2e). Ils ne se connectent pas à un
// compte : ils vérifient ce que voit un visiteur, et qu'aucune erreur
// JavaScript n'apparaît au chargement.
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests/e2e',
  testMatch: /.*\.spec\.js/,
  // Navigateur français par défaut : Kinet suit la langue de l'appareil, et
  // les tests en anglais le demandent eux-mêmes (locale 'en-US' ou ?lang=en).
  use: { baseURL: 'http://localhost:8765', headless: true, locale: 'fr-FR' },
  webServer: {
    command: 'node tests/e2e/static-server.js',
    url: 'http://localhost:8765',
    // Sur dist/, jamais un serveur déjà lancé sur les sources.
    reuseExistingServer: !process.env.KINET_DIST,
  },
});
