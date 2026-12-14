// Card foley and piano have separate tone paths into one master.
const TableFeedback = (() => {
  "use strict";
  const preference = "iron-joker.muted";
  let muted = false;
  let musicEnabled = false;
  try { muted = localStorage.getItem(preference) === "1"; } catch {}
  try { musicEnabled = localStorage.getItem("iron-joker.music") === "1"; } catch {}
  let context, output, felt, resumeSince;
  let replacedAfterInterruption = false;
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
  let musicBuffer, renderingMusic, musicSource, musicGain, musicStarted = 0, musicPosition = 0;
  // Original nocturne in 6/8. Bass, two inner voices, then pairs of
  // (eighth-note offset, MIDI key). Negative keys are muted plucked answers.
  const score = [
    [38,53,57,  .48,69, 2,72, 3.1,74], [34,50,57,  1,72, 2,69, 4.5,-65],
    [33,48,53,  .05,67, 1,69, 3,65],   [40,55,60,  3.4,-62, 4.4,-64],
    [43,53,58,  .1,65, 1.5,69, 3,67],  [41,50,57,  1,65, 2,64, 3,62],
    [40,50,55,  .3,-58, 2,-62, 4,67],  [33,52,55,  .1,64, 2.92,61, 5,64],

    [34,53,57,  .1,65, 1,69, 3,72],    [33,52,60,  .3,76, 2,74, 3,72],
    [31,50,58,  1,69, 3.1,67, 5,-62],  [41,50,57,  2,-65, 3,-69, 4,-74],
    [39,51,58,  .04,74, 3,70],         [38,53,58,  1.45,69, 3,65],
    [36,55,58,  .04,62, 1,65, 3.1,67], [36,52,55,  2.8,-60, 4.3,-64],

    [41,53,57,  .4,69, 2,72, 3.1,76],  [34,50,57,  .1,74, 2,72, 4,69],
    [43,53,58,  .1,67, 1,69, 3,65],    [33,52,55,  .1,64, 2.9,61],
    [38,53,57,  .05,62, 2,-64, 3,-69], [34,50,57,  1,-65, 2.1,-62],
    [31,52,58,  .18,62, 3,65, 4,64],   [33,52,55,  .08,62, 2.1,61]
  ];
  const pulse = .425, cycle = 6 * pulse * score.length;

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
  // Synthesize the instruments only when enabled. The finished 61-second
  // loop needs one mono buffer (~4.9 MB) and one source during play.
  async function renderMusic() {
    const hz = 20000;
    const buffer = context.createBuffer(1, Math.round(hz * cycle), hz);
    const track = buffer.getChannelData(0), keys = new Map();
    let sliceStart = performance.now();
    async function yieldToTable() {
      if (performance.now() - sliceStart > 3) {
        await new Promise(resolve => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
    }
    async function keySound(key) {
      if (keys.has(key)) return keys.get(key);
      const pitch = Math.abs(key), pluck = key < 0, bass = pitch < 48;
      const angular = 2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12) / hz;
      const samples = new Float32Array(hz * (pluck ? 1.6 : bass ? 3.4 : 2.9));
      // Damped resonators. Higher partials are slightly sharp and decay first.
      // A paired string beats slowly against the fundamental on the upper keys.
      const partials = pluck ? [.7,.43,.09,.19,.085,.04,.055] :
        bass ? [.7,.74,.43,.27,.15,.11,.08] : [.50,.43,.25,.14,.094,.069,.04,.39];
      for (let j = 0; j < partials.length; j++) {
        const n = j === 7 ? 1.00195 : j + 1;
        const w = angular * n * (1 + .00014 * (n * n - 1));
        const decay = Math.exp(-((pluck ? 3.8 : bass ? .93 : 1.25) + n * n * .5) / hz);
        const a = 2 * Math.cos(w) * decay, b = decay * decay;
        const phase = n * n * .31 + pitch * .21;
        let last = partials[j] * Math.sin(phase), prior = partials[j] * Math.sin(phase - w) / decay;
        for (let i = 0; i < samples.length; i++) {
          samples[i] += last;
          const next = a * last - b * prior;
          prior = last;
          last = next;
        }
        await yieldToTable();
      }
      // A quiet hammer/finger transient. Keep this noise independent of
      // the shuffle and game decisions, even on deterministic replay.
      let seed = 907 * pitch, hammer = 0, board = 0;
      const attack = hz * (pluck ? .0018 : .005);
      for (let j = 0; j < hz * .062; j++) {
        seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
        hammer += (seed / 2147483648 - 1 - hammer) * (pluck ? .43 : .23);
        board += (hammer - board) * .096;
        const t = j / hz;
        samples[j] += (pluck ? .23 * hammer : .4 * board) * Math.exp(-86 * t);
        samples[j] *= Math.min(1, j / attack);
      }
      keys.set(key, samples);
      return samples;
    }
    async function note(key, start, length, level) {
      const sound = await keySound(key);
      const offset = Math.round(start * hz);
      const limit = Math.min(sound.length, Math.round(length * pulse * hz));
      const release = Math.min(.32 * hz, limit * .35);
      // Each note rings across the splice, including the last bar's pedal.
      for (let i = 0; i < limit; i++) {
        const envelope = Math.min(1, (limit - i) / release);
        track[(offset + i) % track.length] += sound[i] * level * envelope;
      }
      await yieldToTable();
    }
    for (let i = 0; i < score.length; i++) {
      const [bass, inner, upper, ...phrase] = score[i];
      const t = i * 6 * pulse;
      const dynamics = i > 19 ? .75 : i >= 8 && i < 13 ? 1.08 : .92;
      await note(bass, t, 6.35, .092 * dynamics);
      await note(inner, t + (i % 3 ? 1.04 : 1.91) * pulse, 4.8, .060 * dynamics);
      if (i % 4 !== 3) await note(upper, t + (i % 2 ? 1.15 : 3.09) * pulse, 3.4, .048 * dynamics);
      for (let j = 0; j < phrase.length; j += 2) {
        const key = phrase[j + 1], hold = (phrase[j + 2] ?? 6.3) - phrase[j];
        const touch = .94 + .12 * ((i * 3 + j * 7) % 11) / 10;
        await note(key, t + phrase[j] * pulse, hold + .92, dynamics * touch * (key < 0 ? .072 : j ? .106 : .12));
      }
    }
    keys.clear();
    // Three short, damped reflections. Prime from the end of the piece to
    // keep the room continuous across the loop without an extra audio node.
    const lines = [733,1091,1613].map(n => new Float32Array(n));
    const damped = [0,0,0];
    for (let i = -hz; i < track.length; i++) {
      const dry = track[(i + track.length) % track.length];
      let echo = 0;
      for (let j = 0; j < lines.length; j++) {
        const line = lines[j], k = (i + hz) % line.length;
        damped[j] += .4 * (line[k] - damped[j]);
        line[k] = dry + damped[j] * .53;
        echo += damped[j];
      }
      if (i >= 0) track[i] += echo * .144;
      if ((i & 8191) === 0) await yieldToTable();
    }
    return buffer;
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
    source.loopStart = 0;
    source.loopEnd = musicBuffer.duration;
    musicStarted = context.currentTime;
    gain.gain.setValueAtTime(0, musicStarted);
    gain.gain.setTargetAtTime(.53, musicStarted, .24);
    source.connect(gain).connect(output);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(musicStarted, musicPosition);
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
        // Keep the edge of a flick but soften the abrasive top of the deck.
        // This bus is shared by the whole deal, never by the piano.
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
    if (!pending || !audible() || (!voices.size && !recording)) return;
    const sound = pending;
    pending = null;
    if (performance.now() - sound.at < 280) playRecording(sound.clip, sound.level, sound.rate);
  }
  function playRecording(clip, level, rate = 1) {
    if (!context || muted || document.hidden) return;
    if (!audible() || (!voices.size && !recording)) {
      pending = {clip, level, rate, at:performance.now()};
      return;
    }
    const source = context.createBufferSource(), voice = voices.get(clip) || recording;
    const duration = voice === recording ? clip[1] / 1000 : voice.duration;
    source.buffer = voice;
    // Small independent changes in pressure and pitch, with no game RNG use.
    variation = (variation + .618034) % 1;
    rate *= .959 + .082 * variation;
    level *= .95 + .10 * ((variation * 7) % 1);
    source.playbackRate.value = rate;
    const gain = context.createGain();
    const now = context.currentTime;
    const end = now + duration / rate;
    const glide = clip === clips.travel;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + (glide ? .048 : .002));
    gain.gain.setValueAtTime(level, end - (glide ? .044 : .018));
    gain.gain.linearRampToValueAtTime(0, end);
    source.connect(gain).connect(felt);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(now, voice === recording ? clip[0] / 1000 : 0, duration);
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
    if (mode === "high") playRecording(clips.lift, .40);
    if (mode === "low") playRecording(clips.under, .53, .89);
  }
  function impact(slam, haptics, mode) {
    if (slam && haptics && !document.hidden && navigator.userActivation?.hasBeenActive !== false) {
      try { navigator.vibrate?.(42); } catch {}
    }
    if (slam) {
      playRecording(clips.slap, .94, 1.01);
    } else if (mode !== "low") {
      playRecording(placements[nextPlacement], .74, .96);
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
