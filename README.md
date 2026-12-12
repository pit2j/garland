# Светляк

Светляк — свой пульт для гирлянды на контроллере MELK-OA10 (BLE, сервис `FFF0`). Только для личного использования.

- `index.html`, `app.js`, `app.css` — приложение «Светляк» (этап 2): питание, цвет, яркость, ночной режим, переливы, огонёк, пресеты.
- `tools/probe.html` — зонд протокола (этап 1): Web Bluetooth, кнопки с вариантами команд, отчёт.
- `src/music.js`, `src/audio.js` — режим «Музыка»: микрофон, поиск ударов и темпа, цвета.
- `src/melk.js` — построители 9-байтовых кадров; `src/ble.js` — подключение, очередь записи, переподключение, keep-alive;
  `src/animate.js` — расчёт переливов.
- `docs/protocol.md` — протокол: что взято из открытых источников и что проверено на моей гирлянде.

## Запуск

Web Bluetooth работает только по https (или на `localhost`), в Chrome на Android.
Приложение: https://pit2j.github.io/garland/ (GitHub Pages, ветка `main`). В Chrome: ⋮ → «Добавить на главный экран».

Перед подключением закройте Lotus Lamp X и nRF Connect. Гирлянду в настройках Bluetooth **не спаривать**.

## Тесты

```bash
npm test
```

## APK (Android)

Приложение в оболочке Capacitor. Внутри Android WebView нет Web Bluetooth, поэтому APK ходит по Bluetooth через плагин
`@capacitor-community/bluetooth-le`; остальной код тот же, что на сайте.

- Скачать: https://github.com/pit2j/garland/releases/download/apk-latest/svetlyak.apk
  (отладочная сборка; при установке Android попросит разрешить установку из браузера).
- Разрешения: только «Устройства поблизости» (Bluetooth). Геолокация на Android 12+ не нужна,
  на Android 11 и старше её требует сама система для поиска Bluetooth-устройств.
- Сборка идёт сама в GitHub Actions (`.github/workflows/android.yml`) при каждом изменении приложения
  и обновляет релиз `apk-latest`. Локально: `npm ci && npm run build:www && npx cap add android && node scripts/patch-android-manifest.mjs && npx cap sync android`,
  затем сборка в Android Studio.
- Статус: сборка проходит; **на телефоне APK ещё не проверен**.

## Обновления

Приложение само узнаёт о новых версиях: при запуске и раз в 30 минут оно читает `version.json` с сайта
и сравнивает со своей версией (`APP_VERSION` в `app.js`). В браузере предлагает «Обновить», в APK показывает
«Скачать» только когда новый APK уже собран (в названии релиза должна быть та же версия). После обновления
один раз показывает «Что нового», кнопка «Что нового» есть и внизу страницы.

Выпуск новой версии: `node scripts/release.mjs 10 "Починили то-то" "Добавили то-то"`, затем `npm test`,
`git commit`, `git push`. Скрипт обновляет номер во всех ссылках, надпись «Версия» и `version.json`;
APK собирается на GitHub сам.
