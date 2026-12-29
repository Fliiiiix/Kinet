// --- Paramètres (#/parametres) ---
// Draft Profil du 15/10 (choix de Flix) : une vraie page aux rangées du
// Profil, rangée par thème (Apparence, Sons, À voir, Confidentialité,
// Données, Aide, Compte), à la place de la fenêtre aux pictos colorés. Les
// commandes d'origine y vivent avec leurs ids : sound.js (#soundToggle,
// #soundVolume), ui.js (#reduceMotionToggle), onboarding.js
// (#replayOnboardingBtn), pwa.js (#installSectionContent) et auth.js
// (#logoutBtn, #deleteAccountBtn) restent branchés dessus. Ce fichier ne
// fait que remplir la page et brancher ce qui est nouveau (thème en trois
// choix, abonnements, profil partagé, données).
//
// #openSettingsBtn (dans #profileOverlay, masqué) reste le point d'entrée
// relayé par la rangée « Paramètres » du Profil : il mène désormais ici.

function goToSettings(){ location.hash = '#/parametres'; }

function renderSettingsThemeChoice(){
  const choice = getThemeChoice();
  document.querySelectorAll('#settingsPage [data-theme-choice]').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.themeChoice === choice));
  });
}

// Couleurs : chaque pastille porte son nom, celui du choix s'écrit sous le titre.
function renderSettingsMoodChoice(){
  const mood = getMood();
  document.querySelectorAll('#settingsPage [data-mood-choice]').forEach(btn => {
    const on = btn.dataset.moodChoice === mood;
    btn.setAttribute('aria-checked', String(on));
    if(on) document.getElementById('settingsMoodSub').textContent = btn.getAttribute('aria-label');
  });
}

function renderSettingsVolumeRow(){
  document.getElementById('settingsVolumeRow').hidden = !getSoundEnabled();
}

// « Netflix, Canal+, Prime Video » : les clés sont en minuscules (voir
// groupStreamingServices(), js/watchlist.js), on remet les majuscules.
function settingsServiceLabel(key){
  return String(key).replace(/(^|[\s-])(\S)/g, (m, sep, c) => sep + c.toUpperCase());
}

function renderSettingsSubs(){
  const mine = Array.from(getMyStreamingServices()).sort((a, b) => a.localeCompare(b, kinetLocale()));
  document.getElementById('settingsSubsSub').textContent = mine.length
    ? mine.map(settingsServiceLabel).join(', ')
    : t('Aucun : toutes les plateformes s’affichent sur tes affiches');
}

// --- Pays des plateformes (getWatchRegion(), js/tmdb.js) --- Une ligne
// « Pays · France › » ; au toucher, une recherche et quelques pays juste en
// dessous, aux couleurs de Kinet (retour de Flix, 27/10 : la liste déroulante
// du navigateur était illisible et ses 139 pays longs à parcourir).
// Sans recherche : le pays choisi puis les plus probables pour Kinet.
const SETTINGS_REGION_SUGGESTED = ['FR', 'BE', 'CH', 'CA', 'LU', 'ZA', 'GB', 'US'];
const SETTINGS_REGION_MAX = 8;

const regionSearchKey = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function settingsRegionMatches(query){
  const q = regionSearchKey(query.trim());
  const current = getWatchRegion();
  if(!q){
    return [current, ...SETTINGS_REGION_SUGGESTED.filter(c => c !== current)].slice(0, SETTINGS_REGION_MAX);
  }
  return WATCH_REGIONS
    .map(code => ({ code, key: regionSearchKey(watchRegionName(code)) }))
    .filter(r => r.key.includes(q) || r.code.toLowerCase() === q)
    // Le nom qui commence par la recherche d'abord (« su » : Suède avant Afrique du Sud).
    .sort((a, b) => (b.key.startsWith(q) - a.key.startsWith(q)) || a.key.localeCompare(b.key, kinetLocale()))
    .slice(0, SETTINGS_REGION_MAX)
    .map(r => r.code);
}

function renderSettingsRegionList(){
  const list = document.getElementById('settingsRegionList');
  const codes = settingsRegionMatches(document.getElementById('settingsRegionSearch').value);
  const current = getWatchRegion();
  list.innerHTML = codes.length
    ? codes.map(code => `<button type="button" class="st-region-opt" role="option" data-region="${code}" aria-selected="${code === current}">${escapeHtml(watchRegionName(code))}</button>`).join('')
    : `<p class="st-region-empty">${t('Aucun pays de ce nom.')}</p>`;
}

function renderSettingsRegion(){
  document.getElementById('settingsRegionVal').textContent = watchRegionName(getWatchRegion());
}

function toggleSettingsRegionPanel(open){
  const panel = document.getElementById('settingsRegionPanel');
  const btn = document.getElementById('settingsRegionBtn');
  const show = typeof open === 'boolean' ? open : panel.hidden;
  panel.hidden = !show;
  btn.setAttribute('aria-expanded', String(show));
  if(show){
    const search = document.getElementById('settingsRegionSearch');
    search.value = '';
    renderSettingsRegionList();
    search.focus();
  }
}

function chooseSettingsRegion(code){
  setWatchRegion(code);
  renderSettingsRegion();
  toggleSettingsRegionPanel(false);
  document.getElementById('settingsRegionBtn').focus();
  showToast(t('Plateformes : {country}', { country: watchRegionName(getWatchRegion()) }));
}

// --- Langue (Kinet en anglais, 06/12) --- Auto · Français · English, comme le
// thème. Les deux langues s'écrivent dans leur propre langue. Changer recharge
// la page : tout se redessine dans la nouvelle langue, TMDB compris.
function renderSettingsLang(){
  const row = document.getElementById('settingsLangRow');
  row.hidden = !isLangSettingVisible();
  const choice = getLangChoice();
  document.querySelectorAll('#settingsPage [data-lang-choice]').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.langChoice === choice));
  });
}

function chooseSettingsLang(choice){
  const changed = setLangChoice(choice);
  renderSettingsLang();
  if(!changed) return;
  // Partage le choix avant de recharger (js/prefsSync.js), sans l'attendre longtemps.
  const push = typeof pushLocalPrefs === 'function' ? pushLocalPrefs().catch(() => {}) : Promise.resolve();
  Promise.race([push, new Promise(r => setTimeout(r, 1500))]).then(() => location.reload());
}

function renderSettingsPublic(){
  const on = !!(currentProfile && currentProfile.public_profile);
  document.getElementById('settingsPublicToggle').checked = on;
  document.getElementById('settingsPublicSub').textContent = on
    ? t('Visible avec ton lien, sans tes films privés ni tes commentaires')
    : t('Personne ne peut le voir');
}

// Appelée par renderRoute() (js/router.js).
function openSettingsPage(){
  renderSettingsThemeChoice();
  renderSettingsMoodChoice();
  renderSettingsLang();
  document.getElementById('reduceMotionToggle').checked = getReduceMotion();
  document.getElementById('soundToggle').checked = getSoundEnabled();
  renderSettingsVolumeRow();
  renderSettingsSubs();
  renderSettingsOffline(); // js/offlinePrep.js
  renderSettingsRegion();
  toggleSettingsRegionPanel(false);
  renderSettingsPublic();
  // Installation en app (js/pwa.js) : reconstruite à chaque ouverture, le
  // prompt natif peut être devenu disponible depuis la dernière fois.
  updateInstallUI();
}

// Ancienne fenêtre, plus jamais ouverte : gardée pour ses ids
// (#lightThemeToggle, #openHeaderOrderBtn) lus au chargement par js/ui.js.
function openSettingsModal(){ goToSettings(); }
function closeSettingsModal(){ closeOverlay('settingsOverlay'); }

document.getElementById('openSettingsBtn').addEventListener('click', () => {
  closeProfileModal();
  goToSettings();
});
document.getElementById('closeSettings').addEventListener('click', closeSettingsModal);
document.getElementById('settingsPageBack').addEventListener('click', () => returnToProfile());

document.querySelectorAll('#settingsPage [data-theme-choice]').forEach(btn => {
  btn.addEventListener('click', () => {
    setTheme(btn.dataset.themeChoice);
    renderSettingsThemeChoice();
  });
});
document.querySelectorAll('#settingsPage [data-mood-choice]').forEach(btn => {
  btn.addEventListener('click', () => {
    setMood(btn.dataset.moodChoice);
    renderSettingsMoodChoice();
  });
});
document.querySelectorAll('#settingsPage [data-lang-choice]').forEach(btn => {
  btn.addEventListener('click', () => chooseSettingsLang(btn.dataset.langChoice));
});
// sound.js enregistre le choix ; ici, seulement montrer ou cacher le volume.
document.getElementById('soundToggle').addEventListener('change', renderSettingsVolumeRow);

// « Mes abonnements » : le choix se fait là où sont les plateformes, sur À
// voir, dans le panneau déjà en place. On y va et on l'ouvre.
document.getElementById('settingsSubsBtn').addEventListener('click', () => {
  goToWatchlist();
  if(typeof openMyServicesPanelWhenReady === 'function') openMyServicesPanelWhenReady();
});

// Pris en compte à la prochaine lecture des plateformes (À voir, fiche,
// Bientôt) : le cache est rangé par pays (fetchWatchProviders(), js/tmdb.js).
document.getElementById('settingsRegionBtn').addEventListener('click', () => toggleSettingsRegionPanel());
document.getElementById('settingsRegionSearch').addEventListener('input', renderSettingsRegionList);
document.getElementById('settingsRegionSearch').addEventListener('keydown', (e) => {
  if(e.key === 'Enter'){
    e.preventDefault();
    const first = settingsRegionMatches(e.target.value)[0];
    if(first) chooseSettingsRegion(first);
  }else if(e.key === 'Escape'){
    e.preventDefault();
    toggleSettingsRegionPanel(false);
    document.getElementById('settingsRegionBtn').focus();
  }
});
document.getElementById('settingsRegionList').addEventListener('click', (e) => {
  const opt = e.target.closest('[data-region]');
  if(opt) chooseSettingsRegion(opt.dataset.region);
});

document.getElementById('settingsPublicToggle').addEventListener('change', async (e) => {
  const on = e.target.checked;
  const ok = await savePublicProfile(on);
  if(!ok) e.target.checked = !on;
  renderSettingsPublic();
});

// Rangées relais (Letterboxd) : un clic = un clic sur le bouton d'origine,
// comme sur la page Profil.
document.getElementById('settingsPage').addEventListener('click', (e) => {
  const row = e.target.closest('[data-proxy]');
  if(!row) return;
  const target = document.getElementById(row.dataset.proxy);
  if(target) target.click();
});
