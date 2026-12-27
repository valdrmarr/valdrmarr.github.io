package io.github.valdrmarr.ironjoker;

import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

/**
 * A bounded, non-recursive reader for the closed v1 schema. Android's org.json
 * accepts duplicate fields, comments, non-decimal numbers and unquoted strings.
 * Reject malformed snapshots atomically so they cannot erase a good cache.
 */
final class NoticeFeed {
    static final int MAX_BYTES = 48 * 1024;
    static final long TTL = 24 * 60 * 60 * 1000L;
    private final String input;
    private int pos;
    private final Set<String> ids = new HashSet<>();
    private final SimpleDateFormat utc = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);

    private NoticeFeed(String input) {
        this.input = input;
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        utc.setLenient(false);
    }

    static String message(String json, int installed, long fetchedAt, long now) {
        if (json == null || json.length() > MAX_BYTES || json.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES
            || installed < 1 || fetchedAt <= 0 || fetchedAt > now || now - fetchedAt >= TTL) return null;
        try {
            return new NoticeFeed(json).parse(installed, fetchedAt, now);
        } catch (IllegalArgumentException | ParseException invalid) {
            return null;
        }
    }

    private static void require(boolean ok) {
        if (!ok) throw new IllegalArgumentException();
    }

    private void whitespace() {
        while (pos < input.length() && " \t\r\n".indexOf(input.charAt(pos)) >= 0) pos++;
    }

    private boolean take(char token) {
        whitespace();
        if (pos == input.length() || input.charAt(pos) != token) return false;
        pos++;
        return true;
    }

    private String key(Set<String> seen) {
        String name = text(16);
        require(seen.add(name) && take(':'));
        return name;
    }

    private int positiveInt() {
        whitespace();
        require(pos < input.length() && input.charAt(pos) != '0');
        int start = pos;
        while (pos < input.length() && input.charAt(pos) >= '0' && input.charAt(pos) <= '9') pos++;
        require(pos > start && pos - start <= 10);
        return Integer.parseInt(input.substring(start, pos));
    }

    private String text(int limit) {
        require(take('"'));
        StringBuilder out = new StringBuilder();
        boolean visible = false;
        while (pos < input.length()) {
            char c = input.charAt(pos++);
            if (c == '"') {
                require(visible && !Character.isHighSurrogate(out.charAt(out.length() - 1)));
                return out.toString();
            }
            if (c == '\\') {
                require(pos < input.length());
                c = input.charAt(pos++);
                if (c == 'u') {
                    require(pos + 4 <= input.length());
                    String hex = input.substring(pos, pos + 4);
                    require(hex.matches("[0-9a-fA-F]{4}"));
                    c = (char) Integer.parseInt(hex, 16);
                    pos += 4;
                } else {
                    // All other JSON escapes denote disallowed control characters.
                    require(c == '"' || c == '\\' || c == '/');
                }
            }
            require(out.length() < limit && c != '<' && c != '>' && !Character.isISOControl(c)
                && c != 0x061c && c != 0x200e && c != 0x200f
                && (c < 0x2028 || c > 0x202e) && (c < 0x2066 || c > 0x2069));
            boolean needsLow = out.length() > 0 && Character.isHighSurrogate(out.charAt(out.length() - 1));
            require(needsLow == Character.isLowSurrogate(c));
            if (!Character.isWhitespace(c) && !Character.isSpaceChar(c) && c != 0xfeff) visible = true;
            out.append(c);
        }
        throw new IllegalArgumentException();
    }

    private long date() throws ParseException {
        String s = text(20);
        require(s.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z"));
        return utc.parse(s).getTime();
    }

    private static boolean allowed(String url) {
        String game = "https://valdrmarr.github.io/iron-joker/";
        String releases = "https://github.com/valdrmarr/valdrmarr.github.io/releases/";
        if (!url.startsWith(game) && !url.startsWith(releases)) return false;
        String path = url.substring(url.startsWith(game) ? game.length() : releases.length());
        if (!path.matches("[A-Za-z0-9._~/-]*") || path.startsWith("/") || path.contains("//")) return false;
        for (String part : path.split("/")) if (part.equals(".") || part.equals("..")) return false;
        return true;
    }

    private void action() {
        require(take('{'));
        Set<String> fields = new HashSet<>();
        do {
            switch (key(fields)) {
                case "label": text(32); break;
                case "url": require(allowed(text(320))); break;
                default: throw new IllegalArgumentException();
            }
        } while (take(','));
        require(take('}') && fields.size() == 2);
    }

    private boolean item(int installed, long now) throws ParseException {
        require(take('{'));
        Set<String> fields = new HashSet<>();
        int min = 0, max = 0;
        long start = 0, end = 0;
        do {
            switch (key(fields)) {
                case "id":
                    String id = text(48);
                    require(id.matches("[a-z0-9][a-z0-9-]{0,47}") && ids.add(id));
                    break;
                case "type": require(text(11).matches("news|update|maintenance|tournament")); break;
                case "title": text(80); break;
                case "body": text(440); break;
                case "minCode": min = positiveInt(); break;
                case "maxCode": max = positiveInt(); break;
                case "start": start = date(); break;
                case "end": end = date(); break;
                case "action": action(); break;
                default: throw new IllegalArgumentException();
            }
        } while (take(','));
        require(take('}') && fields.size() == (fields.contains("action") ? 9 : 8));
        require(min <= max && start < end);
        // The WebView also evaluates start/end, including while a game is running.
        return min <= installed && installed <= max && now < end;
    }

    private String parse(int installed, long fetchedAt, long now) throws ParseException {
        require(take('{'));
        Set<String> fields = new HashSet<>();
        StringBuilder items = new StringBuilder();
        do {
            switch (key(fields)) {
                case "schema": require(positiveInt() == 1); break;
                case "notices":
                    require(take('['));
                    if (take(']')) break;
                    do {
                        require(ids.size() < 20);
                        int from = pos;
                        if (item(installed, now)) {
                            if (items.length() != 0) items.append(',');
                            // Only strictly validated fields can be present in this slice.
                            items.append(input, from, pos);
                        }
                    } while (take(','));
                    require(take(']'));
                    break;
                default: throw new IllegalArgumentException();
            }
        } while (take(','));
        require(take('}') && fields.size() == 2);
        whitespace();
        require(pos == input.length());
        return "ij-notices:{\"schema\":1,\"fetchedAt\":" + fetchedAt + ",\"notices\":[" + items + "]}";
    }
}
