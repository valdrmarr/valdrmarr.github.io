// The card sounds are recorded. The optional piano plays through the same master.
const TableFeedback = (() => {
  "use strict";
  const preference = "iron-joker.muted";
  let muted = false;
  let musicEnabled = false;
  try { muted = localStorage.getItem(preference) === "1"; } catch {}
  try { musicEnabled = localStorage.getItem("iron-joker.music") === "1"; } catch {}
  let context, output, musicBus, piano;
  // WA0035 supplied three 72 ms card movements. WA0034 supplied the table contact.
  const soundFiles = {deal:"audio/deal-35.wav", table:"audio/table-34.wav"};
  const recordings = {};
  const dealSlice = .072;
  let nextDeal = 0, loading;
  let musicTimer = null, phrase = 0;
  const musicVoices = new Set();
  // Open voicings, played as unevenly spaced piano chords. The last note of one
  // phrase decays into silence before the next change of harmony.
  const phrases = [
    {notes:[50, 57, 64, 65], pause:7100}, {notes:[46, 57, 62], pause:5750},
    {notes:[53, 60, 67, 69], pause:8200}, {notes:[48, 55, 62], pause:6600},
    {notes:[43, 53, 58, 65], pause:7600}, {notes:[45, 55, 61], pause:6300}
  ];

  function prepareRecordings() {
    if (loading) return loading;
    const OfflineAudio = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineAudio) return;
    try {
      const decoder = new OfflineAudio(1, 1, 24000);
      loading = Promise.all(Object.entries(soundFiles).map(async ([name, url]) => {
        if (recordings[name]) return;
        const response = await fetch(url);
        if (!response.ok) throw Error("Card audio unavailable");
        recordings[name] = await decoder.decodeAudioData(await response.arrayBuffer());
      })).catch(() => { loading = null; });
    } catch { /* The game also runs on devices without Web Audio. */ }
    return loading;
  }
  prepareRecordings();

  function canPlayMusic() {
    return musicEnabled && audible() && document.body.dataset.screen === "game";
  }
  function playPhrase() {
    musicTimer = null;
    if (!canPlayMusic()) return;
    const chord = phrases[phrase];
    phrase = (phrase + 1) % phrases.length;
    const t = context.currentTime;
    chord.notes.forEach((note, i) => {
      const start = t + [0, .057, .137, .36][i];
      const length = i === 0 ? 3.8 : 3.1;
      const tone = context.createOscillator();
      tone.setPeriodicWave(piano);
      tone.frequency.value = 440 * 2 ** ((note - 69) / 12);
      const gain = context.createGain();
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(i === 0 ? .135 : .103, start + .009);
      gain.gain.exponentialRampToValueAtTime(.041, start + .24);
      gain.gain.exponentialRampToValueAtTime(.0001, start + length);
      tone.connect(gain).connect(musicBus);
      musicVoices.add(tone);
      tone.onended = () => { musicVoices.delete(tone); tone.disconnect(); gain.disconnect(); };
      tone.start(start); tone.stop(start + length);
    });
    musicTimer = setTimeout(playPhrase, chord.pause);
  }
  function stopMusic() {
    clearTimeout(musicTimer);
    musicTimer = null;
    if (!musicBus) return;
    const t = context.currentTime;
    musicBus.gain.setTargetAtTime(0, t, .012);
    for (const voice of musicVoices) voice.stop(t + .06);
  }
  function syncMusic() {
    if (!canPlayMusic()) { stopMusic(); return; }
    if (musicTimer === null) {
      musicBus.gain.setTargetAtTime(.31, context.currentTime, .02);
      musicTimer = setTimeout(playPhrase, 320);
    }
  }

  function unlock(event) {
    if (!event.isTrusted || muted || document.hidden) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!context) {
        context = new Audio({latencyHint:"interactive"});
        output = context.createGain();
        output.gain.value = .62;
        output.connect(context.destination);
        musicBus = context.createGain();
        musicBus.gain.value = 0;
        musicBus.connect(output);
        piano = context.createPeriodicWave(new Float32Array(7), new Float32Array([0,1,.38,.16,.085,.033,.016]));
        context.addEventListener("statechange", syncMusic);
      }
      if (!loading) prepareRecordings();
      if (context.state !== "running") context.resume().catch(() => {});
      else if (musicEnabled && musicTimer === null) syncMusic();
    } catch { /* Playback is optional on devices without an audio output. */ }
  }
  for (const type of ["pointerdown", "pointerup", "keydown", "click"]) {
    window.addEventListener(type, unlock, {capture:true, passive:true});
  }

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
      try { localStorage.setItem(preference, muted ? "1" : "0"); } catch {}
      if (output) output.gain.setTargetAtTime(muted ? 0 : .62, context.currentTime, .005);
      if (!muted) unlock(event);
      syncButton(button);
      syncMusic();
    });
    const music = document.getElementById("music-enabled");
    if (music) {
      music.checked = musicEnabled;
      music.addEventListener("change", event => {
        musicEnabled = music.checked;
        try { localStorage.setItem("iron-joker.music", musicEnabled ? "1" : "0"); } catch {}
        if (musicEnabled) unlock(event);
        syncMusic();
      });
    }
    new MutationObserver(syncMusic).observe(document.body, {attributes:true, attributeFilter:["data-screen"]});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindToggle, {once:true});
  else bindToggle();
  document.addEventListener("visibilitychange", syncMusic);
  window.addEventListener("pagehide", stopMusic);
  window.addEventListener("pageshow", syncMusic);

  function audible() { return !muted && context?.state === "running" && !document.hidden; }
  function playRecording(name, level, rate, offset = 0, duration) {
    if (!audible() || !recordings[name]) return;
    const source = context.createBufferSource();
    source.buffer = recordings[name];
    source.playbackRate.value = rate;
    const gain = context.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(output);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(context.currentTime, offset, duration ?? source.buffer.duration);
  }
  function deal() {
    playRecording("deal", .68, 1, nextDeal * dealSlice, dealSlice);
    nextDeal = (nextDeal + 1) % 3;
  }
  function impact(slam, haptics, mode) {
    if (slam && haptics && !document.hidden && navigator.userActivation?.hasBeenActive !== false) {
      try { navigator.vibrate?.(42); } catch {}
    }
    if (slam) playRecording("table", 1.05, .91);
    else if (mode === "low") playRecording("table", .66, 1.04);
    else playRecording("table", .84, 1);
  }
  function collect() {
    playRecording("table", .75, .97);
  }
  return {deal, impact, collect, audible};
})();
