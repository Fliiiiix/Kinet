// --- Suggestions (v2.1, retour utilisateur) ---
// Section discrète sous la grille du catalogue (#suggestionsSection,
// index.html) : quelques recommandations TMDB calculées à partir des
// films favoris déjà notés (ou, à défaut, les mieux notés) — jamais un
// film déjà noté ou déjà dans la watchlist. Pas de table dédiée, calculé
// à la demande à chaque connexion, mêmes principes que Prochainement
// (js/upcoming.js) : un appel TMDB par film "graine", résultats croisés
// et dédupliqués côté client, plafonné pour rester léger.

let suggestedFilms = []; // résultats TMDB bruts (pas des films Kinet) affichés en ce moment

// Favoris d'abord (signal le plus fort : "j'ai aimé CE film précisément")
// — à défaut (aucun favori), les mieux notés (note affichée >= 4). Un film
// sans fiche TMDB ne peut pas servir de graine (pas d'id à interroger).
function pickSuggestionSeeds(){
  const favs = films.filter(f => f.fav && f.tmdbId);
  if(favs.length > 0) return favs.slice(0, 5);
  return films
    .filter(f => f.tmdbId && getDisplayNote(f) !== null && getDisplayNote(f) >= 4)
    .sort((a, b) => getDisplayNote(b) - getDisplayNote(a))
    .slice(0, 5);
}

// Une rangée d'affiches nues qui défile de côté, « + À voir » sous chacune
// (audit général du 16/10, I3 piste A) : elles ressemblent à la liste juste
// au-dessus. L'affiche ouvre la fiche du film.
function suggestionItemHtml(r){
  const year = r.release_date ? r.release_date.slice(0, 4) : null;
  const poster = r.poster_path ? TMDB_IMG_BASE + r.poster_path : null;
  const label = `${r.title}${year ? ` (${year})` : ''}`;
  return `
    <div class="wls-item">
      <button class="wls-poster" type="button" data-action="open-film" data-id="${r.id}" title="${escapeHtml(label)}" aria-label="${t('Voir la fiche de {title}', { title: escapeHtml(label) })}">
        ${poster
          ? `<img src="${escapeHtml(poster)}" alt="" loading="lazy" decoding="async">`
          : `<span class="film-poster-placeholder">${FILM_PLACEHOLDER_SVG}</span>`}
      </button>
      <button class="wls-add" data-action="add-watchlist" data-id="${r.id}" type="button" aria-label="${t('Ajouter {title} à À voir', { title: escapeHtml(label) })}">${t('+ À voir')}</button>
    </div>
  `;
}

function renderSuggestionsList(){
  const list = document.getElementById('suggestionsList');
  list.innerHTML = suggestedFilms.map(suggestionItemHtml).join('');
  list.querySelectorAll('[data-action="add-watchlist"]').forEach(btn => {
    btn.addEventListener('click', withSubmitGuard(btn, () => addSuggestionToWatchlist(Number(btn.dataset.id))));
  });
  const navList = suggestedFilms.map(r => ({ tmdbId: r.id, title: r.title }));
  list.querySelectorAll('[data-action="open-film"]').forEach(btn => {
    btn.addEventListener('click', () => goToFilmDetail(Number(btn.dataset.id), navList));
  });
}

async function loadSuggestions(){
  const section = document.getElementById('suggestionsSection');
  const seeds = pickSuggestionSeeds();
  if(seeds.length === 0){ section.style.display = 'none'; return; }

  // watchlist n'est chargée qu'en ouvrant #/watchlist (voir js/watchlist.js) —
  // pas garantie disponible ici, même principe que loadUpcoming() (js/upcoming.js).
  if(watchlist.length === 0) await loadWatchlist();

  const known = new Set([
    ...films.filter(f => f.tmdbId).map(f => f.tmdbId),
    ...watchlist.filter(w => w.tmdbId).map(w => w.tmdbId)
  ]);

  const perSeedResults = await Promise.all(seeds.map(async seed => {
    try{
      const url = `https://api.themoviedb.org/3/movie/${seed.tmdbId}/recommendations?language=${tmdbLang()}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${TMDB_API_KEY}`, Accept: 'application/json' } });
      if(!res.ok) return [];
      const data = await res.json();
      return data.results || [];
    }catch(e){
      console.error(e);
      return [];
    }
  }));

  // Un même film recommandé par plusieurs graines = signal plus fort,
  // remonte en premier — vote_average TMDB en départage.
  const scoreById = {};
  const infoById = {};
  perSeedResults.flat().forEach(r => {
    if(known.has(r.id)) return; // déjà noté ou déjà dans la watchlist
    scoreById[r.id] = (scoreById[r.id] || 0) + 1;
    if(!infoById[r.id]) infoById[r.id] = r;
  });

  suggestedFilms = Object.keys(scoreById)
    .map(id => ({ id: Number(id), score: scoreById[id] }))
    .sort((a, b) => b.score - a.score || (infoById[b.id].vote_average || 0) - (infoById[a.id].vote_average || 0))
    .slice(0, 10)
    .map(x => infoById[x.id]);

  if(suggestedFilms.length === 0){ section.style.display = 'none'; return; }
  section.style.display = '';
  renderSuggestionsList();
}

async function addSuggestionToWatchlist(tmdbId){
  const r = suggestedFilms.find(x => x.id === tmdbId);
  if(!r) return;
  const item = await addTmdbMovieToWatchlist(r); // js/watchlist.js
  if(!item) return;
  suggestedFilms = suggestedFilms.filter(x => x.id !== tmdbId);
  if(suggestedFilms.length === 0) document.getElementById('suggestionsSection').style.display = 'none';
  else renderSuggestionsList();
  showToast(t('Ajouté à À voir'));
}
