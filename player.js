/* نور التلاوة — player.js
   Audio engine: one <audio> element, whole-surah mp3 from mp3quran,
   ayah highlighting from the mp3quran ayah-timings endpoint.
   Exposes window.Player. */
(function () {
  "use strict";

  var API = "https://api.mp3quran.net/v4";
  var TIMING_KEY = "nt.timings.v1";
  var audio = document.getElementById("audio");
  var listeners = {};

  var cfg = { reciters: [], surahs: [], ayahCount: {} };
  var byCode = new Map();
  var timingCache = new Map();
  var st = {
    code: null,
    surah: null,
    ayah: 1,
    speed: 1,
    playing: false,
    loading: false,
    follow: true,
    timings: null,     // {entries:[{a,s,e}], firstByAyah:Map, reliable:bool}
    error: null
  };

  function on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); }
  function emit(evt, payload) {
    (listeners[evt] || []).forEach(function (fn) {
      try { fn(payload); } catch (e) { console.error(e); }
    });
  }

  function pad3(n) { return String(n).padStart(3, "0"); }

  function configure(opts) {
    cfg.reciters = opts.reciters || [];
    cfg.surahs = opts.surahs || [];
    cfg.ayahCount = {};
    cfg.surahs.forEach(function (s) { cfg.ayahCount[s.n] = s.ayahs; });
    byCode = new Map(cfg.reciters.map(function (r) { return [r.code, r]; }));
    try {
      var saved = JSON.parse(localStorage.getItem(TIMING_KEY) || "{}");
      Object.keys(saved).forEach(function (k) { timingCache.set(k, saved[k]); });
    } catch (e) { /* ignore */ }
  }

  function reciter() { return st.code ? byCode.get(st.code) : null; }

  function audioUrl(rec, n) {
    return rec.base + rec.pattern.replace("{surah:03d}", pad3(n));
  }

  function persistTimings() {
    try {
      var out = {};
      var keys = Array.from(timingCache.keys()).slice(-120);
      keys.forEach(function (k) { out[k] = timingCache.get(k); });
      localStorage.setItem(TIMING_KEY, JSON.stringify(out));
    } catch (e) { /* quota */ }
  }

  /* Normalise timing rows into a lookup. Rows are [ayah, start_ms, end_ms];
     ayah 0 is the basmala, -1 the isti'adha, and a reciter may repeat an
     ayah (the same ayah number appears twice) — every row is kept. */
  function buildTimings(rows, surah) {
    var clean = rows
      .filter(function (r) { return Array.isArray(r) && r.length >= 3 && r[0] >= 0 && r[2] > r[1]; })
      .map(function (r) { return { a: r[0], s: r[1], e: r[2] }; })
      .sort(function (x, y) { return x.s - y.s; });
    var firstByAyah = new Map();
    var maxA = 0;
    clean.forEach(function (x) {
      if (!firstByAyah.has(x.a)) firstByAyah.set(x.a, x.s);
      if (x.a > maxA) maxA = x.a;
    });
    var expected = cfg.ayahCount[surah] || 0;
    var reliable = expected ? maxA === expected : true;
    return { entries: clean, firstByAyah: firstByAyah, reliable: reliable, maxA: maxA };
  }

  function fetchTimings(rec, n) {
    var key = rec.recitation + "|" + n;
    if (timingCache.has(key)) return Promise.resolve(timingCache.get(key));
    var url = API + "/recitations/" + rec.recitation + "/surahs/" + n + "/ayah-timings";
    return fetch(url, { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("timings " + r.status);
        return r.json();
      })
      .then(function (obj) {
        var rows = (obj && obj.data && obj.data.ayahs) || [];
        var built = buildTimings(rows, n);
        timingCache.set(key, built);
        persistTimings();
        return built;
      })
      .catch(function () { return null; });
  }

  function indexAt(t) {
    var list = st.timings && st.timings.entries;
    if (!list || !list.length) return -1;
    var lo = 0, hi = list.length - 1, best = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (list[mid].s <= t) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (best < 0) return -1;
    if (t > list[best].e + 1200) return best; // a pause after the ayah: stay on it
    return best;
  }

  function setLoading(v) {
    st.loading = v;
    emit("loading", v);
  }

  function load(opts) {
    var code = opts.code || st.code;
    var n = Number(opts.surah);
    var rec = byCode.get(code);
    if (!rec) return Promise.reject(new Error("unknown reciter"));
    if (rec.surahs.indexOf(n) === -1) return Promise.reject(new Error("no-recording"));

    var sameTrack = st.code === code && st.surah === n;
    st.code = code;
    st.surah = n;
    st.error = null;
    st.timings = null;
    if (!sameTrack) {
      audio.src = audioUrl(rec, n);
      audio.playbackRate = st.speed;
      audio.load();
    }
    var ayah = opts.ayah ? Number(opts.ayah) : (sameTrack ? st.ayah : 1);
    st.ayah = ayah;
    emit("track", { code: code, surah: n, reciter: rec });

    setLoading(true);
    return fetchTimings(rec, n).then(function (built) {
      if (st.code !== code || st.surah !== n) return;
      st.timings = built;
      setLoading(false);
      emit("timings", built);
      if (opts.play) {
        return seekAyah(ayah, true).then(function () { return play(); });
      }
      if (!sameTrack && opts.seekToAyah) return seekAyah(ayah, false);
      return null;
    });
  }

  function seekAyah(a, thenPlay) {
    var t = 0;
    if (st.timings && st.timings.firstByAyah.has(a)) t = st.timings.firstByAyah.get(a) / 1000;
    st.ayah = a;
    return seekTo(t).then(function () {
      emit("ayah", a);
      if (thenPlay) return play();
      return null;
    });
  }

  function seekTo(seconds) {
    return new Promise(function (resolve) {
      function apply() {
        try { audio.currentTime = Math.max(0, seconds); } catch (e) { /* not ready */ }
        resolve();
      }
      if (audio.readyState >= 1) apply();
      else audio.addEventListener("loadedmetadata", apply, { once: true });
    });
  }

  function play() {
    st.error = null;
    var p = audio.play();
    if (p && p.catch) {
      return p.catch(function (err) {
        st.playing = false;
        st.error = err && err.name === "NotAllowedError"
          ? "اضغط زر التشغيل للبدء — المتصفح منع التشغيل التلقائي."
          : "تعذّر تشغيل الصوت. تحقّق من اتصال الإنترنت ثم أعد المحاولة.";
        emit("playing", false);
        emit("error", st.error);
        return null;
      });
    }
    return Promise.resolve();
  }

  function pause() { audio.pause(); }

  function toggle() {
    if (audio.paused) return play();
    pause();
    return Promise.resolve();
  }

  function distinctAyahs() {
    if (!st.timings) return [];
    return Array.from(st.timings.firstByAyah.keys()).filter(function (a) { return a > 0; }).sort(function (a, b) { return a - b; });
  }

  function stepAyah(dir) {
    var list = distinctAyahs();
    if (!list.length) return;
    var i = list.indexOf(st.ayah);
    var next = i === -1 ? (dir > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, i + dir));
    seekAyah(list[next], !audio.paused);
  }

  function setSpeed(v) {
    st.speed = v;
    audio.playbackRate = v;
    emit("speed", v);
  }

  function seekFraction(f) {
    if (!isFinite(audio.duration)) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration - 0.25, audio.duration * f));
  }

  function stop() {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    st.code = null; st.surah = null; st.timings = null; st.ayah = 1;
    emit("track", null);
  }

  /* ------------------------------------------------------------- audio events */
  audio.addEventListener("play", function () { st.playing = true; emit("playing", true); });
  audio.addEventListener("pause", function () { st.playing = false; emit("playing", false); });
  audio.addEventListener("waiting", function () { setLoading(true); });
  audio.addEventListener("playing", function () { setLoading(false); });
  audio.addEventListener("canplay", function () { setLoading(false); });
  audio.addEventListener("durationchange", function () { emit("duration", audio.duration); });
  audio.addEventListener("loadedmetadata", function () { emit("duration", audio.duration); });
  audio.addEventListener("error", function () {
    if (!audio.currentSrc) return;
    setLoading(false);
    st.error = "تعذّر تحميل التلاوة. قد يكون الملف غير متاح مؤقتًا على خادم mp3quran.";
    emit("error", st.error);
  });
  audio.addEventListener("timeupdate", function () {
    emit("time", { t: audio.currentTime, d: audio.duration });
    if (!st.timings || !st.timings.entries.length) return;
    var i = indexAt(audio.currentTime * 1000);
    if (i < 0) return;
    var a = st.timings.entries[i].a;
    if (a !== st.ayah) { st.ayah = a; emit("ayah", a); }
  });
  audio.addEventListener("ended", function () { emit("ended"); });

  window.Player = {
    configure: configure,
    load: load,
    play: play,
    pause: pause,
    toggle: toggle,
    stop: stop,
    seekAyah: seekAyah,
    nextAyah: function () { stepAyah(1); },
    prevAyah: function () { stepAyah(-1); },
    setSpeed: setSpeed,
    seekFraction: seekFraction,
    on: on,
    state: function () {
      return {
        code: st.code, surah: st.surah, ayah: st.ayah, playing: st.playing,
        loading: st.loading, speed: st.speed, follow: st.follow,
        error: st.error, timings: st.timings,
        duration: audio.duration, time: audio.currentTime
      };
    },
    setFollow: function (v) { st.follow = !!v; },
    reciterOf: function (code) { return byCode.get(code); }
  };
})();
