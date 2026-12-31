package io.github.valdrmarr.ironjoker;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Read-only fallback for rate-limited GitHub API responses. Never execute
 * HTML, follow a link, or obtain the destination APK URL from this document.
 * The Direct client always downloads from its existing fixed GitHub endpoint.
 */
final class DirectPage {
    static final String ENDPOINT = "https://valdrmarr.github.io/iron-joker/download/";
    private static final Pattern RELEASE = Pattern.compile(
            "href=\"https://github\\.com/valdrmarr/valdrmarr\\.github\\.io/releases/download/"
            + "iron-joker-v(0\\.7\\.([1-9][0-9]{0,1}|0))/Iron-Joker-\\1-direct\\.apk\" download(?:\\s|>)");
    private static final Pattern DIGEST = Pattern.compile("<code>[a-f0-9]{64}</code>");
    static String message(String html, int installed) {
        if (html == null || html.length() > 131072) return null;
        Matcher m = RELEASE.matcher(html);
        if (!m.find()) return null;
        String version = m.group(1);
        int code = 7000 + Integer.parseInt(m.group(2));
        if (m.find() || !DIGEST.matcher(html).find() ||
                !html.contains("<span>Версия " + version + "</span>") ||
                !html.contains("href=\"https://valdrmarr.github.io/iron-joker/?v=" + version + "\"")) return null;
        return "ij-direct:" + installed + ":" + code + ":" + version;
    }
}
