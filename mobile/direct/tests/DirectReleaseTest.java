package io.github.valdrmarr.ironjoker;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Objects;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Host-JVM tests of the direct APK's real parser, using Android org.json. */
public final class DirectReleaseTest {
    private static final String API = "https://api.github.com/repos/valdrmarr/valdrmarr.github.io/releases/tags/android-latest";
    private static final String APK = "https://github.com/valdrmarr/valdrmarr.github.io/releases/download/android-latest/Iron-Joker.apk";
    private static final String DIGEST = "sha256:88b7880dd8ac836551546b5b8e36b4815527d3e032c5d5bc1e2084260587af0a";
    private static final String LABEL = "Iron Joker 0.7.9 · Android (7009)";
    private static int passed;

    // Fields from the published 0.7.9 android-latest alias. A release body, asset
    // API URL, and label are distinct from the user-facing download URL.
    private static JSONObject asset() throws JSONException {
        return new JSONObject()
            .put("id", 921444368)
            .put("url", "https://api.github.com/repos/valdrmarr/valdrmarr.github.io/releases/assets/921444368")
            .put("name", "Iron-Joker.apk")
            .put("label", LABEL)
            .put("content_type", "application/vnd.android.package-archive")
            .put("state", "uploaded")
            .put("size", 43880210)
            .put("digest", DIGEST)
            .put("browser_download_url", APK);
    }

    private static JSONObject release(JSONObject... assets) throws JSONException {
        JSONArray list = new JSONArray();
        for (JSONObject asset : assets) list.put(asset);
        return new JSONObject()
            .put("tag_name", "android-latest")
            .put("name", "Ирон Джокер · Скачать для Android")
            .put("draft", false)
            .put("prerelease", false)
            .put("assets", list);
    }

    private static void equal(String name, String expected, String actual) {
        if (!Objects.equals(expected, actual))
            throw new AssertionError(name + " expected " + expected + ", got " + actual);
        passed++;
    }

    private static void reject(String name, JSONObject candidate) throws JSONException {
        equal(name, null, DirectRelease.message(candidate.toString(), 7008));
    }

    private static void malformed(String name, String json) throws JSONException {
        try {
            DirectRelease.message(json, 7008);
        } catch (JSONException expected) {
            passed++;
            return;
        }
        throw new AssertionError(name + " should raise JSONException");
    }

    public static void main(String[] args) throws Exception {
        equal("GitHub API", API, DirectRelease.ENDPOINT);
        equal("download URL", APK, DirectRelease.APK);
        String current = release(asset()).toString();
        equal("upgrade", "ij-direct:7008:7009:0.7.9", DirectRelease.message(current, 7008));
        equal("already installed", "ij-direct:7009:7009:0.7.9", DirectRelease.message(current, 7009));
        // JS must hear about a rollback to clear an earlier update badge.
        equal("rollback", "ij-direct:7010:7009:0.7.9", DirectRelease.message(current, 7010));
        equal("two-digit patch", "ij-direct:7009:7010:0.7.10", DirectRelease.message(
            release(asset().put("label", "Iron Joker 0.7.10 · Android (7010)")).toString(), 7009));
        equal("future version", "ij-direct:7010:1002003:1.2.3", DirectRelease.message(
            release(asset().put("label", "Iron Joker 1.2.3 · Android (1002003)")).toString(), 7010));
        equal("highest Java int", "ij-direct:7009:2147483647:1.2.3", DirectRelease.message(
            release(asset().put("label", "Iron Joker 1.2.3 · Android (2147483647)")).toString(), 7009));
        equal("skip temporary assets", "ij-direct:7008:7009:0.7.9", DirectRelease.message(
            release(asset().put("name", "previous-android.bak"),
                    asset().put("name", "next-android.apk"),
                    asset().put("state", "starter"), asset()).toString(), 7008));

        reject("unrelated tag", release(asset()).put("tag_name", "iron-joker-v0.7.9"));
        reject("draft", release(asset()).put("draft", true));
        reject("prerelease", release(asset()).put("prerelease", true));
        reject("empty assets", release().put("body", APK + " " + LABEL));
        reject("renamed file", release(asset().put("name", "Iron-Joker-0.7.9-direct.apk")));
        reject("incomplete upload", release(asset().put("state", "starter")));
        reject("zero bytes", release(asset().put("size", 0)));
        reject("negative bytes", release(asset().put("size", -1)));
        for (String field : new String[]{"size", "name", "state", "digest", "label", "browser_download_url"}) {
            JSONObject incomplete = asset();
            incomplete.remove(field);
            reject("missing " + field, release(incomplete));
        }
        for (String link : new String[]{
                APK.replace("https:", "http:"), APK.replace("github.com", "github.com.example.org"),
                APK.replace("github.com/", "github.com@example.org/"),
                APK.replace("valdrmarr/", "another-owner/"), APK.replace("android-latest", "latest"),
                APK + "?source=other", APK + "#other", APK + ".bak", ""}) {
            reject("download " + link, release(asset().put("browser_download_url", link)));
        }
        for (String hash : new String[]{
                "", DIGEST.substring(1), DIGEST.substring(0, DIGEST.length() - 1),
                DIGEST + "0", DIGEST.replace("sha256", "sha1"), DIGEST.replace('8', 'g')}) {
            reject("digest " + hash, release(asset().put("digest", hash)));
        }
        for (String label : new String[]{
                "", LABEL + " beta", LABEL + "\n", " " + LABEL, "0.7.9",
                LABEL.replace("0.7.9", "0.7"), LABEL.replace("0.7.9", "0.7.9.1"),
                LABEL.replace("0.7.9", "123456.7.9"), LABEL.replace("0.7.9", "0.7.9-rc1"),
                LABEL.replace(" · ", " - "), LABEL.replace("Android", "iOS"),
                LABEL.replace("7009", "0"), LABEL.replace("7009", "07009"),
                LABEL.replace("7009", "-1"), LABEL.replace("7009", "2147483648"),
                LABEL.replace("7009", "99999999999"), LABEL + ":https://example.org"}) {
            reject("label " + label, release(asset().put("label", label)));
        }
        malformed("empty response", "");
        malformed("truncated release", "{\"tag_name\":");
        malformed("array instead of release", "[]");
        malformed("GitHub error", "{\"message\":\"API rate limit exceeded\"}");
        malformed("wrong asset container", release().put("assets", "invalid").toString());
        malformed("non-object asset", release().put("assets", new JSONArray().put(123)).toString());
        for (String field : new String[]{"tag_name", "draft", "prerelease", "assets"}) {
            JSONObject incomplete = release(asset());
            incomplete.remove(field);
            malformed("missing release " + field, incomplete.toString());
        }
        // Optional full, local GitHub release JSON from the 0.7.9 alias.
        if (args.length == 1) {
            String actual = new String(Files.readAllBytes(Paths.get(args[0])), StandardCharsets.UTF_8);
            equal("GitHub 0.7.9 fixture", "ij-direct:7008:7009:0.7.9", DirectRelease.message(actual, 7008));
        } else if (args.length > 1) throw new IllegalArgumentException("Expected zero or one fixture");
        System.out.println("DirectRelease: " + passed + " checks passed");
    }
}
