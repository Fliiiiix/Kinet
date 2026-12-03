// --- Tests du calendrier visuel de Prochainement (js/upcoming.js) ---
// Retour utilisateur : remplacer la simple liste triée par date par un
// vrai calendrier. renderUpcomingCalendar() est pure DOM (pas d'appel
// réseau) mais sa logique de regroupement par jour et de grille (semaines
// démarrant le lundi, cases hors mois en tête/queue) mérite un test —
// c'est exactement le genre de calcul de dates hors-ligne facile à casser
// silencieusement (mauvais jour de la semaine, décalage d'un jour...).
const { createSuite, assert } = require('./helpers/tiny-test');
const { createContext, loadFiles, setState, stubDocument, stubElement } = require('./helpers/vm-harness');
const { test, run } = createSuite();

function buildContext(){
  // Élément persistant (contrairement au stub par défaut de getElementById,
  // qui recrée un stub NEUF à chaque appel pour un id non fourni ici) — sans
  // ça, lire calendarEl.innerHTML après l'appel ne verrait jamais ce que la
  // fonction a réellement écrit dedans.
  const calendarEl = stubElement();
  const ctx = createContext({
    document: stubDocument({ upcomingCalendar: calendarEl }),
    goToUpcoming(){}, goHome(){}, observeReveal(){}, goToSeriesDetail(){},
    escapeHtml(s){ return s; },
    formatDateFr(iso){ return iso; },
    FILM_PLACEHOLDER_SVG: '<svg data-film-placeholder></svg>',
    TV_PLACEHOLDER_SVG: '<svg data-tv-placeholder></svg>',
  });
  loadFiles(ctx, ['js/upcoming.js']);
  return { ctx, calendarEl };
}

test('renderUpcomingCalendar() : place un item watchlist sur la bonne case du mois affiché', () => {
  const { ctx, calendarEl } = buildContext();
  setState(ctx, {
    upcomingCalMonth: new Date(2026, 2, 1), // mars 2026 (mois 2 = mars, 0-indexé)
    upcomingSoon: [
      { type: 'movie', key: 'movie-1', title: 'Film Test', posterUrl: null, date: '2026-03-15', dateObj: new Date(2026, 2, 15), sub: 'Film' },
    ],
  });
  ctx.renderUpcomingCalendar();

  // Grille complète = multiple de 7 cases.
  const dayCellCount = (calendarEl.innerHTML.match(/upcoming-cal-day/g) || []).length;
  assert.ok(dayCellCount > 0 && dayCellCount % 7 === 0, `le nombre de cases doit être un multiple de 7 (obtenu ${dayCellCount})`);

  // L'entête du mois affiché doit apparaître (mars 2026).
  assert.ok(/mars/i.test(calendarEl.innerHTML), 'le libellé du mois (mars 2026) doit être affiché');

  // L'item du 15 mars doit produire une mini-affiche (placeholder ici, pas
  // de posterUrl) quelque part dans le HTML généré.
  assert.ok(calendarEl.innerHTML.includes('upcoming-cal-poster-placeholder'), 'l\'item sans affiche doit utiliser le placeholder');
});

test('renderUpcomingCalendar() : mars 2026 (1er = dimanche) donne 6 cases hors-mois en tête, 5 en queue, 42 au total', () => {
  const { ctx, calendarEl } = buildContext();
  // Semaines Lundi-Dimanche : le 1er mars 2026 est un dimanche (vérifié via
  // `new Date(2026,2,1).getDay()` = 0), donc 6 jours de fin février
  // complètent la première semaine avant lui.
  setState(ctx, {
    upcomingCalMonth: new Date(2026, 2, 1),
    upcomingSoon: [],
  });
  ctx.renderUpcomingCalendar();
  const totalCells = (calendarEl.innerHTML.match(/upcoming-cal-day(?:"| )/g) || []).length;
  const outsideCells = (calendarEl.innerHTML.match(/upcoming-cal-day is-outside/g) || []).length;
  assert.strictEqual(totalCells, 42, '31 jours + 6 en tête + 5 en queue = 42 cases (6 semaines complètes)');
  assert.strictEqual(outsideCells, 11, '6 cases hors-mois en tête + 5 en queue');
});

// --- Tous les épisodes de la saison (retour de Flix du 03/12 : « Black
// Clover, on sait que ça arrive tous les samedis, mets-les ») ---
const SHOW = { id: 7, title: 'Black Clover', posterUrl: 'bc.jpg' };
const TODAY = new Date(2026, 11, 3); // jeudi 3 décembre 2026
function weeklySeason(datedUpTo, total){
  // Épisodes 1 à total, chaque samedi depuis le 14 novembre ; datés jusqu'à datedUpTo.
  const episodes = [];
  for(let e = 1; e <= total; e++){
    const d = new Date(2026, 10, 14 + 7 * (e - 1));
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    episodes.push({ episode_number: e, air_date: e <= datedUpTo ? iso : null });
  }
  return { season_number: 2, episodes };
}

test('seasonUpcomingEpisodes() : chaque épisode daté à venir, pas seulement le prochain', () => {
  const { ctx } = buildContext();
  const eps = ctx.seasonUpcomingEpisodes(SHOW, weeklySeason(6, 6), TODAY);
  // Samedis 5, 12 et 19 décembre (épisodes 4, 5, 6) ; les 3 premiers sont passés.
  assert.deepStrictEqual(eps.map(e => [e.episode, e.date, e.estimated]), [[4, '2026-12-05', false], [5, '2026-12-12', false], [6, '2026-12-19', false]]);
});

test('seasonUpcomingEpisodes() : épisodes annoncés sans date, prévus au rythme de la série (chaque samedi)', () => {
  const { ctx } = buildContext();
  const eps = ctx.seasonUpcomingEpisodes(SHOW, weeklySeason(4, 7), TODAY);
  assert.deepStrictEqual(eps.map(e => [e.episode, e.date, e.estimated]), [
    [4, '2026-12-05', false], [5, '2026-12-12', true], [6, '2026-12-19', true], [7, '2026-12-26', true]
  ]);
  assert.ok(eps[1].sub.includes('date prévue'));
  assert.ok(eps.every(e => e.dateObj.getDay() === 6), 'tous un samedi');
});

test('seasonUpcomingEpisodes() : jamais d\'épisode inventé au-delà de ceux que TMDB liste', () => {
  const { ctx } = buildContext();
  const eps = ctx.seasonUpcomingEpisodes(SHOW, weeklySeason(4, 5), TODAY);
  assert.deepStrictEqual(eps.map(e => e.episode), [4, 5]);
});

test('seasonUpcomingEpisodes() : rythme irrégulier, rien n\'est prévu', () => {
  const { ctx } = buildContext();
  const season = { season_number: 1, episodes: [
    { episode_number: 1, air_date: '2026-11-01' },
    { episode_number: 2, air_date: '2026-11-05' },
    { episode_number: 3, air_date: '2026-11-20' },
    { episode_number: 4, air_date: '2026-12-10' },
    { episode_number: 5, air_date: null },
  ] };
  const eps = ctx.seasonUpcomingEpisodes(SHOW, season, TODAY);
  assert.deepStrictEqual(eps.map(e => [e.episode, e.estimated]), [[4, false]]);
});

test('renderUpcomingCalendar() : les épisodes de la saison s\'ajoutent sans doubler le prochain, date prévue en pointillés et légende', () => {
  const { ctx, calendarEl } = buildContext();
  const eps = ctx.seasonUpcomingEpisodes(SHOW, weeklySeason(4, 6), TODAY);
  setState(ctx, {
    upcomingCalMonth: new Date(2026, 11, 1),
    upcomingSoon: [{ type: 'episode', key: 'show-7', showId: 7, title: 'Black Clover', posterUrl: 'bc.jpg', date: '2026-12-05', dateObj: new Date(2026, 11, 5), season: 2, episode: 4, sub: 'Saison 2, épisode 4' }],
    upcomingEpisodesAll: eps,
  });
  ctx.renderUpcomingCalendar();
  const html = calendarEl.innerHTML;
  assert.strictEqual((html.match(/upcoming-cal-poster/g) || []).length, 3, 'épisodes 4, 5 et 6 une fois chacun');
  assert.strictEqual((html.match(/is-estimated/g) || []).length, 2);
  assert.ok(html.includes('upcoming-cal-legend'));
});

test('agenda : seuls les épisodes à date confirmée partent dans le fichier', () => {
  const { ctx } = buildContext();
  const eps = ctx.seasonUpcomingEpisodes(SHOW, weeklySeason(4, 6), TODAY);
  setState(ctx, { upcomingSoon: [], upcomingEpisodesAll: eps });
  ctx.TextEncoder = TextEncoder; // absent du contexte vm
  const ics = ctx.buildUpcomingIcs(ctx.upcomingCalendarItems().filter(i => !i.estimated), new Date(2026, 11, 3));
  assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
});

module.exports = run('upcoming-calendar.test.js');
