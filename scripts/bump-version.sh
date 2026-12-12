#!/usr/bin/env bash
# Поднять номер версии во всех ссылках ?v=N, чтобы браузер не показывал старые файлы из кэша.
# Запуск: scripts/bump-version.sh 5
set -euo pipefail
cd "$(dirname "$0")/.."
new="${1:?укажите номер версии}"
sed -i -E "s/\?v=[0-9]+/?v=$new/g; s/Версия [0-9]+/Версия $new/" index.html app.js src/ble.js tools/probe.html
grep -ho "?v=[0-9]*" index.html app.js src/ble.js tools/probe.html | sort | uniq -c
