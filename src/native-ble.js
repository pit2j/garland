// Bluetooth для APK (Capacitor): в Android WebView нет Web Bluetooth, поэтому используется плагин.
// Модуль грузится только внутри приложения (в браузере его никто не импортирует);
// при сборке APK esbuild вкладывает плагин прямо в app.js.
export { BleClient } from '@capacitor-community/bluetooth-le';
