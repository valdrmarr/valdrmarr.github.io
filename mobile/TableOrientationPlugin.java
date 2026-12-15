package io.github.valdrmarr.ironjoker;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Only the embedded game can switch the application's orientation. */
@CapacitorPlugin(name = "TableOrientation")
public final class TableOrientationPlugin extends Plugin {
    private static final String SETTINGS = "table-display";
    private static final String KEY = "orientation";

    static int requested(String mode) {
        if ("landscape".equals(mode)) return ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        if ("portrait".equals(mode)) return ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT;
        return ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
    }

    private static void apply(Activity activity, String mode) {
        int orientation = requested(mode);
        if (activity.getRequestedOrientation() != orientation) {
            activity.setRequestedOrientation(orientation);
        }
    }

    static void restore(Activity activity) {
        String saved = activity.getSharedPreferences(SETTINGS, Context.MODE_PRIVATE).getString(KEY, "auto");
        apply(activity, saved);
    }

    static boolean trustedPage(String url) {
        if (url == null) return false;
        Uri page = Uri.parse(url);
        return "https".equals(page.getScheme()) && "localhost".equals(page.getEncodedAuthority())
            && ("/".equals(page.getEncodedPath()) || "/index.html".equals(page.getEncodedPath()));
    }

    @PluginMethod
    public void setOrientation(PluginCall call) {
        String mode = call.getString(KEY);
        if (!"auto".equals(mode) && !"portrait".equals(mode) && !"landscape".equals(mode)) {
            call.reject("Unsupported orientation");
            return;
        }
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed() ||
                    !trustedPage(getBridge().getWebView().getUrl())) {
                call.reject("This setting is only available in the local game");
                return;
            }
            try {
                apply(activity, mode);
                activity.getSharedPreferences(SETTINGS, Context.MODE_PRIVATE).edit().putString(KEY, mode).apply();
                JSObject result = new JSObject();
                result.put(KEY, mode);
                call.resolve(result);
            } catch (IllegalStateException unavailable) {
                call.reject("Orientation is unavailable in this window");
            }
        });
    }
}
