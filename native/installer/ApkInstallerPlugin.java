package io.github.pit2j.svetlyak;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Скачивает APK новой версии и открывает системное окно установки.
 * Android не ставит приложения молча: пользователь всегда подтверждает установку сам.
 */
@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {

    private volatile boolean busy = false;

    private boolean allowed() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    /** Разрешил ли пользователь этому приложению устанавливать APK. */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("allowed", allowed());
        call.resolve(ret);
    }

    /** Открывает настройку «Установка неизвестных приложений» для Светляка. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Не удалось открыть настройки: " + e.getMessage());
        }
    }

    /** Скачивает APK по ссылке и открывает установщик. Прогресс приходит событием «progress». */
    @PluginMethod
    public void install(final PluginCall call) {
        final String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Нужна ссылка https");
            return;
        }
        if (!allowed()) {
            call.reject("NEED_PERMISSION");
            return;
        }
        if (busy) {
            call.reject("Скачивание уже идёт");
            return;
        }
        busy = true;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    File dir = new File(getContext().getCacheDir(), "update");
                    if (!dir.exists() && !dir.mkdirs()) throw new Exception("нет места для загрузки");
                    File part = new File(dir, "svetlyak.part");
                    File apk = new File(dir, "svetlyak.apk");
                    download(url, part);
                    if (apk.exists() && !apk.delete()) throw new Exception("не удалось заменить старый файл");
                    if (!part.renameTo(apk)) throw new Exception("не удалось сохранить файл");
                    checkIsApk(apk);

                    Uri uri = FileProvider.getUriForFile(getContext(),
                        getContext().getPackageName() + ".fileprovider", apk);
                    Intent intent = new Intent(Intent.ACTION_VIEW);
                    intent.setDataAndType(uri, "application/vnd.android.package-archive");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(intent);
                    call.resolve();
                } catch (Exception e) {
                    call.reject("Не удалось скачать обновление: " + e.getMessage());
                } finally {
                    busy = false;
                }
            }
        }).start();
    }

    private void download(String address, File target) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(address).openConnection();
        conn.setInstanceFollowRedirects(true);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(30000);
        conn.setRequestProperty("User-Agent", "Svetlyak");
        try {
            int code = conn.getResponseCode();
            if (code != 200) throw new Exception("сервер ответил " + code);
            long total = conn.getContentLengthLong();
            int lastPercent = -1;
            long done = 0;
            InputStream in = conn.getInputStream();
            OutputStream out = new FileOutputStream(target);
            try {
                byte[] buf = new byte[32 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    done += n;
                    if (total > 0) {
                        int percent = (int) (done * 100 / total);
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            JSObject ev = new JSObject();
                            ev.put("percent", percent);
                            notifyListeners("progress", ev);
                        }
                    }
                }
            } finally {
                out.close();
                in.close();
            }
            if (total > 0 && done != total) throw new Exception("файл скачан не полностью");
        } finally {
            conn.disconnect();
        }
    }

    /** APK — это zip-архив: первые байты «PK». Не даём открыть установщик с HTML-страницей ошибки. */
    private void checkIsApk(File f) throws Exception {
        if (f.length() < 1024 * 1024) throw new Exception("файл слишком мал для APK");
        FileInputStream in = new FileInputStream(f);
        try {
            if (in.read() != 'P' || in.read() != 'K') throw new Exception("это не APK");
        } finally {
            in.close();
        }
    }
}
