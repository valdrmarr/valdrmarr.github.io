package io.github.valdrmarr.ironjoker;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class GameSmoke {
    private static final String ROOM = "SABCDEFGH";
    private static final String LINK = "https://iron-joker-playtest.vesternblack.workers.dev/?room=" + ROOM;
    private static final String NATIVE = "location.origin === 'https://localhost' && window.Capacitor?.isNativePlatform?.()";

    private String evaluate(ActivityScenario<MainActivity> app, String expr) throws Exception {
        LinkedBlockingQueue<String> answer = new LinkedBlockingQueue<>();
        app.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(expr,
            value -> answer.offer(value == null ? "null" : value)));
        String value = answer.poll(10, TimeUnit.SECONDS);
        assertNotNull("No answer from WebView", value);
        return value;
    }

    private void waitFor(ActivityScenario<MainActivity> app, String expr) throws Exception {
        long until = SystemClock.elapsedRealtime() + 90000;
        while (SystemClock.elapsedRealtime() < until) {
            if ("true".equals(evaluate(app, "!!(" + expr + ")"))) return;
            SystemClock.sleep(250);
        }
        fail("Timeout waiting for " + expr + ". Page state " +
            evaluate(app, "[location.origin,document.readyState,document.body?.dataset.screen,document.body?.innerText.slice(0,200)]"));
    }

    @Test
    public void offlineDeal() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, NATIVE + " && document.body?.dataset.screen==='lobby' && document.getElementById('start')");
            evaluate(app, "(() => {const nick=document.getElementById('player-nick'); nick.value='Mir';" +
                "nick.dispatchEvent(new Event('input',{bubbles:true}));" +
                "const mode=document.querySelector('[data-motion-choice]'); if(mode){" +
                "mode.value='reduced';mode.dispatchEvent(new Event('change',{bubbles:true}))}" +
                "document.getElementById('start').click()})()");
            waitFor(app, "document.body?.dataset.screen==='game' && document.querySelector('#hand .card')");
            waitFor(app, "localStorage.getItem('iron-joker.nickname')==='Mir'");
        }
    }

    @Test
    public void afterRestart() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, NATIVE + " && document.querySelector('#continue:not([hidden])')");
            evaluate(app, "document.getElementById('continue').click()");
            waitFor(app, "document.body?.dataset.screen==='game' && document.querySelector('#hand .card')");
        }
    }

    @Test
    public void invitation() throws Exception {
        assertNull(MainActivity.invitation(Uri.parse("https://example.net/?room=" + ROOM)));
        assertNull(MainActivity.invitation(Uri.parse(LINK + "&room=SECONDARY")));
        assertNull(MainActivity.invitation(Uri.parse("ironjoker://room?room=%2Ffoo")));
        assertEquals(ROOM, MainActivity.invitation(Uri.parse("ironjoker://room?room=" + ROOM)));
        assertEquals(ROOM, MainActivity.invitation(Uri.parse("https://valdrmarr.github.io/iron-joker/?room=" + ROOM)));
        Context context = ApplicationProvider.getApplicationContext();
        Intent invite = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK + "&v=0.6.0&discard=1"))
                .setPackage(context.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        assertNotNull("Missing intent filter", invite.resolveActivity(context.getPackageManager()));
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(invite)) {
            waitFor(app, NATIVE + " && new URL(location).searchParams.get('room')==='SABCDEFGH'" +
                " && !new URL(location).searchParams.has('discard') && localStorage.getItem('iron-joker.nickname')==='Mir'" +
                " && document.querySelector('#room-code-input')?.value==='SABCDEFGH'");
        }
    }
}
