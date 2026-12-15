package io.github.valdrmarr.ironjoker;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

import java.util.Locale;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TableOrientationPlugin.class);
        super.onCreate(savedInstanceState);
        TableOrientationPlugin.restore(this);
    }

    // BridgeActivity calls this for both the launch intent and a running
    // singleTask activity. Keep credentials and saved games on one local origin.
    static String invitation(Uri uri) {
        if (uri == null || !uri.isHierarchical() || uri.getPort() != -1 || uri.getUserInfo() != null) return null;
        String path = uri.getPath();
        boolean https = "https".equals(uri.getScheme()) && "valdrmarr.github.io".equals(uri.getHost())
                && ("/iron-joker/".equals(path) || "/iron-joker".equals(path));
        boolean test = "https".equals(uri.getScheme()) && "iron-joker-playtest.vesternblack.workers.dev".equals(uri.getHost())
                && ("/".equals(path) || "".equals(path));
        boolean app = "ironjoker".equals(uri.getScheme()) && "room".equals(uri.getHost())
                && ("".equals(path) || "/".equals(path));
        if ((!https && !test && !app) || uri.getQueryParameters("room").size() != 1) return null;
        String room = uri.getQueryParameter("room");
        if (room == null || !room.matches("[A-Za-z0-9]{9}")) return null;
        return room.toUpperCase(Locale.ROOT);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (getBridge() == null || intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        String room = invitation(intent.getData());
        if (room == null) return;
        // Never navigate to an incoming URL or pass through other parameters.
        WebView web = getBridge().getWebView();
        String local = "https://localhost/?room=" + room;
        if (!local.equals(web.getUrl())) web.loadUrl(local);
    }
}
