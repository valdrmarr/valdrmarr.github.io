// The card sounds are recorded. The optional piano plays through the same master.
const TableFeedback = (() => {
  "use strict";
  const preference = "iron-joker.muted";
  let muted = false;
  let musicEnabled = false;
  try { muted = localStorage.getItem(preference) === "1"; } catch {}
  try { musicEnabled = localStorage.getItem("iron-joker.music") === "1"; } catch {}
  let context, output, musicBus, piano;
  // Kenney, Casino Audio and Impact Sounds, CC0 1.0.
  // https://kenney.nl/assets/casino-audio and https://kenney.nl/assets/impact-sounds
  // CardShuffle, Slide 1/5/6/8, Shove 3/4, Place 1–4, Fan 1 and
  // impactWood_medium_002 were trimmed, mixed to mono and packed into a single WAV.
  // Each pair gives a start and a length in milliseconds.
  const clips = {
    shuffle:[0,445], deal1:[448,77], deal2:[528,88], deal3:[619,96],
    travel:[718,196], place1:[917,81], place2:[1001,92], collect:[1096,319],
    lift:[1418,97], under:[1518,202], bid:[1723,81], slap:[1807,145]
  };
  const deals = [clips.deal1, clips.deal2, clips.deal3];
  const placements = [clips.place1, clips.place2];
  let nextDeal = 0, nextPlacement = 0, recording, loading;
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
      loading = fetch("audio/card-foley.wav")
        .then(response => {
          if (!response.ok) throw Error("Card audio unavailable");
          return response.arrayBuffer();
        })
        .then(data => decoder.decodeAudioData(data))
        .then(buffer => { recording = buffer; })
        .catch(() => { loading = null; });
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
  function playRecording(clip, level, rate = 1) {
    if (!audible() || !recording) return;
    const source = context.createBufferSource();
    source.buffer = recording;
    source.playbackRate.value = rate;
    const gain = context.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(output);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(context.currentTime, clip[0] / 1000, clip[1] / 1000);
  }
  function shuffle() {
    playRecording(clips.shuffle, 1.08);
  }
  function deal() {
    playRecording(deals[nextDeal], .62);
    nextDeal = (nextDeal + 1) % deals.length;
  }
  function move() {
    playRecording(clips.travel, .5);
  }
  function declare(mode) {
    if (mode === "high") playRecording(clips.lift, .47);
    if (mode === "low") playRecording(clips.under, .67);
  }
  function impact(slam, haptics, mode) {
    if (slam && haptics && !document.hidden && navigator.userActivation?.hasBeenActive !== false) {
      try { navigator.vibrate?.(42); } catch {}
    }
    if (slam) {
      playRecording(clips.slap, 1.3);
    } else if (mode !== "low") {
      playRecording(placements[nextPlacement], .83);
      nextPlacement = (nextPlacement + 1) % placements.length;
    }
  }
  function collect() {
    playRecording(clips.collect, .76);
  }
  function bid(value) {
    playRecording(clips.bid, value === 0 ? .50 : .70);
  }
  return {shuffle, deal, move, declare, impact, collect, bid, audible};
})();
