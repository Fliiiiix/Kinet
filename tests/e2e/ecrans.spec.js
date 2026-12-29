// --- Tests d'écrans : tout Kinet, connecté, avec des données de démonstration ---
// Parcourt les pages et les fenêtres principales sur PC et téléphone, en
// thème sombre et clair, et échoue au premier souci visible : erreur
// JavaScript, page plus large que l'écran, « undefined » ou « NaN » à l'écran,
// texte illisible (contraste sous 3:1). Les captures vont dans
// test-results/ecrans/ pour un coup d'œil.
//
// Auparavant un banc d'essai du dossier temporaire de Claude (audit général du
// 16/10), en partie effacé le 27/10 : il vit désormais ici.
// Lancer : npm run test:ecrans (quelques minutes, les affiches viennent de TMDB).
//
// En anglais : KINET_LANG=en npm run test:ecrans. Kinet s'ouvre avec
// ?lang=en, sur PC sombre et téléphone clair seulement ; mêmes vérifications
// (un mot anglais plus long peut écraser un bouton), et les lignes visibles qui
// ressemblent encore à du français vont dans test-results/ecrans-en/francais-*.txt
// pour relecture (titres et avis des données de démo y figurent, c'est normal).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { looksFrench } = require('../../scripts/i18n-scan');

const ANGLAIS = process.env.KINET_LANG === 'en';
// KINET_MOOD=velours (minuit, foret, sepia) : les mêmes écrans dans une ambiance
// de couleur, sur PC sombre et téléphone clair.
const AMBIANCE = process.env.KINET_MOOD || '';
const DONNEES = path.join(__dirname, 'donnees-demo.js');
const CAPTURES = path.join(__dirname, '..', '..', 'test-results', (process.env.KINET_DIST ? 'ecrans-dist' : 'ecrans') + (ANGLAIS ? '-en' : '') + (AMBIANCE ? `-${AMBIANCE}` : ''));

const PAGES = [
  ['catalogue', '#/'], ['series', '#/series'], ['serie', '#/series/28'], ['film', 'FILM'], ['a-voir', '#/watchlist'],
  ['bientot', '#/prochainement'], ['cinema', '#/cinema'], ['amis', '#/amis'], ['top', '#/top'], ['profil', '#/profil'], ['parametres', '#/parametres'],
  ['avis', '#/avis'], ['admin', '#/admin'], ['groupes', '#/groupes'], ['groupe', '#/groupes/5'], ['proposition', '#/groupes/5/propositions/12'],
  ['listes', '#/listes'], ['liste', '#/listes/1'], ['liste-ami', '#/listes/3'],
];
const FENETRES = [
  ['notation-nouveau', 'openModal()'], ['notation-film', 'openModal(1)'], ['notation-sans-criteres', 'openModal(2)'],
  // Dernier critère : le pied porte son texte le plus long (Précédent, Voir le résumé).
  ['notation-etape', "openModal(1); ntGo('step', CRITERIA.length - 1)"],
  // Menus ⋯ ouverts : ils doivent tenir dans l'écran.
  ['menu-film', "location.hash = '#/film/' + __demo.Arrival.id; new Promise(r => setTimeout(r, 2500)).then(() => document.getElementById('filmDetailMoreBtn').click())"],
  ['menu-serie', "location.hash = '#/series/28'; new Promise(r => setTimeout(r, 2500)).then(() => document.getElementById('seriesMoreBtn').click())"],
  ['menu-saison', "location.hash = '#/series/28'; new Promise(r => setTimeout(r, 3000)).then(() => { const b = document.querySelector('[data-season-menu]'); if(b) b.click(); })"],
  ['menu-groupe', "location.hash = '#/groupes/5'; new Promise(r => setTimeout(r, 2500)).then(() => document.getElementById('groupMoreBtn').click())"],
  ['menu-liste', "location.hash = '#/listes/1'; new Promise(r => setTimeout(r, 2500)).then(() => document.getElementById('listMoreBtn').click())"],
  ['statistiques', 'openStats()'], ['succes', 'openAchievements()'], ['cartes', 'openTcgModal()'], ['journal', 'openJournal()'],
  ['nouveautes', 'openChangelogModal()'],
  // Série : un épisode vu ouvert, avec sa note et son commentaire.
  ['serie-episode', "location.hash = '#/series/28'; new Promise(r => setTimeout(r, 3000)).then(() => { const b = document.querySelector('[data-sq=\"1-1\"]'); if(b) b.click(); return new Promise(r => setTimeout(r, 500)); }).then(() => { const c = document.querySelector('[data-ep-comment-edit]'); if(c) c.click(); const p = document.querySelector('.sx-sel'); if(p) p.scrollIntoView({ block: 'center' }); })"],
  ['aide-cartes', "Promise.resolve(openTcgModal()).then(() => document.querySelector('#tcgOverlay .help-q').click())"],
  ['aide-notation', "openModal(1); document.querySelector('.nt-head .help-q').click()"],
  // La roulette tourne encore pendant la vérification : seul l'affichage compte ici.
  ['surprends-moi', "location.hash = '#/watchlist'; new Promise(r => setTimeout(r, 2500)).then(() => openSurprise())"],
  ['surprends-moi-criteres', "location.hash = '#/watchlist'; new Promise(r => setTimeout(r, 2500)).then(() => { openSurprise(); toggleSurpriseCriteria(); })"],
  // Séances d'un film, ville déjà choisie ; choix des abonnements dans À voir.
  ['seances', "localStorage.setItem('kinetCinemaPlace', JSON.stringify({ label: 'Lyon', lat: 45.76, lon: 4.84 })); location.hash = '#/cinema'; new Promise(r => setTimeout(r, 3000)).then(() => { const b = document.querySelector('#cinemaNow [data-showtimes]'); if(b) b.click(); })"],
  ['abonnements', "location.hash = '#/parametres'; new Promise(r => setTimeout(r, 1500)).then(() => document.getElementById('settingsSubsBtn').click()).then(() => new Promise(r => setTimeout(r, 2500)))"],
  ['ajouter-a-une-liste', 'openAddToListSheet({ tmdbId: __demo.Dune.id, title: __demo.Dune.title, posterUrl: __demo.Dune.poster, releaseYear: 2021 })'],
];

const VARIANTES = [
  { nom: 'pc-sombre', viewport: { width: 1280, height: 860 }, theme: 'dark' },
  { nom: 'tel-sombre', viewport: { width: 375, height: 812 }, mobile: true, theme: 'dark' },
  { nom: 'pc-clair', viewport: { width: 1280, height: 860 }, theme: 'light' },
  { nom: 'tel-clair', viewport: { width: 375, height: 812 }, mobile: true, theme: 'light' },
].filter(v => !(ANGLAIS || AMBIANCE) || v.nom === 'pc-sombre' || v.nom === 'tel-clair');

// Lignes de l'écran affiché, pour le relevé du français restant.
function lignesVisibles(){
  const portee = [...document.querySelectorAll('.overlay.open .modal, .overlay.open')].pop()
    || [...document.querySelectorAll('.page')].find(p => p.style.display !== 'none') || document.body;
  const attrs = [...portee.querySelectorAll('[placeholder], [title], [aria-label]')]
    .map(el => el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('aria-label'));
  const lignes = (portee.innerText || '').split('\n').concat(attrs).map(s => (s || '').trim()).filter(Boolean);
  // Phrase française connue du dictionnaire mais affichée telle quelle : un t() oublié, à coup sûr.
  const connues = [];
  const dico = window.KINET_EN || {};
  const marcheur = document.createTreeWalker(portee, NodeFilter.SHOW_TEXT);
  for(let n = marcheur.nextNode(); n; n = marcheur.nextNode()){
    const s = n.textContent.replace(/\s+/g, ' ').trim();
    if(s && typeof dico[s] === 'string' && dico[s] !== s && n.parentElement && n.parentElement.offsetParent !== null) connues.push(`[connue] ${s}`);
  }
  attrs.forEach(a => { const s = (a || '').trim(); if(typeof dico[s] === 'string' && dico[s] !== s) connues.push(`[connue] ${s}`); });
  return { lignes, connues };
}
const francais = new Map();

// Exécutée dans la page : la liste des soucis de l'écran affiché.
function verifierEcran(){
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const portee = [...document.querySelectorAll('.overlay.open .modal, .overlay.open')].pop()
    || [...document.querySelectorAll('.page')].find(p => p.style.display !== 'none') || document.body;
  const soucis = [];
  const deborde = document.documentElement.scrollWidth - innerWidth;
  if(deborde > 1) soucis.push(`déborde de ${deborde} px`);
  [...document.querySelectorAll('.ff-menu')].filter(visible).forEach(m => {
    const r = m.getBoundingClientRect();
    if(r.left < 0 || r.right > innerWidth) soucis.push(`menu hors de l'écran (${Math.round(r.left)} à ${Math.round(r.right)} px)`);
  });
  // Bouton trop étroit pour son texte, ou boutons voisins qui se touchent.
  [...portee.querySelectorAll('.ff-btn-text, .ff-btn-main, .ff-btn-line')].filter(visible).forEach(b => {
    if(b.scrollWidth > b.clientWidth + 1) soucis.push(`bouton écrasé : « ${b.textContent.trim().slice(0, 30)} »`);
  });
  const pied = [...portee.querySelectorAll('.nt-foot button')].filter(b => visible(b) && !b.closest('.ff-menu')).map(b => b.getBoundingClientRect());
  pied.forEach((a, i) => pied.slice(i + 1).forEach(b => {
    if(a.right + 2 > b.left && b.right + 2 > a.left && a.bottom > b.top && b.bottom > a.top) soucis.push('boutons collés dans le pied de la notation');
  }));
  const lignes = (portee.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  lignes.filter(l => /\bundefined\b|\bNaN\b|\[object |&#39;|&quot;|&amp;|&lt;|&gt;/.test(l)).slice(0, 3)
    .forEach(l => soucis.push(`texte suspect : « ${l.slice(0, 60)} »`));
  // Contraste : couleur du texte contre le premier fond opaque au-dessus.
  const rgb = c => { const m = c && c.match(/rgba?\(([^)]+)\)/); if(!m) return null; const p = m[1].split(',').map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const fond = el => { for(let e = el; e && e.nodeType === 1; e = e.parentElement){ const cs = getComputedStyle(e); if(cs.backgroundImage && cs.backgroundImage !== 'none') return null; const c = rgb(cs.backgroundColor); if(c && c.a > 0.85) return c; } return null; };
  [...portee.querySelectorAll('*')].forEach(el => {
    if(!visible(el) || el.closest('.bar-value')) return; // chiffre posé au-dessus de sa barre : le fond lu serait la barre
    const r = el.getBoundingClientRect();
    if(r.bottom <= 0 || r.right <= 0) return; // hors de l'écran (lien « Aller au contenu » avant le Tab)
    const propre = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('');
    if(!/[\p{L}\p{N}]/u.test(propre)) return; // émojis décoratifs : pas du texte à lire
    const cs = getComputedStyle(el);
    const texte = rgb(cs.color), arriere = fond(el);
    if(!texte || !arriere || parseFloat(cs.opacity) < 0.6) return;
    const l1 = lum(texte), l2 = lum(arriere);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    if(ratio < 3) soucis.push(`illisible (${ratio.toFixed(2)}:1) : « ${el.textContent.trim().slice(0, 40)} »`);
  });
  return soucis.slice(0, 8);
}

test.describe.configure({ mode: 'parallel' });

// Pages et fenêtres dans trois tests de même durée, lancés ensemble (une minute chacun).
const MOITIE = Math.ceil(FENETRES.length / 2);
const LOTS = [['pages', PAGES, []], ['fenetres-1', [], FENETRES.slice(0, MOITIE)], ['fenetres-2', [], FENETRES.slice(MOITIE)]];
for(const v of VARIANTES) for(const [partie, pages, fenetres] of LOTS){
  test(`${v.nom}, ${partie} : tout s'affiche sans souci`, async ({ browser }) => {
    test.setTimeout(10 * 60 * 1000);
    const context = await browser.newContext({ baseURL: 'http://localhost:8765', viewport: v.viewport, isMobile: !!v.mobile, hasTouch: !!v.mobile, serviceWorkers: 'block' });
    await context.addInitScript(([t, m]) => { try{ localStorage.setItem('kinetTheme', t); if(m) localStorage.setItem('kinetMood', m); }catch(e){} }, [v.theme, AMBIANCE]);
    const page = await context.newPage();
    let erreurs = [];
    page.on('pageerror', e => erreurs.push(String(e.message).slice(0, 200)));
    page.on('console', m => {
      if(m.type() !== 'error') return;
      const t = m.text();
      // Service worker bloqué exprès, ressources réseau (affiches) hors sujet ici.
      if(/service worker|Failed to load resource|net::ERR/i.test(t)) return;
      erreurs.push(t.slice(0, 200));
    });

    await page.goto(ANGLAIS ? '/index.html?lang=en' : '/index.html');
    await page.waitForTimeout(2000);
    await page.addScriptTag({ path: DONNEES });
    await page.evaluate(() => window.__kinetDemo());
    await page.waitForTimeout(2000);
    const filmId = await page.evaluate(() => __demo.Arrival.id);
    const problemes = [];
    const noter = (nom, soucis) => {
      soucis.concat(erreurs.map(e => `erreur JS : ${e}`)).forEach(s => problemes.push(`${v.nom} / ${nom} : ${s}`));
      erreurs = [];
    };
    const relever = async (nom) => {
      if(!ANGLAIS) return;
      const { lignes, connues } = await page.evaluate(lignesVisibles);
      connues.concat(lignes.filter(looksFrench)).forEach(l => {
        const k = l.slice(0, 120);
        if(!francais.has(k)) francais.set(k, `${v.nom} / ${nom}`);
      });
    };
    noter('démarrage', []);

    for(const [nom, hash] of pages){
      await page.evaluate(h => { location.hash = h; }, hash === 'FILM' ? `#/film/${filmId}` : hash);
      await page.waitForTimeout(2500);
      noter(nom, await page.evaluate(verifierEcran));
      await relever(nom);
      await page.screenshot({ path: path.join(CAPTURES, `${v.nom}-${nom}.png`), fullPage: true });
    }

    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForTimeout(1200);
    for(const [nom, code] of fenetres){
      await page.evaluate(c => { const r = eval(c); return r && r.then ? r.then(() => true) : true; }, code);
      await page.waitForTimeout(2000);
      noter(nom, await page.evaluate(verifierEcran));
      await relever(nom);
      await page.screenshot({ path: path.join(CAPTURES, `${v.nom}-${nom}.png`) });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      await page.evaluate(() => {
        document.querySelectorAll('.overlay.open').forEach(o => o.classList.remove('open'));
        document.documentElement.classList.remove('scroll-locked');
        location.hash = '#/';
      });
      await page.waitForTimeout(700);
    }

    await context.close();
    if(ANGLAIS){
      fs.mkdirSync(CAPTURES, { recursive: true });
      fs.writeFileSync(path.join(CAPTURES, `francais-${v.nom}-${partie}.txt`), [...francais].map(([l, ou]) => `${ou}\t${l}`).join('\n') + '\n');
    }
    expect(problemes, problemes.join('\n')).toEqual([]);
  });
}
