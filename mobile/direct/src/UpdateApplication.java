package io.github.valdrmarr.ironjoker;

import android.app.Activity;
import android.app.Application;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebMessage;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;

/** No new permissions, no JS interface or remote code. Only deliver a version to our local client. */
public final class UpdateApplication extends Application implements Application.ActivityLifecycleCallbacks {
    private static final Uri ORIGIN = Uri.parse("https://iron-joker.youngcarp32.chatgpt.site");
    private static final long INTERVAL = 6 * 60 * 60 * 1000L;
    private WeakReference<Activity> foreground = new WeakReference<>(null);
    private boolean checking;
    private String latest;
    private int deliveries;
    private long retryAt;

    @Override public void onCreate() {
        super.onCreate();
        registerActivityLifecycleCallbacks(this);
    }

    @SuppressWarnings("deprecation")
    @Override public void onActivityResumed(Activity activity) {
        foreground = new WeakReference<>(activity);
        int installed;
        try {
            installed = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Exception unavailable) { return; }
        SharedPreferences store = getSharedPreferences("direct-update", MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long age = now - store.getLong("checked", 0);
        String cached = store.getString("message", "");
        if (cached.startsWith("ij-direct:" + installed + ":") && age >= 0 && age < INTERVAL) {
            deliver(cached);
            return;
        }
        if (checking || android.os.SystemClock.elapsedRealtime() < retryAt) return;
        checking = true;
        retryAt = android.os.SystemClock.elapsedRealtime() + 60000;
        new Thread(() -> {
            String result = null;
            try {
                result = DirectRelease.message(fetch(), installed);
                if (result != null) {
                    store.edit().putString("message", result)
                        .putLong("checked", System.currentTimeMillis()).apply();
                }
            } catch (Exception offline) {
                // Starting or resuming a game must never depend on update availability.
            }
            final String message = result;
            new android.os.Handler(getMainLooper()).post(() -> {
                checking = false;
                if (message != null) deliver(message);
            });
        }, "direct-release").start();
    }

    private static String fetch() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(DirectRelease.ENDPOINT).openConnection();
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "Iron-Joker-Android");
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(5000);
        c.setReadTimeout(5000);
        c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) return null;
            try (InputStream input = c.getInputStream()) {
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096];
                for (int n; (n = input.read(buffer)) != -1;) {
                    if (body.size() + n > 131072) return null;
                    body.write(buffer, 0, n);
                }
                return body.toString("UTF-8");
            }
        } finally { c.disconnect(); }
    }

    private static WebView webView(View view) {
        if (view instanceof WebView) return (WebView) view;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView child = webView(group.getChildAt(i));
                if (child != null) return child;
            }
        }
        return null;
    }
    private void deliver(String message) {
        latest = message;
        publish(++deliveries, 0);
    }
    private void publish(int ticket, int attempt) {
        Activity a = foreground.get();
        if (ticket != deliveries || a == null || a.isDestroyed() || a.isFinishing()) return;
        View root = a.getWindow().getDecorView();
        WebView view = webView(root);
        if (view != null && view.getProgress() == 100 && view.getUrl() != null &&
            view.getUrl().startsWith(ORIGIN.toString() + "/")) {
            view.postWebMessage(new WebMessage(latest), ORIGIN);
        } else if (attempt < 20) {
            root.postDelayed(() -> publish(ticket, attempt + 1), 400);
        }
    }

    // MainActivity already uses immersive mode on launch and focus. Re-apply
    // after a rotation too, without replacing the active WebView or its socket.
    @SuppressWarnings("deprecation")
    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        Activity a = foreground.get();
        if (a == null || configuration.orientation != Configuration.ORIENTATION_LANDSCAPE) return;
        View root = a.getWindow().getDecorView();
        root.post(() -> {
            if (foreground.get() != a || !root.hasWindowFocus() ||
                getResources().getConfiguration().orientation != Configuration.ORIENTATION_LANDSCAPE) return;
            if (Build.VERSION.SDK_INT >= 30) {
                WindowInsetsController c = a.getWindow().getInsetsController();
                if (c != null) {
                    c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    c.hide(WindowInsets.Type.systemBars());
                }
            } else {
                root.setSystemUiVisibility(root.getSystemUiVisibility() | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY |
                    View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
            }
        });
    }
    @Override public void onActivityPaused(Activity a) { if (a == foreground.get()) foreground.clear(); }
    @Override public void onActivityCreated(Activity a, Bundle b) {}
    @Override public void onActivityStarted(Activity a) {}
    @Override public void onActivityStopped(Activity a) {}
    @Override public void onActivityDestroyed(Activity a) {}
    @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {}
}
