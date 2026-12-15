package io.github.valdrmarr.ironjoker;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import android.util.Log;
import android.webkit.WebView;
import android.graphics.Canvas;
import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class GameSmoke {
    private static final String ROOM = "SABCDEFGH";
    private static final String LINK = "https://iron-joker-playtest.vesternblack.workers.dev/?room=" + ROOM;
    // The body and its buttons are parsed before the trailing script registers
    // orientation listeners. Wait for the complete embedded document on cold starts.
    private static final String NATIVE = "document.readyState==='complete' && location.origin === 'https://localhost' && window.Capacitor?.isNativePlatform?.()";
    private static final String DISPLAY = "iron-joker.orientation.v1";
    private static final String PLAYABLE = "document.body?.dataset.screen==='game' && " +
        "document.querySelectorAll('#hand .card').length===9 && document.querySelector('#hand .card.available')";
    private static final String HAND = "[...document.querySelectorAll('#hand .card')].map(c=>c.dataset.cardId).sort()";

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
            evaluate(app, "[location.origin,document.readyState,document.body?.dataset.screen,navigator.onLine,innerWidth,innerHeight," +
                "localStorage.getItem('iron-joker.orientation.v1'),typeof window.Capacitor?.Plugins?.TableOrientation?.setOrientation]"));
    }

    private void verifyOrientation(ActivityScenario<MainActivity> app, String mode) throws Exception {
        String shape = mode.equals("landscape") ? "innerWidth > innerHeight" :
            mode.equals("portrait") ? "innerHeight > innerWidth" : "true";
        waitFor(app, shape + " && localStorage.getItem('" + DISPLAY + "')==='" + mode + "'" +
            " && document.querySelector('[data-orientation-choice=" + mode + "][aria-pressed=true]')");
        int[] config = new int[2];
        long deadline = SystemClock.elapsedRealtime() + 10000;
        do {
            app.onActivity(activity -> {
                config[0] = activity.getRequestedOrientation();
                config[1] = activity.getResources().getConfiguration().orientation;
            });
            if (config[0] == TableOrientationPlugin.requested(mode)) break;
            SystemClock.sleep(120);
        } while (SystemClock.elapsedRealtime() < deadline);
        if (mode.equals("landscape")) {
            assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE, config[0]);
            assertEquals(Configuration.ORIENTATION_LANDSCAPE, config[1]);
        } else if (mode.equals("portrait")) {
            assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT, config[0]);
            assertEquals(Configuration.ORIENTATION_PORTRAIT, config[1]);
        } else {
            assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, config[0]);
        }
        Log.i("JokerTest", "Ready in " + mode);
        System.out.println("Verified native orientation " + mode + " " + evaluate(app, "[innerWidth,innerHeight]"));
    }

    private void chooseOrientation(ActivityScenario<MainActivity> app, String mode) throws Exception {
        waitFor(app, NATIVE + " && !!window.TableRooms");
        Log.i("JokerTest", "Loaded offline client, selecting " + mode);
        boolean atTable = "true".equals(evaluate(app, "document.body.dataset.screen==='game'"));
        String scope = atTable ? "#rules" : "#table-settings";
        if (atTable) {
            evaluate(app, "document.getElementById('rules-open').click();document.getElementById('sound-open').click()");
            waitFor(app, "document.querySelectorAll('#rules[open][data-page=sound] input[type=range][data-volume]').length===2");
            evaluate(app, "document.getElementById('menu-back').click();document.getElementById('display-open').click()");
        }
        else evaluate(app, "document.getElementById('table-settings').open=true");
        String button = "document.querySelector('" + scope + "[open] [data-orientation-choice=" + mode + "]:not(:disabled)')";
        waitFor(app, button + "?.getBoundingClientRect().width>0");
        evaluate(app, "window.testDocumentKept=true;" + button + ".click()");
        Log.i("JokerTest", "Choice stored: " + evaluate(app, "localStorage.getItem('"+DISPLAY+"')"));
        verifyOrientation(app, mode);
        assertEquals("true", evaluate(app, "window.testDocumentKept===true"));
        if (atTable) evaluate(app, "document.querySelector('#rules [data-close]').click()");
        else evaluate(app, "document.getElementById('table-settings').open=false");
    }

    // The test runner saves only synthetic offline games on its disposable
    // emulator. Never capture room links, live player data or connection state.
    private void offlineScreenshot(ActivityScenario<MainActivity> app, String name) throws Exception {
        assertEquals("true", evaluate(app, "document.body.dataset.screen==='game' && !new URL(location).searchParams.has('room')"));
        SystemClock.sleep(850);
        // Draw the current WebView on a software canvas. PixelCopy on some
        // Mesa AVDs returns stale GPU tiles after the landscape rotation.
        Log.i("JokerTest", "Capturing " + name);
        Bitmap[] shot = new Bitmap[1];
        app.onActivity(activity -> {
            WebView web = activity.getBridge().getWebView();
            shot[0] = Bitmap.createBitmap(web.getWidth(), web.getHeight(), Bitmap.Config.ARGB_8888);
            web.draw(new Canvas(shot[0]));
        });
        Bitmap screenshot = shot[0];
        Context context = ApplicationProvider.getApplicationContext();
        File directory = context.getExternalFilesDir(null);
        assertNotNull(directory);
        try (FileOutputStream stream = new FileOutputStream(new File(directory, name + ".png"))) {
            assertTrue(screenshot.compress(Bitmap.CompressFormat.PNG, 100, stream));
        } finally {
            screenshot.recycle();
        }
    }

    @Test
    public void offlineDeal() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, NATIVE + " && document.body?.dataset.screen==='lobby' && document.getElementById('start')");
            // Guest UI only. Never create a live profile or read any player credentials here.
            waitFor(app, "window.IronProfile && document.querySelector('#profile-open:not([hidden])')?.getBoundingClientRect().width>0");
            assertEquals("true", evaluate(app, "document.querySelector('script[data-relay]').dataset.relay===" +
                "'https://iron-joker-playtest.vesternblack.workers.dev'"));
            evaluate(app, "document.getElementById('profile-open').click()");
            waitFor(app, "document.querySelector('#profile[open] #profile-create') && document.querySelector('#profile-top')");
            evaluate(app, "document.getElementById('profile-login').click()");
            waitFor(app, "document.querySelector('#profile[open] input#profile-key[type=password]')");
            evaluate(app, "document.getElementById('profile-close').click()");
            waitFor(app, "!document.getElementById('profile').open");
            Log.i("JokerTest", "Guest profile, login form and leaderboard button verified offline");
            chooseOrientation(app, "landscape");
            evaluate(app, "(() => {const nick=document.getElementById('player-nick'); nick.value='Mir';" +
                "nick.dispatchEvent(new Event('input',{bubbles:true}));" +
                "const mode=document.querySelector('[data-motion-choice]'); if(mode){" +
                "mode.value='reduced';mode.dispatchEvent(new Event('change',{bubbles:true}))}" +
                "document.getElementById('start').click()})()");
            waitFor(app, "document.body?.dataset.screen==='game' && document.querySelector('#hand .card')");
            waitFor(app, "localStorage.getItem('iron-joker.nickname')==='Mir'");
            waitFor(app, "document.querySelector('#decision[data-panel=bid] .bid-option:enabled')");
            offlineScreenshot(app, "landscape-bid");
            Log.i("JokerTest", "Bid ready");
            evaluate(app, "document.querySelector('#decision[data-panel=bid] .bid-option:enabled').click()");
            waitFor(app, PLAYABLE);
            Context context = ApplicationProvider.getApplicationContext();
            assertTrue(context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit()
                .putString("offline-hand", evaluate(app, HAND)).commit());
            offlineScreenshot(app, "landscape-table");
            Log.i("JokerTest", "Offline hand ready");
        }
    }

    @Test
    public void afterRestart() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, NATIVE + " && document.querySelector('#continue:not([hidden])')");
            verifyOrientation(app, "landscape");
            evaluate(app, "document.getElementById('continue').click()");
            waitFor(app, PLAYABLE);
            Context context = ApplicationProvider.getApplicationContext();
            String saved = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString("offline-hand", "");
            assertEquals(saved, evaluate(app, HAND));
            chooseOrientation(app, "portrait");
            waitFor(app, PLAYABLE);
            assertEquals(saved, evaluate(app, HAND));
            offlineScreenshot(app, "portrait-table");
            // Synthetic offline seat. Do not send it to the real server.
            evaluate(app, "localStorage.setItem('iron-joker.server-seat.v1.SABCDEFGH'," +
                "JSON.stringify({code:'SABCDEFGH',token:'a'.repeat(64),seen:Date.now(),host:false,name:'Mir'}))");
            waitFor(app, "!!localStorage.getItem('iron-joker.server-seat.v1.SABCDEFGH')");
            SystemClock.sleep(2500);
        }
    }


    // Restricted to one fresh waiting room on the staging server. No match is
    // started and no invitations are sent. Store only its public room code here.
    private static final String STORE = "qa-room";
    private static final String READY =
        "document.getElementById('room-wait')?.hidden===false && " +
        "document.getElementById('room-connection')?.dataset.ok==='true' && " +
        "document.getElementById('room-start')?.hidden===false && window.TableRooms.saved()?.host";

    @Test
    public void stagingCreate() throws Exception {
        Context context = ApplicationProvider.getApplicationContext();
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, NATIVE + " && navigator.onLine && document.body?.dataset.screen==='lobby' && window.TableRooms");
            chooseOrientation(app, "auto");
            evaluate(app, "document.getElementById('friends-open').click()");
            waitFor(app, "document.getElementById('room-submit')?.dataset.action==='create'");
            evaluate(app, "document.getElementById('room-nick').value='Android QA';document.getElementById('room-submit').click()");
            waitFor(app, READY);
            String code = evaluate(app, "document.getElementById('room-code').textContent").replace("\"", "");
            assertTrue(code.matches("S[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}"));
            assertTrue(context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putString("code", code).commit());
            SystemClock.sleep(1200);
        }
    }

    @Test
    public void stagingResumeAndClose() throws Exception {
        Context context = ApplicationProvider.getApplicationContext();
        String code = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString("code", "");
        assertTrue(code.matches("S[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}"));
        Intent invite = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK.replace(ROOM, code)))
            .setPackage(context.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(invite)) {
            waitFor(app, NATIVE + " && navigator.onLine && document.getElementById('room-submit')?.dataset.action==='resume'");
            evaluate(app, "document.getElementById('room-submit').click()");
            waitFor(app, READY);
            assertTrue(evaluate(app, "document.getElementById('room-code').textContent").equals("\"" + code + "\""));
            evaluate(app, "window.TableRooms.leave().then(()=>{window.leftQA=true})");
            waitFor(app, "window.leftQA===true");
            evaluate(app, "window.TableRooms.inspect('" + code + "').catch(e=>{window.goneQA=e.status===404})");
            waitFor(app, "window.goneQA===true");
        }
    }

    @Test
    public void invitation() throws Exception {
        assertFalse(TableOrientationPlugin.trustedPage(LINK));
        assertFalse(TableOrientationPlugin.trustedPage("https://localhost.example.net/"));
        assertFalse(TableOrientationPlugin.trustedPage("http://localhost/"));
        assertTrue(TableOrientationPlugin.trustedPage("https://localhost/?room=" + ROOM));
        assertNull(MainActivity.invitation(Uri.parse("https://example.net/?room=" + ROOM)));
        assertNull(MainActivity.invitation(Uri.parse(LINK + "&room=SECONDARY")));
        assertNull(MainActivity.invitation(Uri.parse("ironjoker://room?room=%2Ffoo")));
        assertEquals(ROOM, MainActivity.invitation(Uri.parse("ironjoker://room?room=" + ROOM)));
        assertEquals(ROOM, MainActivity.invitation(Uri.parse("https://valdrmarr.github.io/iron-joker/?room=" + ROOM)));
        Context context = ApplicationProvider.getApplicationContext();
        Intent invite = new Intent(Intent.ACTION_VIEW, Uri.parse(LINK + "&v=0.6.4&discard=1"))
                .setPackage(context.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        assertNotNull("Missing intent filter", invite.resolveActivity(context.getPackageManager()));
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(invite)) {
            waitFor(app, NATIVE + " && new URL(location).searchParams.get('room')==='SABCDEFGH'" +
                " && !new URL(location).searchParams.has('discard') && localStorage.getItem('iron-joker.nickname')==='Mir'" +
                " && document.querySelector('#room-code-input')?.value==='SABCDEFGH'" +
                " && document.getElementById('room-submit')?.dataset.action==='resume'" +
                " && document.getElementById('room-android')?.hidden");
            verifyOrientation(app, "portrait");
        }
    }
}
