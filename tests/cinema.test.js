// --- Tests de la page « Au cinéma » (js/cinema.js) ---
// Films à l'affiche, cinémas les plus proches, et le moment où « Séances » a un
// sens. Le fichier data/cinemas-fr.json est lu pour de vrai : c'est lui que les
// gens reçoivent.
const fs = require('fs');
const path = require('path');
const { createSuite, assert } = require('./helpers/tiny-test');
const { createContext, loadFiles, setState, stubDocument, stubElement, fakeLocalStorage } = require('./helpers/vm-harness');
const { test, run } = createSuite();

const plain = (v) => JSON.parse(JSON.stringify(v));
const TODAY = new Date(2026, 11, 30);

function buildContext(overrides = {}){
  const elements = overrides.elements || {};
  delete overrides.elements;
  const ctx = createContext(Object.assign({
    document: stubDocument(elements), localStorage: fakeLocalStorage(),
    escapeHtml: (s) => String(s), kinetLocale: () => 'fr-FR',
    getWatchRegion: () => 'FR',
    getDisplayNote: (f) => (f.manualNote != null ? f.manualNote : null),
    upcomingParseDay: (d) => { const [y, m, j] = d.split('-').map(Number); return new Date(y, m - 1, j); },
    upcomingDaysBetween: (a, b) => Math.round((b - a) / 86400000),
    upcomingPastLabel: () => '17 déc.',
    upcomingToday: () => TODAY,
    openOverlay(){}, closeOverlay(){}, goToCinema(){}, goToUpcoming(){},
    TMDB_API_KEY: 'x',
  }, overrides));
  loadFiles(ctx, ['js/cinema.js']);
  return ctx;
}

const cinemas = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'cinemas-fr.json'), 'utf8'));

test('data/cinemas-fr.json : chaque cinéma a un nom, une commune et une position (outre-mer compris)', () => {
  assert.ok(cinemas.length > 1500, `${cinemas.length} cinémas`);
  const bad = cinemas.filter(([name, town, lat, lon]) => !name || !town || !(lat > -51 && lat < 52) || !(lon >= -180 && lon <= 180));
  assert.deepStrictEqual(bad.slice(0, 3), []);
});

test('distanceKm() : Paris - Lyon, environ 390 km', () => {
  const km = buildContext().distanceKm(48.8566, 2.3522, 45.764, 4.8357);
  assert.ok(km > 385 && km < 400, String(km));
});

test('nearestCinemas() : du plus proche au plus loin, six au plus, rien au-delà de 60 km', () => {
  const ctx = buildContext();
  const near = plain(ctx.nearestCinemas(cinemas, { lat: 45.764, lon: 4.8357 }));
  assert.strictEqual(near.length, 6);
  assert.ok(near.every((c, i) => i === 0 || c.km >= near[i - 1].km));
  assert.ok(near[0].km < 3, `${near[0].name} à ${near[0].km} km`);
  assert.deepStrictEqual(plain(ctx.nearestCinemas(cinemas, { lat: 0, lon: -30 })), []); // en plein Atlantique
});

test('distanceLabel() : en mètres sous un kilomètre, une décimale jusqu\'à dix', () => {
  const ctx = buildContext();
  assert.strictEqual(ctx.distanceLabel(0.42), '400 m');
  assert.strictEqual(ctx.distanceLabel(0.01), '100 m');
  assert.strictEqual(ctx.distanceLabel(3.24), '3,2 km');
  assert.strictEqual(ctx.distanceLabel(18.6), '19 km');
});

test('pickNowPlaying() : ni film à venir, ni doublon, les plus demandés d\'abord', () => {
  const ids = buildContext().pickNowPlaying([
    { id: 1, release_date: '2026-12-10', popularity: 5 },
    { id: 2, release_date: '2027-01-06', popularity: 99 }, // pas encore sorti
    { id: 3, release_date: '2026-12-24', popularity: 50 },
    { id: 1, release_date: '2026-12-10', popularity: 5 },
    { id: 4, release_date: '', popularity: 80 },
  ], TODAY).map(m => m.id);
  assert.deepStrictEqual(plain(ids), [3, 1]);
});

test('nowPlayingStatus() : vu avec ou sans note, dans À voir, sinon la date de sortie', () => {
  const ctx = buildContext();
  setState(ctx, { films: [{ tmdbId: 1, manualNote: 4.5 }, { tmdbId: 2, manualNote: null }], watchlist: [{ tmdbId: 3 }] });
  const text = (id) => ctx.nowPlayingStatus({ id, release_date: '2026-12-17' }, TODAY).text;
  assert.deepStrictEqual([1, 2, 3, 4].map(text), ['Vu, 4.5', 'Vu', 'Dans À voir', 'Sorti le 17 déc.']);
});

test('hasShowtimes() : d\'une semaine avant la sortie à deux mois après', () => {
  const ctx = buildContext();
  assert.strictEqual(ctx.hasShowtimes('2027-01-06', TODAY), true);
  assert.strictEqual(ctx.hasShowtimes('2027-01-20', TODAY), false);
  assert.strictEqual(ctx.hasShowtimes('2026-11-05', TODAY), true);
  assert.strictEqual(ctx.hasShowtimes('2026-09-01', TODAY), false);
  assert.strictEqual(ctx.hasShowtimes(null, TODAY), false);
});

test('fetchAllocineId() : numéro AlloCiné trouvé par Wikidata, une seule fois par film', async () => {
  const urls = [];
  const ctx = buildContext({
    fetch(url){
      urls.push(url);
      return Promise.resolve({ ok: true, json: () => Promise.resolve(url.includes('themoviedb')
        ? { wikidata_id: 'Q42' }
        : { claims: { P1265: [{ mainsnak: { datavalue: { value: '290000' } } }] } }) });
    },
  });
  assert.strictEqual(await ctx.fetchAllocineId(7), '290000');
  assert.strictEqual(await ctx.fetchAllocineId(7), '290000');
  assert.strictEqual(urls.length, 2);
});

test('fetchAllocineId() : un film sans fiche Wikidata n\'interroge pas Wikidata', async () => {
  const urls = [];
  const ctx = buildContext({ fetch(url){ urls.push(url); return Promise.resolve({ ok: true, json: () => Promise.resolve({ wikidata_id: null }) }); } });
  assert.strictEqual(await ctx.fetchAllocineId(8), null);
  assert.strictEqual(urls.length, 1);
});

test('searchTowns() : un code postal cherche par code, un nom par nom ; la position ne part jamais', async () => {
  const urls = [];
  const ctx = buildContext({ fetch(url){ urls.push(url); return Promise.resolve({ ok: true, json: () => Promise.resolve([{ nom: 'Lyon', centre: { coordinates: [4.84, 45.76] }, departement: { nom: 'Rhône' } }]) }); } });
  assert.deepStrictEqual(plain(await ctx.searchTowns(' 69001 ')), [{ label: 'Lyon', sub: 'Rhône', lat: 45.76, lon: 4.84 }]);
  await ctx.searchTowns('Saint-Étienne');
  assert.ok(urls[0].includes('codePostal=69001'));
  assert.ok(urls[1].includes('nom=Saint-%C3%89tienne'));
});

module.exports = run('cinema.test.js');
