// --- Tuto d'accueil interactif ("Premiers pas") ---
// Retour utilisateur : "à la création d'un compte... je voudrais que
// l'utilisateur ait un tuto intéractif... étape par étape les différentes
// fonctionalités... très clair et dynamique... un peu différent entre pc
// et tel... l'utilisateur ne se sente pas obligé... qu'il puisse retenir
// correctement... bien s'assurer que l'utilisateur soit nouveau [...] pas
// par appareil" puis, sur draft : "j'aime bien l'hybride [...] je veux
// que tu reproduises parfaitement". Concept "Hybride" retenu : un bref
// écran de Bienvenue (jamais imposé, "Plus tard" toujours là) suivi d'une
// visite de 5 gestes réels, montrés directement sur les VRAIES icônes/
// boutons de l'app — jamais une liste séparée qui les duplique (même
// philosophie que enterHeaderEditMode(), js/ui.js).
//
// Nouveau compte détecté par profiles.onboarding_seen (migrations/040),
// PAR COMPTE et jamais par appareil/localStorage : posé à false
// EXPLICITEMENT à la création du profil (fetchOrCreateProfile(),
// js/profile.js), remis à true seulement quand ce tuto se termine ou est
// passé — jamais juste parce qu'un nouvel appareil se connecte à un
// compte déjà existant. "Revoir le tuto" (Ton profil → Paramètres) ne
// touche JAMAIS ce flag : un choix explicite de relecture, pas un signal
// de "nouveau compte".
//
// Technique visuelle : ni un .overlay/.modal classique (toujours un
// rectangle centré) ni le hack "box-shadow 9999px" du prototype (qui n'y
// avait recours que parce que la maquette vivait dans un cadre
// overflow:hidden confiné) — ici, un vrai voile plein écran
// (.onboarding-backdrop) plus un CLONE décoratif de la vraie icône visée
// (même technique que le ghost du glisser-déposer de l'entête, js/ui.js),
// jamais le vrai élément déplacé/modifié. L'ordre d'empilement (voile,
// puis clone, puis carte, simples enfants successifs de #onboardingLayer)
// suffit à tout superposer correctement sans le moindre z-index à gérer
// entre eux, voir css/style.css pour le détail.

// Visite réécrite (draft Profil du 15/10, « le tuto n'est plus à jour ») :
// les cinq endroits de l'appli d'aujourd'hui. L'ancienne étape Séries visait
// l'onglet de l'entête, masqué depuis que Films · Séries est dans le titre.
const ONBOARDING_STEPS = [
  {
    key:'search',
    // Ajouter passe par la recherche du catalogue (audit M2).
    target:{ desktop:'search', mobile:'search' },
    place:{ desktop:'bottom', mobile:'bottom' },
    title:t('Cherche, ajoute, note'),
    body:t('Tape un titre : Kinet te propose tes films, tes séries, tes amis, et ce qui reste à ajouter. Un film vu ? Note-le sur 7 critères. Films · Séries, juste au-dessus, bascule entre les deux.')
  },
  {
    key:'watchlist',
    target:{ desktop:'watchlistBtn', mobile:'mobileTabWatchlist' },
    place:{ desktop:'bottom', mobile:'top' },
    title:t('À voir'),
    body:t('Ta liste de films à voir, avec les plateformes où ils sont disponibles. Coche tes abonnements pour ne garder que les tiens.')
  },
  {
    key:'upcoming',
    target:{ desktop:'upcomingBtn', mobile:'mobileTabUpcoming' },
    place:{ desktop:'bottom', mobile:'top' },
    title:t('Bientôt'),
    body:t('Les prochains épisodes de tes séries, les sorties de tes films à voir, et ce qui arrive au cinéma.')
  },
  {
    key:'friends',
    target:{ desktop:'friendsBtn', mobile:'mobileTabFriends' },
    place:{ desktop:'bottom', mobile:'top' },
    title:t('Amis'),
    body:t('Vois avec qui tu es en phase, ce que tes amis regardent, et choisissez votre prochaine séance en groupe.')
  },
  {
    key:'profile',
    target:{ desktop:'userAvatarBtn', mobile:'mobileTabProfile' },
    place:{ desktop:'bottom', mobile:'top' },
    title:t('Profil'),
    body:t('Tes statistiques, ton année, tes cartes, et les Paramètres, où tu peux revoir cette visite.')
  }
];

// Même seuil que la vraie bascule desktop/mobile de l'entête (voir
// .header-nav/.mobile-tabbar, css/style.css @media max-width:600px) — les
// cibles ci-dessus n'existent/ne sont visibles que d'un côté ou l'autre de
// cette même limite.
const ONBOARDING_MOBILE_QUERY = '(max-width:600px)';

const ONBOARDING_COMPASS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m14.5 9.5-2 5-3 2 2-5 3-2z"></path></svg>';

// null = fermé ; sinon { phase: 'welcome'|'spot'|'closing', stepIndex, replay }
let onboardingState = null;

function isOnboardingMobile(){
  return window.matchMedia(ONBOARDING_MOBILE_QUERY).matches;
}

// Device relu à CHAQUE rendu d'étape (jamais figé à l'ouverture du tuto) —
// un redimensionnement de fenêtre ou une rotation d'écran pendant le tuto
// doit répointer la bonne cible plutôt que de viser un élément devenu
// invisible, voir le listener "resize" tout en bas.
function onboardingStepTargetEl(step){
  const id = isOnboardingMobile() ? step.target.mobile : step.target.desktop;
  return document.getElementById(id);
}
function onboardingStepPlace(step){
  return isOnboardingMobile() ? step.place.mobile : step.place.desktop;
}

// Appelée depuis showApp() (js/auth.js), après loadOrCreateProfile() —
// currentProfile est déjà chargé à ce stade, quel que soit l'ordre exact
// des autres appels post-connexion (voir aussi le garde-fou côté
// initChangelog(), js/changelog.js, pour ne jamais empiler les deux).
function maybeStartOnboarding(){
  if(currentProfile && currentProfile.onboarding_seen === false) startOnboarding({ replay:false });
}

// Accessible aussi depuis "Ton profil" → Paramètres (#replayOnboardingBtn,
// retour utilisateur : "qu'on remette le tuto dispo qlq part dans les
// paramètres") — replay:true saute directement la Bienvenue (un compte
// qui redemande le tuto connaît déjà Kinet, inutile de la lui rejouer) et
// ne touchera jamais onboarding_seen à la fermeture.
function startOnboarding({ replay }){
  if(onboardingState) return; // déjà ouvert (double-clic...) — jamais deux tutos empilés
  // "Revoir le tuto" vit dans Paramètres (#settingsOverlay), pas
  // directement dans "Ton profil" — les deux closeOverlay() sont
  // idempotents (aucun effet si déjà fermée), fermer les deux
  // inconditionnellement évite de dépendre de LAQUELLE des deux était
  // ouverte au moment du clic (le vrai déclenchement automatique après
  // connexion, lui, ne passe par aucune des deux).
  closeProfileModal();
  closeOverlay('settingsOverlay');
  onboardingState = { phase: replay ? 'spot' : 'welcome', stepIndex: 0, replay: !!replay };
  const layer = document.getElementById('onboardingLayer');
  layer.classList.remove('closing');
  layer.classList.add('open');
  // lockBodyScroll()/unlockBodyScroll() (js/ui.js) : #onboardingLayer gère
  // 'open'/'closing' lui-même plutôt que via openOverlay() (sa mécanique de
  // clone/carte n'a rien d'une modale classique), mais le fond doit rester
  // aussi immobile que derrière une vraie modale — retour utilisateur : "je
  // peux quand même scroll vers le bas, ça n'a pas de sens".
  lockBodyScroll();
  // Depuis Paramètres (une page, pas une fenêtre sur le catalogue) : la
  // recherche visée par la première étape n'est visible qu'une fois le
  // catalogue affiché.
  showHomeThen(renderOnboardingStep);
}

function showHomeThen(fn){
  const homeShown = typeof parseRoute !== 'function'
    || (parseRoute().name === 'home' && document.getElementById('appContainer').style.display !== 'none');
  if(!homeShown) window.addEventListener('hashchange', () => setTimeout(fn, 80), { once:true });
  goHome();
  if(homeShown) fn();
}

function renderOnboardingStep(){
  clearOnboardingVisuals();
  const layer = document.getElementById('onboardingLayer');
  // Voile plein écran — reconstruit à chaque étape plutôt que conservé
  // entre deux : plus simple que de le faire survivre à
  // clearOnboardingVisuals(), pour un coût négligeable (un seul <div>).
  // Clic dessus = "Passer" (même convention que fermer une .overlay en
  // cliquant son fond, js/ui.js/js/*.js) — jamais un clic DANS la carte,
  // qui vit en dehors du voile (sibling, pas descendant) donc ne remonte
  // jamais jusqu'à ce listener.
  const backdrop = document.createElement('div');
  backdrop.className = 'onboarding-backdrop';
  backdrop.addEventListener('click', skipOnboarding);
  layer.appendChild(backdrop);

  if(onboardingState.phase === 'welcome') showOnboardingWelcome();
  else if(onboardingState.phase === 'closing') showOnboardingClosing();
  else showOnboardingSpot(onboardingState.stepIndex);
}

function clearOnboardingVisuals(){
  document.getElementById('onboardingLayer').innerHTML = '';
}

function buildOnboardingCard(centered){
  const card = document.createElement('div');
  card.className = 'onboarding-card' + (centered ? ' onboarding-card-center' : '');
  document.getElementById('onboardingLayer').appendChild(card);
  return card;
}

function wireOnboardingCard(card){
  card.querySelectorAll('[data-onb-act]').forEach(btn => {
    btn.addEventListener('click', () => handleOnboardingAction(btn.getAttribute('data-onb-act')));
  });
}

// Focus posé sur le bouton principal (même esprit que openOverlay(),
// js/ui.js) — sans effort de vrai piège de focus (Tab qui boucle dedans) :
// le reste de l'app ne le fait pas non plus pour ses modales, pas de
// raison d'être plus strict ici qu'ailleurs dans ce projet.
function focusOnboardingCard(card){
  const focusable = card.querySelector('button, [tabindex]');
  if(focusable) focusable.focus({ preventScroll:true });
}

function showOnboardingWelcome(){
  const card = buildOnboardingCard(true);
  card.innerHTML = `
    <div class="onboarding-icon-badge">${ONBOARDING_COMPASS_ICON}</div>
    <div class="onboarding-title">${t('Bienvenue sur Kinet')}</div>
    <div class="onboarding-body">${t('Ta grille perso pour films et séries, à ta façon, et partagée avec tes amis. Un tour en 30 secondes ?')}</div>
    <div class="onboarding-foot">
      <button class="onboarding-link-btn" type="button" data-onb-act="skip">${t('Plus tard')}</button>
      <button class="btn" type="button" data-onb-act="welcome-start">${t('Découvrir')}</button>
    </div>
  `;
  wireOnboardingCard(card);
  focusOnboardingCard(card);
}

function showOnboardingClosing(){
  const card = buildOnboardingCard(true);
  // Message différent en relecture (retour utilisateur implicite : la
  // personne vient JUSTE de cliquer "Revoir le tuto" dans Paramètres, lui
  // redire où le retrouver serait redondant) — voir startOnboarding().
  card.innerHTML = onboardingState.replay ? `
    <div class="onboarding-title">${t('Rappel terminé')}</div>
    <div class="onboarding-body">${t('À bientôt sur Kinet !')}</div>
    <div class="onboarding-foot"><button class="btn" type="button" data-onb-act="finish">${t('Fermer')}</button></div>
  ` : `
    <div class="onboarding-title">${t('Tu es prêt·e')}</div>
    <div class="onboarding-body">${t('Retrouve cette visite à tout moment dans Ton profil → Paramètres → « Revoir la visite ».')}</div>
    <div class="onboarding-foot"><button class="btn" type="button" data-onb-act="finish">${t('Terminer')}</button></div>
  `;
  wireOnboardingCard(card);
  focusOnboardingCard(card);
}

function showOnboardingSpot(stepIndex){
  const step = ONBOARDING_STEPS[stepIndex];
  const target = onboardingStepTargetEl(step);
  if(!target){
    // Cible introuvable (id absent, page pas encore rendue...) — jamais
    // planter/bloquer le tuto dessus, passe directement à la suite plutôt
    // que d'afficher une carte qui ne pointerait rien.
    advanceOnboarding(1);
    return;
  }
  // Toujours remis dans le champ visible avant de mesurer sa position — le
  // header (desktop) défile AVEC la page (contrairement à la barre
  // mobile/au FAB, position:fixed) : sans ça, une icône déjà scrollée hors
  // champ recevrait quand même un clone+carte, invisibles à l'écran.
  // 'nearest' plutôt que 'center' : ne scrolle QUE si nécessaire, jamais
  // un petit à-coup pour une icône déjà visible.
  target.scrollIntoView({ block:'nearest', inline:'nearest' });

  // Clone purement décoratif (jamais interactif) du VRAI bouton — garde
  // ses classes d'origine (fond/rayon/icône déjà corrects sans rien
  // redéfinir, voir css/style.css) ; id retiré PARTOUT dans le clone (le
  // nœud lui-même et ses descendants, ex. l'<img> d'avatar a son propre
  // id) pour ne jamais dupliquer un id dans le DOM le temps de l'étape.
  const clone = target.cloneNode(true);
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  clone.setAttribute('aria-hidden', 'true');
  clone.tabIndex = -1;
  clone.classList.add('onboarding-clone');
  const rect = target.getBoundingClientRect();
  clone.style.left = rect.left + 'px';
  clone.style.top = rect.top + 'px';
  clone.style.width = rect.width + 'px';
  clone.style.height = rect.height + 'px';
  clone.style.margin = '0';
  document.getElementById('onboardingLayer').appendChild(clone);

  const place = onboardingStepPlace(step);
  const total = ONBOARDING_STEPS.length;
  const isLast = stepIndex === total - 1;
  const card = buildOnboardingCard(false);
  card.innerHTML = `
    <div class="onboarding-eyebrow">
      <span>${t('Étape {n} / {total}', { n: stepIndex + 1, total })}</span>
      ${stepIndex > 0 ? `<button class="onboarding-link-btn" type="button" data-onb-act="prev">${t('← Précédent')}</button>` : ''}
    </div>
    <div class="onboarding-title">${step.title}</div>
    <div class="onboarding-body">${step.body}</div>
    <div class="onboarding-foot">
      <button class="onboarding-link-btn" type="button" data-onb-act="skip">${t('Passer le tuto')}</button>
      <button class="btn" type="button" data-onb-act="next">${isLast ? t('Terminer') : t('Suivant')}</button>
    </div>
    <div class="onboarding-arrow place-${place}"></div>
  `;
  positionOnboardingCard(card, rect, place);
  wireOnboardingCard(card);
  focusOnboardingCard(card);
}

// position:fixed sur les deux (carte et rect de la cible sont déjà en
// coordonnées viewport, aucune conversion à faire, contrairement au
// prototype qui devait soustraire l'offset d'un cadre englobant). Clampée
// dans la fenêtre des deux côtés — largeur (une carte proche d'un bord) ET
// hauteur (un petit viewport en paysage mobile, une carte 'top' pourrait
// sinon partir au-dessus de l'écran).
function positionOnboardingCard(card, targetRect, place){
  const margin = 8;
  const gap = 14;
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let top = place === 'top' ? (targetRect.top - ch - gap) : (targetRect.bottom + gap);
  top = Math.max(margin, Math.min(top, window.innerHeight - ch - margin));
  const idealLeft = targetRect.left + targetRect.width / 2 - cw / 2;
  const left = Math.max(margin, Math.min(idealLeft, window.innerWidth - cw - margin));
  card.style.top = top + 'px';
  card.style.left = left + 'px';

  // Pointe de la carte (retour utilisateur : "la flèche ne pointe pas
  // dessus", constaté sur le bouton "+" flottant — coin bas-droit sur
  // mobile). Par défaut la pointe reste au milieu de la CARTE (voir
  // .onboarding-arrow.place-* dans css/style.css) : correct tant que la
  // carte est centrée sur la cible, mais dès qu'une cible proche d'un bord
  // force le clamp ci-dessus, la carte se décale sans que la pointe suive
  // — recalculée ici sur le vrai centre de la cible, en coordonnées
  // RELATIVES à la carte (post-clamp), et elle-même clampée pour ne
  // jamais sortir du bord arrondi de la carte.
  const arrow = card.querySelector('.onboarding-arrow');
  if(arrow){
    const arrowMargin = 14;
    // Moitié de la largeur de .onboarding-arrow (13px, voir css/style.css) —
    // le CSS centre la pointe par défaut avec left:50%; margin-left:-6.5px
    // (son PROPRE milieu, pas son bord gauche, tombe au point visé). Un 1er
    // correctif avait juste mis marginLeft à 0 en gardant ce même
    // arrowLeft : ça posait le BORD gauche de la pointe sur le centre de la
    // cible au lieu de son milieu à elle, un décalage visible de 6.5px vers
    // la droite — repéré en repassant sur ce fix après un nouveau retour
    // utilisateur ("la flèche ne pointe toujours pas dessus"). Remettre le
    // même -6.5px que le CSS, sur un `left` recalculé plutôt que figé à
    // 50%, corrige les deux à la fois.
    const arrowHalfWidth = 6.5;
    const targetCenterX = targetRect.left + targetRect.width / 2;
    let arrowLeft = targetCenterX - left;
    arrowLeft = Math.max(arrowMargin, Math.min(arrowLeft, cw - arrowMargin));
    arrow.style.left = arrowLeft + 'px';
    arrow.style.marginLeft = -arrowHalfWidth + 'px';
  }
}

function handleOnboardingAction(act){
  if(act === 'skip') return skipOnboarding();
  if(act === 'finish') return finishOnboarding();
  if(act === 'welcome-start'){
    onboardingState.phase = 'spot';
    onboardingState.stepIndex = 0;
    renderOnboardingStep();
    return;
  }
  if(act === 'next') return advanceOnboarding(1);
  if(act === 'prev') return advanceOnboarding(-1);
}

function advanceOnboarding(dir){
  onboardingState.stepIndex += dir;
  if(onboardingState.stepIndex >= ONBOARDING_STEPS.length){
    onboardingState.phase = 'closing';
  }else if(onboardingState.stepIndex < 0){
    // Ne devrait jamais arriver ("← Précédent" absent à l'étape 0) — filet
    // de sécurité plutôt qu'un index négatif silencieux.
    onboardingState.stepIndex = 0;
  }
  renderOnboardingStep();
}

// "Passer le tuto"/"Plus tard"/clic sur le voile/Échap (table centralisée,
// js/ui.js) — comptent comme "vu" au même titre qu'une visite terminée
// (retour utilisateur : jamais culpabilisant, mais jamais répété non plus
// une fois explicitement refusé).
function skipOnboarding(){
  if(!onboardingState) return;
  logEvent('onboarding_skipped', onboardingState.replay ? 'replay' : 'first');
  closeOnboardingLayer(!onboardingState.replay);
}

function finishOnboarding(){
  if(!onboardingState) return;
  logEvent('onboarding_completed', onboardingState.replay ? 'replay' : 'first');
  closeOnboardingLayer(!onboardingState.replay);
}

// Même structure que closeOverlay() (js/ui.js) : classe "open" retirée
// tout de suite, "closing" ajoutée pour rejouer overlayOut/modalOut (le
// voile RESTE display:block pendant que "closing" est posée, voir
// .onboarding-layer.closing dans css/style.css — sans ce doublon, retirer
// "open" ferait disparaître le tuto d'un coup, avant la moindre animation
// de sortie).
function closeOnboardingLayer(markSeen){
  const layer = document.getElementById('onboardingLayer');
  layer.classList.remove('open');
  unlockBodyScroll();
  const finalize = () => {
    layer.classList.remove('closing');
    layer.innerHTML = '';
    onboardingState = null;
  };
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    finalize();
  }else{
    layer.classList.add('closing');
    let done = false;
    const finish = () => {
      if(done) return;
      done = true;
      layer.removeEventListener('animationend', finish);
      finalize();
    };
    layer.addEventListener('animationend', finish);
    setTimeout(finish, OVERLAY_CLOSE_MS);
  }
  if(markSeen) markOnboardingSeen();
}

async function markOnboardingSeen(){
  if(!currentUser) return;
  // Mis à jour en mémoire tout de suite (avant même la réponse réseau) :
  // un double-déclenchement (ex. Échap juste après "Terminer") ne doit
  // jamais rouvrir le tuto entre-temps, currentProfile.onboarding_seen
  // reflète déjà le nouvel état pour maybeStartOnboarding().
  if(currentProfile) currentProfile.onboarding_seen = true;
  const { error } = await supabaseClient
    .from('profiles')
    .update({ onboarding_seen: true })
    .eq('user_id', currentUser.id);
  if(error) console.error(error);
}

// Redimensionnement/rotation PENDANT une étape pointée (jamais pendant
// Bienvenue/clôture, centrées en CSS pur — rien à recalculer en JS pour
// elles) : redéclenche un rendu complet de l'étape courante plutôt qu'un
// simple repositionnement, pour que la cible elle-même se répointe si le
// redimensionnement franchit le seuil desktop/mobile (600px) en cours de
// route — voir onboardingStepTargetEl().
function onOnboardingViewportChange(){
  if(onboardingState && onboardingState.phase === 'spot') renderOnboardingStep();
}
window.addEventListener('resize', onOnboardingViewportChange);
window.addEventListener('orientationchange', onOnboardingViewportChange);

document.getElementById('replayOnboardingBtn').addEventListener('click', () => startOnboarding({ replay:true }));
