package io.github.valdrmarr.ironjoker;

import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Parse only the verified android-latest alias maintained by iron_joker_apk.py. */
final class DirectRelease {
    static final String REPO = "valdrmarr/valdrmarr.github.io";
    static final String ENDPOINT = "https://api.github.com/repos/" + REPO + "/releases/tags/android-latest";
    static final String APK = "https://github.com/" + REPO + "/releases/download/android-latest/Iron-Joker.apk";
    private static final Pattern LABEL = Pattern.compile(
        "Iron Joker ([0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,5}) · Android \\(([1-9][0-9]{0,9})\\)");
    static String message(String json, int installed) throws JSONException {
        JSONObject release = new JSONObject(json);
        if (!"android-latest".equals(release.getString("tag_name")) ||
            release.getBoolean("draft") || release.getBoolean("prerelease")) return null;
        JSONArray assets = release.getJSONArray("assets");
        for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.getJSONObject(i);
            if (!"Iron-Joker.apk".equals(a.optString("name")) ||
                !"uploaded".equals(a.optString("state")) ||
                !APK.equals(a.optString("browser_download_url")) || a.optLong("size") <= 0 ||
                !a.optString("digest").matches("sha256:[a-f0-9]{64}")) continue;
            Matcher m = LABEL.matcher(a.optString("label"));
            if (!m.matches()) continue;
            long code = Long.parseLong(m.group(2));
            if (code > Integer.MAX_VALUE) continue;
            return "ij-direct:" + installed + ":" + code + ":" + m.group(1);
        }
        return null;
    }
}
