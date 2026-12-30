package io.github.valdrmarr.ironjoker;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.os.PowerManager;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import java.lang.ref.WeakReference;

/**
 * Advisory refresh preference for the resumed Direct game window only.
 * Main looper callbacks. The OS retains control of mode, power and thermals.
 */
final class TableRefreshRate implements View.OnAttachStateChangeListener,
        DisplayManager.DisplayListener, Runnable {
    private WeakReference<Window> owner = new WeakReference<>(null);
    private WeakReference<View> content = new WeakReference<>(null);
    private float contentRate;
    private float ourHint;
    private boolean overridden;
    private Context receiverContext;
    private DisplayManager displays;

    private final BroadcastReceiver powerChanges = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            // Only use the system service as the source of the current policy.
            schedule();
        }
    };

    void resume(Activity activity) {
        if (Build.VERSION.SDK_INT < 23) return;
        clear();
        if (activity.isFinishing() || activity.isDestroyed()) return;
        Window window = activity.getWindow();
        if (window == null) return;
        View root = window.getDecorView();
        owner = new WeakReference<>(window);
        root.addOnAttachStateChangeListener(this);
        if (root.isAttachedToWindow()) schedule();
    }

    void pause(Activity activity) {
        if (owner.get() == activity.getWindow()) clear();
    }

    private void clear() {
        Window window = owner.get();
        owner.clear();
        if (window != null) window.getDecorView().removeOnAttachStateChangeListener(this);
        detach(window);
        overridden = false;
    }

    private void detach(Window window) {
        if (window != null) window.getDecorView().removeCallbacks(this);
        if (receiverContext != null) {
            try { receiverContext.unregisterReceiver(powerChanges); } catch (RuntimeException ignored) {}
            receiverContext = null;
        }
        if (displays != null) {
            try { displays.unregisterDisplayListener(this); } catch (RuntimeException ignored) {}
            displays = null;
        }
        stop(window);
    }

    @Override public void onViewAttachedToWindow(View view) { schedule(); }
    @Override public void onViewDetachedFromWindow(View view) {
        Window window = owner.get();
        if (window != null && view == window.getDecorView()) detach(window);
    }
    @Override public void onDisplayAdded(int id) {}
    @Override public void onDisplayChanged(int id) { schedule(); }
    @Override public void onDisplayRemoved(int id) { schedule(); }

    private void schedule() {
        Window window = owner.get();
        if (window == null) return;
        View root = window.getDecorView();
        if (!root.isAttachedToWindow()) return;
        root.removeCallbacks(this);
        root.post(this);
    }

    @Override public void run() {
        Window window = owner.get();
        if (window == null || overridden) return;
        View root = window.getDecorView();
        if (!root.isAttachedToWindow()) return;
        try {
            View game = UpdateApplication.gameView(root);
            if (game == null || !game.isAttachedToWindow()) { stop(window); return; }
            Context app = root.getContext().getApplicationContext();
            if (receiverContext == null) {
                // This filter contains only the protected system power broadcast.
                app.registerReceiver(powerChanges, new IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED));
                receiverContext = app;
            }
            if (displays == null) {
                DisplayManager manager = (DisplayManager) app.getSystemService(Context.DISPLAY_SERVICE);
                if (manager == null) return;
                manager.registerDisplayListener(this, null);
                displays = manager;
            }
            PowerManager power = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
            Display display = root.getDisplay();
            if (power == null || power.isPowerSaveMode() || display == null || !display.isValid()) {
                stop(window);
                return;
            }
            apply(window, display, game);
        } catch (RuntimeException unavailable) {
            // A denied service or a disappearing display cannot block the game.
            clear();
        }
    }

    private void apply(Window window, Display display, View game) {
        WindowManager.LayoutParams attrs = window.getAttributes();
        if (attrs.preferredDisplayModeId != 0 || attrs.preferredRefreshRate != ourHint) {
            // Yield to another owner, even if it cleared our request.
            overridden = true;
            detach(window);
            return;
        }
        Display.Mode current = display.getMode();
        float target = 0f;
        for (Display.Mode mode : display.getSupportedModes()) {
            if (mode.getPhysicalWidth() != current.getPhysicalWidth() ||
                mode.getPhysicalHeight() != current.getPhysicalHeight()) continue;
            float hz = mode.getRefreshRate();
            if (hz > target && hz < Float.POSITIVE_INFINITY) target = hz;
        }
        // An already fast panel should neither be capped nor pinned to a mode ID.
        if (target <= 60.5f || target < Math.max(current.getRefreshRate(), display.getRefreshRate())) {
            stop(window);
            return;
        }
        if (Build.VERSION.SDK_INT >= 35) {
            try { hintContent(game, target); }
            catch (RuntimeException unsupported) { clearContent(); }
        }
        if (ourHint == target) return;
        WindowManager.LayoutParams updated = new WindowManager.LayoutParams();
        updated.copyFrom(attrs);
        updated.preferredRefreshRate = target;
        ourHint = target;
        window.setAttributes(updated);
    }

    // The View preference does not propagate down from DecorView. Apply it
    // to the actual WebView, and only if its current owner left the default.
    private void hintContent(View game, float target) {
        if (Build.VERSION.SDK_INT < 35) return;
        if (content.get() != game) clearContent();
        float current = game.getRequestedFrameRate();
        if (content.get() == game && Float.compare(current, contentRate) != 0) {
            content.clear();
            contentRate = 0f;
            return;
        }
        if (content.get() == null && !Float.isNaN(current)) return;
        if (contentRate == target) return;
        game.setRequestedFrameRate(target);
        contentRate = target;
        content = new WeakReference<>(game);
    }

    private void clearContent() {
        View game = content.get();
        float previous = contentRate;
        content.clear();
        contentRate = 0f;
        if (Build.VERSION.SDK_INT < 35 || game == null || previous == 0f) return;
        try {
            if (Float.compare(game.getRequestedFrameRate(), previous) == 0) {
                game.setRequestedFrameRate(View.REQUESTED_FRAME_RATE_CATEGORY_DEFAULT);
            }
        } catch (RuntimeException detached) { /* Do not keep a disappearing WebView alive. */ }
    }

    private void stop(Window window) {
        clearContent();
        float hint = ourHint;
        ourHint = 0f;
        if (hint == 0f || window == null) return;
        try {
            WindowManager.LayoutParams attrs = window.getAttributes();
            if (attrs.preferredRefreshRate != hint) return;
            WindowManager.LayoutParams updated = new WindowManager.LayoutParams();
            updated.copyFrom(attrs);
            updated.preferredRefreshRate = 0f;
            window.setAttributes(updated);
        } catch (RuntimeException detached) { /* The old window is going away. */ }
    }
}
