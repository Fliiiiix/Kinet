// --- Recherche dans À voir (js/watchlist.js) ---
// Retour de Flix du 07/12 : « je veux chercher un film dans ma watchlist et
// rien ne me le permet ». Le champ #wlSearch filtre la liste pendant la
// frappe (titre ou titre d'origine, accents et casse ignorés), le compteur
// dit « 1 sur 3 », et le « + » d'un film TMDB l'ajoute d'un geste.
const { createSuite, assert } = require('./helpers/tiny-test');
const { createContext, loadFiles, setState, getState, stubDocument, stubElement } = require('./helpers/vm-harness');
const { test, run } = createSuite();

function buildContext(overrides = {}){
  const rows = [];
  const elements = {
    wlSearch: stubElement({ value: '' }),
    wlCountLine: stubElement(),
    wlList: stubElement({ appendChild(el){ rows.push(el); } }),
    wlProviderFilter: stubElement({ value: '' }),
    wlAddPanel: stubElement({ hidden: true }),
    wlTitleInput: stubElement({ value: '' }),
    wlNoteInput: stubElement({ value: '' }),
  };
  const created = [];
  const doc = stubDocument(elements);
  doc.createElement = () => { const el = stubElement({ querySelector(){ return stubElement(); } }); created.push(el); return el; };
  const ctx = createContext(Object.assign({
    document: doc,
    goToWatchlist(){}, goHome(){}, closeOverlay(){}, openOverlay(){},
    blockIfOffline(){ return false; },
    showToast(){},
    escapeHtml(s){ return String(s); },
    normalizeSearch(s){ return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); },
    rowMoreButtonHtml(){ return ''; },
    makeRowClickable(){},
    openRowMenu(){},
    friendDisplayName(){ return ''; },
    FILM_PLACEHOLDER_SVG: '',
    TMDB_IMG_BASE: '',
    playPopChime(){},
  }, overrides));
  loadFiles(ctx, ['js/watchlist.js']);
  setState(ctx, {
    watchlist: [
      { id: 1, title: 'Le Voyage de Chihiro', originalTitle: 'Sen to Chihiro no kamikakushi', tmdbId: 129 },
      { id: 2, title: 'Solaris', originalTitle: null, tmdbId: 593 },
      { id: 3, title: 'Été 85', originalTitle: null, tmdbId: 595 },
    ],
  });
  rows.length = 0;
  return { ctx, elements, rows };
}

const titlesOf = (rows) => rows.map(r => (r.innerHTML.match(/class="wl-title">([^<]+)/) || [])[1]);

test('sans recherche : toute la liste, « 3 films »', () => {
  const { ctx, elements, rows } = buildContext();
  ctx.renderWatchlist();
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(elements.wlCountLine.textContent, '3 films');
});

test('« chihiro » : un seul film, « 1 sur 3 »', () => {
  const { ctx, elements, rows } = buildContext();
  elements.wlSearch.value = 'chihiro';
  ctx.renderWatchlist();
  assert.deepStrictEqual(titlesOf(rows), ['Le Voyage de Chihiro']);
  assert.strictEqual(elements.wlCountLine.textContent, '1 sur 3');
});

test('accents et casse ignorés, titre d\'origine compris', () => {
  const { ctx, elements, rows } = buildContext();
  elements.wlSearch.value = 'ETE';
  ctx.renderWatchlist();
  assert.deepStrictEqual(titlesOf(rows), ['Été 85']);
  rows.length = 0;
  elements.wlSearch.value = 'kamikakushi';
  ctx.renderWatchlist();
  assert.deepStrictEqual(titlesOf(rows), ['Le Voyage de Chihiro']);
});

test('rien ne correspond : le dire, et où ajouter le film', () => {
  const { ctx, elements, rows } = buildContext();
  elements.wlSearch.value = 'Paprika';
  ctx.renderWatchlist();
  assert.strictEqual(rows.length, 0);
  assert.ok(elements.wlList.innerHTML.includes('Rien dans À voir pour « Paprika »'));
  assert.strictEqual(elements.wlCountLine.textContent, '0 sur 3');
});

test('« Surprends-moi » ne dépend pas de la recherche', () => {
  const { ctx, elements } = buildContext();
  elements.wlSearch.value = 'chihiro';
  assert.strictEqual(ctx.getFilteredWatchlist().length, 3);
});

test('le « + » d\'un film TMDB : ajouté en tête, la recherche se vide', async () => {
  const inserted = [];
  const { ctx, elements } = buildContext({
    loadWatchlistProviders(){ return Promise.resolve(); },
    supabaseClient: { from(){ return { insert(p){ inserted.push(p); return { select(){ return { single(){ return Promise.resolve({ data: { id: 9, added: 5 }, error: null }); } }; } }; } }; } },
  });
  // loadWatchlistProviders est défini par js/watchlist.js : on le remplace après chargement.
  ctx.loadWatchlistProviders = () => Promise.resolve();
  ctx.afterWatchlistProvidersUpdate = () => {};
  elements.wlSearch.value = 'paprika';
  await ctx.addWatchlistFromSearch({ id: 4977, title: 'Paprika', release_date: '2006-11-25', poster_path: null });
  assert.strictEqual(inserted.length, 1);
  assert.strictEqual(inserted[0].tmdb_id, 4977);
  assert.strictEqual(getState(ctx, 'watchlist')[0].title, 'Paprika');
  assert.strictEqual(elements.wlSearch.value, '');
});

test('« Ajouter … à la main » : le formulaire s\'ouvre avec le titre tapé', () => {
  const { ctx, elements } = buildContext();
  ctx.openWatchlistManualAdd('Mon film perdu');
  assert.strictEqual(elements.wlAddPanel.hidden, false);
  assert.strictEqual(elements.wlTitleInput.value, 'Mon film perdu');
  ctx.closeWatchlistManualAdd();
  assert.strictEqual(elements.wlAddPanel.hidden, true);
});

module.exports = run('watchlist-search.test.js');
