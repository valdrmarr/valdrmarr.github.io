// The card sounds are recorded. The optional piano plays through the same master.
const TableFeedback = (() => {
  "use strict";
  const preference = "iron-joker.muted";
  let muted = false;
  let musicEnabled = false;
  try { muted = localStorage.getItem(preference) === "1"; } catch {}
  try { musicEnabled = localStorage.getItem("iron-joker.music") === "1"; } catch {}
  let context, output, resumeSince;
  let replacedAfterInterruption = false;
  // Kenney, Casino Audio and Impact Sounds, CC0 1.0.
  // https://kenney.nl/assets/casino-audio and https://kenney.nl/assets/impact-sounds
  // CardShuffle, Slide 1/5/6/8, Shove 3/4, Place 1–4, Fan 1 and
  // impactWood_medium_002 were trimmed, mixed to mono and packed into a single WAV.
  // Each pair gives a start and a length in milliseconds.
  const clips = {
    shuffle:[0,445], deal1:[448,77], deal2:[528,88], deal3:[619,96],
    // Use the sliding tails of two recordings, past the initial tabletop knock.
    travel:[762,148], place1:[1576,140], place2:[785,124], collect:[1096,319],
    lift:[1418,97], under:[1518,202], bid:[1723,81], slap:[1807,145]
  };
  const deals = [clips.deal1, clips.deal2, clips.deal3];
  const placements = [clips.place1, clips.place2];
  let nextDeal = 0, nextPlacement = 0, recording, loading, decoding, pending;
  let musicBuffer, renderingMusic, musicSource, musicGain, musicStarted = 0, musicPosition = 0;
  const beat = .75, bar = 4 * beat, leadIn = 2 * bar, cycle = 16 * bar;
  const chords = [
    [50,57,62,65], [46,53,57,62], [53,60,64,69], [48,55,62,67],
    [43,53,58,62], [41,53,57,62], [46,53,62,65], [45,52,61,67]
  ];
  const melody = [
    [69,72], [70,69], [69,67], [67,64], [65,67], [69,65], [65,62], [64,61],
    [65,69], [69,65], [72,69], [67,64], [70,67], [69,65], [65,62], [64,61]
  ];

  function preload() {
    if (!loading) loading = fetch("audio/card-foley.wav")
      .then(response => response.ok ? response.arrayBuffer() : null)
      .catch(() => null);
    return loading;
  }
  preload();
  async function prepareRecordings() {
    if (recording || decoding) return;
    decoding = true;
    try {
      const bytes = await preload();
      // Older WebKit only supports the callback form on an activated context.
      if (bytes) recording = await new Promise((resolve, reject) => {
        context.decodeAudioData(bytes, resolve, reject)?.catch(reject);
      });
    } catch { /* Retry a failed load or decode on the next gesture. */ }
    finally { loading = null; decoding = false; }
    flushPending();
  }

  function canPlayMusic() {
    return musicEnabled && audible() && document.body.dataset.screen === "game";
  }
  // Render once. Two lead-in bars carry the last notes across the loop boundary.
  // The audio thread owns playback even while the table is busy animating.
  async function renderMusic() {
    const OfflineAudio = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const sampleRate = 24000;
    const studio = new OfflineAudio(1, (leadIn + cycle) * sampleRate, sampleRate);
    const piano = studio.createPeriodicWave(new Float32Array(7), new Float32Array([0,1,.37,.17,.073,.035,.012]));
    const room = studio.createDelay();
    room.delayTime.value = .145;
    const reflection = studio.createGain();
    reflection.gain.value = .16;
    room.connect(reflection).connect(studio.destination);
    function note(pitch, start, duration, level) {
      const tone = studio.createOscillator(), envelope = studio.createGain();
      tone.setPeriodicWave(piano);
      tone.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
      const gain = envelope.gain;
      gain.setValueAtTime(.0001, start);
      gain.exponentialRampToValueAtTime(level, start + .017);
      gain.exponentialRampToValueAtTime(level * .59, start + .19);
      gain.exponentialRampToValueAtTime(level * .17, start + duration * .76);
      gain.exponentialRampToValueAtTime(.0001, start + duration);
      tone.connect(envelope);
      envelope.connect(studio.destination);
      envelope.connect(room);
      tone.start(start);
      tone.stop(start + duration);
    }
    let sliceStart = performance.now();
    for (let measure = -2; measure < melody.length; measure++) {
      const i = (measure + melody.length) % melody.length;
      const at = leadIn + measure * bar;
      const chord = chords[i % chords.length];
      note(chord[0], at, bar * 1.13, .20);
      note(chord[1], at + beat * .5, beat * 2.45, .13);
      note(chord[2], at + beat, beat * 2.50, .14);
      note(chord[3], at + beat * 1.55, beat * 2.42, .12);
      note(melody[i][0], at + beat * (i % 2 ? .05 : .52), beat * 2.75, .19);
      note(melody[i][1], at + beat * 2.55, beat * 2.38, .16);
      // Creating Web Audio nodes uses the main thread. Let the deal paint
      // between bars on slower devices, before handing the score to the audio thread.
      if (measure + 1 < melody.length && performance.now() - sliceStart >= 4) {
        await new Promise(resolve => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
    }
    return studio.startRendering();
  }
  function stopMusic() {
    if (!musicSource) return;
    const t = context.currentTime;
    musicPosition = (musicPosition + t - musicStarted) % cycle;
    musicGain.gain.cancelScheduledValues(t);
    musicGain.gain.setTargetAtTime(0, t, .015);
    musicSource.stop(context.state === "running" ? t + .08 : t);
    musicSource = musicGain = null;
  }
  function syncMusic() {
    if (!canPlayMusic()) { stopMusic(); return; }
    if (musicSource) return;
    if (!musicBuffer) {
      if (!renderingMusic) {
        renderingMusic = renderMusic().then(buffer => { musicBuffer = buffer; syncMusic(); })
          .catch(() => { /* An audio interruption can cancel an offline render. */ })
          .finally(() => { renderingMusic = null; });
      }
      return;
    }
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = musicBuffer;
    source.loop = true;
    source.loopStart = leadIn;
    source.loopEnd = leadIn + cycle;
    musicStarted = context.currentTime;
    gain.gain.setValueAtTime(0, musicStarted);
    gain.gain.setTargetAtTime(.72, musicStarted, .07);
    source.connect(gain).connect(output);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(musicStarted, leadIn + musicPosition);
    musicSource = source;
    musicGain = gain;
  }

  function resumeOutput() {
    const active = context;
    resumeSince ??= performance.now();
    active.resume().then(() => {
      if (context !== active || active.state !== "running") return;
      resumeSince = undefined;
      replacedAfterInterruption = false;
      syncMusic();
      flushPending();
    }).catch(() => {});
  }
  function unlock(event) {
    if (!event.isTrusted || muted || document.hidden) return;
    // On iOS create and prime the context synchronously in the touchend gesture.
    if (event.type !== "click" && event.pointerType === "touch" && "ontouchstart" in window) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      // Some mobile audio sessions keep resume() pending after an interruption.
      // Re-create once, and only inside the next trusted user gesture.
      if (context && context.state !== "running" && !replacedAfterInterruption &&
          resumeSince !== undefined && performance.now()-resumeSince > 1500) {
        stopMusic();
        context.close().catch(()=>{});
        context = output = null;
        resumeSince = undefined;
        replacedAfterInterruption = true;
      }
      const fresh = !context || context.state === "closed";
      if (fresh) {
        try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
        context = new Audio({latencyHint:"interactive"});
        output = context.createGain();
        output.gain.value = .62;
        output.connect(context.destination);
        let lastState = context.state;
        context.addEventListener("statechange", event => {
          if (event.target !== context) return;
          const previous = lastState;
          lastState = context.state;
          if (lastState === "running") {
            resumeSince = undefined;
            replacedAfterInterruption = false;
          }
          if (previous === "interrupted" && lastState === "suspended") restoreAudio();
          else syncMusic();
          flushPending();
        });
      }
      if (context.state !== "running") resumeOutput();
      if (fresh || context.state !== "running") {
        const prime = context.createBufferSource();
        prime.buffer = context.createBuffer(1, 1, context.sampleRate);
        prime.connect(output);
        prime.start();
      }
      prepareRecordings();
      syncMusic();
    } catch { /* Playback is optional on devices without an audio output. */ }
  }
  for (const type of ["touchend", "pointerdown", "pointerup", "keydown", "click"]) {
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
      pending = null;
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
  function restoreAudio() {
    if (document.hidden || muted) pending = null;
    if (!document.hidden && !muted && context && ["suspended","interrupted"].includes(context.state)) {
      resumeOutput();
    } else syncMusic();
  }
  document.addEventListener("visibilitychange", restoreAudio);
  navigator.audioSession?.addEventListener?.("statechange", restoreAudio);
  window.addEventListener("pagehide", stopMusic);
  window.addEventListener("pageshow", restoreAudio);
  window.addEventListener("focus", restoreAudio);

  function audible() { return !muted && context?.state === "running" && !document.hidden; }
  function flushPending() {
    if (!pending || !audible() || !recording) return;
    const sound = pending;
    pending = null;
    if (performance.now() - sound.at < 280) playRecording(sound.clip, sound.level, sound.rate);
  }
  function playRecording(clip, level, rate = 1) {
    if (!context || muted || document.hidden) return;
    if (!audible() || !recording) {
      pending = {clip, level, rate, at:performance.now()};
      return;
    }
    const source = context.createBufferSource();
    source.buffer = recording;
    source.playbackRate.value = rate;
    const gain = context.createGain();
    const now = context.currentTime;
    if (clip === clips.travel || placements.includes(clip)) {
      const end = now + clip[1] / (1000 * rate);
      const filter = context.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 380;
      filter.Q.value = .6;
      source.connect(filter).connect(gain);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(level, now + .012);
      gain.gain.setValueAtTime(level, end - .035);
      gain.gain.linearRampToValueAtTime(0, end);
    } else {
      gain.gain.value = level;
      source.connect(gain);
    }
    gain.connect(output);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(now, clip[0] / 1000, clip[1] / 1000);
  }
  function shuffle() {
    playRecording(clips.shuffle, 1.08);
  }
  function deal() {
    playRecording(deals[nextDeal], .62);
    nextDeal = (nextDeal + 1) % deals.length;
  }
  function move() {
    playRecording(clips.travel, .68, .87);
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
      playRecording(placements[nextPlacement], .78, .92);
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
