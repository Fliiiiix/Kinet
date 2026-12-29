// --- Liste des cinémas de France (page « Au cinéma », js/cinema.js) ---
// Source : « Cinémas issus d'OpenStreetMap », GeoDataMine, licence ODbL
// (https://www.data.gouv.fr/datasets/cinemas-issus-dopenstreetmap), citée au bas
// de la liste dans Kinet. À refaire de temps en temps :
//   1. télécharger https://geodatamine.fr/dump/cinema_csv.zip et en sortir data.csv
//   2. node scripts/build-cinemas.js chemin/vers/data.csv
//   3. monter la date de CINEMAS_FILE dans js/cinema.js
// Sortie : une ligne par cinéma, [nom, commune, latitude, longitude, site].
const fs = require('fs');
const path = require('path');

const source = process.argv[2];
if(!source){ console.error('Usage : node scripts/build-cinemas.js data.csv'); process.exit(1); }

function lireCsv(texte){
  const sep = texte.split('\n')[0].includes(';') ? ';' : ',';
  const lignes = [];
  let ligne = [], champ = '', dansGuillemets = false;
  for(let i = 0; i < texte.length; i++){
    const c = texte[i];
    if(dansGuillemets){
      if(c === '"' && texte[i + 1] === '"'){ champ += '"'; i++; }
      else if(c === '"') dansGuillemets = false;
      else champ += c;
    }else if(c === '"') dansGuillemets = true;
    else if(c === sep){ ligne.push(champ); champ = ''; }
    else if(c === '\n'){ ligne.push(champ); lignes.push(ligne); ligne = []; champ = ''; }
    else if(c !== '\r') champ += c;
  }
  if(champ || ligne.length){ ligne.push(champ); lignes.push(ligne); }
  const [entete, ...reste] = lignes;
  return reste.filter(l => l.length === entete.length).map(l => Object.fromEntries(entete.map((k, i) => [k, l[i].trim()])));
}

function site(url){
  const premier = url.split(';')[0].trim();
  if(!premier) return '';
  try{
    const u = new URL(/^https?:\/\//i.test(premier) ? premier : `https://${premier}`);
    return u.hostname.includes('.') ? u.href : '';
  }catch(e){ return ''; }
}

const arrondi = (v) => Math.round(parseFloat(v) * 1e4) / 1e4; // une dizaine de mètres
const cinemas = lireCsv(fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, ''))
  .filter(r => r.name && Number.isFinite(parseFloat(r.X)) && Number.isFinite(parseFloat(r.Y)))
  .map(r => [r.name, r.com_nom, arrondi(r.Y), arrondi(r.X), site(r.website)])
  .sort((a, b) => a[1].localeCompare(b[1], 'fr') || a[0].localeCompare(b[0], 'fr'));

const sortie = path.join(__dirname, '..', 'data', 'cinemas-fr.json');
fs.writeFileSync(sortie, '[\n' + cinemas.map(c => JSON.stringify(c)).join(',\n') + '\n]\n');
console.log(`${cinemas.length} cinémas, ${Math.round(fs.statSync(sortie).size / 1024)} Ko`);
