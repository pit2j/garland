// Добавляет в проект, который создаёт `npx cap add android`, плагин установки обновлений:
// копирует ApkInstallerPlugin.java и регистрирует его в MainActivity.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const dir = `${root}android/app/src/main/java/io/github/pit2j/svetlyak`;

copyFileSync(`${root}native/installer/ApkInstallerPlugin.java`, `${dir}/ApkInstallerPlugin.java`);

const mainPath = `${dir}/MainActivity.java`;
let main = readFileSync(mainPath, 'utf8');
if (!main.includes('ApkInstallerPlugin')) {
  const hook = 'super.onCreate(savedInstanceState);';
  if (!main.includes(hook)) { console.error('MainActivity: не нашёл onCreate'); process.exit(1); }
  main = main.replace(hook, `registerPlugin(ApkInstallerPlugin.class);\n        ${hook}`);
  writeFileSync(mainPath, main);
}
console.log('плагин установки обновлений добавлен');
