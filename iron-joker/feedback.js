// All sounds share a single mute control. The lobby and table
// also share a single music transport, so changing screens never restarts it.
const TableFeedback = (() => {
  "use strict";
  const preference = "iron-joker.muted";
  let muted = false;
  let musicEnabled = true;
  try { muted = localStorage.getItem(preference) === "1"; } catch {}
  try { musicEnabled = localStorage.getItem("iron-joker.music") !== "0"; } catch {}
  const appleTouch = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let session;
  try { session = navigator.audioSession; } catch {}
  let context, output, felt, musicBus, resumeSince;
  let clockCheck, stalledAt;
  let pageActive = true, wasRunning = false;
  let trackURL, track, musicBuffer, trackStarted, trackPosition = 0;
  let musicLoading = false, retryMusicAt = 0;
  // Fallback if the small inline sample bank is unavailable.
  // Kenney, Casino Audio and Impact Sounds, CC0 1.0.
  // https://kenney.nl/assets/casino-audio and https://kenney.nl/assets/impact-sounds
  // CardShuffle, Slide 1/5/6/8, Shove 3/4, Place 1–4, Fan 1 and
  // impactWood_medium_002 were trimmed, mixed to mono and packed into a single WAV.
  // Each pair gives a start and a length in milliseconds.
  const clips = {
    shuffle:[0,445], deal1:[448,77], deal2:[528,88], deal3:[619,96],
    // Friction layers, past the original tabletop knock.
    travel:[762,148], place1:[1576,140], place2:[785,124], collect:[1096,319],
    lift:[1418,97], under:[1518,202], bid:[1723,81], slap:[1807,145], reveal:[1807,145]
  };
  const deals = [clips.deal1, clips.deal2, clips.deal3];
  const placements = [clips.place1, clips.place2];
  const voices = new Map();
  let variation = 0;
  let nextDeal = 0, nextPlacement = 0, recording, loading, decoding, pending;
  const effects = [
    {url:"audio/card-play.mp3", level:.075, peak:.54},
    {url:"audio/joker-hit.mp3", level:.15, peak:.89}
  ];
  const menuBuffers = new Map();
  let pendingMenu;

  // Older WebKit supports only the callback form of decodeAudioData.
  function decode(bytes, decoder = context) {
    return new Promise((resolve, reject) => {
      decoder.decodeAudioData(bytes, resolve, reject)?.then(resolve, reject);
    });
  }

  // Compensate for MP3 padding and decoder-dependent gain once at load.
  // Leave the source waveforms intact; start the contact at its first attack.
  function measure(clip, buffer) {
    const data = buffer.getChannelData(0);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    if (!(peak > .0001)) throw new Error("Missing card audio");
    const rate = buffer.sampleRate;
    const onset = data.findIndex(v => Math.abs(v) > peak * .015);
    const start = Math.max(0, onset / rate - .002);
    const end = Math.min(data.length, onset + Math.round(.09 * rate));
    let energy = 0;
    for (let i = onset; i < end; i++) energy += data[i] * data[i];
    clip.levelScale = Math.min(clip.peak / peak, clip.level / Math.sqrt(energy / (end - onset)));
    clip.offset = start;
    clip.buffer = buffer;
  }
  async function loadEffect(clip) {
    if (clip.buffer || clip.busy || performance.now() < clip.retryAt) return;
    clip.busy = true;
    try {
      const response = await fetch(clip.url);
      if (!response.ok) throw new Error("Missing card clip");
      measure(clip, await decode(await response.arrayBuffer()));
      flushPending();
    } catch {
      // The packed foley remains available even offline. Avoid a fetch on
      // every tap if the browser lacks a codec or the connection is down.
      clip.retryAt = performance.now() + 15000;
    } finally { clip.busy = false; }
  }

  function preload() {
    if (!loading) loading = fetch("audio/card-foley.wav")
      .then(response => response.ok ? response.arrayBuffer() : null)
      .catch(() => null);
    return loading;
  }
  // A small lookup table makes unlocking the audio cheap on mobile. No
  // codec support, second network request, or asynchronous decoding needed.
  function unpackFoley() {
    if (typeof TableFoley === "undefined") return false;
    const values = Float32Array.from({length:256}, (_, i) =>
      Math.sign(i - 128) * Math.expm1(Math.abs(i - 128) * Math.log(256) / 127) / 255);
    try {
      for (const [name, clip] of Object.entries(clips)) {
        const bytes = atob(TableFoley[name]);
        const buffer = context.createBuffer(1, bytes.length, 24000);
        const pcm = buffer.getChannelData(0);
        for (let i = 0; i < bytes.length; i++) pcm[i] = values[bytes.charCodeAt(i)];
        voices.set(clip, buffer);
      }
      return true;
    } catch { voices.clear(); return false; }
  }
  async function prepareRecordings() {
    if (voices.size || recording || decoding) return;
    if (unpackFoley()) { flushPending(); return; }
    decoding = true;
    try {
      const bytes = await preload();
      if (bytes) recording = await decode(bytes);
    } catch { /* Retry a failed load or decode on the next gesture. */ }
    finally { loading = null; decoding = false; }
    flushPending();
  }

  // Decode the MP3 once at 24 kHz. A one-frame offline context selects
  // the sample rate without allocating a second full-length render buffer.
  async function loadMusic() {
    if (musicLoading || performance.now() < retryMusicAt) return;
    musicLoading = true;
    try {
      const response = await fetch(trackURL);
      if (!response.ok) throw new Error("Missing music");
      const bytes = await response.arrayBuffer();
      if (!musicEnabled || muted) return;
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      let buffer;
      if (Offline) {
        // decodeAudioData detaches its input, even on failure. Keep the
        // compressed original for a single live-decoder retry, no refetch.
        try { buffer = await decode(bytes.slice(0), new Offline(2, 1, 24000)); } catch {}
      }
      if (!buffer?.duration) {
        if (!context || !musicEnabled || muted) return;
        buffer = await decode(bytes);
      }
      if (!buffer.duration) throw new Error("Empty music");
      musicBuffer = buffer;
    } catch {
      // A temporary network error shouldn't block the cards or trigger
      // repeated fetches on every touch event.
      retryMusicAt = performance.now() + 10000;
    } finally { musicLoading = false; }
    if (musicBuffer) syncMusic();
  }
  function stopMusic() {
    if (!track) return;
    const source = track;
    track = null;
    const elapsed = Math.max(0, source.context.currentTime - trackStarted);
    trackPosition = (trackPosition + elapsed) % musicBuffer.duration;
    try { source.stop(); } catch { /* The output may already have closed. */ }
    source.disconnect();
  }
  function syncMusic() {
    if (!musicEnabled || !trackURL || muted || !pageActive || document.hidden ||
        !context || context.state === "closed") {
      stopMusic();
      return;
    }
    if (!musicBuffer) {
      loadMusic();
      return;
    }
    if (!audible()) {
      stopMusic();
      return;
    }
    if (track) return;
    // A BufferSource is single-use, but the decoded buffer survives both
    // pauses and the replacement of an interrupted playback context.
    const source = context.createBufferSource();
    source.buffer = musicBuffer;
    source.loop = true;
    source.connect(musicBus);
    trackStarted = context.currentTime;
    musicBus.gain.setValueAtTime(0, trackStarted);
    musicBus.gain.linearRampToValueAtTime(.12, trackStarted + .025);
    source.start(trackStarted, trackPosition);
    track = source;
  }

  // Short, original two-note UI cues. A rounded attack, pitch drop and
  // lightly saturated overtones keep the sound soft on small speakers.
  function menuBuffer(kind) {
    if (menuBuffers.has(kind)) return menuBuffers.get(kind);
    const rate = 22050;
    const confirm = kind === "confirm", back = kind === "back";
    const hz = confirm || back ? 392 : 523.25;
    const length = confirm ? .16 : back ? .112 : .085;
    const buffer = context.createBuffer(1, Math.round(length * rate), rate);
    const data = buffer.getChannelData(0);
    const tau = 2 * Math.PI;
    function pulse(t, f, decay) {
      if (t <= 0) return 0;
      const phi = tau * (f * t + .92 * (1 - Math.exp(-t * 210)));
      const env = Math.min(1, t * 850) * Math.exp(-t * decay);
      return env * Math.tanh(1.46 * Math.sin(phi) + .28 * Math.sin(2.01 * phi) + .16 * Math.sin(3 * phi));
    }
    for (let i=0; i<data.length; i++) {
      const t = i / rate;
      const note = pulse(t, hz, 53) + .52 * pulse(t, hz / 2, 45);
      const echo = confirm ? pulse(t - .046, 587.33, 35) : back ? pulse(t - .022, 261.63, 47) : 0;
      data[i] = .125 * (note + .93 * echo) * Math.min(1, (length - t) * 70);
    }
    menuBuffers.set(kind, buffer);
    return buffer;
  }
  function menuCue(kind) {
    if (!context || muted || document.hidden || !pageActive) return;
    if (!audible()) { pendingMenu = {kind, at:performance.now()}; return; }
    const source = context.createBufferSource();
    source.buffer = menuBuffer(kind);
    source.connect(output);
    source.onended = () => source.disconnect();
    source.start();
  }
  function menuEvent(event) {
    if (!event.isTrusted || muted || document.body.dataset.screen === "game") return;
    const target = event.target;
    // Buttons emit a click, while radio labels and selects use only change.
    // In particular a label's forwarded click must not sound twice.
    if (event.type === "change") {
      if (target.matches?.('input[type="radio"], input[type="checkbox"], select')) menuCue("nav");
      return;
    }
    const button = target.closest?.("button, summary, #friends-open");
    if (!button || button.disabled || button.id === "sound-toggle") return;
    const back = button.matches("[data-close], #room-back, #room-leave-confirm") ||
      (button.matches("summary") && button.parentElement.open);
    const confirm = button.matches("#start, #continue, #room-start, #confirm, #room-submit, #room-resume, [data-avatar-id], [data-deck-id]");
    menuCue(back ? "back" : confirm ? "confirm" : "nav");
  }

  function canPlay() { return pageActive && !muted && !document.hidden; }
  function stalled() { return stalledAt !== undefined && context.currentTime <= stalledAt; }
  function audible() { return canPlay() && context?.state === "running" && !stalled(); }

  // WebKit #323104: even an advancing clock can coexist with a lost
  // playback category. Release it on mute/background, then select it
  // again on unmute/return. Reassigning the same type can be a no-op.
  function setSession(playing) {
    const type = playing ? "playback" : "ambient";
    try { if (session && session.type !== type) session.type = type; } catch {}
  }
  function cancelClockCheck() {
    clearTimeout(clockCheck);
    clockCheck = undefined;
  }
  function retireOutput() {
    cancelClockCheck();
    stopMusic();
    const previous = context;
    try { output?.disconnect(); } catch {}
    context = output = musicBus = felt = null;
    resumeSince = stalledAt = undefined;
    wasRunning = false;
    try { previous?.close()?.catch(() => {}); } catch {}
  }
  // WebKit #263627: after a call or app switch the state may read
  // "running" while the renderer is frozen. Probe once after activation,
  // never poll in the background. Try one soft restart. If even suspend()
  // hangs, the next real gesture can replace the disconnected renderer.
  function checkClock() {
    if (clockCheck !== undefined || !canPlay() || context?.state !== "running") return;
    const active = context, start = active.currentTime;
    clockCheck = setTimeout(() => {
      clockCheck = undefined;
      if (context !== active || !canPlay() || active.state !== "running") return;
      if (active.currentTime > start) {
        if (stalledAt !== undefined) {
          stalledAt = undefined;
          syncMusic();
          flushPending();
        }
        return;
      }
      // A quick second interruption can cancel the first recovery probe.
      // Only a second failure at the very same position is a hard stall.
      if (stalled()) return;
      stalledAt = start;
      stopMusic();
      try {
        active.suspend().then(() => {
          if (context === active && canPlay()) resumeOutput();
        }).catch(() => {});
      } catch {}
    }, 650);
  }
  function resumeOutput() {
    const active = context;
    if (resumeSince === undefined) resumeSince = performance.now();
    try {
      active.resume().then(() => {
        if (context !== active || active.state !== "running") return;
        wasRunning = true;
        resumeSince = undefined;
        syncMusic();
        flushPending();
        checkClock();
      }).catch(() => {});
    } catch {}
  }
  function activate(gesture = false) {
    if (!canPlay()) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    // On iPhone/iPad create the renderer inside the first actual user
    // gesture, including when a page is restored before the first tap.
    if (appleTouch && !gesture && (!context || context.state === "closed")) return;
    try {
      const timedOut = resumeSince !== undefined && performance.now() - resumeSince > 1500;
      if (context && (context.state === "closed" ||
          (gesture && (stalled() || (context.state !== "running" && timedOut))))) retireOutput();
      const fresh = !context || context.state === "closed";
      if (fresh) {
        setSession(true);
        try { context = new Audio({latencyHint:"interactive"}); }
        catch { context = new Audio(); }
        wasRunning = context.state === "running";
        output = context.createGain();
        output.gain.value = .62;
        output.connect(context.destination);
        musicBus = context.createGain();
        musicBus.gain.value = .12;
        musicBus.connect(output);
        // Keep the edge of a flick but soften the abrasive top of the deck.
        // This filter is only for the existing foley, not the two new clips.
        felt = context.createBiquadFilter();
        felt.type = "lowpass";
        felt.frequency.value = Math.min(5200, context.sampleRate * .43);
        felt.Q.value = -3;
        const rumble = context.createBiquadFilter();
        rumble.type = "highpass";
        rumble.frequency.value = 92;
        rumble.Q.value = -3;
        felt.connect(rumble).connect(output);
        let lastState = context.state;
        context.addEventListener("statechange", event => {
          if (event.target !== context) return;
          const previous = lastState;
          lastState = context.state;
          if (lastState === "running") {
            wasRunning = true;
            resumeSince = undefined;
            checkClock();
          }
          if (previous === "interrupted" && lastState === "suspended") restoreAudio();
          else syncMusic();
          flushPending();
        });
      }
      if (gesture && context.state !== "running") resumeOutput();
      if (gesture && (fresh || context.state !== "running")) {
        const prime = context.createBufferSource();
        prime.buffer = context.createBuffer(1, 1, context.sampleRate);
        prime.connect(output);
        prime.start();
      }
      prepareRecordings();
      for (const clip of effects) loadEffect(clip);
      syncMusic();
      checkClock();
    } catch { retireOutput(); }
  }
  function unlock(event) {
    if (!event.isTrusted || event.target.closest?.("#sound-toggle")) return;
    // On iOS create or prime the context synchronously in the touchend gesture.
    if (event.type !== "click" && event.pointerType === "touch" && "ontouchstart" in window) return;
    activate(true);
  }
  for (const type of ["touchend", "pointerdown", "pointerup", "keydown", "click"]) {
    window.addEventListener(type, unlock, {capture:true, passive:true});
  }
  window.addEventListener("click", menuEvent, true);
  window.addEventListener("change", menuEvent, true);

  function syncButton(button) {
    button.dataset.muted = String(muted);
    button.setAttribute("aria-label", "Звук");
    button.setAttribute("aria-pressed", String(!muted));
    button.title = muted ? "Включить звук" : "Выключить звук";
  }
  function bindToggle() {
    const button = document.getElementById("sound-toggle");
    if (!button) return;
    syncButton(button);
    button.addEventListener("click", event => {
      muted = !muted;
      pending = pendingMenu = null;
      try { localStorage.setItem(preference, muted ? "1" : "0"); } catch {}
      if (muted) {
        if (output) output.gain.setTargetAtTime(0, context.currentTime, .005);
        restoreAudio();
      } else {
        // The speaker doubles as manual recovery if iOS reports success
        // but the physical output is silent. Keep music preference/position.
        if (appleTouch && context) retireOutput();
        if (output) output.gain.setTargetAtTime(.62, context.currentTime, .005);
        retryMusicAt = 0;
        setSession(true);
        activate(event.isTrusted);
        menuCue("confirm");
      }
      syncButton(button);
    });
    const music = document.getElementById("music-enabled");
    if (music) {
      trackURL = music.dataset.track;
      music.checked = musicEnabled;
      music.addEventListener("change", event => {
        musicEnabled = music.checked;
        try { localStorage.setItem("iron-joker.music", musicEnabled ? "1" : "0"); } catch {}
        if (musicEnabled) {
          retryMusicAt = 0;
          unlock(event);
        }
        syncMusic();
      });
    }
    // Keep autoplay where allowed. iOS waits for a trusted gesture.
    if (musicEnabled) activate();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindToggle, {once:true});
  else bindToggle();
  function restoreAudio() {
    if (!canPlay()) {
      cancelClockCheck();
      pending = pendingMenu = null;
      stopMusic();
      if (context) setSession(false);
      return;
    }
    if (!context || context.state === "closed") {
      if (musicEnabled) activate();
      return;
    }
    setSession(true);
    if (wasRunning && (context.state === "interrupted" || context.state === "suspended")) {
      resumeOutput();
    } else syncMusic();
    checkClock();
  }
  document.addEventListener("visibilitychange", restoreAudio);
  session?.addEventListener?.("statechange", restoreAudio);
  window.addEventListener("pagehide", () => { pageActive = false; restoreAudio(); });
  window.addEventListener("pageshow", () => { pageActive = true; restoreAudio(); });
  window.addEventListener("focus", restoreAudio);

  function flushPending() {
    if (!audible()) return;
    if (pendingMenu) {
      const cue = pendingMenu;
      pendingMenu = null;
      if (performance.now() - cue.at < 280) menuCue(cue.kind);
    }
    if (!pending || (!voices.size && !recording && !pending.effect?.buffer)) return;
    const sound = pending;
    pending = null;
    if (performance.now() - sound.at < 280) playRecording(sound.clip, sound.level, sound.rate, sound.effect);
  }
  function playRecording(clip, level, rate = 1, effect) {
    if (!context || muted || document.hidden || !pageActive) return;
    const voice = effect?.buffer || voices.get(clip) || recording;
    if (!audible() || !voice) {
      pending = {clip, level, rate, effect, at:performance.now()};
      return;
    }
    const source = context.createBufferSource();
    const sampled = !!effect?.buffer;
    const offset = sampled ? effect.offset : voice === recording ? clip[0] / 1000 : 0;
    const duration = voice === recording ? clip[1] / 1000 : voice.duration - offset;
    source.buffer = voice;
    if (sampled) {
      rate = 1;
      level = effect.levelScale;
    } else {
      // Subtle variations for the old foley, without consuming the game's RNG.
      variation = (variation + .618034) % 1;
      rate *= .959 + .082 * variation;
      level *= .95 + .10 * ((variation * 7) % 1);
    }
    source.playbackRate.value = rate;
    const gain = context.createGain();
    const now = context.currentTime;
    const end = now + duration / rate;
    const glide = clip === clips.travel;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + Math.min(glide ? .048 : .002, (end-now)*.25));
    gain.gain.setValueAtTime(level, end - Math.min(glide ? .044 : .018, (end-now)*.25));
    gain.gain.linearRampToValueAtTime(0, end);
    source.connect(gain).connect(sampled ? output : felt);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(now, offset, duration);
  }
  function shuffle() {
    playRecording(clips.shuffle, .66, 1.06);
  }
  function deal() {
    // Let the tails overlap gently at the table's 87 ms deal interval.
    playRecording(deals[nextDeal], [.42, .38, .44][nextDeal], 1);
    nextDeal = (nextDeal + 1) % deals.length;
  }
  function move() {
    playRecording(clips.travel, .39, .96);
  }
  // The draw for the first ace is slow enough to hear two distinct events.
  // In the fast deal, one short flick per card keeps the packet legible.
  function draw() { playRecording(clips.lift, .48); }
  function tap() { playRecording(clips.place2, .54, 1.03); }
  function reveal() { playRecording(clips.reveal, .49, 1.1); }
  function declare(mode) {
    if (mode === "high" && !effects[1].buffer) playRecording(clips.lift, .40);
    if (mode === "low") playRecording(clips.under, .53, .89);
  }
  function impact(slam, haptics, mode) {
    if (slam && haptics && !document.hidden && navigator.userActivation?.hasBeenActive !== false) {
      try { navigator.vibrate?.(42); } catch {}
    }
    if (slam) {
      playRecording(clips.slap, .94, 1.01, effects[1]);
    } else if (mode !== "low") {
      playRecording(placements[nextPlacement], .74, .96, effects[0]);
      nextPlacement = (nextPlacement + 1) % placements.length;
    }
  }
  function collect() {
    playRecording(clips.collect, .74, 1.03);
  }
  function bid(value) {
    playRecording(clips.bid, value === 0 ? .38 : .53);
  }
  return {shuffle, deal, draw, tap, reveal, move, declare, impact, collect, bid, audible};
})();
