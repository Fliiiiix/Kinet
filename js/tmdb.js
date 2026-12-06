// --- Recherche TMDB (affiche, résumé, année) ---
// Docs : https://developer.themoviedb.org/reference/search-movie
// Le champ "Titre du film" fait office de recherche : on interroge TMDB en
// direct pendant la frappe (debounce), pas besoin d'un champ ni d'un bouton
// séparés. Choisir un résultat renseigne aussi le titre. Résultat choisi
// stocké dans tmdbSelected, lu par handleSave() (js/app.js) à l'enregistrement.

let tmdbSelected = null; // { tmdb_id, poster_url, overview, release_year, title, original_title, genre_ids }
let tmdbSearchTimer = null;

// Score de pertinence d'un résultat TMDB déjà normalisé (forme
// {title, original_title, popularity, ...} ci-dessous) par rapport à une
// recherche. Partagé entre l'affichage des résultats juste en dessous ET
// bestTmdbCandidate() (js/importExternal.js, désambiguïsation à l'import)
// plutôt que deux logiques de pertinence différentes pour le même problème.
// Un titre EXACTEMENT identique (FR ou VO) l'emporte toujours sur tout le
// reste ; sinon la popularité TMDB départage, nécessaire car le classement
// "pertinence texte" brut de TMDB peut reléguer un film très populaire loin
// derrière des résultats obscurs qui ne partagent qu'un mot avec la requête
// (retour utilisateur, bug réel constaté : chercher "City of God" ne
// remontait pas "La Cité de Dieu"/"Cidade de Deus" dans les 6 premiers
// résultats affichés, TMDB renvoyant d'abord une poignée de résultats sans
// rapport dont le titre contient littéralement "city of god"/"city... god").
function tmdbRelevanceScore(r, queryNorm){
  const exactMatch = normalizeSearch(r.title || '') === queryNorm || normalizeSearch(r.original_title || '') === queryNorm;
  return (exactMatch ? 1e6 : 0) + (r.popularity || 0);
}

// Point d'entrée générique films/séries — /search/movie et /search/tv ne
// renvoient pas les mêmes noms de champs (title/release_date côté films,
// name/first_air_date côté séries) : on normalise ici une bonne fois vers
// la même forme déjà utilisée partout dans l'app plutôt que de dupliquer
// le mapping à chaque site d'appel. searchTmdb(query) (films, ci-dessous)
// et searchTmdbTv(query) (js/series.js) ne sont que des raccourcis dessus.
async function searchTmdbGeneric(query, mediaType){
  // Sans réseau : le catalogue gardé sur l'appareil, voir js/offlinePrep.js.
  if(isOfflineMode) return searchOfflineCatalogue(query, mediaType);
  const url = `https://api.themoviedb.org/3/search/${mediaType}?language=${tmdbLang()}&query=${encodeURIComponent(query)}`;
  let res;
  try{
    res = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${TMDB_API_KEY}`,
        'Accept': 'application/json'
      }
    });
  }catch(e){
    return searchOfflineCatalogue(query, mediaType);
  }
  if(!res.ok){
    throw new Error(res.status === 401 ? t('Clé TMDB invalide ou non configurée (voir js/tmdbConfig.js)') : t('Erreur TMDB ({status})', { status: res.status }));
  }
  const data = await res.json();
  const mapped = (data.results || []).map(r => {
    const title = mediaType === 'tv' ? r.name : r.title;
    const originalTitle = mediaType === 'tv' ? r.original_name : r.original_title;
    const dateStr = mediaType === 'tv' ? r.first_air_date : r.release_date;
    return {
      id: r.id,
      title,
      original_title: originalTitle && originalTitle !== title ? originalTitle : null,
      release_date: dateStr || null,
      release_year: dateStr ? parseInt(dateStr.slice(0, 4), 10) : null,
      poster_path: r.poster_path || null,
      overview: r.overview || null,
      // Ids bruts TMDB (voir GENRE_MAP, js/data.js) — /search/movie les
      // renvoie déjà, aucun appel supplémentaire nécessaire. Non pertinent
      // côté séries (taxonomie TMDB différente, jamais utilisé pour elles).
      genre_ids: r.genre_ids || [],
      // Popularité TMDB brute, voir tmdbRelevanceScore() ci-dessus.
      popularity: typeof r.popularity === 'number' ? r.popularity : 0
    };
  });
  // Reclassé par pertinence (voir tmdbRelevanceScore()) AVANT de couper à 6.
  // Sur l'ordre brut de TMDB, le vrai film pouvait rester invisible, coupé
  // au-delà des 6 affichés. On garde le classement de TMDB comme
  // ensemble de candidats plausibles (aucun résultat de plus n'est ajouté),
  // seul l'ORDRE change, vers celui déjà utilisé pour l'import.
  const queryNorm = normalizeSearch(query);
  mapped.sort((a, b) => tmdbRelevanceScore(b, queryNorm) - tmdbRelevanceScore(a, queryNorm));
  return mapped.slice(0, 6);
}

async function searchTmdb(query){
  return searchTmdbGeneric(query, 'movie');
}

// Wrapper symétrique à searchTmdb(), pour les séries (js/series.js).
async function searchTmdbTv(query){
  return searchTmdbGeneric(query, 'tv');
}

// Détail d'un film — résumé complet + genres, pour la fiche film (v2.1,
// js/filmDetail.js). Un film cliqué chez un ami/dans le Top n'est pas
// forcément dans notre propre catalogue/watchlist : toujours rappelé en
// direct plutôt que de dépendre d'une donnée déjà en mémoire.
// https://developer.themoviedb.org/reference/movie-details
async function fetchMovieDetails(tmdbId){
  const url = `https://api.themoviedb.org/3/movie/${tmdbId}?language=${tmdbLang()}`;
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
  });
  if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
  return res.json();
}

// --- L'essentiel d'un film, gardé sur l'appareil (28/10) --- Durée, genres,
// note TMDB et réalisateurs en un seul appel (append_to_response=credits),
// gardés 30 jours : ça ne change presque jamais. Partagé par les critères de
// Surprends-moi (js/watchlist.js), la note prévue (js/filmDetail.js) et l'ADN
// ciné (js/stats.js).
const FILM_FACTS_KEY = 'kinetFilmFacts';
const FILM_FACTS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
let filmFactsCache = null;
let filmFactsSaveTimer = null;

function filmFactsMap(){
  if(filmFactsCache) return filmFactsCache;
  filmFactsCache = {};
  try{
    const raw = typeof localStorage !== 'undefined' && localStorage.getItem(FILM_FACTS_KEY);
    if(raw) filmFactsCache = JSON.parse(raw) || {};
  }catch(e){ filmFactsCache = {}; }
  return filmFactsCache;
}

function saveFilmFacts(){
  clearTimeout(filmFactsSaveTimer);
  filmFactsSaveTimer = setTimeout(() => {
    try{
      const now = Date.now();
      const map = filmFactsMap();
      Object.keys(map).forEach(k => { if(now - map[k].t > FILM_FACTS_TTL_MS) delete map[k]; });
      localStorage.setItem(FILM_FACTS_KEY, JSON.stringify(map));
    }catch(e){ /* stockage plein ou bloqué : la mémoire suffit */ }
  }, 500);
}

function filmFactsFromDetails(d){
  const crew = (d.credits && d.credits.crew) || [];
  return {
    runtime: d.runtime || null,
    genres: (d.genres || []).map(g => g.id),
    vote: typeof d.vote_average === 'number' ? d.vote_average : null,
    votes: d.vote_count || 0,
    year: d.release_date ? parseInt(d.release_date.slice(0, 4), 10) : null,
    directors: crew.filter(c => c.job === 'Director').map(c => ({ id: c.id, name: c.name })),
  };
}

// Déjà connu sur l'appareil : sans attendre. null si inconnu.
function cachedFilmFacts(tmdbId){
  const hit = filmFactsMap()[tmdbId];
  return hit && Date.now() - hit.t < FILM_FACTS_TTL_MS ? hit.v : null;
}

async function fetchFilmFacts(tmdbId){
  const known = cachedFilmFacts(tmdbId);
  if(known) return known;
  for(let attempt = 0; ; attempt++){
    const res = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?language=${tmdbLang()}&append_to_response=credits`, {
      headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
    });
    if(res.status === 429 && attempt < 3){
      await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1)));
      continue;
    }
    if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
    const v = filmFactsFromDetails(await res.json());
    filmFactsMap()[tmdbId] = { t: Date.now(), v };
    saveFilmFacts();
    return v;
  }
}

// Plusieurs films, six requêtes à la fois au plus (même limite que les
// plateformes d'À voir, audit C2). onProgress(fait, total) facultatif.
async function fetchFilmFactsMany(tmdbIds, onProgress){
  const ids = Array.from(new Set(tmdbIds.filter(Boolean)));
  const out = {};
  const queue = ids.filter(id => { const c = cachedFilmFacts(id); if(c){ out[id] = c; return false; } return true; });
  let done = ids.length - queue.length;
  if(onProgress) onProgress(done, ids.length);
  const worker = async () => {
    while(queue.length){
      const id = queue.shift();
      try{ out[id] = await fetchFilmFacts(id); }catch(e){ console.error(e); }
      done++;
      if(onProgress) onProgress(done, ids.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, worker));
  return out;
}

// « 1 h 56 »
function formatRuntime(min){
  if(!min) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h${m ? ' ' + String(m).padStart(2, '0') : ''}` : `${m} min`;
}

// Films similaires (retour utilisateur, étude comparative
// Letterboxd/Goodreads — "Readers also enjoyed") — voir
// renderFilmDetailSimilar(), js/filmDetail.js. /recommendations plutôt que
// /similar (legacy côté TMDB, basé sur mots-clés/genres bruts) : résultats
// généralement mieux curés d'après la doc TMDB.
// https://developer.themoviedb.org/reference/movie-recommendations
async function fetchSimilarMovies(tmdbId){
  const url = `https://api.themoviedb.org/3/movie/${tmdbId}/recommendations?language=${tmdbLang()}`;
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
  });
  if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
  const data = await res.json();
  return (data.results || []).slice(0, 12).map(r => ({
    id: r.id,
    title: r.title,
    poster_path: r.poster_path || null,
    release_year: r.release_date ? parseInt(r.release_date.slice(0, 4), 10) : null,
  }));
}

// Détail d'une série — statut TMDB, saisons, prochain/dernier épisode.
// Jamais stocké tel quel côté Supabase au-delà de l'instantané pris à
// l'ajout (voir js/series.js) : toujours rappelé en direct pour rester à
// jour sur une série encore en diffusion.
// https://developer.themoviedb.org/reference/tv-series-details
async function fetchTvDetails(tmdbId){
  const url = `https://api.themoviedb.org/3/tv/${tmdbId}?language=${tmdbLang()}`;
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
  });
  if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
  return res.json();
}

// Épisodes d'une saison précise — appelé seulement à l'expansion de cette
// saison dans l'UI (js/series.js), jamais pour toutes les saisons d'un
// coup : une série avec beaucoup de saisons ne doit pas déclencher une
// rafale d'appels réseau à l'ouverture du détail.
// https://developer.themoviedb.org/reference/tv-season-details
async function fetchTvSeason(tmdbId, seasonNumber){
  const url = `https://api.themoviedb.org/3/tv/${tmdbId}/season/${seasonNumber}?language=${tmdbLang()}`;
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
  });
  if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
  return res.json();
}

// Bande-annonce (films ET séries, bouton "Bande-annonce" des fiches détail,
// voir updateTrailerBtn(), js/filmDetail.js et js/series.js). Même forme de
// réponse des deux côtés chez TMDB (contrairement à /details, très
// différent) — un seul helper avec mediaType, même principe que
// fetchWatchProviders() juste en dessous. Sans language=fr-FR
// (contrairement aux autres appels de ce fichier) : TMDB référence
// beaucoup moins de vidéos en français, une bande-annonce VO reste
// préférable à aucun bouton.
// https://developer.themoviedb.org/reference/movie-videos
// https://developer.themoviedb.org/reference/tv-series-videos
async function fetchVideos(tmdbId, mediaType){
  const url = `https://api.themoviedb.org/3/${mediaType}/${tmdbId}/videos`;
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
  });
  if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
  const data = await res.json();
  return data.results || [];
}

// Trouve la meilleure vidéo YouTube dispo (vraie bande-annonce en priorité,
// n'importe quelle vidéo YouTube sinon) — factorisé ici plutôt que dupliqué
// dans updateTrailerBtn()/updateSeriesTrailerBtn().
function pickTrailerVideo(videos){
  return videos.find(v => v.site === 'YouTube' && v.type === 'Trailer') || videos.find(v => v.site === 'YouTube') || null;
}

// --- Où regarder (films ET séries, retour utilisateur) ---
// Données JustWatch via TMDB, une seule région (FR) : l'app n'a pas de
// sélecteur de pays, ni de raison d'en avoir un pour un usage perso en
// France. https://developer.themoviedb.org/reference/movie-watch-providers
// (même endpoint côté /tv). Un catalogue change de plateforme sans
// prévenir : jamais stocké en base, seulement gardé quelques heures en cache.
// Audit C2 : la page À voir en demande plus de 200 d'un coup. Les réponses
// sont gardées WATCH_PROVIDERS_TTL_MS (mémoire + localStorage, pour ne pas
// tout redemander à chaque visite), et un 429 (« trop de requêtes ») est
// réessayé après le délai indiqué par TMDB plutôt que compté comme un échec.
const WATCH_PROVIDERS_TTL_MS = 12 * 60 * 60 * 1000;
// Réponse plus ancienne que 12 h : gardée 7 jours pour servir tout de suite
// (peekWatchProviders()), le temps d'être revérifiée derrière (retour de
// Flix du 03/12 : « Vérification des plateformes » beaucoup trop longue).
const WATCH_PROVIDERS_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const WATCH_PROVIDERS_STORE_KEY = 'kinetWatchProviders';
let watchProvidersCache = null;

// --- Pays des plateformes (retour de Flix, 27/10) --- En Afrique du Sud,
// « Once Upon a Time… in Hollywood » était annoncé sur Prime Video (vrai en
// France, abonnement) alors que Prime ne le proposait qu'en location : les
// catalogues dépendent du pays où l'on regarde. France par défaut, réglable
// dans Paramètres, gardé sur cet appareil (même principe que le thème). Les
// codes sont ceux que TMDB connaît (/watch/providers/regions, 139 pays).
const WATCH_REGION_KEY = 'kinetWatchRegion';
const DEFAULT_WATCH_REGION = 'FR';
const WATCH_REGIONS = 'AD AE AG AL AO AR AT AU AZ BA BB BE BF BG BH BM BO BR BS BY BZ CA CD CH CI CL CM CO CR CU CV CY CZ DE DK DO DZ EC EE EG ES FI FJ FR GB GF GH GI GP GQ GR GT GY HK HN HR HU ID IE IL IN IQ IS IT JM JO JP KE KR KW LB LC LI LT LU LV LY MA MC MD ME MG MK ML MT MU MW MX MY MZ NE NG NI NL NO NZ OM PA PE PF PG PH PK PL PS PT PY QA RO RS RU SA SC SE SG SI SK SM SN SV TC TD TH TN TR TT TW TZ UA UG US UY VA VE XK YE ZA ZM ZW'.split(' '); // i18n-ignore : codes pays

function getWatchRegion(){
  try{
    const v = typeof localStorage !== 'undefined' && localStorage.getItem(WATCH_REGION_KEY);
    return v && WATCH_REGIONS.includes(v) ? v : DEFAULT_WATCH_REGION;
  }catch(e){
    return DEFAULT_WATCH_REGION;
  }
}

function setWatchRegion(code){
  try{
    if(code === DEFAULT_WATCH_REGION || !WATCH_REGIONS.includes(code)) localStorage.removeItem(WATCH_REGION_KEY);
    else localStorage.setItem(WATCH_REGION_KEY, code);
  }catch(e){}
}

function watchRegionName(code){
  try{ return new Intl.DisplayNames([getLang()], { type: 'region' }).of(code) || code; }catch(e){ return code; }
}

// « en France » partout comme avant ; ailleurs, le pays entre parenthèses
// (au, aux, en : la bonne préposition dépend du pays).
function watchRegionPhrase(){
  const code = getWatchRegion();
  return code === 'FR' ? t('en France') : t('dans ce pays ({name})', { name: watchRegionName(code) });
}

// Le seul rappel du pays hors Paramètres, et seulement hors de France : le
// petit lien « Données JustWatch » sous « Où regarder ».
function watchProvidersCreditLabel(){
  const code = getWatchRegion();
  return code === 'FR' ? t('Données JustWatch') : t('Données JustWatch · {name}', { name: watchRegionName(code) });
}

function watchProvidersCacheMap(){
  if(watchProvidersCache) return watchProvidersCache;
  watchProvidersCache = {};
  try{
    const raw = typeof localStorage !== 'undefined' && localStorage.getItem(WATCH_PROVIDERS_STORE_KEY);
    if(raw) watchProvidersCache = JSON.parse(raw) || {};
  }catch(e){ watchProvidersCache = {}; }
  return watchProvidersCache;
}

// Écriture regroupée : un lot de 200 réponses ne réécrit le stockage qu'une fois.
let watchProvidersSaveTimer = null;
function saveWatchProvidersCache(){
  clearTimeout(watchProvidersSaveTimer);
  watchProvidersSaveTimer = setTimeout(writeWatchProvidersCache, 500);
}

function writeWatchProvidersCache(){
  try{
    if(typeof localStorage === 'undefined') return;
    const now = Date.now();
    const cache = watchProvidersCacheMap();
    Object.keys(cache).forEach(k => { if(now - cache[k].t > WATCH_PROVIDERS_KEEP_MS) delete cache[k]; });
    localStorage.setItem(WATCH_PROVIDERS_STORE_KEY, JSON.stringify(cache));
  }catch(e){ /* stockage plein ou bloqué : le cache mémoire suffit */ }
}

// Ce que l'appareil sait déjà, sans réseau : { value, fresh } ou null.
// fresh = moins de 12 h ; sinon à revérifier par fetchWatchProviders().
function peekWatchProviders(tmdbId, mediaType){
  const cached = watchProvidersCacheMap()[`${getWatchRegion()}:${mediaType}:${tmdbId}`];
  if(!cached || Date.now() - cached.t > WATCH_PROVIDERS_KEEP_MS) return null;
  return { value: cached.v, fresh: Date.now() - cached.t < WATCH_PROVIDERS_TTL_MS };
}

async function fetchWatchProviders(tmdbId, mediaType){
  const region = getWatchRegion();
  const key = `${region}:${mediaType}:${tmdbId}`;
  const cached = watchProvidersCacheMap()[key];
  if(cached && Date.now() - cached.t < WATCH_PROVIDERS_TTL_MS) return cached.v;

  const url = `https://api.themoviedb.org/3/${mediaType}/${tmdbId}/watch/providers`;
  for(let attempt = 0; ; attempt++){
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
    });
    if(res.status === 429 && attempt < 3){
      const retryAfter = parseFloat(res.headers && res.headers.get && res.headers.get('Retry-After'));
      const waitMs = Number.isFinite(retryAfter) ? retryAfter * 1000 : 800 * (attempt + 1);
      await new Promise(resolve => setTimeout(resolve, waitMs));
      continue;
    }
    if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
    const data = await res.json();
    const value = (data.results && data.results[region]) || null;
    watchProvidersCacheMap()[key] = { t: Date.now(), v: value };
    saveWatchProvidersCache();
    return value;
  }
}

// Un même service apparaît parfois dans plusieurs catégories à la fois
// (ex. Apple TV en location ET en achat), dédupliqué par provider_id,
// jamais montré deux fois dans la même ligne.
function watchProviderChipsHtml(items){
  const seen = new Set();
  return items
    .filter(p => {
      if(seen.has(p.provider_id)) return false;
      seen.add(p.provider_id);
      return true;
    })
    .map(p => `
      <span class="watch-provider-chip" title="${escapeHtml(p.provider_name)}">
        <img src="${escapeHtml(WATCH_PROVIDER_IMG_BASE + p.logo_path)}" alt="${escapeHtml(p.provider_name)}" loading="lazy">
      </span>
    `)
    .join('');
}

// providers : le résultat FR déjà extrait par fetchWatchProviders() (ou
// null, film/série sans donnée pour la France ce jour-là). "Inclus avec"
// (flatrate, un abonnement déjà payé) mis en avant avant "Location/Achat" :
// c'est la question que tout le monde se pose en premier. providers.link
// (une page TMDB, pas un lien direct vers un service précis : l'API n'en
// fournit pas) sert d'échappatoire si aucune des plateformes listées ne
// convient. Attribution JustWatch toujours affichée à côté : imposée par
// TMDB pour l'usage de cet endpoint précis (contrairement au reste de
// l'app, où les données viennent directement de TMDB).
function renderWatchProvidersHtml(providers){
  if(!providers || (!providers.flatrate && !providers.rent && !providers.buy)){
    return `<div class="tmdb-empty">${t("Pas d'info de disponibilité {where} pour l'instant.", { where: escapeHtml(watchRegionPhrase()) })}</div>`;
  }
  const flatrateHtml = providers.flatrate ? `
    <div class="watch-provider-row">
      <span class="watch-provider-row-label">${t('Inclus avec')}</span>
      <div class="watch-provider-chips">${watchProviderChipsHtml(providers.flatrate)}</div>
    </div>` : '';
  const buyRent = [...(providers.rent || []), ...(providers.buy || [])];
  const buyRentHtml = buyRent.length ? `
    <div class="watch-provider-row">
      <span class="watch-provider-row-label">${t('Location/Achat')}</span>
      <div class="watch-provider-chips">${watchProviderChipsHtml(buyRent)}</div>
    </div>` : '';
  return `
    <div class="watch-providers">
      ${flatrateHtml}
      ${buyRentHtml}
      <a href="${escapeHtml(providers.link)}" target="_blank" rel="noopener" class="watch-provider-justwatch">${escapeHtml(watchProvidersCreditLabel())}</a>
    </div>
  `;
}

// --- Photo de plateau en tête de fiche film/série (retour utilisateur),
// voir .detail-backdrop (css/style.css). backdropPath : details.backdrop_path
// brut de TMDB (déjà dans l'objet que fetchMovieDetails()/fetchTvDetails()
// renvoie, simplement jamais lu jusqu'ici) — null pour un titre qui n'en a
// pas, pas systématique. containerId/imgId : les deux fiches (film et
// série) partagent .detail-backdrop mais pas leurs id, un seul helper leur
// suffit en le paramétrant plutôt que dupliquer la même logique deux fois.
// Cadrage automatique des banderoles (retour utilisateur : "tu prends le
// centre... pour plein de films ça n'a pas de sens, ce n'est pas le bon
// endroit où zoomer"). PAS un modèle entraîné : aucune donnée annotée ni
// infrastructure d'entraînement pour ça dans un projet perso — une détection
// classique du contenu "intéressant" d'une image (plus un endroit a de
// détail/contraste — visages, objets, texte —, plus il a de chances d'être
// ce qu'on veut montrer, contrairement à un ciel ou un mur uni). Seule la
// position VERTICALE compte (object-position Y) : le bandeau est toujours
// bien plus large que haut, donc object-fit:cover recadre en hauteur,
// jamais en largeur, quelle que soit l'image (les backdrops TMDB sont
// systématiquement ~16:9).
//
// Calculé une fois par image puis mis en cache par URL : revisiter la même
// fiche ne relance pas l'analyse.
const backdropFocusCache = new Map(); // url -> pourcentage vertical (0-100)

// Énergie par ligne à partir des niveaux de gris (largeur x hauteur) : écart
// avec le pixel suivant (horizontal) et celui du dessous (vertical) — un
// gradient simple, suffisant pour repérer le détail sans un vrai Sobel.
// Fonction pure (aucun DOM), testée telle quelle — voir tests/.
function energieParLigneDepuisGris(gris, largeur, hauteur){
  const energie = new Float32Array(hauteur);
  for(let y = 0; y < hauteur; y++){
    let somme = 0;
    for(let x = 0; x < largeur; x++){
      const i = y * largeur + x;
      if(x < largeur - 1) somme += Math.abs(gris[i] - gris[i + 1]);
      if(y < hauteur - 1) somme += Math.abs(gris[i] - gris[i + largeur]);
    }
    energie[y] = somme;
  }
  return energie;
}

// Centre de gravité du détail (énergie par ligne) ramené en pourcentage
// vertical — repli à 50 % (centre, comportement d'avant) si l'image est
// trop plate pour en tirer quoi que ce soit. Resserré entre 15 et 85 % :
// une anomalie d'analyse ne doit jamais donner un cadrage pire qu'avant (un
// bord franc), juste un résultat neutre. Fonction pure, testée telle quelle.
function pourcentageFocusDepuisEnergie(energieParLigne){
  let sommeEnergie = 0, sommePonderee = 0;
  for(let y = 0; y < energieParLigne.length; y++){
    sommeEnergie += energieParLigne[y];
    sommePonderee += energieParLigne[y] * y;
  }
  if(sommeEnergie <= 1) return 50;
  const fraction = sommePonderee / sommeEnergie / energieParLigne.length;
  return Math.round(Math.min(0.85, Math.max(0.15, fraction)) * 100);
}

// Vrai comportement du CDN TMDB, vérifié en conditions réelles (pas en
// théorie) : une URL déjà visitée NORMALEMENT (sans CORS) N'IMPORTE QUAND
// AVANT AUJOURD'HUI (le navigateur garde ce cache des semaines) renvoie une
// erreur 503 à une requête CORS vers cette MÊME url exacte, systématiquement
// — rien à voir avec l'ordre des requêtes DANS cette page (un essai
// précédent partait de cette hypothèse, insuffisante : elle ne peut rien
// contre un cache déjà là depuis une visite plus ancienne). Un simple
// suffixe sur l'URL de l'image d'ANALYSE (jamais sur celle affichée)
// suffit à toujours l'éviter : vérifié plusieurs fois de suite, y compris
// sur une URL qui échouait systématiquement sans lui.
const SUFFIXE_ANALYSE = '_analyse=1';

// Fonction pure (testée telle quelle) : ajoute le suffixe au bon endroit,
// qu'il y ait déjà des paramètres dans l'URL ou non.
function urlAnalyseBackdrop(url){
  return url + (url.includes('?') ? '&' : '?') + SUFFIXE_ANALYSE;
}

function applySmartBackdropFocus(imgEl, url){
  const jeton = (imgEl.dataset.backdropJeton = String(Date.now()) + Math.random());
  const analyse = new Image();
  analyse.crossOrigin = 'anonymous';
  analyse.onload = () => {
    // imgEl peut déjà montrer une AUTRE image si on a changé de fiche
    // pendant l'analyse : on ne touche sa position que si c'est toujours
    // la bonne.
    if(imgEl.dataset.backdropJeton !== jeton) return;
    try{
      // Sous-échantillonné à 120px de large : largement assez pour
      // repérer où est le détail, et instantané à analyser.
      const LARGEUR = 120;
      const hauteur = Math.max(1, Math.round(LARGEUR * (analyse.naturalHeight / analyse.naturalWidth)));
      const canvas = document.createElement('canvas');
      canvas.width = LARGEUR; canvas.height = hauteur;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(analyse, 0, 0, LARGEUR, hauteur);
      const { data } = ctx.getImageData(0, 0, LARGEUR, hauteur);
      const gris = new Float32Array(LARGEUR * hauteur);
      for(let i = 0; i < gris.length; i++){
        const o = i * 4;
        gris[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      }
      const pourcentage = pourcentageFocusDepuisEnergie(energieParLigneDepuisGris(gris, LARGEUR, hauteur));
      backdropFocusCache.set(url, pourcentage);
      imgEl.style.objectPosition = `center ${pourcentage}%`;
    }catch(e){
      // Jamais bloquant : le centre reste — la bannière, elle, est déjà
      // affichée depuis longtemps à ce stade (voir renderDetailBackdrop()).
      console.error(e);
    }
  };
  analyse.onerror = () => {}; // silencieux : le centre reste, rien d'autre à faire
  analyse.src = urlAnalyseBackdrop(url);
}

function renderDetailBackdrop(containerId, imgId, backdropPath){
  const container = document.getElementById(containerId);
  if(!backdropPath){
    container.style.display = 'none';
    return;
  }
  const img = document.getElementById(imgId);
  const url = TMDB_BACKDROP_IMG_BASE + backdropPath;
  img.style.objectPosition = backdropFocusCache.has(url) ? `center ${backdropFocusCache.get(url)}%` : 'center 50%';
  img.src = url; // affichage normal et immédiat, jamais retardé par l'analyse
  container.style.display = '';
  if(!backdropFocusCache.has(url)) applySmartBackdropFocus(img, url);
}

function renderTmdbResults(results){
  const wrap = document.getElementById('tmdbResults');
  if(!results.length){
    wrap.innerHTML = `<div class="tmdb-empty">${t('Aucun résultat.')}</div>`;
    return;
  }
  wrap.innerHTML = '';
  results.forEach(r => {
    const year = r.release_date ? r.release_date.slice(0, 4) : '?';
    const poster = r.poster_path ? TMDB_IMG_BASE + r.poster_path : null;
    // Déjà dans ton catalogue (audit général du 16/10, B4) : on ouvre sa
    // note au lieu d'en créer une seconde.
    const existing = typeof films !== 'undefined' ? films.find(f => f.tmdbId === r.id && f.id !== editingId) : null;
    const existingNote = existing ? getDisplayNote(existing) : null;
    const item = document.createElement('div');
    item.className = 'tmdb-result' + (existing ? ' is-rated' : '');
    item.innerHTML = `
      ${poster ? `<img loading="lazy" decoding="async" src="${escapeHtml(poster)}" alt="">` : `<div class="tmdb-poster-placeholder">${FILM_PLACEHOLDER_SVG}</div>`}
      <div class="tmdb-result-info">
        <div class="tmdb-result-title">${escapeHtml(r.title)}</div>
        <div class="tmdb-result-year">${year}${existing ? ' · ' + (existingNote !== null ? t('déjà noté {note}', { note: existingNote.toFixed(1) }) : t('déjà noté')) : ''}</div>
      </div>
      ${existing ? `<span class="tmdb-result-action">${t('Ouvrir')}</span>` : ''}
    `;
    // mousedown (pas click) : se déclenche avant le blur du champ titre,
    // qui sinon referme les résultats avant que le clic soit pris en compte.
    item.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if(existing){ openModal(existing.id); return; }
      selectTmdbResult(r);
    });
    wrap.appendChild(item);
  });
}

function selectTmdbResult(r){
  tmdbSelected = {
    tmdb_id: r.id,
    poster_url: r.poster_path ? TMDB_IMG_BASE + r.poster_path : null,
    overview: r.overview || null,
    release_year: r.release_date ? parseInt(r.release_date.slice(0, 4), 10) : null,
    title: r.title,
    // Titre en langue d'origine (déjà renvoyé par /search/movie, pas d'appel
    // TMDB supplémentaire) — permet à la recherche du catalogue de matcher
    // le titre FR ou VO indifféremment, voir getSearchTerms() dans app.js.
    original_title: r.original_title && r.original_title !== r.title ? r.original_title : null,
    genre_ids: r.genre_ids || []
  };
  document.getElementById('titleInput').value = r.title;
  document.getElementById('tmdbResults').innerHTML = '';
  updateTmdbSelectedUI();
}

function clearTmdbSelection(){
  tmdbSelected = null;
  updateTmdbSelectedUI();
}

// L'affiche (colonne dédiée, voir .film-modal-poster-col dans index.html)
// est découplée de la boîte texte (titre + "Retirer la fiche TMDB") : la
// première reste TOUJOURS visible (une vraie affiche une fois choisie,
// sinon le repli neutre .film-poster-placeholder déjà utilisé partout
// ailleurs dans l'app), la seconde ne s'affiche qu'une fois une fiche
// choisie, comme avant.
function updateTmdbSelectedUI(){
  const box = document.getElementById('tmdbSelected');
  const img = document.getElementById('tmdbSelectedPoster');
  const placeholder = document.getElementById('filmModalPosterPlaceholder');
  const posterUrl = tmdbSelected ? tmdbSelected.poster_url : null;
  if(posterUrl){
    img.src = posterUrl;
    img.style.display = '';
    placeholder.style.display = 'none';
  }else{
    img.style.display = 'none';
    placeholder.style.display = '';
  }
  if(!tmdbSelected){
    box.style.display = 'none';
  }else{
    box.style.display = '';
    document.getElementById('tmdbSelectedTitle').textContent =
      tmdbSelected.title + (tmdbSelected.release_year ? ` (${tmdbSelected.release_year})` : '');
  }
  // Notation en pas à pas (js/notation.js) : un film choisi fait passer au
  // premier critère.
  if(typeof ntOnFilmChosen === 'function') ntOnFilmChosen();
}

async function handleTmdbSearch(query){
  const wrap = document.getElementById('tmdbResults');
  wrap.innerHTML = `<div class="tmdb-empty">${t('Recherche…')}</div>`;
  try{
    const results = await searchTmdb(query);
    renderTmdbResults(results);
  }catch(e){
    wrap.innerHTML = `<div class="tmdb-empty">${escapeHtml(e.message)}</div>`;
    console.error(e);
  }
}

document.getElementById('titleInput').addEventListener('input', () => {
  clearTimeout(tmdbSearchTimer);
  const query = document.getElementById('titleInput').value.trim();
  if(query.length < 2){
    document.getElementById('tmdbResults').innerHTML = '';
    return;
  }
  tmdbSearchTimer = setTimeout(() => handleTmdbSearch(query), 350);
});
document.getElementById('titleInput').addEventListener('blur', () => {
  // Léger délai pour laisser le mousedown sur un résultat s'exécuter avant
  // que la liste ne disparaisse.
  setTimeout(() => { document.getElementById('tmdbResults').innerHTML = ''; }, 150);
});
document.getElementById('tmdbClearBtn').addEventListener('click', clearTmdbSelection);
// Retour utilisateur : cliquer un film déjà noté ouvre direct cette modale
// (noter/modifier), sans accès à sa présentation (résumé, genre, note
// communautaire), pourtant déjà à un clic depuis la recherche ou le Top
// (goToFilmDetail(), js/router.js). Fonctionne aussi bien pour un film
// déjà dans le catalogue que pour une fiche TMDB tout juste choisie sur un
// nouveau film pas encore enregistré : les deux ont déjà un tmdb_id.
document.getElementById('tmdbViewFicheBtn').addEventListener('click', () => {
  if(!tmdbSelected) return;
  const tmdbId = tmdbSelected.tmdb_id;
  closeModal();
  goToFilmDetail(tmdbId);
});
