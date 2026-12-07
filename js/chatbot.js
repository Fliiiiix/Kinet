// --- Assistant local (retour utilisateur) ---
// Tourne entièrement dans le navigateur, sans aucune API externe ni clé :
// gratuit, aucune donnée ne quitte l'appareil. Il répond à partir de ce
// que Kinet a DÉJÀ chargé (films notés, watchlist) et d'un petit jeu de
// réponses sur l'app, choisi par correspondance de mots-clés. Pas un
// modèle de langage : il comprend des questions prévues, pas une
// conversation libre.
//
// Historique en mémoire seulement (pas persisté).

let chatbotMessages = []; // [{ role: 'user'|'assistant', content }]

const CHATBOT_GREETING = t("Salut ! Je peux te dire ce que tu as noté, te sortir un film au hasard dans À voir, te donner tes meilleurs films, ou t'expliquer une partie de Kinet. Demande-moi ce que tu veux.");

// Réponses sur l'app — une entrée par sujet. "mots" : mots-clés français
// (sans accents, minuscules) cherchés n'importe où dans la question ;
// "words" : mots-clés anglais, cherchés en début de mot (voir contientMot).
// Les deux listes servent quelle que soit la langue de l'appli : on comprend
// la question telle qu'elle est posée, la réponse suit la langue choisie.
const CHATBOT_HELP_TOPICS = [
  {
    mots: ['watchlist', 'a voir'], words: ['watchlist'], // i18n-ignore : mots-clés
    texte: t('À voir garde les films que tu veux regarder, avec les plateformes où ils sont disponibles. Un film que tu notes en sort tout seul, et « Surprends-moi » en tire un au hasard, sur la plateforme de ton choix.')
  },
  {
    mots: ['serie'], words: ['show', 'series', 'episode', 'tv'], // i18n-ignore : mots-clés
    texte: t("Sur la fiche d'une série, « À suivre » montre le prochain épisode et ses saisons se cochent en petits carrés (ou en liste). Bientôt annonce les prochains épisodes de tes séries.")
  },
  {
    mots: ['ami', 'groupe'], words: ['friend', 'group'], // i18n-ignore : mots-clés
    texte: t('Dans Amis, tu ajoutes des personnes par pseudo ou par email, ou tu partages ton profil. Un groupe sert à choisir votre prochaine séance : chacun propose des films, on se dit « Partant », et le créateur fixe la date.')
  },
  {
    mots: ['carte', 'booster', 'tcg'], words: ['card', 'album'], // i18n-ignore : mots-clés
    texte: t('Les cartes viennent sans tirage : chaque film de ton catalogue donne sa carte, et réalisateurs et acteurs montent de rang avec tes films. Elles sont dans Profil, Cartes.')
  },
  {
    mots: ['stat', 'statistique'], words: ['stat'], // i18n-ignore : mots-clés
    texte: t('Les Statistiques (Profil, Statistiques) montrent la répartition de tes notes, tes genres et ton évolution dans le temps.')
  },
  {
    mots: ['note', 'grille', 'critere'], words: ['rating', 'rate', 'scorecard', 'criteri'], // i18n-ignore : mots-clés
    texte: t("Chaque film se note sur 7 critères (scénario, mise en scène, jeu d'acteur, esthétique, son, musique, ressenti). La note globale se calcule toute seule à partir de ces critères, ou tu peux saisir une note manuelle.")
  },
  {
    mots: ['export', 'import', 'letterboxd', 'sauvegard'], words: ['backup', 'back up'], // i18n-ignore : mots-clés
    texte: t('Dans Paramètres, Données : « Tout sauvegarder » met tes films, séries, À voir, journal et listes dans un seul fichier. Tu peux aussi importer un export Letterboxd, ou exporter tes films pour Letterboxd.')
  },
];

// Suggestions cliquables affichées tant que la conversation n'a pas commencé.
// Chaque libellé est envoyé tel quel comme une question de l'utilisateur :
// en anglais, il doit donc retomber sur les mots-clés anglais ci-dessous.
const CHATBOT_SUGGESTIONS = [
  t('Ma note moyenne'),
  t('Mes meilleurs films'),
  t('Un film au hasard'),
  t("Mes films d'horreur"),
  t('Ma répartition des notes'),
  t('Mes coups de cœur'),
];

function normaliserTexte(texte){
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function contientUn(texteNormalise, mots){
  return mots.some(m => texteNormalise.includes(m));
}

// Mots-clés anglais : au début d'un mot seulement, pour que « hey » ne
// réponde pas à « they » ni « rate » à « pirate ».
function contientMot(texteNormalise, mots){
  return mots.some(m => {
    for(let i = texteNormalise.indexOf(m); i >= 0; i = texteNormalise.indexOf(m, i + 1)){
      if(i === 0 || !/[a-z0-9]/.test(texteNormalise[i - 1])) return true;
    }
    return false;
  });
}

// Français n'importe où dans la question, ou anglais en début de mot.
function contient(q, mots, words){
  return contientUn(q, mots) || (words ? contientMot(q, words) : false);
}

// Répond à une question à partir des données fournies (films notés +
// watchlist). Fonction pure : aucun accès direct au DOM ni au réseau, ce
// qui la rend testable telle quelle.
function answerChatbotQuestion(texte, donnees){
  const q = normaliserTexte(texte).trim();
  const { films, watchlist, getNote, genreMap } = donnees;
  const notes = films.map(f => getNote(f)).filter(n => n != null);
  const titres = (liste) => liste.map(x => t('« {title} »', { title: x.title })).join(', ');

  if(q === '' ) return t("Dis-moi quelque chose, je t'écoute.");

  if(contient(q, ['bonjour', 'salut', 'coucou'], ['hello', 'hey', 'good morning', 'good evening'])){ // i18n-ignore : mots-clés
    return t('Salut ! Que veux-tu savoir ?');
  }

  // Genre précis cité dans la question (« mes films d'horreur ») : avant le
  // cas générique « mes genres », qui répondrait sans le genre demandé.
  const genreCite = Object.values(genreMap).find(nom => q.includes(normaliserTexte(nom)));
  if(genreCite && contient(q, ['film', 'mes', 'combien', 'note'], ['movie', 'how many', 'rated', 'rating'])){ // i18n-ignore : mots-clés
    const idGenre = String(Object.keys(genreMap).find(id => genreMap[id] === genreCite));
    const filmsDuGenre = films.filter(f => (f.genreIds || []).map(String).includes(idGenre));
    const genre = genreCite.toLowerCase();
    if(filmsDuGenre.length === 0) return t("Aucun film {genre} dans ton catalogue pour l'instant.", { genre });
    const notesDuGenre = filmsDuGenre.map(f => getNote(f)).filter(n => n != null);
    const moyTexte = notesDuGenre.length ? t(' Ta note moyenne sur ce genre : {avg} / 5.', { avg: (notesDuGenre.reduce((a, b) => a + b, 0) / notesDuGenre.length).toFixed(2) }) : '';
    return tn(filmsDuGenre.length, 'Tu as {n} film {genre}.', 'Tu as {n} films {genre}.', { genre }) + moyTexte;
  }

  if(contient(q, ['combien', 'nombre'], ['how many', 'number of']) && contient(q, ['film', 'note'], ['movie', 'rated'])){ // i18n-ignore : mots-clés
    const avecNote = notes.length !== films.length ? t(' ({n} avec une note)', { n: notes.length }) : '';
    return tn(films.length, 'Tu as noté {n} film{rated}.', 'Tu as noté {n} films{rated}.', { rated: avecNote });
  }

  if(contient(q, ['moyenne'], ['average', 'mean'])){ // i18n-ignore : mots-clés
    if(notes.length === 0) return t("Tu n'as encore aucun film noté.");
    const moy = notes.reduce((a, b) => a + b, 0) / notes.length;
    return tn(notes.length, 'Ta note moyenne est de {avg} / 5, sur {n} film.', 'Ta note moyenne est de {avg} / 5, sur {n} films.', { avg: moy.toFixed(2) });
  }

  if(contient(q, ['meilleur', 'top', 'prefere', 'favori', 'mieux note'], ['best', 'favorite', 'favourite', 'highest'])){ // i18n-ignore : mots-clés
    const top = films
      .map(f => ({ titre: f.title, note: getNote(f) }))
      .filter(f => f.note != null)
      .sort((a, b) => b.note - a.note)
      .slice(0, 5);
    if(top.length === 0) return t('Pas encore de film noté, donc pas de classement à te montrer.');
    return t('Tes mieux notés :') + '\n' + top.map((f, i) => `${i + 1}. ${f.titre} (${f.note.toFixed(2)})`).join('\n');
  }

  // Plus de boosters depuis l'album sans tirage (v280) : audit général du 16/10, B7.
  if(contient(q, ['booster', 'paquet', 'pack']) && !contient(q, ['comment', 'explique'], ['how', 'explain'])){ // i18n-ignore : mots-clés
    return t('Il n’y a plus de boosters : les cartes viennent sans tirage, chaque film de ton catalogue donne la sienne. Elles sont dans Profil, Cartes.');
  }

  const series = donnees.series || [];
  if(contient(q, ['serie'], ['shows', 'series', 'tv'])){ // i18n-ignore : mots-clés
    if(contient(q, ['combien', 'nombre'], ['how many', 'number of'])){ // i18n-ignore : mots-clés
      if(series.length === 0) return t("Tu ne suis aucune série pour l'instant.");
      return tn(series.length, 'Tu suis {n} série.', 'Tu suis {n} séries.');
    }
    if(contient(q, ['en cours', 'diffusion', 'continue'], ['airing', 'ongoing', 'still running', 'in production'])){ // i18n-ignore : mots-clés
      const enCours = series.filter(s => s.inProduction);
      if(enCours.length === 0) return t("Aucune de tes séries n'est en cours de diffusion.");
      return t('Encore en diffusion : {shows}.', { shows: titres(enCours) });
    }
    if(contient(q, ['termine', 'finie', 'fini'], ['ended', 'finished'])){ // i18n-ignore : mots-clés
      const finies = series.filter(s => !s.inProduction);
      if(finies.length === 0) return t("Aucune de tes séries n'est terminée pour l'instant.");
      return t('Terminées : {shows}.', { shows: titres(finies) });
    }
    if(contient(q, ['mes', 'liste', 'quelles', 'quels'], ['my', 'list', 'which', 'what'])){ // i18n-ignore : mots-clés
      if(series.length === 0) return t("Tu ne suis aucune série pour l'instant.");
      return t('Tes séries : {shows}.', { shows: titres(series.slice(0, 8)) + (series.length > 8 ? '…' : '') });
    }
  }

  const amis = donnees.amis || [];
  if(contient(q, ['ami'], ['friend'])){ // i18n-ignore : mots-clés
    if(contient(q, ['combien', 'nombre'], ['how many', 'number of'])){ // i18n-ignore : mots-clés
      if(amis.length === 0) return t("Tu n'as pas encore d'amis ajoutés.");
      return tn(amis.length, 'Tu as {n} ami.', 'Tu as {n} amis.');
    }
    if(contient(q, ['qui', 'liste', 'mes'], ['who', 'list', 'my'])){ // i18n-ignore : mots-clés
      if(amis.length === 0) return t("Tu n'as pas encore d'amis ajoutés.");
      return t('Tes amis : {names}.', { names: amis.slice(0, 10).join(', ') + (amis.length > 10 ? '…' : '') });
    }
  }

  if(contient(q, ['merci'], ['thank'])) return t('Avec plaisir !'); // i18n-ignore : mots-clés
  if(contient(q, ['qui es-tu', 'qui es tu', 'tu es qui', 'ton nom'], ['who are you', 'your name', 'what are you'])){ // i18n-ignore : mots-clés
    return t("Je suis l'assistant de Kinet : je tourne dans ton navigateur, sans API ni compte externe, et je ne réponds qu'à partir de tes films.");
  }

  if(contient(q, ['repartition', 'distribution', 'histogramme'], ['breakdown', 'spread']) || (contientUn(q, ['notes']) && contientUn(q, ['combien de chaque', 'par note']))){ // i18n-ignore : mots-clés
    if(notes.length === 0) return t('Pas encore de film noté, donc pas de répartition à te montrer.');
    const seaux = [0, 0, 0, 0, 0];
    notes.forEach(n => { seaux[Math.min(4, Math.max(0, Math.floor(n)))] += 1; });
    return t('Tes notes, par tranche :') + '\n' + seaux
      .map((n, i) => `${i}–${i + 1} : ${n}`)
      .reverse()
      .join('\n');
  }

  if(contient(q, ['coup de coeur', 'coups de coeur', 'coup de cœur', 'coups de cœur', 'coeur', 'excellent'], ['standout', 'loved'])){ // i18n-ignore : mots-clés
    const forts = films.filter(f => (getNote(f) ?? 0) >= 4.5);
    if(forts.length === 0) return t("Aucun coup de cœur pour l'instant (une note d'au moins 4,5).");
    const liste = titres(forts.slice(0, 5)) + (forts.length > 5 ? '…' : '');
    return tn(forts.length, "Tu as {n} coup de cœur (note d'au moins 4,5) : {films}.", "Tu as {n} coups de cœur (note d'au moins 4,5) : {films}.", { films: liste });
  }

  if(contient(q, ['pire', 'moins bien', 'plus mauvais', 'plus basse', 'moins bon', 'mal note'], ['worst', 'lowest', 'least'])){ // i18n-ignore : mots-clés
    const bas = films
      .map(f => ({ titre: f.title, note: getNote(f) }))
      .filter(f => f.note != null)
      .sort((a, b) => a.note - b.note)
      .slice(0, 5);
    if(bas.length === 0) return t('Pas encore de film noté, donc rien à classer.');
    return t('Tes moins bien notés :') + '\n' + bas.map((f, i) => `${i + 1}. ${f.titre} (${f.note.toFixed(2)})`).join('\n');
  }

  if(contientUn(q, ['genre'])){
    const compte = {};
    films.forEach(f => (f.genreIds || []).forEach(id => {
      const nom = genreMap[id];
      if(nom) compte[nom] = (compte[nom] || 0) + 1;
    }));
    const tri = Object.entries(compte).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if(tri.length === 0) return t("Je n'ai pas encore assez d'infos sur les genres de tes films.");
    return t('Tes genres les plus présents : {genres}.', { genres: tri.map(([nom, n]) => `${nom} (${n})`).join(', ') });
  }

  if(contient(q, ['hasard', 'surprends', 'surprise', 'quoi regarder', 'que regarder', 'ce soir'], ['random', 'what to watch', 'what should i watch', 'tonight'])){ // i18n-ignore : mots-clés
    if(watchlist.length === 0) return t("Ta liste À voir est vide : ajoute quelques films et je t'en tirerai un au hasard.");
    const choisi = watchlist[Math.floor(Math.random() * watchlist.length)];
    return t('Et si tu regardais « {title} » ce soir ?', { title: choisi.title });
  }

  if(contient(q, ['watchlist', 'a voir']) && contient(q, ['combien', 'nombre', 'liste', 'contient'], ['how many', 'list', 'whats in', 'what is in'])){ // i18n-ignore : mots-clés
    if(watchlist.length === 0) return t("Ta liste À voir est vide pour l'instant.");
    return tn(watchlist.length, 'Tu as {n} film dans ta liste À voir.', 'Tu as {n} films dans ta liste À voir.');
  }

  for(const sujet of CHATBOT_HELP_TOPICS){
    if(contient(q, sujet.mots, sujet.words)) return sujet.texte;
  }

  if(contient(q, ['aide', 'help', 'que peux', 'que sais', 'comment'], ['what can you', 'how do', 'how does'])){ // i18n-ignore : mots-clés
    return t("Je peux te donner ta note moyenne, tes meilleurs films, tes genres, te sortir un film au hasard dans À voir, ou t'expliquer À voir, les séries, les amis, les cartes, les statistiques, la notation ou l'export.");
  }

  for(const sujet of CHATBOT_HELP_TOPICS){
    if([...sujet.mots, ...sujet.words].some(m => motProche(q, m))) return sujet.texte;
  }
  const genreFlou = Object.values(genreMap).find(nom => motProche(q, nom));
  if(genreFlou){
    return t('Tu veux parler du genre {genre} ? Demande « mes films {genre} ».', { genre: genreFlou.toLowerCase() });
  }

  return t('Je ne suis pas sûr de comprendre. Essaie « ma note moyenne », « mes meilleurs films », « un film au hasard », ou une question sur une partie de Kinet (À voir, séries, amis, cartes, statistiques, notation).');
}

function chatbotDonnees(){
  return {
    films: typeof films !== 'undefined' ? films : [],
    watchlist: typeof watchlist !== 'undefined' ? watchlist : [],
    getNote: getDisplayNote,
    genreMap: GENRE_MAP,
    boosters: typeof tcgAvailableBoosters !== 'undefined' ? tcgAvailableBoosters : 0,
    series: typeof trackedShows !== 'undefined' ? trackedShows : [],
    amis: typeof friendships !== 'undefined' && typeof otherUserId === 'function'
      ? friendships.filter(f => f.status === 'accepted').map(f => friendDisplayName(otherUserId(f)))
      : [],
  };
}

// Suggestions adaptées à l'écran d'où l'assistant est ouvert : sur la page des
// séries, on propose les questions sur les séries ; ailleurs, les générales.
function suggestionsPourEcran(){
  const route = (typeof location !== 'undefined' && location.hash) || '';
  if(route.indexOf('#/series') === 0){
    return [t('Combien de séries je suis ?'), t('Mes séries en cours'), t('Mes séries terminées'), t('Un film au hasard')];
  }
  return CHATBOT_SUGGESTIONS;
}

// Tolérance aux petites fautes de frappe : distance d'édition (Levenshtein).
// Un mot de 4 lettres ou plus est accepté à une faute près (« genr » ->
// « genre », « horeur » -> « horreur »). Les mots courts restent stricts.
function distanceEdition(a, b){
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for(let i = 1; i <= m; i++){
    const cur = [i];
    for(let j = 1; j <= n; j++){
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function motProche(q, cible){
  const mots = q.split(/[^a-z0-9]+/).filter(Boolean);
  const cibleNorm = normaliserTexte(cible);
  return mots.some(m => m.length >= 4 && cibleNorm.length >= 4 && distanceEdition(m, cibleNorm) <= 1);
}

// « efface » vide la conversation au lieu de répondre : commande de
// l'interface, pas une question.
function estCommandeEffacer(texte){
  return contient(normaliserTexte(texte).trim(), ['efface la conversation', 'efface tout', 'recommence', 'reinitialise'], ['clear the chat', 'clear chat', 'clear the conversation', 'start over', 'reset']); // i18n-ignore : mots-clés
}

function renderChatbotMessages(){
  const wrap = document.getElementById('chatbotMessages');
  const bulles = [
    `<div class="chatbot-msg chatbot-msg-bot">${escapeHtml(CHATBOT_GREETING)}</div>`,
  ];
  // Suggestions tant qu'aucune question n'a été posée : rien à deviner pour
  // un premier usage, et aucune requête côté serveur.
  if(chatbotMessages.length === 0){
    const suggestions = suggestionsPourEcran();
    bulles.push(`<div class="chatbot-suggestions">${suggestions.map(s => `<button class="chatbot-chip" type="button" data-question="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}</div>`);
  }
  chatbotMessages.forEach(m => bulles.push(`<div class="chatbot-msg chatbot-msg-${m.role === 'user' ? 'user' : 'bot'}">${escapeHtml(m.content)}</div>`));
  wrap.innerHTML = bulles.join('');
  wrap.querySelectorAll('.chatbot-chip').forEach(btn => {
    btn.addEventListener('click', () => envoyerQuestion(btn.dataset.question));
  });
  wrap.scrollTop = wrap.scrollHeight;
}

// Réponse « en train d'écrire » : bref délai avant d'afficher la réponse, pour
// que l'échange ait un rythme naturel. La réponse est calculée tout de suite
// (fonction pure) : seul son affichage est retardé.
const CHATBOT_DELAI_REPONSE_MS = 420;

function envoyerQuestion(texte){
  texte = (texte || '').trim();
  if(!texte) return;
  const input = document.getElementById('chatbotInput');
  if(estCommandeEffacer(texte)){
    chatbotMessages = [];
    input.value = '';
    renderChatbotMessages();
    return;
  }
  chatbotMessages.push({ role: 'user', content: texte });
  input.value = '';
  const reponse = answerChatbotQuestion(texte, chatbotDonnees());
  renderChatbotMessages();
  const wrap = document.getElementById('chatbotMessages');
  wrap.insertAdjacentHTML('beforeend', `<div class="chatbot-msg chatbot-msg-bot chatbot-typing" aria-label="${t('En train de répondre')}"><span></span><span></span><span></span></div>`);
  wrap.scrollTop = wrap.scrollHeight;
  setTimeout(() => {
    chatbotMessages.push({ role: 'assistant', content: reponse });
    renderChatbotMessages();
    playChatbotBlip();
  }, CHATBOT_DELAI_REPONSE_MS);
}

function handleChatbotSend(){
  const input = document.getElementById('chatbotInput');
  envoyerQuestion(input.value);
}

function openChatbotModal(){
  closeProfileModal();
  openOverlay('chatbotOverlay');
  renderChatbotMessages();
  document.getElementById('chatbotInput').focus();
}

function closeChatbotModal(){
  closeOverlay('chatbotOverlay', () => returnToProfile());
}

document.getElementById('chatbotBtn').addEventListener('click', openChatbotModal);
document.getElementById('closeChatbot').addEventListener('click', closeChatbotModal);
document.getElementById('chatbotOverlay').addEventListener('click', (e) => {
  if(e.target.id === 'chatbotOverlay') closeChatbotModal();
});
document.getElementById('chatbotSendBtn').addEventListener('click', handleChatbotSend);
document.getElementById('chatbotInput').addEventListener('keydown', (e) => {
  if(e.key === 'Enter' && !e.shiftKey){
    e.preventDefault();
    handleChatbotSend();
  }
});
