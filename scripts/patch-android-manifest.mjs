// Правит AndroidManifest.xml, который создаёт `npx cap add android`:
// Bluetooth-плагин по умолчанию просит геолокацию и сканирование «с доступом к местоположению».
// Светляку геолокация не нужна: на Android 12+ сканирование объявляется как «не для определения
// местоположения» (neverForLocation), а доступ к геолокации запрашивается только на Android 11 и старше.
import { readFileSync, writeFileSync } from 'node:fs';

const path = new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url).pathname;
let xml = readFileSync(path, 'utf8');
if (xml.includes('neverForLocation')) { console.log('манифест уже исправлен'); process.exit(0); }

if (!xml.includes('xmlns:tools'))
  xml = xml.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');

const extra = `
    <!-- Светляк: Bluetooth без геолокации на Android 12+ -->
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN"
        android:usesPermissionFlags="neverForLocation" tools:targetApi="s" tools:node="replace" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION"
        android:maxSdkVersion="30" tools:node="replace" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"
        android:maxSdkVersion="30" tools:node="replace" />
    <!-- Режим «Музыка»: слушаем музыку микрофоном телефона -->
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <!-- Кнопка «Установить обновление»: открыть установщик с новым APK -->
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
`;
xml = xml.replace('</manifest>', `${extra}</manifest>`);
writeFileSync(path, xml);
console.log('манифест исправлен');
