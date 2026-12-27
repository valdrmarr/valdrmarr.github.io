package io.github.valdrmarr.ironjoker;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;

/** Fetch only the public branch, with no per-user request fields or WebView bridge. */
final class NoticeTransport {
    static final String ENDPOINT =
        "https://raw.githubusercontent.com/valdrmarr/valdrmarr.github.io/iron-joker-notices/android.json";

    static String fetch() throws IOException {
        return read((HttpsURLConnection) new URL(ENDPOINT).openConnection());
    }

    static String read(HttpsURLConnection c) throws IOException {
        try {
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", "Iron-Joker-Android");
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(5000);
            c.setReadTimeout(5000);
            long began = System.nanoTime();
            if (c.getResponseCode() != 200 || c.getContentLength() > NoticeFeed.MAX_BYTES) return null;
            try (InputStream stream = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] data = new byte[4096];
                for (int n; (n = stream.read(data)) != -1;) {
                    if (out.size() + n > NoticeFeed.MAX_BYTES || System.nanoTime() - began > 10000000000L)
                        return null;
                    out.write(data, 0, n);
                }
                return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(out.toByteArray())).toString();
            }
        } finally {
            c.disconnect();
        }
    }
}
