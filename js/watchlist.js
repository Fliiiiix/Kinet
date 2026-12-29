// --- Watchlist ("à voir") ---
// Liste séparée du catalogue noté (table `watchlist`, voir
// supabase/migrations/006). Ajout rapide : titre + fiche TMDB optionnelle +
// note libre, sans passer par la grille de critères. "Noter" transforme un
// item en film noté (ouvre le formulaire principal prérempli) et le retire
// de la watchlist une fois le film enregistré — voir handleSave() dans
// js/app.js, qui référence convertingFromWatchlistId.
//
// Écran à part entière (#/watchlist), pas une modal — voir js/router.js,
// même principe que Groupes (js/groups.js).

let watchlist = [];
let wlTmdbSelected = null; // { tmdb_id, poster_url, overview, release_year, title }
let convertingFromWatchlistId = null;
// Alerte "un ami a noté un film de ta watchlist" (retour utilisateur) —
// watchlistId -> [{ friendId, note }], voir get_watchlist_friend_ratings()
// (migrations/039), jointure fiable sur tmdb_id (jamais le titre).
let watchlistFriendRatings = {};
// Filtre "dispo sur ma plateforme" (retour utilisateur) — tmdbId -> liste
// de plateformes en ABONNEMENT (flatrate uniquement, voir
// loadWatchlistProviders() plus bas) ; absent tant que non vérifié, []
// explicitement vide si vérifié mais aucune plateforme FR. Jamais stocké en
// base ni mis en cache entre deux ouvertures de la page, même philosophie
// que "Où regarder" sur la fiche film (js/tmdb.js, js/filmDetail.js) : la
// disponibilité change sans prévenir.
let watchlistProviders = {};
// Vrai une fois le lot entier vérifié (loadWatchlistProviders()) : le tirage
// « Surprends-moi » sur une plateforme attend ce moment plutôt que de
// piocher dans une liste à moitié connue.
let watchlistProvidersReady = false;
// Films dont la vérification a échoué (réseau) : [] dans watchlistProviders,
// mais rien à en conclure pour « Arrivé sur tes abonnements ».
let watchlistProvidersFailed = new Set();

// Ajoute un film TMDB brut (résultat de /search, /upcoming, /similar...) à
// À voir et le place en tête de `watchlist`. Renvoie l'élément ajouté, ou
// null (hors ligne, erreur déjà signalée). Partagée par les suggestions
// (js/suggestions.js) et « Au cinéma » (js/upcoming.js).
async function addTmdbMovieToWatchlist(r){
  const payload = {
    title: r.title,
    note: null,
    added: Date.now(),
    tmdb_id: r.id,
    poster_url: r.poster_path ? TMDB_IMG_BASE + r.poster_path : null,
    overview: r.overview || null,
    release_year: r.release_date ? parseInt(r.release_date.slice(0, 4), 10) : null,
    release_date: r.release_date || null,
    original_title: r.original_title && r.original_title !== r.title ? r.original_title : null
  };
  const { data, error } = await supabaseClient.from('watchlist').insert(payload).select().single();
  if(error){
    showToast(t('Erreur, réessaie'));
    console.error(error);
    return null;
  }
  const item = {
    id: data.id, title: payload.title, note: null,
    tmdbId: payload.tmdb_id, posterUrl: payload.poster_url, overview: payload.overview,
    releaseYear: payload.release_year, releaseDate: payload.release_date,
    originalTitle: payload.original_title, added: data.added
  };
  watchlist.unshift(item);
  return item;
}

async function loadWatchlist(){
  const { data, error } = await supabaseClient
    .from('watchlist')
    .select('*')
    .order('added', { ascending: false });
  if(error){
    showToast(t("Erreur de chargement d'À voir"));
    console.error(error);
    watchlist = [];
    return;
  }
  watchlist = data.map(row => ({
    id: row.id,
    title: row.title,
    note: row.note || null,
    tmdbId: row.tmdb_id || null,
    posterUrl: row.poster_url || null,
    overview: row.overview || null,
    releaseYear: row.release_year || null,
    // Date de sortie complète (migrations/025), utilisée par la section
    // Prochaines sorties (js/upcoming.js) pour trier par proximité réelle
    // — null pour les entrées ajoutées avant cette colonne, ou sans fiche
    // TMDB : ignorées par cette section plutôt que de fausser le tri.
    releaseDate: row.release_date || null,
    originalTitle: row.original_title || null,
    added: row.added
  }));
  finishSeenPending();
}

// Alerte "un ami a noté un film de ta watchlist" (retour utilisateur) —
// null si aucun ami n'a noté ce tmdb_id (rien à afficher). Un seul ami :
// son prénom + sa note ; plusieurs : décompte + moyenne, pour ne pas
// allonger la ligne d'une liste de noms qui pourrait devenir longue.
function friendRatingsLabel(watchlistId){
  const ratings = watchlistFriendRatings[watchlistId];
  if(!ratings || ratings.length === 0) return null;
  if(ratings.length === 1){
    return t('{name} a mis {note}', { name: friendDisplayName(ratings[0].friendId), note: ratings[0].note.toFixed(1) });
  }
  const avg = ratings.reduce((a, r) => a + r.note, 0) / ratings.length;
  return t("{n} amis l'ont noté (moy. {avg})", { n: ratings.length, avg: avg.toFixed(1) });
}

// Filtre plateforme (retour utilisateur) — select masqué tant qu'il n'a pas
// d'options réelles (voir buildWatchlistProviderFilterOptions()), donc
// toujours "" (aucun filtre) à ce moment-là ; getElementById plutôt qu'une
// valeur passée en paramètre, même choix que genreFilter/yearFilter dans
// render() (js/app.js) pour rester la seule source de vérité. Extrait de
// renderWatchlist() pour être réutilisé par la roulette "Surprends-moi"
// (openSurprise() plus bas) : un tirage doit respecter le même filtre que
// la liste affichée, pas piocher dans toute la watchlist si on vient de la
// réduire à "dispo sur Netflix".
function getFilteredWatchlist(){
  const providerFilter = document.getElementById('wlProviderFilter').value;
  if(!providerFilter) return watchlist;
  const mine = getMyStreamingServices();
  return watchlist.filter(item => watchlistServices(item).some(s =>
    providerFilter === MY_SERVICES_FILTER ? mine.has(s.key) : s.key === providerFilter));
}

// --- Plateformes sur les affiches (draft du 15/10, option A validée) ---
// Une plateforme, un nom : TMDB liste aussi les variantes « with Ads »,
// « Premium » et les chaînes Amazon (« HBO Max Amazon Channel »), qui
// comptent ici pour le service lui-même (31 noms deviennent 22 sur un vrai
// À voir). Seul l'abonnement (flatrate) compte, comme le filtre.
const STREAMING_SERVICE_ALIASES = {
  'amazon prime video': 'Prime Video',
  'disney plus': 'Disney+',
  'paramount plus': 'Paramount+',
  'cine+ ocs': 'Ciné+ OCS' // i18n-ignore : nom de la plateforme
};
const WATCHLIST_LOGO_BASE = 'https://image.tmdb.org/t/p/w92';
const WATCHLIST_MAX_LOGOS = 2;
const MY_SERVICES_FILTER = '__mine';
const MY_SERVICES_KEY = 'kinetMyStreamingServices';

function streamingServiceBaseName(providerName){
  return String(providerName || '').trim()
    .replace(/\s+Amazon Channel$/i, '')
    .replace(/\s+(Standard\s+)?with Ads$/i, '')
    .replace(/\s+Premium$/i, '')
    .trim();
}

function streamingServiceName(providerName){
  const base = streamingServiceBaseName(providerName);
  return STREAMING_SERVICE_ALIASES[base.toLowerCase()] || base;
}

// Plateformes d'un film, une par service, dans l'ordre de TMDB
// (display_priority). Le logo est celui du service lui-même quand TMDB le
// donne, pas celui d'une variante (pub, chaîne Amazon).
function groupStreamingServices(flatrate){
  const byKey = new Map();
  (flatrate || []).forEach(p => {
    const name = streamingServiceName(p.provider_name);
    const key = name.toLowerCase();
    const isVariant = streamingServiceBaseName(p.provider_name) !== String(p.provider_name || '').trim();
    const priority = typeof p.display_priority === 'number' ? p.display_priority : 999;
    const prev = byKey.get(key);
    if(!prev){
      byKey.set(key, { key, name, logoPath: p.logo_path || null, priority, isVariant });
      return;
    }
    prev.priority = Math.min(prev.priority, priority);
    if(prev.isVariant && !isVariant && p.logo_path){
      prev.logoPath = p.logo_path;
      prev.isVariant = false;
    }
  });
  return Array.from(byKey.values()).sort((a, b) => a.priority - b.priority);
}

function watchlistServices(item){
  return groupStreamingServices(watchlistProviders[item.tmdbId]);
}

// « Mes abonnements » : les plateformes cochées une fois par l'utilisateur.
// Gardées sur cet appareil (même principe que grille ou liste, getViewMode(),
// js/ui.js). Vide = toutes les plateformes restent sur les affiches.
function getMyStreamingServices(){
  try{
    const parsed = JSON.parse(localStorage.getItem(MY_SERVICES_KEY) || '[]');
    return new Set(Array.isArray(parsed) ? parsed : []);
  }catch(e){
    return new Set();
  }
}

function toggleMyStreamingService(key){
  const mine = getMyStreamingServices();
  if(mine.has(key)) mine.delete(key); else mine.add(key);
  try{ localStorage.setItem(MY_SERVICES_KEY, JSON.stringify(Array.from(mine))); }catch(e){}
  saveMyStreamingServicesRemote(Array.from(mine));
  return mine;
}

// Les mêmes abonnements sur PC et téléphone (draft Profil du 15/10) : la
// table user_prefs (migration 062, lisible par son seul propriétaire) fait
// foi quand elle existe ; le localStorage reste la copie locale, et le seul
// endroit tant que la migration n'est pas lancée.
let myServicesRemoteReady = false;

async function saveMyStreamingServicesRemote(list){
  if(!myServicesRemoteReady || !currentUser) return;
  const { error } = await supabaseClient.from('user_prefs')
    .upsert({ user_id: currentUser.id, streaming_services: list, updated_at: new Date().toISOString() });
  if(error) console.error(error);
}

// Appelée après la connexion (js/auth.js), sans être attendue. Premier
// appareil après la migration : rien en base, on y range ce qui est déjà
// coché ici.
async function syncMyStreamingServices(){
  if(!currentUser) return;
  const { data, error } = await supabaseClient.from('user_prefs')
    .select('streaming_services').eq('user_id', currentUser.id).maybeSingle();
  if(error){ myServicesRemoteReady = false; return; } // migration 062 pas encore lancée
  myServicesRemoteReady = true;
  if(data && Array.isArray(data.streaming_services)){
    try{ localStorage.setItem(MY_SERVICES_KEY, JSON.stringify(data.streaming_services)); }catch(e){}
    if(typeof parseRoute === 'function' && parseRoute().name === 'watchlist') renderWatchlist();
    return;
  }
  const local = Array.from(getMyStreamingServices());
  if(local.length) saveMyStreamingServicesRemote(local);
}

// Depuis Paramètres → Mes abonnements : le panneau s'ouvre dès qu'À voir est
// affiché. Il attendait avant le filtre par plateforme, qui n'existe qu'avec
// des films disponibles quelque part : À voir vide, rien ne s'ouvrait jamais
// (retour d'une amie de Flix, 30/12).
function openMyServicesPanelWhenReady(){
  const started = Date.now();
  const tick = () => {
    const panel = document.getElementById('wlSubsPanel');
    if(panel && parseRoute().name === 'watchlist' && document.getElementById('watchlistPage').style.display !== 'none'){
      openMyServicesPanel();
      panel.scrollIntoView({ block: 'center', behavior: motionReduced() ? 'auto' : 'smooth' });
      return;
    }
    if(Date.now() - started < 8000) setTimeout(tick, 150);
  };
  setTimeout(tick, 150);
}

// Logos dans le coin bas de l'affiche : deux au plus, puis « +n ». Avec des
// abonnements cochés, seulement ceux-là.
function watchlistServicesHtml(item){
  const mine = getMyStreamingServices();
  const services = watchlistServices(item).filter(s => mine.size === 0 || mine.has(s.key));
  if(services.length === 0) return '';
  const names = services.map(s => s.name).join(', ');
  const extra = services.length - WATCHLIST_MAX_LOGOS;
  return `<div class="wl-services" role="img" aria-label="${t('Disponible sur {names}', { names: escapeHtml(names) })}" title="${escapeHtml(names)}">${
    services.slice(0, WATCHLIST_MAX_LOGOS).map(s => s.logoPath
      ? `<img src="${escapeHtml(WATCHLIST_LOGO_BASE + s.logoPath)}" alt="" loading="lazy">`
      : `<span class="wl-services-more">${escapeHtml(s.name.slice(0, 2))}</span>`).join('')
  }${extra > 0 ? `<span class="wl-services-more">+${extra}</span>` : ''}</div>`;
}

// Recherche d'À voir (retour de Flix du 07/12) : le champ #wlSearch filtre la
// liste pendant la frappe, sur le titre ou le titre d'origine, accents et
// casse ignorés comme au catalogue (normalizeSearch(), js/app.js). Seulement
// la liste affichée : « Surprends-moi » garde le filtre de plateforme seul.
function watchlistSearchQuery(){
  const input = document.getElementById('wlSearch');
  const raw = input && typeof input.value === 'string' ? input.value.trim() : '';
  return { raw, nq: raw ? normalizeSearch(raw) : '' };
}

function watchlistMatchesSearch(item, nq){
  if(!nq) return true;
  return normalizeSearch(item.title || '').includes(nq)
    || (!!item.originalTitle && normalizeSearch(item.originalTitle).includes(nq));
}

// « 4 films », ou « 2 sur 4 » quand la recherche ou la plateforme en cache.
function renderWatchlistCount(shownCount){
  const el = document.getElementById('wlCountLine');
  if(!el) return;
  el.textContent = !watchlist.length ? ''
    : shownCount < watchlist.length ? t('{shown} sur {total}', { shown: shownCount, total: watchlist.length })
    : tn(watchlist.length, '{n} film', '{n} films');
}

function renderWatchlist(){
  const list = document.getElementById('wlList');
  if(watchlist.length === 0){
    renderWatchlistCount(0);
    list.innerHTML = `<div class="empty-state">${t("Rien pour l'instant. Cherche un film ci-dessus pour l'ajouter.")}</div>`;
    return;
  }
  const { raw, nq } = watchlistSearchQuery();
  const filtered = getFilteredWatchlist().filter(item => watchlistMatchesSearch(item, nq));
  renderWatchlistCount(filtered.length);
  if(filtered.length === 0 && nq){
    list.innerHTML = `<div class="empty-state">${t("Rien dans À voir pour « {raw} ». Choisis le film dans les résultats pour l'ajouter.", { raw: escapeHtml(raw) })}</div>`;
    return;
  }
  if(filtered.length === 0){
    const onMine = document.getElementById('wlProviderFilter').value === MY_SERVICES_FILTER;
    list.innerHTML = `<div class="empty-state">${onMine ? t("Aucun film à voir n'est disponible sur tes abonnements pour l'instant.") : t("Aucun film à voir n'est disponible sur cette plateforme pour l'instant.")}</div>`;
    return;
  }
  list.innerHTML = '';
  const navList = filtered.filter(item => item.tmdbId).map(item => ({ tmdbId: item.tmdbId, title: item.title }));
  filtered.forEach(item => {
    const row = document.createElement('div');
    row.className = 'wl-row';
    const friendLabel = friendRatingsLabel(item.id);
    row.innerHTML = `
      ${item.posterUrl
        ? `<img class="film-poster" src="${escapeHtml(item.posterUrl)}" alt="" loading="lazy">`
        : `<div class="film-poster film-poster-placeholder">${FILM_PLACEHOLDER_SVG}</div>`}
      <div class="wl-main">
        <div class="wl-title">${escapeHtml(item.title)}${item.releaseYear ? ` <span class="wl-year">(${item.releaseYear})</span>` : ''}</div>
        ${item.note ? `<div class="wl-note">${escapeHtml(item.note)}</div>` : ''}
        ${friendLabel ? `<div class="wl-friend-rating">${escapeHtml(friendLabel)}</div>` : ''}
      </div>
      ${watchlistServicesHtml(item)}
      <div class="wl-actions">${rowMoreButtonHtml(t('Actions pour {title}', { title: item.title }))}</div>
    `;
    // Audit M6 : trois boutons sous chaque affiche (Rapide, Noter, Retirer)
    // remplacés par le menu « ⋯ » (openRowMenu(), js/ui.js) ; l'affiche,
    // elle, ouvre la fiche. « Note rapide » ouvre sa petite fenêtre
    // (openQuickRate()) au lieu d'un champ glissé sous l'affiche.
    const moreBtn = row.querySelector('.row-more-btn');
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openRowMenu(moreBtn, [
        { label: t("Je l'ai vu"), onSelect: () => handleMarkSeen(item) },
        { label: t('Note rapide'), onSelect: () => openQuickRate(item) },
        { label: t('Noter avec la grille'), onSelect: () => startRatingFromWatchlist(item) },
        { label: t("Retirer d'À voir"), danger: true, onSelect: () => handleRemoveFromWatchlist(item.id) }
      ], { title: item.title });
    });
    // Fiche film (retour utilisateur : "dans à voir je ne peux pas cliquer
    // sur le film pour arriver sur sa fiche de présentation comme dans le
    // top"). Même goToFilmDetail() que le Top films (js/top.js). Ignore
    // les clics dans .wl-actions (le menu « ⋯ ») : c'est déjà sa propre
    // action, jamais une navigation.
    if(item.tmdbId){
      row.classList.add('wl-row-clickable');
      makeRowClickable(row, (e) => {
        if(e.target.closest('.wl-actions')) return;
        goToFilmDetail(item.tmdbId, navList);
      });
    }
    list.appendChild(row);
  });
}

// Alerte "un ami a noté un film de ta watchlist" (retour utilisateur) —
// voir get_watchlist_friend_ratings() (migrations/039), jointure fiable
// sur tmdb_id.
async function loadWatchlistFriendRatings(){
  const { data, error } = await supabaseClient.rpc('get_watchlist_friend_ratings');
  if(error){ console.error(error); watchlistFriendRatings = {}; return; }
  watchlistFriendRatings = {};
  (data || []).forEach(row => {
    (watchlistFriendRatings[row.watchlist_id] = watchlistFriendRatings[row.watchlist_id] || [])
      .push({ friendId: row.friend_id, note: Number(row.note) });
  });
  const missing = [...new Set((data || []).map(r => r.friend_id))].filter(id => !friendProfiles[id]);
  if(missing.length > 0){
    const { data: profs, error: profErr } = await supabaseClient
      .from('profiles')
      .select('user_id, display_name, avatar_url')
      .in('user_id', missing);
    if(profErr) console.error(profErr);
    else profs.forEach(p => cacheProfile(p.user_id, p.display_name, p.avatar_url));
  }
}

// Filtre "dispo sur ma plateforme" (retour utilisateur : "trouver
// facilement les films de ma watchlist dispo sur Netflix") — une requête
// TMDB par film qui a une fiche (même endpoint que "Où regarder", voir
// fetchWatchProviders(), js/tmdb.js), en parallèle plutôt qu'en série : une
// watchlist de taille normale (quelques dizaines de titres) reste rapide,
// et un seul film qui échoue (réseau, titre sans donnée FR) n'empêche pas
// les autres de s'afficher. Résultat posé sur watchlistProviders avant même
// que tout le lot soit fini n'aurait pas de sens ici (contrairement à
// openWatchlist() plus bas qui, lui, affiche déjà la liste sans attendre) —
// le filtre lui-même n'a aucun intérêt tant qu'il ne connaît qu'une partie
// des films, on attend donc le lot entier avant de rendre la main.
// Audit C2 : une watchlist réelle compte plus de 200 films, tout lancer d'un
// coup faisait répondre TMDB « trop de requêtes » (429) en rafale. Au plus
// WATCHLIST_PROVIDERS_CONCURRENCY requêtes en vol ; fetchWatchProviders()
// réessaie après un 429 et garde ses réponses en cache (js/tmdb.js).
const WATCHLIST_PROVIDERS_CONCURRENCY = 6;

// Retour de Flix du 03/12 : « Vérification des plateformes » beaucoup trop
// longue. Ce que l'appareil sait déjà (même vieux de plus de 12 h, gardé 7
// jours, peekWatchProviders() dans js/tmdb.js) sert tout de suite ; seuls les
// films jamais vérifiés sont attendus. Les réponses anciennes sont
// revérifiées derrière, puis la page se met à jour
// (afterWatchlistProvidersUpdate()).
let watchlistProvidersProgress = { done: 0, total: 0 };
let watchlistProvidersGen = 0;

async function fetchWatchlistProvidersFor(items, gen){
  const queue = items.slice();
  const worker = async () => {
    while(queue.length > 0){
      const item = queue.shift();
      let value = [], failed = false;
      try{
        const providers = await fetchWatchProviders(item.tmdbId, 'movie');
        value = (providers && providers.flatrate) || [];
      }catch(e){
        console.error(e);
        failed = true;
      }
      if(gen !== watchlistProvidersGen) return; // liste rechargée entre-temps
      // Une revérification ratée garde l'ancienne réponse plutôt que [].
      if(failed && item.tmdbId in watchlistProviders) continue;
      watchlistProviders[item.tmdbId] = value;
      if(failed) watchlistProvidersFailed.add(item.tmdbId);
      else watchlistProvidersFailed.delete(item.tmdbId);
      if(!watchlistProvidersReady){
        watchlistProvidersProgress.done++;
        updateSurpriseWaitMessage();
      }
    }
  };
  const workers = Math.min(WATCHLIST_PROVIDERS_CONCURRENCY, queue.length);
  await Promise.all(Array.from({ length: workers }, worker));
}

async function loadWatchlistProviders(){
  const gen = ++watchlistProvidersGen;
  watchlistProviders = {};
  watchlistProvidersReady = false;
  watchlistProvidersFailed = new Set();
  const withTmdb = watchlist.filter(item => item.tmdbId);
  const missing = [], stale = [];
  withTmdb.forEach(item => {
    const hit = typeof peekWatchProviders === 'function' ? peekWatchProviders(item.tmdbId, 'movie') : null;
    if(!hit){ missing.push(item); return; }
    watchlistProviders[item.tmdbId] = (hit.value && hit.value.flatrate) || [];
    if(!hit.fresh) stale.push(item);
  });
  watchlistProvidersProgress = { done: withTmdb.length - missing.length, total: withTmdb.length };
  await fetchWatchlistProvidersFor(missing, gen);
  if(gen !== watchlistProvidersGen) return;
  watchlistProvidersReady = true;
  renderWatchlistReminder();
  if(stale.length > 0){
    fetchWatchlistProvidersFor(stale, gen).then(() => {
      if(gen === watchlistProvidersGen) afterWatchlistProvidersUpdate();
    });
  }
}

// Après une vérification (complète, ou revérification des anciennes réponses).
function afterWatchlistProvidersUpdate(){
  buildWatchlistProviderFilterOptions();
  renderWatchlistReminder();
  renderWatchlist();
  onSurpriseProvidersReady();
  renderWatchlistArrivals(detectWatchlistArrivals());
}

// Rappel de visionnage : combien de films de la watchlist sont disponibles en
// streaming (inclus dans un abonnement), et sur quelle plateforme il y en a le
// plus. Masqué s'il n'y en a aucun, pour ne pas ajouter du bruit.
function renderWatchlistReminder(){
  const el = document.getElementById('wlReminder');
  if(!el) return;
  const mine = getMyStreamingServices();
  if(mine.size > 0 && Object.keys(watchlistProviders).length > 0){
    // Avec « Mes abonnements » : ce que tu peux voir ce soir.
    const n = watchlist.filter(item => watchlistServices(item).some(s => mine.has(s.key))).length;
    el.textContent = n > 0
      ? tn(n, '{n} film à voir disponible sur tes abonnements.', '{n} films à voir disponibles sur tes abonnements.')
      : t("Aucun film à voir sur tes abonnements pour l'instant.");
    el.style.display = '';
    return;
  }
  const parPlateforme = new Map(); // clé du service -> { nom, n }
  let filmsDispo = 0;
  watchlist.forEach(item => {
    const offres = watchlistServices(item);
    if(offres.length) filmsDispo++;
    offres.forEach(s => {
      const entree = parPlateforme.get(s.key) || { nom: s.name, n: 0 };
      entree.n++;
      parPlateforme.set(s.key, entree);
    });
  });
  if(filmsDispo === 0){ el.style.display = 'none'; el.textContent = ''; return; }
  const meilleure = [...parPlateforme.values()].sort((a, b) => b.n - a.n)[0];
  el.textContent = tn(filmsDispo, '{n} film à voir disponible en streaming. Le plus sur {service} ({count}).', '{n} films à voir disponibles en streaming. Le plus sur {service} ({count}).', { service: meilleure.nom, count: meilleure.n });
  el.style.display = '';
}

// --- Arrivé sur tes abonnements (idée 4 du 28/10) --- À chaque vérification
// des plateformes, on compare avec la fois précédente (gardée sur l'appareil,
// par pays) : un film déjà dans À voir qui arrive sur un de tes abonnements
// (ou en streaming, sans abonnement coché) est annoncé pendant 7 jours sous le
// rappel. Rien la première fois ni pour un film tout juste ajouté : on ne sait
// pas encore ce qui a changé.
const WL_AVAILABILITY_KEY = 'kinetWlAvailability';
const WL_ARRIVALS_KEY = 'kinetWlArrivals';
const WL_ARRIVALS_DAYS = 7;

function readStoredJson(key, fallback){
  try{ const v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }catch(e){ return fallback; }
}
function writeStoredJson(key, value){
  try{ localStorage.setItem(key, JSON.stringify(value)); }catch(e){}
}

function detectWatchlistArrivals(now = Date.now()){
  const region = typeof getWatchRegion === 'function' ? getWatchRegion() : 'FR';
  const mine = getMyStreamingServices();
  const before = readStoredJson(WL_AVAILABILITY_KEY, null);
  const known = before && before.region === region ? before.films || {} : null;
  let arrivals = readStoredJson(WL_ARRIVALS_KEY, []).filter(a => now - a.t < WL_ARRIVALS_DAYS * 86400000 && a.region === region);
  const snapshot = {};
  watchlist.forEach(item => {
    if(!item.tmdbId || !(item.tmdbId in watchlistProviders) || watchlistProvidersFailed.has(item.tmdbId)) return;
    const services = watchlistServices(item);
    snapshot[item.tmdbId] = services.map(s => s.key);
    const previous = known && known[item.tmdbId];
    if(!previous) return;
    const fresh = services.filter(s => !previous.includes(s.key) && (mine.size === 0 || mine.has(s.key)));
    if(!fresh.length) return;
    arrivals = arrivals.filter(a => a.tmdbId !== item.tmdbId);
    arrivals.push({ tmdbId: item.tmdbId, title: item.title, services: fresh.map(s => s.name), t: now, region });
  });
  writeStoredJson(WL_AVAILABILITY_KEY, { region, films: Object.assign({}, known || {}, snapshot) });
  writeStoredJson(WL_ARRIVALS_KEY, arrivals);
  return arrivals;
}

// Seulement ce qui est encore dans À voir.
function renderWatchlistArrivals(arrivals){
  const el = document.getElementById('wlArrivals');
  if(!el) return;
  const inList = new Set(watchlist.map(i => i.tmdbId));
  const shown = arrivals.filter(a => inList.has(a.tmdbId)).sort((a, b) => b.t - a.t);
  if(!shown.length){ el.hidden = true; el.innerHTML = ''; return; }
  const where = getMyStreamingServices().size ? t('Arrivé sur tes abonnements') : t('Arrivé en streaming');
  el.innerHTML = `${where} : ${shown.map(a => `<button type="button" class="wl-arrival" data-tmdb="${a.tmdbId}">${escapeHtml(a.title)}</button> ${t('sur {services}', { services: escapeHtml(a.services.join(', ')) })}`).join(', ')}.`;
  el.hidden = false;
}

// Options de #wlProviderFilter — même principe que buildGenreFilterOptions()
// (js/app.js) : seules les plateformes RÉELLEMENT présentes dans la
// watchlist (jamais une liste Netflix/Canal+/Prime... générique, une
// plateforme qui ne concerne aucun film n'a rien à faire dans ce select).
// Une option par service (variantes regroupées, voir
// groupStreamingServices()), plus « Mes abonnements » dès qu'il y en a.
// La dernière option, « Choisir mes abonnements… », n'est pas un filtre :
// elle ouvre les pastilles et le filtre revient à sa valeur d'avant
// (onWatchlistProviderFilterChange()).
const MY_SERVICES_EDIT = '__subs';
let watchlistProviderFilterValue = '';

function buildWatchlistProviderFilterOptions(){
  const sel = document.getElementById('wlProviderFilter');
  const current = sel.value === MY_SERVICES_EDIT ? watchlistProviderFilterValue : sel.value;
  const present = watchlistServiceCounts();
  const mine = getMyStreamingServices();
  const options = Array.from(present.values())
    .sort((a, b) => a.name.localeCompare(b.name, kinetLocale()))
    .map(s => `<option value="${escapeHtml(s.key)}">${escapeHtml(s.name)}</option>`)
    .join('');
  // Rien de disponible pour l'instant : reste le choix des abonnements, utile
  // aussi à « Les mieux notés sur tes abonnements ».
  const mineOption = mine.size > 0 && present.size > 0 ? `<option value="${MY_SERVICES_FILTER}">${t('Sur mes abonnements')}</option>` : '';
  const editOption = `<option value="${MY_SERVICES_EDIT}">${mine.size > 0 ? t('Modifier mes abonnements…') : t('Choisir mes abonnements…')}</option>`;
  sel.innerHTML = `<option value="">${t('Toutes les plateformes')}</option>${mineOption}${options}${editOption}`;
  sel.style.display = '';
  if(current && (present.has(current) || (current === MY_SERVICES_FILTER && mine.size > 0))) sel.value = current;
  watchlistProviderFilterValue = sel.value;
}

function onWatchlistProviderFilterChange(){
  const sel = document.getElementById('wlProviderFilter');
  if(sel.value === MY_SERVICES_EDIT){
    sel.value = watchlistProviderFilterValue;
    openMyServicesPanel();
    return;
  }
  watchlistProviderFilterValue = sel.value;
  setSurpriseServicePref(sel.value); // le prochain « Surprends-moi » part de ce choix
  renderWatchlist();
}

// Services présents dans À voir : clé -> { key, name, logoPath, n }.
function watchlistServiceCounts(){
  const present = new Map();
  watchlist.forEach(item => {
    watchlistServices(item).forEach(s => {
      const entry = present.get(s.key) || { key: s.key, name: s.name, logoPath: s.logoPath, n: 0 };
      entry.n++;
      if(!entry.logoPath && s.logoPath) entry.logoPath = s.logoPath;
      present.set(s.key, entry);
    });
  });
  return present;
}

// Plateformes du pays choisi (30/12) : le choix des abonnements ne dépend plus
// de ce qu'il y a dans À voir. TMDB les donne toutes ensemble, abonnements,
// boutiques et chaînes gratuites : les abonnements connus d'abord, le reste
// derrière « Plus de plateformes », les boutiques jamais.
// i18n-ignore-start : noms de plateformes
const KNOWN_SERVICES = ['netflix', 'prime video', 'disney+', 'canal+', 'hbo max', 'max', 'apple tv', 'apple tv+', 'paramount+', 'crunchyroll',
  'animation digital network', 'ciné+ ocs', 'mubi', 'universal+', 'arte', 'tf1+', 'm6+', 'molotov tv', 'hulu', 'peacock', 'crave', 'now tv', 'sky go', 'wow',
  'rtl+', 'joyn', 'movistar plus+', 'filmin', 'skyshowtime', 'viaplay', 'britbox', 'stan', 'binge', 'jiohotstar', 'globoplay', 'showmax', 'shahid vip'];
// i18n-ignore-end
const NOT_A_SUBSCRIPTION = /\bstore\b|\bvod\b|^amazon video$|google play|rakuten|microsoft|justwatch|home$|premiere max|^viva|univer|eventive|^plex|kids$/i;
const regionServicesCache = {}; // pays -> services, gardés jusqu'au rechargement

async function loadRegionServices(){
  const region = getWatchRegion();
  if(regionServicesCache[region]) return regionServicesCache[region];
  const res = await fetch(`https://api.themoviedb.org/3/watch/providers/movie?language=${tmdbLang()}&watch_region=${region}`, {
    headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
  });
  if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
  const list = ((await res.json()).results || []).map(p => Object.assign({}, p, {
    display_priority: (p.display_priorities || {})[region] ?? p.display_priority
  }));
  regionServicesCache[region] = groupStreamingServices(list).filter(s => !NOT_A_SUBSCRIPTION.test(s.name));
  return regionServicesCache[region];
}

// Pastilles : les plateformes de tes films à voir (les plus fréquentes
// d'abord) et celles déjà cochées, puis les abonnements connus du pays. Le
// reste, à part, dans more.
function myServicesChoices(regional){
  const present = watchlistServiceCounts();
  const mine = getMyStreamingServices();
  const main = Array.from(present.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, kinetLocale()));
  const seen = new Set(main.map(s => s.key));
  const others = (regional || []).filter(s => !seen.has(s.key));
  const rank = (s) => mine.has(s.key) ? -1 : KNOWN_SERVICES.indexOf(s.key);
  const known = others.filter(s => mine.has(s.key) || KNOWN_SERVICES.includes(s.key)).sort((a, b) => rank(a) - rank(b));
  known.forEach(s => seen.add(s.key));
  return { main: main.concat(known), more: others.filter(s => !seen.has(s.key)) };
}

let myServicesMoreOpen = false;

// Dessinées tout de suite avec ce qu'on sait, complétées par celles du pays.
async function renderMyServicesChips(){
  const el = document.getElementById('wlSubsChips');
  if(!el) return;
  const draw = (regional, pendingText) => {
    const mine = getMyStreamingServices();
    const { main, more } = myServicesChoices(regional);
    const chip = s => `<button type="button" class="wl-sub-chip" data-service="${escapeHtml(s.key)}" aria-pressed="${mine.has(s.key)}">${s.logoPath ? `<img src="${escapeHtml(WATCHLIST_LOGO_BASE + s.logoPath)}" alt="" loading="lazy">` : ''}${escapeHtml(s.name)}</button>`;
    el.innerHTML = main.concat(myServicesMoreOpen ? more : []).map(chip).join('')
      + (more.length && !myServicesMoreOpen ? `<button type="button" class="wl-subs-more" data-services-more>${t('Plus de plateformes')}</button>` : '')
      + (pendingText ? `<p class="wl-subs-hint">${pendingText}</p>` : '');
  };
  const region = getWatchRegion();
  if(regionServicesCache[region]){ draw(regionServicesCache[region]); return; }
  draw(null, t('Chargement des plateformes…'));
  try{
    draw(await loadRegionServices());
  }catch(e){
    console.error(e);
    draw(null, t('Les autres plateformes n’ont pas pu être chargées, réessaie.'));
  }
}

function openMyServicesPanel(){
  const panel = document.getElementById('wlSubsPanel');
  if(panel.style.display !== 'none') return;
  panel.style.display = '';
  myServicesMoreOpen = false;
  document.getElementById('wlProviderFilter').setAttribute('aria-expanded', 'true');
  renderMyServicesChips();
}

function closeMyServicesPanel(){
  document.getElementById('wlSubsPanel').style.display = 'none';
  document.getElementById('wlProviderFilter').setAttribute('aria-expanded', 'false');
}

function handleMyServiceChipClick(e){
  if(e.target.closest('[data-services-more]')){
    myServicesMoreOpen = true;
    renderMyServicesChips();
    return;
  }
  const chip = e.target.closest('.wl-sub-chip');
  if(!chip) return;
  const mine = toggleMyStreamingService(chip.dataset.service);
  chip.setAttribute('aria-pressed', String(mine.has(chip.dataset.service)));
  const sel = document.getElementById('wlProviderFilter');
  if(sel.value === MY_SERVICES_FILTER && mine.size === 0) sel.value = '';
  buildWatchlistProviderFilterOptions();
  renderWatchlistReminder();
  renderWatchlist();
  // « Les mieux notés sur tes abonnements » suit les pastilles, une fois
  // qu'on a fini de cocher (js/streamingTop.js).
  clearTimeout(myServicesTopTimer);
  myServicesTopTimer = setTimeout(() => { if(typeof loadStreamingTop === 'function') loadStreamingTop(); }, 700);
}
let myServicesTopTimer = null;

// Page watchlist — appelée par le routeur (#/watchlist).
async function openWatchlist(){
  document.getElementById('wlList').innerHTML = skeletonRows();
  await loadWatchlist();
  renderWatchlist();
  // Suggestions + alerte "ami a noté" (retour utilisateur) : ni l'une ni
  // l'autre n'est attendue — la page s'affiche sans attendre ces
  // compléments, qui se posent tout seuls une fois prêts (même principe
  // que refreshActivityBadge()/maybeShowDigest(), js/auth.js).
  loadSuggestions();
  loadStreamingTop(); // js/streamingTop.js
  loadWatchlistFriendRatings().then(renderWatchlist);
  loadWatchlistProviders().then(afterWatchlistProvidersUpdate);
}

async function handleAddToWatchlist(){
  const title = document.getElementById('wlTitleInput').value.trim();
  if(!title){
    showToast(t("Ajoute un titre avant d'enregistrer"));
    return;
  }
  const note = document.getElementById('wlNoteInput').value.trim() || null;
  const tmdbFields = wlTmdbSelected
    ? { tmdb_id: wlTmdbSelected.tmdb_id, poster_url: wlTmdbSelected.poster_url, overview: wlTmdbSelected.overview, release_year: wlTmdbSelected.release_year, release_date: wlTmdbSelected.release_date, original_title: wlTmdbSelected.original_title }
    : { tmdb_id: null, poster_url: null, overview: null, release_year: null, release_date: null, original_title: null };

  const { data, error } = await supabaseClient
    .from('watchlist')
    .insert({ title, note, added: Date.now(), ...tmdbFields })
    .select()
    .single();
  if(error){
    showToast(t('Erreur de sauvegarde, réessaie'));
    console.error(error);
    return;
  }

  watchlist.unshift({
    id: data.id, title, note,
    tmdbId: tmdbFields.tmdb_id, posterUrl: tmdbFields.poster_url,
    overview: tmdbFields.overview, releaseYear: tmdbFields.release_year,
    releaseDate: tmdbFields.release_date,
    originalTitle: tmdbFields.original_title,
    added: data.added
  });
  closeWatchlistManualAdd();
  clearWatchlistSearch();
  renderWatchlist();

  // Cartes (js/tcg.js) : un film en watchlist entre déjà dans le pool
  // personnel d'un tirage (voir open_booster(), migrations/041), même sans
  // être encore noté — jamais attendue, même raison que dans handleSave()
  // (js/app.js).
  if(tmdbFields.tmdb_id) generateTcgCardsForFilm(tmdbFields.tmdb_id);

  document.getElementById('wlTitleInput').value = '';
  document.getElementById('wlNoteInput').value = '';
  clearWlTmdbSelection();
  playPopChime();
  showToast(t('Ajouté à À voir'));
}

// --- Ajouter depuis la recherche d'À voir (07/12) ---
// Le « + » d'un film TMDB dans les suggestions (js/globalSearch.js) : ajouté
// d'un geste, comme une série depuis Séries, puis la recherche se vide pour
// le montrer en tête de liste avec ses plateformes.
function clearWatchlistSearch(){
  const input = document.getElementById('wlSearch');
  if(input) input.value = '';
}

async function addWatchlistFromSearch(r){
  if(blockIfOffline()) return;
  const item = await addTmdbMovieToWatchlist(r);
  if(!item) return;
  clearWatchlistSearch();
  renderWatchlist();
  // Cartes (js/tcg.js) : même raison que dans handleAddToWatchlist().
  if(item.tmdbId && typeof generateTcgCardsForFilm === 'function') generateTcgCardsForFilm(item.tmdbId);
  playPopChime();
  showToast(t('Ajouté à À voir'));
  loadWatchlistProviders().then(afterWatchlistProvidersUpdate);
}

// « Ajouter « … » à la main », dernière ligne des suggestions : le petit
// formulaire (titre libre, note) s'ouvre sous la recherche avec le titre tapé.
function openWatchlistManualAdd(raw){
  const panel = document.getElementById('wlAddPanel');
  panel.hidden = false;
  document.getElementById('wlTitleInput').value = raw || '';
  clearWlTmdbSelection();
  document.getElementById('wlNoteInput').focus();
}

function closeWatchlistManualAdd(){
  const panel = document.getElementById('wlAddPanel');
  if(panel) panel.hidden = true;
}

// Un film tout juste noté pour la première fois quitte À voir, quel que
// soit le chemin pris pour le noter : recherche, fiche du film, « Noter »
// d'À voir (retour de Flix, 18/10 : « Les Enchantés », noté depuis la
// recherche juste après l'avoir mis dans À voir, y restait). Cherche en base
// par fiche TMDB, pas seulement dans `watchlist` : la page À voir n'a pas
// forcément été chargée pendant la session. Renvoie le nombre d'éléments
// retirés. addedBefore (facultatif) : ne retire que ce qui a été mis dans
// À voir avant cette date, pour un visionnage ancien noté après coup.
async function removeSeenFromWatchlist(tmdbId, watchlistId, addedBefore){
  if(!watchlistId && !tmdbId) return 0;
  const removed = new Set();
  try{
    const calls = [];
    if(watchlistId) calls.push(supabaseClient.from('watchlist').delete().eq('id', watchlistId).select('id'));
    if(tmdbId){
      let q = supabaseClient.from('watchlist').delete().eq('tmdb_id', tmdbId);
      if(addedBefore) q = q.lte('added', addedBefore);
      calls.push(q.select('id'));
    }
    const results = await Promise.all(calls);
    results.forEach(r => {
      if(r.error){ console.error(r.error); return; }
      (r.data || []).forEach(row => removed.add(row.id));
    });
  }catch(e){
    console.error(e); // le film est déjà enregistré, on ne bloque pas là-dessus
  }
  if(removed.size) watchlist = watchlist.filter(w => !removed.has(w.id));
  return removed.size;
}

// « + Je l'ai revu » : un film déjà noté, remis dans À voir pour le revoir,
// en sort une fois revu (demande de Flix, 29/12).
async function removeRewatchedFromWatchlist(filmId, addedBefore){
  const film = films.find(f => f.id === filmId);
  return film ? removeSeenFromWatchlist(film.tmdbId, null, addedBefore) : 0;
}

// Même règle pour les films vus arrivés d'un import (js/importExternal.js),
// en une seule requête. rows : lignes de `films` tout juste insérées.
async function removeImportedFromWatchlist(rows){
  if(watchlist.length === 0) await loadWatchlist();
  const seen = new Set(rows.map(r => r.tmdb_id).filter(Boolean));
  const ids = watchlist.filter(w => seen.has(w.tmdbId)).map(w => w.id);
  if(ids.length === 0) return 0;
  const { error } = await supabaseClient.from('watchlist').delete().in('id', ids);
  if(error){ console.error(error); return 0; }
  const removed = new Set(ids);
  watchlist = watchlist.filter(w => !removed.has(w.id));
  return ids.length;
}

// Toast d'annulation (v2.8) plutôt qu'un confirm() bloquant — voir
// showUndoToast() (js/ui.js) : l'item disparaît tout de suite de l'écran,
// la suppression réelle en base n'a lieu qu'à l'expiration du délai.
function handleRemoveFromWatchlist(id){
  const idx = watchlist.findIndex(w => w.id === id);
  if(idx === -1) return;
  const [removed] = watchlist.splice(idx, 1);
  renderWatchlist();
  showUndoToast(
    t("« {title} » retiré d'À voir", { title: removed.title }),
    async () => {
      const { error } = await supabaseClient.from('watchlist').delete().eq('id', id);
      if(error){
        console.error(error);
        // L'item a déjà disparu de l'écran et la fenêtre d'annulation est
        // passée — un rechargement de la page le restaurera (jamais
        // supprimé côté base en cas d'erreur réseau) plutôt qu'un échec
        // silencieux qui laisserait croire que la suppression a eu lieu.
        showToast(t('Erreur de suppression, réessaie'));
      }
    },
    () => {
      watchlist.splice(idx, 0, removed);
      renderWatchlist();
    }
  );
}

// --- « Je l'ai vu » (demande de Flix, 30/12) --- Coché comme vu, sans note :
// le film entre au catalogue (« Pas encore noté ») avec un visionnage daté du
// jour, ou gagne juste un visionnage s'il y était déjà, et quitte À voir.
// Film et visionnage sont écrits tout de suite ; le retrait d'À voir attend la
// fin du toast « Annuler », comme handleRemoveFromWatchlist() ci-dessus. Les
// retraits en attente sont gardés sur l'appareil : page fermée avant la fin du
// délai, loadWatchlist() les termine à la visite suivante.
const SEEN_PENDING_KEY = 'kinetSeenPending';
const seenBusy = new Set();    // éléments en cours d'écriture (double clic)
const seenUndoable = new Set(); // éléments dont le toast est encore affiché

function seenPendingIds(){
  const ids = readStoredJson(SEEN_PENDING_KEY, []);
  return Array.isArray(ids) ? ids : [];
}
function setSeenPending(id, pending){
  const others = seenPendingIds().filter(x => x !== id);
  writeStoredJson(SEEN_PENDING_KEY, pending ? [...others, id] : others);
}

// Un film coché vu n'est jamais réaffiché par un rechargement de la liste ;
// ceux dont le toast n'existe plus quittent la base.
function finishSeenPending(){
  const ids = seenPendingIds();
  if(ids.length === 0) return;
  const left = watchlist.filter(w => ids.includes(w.id));
  watchlist = watchlist.filter(w => !ids.includes(w.id));
  ids.filter(id => !seenUndoable.has(id)).forEach(id => {
    const item = left.find(w => w.id === id);
    if(item) removeSeenFromWatchlist(item.tmdbId, id).then(n => { if(n) setSeenPending(id, false); });
    else setSeenPending(id, false);
  });
}

function refreshAfterSeen(){
  renderWatchlist();
  buildGenreFilterOptions();
  render();
}

async function handleMarkSeen(item){
  if(seenBusy.has(item.id)) return;
  seenBusy.add(item.id);
  try{
    const known = item.tmdbId ? films.find(f => f.tmdbId === item.tmdbId) : null;
    let film = known;
    if(!known){
      const tmdbFields = item.tmdbId
        ? { tmdb_id: item.tmdbId, poster_url: item.posterUrl, overview: item.overview, release_year: item.releaseYear, original_title: item.originalTitle, genre_ids: [] }
        : { tmdb_id: null, poster_url: null, overview: null, release_year: null, original_title: null, genre_ids: [] };
      const { data, error } = await supabaseClient
        .from('films')
        .insert({ title: item.title, crit: {}, fav: false, added: Date.now(), manual_note: null, review: null, ...tmdbFields })
        .select()
        .single();
      if(error){
        showToast(t('Erreur de sauvegarde, réessaie'));
        console.error(error);
        return;
      }
      film = rowToFilm(data);
      films.push(film);
    }
    const viewing = await addViewing(film.id, known ? Date.now() : film.added);
    if(known && !viewing) return; // rien d'enregistré : il reste dans À voir

    const at = Math.max(0, watchlist.findIndex(w => w.id === item.id));
    setSeenPending(item.id, true);
    seenUndoable.add(item.id);
    watchlist = watchlist.filter(w => w.id !== item.id);
    refreshAfterSeen();
    showUndoToast(
      t('« {title} » est dans tes films vus', { title: item.title }),
      async () => {
        seenUndoable.delete(item.id);
        if(await removeSeenFromWatchlist(item.tmdbId, item.id)) setSeenPending(item.id, false);
      },
      async () => {
        seenUndoable.delete(item.id);
        setSeenPending(item.id, false);
        if(!watchlist.some(w => w.id === item.id)) watchlist.splice(at, 0, item);
        if(viewing) viewings = viewings.filter(v => v.id !== viewing.id);
        if(!known) films = films.filter(f => f.id !== film.id);
        refreshAfterSeen();
        // Un film tout juste créé part avec son visionnage (cascade en base).
        const { error } = known
          ? await supabaseClient.from('viewings').delete().eq('id', viewing.id)
          : await supabaseClient.from('films').delete().eq('id', film.id).eq('user_id', currentUser.id);
        if(error){
          console.error(error);
          showToast(t('Erreur de suppression, réessaie'));
        }
      }
    );
  }finally{
    seenBusy.delete(item.id);
  }
}

// --- Note rapide depuis la watchlist (retour utilisateur : convertir un
// item en film noté avec une seule note globale, sans ouvrir la grille
// complète à 7 critères) --- Crée directement le film en note manuelle,
// symétrique de la branche création de handleSave() (js/app.js) mais sans
// passer par le formulaire/la modale : un seul champ, un seul clic.
async function handleQuickRate(item, rawValue, confirmBtn, inputEl){
  // Garde anti double-soumission : le clic "OK" et la touche Entrée
  // appellent tous les deux cette fonction, et rien ne retire la ligne de
  // l'écran avant la fin de l'await ci-dessous (renderWatchlist() n'arrive
  // qu'au tout dernier moment) — sans ce verrou, un double-clic ou un Entrée
  // suivi d'un clic insère le même film deux fois. Comparable au filet déjà
  // en place ailleurs (ex. bendBtn.disabled dans js/happenings.js).
  if(confirmBtn && confirmBtn.disabled) return;
  const value = rawValue.trim();
  if(value === ''){
    showToast(t('Indique une note avant de valider'));
    return;
  }
  const manualNote = Math.max(0, Math.min(5, parseFloat(value)));
  if(Number.isNaN(manualNote)){
    showToast('Note invalide');
    return;
  }
  // Déjà au catalogue (à revoir, ou vu sans note) : on met sa note à jour,
  // jamais de doublon, même règle que handleSave() (js/app.js).
  const dup = item.tmdbId ? films.find(f => f.tmdbId === item.tmdbId) : null;
  const dupNote = dup ? getDisplayNote(dup) : null;
  if(dupNote !== null && !confirm(t('« {title} » est déjà dans ton catalogue (ta note : {n}). Remplacer sa note par celle-ci ?', { title: dup.title, n: dupNote.toFixed(1) }))) return;
  if(confirmBtn) confirmBtn.disabled = true;
  if(inputEl) inputEl.disabled = true;
  const tmdbFields = item.tmdbId
    ? { tmdb_id: item.tmdbId, poster_url: item.posterUrl, overview: item.overview, release_year: item.releaseYear, original_title: item.originalTitle, genre_ids: [] }
    : { tmdb_id: null, poster_url: null, overview: null, release_year: null, original_title: null, genre_ids: [] };

  const { data, error } = dup
    ? await supabaseClient.from('films').update({ manual_note: manualNote }).eq('id', dup.id).eq('user_id', currentUser.id)
    : await supabaseClient
      .from('films')
      .insert({ title: item.title, crit: {}, fav: false, added: Date.now(), manual_note: manualNote, review: null, ...tmdbFields })
      .select()
      .single();
  if(error){
    showToast(t('Erreur de sauvegarde, réessaie'));
    console.error(error);
    if(confirmBtn) confirmBtn.disabled = false;
    if(inputEl) inputEl.disabled = false;
    return;
  }
  if(dup){
    dup.manualNote = manualNote;
  }else{
    films.push(rowToFilm(data));
    await addViewing(data.id, data.added);
  }

  await removeSeenFromWatchlist(item.tmdbId, item.id);

  renderWatchlist();
  buildGenreFilterOptions();
  render();
  playSuccessChime();
  showToast(t('Noté !'));
  return true;
}

// --- Note rapide (fenêtre) --- Une seule note de 0 à 5 par demi-point,
// réglée au « − / + » comme la note d'un épisode, sans les critères.
// Clavier : flèches gauche/droite, Entrée enregistre.
const QUICK_RATE_DEFAULT = 3;
let quickRateItem = null;
let quickRateValue = QUICK_RATE_DEFAULT;

function renderQuickRateValue(){
  const el = document.getElementById('quickRateValue');
  el.textContent = quickRateValue.toFixed(1);
  el.className = `num ${typeof noteColorClass === 'function' ? noteColorClass(quickRateValue) : ''}`;
  document.getElementById('quickRateMinus').disabled = quickRateValue <= 0;
  document.getElementById('quickRatePlus').disabled = quickRateValue >= 5;
}

function stepQuickRate(dir){
  quickRateValue = Math.max(0, Math.min(5, quickRateValue + dir * 0.5));
  renderQuickRateValue();
}

function openQuickRate(item){
  quickRateItem = item;
  quickRateValue = QUICK_RATE_DEFAULT;
  document.getElementById('quickRateTitle').textContent = item.title;
  const poster = document.getElementById('quickRatePoster');
  poster.hidden = !item.posterUrl;
  if(item.posterUrl) poster.src = item.posterUrl;
  document.getElementById('quickRateSave').disabled = false;
  renderQuickRateValue();
  openOverlay('quickRateOverlay');
  document.getElementById('quickRateStepper').focus({ preventScroll: true });
}

function closeQuickRate(){
  closeOverlay('quickRateOverlay');
}

async function saveQuickRate(){
  if(!quickRateItem) return;
  const saveBtn = document.getElementById('quickRateSave');
  const ok = await handleQuickRate(quickRateItem, String(quickRateValue), saveBtn);
  if(ok){
    quickRateItem = null;
    closeQuickRate();
  }
}

document.getElementById('quickRateMinus').addEventListener('click', () => stepQuickRate(-1));
document.getElementById('quickRatePlus').addEventListener('click', () => stepQuickRate(1));
document.getElementById('quickRateSave').addEventListener('click', saveQuickRate);
document.getElementById('quickRateCancel').addEventListener('click', closeQuickRate);
document.getElementById('quickRateOverlay').addEventListener('click', (e) => {
  if(e.target.id === 'quickRateOverlay') closeQuickRate();
});
document.getElementById('quickRateStepper').addEventListener('keydown', (e) => {
  if(e.key === 'ArrowLeft' || e.key === 'ArrowDown'){ e.preventDefault(); stepQuickRate(-1); }
  else if(e.key === 'ArrowRight' || e.key === 'ArrowUp'){ e.preventDefault(); stepQuickRate(1); }
  else if(e.key === 'Enter'){ e.preventDefault(); saveQuickRate(); }
});

// Bascule vers le formulaire principal (grille/note manuelle) prérempli avec
// le titre et la fiche TMDB déjà connus. L'item n'est retiré de la watchlist
// qu'une fois le film effectivement enregistré, voir handleSave() (app.js).
// Retour à l'accueil d'abord (comme avant : fermer la modale watchlist
// laissait déjà voir l'accueil en dessous) — le formulaire s'ouvre par-dessus.
function startRatingFromWatchlist(item){
  goHome();
  openModal(null);
  document.getElementById('titleInput').value = item.title;
  if(item.tmdbId){
    tmdbSelected = {
      tmdb_id: item.tmdbId, poster_url: item.posterUrl,
      overview: item.overview, release_year: item.releaseYear, title: item.title,
      original_title: item.originalTitle
    };
    updateTmdbSelectedUI();
  }
  convertingFromWatchlistId = item.id;
}

// --- "Surprends-moi" (retour utilisateur) --- Tire un film au hasard dans
// la watchlist (respecte le filtre plateforme actif — voir
// getFilteredWatchlist(), "piocher dans Netflix" doit rester cohérent avec
// la liste affichée) pour aider à décider quoi regarder ce soir, version
// "avant" plutôt qu'"après" le visionnage. Roulette façon ouverture de
// caisse (retour utilisateur, motion design) — voir .surprise-roulette
// (css/style.css). Le VRAI tirage (currentSurpriseItem) est décidé AVANT
// de construire la bande, jamais l'inverse : la bande n'est qu'une mise en
// scène de ce choix déjà fait, chaque film du lot garde exactement les
// mêmes chances d'être tiré, peu importe où il atterrit visuellement.
let currentSurpriseItem = null;
let surpriseSpinning = false;

// --- Plateforme du tirage (retour de Flix, 22/10 : « je ne veux que la
// catégorie de film dans Netflix par ex ou Prime ») --- Choisie dans la
// fenêtre elle-même. Tes abonnements d'abord (2e retour, même jour : « trop
// chargé ») : Toutes, Mes abonnements, tes plateformes, et les autres
// derrière « + n autres ». C'est le même filtre que la liste
// (#wlProviderFilter, seule source de vérité, voir getFilteredWatchlist()) ;
// le dernier choix, fait ici ou dans le filtre de la page, est gardé sur cet
// appareil pour le tirage suivant.
const SURPRISE_SERVICE_KEY = 'kinetSurpriseService';
// Sans abonnement coché : les plateformes les plus fournies restant devant.
const SURPRISE_FRONT_WITHOUT_SUBS = 2;
// Ouvert sur une plateforme avant la fin de loadWatchlistProviders() : le
// tirage part dès qu'elle se termine (onSurpriseProvidersReady()).
let surpriseWaitingProviders = false;
// « + n autres » touché : toutes les plateformes, jusqu'à la fermeture.
let surpriseServicesExpanded = false;

function getSurpriseServicePref(){
  try{ return localStorage.getItem(SURPRISE_SERVICE_KEY) || ''; }catch(e){ return ''; }
}

function setSurpriseServicePref(value){
  try{
    if(value) localStorage.setItem(SURPRISE_SERVICE_KEY, value);
    else localStorage.removeItem(SURPRISE_SERVICE_KEY);
  }catch(e){}
}

// n : nombre de films tirables avec ce choix (jamais 0 : seules les
// plateformes présentes dans À voir). front : visible sans « + n autres ».
// « Mes abonnements » seulement à partir de deux plateformes cochées
// présentes, sinon il répète l'unique pastille d'abonnement.
function surpriseServiceChoices(){
  const mine = getMyStreamingServices();
  const services = Array.from(watchlistServiceCounts().values())
    .sort((a, b) => (mine.has(b.key) - mine.has(a.key)) || b.n - a.n || a.name.localeCompare(b.name, kinetLocale()));
  const subscribed = services.filter(s => mine.has(s.key));
  const choices = [{ value: '', label: t('Toutes'), n: watchlist.length, front: true }];
  if(subscribed.length > 1){
    choices.push({
      value: MY_SERVICES_FILTER, label: t('Mes abonnements'), front: true,
      n: watchlist.filter(item => watchlistServices(item).some(s => mine.has(s.key))).length
    });
  }
  services.forEach((s, i) => choices.push({
    value: s.key, label: s.name, logoPath: s.logoPath, n: s.n,
    front: subscribed.length > 0 ? mine.has(s.key) : i < SURPRISE_FRONT_WITHOUT_SUBS
  }));
  return choices;
}

// Pastilles en choix unique, désactivées pendant que la bande tourne. Rien
// tant qu'aucune plateforme n'est connue (liste sans fiche TMDB, ou aucun
// film en streaming).
function renderSurpriseServices(){
  const el = document.getElementById('surpriseServices');
  // « Les mieux notés » suivent déjà tes abonnements : pas de choix ici.
  if(surpriseCriteria.source === 'top'){ el.innerHTML = ''; el.style.display = 'none'; return; }
  if(!watchlistProvidersReady){
    // En attente d'un tirage sur une plateforme, la fenêtre le dit déjà en
    // grand (showSurpriseMessage()) : pas deux fois.
    const checking = !surpriseWaitingProviders && watchlist.some(item => item.tmdbId);
    el.innerHTML = checking ? `<span class="surprise-services-wait">${t('Vérification des plateformes…')}</span>` : '';
    el.style.display = checking ? '' : 'none';
    return;
  }
  const choices = surpriseServiceChoices();
  if(choices.length === 1){
    el.innerHTML = '';
    el.style.display = 'none';
    return;
  }
  const current = document.getElementById('wlProviderFilter').value;
  // Le choix en cours reste visible même s'il vient de « + n autres ».
  const shown = surpriseServicesExpanded ? choices : choices.filter(c => c.front || c.value === current);
  const hidden = choices.length - shown.length;
  el.innerHTML = shown.map(c => `<button type="button" class="wl-sub-chip" role="radio" aria-checked="${c.value === current}" data-surprise-service="${escapeHtml(c.value)}" title="${tn(c.n, '{n} film', '{n} films')}"${surpriseSpinning ? ' disabled' : ''}>${
    c.logoPath ? `<img src="${escapeHtml(WATCHLIST_LOGO_BASE + c.logoPath)}" alt="" loading="lazy">` : ''
  }${escapeHtml(c.label)}</button>`).join('') + (hidden > 0
    ? `<button type="button" class="surprise-services-more" data-surprise-more aria-label="${tn(hidden, 'Voir {n} autre plateforme', 'Voir {n} autres plateformes')}">${tn(hidden, '+ {n} autre', '+ {n} autres')}</button>`
    : '');
  el.style.display = '';
  // Au téléphone la rangée défile : le choix retenu reste en vue.
  const checked = el.querySelector('[aria-checked="true"]');
  if(checked && el.scrollWidth > el.clientWidth){
    el.scrollLeft = checked.offsetLeft - (el.clientWidth - checked.offsetWidth) / 2;
  }
}

function setSurpriseServicesBusy(busy){
  document.getElementById('surpriseServices').querySelectorAll('[data-surprise-service]').forEach(b => {
    b.disabled = busy;
  });
  if(!document.getElementById('surpriseCriteria').hidden) renderSurpriseCriteria();
}

// Un choix qui n'existe plus (plateforme partie du catalogue, abonnements
// décochés) retombe sur Toutes. « Mes abonnements » avec une seule
// plateforme cochée présente devient cette plateforme.
function applySurpriseService(value){
  const choices = surpriseServiceChoices();
  let wanted = value;
  if(wanted === MY_SERVICES_FILTER && !choices.some(c => c.value === wanted)){
    const mine = getMyStreamingServices();
    const subscribed = choices.filter(c => c.value && mine.has(c.value));
    wanted = subscribed.length === 1 ? subscribed[0].value : '';
  }
  document.getElementById('wlProviderFilter').value = choices.some(c => c.value === wanted) ? wanted : '';
  renderWatchlist();
}

// Fenêtre ouverte sans tirage (plateformes en cours de vérification, aucun
// film sur ce choix) : la bande est cachée, et les deux boutons aussi tant
// qu'il n'y a rien à noter ni à retirer (retour de Flix du 03/12).
function showSurpriseMessage(text){
  currentSurpriseItem = null;
  document.getElementById('surpriseRoulette').style.display = 'none';
  document.getElementById('surpriseRouletteTrack').innerHTML = '';
  const content = document.getElementById('surpriseContent');
  content.innerHTML = `<p class="surprise-message">${escapeHtml(text)}</p>`;
  content.style.display = '';
  document.getElementById('surpriseRerollBtn').disabled = true;
  document.getElementById('surpriseRateBtn').disabled = true;
  document.getElementById('surpriseFooter').hidden = true;
}

// « Vérification des plateformes… 12 / 67 » : l'attente se voit avancer.
function surpriseWaitText(){
  const { done, total } = watchlistProvidersProgress;
  return total > 0 ? t('Vérification des plateformes… {done} / {total}', { done: Math.min(done, total), total }) : t('Vérification des plateformes…');
}
function updateSurpriseWaitMessage(){
  if(!surpriseWaitingProviders) return;
  const msg = document.querySelector('#surpriseContent .surprise-message');
  if(msg) msg.textContent = surpriseWaitText();
}

// Tire dans le lot du filtre actif. Appelée à l'ouverture, à « Encore un » et
// à chaque changement de plateforme.
function startSurpriseDraw(){
  renderSurpriseServices();
  const pool = surprisePool();
  if(pool.length === 0){
    showSurpriseMessage(surpriseCriteria.duration || surpriseCriteria.genre
      ? t('Aucun film ne correspond à ces critères. Élargis-les.')
      : surpriseCriteria.source === 'top'
        ? t('Les mieux notés ne sont pas encore prêts. Réessaie dans un instant.')
        : t("Aucun film à voir sur cette plateforme pour l'instant. Choisis-en une autre."));
    return;
  }
  spinSurpriseRoulette(pool);
}

function onSurpriseProvidersReady(){
  const open = document.getElementById('surpriseOverlay').classList.contains('open');
  if(!open){ surpriseWaitingProviders = false; return; }
  if(surpriseWaitingProviders){
    surpriseWaitingProviders = false;
    applySurpriseService(getSurpriseServicePref());
    startSurpriseDraw();
    return;
  }
  renderSurpriseServices(); // tirage déjà fait dans toute la liste : les pastilles arrivent, sans relancer
}

function handleSurpriseServiceClick(e){
  if(e.target.closest('[data-surprise-more]')){
    surpriseServicesExpanded = true;
    renderSurpriseServices();
    // Le bouton disparaît : le focus passe à la première plateforme révélée.
    const first = surpriseServiceChoices().find(c => !c.front);
    const chips = Array.from(document.getElementById('surpriseServices').querySelectorAll('[data-surprise-service]'));
    const target = first && chips.find(b => b.dataset.surpriseService === first.value);
    if(target) target.focus();
    return;
  }
  const chip = e.target.closest('[data-surprise-service]');
  if(!chip || chip.disabled || surpriseSpinning || chip.getAttribute('aria-checked') === 'true') return;
  const value = chip.dataset.surpriseService;
  setSurpriseServicePref(value);
  applySurpriseService(value);
  startSurpriseDraw();
}

// --- Plus de critères (idée retenue par Flix le 28/10) --- Repliés derrière
// un lien : d'où piocher (À voir, ou « Les mieux notés sur tes abonnements »,
// js/streamingTop.js), la durée et le genre. Durées et genres viennent de
// fetchFilmFactsMany() (js/tmdb.js), chargés à la première ouverture puis
// gardés sur l'appareil. Le temps de la session, pas enregistrés.
const SURPRISE_DURATIONS = [
  { key: '', label: t('Toutes') },
  { key: '105', label: t('Moins de 1 h 45') },
  { key: '135', label: t('Moins de 2 h 15') },
];
const SURPRISE_MAX_GENRES = 6;
let surpriseCriteria = { source: 'list', duration: '', genre: '' };
let surpriseFactsState = 'idle'; // idle | loading | ready
let surpriseFactsProgress = '';

function surpriseCriteriaActive(){
  return surpriseCriteria.source !== 'list' || !!surpriseCriteria.duration || !!surpriseCriteria.genre;
}

// « Les mieux notés » sous la forme d'un film d'À voir, pour la roulette.
function streamingTopAsSurpriseItems(){
  const top = typeof streamingTopFilms !== 'undefined' ? streamingTopFilms : [];
  return top.map(r => ({
    id: `top-${r.id}`, tmdbId: r.id, title: r.title, note: null, fromTop: true,
    posterUrl: r.poster_path ? TMDB_IMG_BASE + r.poster_path : null,
    releaseYear: r.release_date ? parseInt(r.release_date.slice(0, 4), 10) : null,
  }));
}

// Le lot de la source choisie, avant durée et genre.
function surpriseSourcePool(){
  return surpriseCriteria.source === 'top' ? streamingTopAsSurpriseItems() : getFilteredWatchlist();
}

// Le lot du tirage. Un film dont on ne connaît pas la durée ou les genres
// sort du lot dès qu'un de ces critères est choisi.
function surprisePool(){
  const { duration, genre } = surpriseCriteria;
  const pool = surpriseSourcePool();
  if(!duration && !genre) return pool;
  return pool.filter(item => {
    const f = item.tmdbId ? cachedFilmFacts(item.tmdbId) : null;
    if(!f) return false;
    if(duration && !(f.runtime && f.runtime <= Number(duration))) return false;
    if(genre && !f.genres.includes(Number(genre))) return false;
    return true;
  });
}

// Les genres les plus présents dans la source choisie.
function surpriseGenreChoices(){
  const counts = new Map();
  surpriseSourcePool().forEach(item => {
    const f = item.tmdbId ? cachedFilmFacts(item.tmdbId) : null;
    (f ? f.genres : []).forEach(g => { if(GENRE_MAP[g]) counts.set(g, (counts.get(g) || 0) + 1); });
  });
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || GENRE_MAP[a[0]].localeCompare(GENRE_MAP[b[0]], kinetLocale()))
    .slice(0, SURPRISE_MAX_GENRES)
    .map(([id]) => id);
}

function surpriseChipsHtml(group, choices, current, disabled){
  return choices.map(c => `<button type="button" class="wl-sub-chip" role="radio" data-criteria="${group}" data-value="${escapeHtml(c.key)}" aria-checked="${c.key === current}"${disabled ? ' disabled' : ''}>${escapeHtml(c.label)}</button>`).join('');
}

function renderSurpriseCriteria(){
  const el = document.getElementById('surpriseCriteria');
  const ready = surpriseFactsState === 'ready';
  const hasTop = typeof streamingTopFilms !== 'undefined' && streamingTopFilms.length > 0;
  const sources = [{ key: 'list', label: t('Dans À voir') }].concat(hasTop || surpriseCriteria.source === 'top' ? [{ key: 'top', label: t('Les mieux notés') }] : []);
  const genres = ready ? [{ key: '', label: t('Tous') }].concat(surpriseGenreChoices().map(id => ({ key: String(id), label: GENRE_MAP[id] }))) : [];
  el.innerHTML = `
    ${sources.length > 1 ? `<div class="surprise-crit-row" role="radiogroup" aria-label="${t('Où piocher')}"><span class="surprise-crit-label">${t('Piocher')}</span>${surpriseChipsHtml('source', sources, surpriseCriteria.source, surpriseSpinning)}</div>` : ''}
    <div class="surprise-crit-row" role="radiogroup" aria-label="${t('Durée')}"><span class="surprise-crit-label">${t('Durée')}</span>${surpriseChipsHtml('duration', SURPRISE_DURATIONS, surpriseCriteria.duration, !ready || surpriseSpinning)}</div>
    ${ready ? `<div class="surprise-crit-row" role="radiogroup" aria-label="${t('Genre')}"><span class="surprise-crit-label">${t('Genre')}</span>${surpriseChipsHtml('genre', genres, surpriseCriteria.genre, surpriseSpinning)}</div>` : ''}
    ${ready ? '' : `<p class="surprise-crit-wait">${t('Préparation des durées et des genres')}${surpriseFactsProgress ? ` (${surpriseFactsProgress})` : ''}…</p>`}
  `;
}

async function loadSurpriseFacts(){
  if(surpriseFactsState !== 'idle') return;
  surpriseFactsState = 'loading';
  const ids = watchlist.map(i => i.tmdbId).concat(streamingTopAsSurpriseItems().map(i => i.tmdbId));
  await fetchFilmFactsMany(ids, (done, total) => {
    surpriseFactsProgress = `${done} / ${total}`;
    if(!document.getElementById('surpriseCriteria').hidden) renderSurpriseCriteria();
  });
  surpriseFactsState = 'ready';
  if(!document.getElementById('surpriseCriteria').hidden) renderSurpriseCriteria();
}

function toggleSurpriseCriteria(){
  const panel = document.getElementById('surpriseCriteria');
  const toggle = document.getElementById('surpriseCriteriaToggle');
  panel.hidden = !panel.hidden;
  toggle.setAttribute('aria-expanded', String(!panel.hidden));
  if(!panel.hidden){
    renderSurpriseCriteria();
    loadSurpriseFacts().catch(e => { console.error(e); surpriseFactsState = 'ready'; renderSurpriseCriteria(); });
  }
}

function handleSurpriseCriteriaClick(e){
  const chip = e.target.closest('[data-criteria]');
  if(!chip || chip.disabled || surpriseSpinning || chip.getAttribute('aria-checked') === 'true') return;
  surpriseCriteria[chip.dataset.criteria] = chip.dataset.value;
  // Une autre source : le genre choisi n'y existe peut-être pas.
  if(chip.dataset.criteria === 'source') surpriseCriteria.genre = '';
  renderSurpriseCriteria();
  startSurpriseDraw();
}

// « Pourquoi ce film » (idée retenue par Flix le 28/10) : durée, genres, note
// TMDB et ce qu'en pensent tes amis, pour décider en deux secondes.
function surpriseWhyText(item, facts){
  const parts = [];
  if(facts){
    if(facts.runtime) parts.push(formatRuntime(facts.runtime));
    const g = facts.genres.map(id => GENRE_MAP[id]).filter(Boolean).slice(0, 2);
    if(g.length) parts.push(g.join(', '));
    if(facts.vote && facts.votes >= 50) parts.push(`TMDB ${getLang() === 'en' ? facts.vote.toFixed(1) : facts.vote.toFixed(1).replace('.', ',')}`);
  }
  return parts.join(' · ');
}

function renderSurpriseWhy(item){
  const el = document.getElementById('surpriseWhy');
  if(!el) return;
  const friends = !item.fromTop ? friendRatingsLabel(item.id) : null;
  const facts = item.tmdbId ? cachedFilmFacts(item.tmdbId) : null;
  const text = surpriseWhyText(item, facts);
  el.innerHTML = `${text ? `<span>${escapeHtml(text)}</span>` : ''}${friends ? `<span class="surprise-why-friends">${escapeHtml(friends)}</span>` : ''}`;
  if(!facts && item.tmdbId){
    fetchFilmFacts(item.tmdbId).then(() => { if(currentSurpriseItem === item) renderSurpriseWhy(item); }).catch(e => console.error(e));
  }
}

// Longueur de la bande et position de la case gagnante dedans — assez de
// recul AVANT (le temps que la décélération se sente vraiment) et assez
// d'images APRÈS (la bande ne s'arrête pas pile au bord du cadre, encore
// un peu de défilement visible une fois le repère atteint).
const ROULETTE_LENGTH = 32;
const ROULETTE_WINNER_INDEX = 24;

function rouletteItemHtml(item){
  return `
    <div class="surprise-roulette-item">
      ${item.posterUrl
        ? `<img src="${escapeHtml(item.posterUrl)}" alt="" loading="lazy">`
        : `<div class="film-poster-placeholder">${FILM_PLACEHOLDER_SVG}</div>`}
    </div>
  `;
}

// pool : la liste dans laquelle tirer (déjà filtrée par l'appelant). Les
// cases autour du tirage sont piochées au hasard dans ce même pool — avec
// une petite liste, le même poster revient plusieurs fois dans la bande,
// sans conséquence (ce n'est QUE le décor du tirage, voir le commentaire
// plus haut).
function buildRouletteStripHtml(pool, winner){
  let html = '';
  for(let i = 0; i < ROULETTE_LENGTH; i++){
    html += rouletteItemHtml(i === ROULETTE_WINNER_INDEX ? winner : pool[Math.floor(Math.random() * pool.length)]);
  }
  return html;
}

// Pas de 2e affiche ici (retour utilisateur : "cropée, moche") — .surprise-
// poster forçait .film-poster (pensé pour une ligne compacte, 52×78) à
// 160px de large SANS redéfinir sa hauteur, donc un cover sur un format
// 2:3 largement écrasé. La bande au-dessus (.surprise-roulette) montre
// déjà une vraie affiche, celle du tirage, en entier et sans ce problème —
// pas la peine d'en remontrer une seconde, moins bonne, juste en dessous.
function renderSurpriseContent(item){
  // Où le regarder : tes abonnements et la plateforme choisie pour le tirage
  // s'il y en a dessus, sinon toutes ses plateformes (même règle que les
  // logos des affiches).
  const services = watchlistServices(item);
  const mine = getMyStreamingServices();
  const picked = document.getElementById('wlProviderFilter').value;
  const preferred = services.filter(s => mine.has(s.key) || s.key === picked);
  const shown = preferred.length ? preferred : services;
  document.getElementById('surpriseContent').innerHTML = `
    <div class="surprise-info">
      <div class="wl-title">${escapeHtml(item.title)}${item.releaseYear ? ` <span class="wl-year">(${item.releaseYear})</span>` : ''}</div>
      ${shown.length ? `<div class="surprise-on">${t('Sur {services}', { services: escapeHtml(shown.map(s => s.name).join(', ')) })}</div>` : ''}
      <div class="surprise-why" id="surpriseWhy"></div>
      ${item.note ? `<div class="wl-note">${escapeHtml(item.note)}</div>` : ''}
    </div>
  `;
  renderSurpriseWhy(item);
  // Un film des « mieux notés » n'est pas encore dans À voir : on l'y ajoute.
  document.getElementById('surpriseRateBtn').textContent = item.fromTop ? t('Ajouter à À voir') : t('Noter maintenant');
}

// Lance un tirage dans pool : construit la bande, l'anime jusqu'au repère
// central, révèle le résultat à l'arrivée. Appelée à l'ouverture ET à
// chaque "Encore un" — un reroll est un tirage comme un autre, pas un cas
// à part.
function spinSurpriseRoulette(pool){
  if(surpriseSpinning) return; // anti double-lancement (boutons désactivés pendant le tirage, filet en plus)
  surpriseSpinning = true;
  currentSurpriseItem = pool[Math.floor(Math.random() * pool.length)];
  // « Pourquoi ce film » prêt à l'arrivée de la bande.
  if(currentSurpriseItem.tmdbId && !cachedFilmFacts(currentSurpriseItem.tmdbId)){
    fetchFilmFacts(currentSurpriseItem.tmdbId).catch(e => console.error(e));
  }

  const content = document.getElementById('surpriseContent');
  const rerollBtn = document.getElementById('surpriseRerollBtn');
  const rateBtn = document.getElementById('surpriseRateBtn');
  document.getElementById('surpriseFooter').hidden = false;
  content.style.display = 'none';
  rerollBtn.disabled = true;
  rateBtn.disabled = true;
  setSurpriseServicesBusy(true);

  const frame = document.getElementById('surpriseRoulette');
  frame.style.display = ''; // cachée par showSurpriseMessage(), à remettre avant de mesurer
  const track = document.getElementById('surpriseRouletteTrack');
  track.innerHTML = buildRouletteStripHtml(pool, currentSurpriseItem);

  // Reset instantané à la position de départ (transition coupée le temps de
  // ce reset) avant de la rejouer — sans ça, un 2e tirage ("Encore un")
  // repartirait de la position d'arrivée du précédent : un balayage parfois
  // très court plutôt que le grand geste voulu à chaque fois.
  track.style.transition = 'none';
  track.style.transform = 'translateX(0)';
  void track.offsetWidth; // force le reflow avant de relire les positions ci-dessous et de relancer la transition

  const winnerEl = track.children[ROULETTE_WINNER_INDEX];
  const itemWidth = winnerEl.getBoundingClientRect().width;
  // Espace entre deux cases consécutives (largeur + gap) — sert de pas pour
  // le tic sonore pendant le défilement (voir la boucle de suivi plus bas) :
  // mesuré sur le vrai rendu, comme le reste de ce calcul, pas recopié du
  // CSS (le seuil mobile change la largeur des cases).
  const itemSpacing = track.children[1].offsetLeft - track.children[0].offsetLeft;
  const viewportWidth = frame.getBoundingClientRect().width;
  // Léger aléa (jamais pile centré sous le repère) : un vrai tirage
  // n'atterrit jamais exactement au même pixel — +/- un quart de la largeur
  // d'une case reste toujours clairement DANS la case gagnante.
  const jitter = (Math.random() - 0.5) * itemWidth * 0.5;
  const targetOffset = winnerEl.offsetLeft + itemWidth / 2 - viewportWidth / 2 + jitter;

  // motionReduced() (js/ui.js) plutôt que prefersReducedMotion()
  // (js/happenings.js, réglage système seul) : la roulette est un élément
  // d'interface normal, pas un easter egg — même helper que le reste des
  // interactions "sérieuses" de js/ui.js (inclinaison des lignes, clin
  // d'œil du logo), qui respecte EN PLUS le réglage propre à Kinet
  // (Paramètres → Réduire les animations).
  const reduced = motionReduced();
  let done = false;
  const finish = () => {
    if(done) return;
    done = true;
    winnerEl.classList.add('winner');
    renderSurpriseContent(currentSurpriseItem);
    content.style.display = '';
    rerollBtn.disabled = false;
    rateBtn.disabled = false;
    surpriseSpinning = false;
    setSurpriseServicesBusy(false);
    playRouletteWin();
  };

  requestAnimationFrame(() => {
    track.style.transition = reduced ? 'none' : '';
    track.style.transform = `translateX(${-targetOffset}px)`;
    // Filet (même principe que closeOverlay(), js/ui.js) : transitionend ne
    // se déclenche jamais pour une transition coupée (reduced:'none',
    // transition:none), le setTimeout est alors le SEUL signal de fin.
    track.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, (reduced ? 0 : 5000) + 200);

    // Tic sonore façon ouverture de caisse (retour utilisateur) — un tic à
    // chaque case qui franchit le repère, voir playRouletteTick()
    // (js/sound.js). Lu sur la VRAIE position interpolée de la transition
    // en cours (getComputedStyle().transform, mis à jour par le navigateur
    // à chaque frame pendant l'animation) plutôt qu'un minuteur à part :
    // le tempo suit alors tout seul la décélération réelle de la bande
    // (rafale au départ, tics isolés à l'arrivée), sans dupliquer la
    // courbe cubic-bezier ici. Sautée entièrement sous reduced (pas de
    // défilement à accompagner, juste le son d'arrivée).
    if(!reduced){
      let lastTickIndex = null;
      const tick = () => {
        if(done) return;
        const match = getComputedStyle(track).transform.match(/matrix\(([^)]+)\)/);
        const tx = match ? parseFloat(match[1].split(',')[4]) : 0;
        const idx = Math.round(-tx / itemSpacing);
        if(idx !== lastTickIndex){
          lastTickIndex = idx;
          playRouletteTick();
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  });
}

function openSurprise(){
  if(watchlist.length === 0){
    showToast(t("Ta watchlist est vide. Ajoute un film d'abord"));
    return;
  }
  surpriseWaitingProviders = false;
  surpriseServicesExpanded = false;
  document.getElementById('surpriseCriteria').hidden = true;
  document.getElementById('surpriseCriteriaToggle').setAttribute('aria-expanded', 'false');
  openOverlay('surpriseOverlay');
  const pref = getSurpriseServicePref();
  if(pref && !watchlistProvidersReady){
    surpriseWaitingProviders = true;
    renderSurpriseServices();
    showSurpriseMessage(surpriseWaitText());
    return;
  }
  if(watchlistProvidersReady) applySurpriseService(pref || document.getElementById('wlProviderFilter').value);
  startSurpriseDraw();
}

document.getElementById('wlSurpriseBtn').addEventListener('click', openSurprise);
document.getElementById('surpriseServices').addEventListener('click', handleSurpriseServiceClick);
document.getElementById('closeSurprise').addEventListener('click', () => closeOverlay('surpriseOverlay'));
document.getElementById('surpriseOverlay').addEventListener('click', (e) => {
  if(e.target.id === 'surpriseOverlay') closeOverlay('surpriseOverlay');
});
document.getElementById('surpriseRerollBtn').addEventListener('click', startSurpriseDraw);
document.getElementById('surpriseRateBtn').addEventListener('click', async () => {
  const item = currentSurpriseItem;
  if(item && item.fromTop){
    await addStreamingTopToWatchlist(item.tmdbId); // js/streamingTop.js
    closeOverlay('surpriseOverlay');
    return;
  }
  closeOverlay('surpriseOverlay', () => startRatingFromWatchlist(item));
});
document.getElementById('surpriseCriteriaToggle').addEventListener('click', toggleSurpriseCriteria);
document.getElementById('surpriseCriteria').addEventListener('click', handleSurpriseCriteriaClick);

// --- Recherche TMDB pour le formulaire d'ajout rapide ---
// Le champ "Titre du film" fait aussi office de recherche (debounce pendant
// la frappe), comme dans le formulaire principal — voir js/tmdb.js.

let wlTmdbSearchTimer = null;

function renderWlTmdbResults(results){
  const wrap = document.getElementById('wlTmdbResults');
  if(!results.length){
    wrap.innerHTML = `<div class="tmdb-empty">${t('Aucun résultat.')}</div>`;
    return;
  }
  wrap.innerHTML = '';
  results.forEach(r => {
    const year = r.release_date ? r.release_date.slice(0, 4) : '?';
    const poster = r.poster_path ? TMDB_IMG_BASE + r.poster_path : null;
    const item = document.createElement('div');
    item.className = 'tmdb-result';
    item.innerHTML = `
      ${poster ? `<img loading="lazy" decoding="async" src="${escapeHtml(poster)}" alt="">` : `<div class="tmdb-poster-placeholder">${FILM_PLACEHOLDER_SVG}</div>`}
      <div class="tmdb-result-info">
        <div class="tmdb-result-title">${escapeHtml(r.title)}</div>
        <div class="tmdb-result-year">${year}</div>
      </div>
    `;
    item.addEventListener('mousedown', (e) => { e.preventDefault(); selectWlTmdbResult(r); });
    wrap.appendChild(item);
  });
}

function selectWlTmdbResult(r){
  wlTmdbSelected = {
    tmdb_id: r.id,
    poster_url: r.poster_path ? TMDB_IMG_BASE + r.poster_path : null,
    overview: r.overview || null,
    release_year: r.release_date ? parseInt(r.release_date.slice(0, 4), 10) : null,
    // Date complète (migrations/025) — voir js/upcoming.js.
    release_date: r.release_date || null,
    title: r.title,
    original_title: r.original_title && r.original_title !== r.title ? r.original_title : null
  };
  document.getElementById('wlTitleInput').value = r.title;
  document.getElementById('wlTmdbResults').innerHTML = '';
  updateWlTmdbSelectedUI();
}

function clearWlTmdbSelection(){
  wlTmdbSelected = null;
  updateWlTmdbSelectedUI();
}

function updateWlTmdbSelectedUI(){
  const box = document.getElementById('wlTmdbSelected');
  const img = document.getElementById('wlTmdbSelectedPoster');
  if(!wlTmdbSelected){
    box.style.display = 'none';
    return;
  }
  box.style.display = '';
  img.src = wlTmdbSelected.poster_url || '';
  img.style.display = wlTmdbSelected.poster_url ? '' : 'none';
  document.getElementById('wlTmdbSelectedTitle').textContent =
    wlTmdbSelected.title + (wlTmdbSelected.release_year ? ` (${wlTmdbSelected.release_year})` : '');
}

async function handleWlTmdbSearch(query){
  const wrap = document.getElementById('wlTmdbResults');
  wrap.innerHTML = `<div class="tmdb-empty">${t('Recherche…')}</div>`;
  try{
    const results = await searchTmdb(query);
    renderWlTmdbResults(results);
  }catch(e){
    wrap.innerHTML = `<div class="tmdb-empty">${escapeHtml(e.message)}</div>`;
    console.error(e);
  }
}

document.getElementById('watchlistBtn').addEventListener('click', goToWatchlist);
{
  const wlAddBtn = document.getElementById('wlAddBtn');
  wlAddBtn.addEventListener('click', withSubmitGuard(wlAddBtn, handleAddToWatchlist));
}
document.getElementById('wlTitleInput').addEventListener('input', () => {
  clearTimeout(wlTmdbSearchTimer);
  const query = document.getElementById('wlTitleInput').value.trim();
  if(query.length < 2){
    document.getElementById('wlTmdbResults').innerHTML = '';
    return;
  }
  wlTmdbSearchTimer = setTimeout(() => handleWlTmdbSearch(query), 350);
});
document.getElementById('wlTitleInput').addEventListener('blur', () => {
  setTimeout(() => { document.getElementById('wlTmdbResults').innerHTML = ''; }, 150);
});
document.getElementById('wlTmdbClearBtn').addEventListener('click', clearWlTmdbSelection);
document.getElementById('wlAddCancel').addEventListener('click', closeWatchlistManualAdd);
// La liste suit la recherche (les suggestions, elles, sont dans js/globalSearch.js).
document.getElementById('wlSearch').addEventListener('input', renderWatchlist);
document.getElementById('wlProviderFilter').addEventListener('change', onWatchlistProviderFilterChange);
document.getElementById('wlSubsDone').addEventListener('click', closeMyServicesPanel);
document.getElementById('wlSubsChips').addEventListener('click', handleMyServiceChipClick);
document.getElementById('wlArrivals').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tmdb]');
  if(btn) goToFilmDetail(Number(btn.dataset.tmdb));
});
