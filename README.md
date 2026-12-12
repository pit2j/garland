# Garland

Свой пульт для гирлянды на контроллере MELK-OA10 (BLE, сервис `FFF0`). Только для личного использования.

- `tools/probe.html` — зонд протокола (этап 1): Web Bluetooth, кнопки с вариантами команд, отчёт.
- `src/melk.js` — построители 9-байтовых кадров; `src/ble.js` — подключение, очередь записи, переподключение.
- `docs/protocol.md` — протокол: что взято из открытых источников и что проверено на моей гирлянде.

## Запуск

Web Bluetooth работает только по https (или на `localhost`), в Chrome на Android.
Страница публикуется через GitHub Pages: `https://pit2j.github.io/garland/`.

Перед подключением закройте Lotus Lamp X и nRF Connect. Гирлянду в настройках Bluetooth **не спаривать**.

## Тесты

```bash
npm test
```
