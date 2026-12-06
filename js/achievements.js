// --- Succès ---
// Tout calculé côté client à partir de `films` déjà chargé, exactement comme
// js/stats.js : pas de table dédiée, pas de migration nécessaire. Un succès
// est une fonction pure de l'état actuel du catalogue — se débloque et se
// "reverrouille" tout seul si les données changent (suppression d'un film,
// import qui remplace le catalogue, etc.), pas d'historique à maintenir.

// Paliers cumulatifs : toujours visibles, avec une progression vers le
// palier suivant.
const CUMULATIVE_GROUPS = [
  {
    // Compte tous les films du catalogue, notés ou non : « films vus »
    // (audit général du 16/10, B2).
    key: 'cinephile', icon: '🎬', label: t('Cinéphile'), unit: t('films vus'),
    metric: s => s.total,
    tiers: [{ name: t('Bronze'), threshold: 10 }, { name: t('Argent'), threshold: 50 }, { name: t('Or', null, 'palier'), threshold: 150 }]
  },
  {
    key: 'favori', icon: '⭐', label: t('Grand favori'), unit: t('favoris'),
    metric: s => s.favCount,
    tiers: [{ name: t('Bronze'), threshold: 5 }, { name: t('Argent'), threshold: 15 }, { name: t('Or', null, 'palier'), threshold: 30 }]
  },
  {
    key: 'critique', icon: '💬', label: t('Critique en chef'), unit: t('commentaires'),
    metric: s => s.reviewCount,
    tiers: [{ name: t('Bronze'), threshold: 5 }, { name: t('Argent'), threshold: 20 }, { name: t('Or', null, 'palier'), threshold: 50 }]
  },
  {
    key: 'archiviste', icon: '🖼️', label: t('Archiviste'), unit: t('fiches TMDB liées'),
    metric: s => s.tmdbCount,
    tiers: [{ name: t('Bronze'), threshold: 10 }, { name: t('Argent'), threshold: 30 }, { name: t('Or', null, 'palier'), threshold: 75 }]
  },
  // Séries (v2.0.5) et Amis n'avaient encore aucun succès associé — ajoutés
  // ici plutôt qu'un système à part, même traitement que le reste (retour
  // utilisateur : "je veux de nouveaux succès vu qu'on a des nouvelles
  // features"). trackedShows/watchedEpisodeCounts (js/series.js) et
  // friendships (js/friends.js) ne sont normalement chargés QUE sur leur
  // propre page — openAchievements() les précharge explicitement pour ces
  // deux nouveaux paliers, sinon un compte qui n'a jamais visité Séries/Amis
  // dans la session verrait "0" par erreur (même classe de bug que le "0"
  // corrigé dans Top films : ne jamais confondre "pas encore chargé" et
  // "vraiment zéro").
  {
    key: 'serievore', icon: '📺', label: t('Sérievore'), unit: t('épisodes vus'),
    metric: s => s.episodesWatched,
    tiers: [{ name: t('Bronze'), threshold: 25 }, { name: t('Argent'), threshold: 100 }, { name: t('Or', null, 'palier'), threshold: 300 }]
  },
  {
    key: 'sociable', icon: '🤝', label: t('Sociable'), unit: t('amis'),
    metric: s => s.friendCount,
    tiers: [{ name: t('Bronze'), threshold: 3 }, { name: t('Argent'), threshold: 10 }, { name: t('Or', null, 'palier'), threshold: 25 }]
  },
  {
    key: 'assidu', icon: '🔥', label: t('Série en cours'), unit: t("jours d'affilée"),
    metric: s => s.currentStreak,
    tiers: [{ name: t('Bronze'), threshold: 3 }, { name: t('Argent'), threshold: 7 }, { name: t('Or', null, 'palier'), threshold: 30 }]
  }
];

// Jours consécutifs avec au moins une activité (film noté OU visionnage
// loggé) jusqu'à aujourd'hui inclus — un jour de battement toléré (compte
// encore si la dernière activité était HIER, pas aujourd'hui : sinon le
// palier retomberait à 0 dès le réveil, avant d'avoir eu la chance de noter
// quoi que ce soit aujourd'hui). Purement dérivé de films/viewings déjà
// chargés au démarrage (showApp()) — contrairement à Sérievore/Sociable
// ci-dessus, ne dépend d'aucune donnée chargée seulement sur une autre
// page, donc pas besoin de précharger quoi que ce soit dans
// openAchievements()/openAdminModal() pour celui-ci.
function computeCurrentStreak(){
  const activeDates = new Set();
  films.forEach(f => { if(f.added) activeDates.add(new Date(f.added).toDateString()); });
  if(typeof viewings !== 'undefined'){
    viewings.forEach(v => { if(v.watchedAt) activeDates.add(new Date(v.watchedAt).toDateString()); });
  }

  const oneDay = 24 * 60 * 60 * 1000;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today.getTime() - oneDay);

  let cursor;
  if(activeDates.has(today.toDateString())) cursor = today;
  else if(activeDates.has(yesterday.toDateString())) cursor = yesterday;
  else return 0; // ni hier ni aujourd'hui : le streak est brisé

  let streak = 0;
  while(activeDates.has(cursor.toDateString())){
    streak++;
    cursor = new Date(cursor.getTime() - oneDay);
  }
  return streak;
}

// Succès secrets : invisibles (silhouette "???") tant qu'ils ne sont pas
// débloqués, pour garder la surprise.
const HIDDEN_ACHIEVEMENTS = [
  {
    key: 'premier-pas', icon: '🌱', title: t('Premier pas'),
    desc: t('Noter ton tout premier film.'),
    check: films => films.length >= 1
  },
  {
    key: 'sans-pitie', icon: '🖤', title: t('Sans pitié'),
    desc: t('Avoir donné 0.5/5 ou moins à un film.'),
    check: films => films.some(f => { const n = getDisplayNote(f); return n !== null && n <= 0.5; })
  },
  {
    key: 'coup-de-foudre', icon: '💘', title: t('Coup de foudre'),
    desc: t('Avoir donné la note parfaite, 5/5, à un film.'),
    check: films => films.some(f => getDisplayNote(f) === 5)
  },
  {
    key: 'grand-ecart', icon: '🎭', title: t('Grand écart'),
    desc: t('Avoir à la fois un coup de cœur (5/5) et un four total (0.5 ou moins) au catalogue.'),
    check: films => films.some(f => getDisplayNote(f) === 5)
      && films.some(f => { const n = getDisplayNote(f); return n !== null && n <= 0.5; })
  },
  {
    key: 'le-jure', icon: '⚖️', title: t('Le juré'),
    desc: t('Avoir noté au moins un film dans chacune des 5 tranches de note (0–1, 1–2, 2–3, 3–4, 4–5).'),
    check: films => {
      const ranges = [0, 0, 0, 0, 0];
      films.forEach(f => {
        const n = getDisplayNote(f);
        if (n === null) return;
        ranges[Math.min(4, Math.floor(n))]++;
      });
      return ranges.every(c => c > 0);
    }
  },
  {
    key: 'oiseau-de-nuit', icon: '🦉', title: t('Oiseau de nuit'),
    desc: t('Avoir ajouté un film entre minuit et 5h du matin.'),
    check: films => films.some(f => { const h = new Date(f.added).getHours(); return h >= 0 && h < 5; })
  },
  {
    key: 'marathon', icon: '🏃', title: t('Marathon'),
    desc: t('Avoir noté 5 films ou plus le même jour.'),
    check: films => {
      const counts = {};
      films.forEach(f => {
        const key = new Date(f.added).toDateString();
        counts[key] = (counts[key] || 0) + 1;
      });
      return Object.values(counts).some(c => c >= 5);
    }
  },
  {
    key: 'le-rebelle', icon: '🃏', title: t('Le rebelle'),
    desc: t('Avoir noté 5 films ou plus en note manuelle, sans passer par la grille.'),
    check: films => films.filter(f => f.manualNote != null).length >= 5
  },
  {
    key: 'roman-fleuve', icon: '📝', title: t('Roman-fleuve'),
    desc: t('Avoir écrit un commentaire de plus de 500 caractères sur un film.'),
    check: films => films.some(f => f.review && f.review.length > 500)
  },
  {
    key: 'sans-affiche', icon: '🎞️', title: t('Sans affiche'),
    desc: t("Avoir 10 films ou plus sans fiche TMDB liée (l'ancien monde, avant les affiches)."),
    check: films => films.filter(f => !f.tmdbId).length >= 10
  },
  {
    key: 'revisionnage', icon: '🔁', title: t('Ça méritait un revisionnage'),
    desc: t('Avoir revu un même film au moins 3 fois (voir le Journal).'),
    check: () => {
      if(typeof viewings === 'undefined') return false;
      const counts = {};
      viewings.forEach(v => { counts[v.filmId] = (counts[v.filmId] || 0) + 1; });
      return Object.values(counts).some(c => c >= 3);
    }
  },
  {
    key: 'showrunner', icon: '🍿', title: t('Showrunner'),
    desc: t('Suivre au moins 10 séries différentes.'),
    check: () => typeof trackedShows !== 'undefined' && trackedShows.length >= 10
  },
  {
    key: 'serie-terminee', icon: '🏆', title: t("Jusqu'au bout"),
    desc: t("Avoir vu 100% des épisodes d'une série suivie."),
    check: () => typeof trackedShows !== 'undefined' && trackedShows.some(s =>
      s.numberOfEpisodes && (watchedEpisodeCounts[s.id] || 0) >= s.numberOfEpisodes
    )
  },
  {
    key: 'table-ronde', icon: '🎟️', title: t('Table ronde'),
    desc: t("Faire partie d'au moins un groupe."),
    check: () => typeof groups !== 'undefined' && groups.length >= 1
  },
  // Note par épisode + nombre de fois vu (v2.39) n'avait encore aucun
  // succès associé (retour utilisateur : "je veux de nouveaux succès vu
  // qu'on a des nouvelles features") — maxEpisodeTimesWatched/
  // notedEpisodeCount (js/series.js) calculés en un seul select groupé
  // dans loadTrackedShows(), déjà préchargée ci-dessous comme
  // Sérievore/Showrunner.
  {
    key: 'objet-de-culte', icon: '📼', title: t('Objet de culte'),
    desc: t('Avoir revu un même épisode de série au moins 3 fois.'),
    check: () => typeof maxEpisodeTimesWatched !== 'undefined' && maxEpisodeTimesWatched >= 3
  },
  {
    key: 'le-noteur', icon: '🗒️', title: t('Le noteur'),
    desc: t('Avoir noté au moins 10 épisodes individuellement.'),
    check: () => typeof notedEpisodeCount !== 'undefined' && notedEpisodeCount >= 10
  }
];

// --- Écarts admin (js/admin.js) : seuils modifiés / succès désactivés ---
// Les définitions restent ici (CUMULATIVE_GROUPS / HIDDEN_ACHIEVEMENTS) —
// l'admin ne stocke que la différence par rapport à elles, voir
// supabase/migrations/018. `typeof` en garde : achievements.js est chargé
// avant admin.js et doit continuer à fonctionner seul (pour un compte non
// admin, qui n'a jamais de config chargée).
function getEffectiveCumulativeGroups(){
  const overrides = (typeof getAdminAchievementOverrides === 'function') ? getAdminAchievementOverrides().cumulative : {};
  return CUMULATIVE_GROUPS
    .filter(g => !(overrides[g.key] && overrides[g.key].enabled === false))
    .map(g => {
      const o = overrides[g.key];
      const tiers = (o && Array.isArray(o.tiers) && o.tiers.length === g.tiers.length) ? o.tiers : g.tiers;
      return { ...g, tiers };
    });
}

function getEffectiveHiddenAchievements(){
  const overrides = (typeof getAdminAchievementOverrides === 'function') ? getAdminAchievementOverrides().hidden : {};
  return HIDDEN_ACHIEVEMENTS.filter(h => !(overrides[h.key] && overrides[h.key].enabled === false));
}

function computeAchievements(){
  const s = {
    total: films.length,
    favCount: films.filter(f => f.fav).length,
    reviewCount: films.filter(f => f.review && f.review.trim()).length,
    tmdbCount: films.filter(f => f.tmdbId).length,
    episodesWatched: (typeof watchedEpisodeCounts !== 'undefined')
      ? Object.values(watchedEpisodeCounts).reduce((sum, c) => sum + c, 0)
      : 0,
    friendCount: (typeof friendships !== 'undefined')
      ? friendships.filter(f => f.status === 'accepted').length
      : 0,
    currentStreak: computeCurrentStreak()
  };

  const cumulative = getEffectiveCumulativeGroups().map(g => {
    const value = g.metric(s);
    let tierIndex = -1;
    g.tiers.forEach((t, i) => { if (value >= t.threshold) tierIndex = i; });
    return { ...g, value, tierIndex, next: g.tiers[tierIndex + 1] || null };
  });

  const hidden = getEffectiveHiddenAchievements().map(h => ({ ...h, unlocked: h.check(films) }));

  const tiersUnlocked = cumulative.reduce((sum, g) => sum + (g.tierIndex + 1), 0);
  const tiersTotal = cumulative.reduce((sum, g) => sum + g.tiers.length, 0);
  const hiddenUnlocked = hidden.filter(h => h.unlocked).length;

  return { cumulative, hidden, tiersUnlocked, tiersTotal, hiddenUnlocked, hiddenTotal: hidden.length };
}

const TIER_MEDALS = ['🥉', '🥈', '🥇'];

function renderTierCard(g){
  const prevThreshold = g.tierIndex >= 0 ? g.tiers[g.tierIndex].threshold : 0;
  const progressText = g.next
    ? t('{value} / {threshold} {unit} (encore {n} avant {name})', { value: g.value, threshold: g.next.threshold, unit: g.unit, n: g.next.threshold - g.value, name: g.next.name })
    : t('Palier maximum atteint ({value} {unit})', { value: g.value, unit: g.unit });
  const span = g.next ? g.next.threshold - prevThreshold : 1;
  const progressPct = g.next ? Math.min(100, Math.max(0, ((g.value - prevThreshold) / span) * 100)) : 100;

  // "maxed" (v2.1.x) : palier or déjà atteint — voir le traitement bordure
  // en dégradé + halo réservé à cet état dans css/style.css.
  const maxed = g.tierIndex === g.tiers.length - 1;
  return `
    <div class="ach-tier-card${maxed ? ' maxed' : ''}">
      <div class="ach-tier-head">
        <span class="ach-tier-icon">${g.icon}</span>
        <span class="ach-tier-label">${escapeHtml(g.label)}</span>
      </div>
      <div class="ach-tier-medals">
        ${g.tiers.map((tier, i) => `<span class="ach-medal ${i <= g.tierIndex ? 'earned' : ''}" title="${t('{name} : {threshold} {unit}', { name: escapeHtml(tier.name), threshold: tier.threshold, unit: escapeHtml(g.unit) })}">${TIER_MEDALS[i]}</span>`).join('')}
      </div>
      <div class="ach-tier-bar"><div class="ach-tier-fill" style="width:${progressPct.toFixed(1)}%"></div></div>
      <div class="ach-tier-progress">${escapeHtml(progressText)}</div>
    </div>
  `;
}

function renderHiddenCard(h){
  if (!h.unlocked){
    return `
      <div class="ach-hidden-card locked" title="${t('Succès secret, pas encore débloqué')}">
        <span class="ach-hidden-icon">❔</span>
        <span class="ach-hidden-title">???</span>
      </div>
    `;
  }
  return `
    <div class="ach-hidden-card unlocked">
      <span class="ach-hidden-icon">${h.icon}</span>
      <span class="ach-hidden-title">${escapeHtml(h.title)}</span>
      <span class="ach-hidden-desc">${escapeHtml(h.desc)}</span>
    </div>
  `;
}

function renderAchievements(){
  const content = document.getElementById('achievementsContent');
  const a = computeAchievements();
  const totalUnlocked = a.tiersUnlocked + a.hiddenUnlocked;
  const totalPossible = a.tiersTotal + a.hiddenTotal;

  // .reveal-stagger/.reveal (v2.1.x) : voir le même commentaire dans
  // renderStatsInto(), js/stats.js — même mécanisme, observeReveal()
  // appelé juste après par openAchievements().
  content.classList.add('reveal-stagger');
  content.innerHTML = `
    <div class="ach-summary reveal">
      <div class="ach-summary-count">${totalUnlocked} / ${totalPossible}</div>
      <div class="ach-summary-label">${t('succès débloqués')}</div>
      <div class="ach-summary-bar"><div class="ach-summary-fill" style="width:${(totalUnlocked / totalPossible * 100).toFixed(1)}%"></div></div>
    </div>

    <div class="stats-section reveal">
      <div class="stats-section-title">${t('Paliers')}</div>
      <div class="ach-tier-grid">${a.cumulative.map(renderTierCard).join('')}</div>
    </div>

    <div class="stats-section reveal">
      <div class="stats-section-title">${t('Secrets ({hiddenUnlocked} / {hiddenTotal} trouvés)', { hiddenUnlocked: a.hiddenUnlocked, hiddenTotal: a.hiddenTotal })}</div>
      <div class="ach-hidden-grid">${a.hidden.map(renderHiddenCard).join('')}</div>
    </div>
  `;
}

async function openAchievements(){
  // Accessible depuis la modale profil ("Mon activité") — la refermer
  // d'abord évite deux modales de tailles différentes superposées.
  closeProfileModal();
  openOverlay('achievementsOverlay');
  document.getElementById('achievementsContent').innerHTML = `${skeletonRows(3)}`;
  // Séries/Amis (achievements 'serievore', 'sociable', 'showrunner',
  // 'serie-terminee', 'table-ronde') ne sont normalement chargés QUE sur
  // leur propre page — sans ce préchargement, un compte qui n'a pas encore
  // visité Séries/Amis/Groupes cette session verrait ces succès à "0" par
  // erreur plutôt que leur vraie valeur. Groupes chargé aussi pour "Table
  // ronde" (mêmes tables, coût réseau minime, cohérent avec le reste :
  // chaque openX() de l'app recharge sa page à chaque visite, pas de cache).
  await Promise.all([
    (typeof loadTrackedShows === 'function') ? loadTrackedShows() : Promise.resolve(),
    (typeof loadFriendships === 'function') ? loadFriendships() : Promise.resolve(),
    (typeof loadGroups === 'function') ? loadGroups() : Promise.resolve()
  ]);
  renderAchievements();
  observeReveal(document.getElementById('achievementsContent'));
}

// Ramène sur la page Profil (returnToProfile(), js/router.js), d'où Succès
// s'ouvre (rangée « Succès », js/profilePage.js).
function closeAchievements(){
  closeOverlay('achievementsOverlay', () => returnToProfile());
}

document.getElementById('achievementsBtn').addEventListener('click', openAchievements);
document.getElementById('closeAchievements').addEventListener('click', closeAchievements);
document.getElementById('achievementsOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'achievementsOverlay') closeAchievements();
});
