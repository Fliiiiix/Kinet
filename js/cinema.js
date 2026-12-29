// --- Au cinéma (#/cinema) ---
// Demande de Flix, 30/12 : « les films en ce moment au cinéma » et « quand le
// film et où dans les cinémas à côté la séance va passer ». Page jumelle de
// Bientôt (interrupteur dans le titre) : les films à l'affiche, les cinémas les
// plus proches, les prochaines sorties en salle.
//
// Les heures des séances ne peuvent pas s'afficher dans Kinet : aucune source
// officielle ne les donne gratuitement (vérifié le 30/12, premier service payant
// à 149 € par mois), et recopier un site d'horaires est exclu. « Séances » ouvre
// donc la page du film sur AlloCiné, ou une recherche pour un cinéma précis.
//
// Cinémas : data/cinemas-fr.json (OpenStreetMap, scripts/build-cinemas.js),
// France seulement. La distance se calcule sur l'appareil : la position donnée
// par le navigateur ne part nulle part. Une ville tapée est cherchée dans
// l'annuaire officiel des communes (geo.api.gouv.fr).

const CINEMAS_FILE = 'data/cinemas-fr.json?v=20261230';
const CINEMA_PLACE_KEY = 'kinetCinemaPlace'; // { label, lat, lon }, sur cet appareil
const CINEMA_MAX_KM = 60;
const CINEMA_NEAR_MAX = 6;
const NOW_PLAYING_FIRST = 12;
const NOW_PLAYING_TTL_MS = 60 * 60 * 1000;
// « Séances » sur un film d'À voir, dans Bientôt : d'une semaine avant sa sortie
// (les salles publient leurs horaires) à deux mois après.
const SHOWTIMES_BEFORE_DAYS = 7;
const SHOWTIMES_AFTER_DAYS = 60;

let nowPlaying = [];
let nowPlayingCache = null; // { t, region, results }
let nowPlayingAll = false;  // « Voir les autres » déplié
let cinemaList = null;      // [nom, commune, lat, lon, site][]
let cinemaListLoad = null;
const allocineIds = new Map(); // tmdbId -> id AlloCiné, ou null

// --- Films à l'affiche ---
async function loadNowPlaying(){
  const region = getWatchRegion();
  if(!nowPlayingCache || nowPlayingCache.region !== region || Date.now() - nowPlayingCache.t > NOW_PLAYING_TTL_MS){
    const pages = await Promise.all([1, 2].map(async page => {
      const res = await fetch(`https://api.themoviedb.org/3/movie/now_playing?language=${tmdbLang()}&region=${region}&page=${page}`, {
        headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
      });
      if(!res.ok) throw new Error(t('Erreur TMDB ({status})', { status: res.status }));
      return (await res.json()).results || [];
    }));
    nowPlayingCache = { t: Date.now(), region, results: pages.flat() };
  }
  nowPlaying = pickNowPlaying(nowPlayingCache.results, upcomingToday());
}

// Sans doublon ni film à venir, les plus demandés d'abord.
function pickNowPlaying(results, today){
  const seen = new Set();
  return (results || [])
    .filter(m => m.release_date && upcomingParseDay(m.release_date) <= today && !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
}

// « Vu, 4.5 », « Vu », « Dans À voir », sinon la date de sortie.
function nowPlayingStatus(movie, today){
  const film = films.find(f => f.tmdbId === movie.id);
  if(film){
    const note = getDisplayNote(film);
    return { text: note === null ? t('Vu') : t('Vu, {note}', { note: note.toFixed(1) }), mine: true };
  }
  if(watchlist.some(w => w.tmdbId === movie.id)) return { text: t('Dans À voir'), mine: true };
  return { text: t('Sorti le {label}', { label: upcomingPastLabel(upcomingParseDay(movie.release_date), today) }), mine: false };
}

// --- Cinémas à côté ---
function loadCinemas(){
  if(cinemaList) return Promise.resolve(cinemaList);
  if(!cinemaListLoad){
    cinemaListLoad = fetch(CINEMAS_FILE)
      .then(res => { if(!res.ok) throw new Error(`cinemas ${res.status}`); return res.json(); })
      .then(list => { cinemaList = list; return list; })
      .catch(e => { cinemaListLoad = null; throw e; });
  }
  return cinemaListLoad;
}

function getCinemaPlace(){
  try{
    const p = JSON.parse(localStorage.getItem(CINEMA_PLACE_KEY));
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null;
  }catch(e){ return null; }
}
function setCinemaPlace(place){
  try{ localStorage.setItem(CINEMA_PLACE_KEY, JSON.stringify(place)); }catch(e){}
}

// Distance à vol d'oiseau, en km.
function distanceKm(lat1, lon1, lat2, lon2){
  const rad = (d) => d * Math.PI / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}
function distanceLabel(km){
  if(km < 1) return t('{n} m', { n: Math.max(100, Math.round(km * 10) * 100) });
  return t('{n} km', { n: km.toLocaleString(kinetLocale(), { maximumFractionDigits: km < 10 ? 1 : 0 }) });
}

function nearestCinemas(list, place, max = CINEMA_NEAR_MAX){
  return (list || [])
    .map(([name, town, lat, lon, site]) => ({ name, town, site, km: distanceKm(place.lat, place.lon, lat, lon) }))
    .filter(c => c.km <= CINEMA_MAX_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, max);
}

const cinemasCovered = () => getWatchRegion() === 'FR';

// --- Où es-tu ? --- Le même bloc sur la page et dans la fenêtre « Séances ».
function cinemaPlaceHtml(){
  const place = getCinemaPlace();
  if(place){
    return `<p class="ci-place">${t('Près de {place}', { place: `<b>${escapeHtml(place.label)}</b>` })} <button type="button" class="ci-link" data-ci-change>${t('Changer')}</button></p>`;
  }
  return cinemaPlaceFormHtml();
}
function cinemaPlaceFormHtml(){
  return `
    <div class="ci-form">
      <div class="ci-form-row">
        <input type="text" data-ci-town placeholder="${t('Ta ville ou ton code postal')}" aria-label="${t('Ta ville ou ton code postal')}" autocomplete="off">
        <button type="button" class="fr-line-btn" data-ci-locate>${t('Utiliser ma position')}</button>
      </div>
      <div class="ci-towns" data-ci-towns></div>
      <p class="ci-hint" data-ci-msg>${t('Ta position reste sur cet appareil.')}</p>
    </div>`;
}

async function searchTowns(raw){
  const q = raw.trim();
  const by = /^\d{5}$/.test(q) ? `codePostal=${q}` : `nom=${encodeURIComponent(q)}`;
  const res = await fetch(`https://geo.api.gouv.fr/communes?${by}&fields=nom,centre,departement&boost=population&limit=5`);
  if(!res.ok) throw new Error(`communes ${res.status}`);
  return (await res.json()).filter(c => c.centre && c.centre.coordinates).map(c => ({
    label: c.nom, sub: c.departement ? c.departement.nom : '', lat: c.centre.coordinates[1], lon: c.centre.coordinates[0]
  }));
}

function wireCinemaPlace(root, onChange){
  const change = root.querySelector('[data-ci-change]');
  if(change){
    change.addEventListener('click', () => {
      const box = change.closest('.ci-place');
      box.insertAdjacentHTML('afterend', cinemaPlaceFormHtml());
      box.remove();
      wireCinemaPlace(root, onChange);
      root.querySelector('[data-ci-town]').focus();
    });
    return;
  }
  const input = root.querySelector('[data-ci-town]');
  if(!input) return;
  const towns = root.querySelector('[data-ci-towns]');
  const msg = root.querySelector('[data-ci-msg]');
  const choose = (place) => { setCinemaPlace(place); onChange(); };
  let timer = null;
  let found = [];
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const raw = input.value.trim();
    if(raw.length < 2){ towns.innerHTML = ''; found = []; return; }
    timer = setTimeout(async () => {
      let list = [];
      try{
        list = await searchTowns(raw);
      }catch(e){
        console.error(e);
        msg.textContent = t('Recherche de ville indisponible, réessaie.');
        return;
      }
      if(input.value.trim() !== raw) return; // la frappe a continué
      found = list;
      towns.innerHTML = found.length
        ? found.map((c, i) => `<button type="button" class="ci-town" data-ci-pick="${i}"><b>${escapeHtml(c.label)}</b> ${escapeHtml(c.sub)}</button>`).join('')
        : `<p class="ci-hint">${t('Aucune ville trouvée.')}</p>`;
    }, 300);
  });
  input.addEventListener('keydown', (e) => {
    if(e.key === 'Enter' && found[0]){ e.preventDefault(); choose({ label: found[0].label, lat: found[0].lat, lon: found[0].lon }); }
  });
  towns.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ci-pick]');
    const c = btn && found[parseInt(btn.dataset.ciPick, 10)];
    if(c) choose({ label: c.label, lat: c.lat, lon: c.lon });
  });
  root.querySelector('[data-ci-locate]').addEventListener('click', () => {
    if(!navigator.geolocation){ msg.textContent = t('Position indisponible ici. Tape ta ville à la place.'); return; }
    msg.textContent = t('Recherche de ta position…');
    navigator.geolocation.getCurrentPosition(
      // Arrondie au kilomètre près : bien assez pour trier des cinémas.
      (pos) => choose({ label: t('ta position'), lat: Math.round(pos.coords.latitude * 100) / 100, lon: Math.round(pos.coords.longitude * 100) / 100 }),
      () => { msg.textContent = t('Position indisponible ici. Tape ta ville à la place.'); },
      { timeout: 10000, maximumAge: 10 * 60 * 1000 }
    );
  });
}

function cinemaRowHtml(cinema, href, action){
  const tag = href ? 'a' : 'div';
  return `<${tag} class="ci-row"${href ? ` href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"` : ''}>
      <span class="ci-main"><b>${escapeHtml(cinema.name)}</b><span>${escapeHtml(cinema.town)} · ${distanceLabel(cinema.km)}</span></span>
      ${href ? `<span class="ci-go">${action}</span>` : ''}
    </${tag}>`;
}
const CINEMA_SOURCE = () => `<p class="ci-hint">${t('Cinémas : © les contributeurs d’OpenStreetMap')}</p>`;

// hrefOf(cinema) : où mène chaque ligne ('' : nulle part).
async function fillNearbyCinemas(el, hrefOf, action, max){
  const place = getCinemaPlace();
  if(!place){ el.innerHTML = ''; return; }
  let near;
  try{
    near = nearestCinemas(await loadCinemas(), place, max);
  }catch(e){
    console.error(e);
    el.innerHTML = `<div class="empty-state">${t('Liste des cinémas indisponible, réessaie.')}</div>`;
    return;
  }
  el.innerHTML = near.length
    ? near.map(c => cinemaRowHtml(c, hrefOf(c), action)).join('') + CINEMA_SOURCE()
    : `<div class="empty-state">${t('Aucun cinéma à moins de {n} km.', { n: CINEMA_MAX_KM })}</div>`;
}

// --- Séances d'un film ---
const webSearchUrl = (words) => `https://www.google.com/search?q=${encodeURIComponent(words)}`;

// Fiche AlloCiné du film : TMDB donne sa fiche Wikidata, qui donne son numéro.
async function fetchAllocineId(tmdbId){
  if(allocineIds.has(tmdbId)) return allocineIds.get(tmdbId);
  const res = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}/external_ids`, {
    headers: { 'Authorization': `Bearer ${TMDB_API_KEY}`, 'Accept': 'application/json' }
  });
  if(!res.ok) throw new Error(`external_ids ${res.status}`);
  const entity = (await res.json()).wikidata_id;
  let id = null;
  if(/^Q\d+$/.test(entity || '')){
    const wd = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${entity}&property=P1265&format=json&origin=*`);
    if(!wd.ok) throw new Error(`wikidata ${wd.status}`);
    const claim = (((await wd.json()).claims || {}).P1265 || [])[0];
    const value = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value;
    if(/^\d+$/.test(value || '')) id = value;
  }
  allocineIds.set(tmdbId, id);
  return id;
}

// releaseDate : « AAAA-MM-JJ ». Bouton utile seulement autour de la sortie.
function hasShowtimes(releaseDate, today){
  if(!releaseDate) return false;
  const days = upcomingDaysBetween(upcomingParseDay(releaseDate), today);
  return days >= -SHOWTIMES_BEFORE_DAYS && days <= SHOWTIMES_AFTER_DAYS;
}
function showtimesButtonHtml(tmdbId, title){
  return `<button type="button" class="up-add" data-showtimes="${tmdbId}" aria-label="${escapeHtml(t('Séances de {title}', { title }))}">${t('Séances')}</button>`;
}

let showtimesFilm = null; // { tmdbId, title, posterUrl }

function openShowtimes(film){
  showtimesFilm = film;
  const poster = document.getElementById('showtimesPoster');
  poster.hidden = !film.posterUrl;
  if(film.posterUrl) poster.src = film.posterUrl;
  document.getElementById('showtimesTitle').textContent = film.title;
  // Lien de secours tout de suite ; remplacé par la page du film sur AlloCiné
  // dès qu'on la connaît (France).
  const main = document.getElementById('showtimesMain');
  const place = getCinemaPlace();
  main.href = webSearchUrl(`${film.title} ${t('séances cinéma')}${cinemasCovered() && place && place.label !== t('ta position') ? ` ${place.label}` : ''}`);
  main.textContent = t('Voir les horaires sur Google');
  if(cinemasCovered()){
    fetchAllocineId(film.tmdbId).then(id => {
      if(!id || showtimesFilm !== film) return;
      main.href = `https://www.allocine.fr/seance/film-${id}/`;
      main.textContent = t('Voir les horaires sur AlloCiné');
    }).catch(e => console.error(e));
  }
  renderShowtimesCinemas();
  openOverlay('showtimesOverlay');
}

function renderShowtimesCinemas(){
  const box = document.getElementById('showtimesNear');
  if(!cinemasCovered()){ box.innerHTML = ''; return; }
  box.innerHTML = `<h3 class="up-label">${t('Dans les cinémas à côté')}</h3>${cinemaPlaceHtml()}<div data-ci-list></div>`;
  wireCinemaPlace(box, renderShowtimesCinemas);
  const film = showtimesFilm;
  fillNearbyCinemas(box.querySelector('[data-ci-list]'),
    (c) => webSearchUrl(`${film.title} ${t('séances cinéma')} ${c.name} ${c.town}`), t('Horaires'), 5);
}

function closeShowtimes(){
  closeOverlay('showtimesOverlay');
}

// --- La page ---
function renderCinemaNow(){
  const today = upcomingToday();
  const shown = nowPlayingAll ? nowPlaying : nowPlaying.slice(0, NOW_PLAYING_FIRST);
  const el = document.getElementById('cinemaNow');
  if(!nowPlaying.length){
    el.innerHTML = `<div class="empty-state">${t('Films à l’affiche indisponibles pour l’instant. Réessaie plus tard.')}</div>`;
    return;
  }
  const rest = nowPlaying.length - shown.length;
  el.innerHTML = `<div class="ci-grid">${shown.map(m => {
    const status = nowPlayingStatus(m, today);
    return `
      <div class="ci-film">
        <div class="fr-poster" data-ci-film="${m.id}">
          <div class="fr-poster-img">${m.poster_path ? `<img src="${TMDB_IMG_BASE + m.poster_path}" alt="" loading="lazy">` : FILM_PLACEHOLDER_SVG}</div>
          <div class="ci-title">${escapeHtml(m.title)}</div>
          <div class="fr-poster-sub${status.mine ? ' is-mine' : ''}">${escapeHtml(status.text)}</div>
        </div>
        ${showtimesButtonHtml(m.id, m.title)}
      </div>`;
  }).join('')}</div>${rest > 0 ? `<button type="button" class="ci-link" id="cinemaMoreBtn">${tn(rest, 'Voir {n} autre film', 'Voir les {n} autres films')}</button>` : ''}`;
  el.querySelectorAll('[data-ci-film]').forEach(card => makeRowClickable(card, () => goToFilmDetail(parseInt(card.dataset.ciFilm, 10))));
  el.querySelectorAll('[data-showtimes]').forEach(btn => btn.addEventListener('click', () => {
    const m = nowPlaying.find(x => x.id === parseInt(btn.dataset.showtimes, 10));
    if(m) openShowtimes({ tmdbId: m.id, title: m.title, posterUrl: m.poster_path ? TMDB_IMG_BASE + m.poster_path : null });
  }));
  const more = document.getElementById('cinemaMoreBtn');
  if(more) more.addEventListener('click', () => { nowPlayingAll = true; renderCinemaNow(); });
}

function renderCinemaNear(){
  const section = document.getElementById('cinemaNearSection');
  section.style.display = cinemasCovered() ? '' : 'none';
  if(!cinemasCovered()) return;
  const box = document.getElementById('cinemaNear');
  box.innerHTML = `${cinemaPlaceHtml()}<div data-ci-list></div>`;
  wireCinemaPlace(box, renderCinemaNear);
  fillNearbyCinemas(box.querySelector('[data-ci-list]'),
    (c) => c.site || webSearchUrl(`${c.name} ${c.town} ${t('séances cinéma')}`), t('Programme'), CINEMA_NEAR_MAX);
}

// Prochaines sorties en salle (loadUpcomingCinema(), js/upcoming.js).
function renderCinemaSoon(){
  const today = upcomingToday();
  const el = document.getElementById('cinemaSoon');
  document.getElementById('cinemaSoonSection').style.display = upcomingCinema.length ? '' : 'none';
  const soon = upcomingCinema.slice().sort((a, b) => a.release_date.localeCompare(b.release_date));
  el.innerHTML = soon.map((movie, i) => {
    const added = upcomingCinemaAdded.has(movie.id);
    return upcomingRowHtml({
      type: 'cinema', title: movie.title,
      posterUrl: movie.poster_path ? TMDB_IMG_BASE + movie.poster_path : null,
      sub: movie.why || '',
      when: upcomingFutureLabel(upcomingParseDay(movie.release_date), today)
    }, i, { add: `<button type="button" class="up-add${added ? ' is-added' : ''}" data-cinema-add="${movie.id}"${added ? ' disabled' : ''}>${added ? t('Dans À voir') : t('+ À voir')}</button>` });
  }).join('');
  el.querySelectorAll('.up-row').forEach((row, i) => makeRowClickable(row, (e) => {
    if(e.target.closest('[data-cinema-add]')) return;
    goToFilmDetail(soon[i].id);
  }));
  el.querySelectorAll('[data-cinema-add]').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    addCinemaToWatchlist(parseInt(btn.dataset.cinemaAdd, 10), btn);
  }));
}

function renderCinema(){
  const region = getWatchRegion();
  document.getElementById('cinemaRegion').textContent = region === 'FR' ? '' : watchRegionName(region);
  renderCinemaNow();
  renderCinemaNear();
  renderCinemaSoon();
}

async function openCinema(){
  nowPlayingAll = false;
  document.getElementById('cinemaNow').innerHTML = skeletonRows(4);
  document.getElementById('cinemaSoon').innerHTML = '';
  renderCinemaNear();
  await Promise.all([
    watchlist.length === 0 ? loadWatchlist() : Promise.resolve(),
    loadNowPlaying().catch(e => { console.error(e); nowPlaying = []; }),
    loadUpcomingCinema().catch(e => { console.error(e); upcomingCinema = []; })
  ]);
  if(parseRoute().name === 'cinema') renderCinema();
}

document.getElementById('closeShowtimes').addEventListener('click', closeShowtimes);
document.getElementById('showtimesOverlay').addEventListener('click', (e) => {
  if(e.target.id === 'showtimesOverlay') closeShowtimes();
});
// Interrupteur Bientôt · Au cinéma dans le titre, comme Amis · Groupes · Listes.
document.querySelectorAll('.catalog-switch-btn[data-soon]').forEach(btn => {
  const other = () => { if(btn.dataset.soon === 'cinema') goToCinema(); else goToUpcoming(); };
  btn.addEventListener('click', () => { if(!btn.classList.contains('is-active')) other(); });
  btn.addEventListener('keydown', (e) => {
    if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    if(btn.dataset.soon === 'cinema') goToUpcoming(); else goToCinema();
  });
});
