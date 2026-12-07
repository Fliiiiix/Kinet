// --- Tests de l'assistant local (js/chatbot.js) ---
// Logique pure : answerChatbotQuestion() répond à partir de données
// fournies, sans réseau ni API. On teste les réponses, pas le DOM.
const { createSuite, assert } = require('./helpers/tiny-test');
const { createContext, loadFiles, stubDocument, stubElement, setState, getState } = require('./helpers/vm-harness');
const { test, run } = createSuite();

function buildContext(){
  const ctx = createContext({
    document: stubDocument({ chatbotMessages: stubElement(), chatbotInput: stubElement(), chatbotSendBtn: stubElement() }),
    escapeHtml(s){ return s; },
    openOverlay(){}, closeOverlay(){}, closeProfileModal(){}, openProfileModal(){},
    getDisplayNote(f){ return f.note; },
    GENRE_MAP: { 18: 'Drame', 53: 'Thriller', 35: 'Comédie' },
  });
  loadFiles(ctx, ['js/chatbot.js']);
  return ctx;
}

function donnees(films, watchlist){
  return {
    films,
    watchlist,
    getNote(f){ return f.note; },
    genreMap: { 18: 'Drame', 53: 'Thriller', 35: 'Comédie' },
  };
}

const FILMS = [
  { title: 'Parasite', note: 4.8, genreIds: [53, 18] },
  { title: 'Dune', note: 4.2, genreIds: [53] },
  { title: 'Inception', note: 4.5, genreIds: [53] },
  { title: 'Film non noté', note: null, genreIds: [35] },
];
const WATCHLIST = [{ title: 'Oppenheimer' }, { title: 'Past Lives' }];

test('réponse vide -> invitation à écrire (pas de réponse fabriquée)', () => {
  const ctx = buildContext();
  assert.strictEqual(ctx.answerChatbotQuestion('   ', donnees(FILMS, WATCHLIST)), 'Dis-moi quelque chose, je t\'écoute.');
});

test('moyenne -> calcule sur les films NOTÉS seulement, 2 décimales', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('Quelle est ma note moyenne ?', donnees(FILMS, WATCHLIST));
  // (4.8 + 4.2 + 4.5) / 3 = 4.5
  assert.ok(r.includes('4.50'), r);
  assert.ok(r.includes('3 films'), r);
});

test('moyenne -> aucun film noté : le dit, sans diviser par zéro', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('ma moyenne', donnees([{ title: 'X', note: null, genreIds: [] }], []));
  assert.ok(r.includes('aucun film noté'), r);
});

test('meilleurs films -> triés par note décroissante, films non notés exclus', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('Quels sont mes meilleurs films ?', donnees(FILMS, WATCHLIST));
  const lignes = r.split('\n');
  assert.ok(lignes[1].includes('Parasite'), r);
  assert.ok(lignes[2].includes('Inception'), r);
  assert.ok(!r.includes('Film non noté'), r);
});

test('nombre de films -> compte le catalogue et précise les notés', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('combien de films ai-je notés ?', donnees(FILMS, WATCHLIST));
  assert.ok(r.includes('4 films'), r);
  assert.ok(r.includes('3 avec une note'), r);
});

test('genres -> les plus présents, sans accents dans la question', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('quels genres je regarde le plus', donnees(FILMS, WATCHLIST));
  assert.ok(r.startsWith('Tes genres les plus présents : Thriller (3)'), r);
});

test('"un film au hasard" -> prend un titre de la watchlist', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('un film au hasard ?', donnees(FILMS, WATCHLIST));
  assert.ok(WATCHLIST.some(w => r.includes(w.title)), r);
});

test('"au hasard" avec watchlist vide -> dit qu\'elle est vide, ne propose rien', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('surprends-moi', donnees(FILMS, []));
  assert.ok(r.includes('vide'), r);
});

test('question sur l\'app (cartes) -> réponse d\'aide prévue, sans accents requis', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('comment avoir des boosters', donnees(FILMS, WATCHLIST));
  assert.ok(r.includes('Profil, Cartes') && r.includes('sans tirage'), r);
});

test('question hors sujet -> réponse de repli honnête, jamais une invention', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('quelle est la capitale du Pérou', donnees(FILMS, WATCHLIST));
  assert.ok(r.includes('Je ne suis pas sûr'), r);
});

test('salutation -> réponse courte, sans fausse info', () => {
  const ctx = buildContext();
  assert.strictEqual(ctx.answerChatbotQuestion('Salut !', donnees(FILMS, WATCHLIST)), 'Salut ! Que veux-tu savoir ?');
});

test('genre précis -> compte les films de ce genre et leur moyenne (pas le classement générique)', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('Combien de films thriller ai-je ?', donnees(FILMS, WATCHLIST));
  assert.ok(r.includes('3 films thriller'), r);
  // (4.8 + 4.2 + 4.5) étant dans les 3 films, Thriller = 53 : moyenne 4.50
  assert.ok(r.includes('4.50'), r);
});

test('genre précis sans aucun film -> le dit explicitement', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('mes films comédie', donnees([{ title: 'Dune', note: 4, genreIds: [53] }], []));
  assert.ok(r.includes('Aucun film comédie'), r);
});

test('répartition -> compte les notes par tranche (4–5 pour 4,2 / 4,5 / 4,8)', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('Ma répartition des notes', donnees(FILMS, WATCHLIST));
  assert.ok(r.includes('4–5 : 3'), r);
});

test('coups de cœur -> films notés 4,5 et plus, avec ou sans accent sur le œ', () => {
  const ctx = buildContext();
  const avec = ctx.answerChatbotQuestion('Mes coups de cœur', donnees(FILMS, WATCHLIST));
  const sans = ctx.answerChatbotQuestion('mes coups de coeur', donnees(FILMS, WATCHLIST));
  assert.ok(avec.includes('2 coups de cœur'), avec);
  assert.ok(sans.includes('Parasite') && sans.includes('Inception'), sans);
});

test('moins bien notés -> tri croissant, Dune (4,2) en tête', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('Quels sont mes moins bien notés ?', donnees(FILMS, WATCHLIST));
  assert.ok(r.split('\n')[1].includes('Dune'), r);
});

test('merci et qui es-tu -> réponses courtes, sans confusion avec une autre intention', () => {
  const ctx = buildContext();
  assert.strictEqual(ctx.answerChatbotQuestion('merci !', donnees(FILMS, WATCHLIST)), 'Avec plaisir !');
  assert.ok(ctx.answerChatbotQuestion('Qui es-tu ?', donnees(FILMS, WATCHLIST)).includes('assistant de Kinet'));
});

// Audit général du 16/10 (B7) : l'album est sans tirage depuis la v280,
// l'assistant ne compte plus de boosters à ouvrir.
test('boosters -> explique qu’il n’y en a plus, cartes sans tirage', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('Combien de boosters ai-je ?', { ...donnees(FILMS, WATCHLIST), boosters: 2 });
  assert.ok(r.includes('plus de boosters') && r.includes('Profil, Cartes'), r);
});

test('suggestions -> 6 boutons tant que la conversation est vide, plus aucun après une question', () => {
  const wrap = stubElement();
  const ctx = buildContext();
  ctx.document.getElementById = (id) => (id === 'chatbotMessages' ? wrap : stubElement());
  ctx.renderChatbotMessages();
  const avant = (wrap.innerHTML.match(/chatbot-chip/g) || []).length;
  assert.strictEqual(avant, 6, 'chips avant : ' + avant);
  setState(ctx, { chatbotMessages: [{ role: 'user', content: 'bonjour' }] });
  ctx.renderChatbotMessages();
  assert.ok(!wrap.innerHTML.includes('chatbot-chip'), 'plus de suggestions une fois la conversation commencée');
});

test('séries -> compte, en cours, terminées, selon le suivi', () => {
  const ctx = buildContext();
  const series = [{ title: 'Severance', inProduction: true }, { title: 'Dark', inProduction: false }];
  const d = { ...donnees(FILMS, WATCHLIST), series, amis: [] };
  assert.ok(ctx.answerChatbotQuestion('Combien de séries je suis ?', d).includes('2 séries'));
  assert.ok(ctx.answerChatbotQuestion('mes séries en cours', d).includes('Severance'));
  assert.ok(ctx.answerChatbotQuestion('mes séries terminées', d).includes('Dark'));
});

test('amis -> compte et liste, sans liste vide', () => {
  const ctx = buildContext();
  const d = { ...donnees(FILMS, WATCHLIST), series: [], amis: ['Léa', 'Marc'] };
  assert.ok(ctx.answerChatbotQuestion('Combien d\'amis ai-je ?', d).includes('2 amis'));
  assert.ok(ctx.answerChatbotQuestion('qui sont mes amis', d).includes('Léa'));
  const vide = { ...donnees(FILMS, WATCHLIST), series: [], amis: [] };
  assert.ok(ctx.answerChatbotQuestion('mes amis', vide).includes('pas encore d\'amis'));
});

test('faute de frappe légère -> reconnaît le genre ou le sujet (distance 1, mots de 4 lettres et plus)', () => {
  const ctx = buildContext();
  const r = ctx.answerChatbotQuestion('mes films thriler', donnees(FILMS, WATCHLIST));
  assert.ok(r.includes('thriller') || r.includes('3 films'), r);
  // Un mot court ne doit pas être rattrapé au hasard.
  const court = ctx.answerChatbotQuestion('ok', donnees(FILMS, WATCHLIST));
  assert.ok(!court.includes('genre'), court);
});

// En anglais : les suggestions (traduites) doivent retomber sur la bonne
// réponse grâce aux mots-clés anglais, et la réponse suit la langue.
function buildEnglishContext(){
  const ctx = createContext({
    document: stubDocument({ chatbotMessages: stubElement(), chatbotInput: stubElement(), chatbotSendBtn: stubElement() }),
    escapeHtml(s){ return s; },
    openOverlay(){}, closeOverlay(){}, closeProfileModal(){}, openProfileModal(){},
    getDisplayNote(f){ return f.note; },
    GENRE_MAP: { 18: 'Drama', 53: 'Thriller', 27: 'Horror' },
  });
  loadFiles(ctx, ['js/i18n-en.js']);
  setState(ctx, { kinetLangCurrent: 'en' });
  loadFiles(ctx, ['js/chatbot.js']);
  return ctx;
}

test('en anglais : chaque suggestion tombe sur la bonne réponse, en anglais', () => {
  const ctx = buildEnglishContext();
  const films = [...FILMS, { title: 'Hereditary', note: 3.5, genreIds: [27] }];
  const d = { films, watchlist: WATCHLIST, getNote(f){ return f.note; }, genreMap: { 18: 'Drama', 53: 'Thriller', 27: 'Horror' } };
  const s = getState(ctx, 'CHATBOT_SUGGESTIONS');
  assert.deepStrictEqual(Array.from(s), ['My average rating', 'My best films', 'A random film', 'My horror films', 'My rating distribution', 'My standouts']);
  assert.ok(ctx.answerChatbotQuestion(s[0], d).startsWith('Your average rating is'), ctx.answerChatbotQuestion(s[0], d));
  assert.ok(ctx.answerChatbotQuestion(s[1], d).startsWith('Your highest rated:\n1. Parasite'));
  assert.ok(/^How about “(Oppenheimer|Past Lives)” tonight\?$/.test(ctx.answerChatbotQuestion(s[2], d)));
  assert.strictEqual(ctx.answerChatbotQuestion(s[3], d), 'You have 1 horror film. Your average rating for this genre: 3.50 / 5.');
  assert.ok(ctx.answerChatbotQuestion(s[4], d).startsWith('Your ratings, by band:'));
  assert.ok(ctx.answerChatbotQuestion(s[5], d).startsWith('You have 2 standouts (rated at least 4.5): “Parasite”, “Inception”'));
});

test('en anglais : séries, « they » n’est pas un bonjour, question en français comprise', () => {
  const ctx = buildEnglishContext();
  const series = [{ title: 'Severance', inProduction: true }, { title: 'Dark', inProduction: false }];
  const d = { ...donnees(FILMS, WATCHLIST), series, amis: ['Léa'] };
  assert.strictEqual(ctx.answerChatbotQuestion('How many shows do I follow?', d), 'You follow 2 shows.');
  assert.strictEqual(ctx.answerChatbotQuestion('My shows still airing', d), 'Still airing: “Severance”.');
  assert.strictEqual(ctx.answerChatbotQuestion('My ended shows', d), 'Ended: “Dark”.');
  assert.strictEqual(ctx.answerChatbotQuestion('hey', d), 'Hi! What would you like to know?');
  assert.ok(!ctx.answerChatbotQuestion('what do they think', d).startsWith('Hi!'));
  assert.ok(ctx.answerChatbotQuestion('ma note moyenne', d).startsWith('Your average rating is'));
  assert.strictEqual(ctx.answerChatbotQuestion('How many friends do I have?', d), 'You have 1 friend.');
});

module.exports = run('chatbot.test.js');
