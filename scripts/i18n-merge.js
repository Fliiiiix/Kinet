// --- Kinet en anglais : ranger des traductions dans js/i18n-en.js ---
//   node scripts/i18n-merge.js "<nom de section>" traductions.json
// Le fichier JSON donne { "phrase française": "English", ... } (pluriel :
// ["one", "other"]). La section du même nom est remplacée en entier, sinon
// ajoutée avant « // @fin ». Une valeur vide est refusée (traduction oubliée).
const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', 'js', 'i18n-en.js');

function formatSection(name, entries){
  const lines = Object.keys(entries).map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(entries[k])},`);
  return `// @section ${name}\nkinetAddEn({\n${lines.join('\n')}\n});\n// @end ${name}\n`;
}

function mergeSection(source, name, entries){
  const block = formatSection(name, entries);
  const start = source.indexOf(`// @section ${name}\n`);
  if(start >= 0){
    const endMark = `// @end ${name}\n`;
    const end = source.indexOf(endMark, start);
    if(end < 0) throw new Error(`Section « ${name} » sans fin`);
    return source.slice(0, start) + block + source.slice(end + endMark.length);
  }
  const fin = source.indexOf('// @fin');
  if(fin < 0) throw new Error('Repère « // @fin » introuvable');
  return source.slice(0, fin) + block + '\n' + source.slice(fin);
}

module.exports = { formatSection, mergeSection };

if(require.main === module){
  const [name, jsonFile] = process.argv.slice(2);
  if(!name || !jsonFile){ console.log('node scripts/i18n-merge.js "<section>" traductions.json'); process.exit(1); }
  const entries = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  const empty = Object.keys(entries).filter(k => entries[k] === '' || (Array.isArray(entries[k]) && entries[k].some(v => !v)));
  if(empty.length){ console.error('Traductions vides :\n' + empty.join('\n')); process.exit(1); }
  const dashes = Object.keys(entries).filter(k => JSON.stringify(entries[k]).includes('—'));
  if(dashes.length){ console.error('Tiret cadratin :\n' + dashes.join('\n')); process.exit(1); }
  fs.writeFileSync(FILE, mergeSection(fs.readFileSync(FILE, 'utf8'), name, entries));
  console.log(`Section « ${name} » : ${Object.keys(entries).length} traductions.`);
}
