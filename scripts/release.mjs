// Выпуск новой версии: номер в ссылках ?v=N (обход кэша), надпись «Версия N», APP_VERSION в app.js
// и запись в version.json, по которой приложения узнают об обновлении и показывают «что нового».
//
//   node scripts/release.mjs 10 "Починили то-то" "Добавили то-то"
import { readFileSync, writeFileSync } from 'node:fs';

const [, , versionArg, ...notes] = process.argv;
const version = Number(versionArg);
if (!Number.isInteger(version) || version < 1 || !notes.length) {
  console.error('Использование: node scripts/release.mjs <номер> "заметка" ["заметка" …]');
  process.exit(1);
}
const root = new URL('..', import.meta.url).pathname;
const edit = (file, fn) => { const p = root + file; writeFileSync(p, fn(readFileSync(p, 'utf8'))); };

for (const f of ['index.html', 'app.js', 'src/ble.js', 'tools/probe.html'])
  edit(f, (s) => s.replace(/\?v=\d+/g, `?v=${version}`).replace(/Версия \d+/g, `Версия ${version}`)
    .replace(/APP_VERSION = \d+/, `APP_VERSION = ${version}`));

edit('version.json', (s) => {
  const info = JSON.parse(s);
  if (info.history.some((h) => h.v === version)) throw new Error(`версия ${version} уже есть в version.json`);
  info.version = version;
  info.history.unshift({ v: version, date: new Date().toISOString().slice(0, 10), notes });
  return JSON.stringify(info, null, 2) + '\n';
});
console.log(`Версия ${version} готова. Не забудьте: npm test, git commit, git push.`);
