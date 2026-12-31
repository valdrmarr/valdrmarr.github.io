package io.github.valdrmarr.ironjoker;

import android.app.Activity;
import android.app.Application;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;

/** No new permissions, no JS interface or remote code. Messages target the local game origin. */
public final class UpdateApplication extends Application implements Application.ActivityLifecycleCallbacks {
    private static final Uri ORIGIN = Uri.parse("https://iron-joker.youngcarp32.chatgpt.site");
    private static final long INTERVAL = 6 * 60 * 60 * 1000L;
    private WeakReference<Activity> foreground = new WeakReference<>(null);
    private boolean checking;
    private final Delivery releases = new Delivery();
    private final Delivery notices = new Delivery();
    private static final long NOTICE_INTERVAL = 15 * 60 * 1000L;
    private static final long NOTICE_RETRY = 60 * 1000L;
    private Handler main;
    private final Runnable poll = this::refreshNotices;
    private int version;
    private boolean refreshing;
    private long nextNoticeCheck;
    private long retryAt;
    private final ManualUpdates manual = new ManualUpdates();
    private final TableRefreshRate refreshRate = new TableRefreshRate();

    @Override public void onCreate() {
        super.onCreate();
        main = new Handler(getMainLooper());
        registerActivityLifecycleCallbacks(this);
    }

    @SuppressWarnings("deprecation")
    @Override public void onActivityResumed(Activity activity) {
        foreground = new WeakReference<>(activity);
        refreshRate.resume(activity);
        int installed;
        try {
            installed = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Exception unavailable) { return; }
        version = installed;
        manual.resume();
        refreshNotices();
        if (checking && manual.waiting != null) return;
        SharedPreferences store = getSharedPreferences("direct-update", MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long age = now - store.getLong("checked", 0);
        String cached = store.getString("message", "");
        if (cached.startsWith("ij-direct:" + installed + ":") && age >= 0 && age < INTERVAL) {
            releases.send(cached);
            return;
        }
        if (checking || SystemClock.elapsedRealtime() < retryAt) return;
        retryAt = SystemClock.elapsedRealtime() + 60000;
        checkRelease(installed, store, true);
    }

    // One live request at a time. A manual click can join a simultaneous
    // automatic fetch, but is never answered from SharedPreferences.
    private void checkRelease(int installed, SharedPreferences store, boolean automatic) {
        checking = true;
        new Thread(() -> {
            String result = null;
            try {
                try {
                    String json = fetch(DirectRelease.ENDPOINT, "application/vnd.github+json");
                    if (json != null) result = DirectRelease.message(json, installed);
                } catch (Exception offline) { /* Retry against the independent Pages channel. */ }
                if (result == null) {
                    String html = fetch(DirectPage.ENDPOINT, "text/html");
                    if (html != null) result = DirectPage.message(html, installed);
                }
                if (result != null) {
                    store.edit().putString("message", result)
                        .putLong("checked", System.currentTimeMillis()).apply();
                }
            } catch (Exception offline) {
                // Starting or resuming a game must never depend on update availability.
            }
            final String message = result;
            main.post(() -> {
                checking = false;
                if (automatic && message != null) releases.send(message);
                manual.complete(message);
            });
        }, "direct-release").start();
    }

    // The native Activity owns its WebViewClient. Do not replace it, expose
    // a JavaScript interface, or reuse the channel for insets / orientation.
    // All port state, including retries and fetch completion, is main-thread only.
    private final class ManualUpdates implements Runnable {
        private WebMessagePort port, waiting;
        private WeakReference<WebView> owner = new WeakReference<>(null);
        private long probeAt;
        private boolean probing;

        void resume() {
            main.removeCallbacks(this);
            main.post(this);
        }

        void pause() {
            main.removeCallbacks(this);
            disconnect();
        }

        private void disconnect() {
            WebMessagePort old = port;
            port = null;
            waiting = null;
            owner.clear();
            if (old != null) {
                try { old.close(); } catch (RuntimeException ignored) {}
            }
        }

        private WebView lobby() {
            Activity a = foreground.get();
            if (a == null || a.isFinishing() || a.isDestroyed()) return null;
            WebView view = webView(a.getWindow().getDecorView());
            if (view == null || view.getProgress() != 100) return null;
            String url = view.getUrl();
            if (url == null || !url.startsWith(ORIGIN.toString() + "/")) return null;
            String path = Uri.parse(url).getEncodedPath();
            return "/".equals(path) || "/index.html".equals(path) ? view : null;
        }

        private void connect(WebView view, long now) {
            WebMessagePort[] pair = view.createWebMessageChannel();
            final WebMessagePort channel = pair[0];
            port = channel;
            owner = new WeakReference<>(view);
            port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort source, WebMessage message) {
                    // Some WebView providers wrap the callback's source in a new Java object.
                    if (channel != port || message == null) return;
                    try {
                        WebView current = lobby();
                        if (current == null || current != owner.get()) { disconnect(); return; }
                        String command = message.getData();
                        if ("ready".equals(command)) {
                            probing = false;
                            probeAt = SystemClock.elapsedRealtime() + 5000;
                        } else if ("check".equals(command)) {
                            if (waiting != null) {
                                channel.postMessage(new WebMessage("busy"));
                                return;
                            }
                            waiting = channel;
                            if (!checking) {
                                releases.ticket++; // Never deliver a stale queued cache hit later.
                                checkRelease(version, getSharedPreferences("direct-update", MODE_PRIVATE), false);
                            }
                        }
                    } catch (RuntimeException detached) { disconnect(); }
                }
            }, main);
            probing = true;
            probeAt = now + 3000;
            view.postWebMessage(new WebMessage("ij-update-port", new WebMessagePort[] { pair[1] }), ORIGIN);
        }

        void complete(String result) {
            WebMessagePort target = waiting;
            waiting = null;
            if (target == null || target != port) return;
            try {
                WebView current = lobby();
                if (current == null || current != owner.get()) { disconnect(); return; }
                target.postMessage(new WebMessage(result == null ? "error" : result));
            } catch (RuntimeException detached) { disconnect(); }
        }

        @Override public void run() {
            if (foreground.get() == null) return;
            try {
                WebView view = lobby();
                long now = SystemClock.elapsedRealtime();
                if (port != null && (view == null || view != owner.get())) disconnect();
                if (view != null) {
                    // A navigation can replace a document without replacing its WebView.
                    if (port != null && now >= probeAt && waiting == null) {
                        if (probing) disconnect();
                        else {
                            probing = true;
                            probeAt = now + 3000;
                            port.postMessage(new WebMessage("ij-update-probe"));
                        }
                    }
                    if (port == null) connect(view, now);
                }
            } catch (RuntimeException detached) { disconnect(); }
            if (foreground.get() != null) main.postDelayed(this, 750);
        }
    }

    // Timing and delivery state live on the main looper. Network, preferences and
    // validation run on a separate worker, independently of the APK release check.
    private void refreshNotices() {
        main.removeCallbacks(poll);
        if (foreground.get() == null || refreshing) return;
        refreshing = true;
        int installed = version;
        boolean due = SystemClock.elapsedRealtime() >= nextNoticeCheck;
        new Thread(() -> {
            String message = null;
            boolean fresh = false;
            if (due) {
                try {
                    String json = NoticeTransport.fetch();
                    long at = System.currentTimeMillis();
                    message = NoticeFeed.message(json, installed, at, at);
                    if (message != null) {
                        fresh = true;
                        getSharedPreferences("direct-notices", MODE_PRIVATE).edit()
                            .putString("feed", json).putLong("at", at).apply();
                    }
                } catch (Exception offline) {
                    // A failed refresh never updates the cache timestamp.
                }
            }
            if (message == null) {
                try {
                    SharedPreferences cache = getSharedPreferences("direct-notices", MODE_PRIVATE);
                    message = NoticeFeed.message(cache.getString("feed", null), installed,
                        cache.getLong("at", 0), System.currentTimeMillis());
                } catch (Exception invalidCache) {
                    // Preferences may be unavailable. Keep the game usable.
                }
            }
            final String result = message;
            final long interval = fresh ? NOTICE_INTERVAL : NOTICE_RETRY;
            main.post(() -> {
                refreshing = false;
                long now = SystemClock.elapsedRealtime();
                if (due) nextNoticeCheck = now + interval;
                if (foreground.get() == null) return;
                main.postDelayed(poll, Math.max(0, nextNoticeCheck - now));
                if (result != null) notices.send(result);
            });
        }, "direct-notices").start();
    }

    private static String fetch(String url, String accept) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestProperty("Accept", accept);
        c.setRequestProperty("User-Agent", "Iron-Joker-Android");
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(3200);
        c.setReadTimeout(3200);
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

    static View gameView(View root) { return webView(root); }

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
    // A late release response must never cancel a pending notice, or vice versa.
    private final class Delivery {
        private int ticket;

        void send(String message) {
            publish(message, ++ticket, 0);
        }

        private void publish(String message, int serial, int attempt) {
            Activity a = foreground.get();
            if (serial != ticket || a == null || a.isDestroyed() || a.isFinishing()) return;
            View root = a.getWindow().getDecorView();
            WebView view = webView(root);
            try {
                if (view != null && view.getProgress() == 100 && view.getUrl() != null &&
                    view.getUrl().startsWith(ORIGIN.toString() + "/")) {
                    view.postWebMessage(new WebMessage(message), ORIGIN);
                    return;
                }
            } catch (IllegalStateException unavailable) {
                // The WebView may have been replaced during navigation.
            }
            if (attempt < 30) main.postDelayed(() -> publish(message, serial, attempt + 1), 400);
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
    @Override public void onActivityPaused(Activity a) {
        refreshRate.pause(a);
        if (a == foreground.get()) {
            manual.pause();
            foreground.clear();
            main.removeCallbacks(poll);
            notices.ticket++;
            releases.ticket++;
        }
    }
    @Override public void onActivityCreated(Activity a, Bundle b) {}
    @Override public void onActivityStarted(Activity a) {}
    @Override public void onActivityStopped(Activity a) { refreshRate.pause(a); }
    @Override public void onActivityDestroyed(Activity a) { refreshRate.pause(a); }
    @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {}
}
