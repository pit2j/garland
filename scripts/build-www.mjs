// Собирает папку www/ для Capacitor: те же файлы, что на GitHub Pages, но app.js
// вместе со своими модулями и Bluetooth-плагином склеен в один файл (esbuild).
// В исходниках ссылки с ?v=N нужны для обхода кэша Pages; здесь они не нужны, их убираем.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const tmp = join(root, '.build');
const out = join(root, 'www');
const strip = (text) => text.replace(/\?v=\d+/g, '');

rmSync(tmp, { recursive: true, force: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(join(tmp, 'src'), { recursive: true });
mkdirSync(out, { recursive: true });

writeFileSync(join(tmp, 'app.js'), strip(readFileSync(join(root, 'app.js'), 'utf8')));
for (const f of readdirSync(join(root, 'src')))
  writeFileSync(join(tmp, 'src', f), strip(readFileSync(join(root, 'src', f), 'utf8')));

await build({
  entryPoints: [join(tmp, 'app.js')],
  outfile: join(out, 'app.js'),
  bundle: true, format: 'esm', target: 'chrome100', logLevel: 'info',
});

const html = strip(readFileSync(join(root, 'index.html'), 'utf8'))
  .replace(/<a href="tools\/probe\.html">[^<]*<\/a> · /, '');   // зонда внутри APK нет
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, 'app.css'), readFileSync(join(root, 'app.css')));
cpSync(join(root, 'icons'), join(out, 'icons'), { recursive: true });
writeFileSync(join(out, 'version.json'), readFileSync(join(root, 'version.json')));   // запасной источник «что нового» без сети
rmSync(tmp, { recursive: true, force: true });
console.log('www/ готова');
