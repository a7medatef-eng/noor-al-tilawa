/* نور التلاوة — app.js  (part 1: data, state, router, home) */
(function () {
  "use strict";

  var FEATURED = ["muhammad-minshawi", "mahmoud-husary", "mishary-alafasy",
    "abdulbasit-abdulsamad", "muhammad-tablawi", "islam-sobhi",
    "yasser-dosari", "maher-muaiqly"];

  var LS = { state: "nt.state", theme: "nt.theme", favSurahs: "nt.favSurahs", favReciters: "nt.favReciters", tasbih: "nt.tasbih" };

  var D = { surahs: [], quran: {}, reciters: [], adhkar: [], byCode: new Map(), byNum: new Map() };
  var S = {
    reciter: null,        // reciter code
    theme: "light",
    favSurahs: [],
    favReciters: [],
    follow: true,
    autoplay: false,      // set when the user clicks a surah card
    query: "",
    reciterQuery: ""
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(s) {
    return String(s || "")
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u0653-\u0655]/g, "")
      .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627")
      .replace(/\u0649/g, "\u064A")
      .replace(/\u0629/g, "\u0647")
      .trim();
  }
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var mm = h ? String(m).padStart(2, "0") : String(m);
    return (h ? h + ":" : "") + mm + ":" + String(s).padStart(2, "0");
  }
  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
  }
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.hidden = true; }, 4200);
  }
  function revelationLabel(r) { return r === "makki" ? "مكية" : "مدنية"; }
  function pad3(n) { return String(n).padStart(3, "0"); }

  function initials(name) {
    var parts = String(name || "").replace(/^الشيخ\s+/, "").split(/\s+/).filter(Boolean);
    if (!parts.length) return "ق";
    var first = parts[0].replace(/^ال/, "");
    return first.charAt(0) || parts[0].charAt(0);
  }
  var PHOTO_MAP = null;
  function photoFor(name) {
    if (!PHOTO_MAP) {
      PHOTO_MAP = new Map();
      D.reciters.forEach(function (r) { if (r.photo) PHOTO_MAP.set(r.name, r.photo); });
    }
    return PHOTO_MAP.get(name) || null;
  }
  function avatarHTML(name, cls) {
    var photo = photoFor(name);
    if (photo) {
      return '<span class="avatar photo ' + (cls || "") + '"><img src="' + photo + '" alt="" loading="lazy"></span>';
    }
    var seed = 0;
    for (var i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) % 997;
    var gold = seed % 3 === 0;
    return '<span class="avatar ' + (cls || "") + (gold ? " gold" : "") + '" aria-hidden="true">' + esc(initials(name)) + "</span>";
  }

  /* ------------------------------------------------------------ theme */
  function applyTheme(t) {
    S.theme = t;
    document.documentElement.setAttribute("data-theme", t);
    var btn = $("#themeBtn");
    btn.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t === "dark" ? "#0A211B" : "#103D30");
    writeJSON(LS.theme, t);
  }

  /* ------------------------------------------------------------ favorites */
  function isFavSurah(n) { return S.favSurahs.indexOf(Number(n)) !== -1; }
  function toggleFavSurah(n) {
    n = Number(n);
    var i = S.favSurahs.indexOf(n);
    if (i === -1) { S.favSurahs.push(n); toast("أُضيفت سورة " + D.byNum.get(n).name + " إلى المفضلة"); }
    else { S.favSurahs.splice(i, 1); toast("أُزيلت سورة " + D.byNum.get(n).name + " من المفضلة"); }
    writeJSON(LS.favSurahs, S.favSurahs);
    syncFavButtons();
  }
  function isFavReciter(code) { return S.favReciters.indexOf(code) !== -1; }
  function toggleFavReciter(code) {
    var i = S.favReciters.indexOf(code);
    if (i === -1) { S.favReciters.push(code); toast("أُضيف " + D.byCode.get(code).name + " إلى المفضلة"); }
    else { S.favReciters.splice(i, 1); toast("أُزيل " + D.byCode.get(code).name + " من المفضلة"); }
    writeJSON(LS.favReciters, S.favReciters);
    if (location.hash.indexOf("#/reciters") === 0) renderReciters();
    syncFavButtons();
  }
  function syncFavButtons() {
    var p = $("#pFav");
    if (p && Player.state().surah) {
      p.setAttribute("aria-pressed", isFavSurah(Player.state().surah) ? "true" : "false");
    }
    $$("[data-fav-surah]").forEach(function (b) {
      var n = Number(b.getAttribute("data-fav-surah"));
      b.setAttribute("aria-pressed", isFavSurah(n) ? "true" : "false");
    });
    $$("[data-fav-reciter]").forEach(function (b) {
      var c = b.getAttribute("data-fav-reciter");
      b.setAttribute("aria-pressed", isFavReciter(c) ? "true" : "false");
    });
  }

  /* ------------------------------------------------------------ reciters */
  function featuredReciters() {
    return FEATURED.map(function (c) { return D.byCode.get(c); }).filter(Boolean);
  }
  function recitersForSurah(n) {
    return D.reciters.filter(function (r) { return r.surahs.indexOf(Number(n)) !== -1; });
  }
  function reciterHasSurah(code, n) {
    var r = D.byCode.get(code);
    return !!(r && r.surahs.indexOf(Number(n)) !== -1);
  }
  function pickReciterForSurah(n) {
    if (reciterHasSurah(S.reciter, n)) return S.reciter;
    var feat = featuredReciters().filter(function (r) { return r.surahs.indexOf(Number(n)) !== -1; });
    if (feat.length) return feat[0].code;
    var any = recitersForSurah(n)[0];
    return any ? any.code : null;
  }

  /* ------------------------------------------------------------ router */
  function route() {
    var hash = location.hash.replace(/^#\/?/, "");
    var parts = hash.split("/").filter(Boolean);
    var name = parts[0] || "home";
    window.scrollTo({ top: 0, behavior: "instant" in document.documentElement.style ? "auto" : "auto" });
    $$(".nav-links a, .drawer-links a").forEach(function (a) {
      var target = (a.getAttribute("href") || "").replace(/^#\/?/, "").split("/")[0] || "home";
      a.classList.toggle("active", target === name || (name === "surah" && target === "home"));
    });
    if (name === "surah") return renderSurah(Number(parts[1] || 1), parts[2] ? Number(parts[2]) : null);
    if (name === "reciters") return renderReciters();
    if (name === "favorites") return renderFavorites();
    if (name === "about") return renderAbout();
    if (name === "adhkar") return renderAdhkar();
    return renderHome();
  }

  /* ------------------------------------------------------------ home */
  function surahCard(s) {
    var unavailable = S.reciter && !reciterHasSurah(S.reciter, s.n);
    return '<a class="surah-card' + (unavailable ? " unavailable" : "") + '" href="#/surah/' + s.n + '" data-n="' + s.n + '">' +
      (isFavSurah(s.n) ? '<span class="fav-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 20s-7.2-4.4-7.2-9.3A4.2 4.2 0 0 1 12 8a4.2 4.2 0 0 1 7.2 2.7C19.2 15.6 12 20 12 20Z" fill="currentColor" stroke="none"/></svg></span>' : "") +
      '<span class="top"><span class="surah-num">' + s.n + "</span></span>" +
      "<h3>" + esc(s.name) + "</h3>" +
      '<span class="surah-meta">' + revelationLabel(s.revelation) + '<span class="sep"></span>' + s.ayahs + " آية" +
      (unavailable ? '<span class="sep"></span><span class="unavail-note">لا يوجد تسجيل للقارئ الحالي</span>' : "") +
      "</span></a>";
  }

  var AYAT_OF_DAY = [
    [2, 255], [2, 286], [3, 8], [3, 139], [3, 159], [3, 173], [3, 190], [4, 36], [6, 17],
    [7, 55], [7, 204], [10, 57], [11, 114], [13, 28], [14, 7], [16, 97], [17, 80], [18, 10],
    [20, 114], [21, 87], [24, 35], [25, 63], [29, 69], [30, 21], [33, 41], [33, 56],
    [35, 29], [36, 82], [39, 53], [40, 60], [41, 30], [57, 4], [59, 22], [59, 24],
    [65, 3], [67, 1], [73, 8], [94, 5], [103, 1], [112, 1]
  ];

  function ayahOfDay() {
    var now = new Date();
    var day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    var pick = AYAT_OF_DAY[day % AYAT_OF_DAY.length];
    var s = pick[0], a = pick[1];
    var text = (D.quran[String(s)] || [])[a - 1] || "";
    return { surah: s, ayah: a, text: text, name: D.byNum.get(s).name };
  }

  function resumeCard() {
    var saved = readJSON(LS.state, null);
    if (!saved || !saved.surah || !saved.ayah) return "";
    var surah = D.byNum.get(saved.surah);
    var rec = D.byCode.get(saved.code);
    if (!surah || !rec) return "";
    return '<div class="card resume-card">' + avatarHTML(rec.name) +
      '<div class="rt"><b>تابع من حيث توقفت</b><span>سورة ' + esc(surah.name) + " · الآية " + saved.ayah + " · " + esc(rec.name) + "</span></div>" +
      '<a class="btn btn-primary btn-sm" href="#/surah/' + saved.surah + "/" + saved.ayah + '" data-resume="1">متابعة الاستماع</a></div>';
  }

  function tasbihCard() {
    var t = readJSON(LS.tasbih, { count: 0, phrase: 0 });
    var phrases = ["سُبْحَانَ اللَّهِ", "الْحَمْدُ لِلَّهِ", "اللَّهُ أَكْبَرُ", "لَا إِلَٰهَ إِلَّا اللَّهُ"];
    return '<div class="card extra-card tasbih">' +
      '<div class="xhead"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="4" r="1.4" fill="currentColor" stroke="none"/></svg><h3>عدّاد التسبيح</h3></div>' +
      '<div class="tasbih-count" id="tasbihCount">' + (t.count || 0) + "</div>" +
      '<div class="tasbih-phrase" id="tasbihPhrase">' + phrases[t.phrase % phrases.length] + "</div>" +
      '<div class="tasbih-actions">' +
      '<button class="btn btn-primary btn-sm" id="tasbihAdd">سبّح</button>' +
      '<button class="btn btn-ghost btn-sm" id="tasbihReset">تصفير</button>' +
      "</div></div>";
  }

  function renderHome() {
    var q = norm(S.query);
    var list = D.surahs.filter(function (s) {
      if (!q) return true;
      return norm(s.name).indexOf(q) !== -1 || String(s.n) === q || String(s.n).indexOf(q) === 0;
    });
    var aod = ayahOfDay();
    var feat = featuredReciters();

    var html = '<div class="home-grid">' +
      '<aside class="sidebar" aria-label="قائمة القراء">' +
      '<div class="card side-card">' +
      '<div class="side-head"><svg viewBox="0 0 24 24"><path d="M12 3.5a4 4 0 0 1 4 4v3a4 4 0 0 1-8 0v-3a4 4 0 0 1 4-4Z"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg><h3>القراء</h3><span class="count">' + D.reciters.length + " قارئًا</span></div>" +
      '<div class="reciter-list" id="sideReciters">' +
      feat.map(function (r) {
        return '<button class="reciter-item' + (r.code === S.reciter ? " active" : "") + '" data-reciter="' + r.code + '">' +
          avatarHTML(r.name) +
          '<span class="rname"><b>' + esc(r.name) + "</b><small>" + r.surahs.length + " سورة متاحة</small></span>" +
          '<span class="dot" aria-hidden="true"></span></button>';
      }).join("") +
      "</div>" +
      '<a class="btn btn-ghost btn-sm" href="#/reciters" style="width:100%;margin-top:10px">كل القراء (' + D.reciters.length + ")</a>" +
      "</div>" +
      '<div class="card side-card">' +
      '<div class="side-head"><svg viewBox="0 0 24 24"><path d="M12 3v18M3 12h18"/></svg><h3>آية اليوم</h3></div>' +
      '<p class="ayah-text" style="margin:0 0 10px">' + esc(aod.text) + "</p>" +
      '<div class="xfoot"><span class="muted">' + esc(aod.name) + " · الآية " + aod.ayah + "</span>" +
      '<a class="btn btn-ghost btn-sm" href="#/surah/' + aod.surah + "/" + aod.ayah + '" style="margin-inline-start:auto">اقرأها</a></div>' +
      "</div>" +
      "</aside>" +

      '<div class="main-col">' +
      resumeCard() +
      '<section class="hero">' +
      '<span class="hero-eyebrow">نور التلاوة</span>' +
      "<h1>اسمع القرآن الكريم كاملًا</h1>" +
      "<p>تلاوات كاملة بصوت أشهر القراء، بدون إعلانات. اقرأ السور بالتشكيل، وتابع من حيث توقفت.</p>" +
      '<form class="hero-search" id="heroSearch" role="search">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>' +
      '<input id="heroInput" type="search" placeholder="ابحث باسم السورة أو رقمها…" aria-label="ابحث باسم السورة أو رقمها" value="' + esc(S.query) + '">' +
      '<button class="btn btn-primary" type="submit">بحث</button>' +
      "</form>" +
      '<div class="hero-stats"><div><strong>114</strong><span>سورة</span></div><div><strong>6236</strong><span>آية</span></div><div><strong>' + D.reciters.length + "</strong><span>قارئًا</span></div></div>" +
      "</section>" +

      '<div class="section-head"><h2>سور القرآن الكريم</h2><span class="hint" id="gridHint">' + (q ? list.length + " نتيجة" : "114 سورة") + '</span><span class="spacer"></span>' +
      (S.reciter ? '<span class="hint">القارئ: ' + esc(D.byCode.get(S.reciter).name) + "</span>" : "") + "</div>" +
      '<div class="surah-grid" id="surahGrid">' + (list.length ? list.map(surahCard).join("") : '<p class="empty-state">لا توجد سورة بهذا الاسم أو الرقم.</p>') + "</div>" +

      '<div class="extras">' +
      '<div class="card extra-card">' +
      '<div class="xhead"><svg viewBox="0 0 24 24"><path d="M12 3.5c2.6 2.8 4.2 5.2 4.2 7.6 0 3.3-1.9 5.4-4.2 5.4s-4.2-2.1-4.2-5.4c0-2.4 1.6-4.8 4.2-7.6Z"/><path d="M9 20h6"/></svg><h3>أذكار اليوم</h3></div>' +
      '<p class="xbody">أذكار الصباح والمساء وأذكار النوم، من حصن المسلم.</p>' +
      '<div class="xfoot"><span class="muted">' + (D.adhkar.reduce(function (a, c) { return a + c.items.length; }, 0)) + ' ذكرًا</span><a class="btn btn-ghost btn-sm" href="#/adhkar" style="margin-inline-start:auto">افتح الأذكار</a></div>' +
      "</div>" +
      tasbihCard() +
      '<div class="card extra-card">' +
      '<div class="xhead"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg><h3>عن الموقع</h3></div>' +
      '<p class="xbody">مصادر النص والتلاوات، وكيف يعمل الموقع.</p>' +
      '<div class="xfoot"><span class="muted">بدون إعلانات</span><a class="btn btn-ghost btn-sm" href="#/about" style="margin-inline-start:auto">اقرأ</a></div>' +
      "</div>" +
      "</div>" +
      "</div></div>";

    $("#view").innerHTML = html;
    bindHome();
    syncFavButtons();
  }

  function bindHome() {
    var hero = $("#heroSearch");
    if (hero) {
      hero.addEventListener("submit", function (e) {
        e.preventDefault();
        S.query = $("#heroInput").value.trim();
        renderHome();
        var g = $("#surahGrid");
        if (g) g.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      var input = $("#heroInput");
      input.addEventListener("input", function () {
        S.query = input.value.trim();
        var q = norm(S.query);
        var list = D.surahs.filter(function (s) {
          if (!q) return true;
          return norm(s.name).indexOf(q) !== -1 || String(s.n) === q || String(s.n).indexOf(q) === 0;
        });
        $("#surahGrid").innerHTML = list.length ? list.map(surahCard).join("") : '<p class="empty-state">لا توجد سورة بهذا الاسم أو الرقم.</p>';
        $("#gridHint").textContent = q ? list.length + " نتيجة" : "114 سورة";
      });
    }
    $$("#sideReciters [data-reciter]").forEach(function (b) {
      b.addEventListener("click", function () { selectReciter(b.getAttribute("data-reciter")); });
    });
    $$("#surahGrid .surah-card").forEach(function (a) {
      a.addEventListener("click", function () { S.autoplay = true; });
    });
    var add = $("#tasbihAdd"), reset = $("#tasbihReset");
    if (add) {
      add.addEventListener("click", function () {
        var t = readJSON(LS.tasbih, { count: 0, phrase: 0 });
        t.count = (t.count || 0) + 1;
        if (t.count % 33 === 0) t.phrase = (t.phrase || 0) + 1;
        writeJSON(LS.tasbih, t);
        $("#tasbihCount").textContent = t.count;
        $("#tasbihPhrase").textContent = ["سُبْحَانَ اللَّهِ", "الْحَمْدُ لِلَّهِ", "اللَّهُ أَكْبَرُ", "لَا إِلَٰهَ إِلَّا اللَّهُ"][t.phrase % 4];
      });
    }
    if (reset) {
      reset.addEventListener("click", function () {
        writeJSON(LS.tasbih, { count: 0, phrase: 0 });
        $("#tasbihCount").textContent = "0";
        $("#tasbihPhrase").textContent = "سُبْحَانَ اللَّهِ";
      });
    }
  }

  function selectReciter(code) {
    if (!code || !D.byCode.get(code)) return;
    S.reciter = code;
    writeJSON("nt.reciter", code);
    var ps = Player.state();
    if (ps.surah && reciterHasSurah(code, ps.surah)) {
      Player.load({ code: code, surah: ps.surah, ayah: ps.ayah, play: ps.playing });
    } else if (ps.surah) {
      toast(D.byCode.get(code).name + " لا يملك تسجيلًا لسورة " + D.byNum.get(ps.surah).name + " — سيبقى المشغل على القارئ السابق");
      S.reciter = ps.code || code;
      writeJSON("nt.reciter", S.reciter);
    }
    $$("#sideReciters [data-reciter]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-reciter") === S.reciter);
    });
    $$("#surahGrid .surah-card").forEach(function (card) {
      var n = Number(card.getAttribute("data-n"));
      card.classList.toggle("unavailable", !reciterHasSurah(S.reciter, n));
    });
    toast("القارئ: " + D.byCode.get(S.reciter).name);
  }

  window.App = {
    D: D, S: S, FEATURED: FEATURED, route: route, renderHome: renderHome, renderReciters: renderReciters,
    renderFavorites: renderFavorites, renderAbout: renderAbout, renderAdhkar: renderAdhkar, renderSurah: renderSurah,
    selectReciter: selectReciter, toggleFavSurah: toggleFavSurah, toggleFavReciter: toggleFavReciter,
    isFavSurah: isFavSurah, isFavReciter: isFavReciter, syncFavButtons: syncFavButtons,
    recitersForSurah: recitersForSurah, reciterHasSurah: reciterHasSurah, pickReciterForSurah: pickReciterForSurah,
    esc: esc, norm: norm, fmtTime: fmtTime, avatarHTML: avatarHTML, toast: toast, pad3: pad3,
    revelationLabel: revelationLabel, applyTheme: applyTheme, LS: LS, readJSON: readJSON, writeJSON: writeJSON,
    bindPlayer: bindPlayer, init: init
  };

  /* placeholders replaced in part 2 */
  function renderSurah() {}
  function renderReciters() {}
  function renderFavorites() {}
  function renderAbout() {}
  function renderAdhkar() {}
  function bindPlayer() {}
  function init() {}
})();
/* نور التلاوة — app.js  (part 2: surah page, reciters, favorites) */
(function () {
  "use strict";
  var App = window.App;
  var D = App.D, S = App.S, esc = App.esc, norm = App.norm, fmtTime = App.fmtTime;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var ICON_COPY = '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 6.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1.5"/></svg>';
  var ICON_SHARE = '<svg viewBox="0 0 24 24"><path d="M12 15V3.5M12 3.5 8 7.5M12 3.5l4 4"/><path d="M5 13v6.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V13"/></svg>';
  var ICON_HEART = '<svg viewBox="0 0 24 24"><path d="M12 20s-7.2-4.4-7.2-9.3A4.2 4.2 0 0 1 12 8a4.2 4.2 0 0 1 7.2 2.7C19.2 15.6 12 20 12 20Z"/></svg>';
  var ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor"/></svg>';
  var ICON_STAR = '<svg viewBox="0 0 24 24"><path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.8l5.9-.9Z"/></svg>';

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }
  function ayahShareText(n, k) {
    var surah = D.byNum.get(n);
    var text = (D.quran[String(n)] || [])[k - 1] || "";
    return "«" + text + "»\nسورة " + surah.name + " — الآية " + k + "\n" + location.origin + location.pathname + "#/surah/" + n + "/" + k;
  }

  /* ------------------------------------------------------------ surah page */
  function renderSurah(n, ayahParam) {
    var surah = D.byNum.get(Number(n));
    if (!surah) { location.hash = "#/"; return; }
    n = Number(n);
    var prevCode = S.reciter;
    var recCode = App.pickReciterForSurah(n);
    if (!recCode) {
      $("#view").innerHTML = '<div class="empty-state"><h3>لا يوجد تسجيل متاح لهذه السورة</h3><p>لم نجد أي قارئ متاح لهذه السورة في المصدر.</p><a class="btn btn-primary" href="#/">عودة إلى السور</a></div>';
      return;
    }
    var rec = D.byCode.get(recCode);
    if (prevCode && prevCode !== recCode) {
      App.toast(D.byCode.get(prevCode).name + " لا يملك تسجيلًا لسورة " + surah.name + " — فتحناها بصوت " + rec.name);
    }
    S.reciter = recCode;
    App.writeJSON("nt.reciter", recCode);

    var ayat = D.quran[String(n)] || [];
    var avail = App.recitersForSurah(n);
    var feat = App.FEATURED.map(function (c) { return D.byCode.get(c); }).filter(function (r) {
      return r && r.surahs.indexOf(n) !== -1;
    });
    var rest = avail.filter(function (r) { return App.FEATURED.indexOf(r.code) === -1; });

    var options = '<optgroup label="قراء مميزون">' + feat.map(function (r) {
      return '<option value="' + r.code + '"' + (r.code === recCode ? " selected" : "") + ">" + esc(r.name) + "</option>";
    }).join("") + "</optgroup>" +
      '<optgroup label="كل القراء (' + rest.length + ')">' + rest.map(function (r) {
        return '<option value="' + r.code + '"' + (r.code === recCode ? " selected" : "") + ">" + esc(r.name) + "</option>";
      }).join("") + "</optgroup>";

    var basmala = (n !== 1 && n !== 9) ? '<div class="basmala" id="basmala">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>' : "";

    var html =
      '<section class="surah-head">' +
      '<div class="sh-main"><h1>سورة ' + esc(surah.name) + "</h1>" +
      '<div class="sh-meta"><span class="pill">' + App.revelationLabel(surah.revelation) + "</span>" +
      "<span>" + surah.ayahs + " آية</span><span>·</span><span>الترتيب " + n + " من 114</span>" +
      "<span>·</span><span>" + esc(rec.name) + "</span></div></div>" +
      '<div class="sh-actions">' +
      '<button class="btn btn-gold" id="playSurah">' + ICON_PLAY + " استمع للسورة</button>" +
      '<button class="icon-btn btn-ghost" data-fav-surah="' + n + '" aria-label="أضف إلى المفضلة" title="المفضلة" style="width:auto;padding:0 14px;border-radius:999px">' +
      '<span style="display:inline-flex;gap:8px;align-items:center;font-size:.85rem;font-weight:700">' + ICON_HEART + " المفضلة</span></button>" +
      "</div></section>" +

      '<div class="reader-bar">' +
      '<span class="rb-label">القارئ</span>' +
      '<select id="reciterSelect" aria-label="اختر القارئ">' + options + "</select>" +
      '<div class="rb-actions">' +
      '<button class="btn btn-ghost btn-sm" id="toggleTextSize" aria-label="حجم الخط">حجم الخط</button>' +
      '<a class="btn btn-ghost btn-sm" href="#/reciters">كل القراء</a>' +
      "</div></div>" +

      '<article class="mushaf" id="mushaf">' + basmala +
      '<div class="ayat" id="ayat">' + ayat.map(function (t, i) {
        var k = i + 1;
        return '<div class="ayah" data-ayah="' + k + '" tabindex="0" role="button" aria-label="الآية ' + k + ' — اضغط للاستماع">' +
          esc(t) + '<span class="a-num">' + k + "</span>" +
          '<span class="ayah-tools">' +
          '<button type="button" data-copy="' + k + '" aria-label="نسخ الآية" title="نسخ">' + ICON_COPY + "</button>" +
          '<button type="button" data-share="' + k + '" aria-label="مشاركة الآية" title="مشاركة">' + ICON_SHARE + "</button>" +
          "</span></div>";
      }).join("") + "</div></article>" +

      '<nav class="surah-nav">' +
      (n > 1 ? '<a class="btn btn-ghost" href="#/surah/' + (n - 1) + '"><span>السورة السابقة</span><small>' + esc(D.byNum.get(n - 1).name) + "</small></a>" : "") +
      (n < 114 ? '<a class="btn btn-ghost" href="#/surah/' + (n + 1) + '"><span>السورة التالية</span><small>' + esc(D.byNum.get(n + 1).name) + "</small></a>" : "") +
      "</nav>";

    $("#view").innerHTML = html;
    App.syncFavButtons();

    $$("#ayat .ayah").forEach(function (el) {
      var k = Number(el.getAttribute("data-ayah"));
      el.addEventListener("click", function (e) {
        if (e.target.closest(".ayah-tools")) return;
        if (App.openAyahSheet) App.openAyahSheet(n, k);
      });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.click(); }
      });
    });
    $$("#ayat [data-copy]").forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        var k = Number(b.getAttribute("data-copy"));
        copyText(ayahShareText(n, k).split("\n").slice(0, 2).join("\n")).then(function () {
          App.toast("نُسخت الآية " + k);
        });
      });
    });
    $$("#ayat [data-share]").forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        var k = Number(b.getAttribute("data-share"));
        var payload = { title: "سورة " + D.byNum.get(n).name + " — الآية " + k, text: ayahShareText(n, k) };
        if (navigator.share) {
          navigator.share(payload).catch(function () { /* cancelled */ });
        } else {
          copyText(ayahShareText(n, k)).then(function () { App.toast("نُسخ نص الآية ورابطها"); });
        }
      });
    });
    var sel = $("#reciterSelect");
    if (sel) {
      sel.addEventListener("change", function () {
        var ps = Player.state();
        S.reciter = sel.value;
        App.writeJSON("nt.reciter", sel.value);
        Player.load({ code: sel.value, surah: n, ayah: ps.surah === n ? ps.ayah : 1, play: ps.playing });
      });
    }
    var playBtn = $("#playSurah");
    if (playBtn) {
      playBtn.addEventListener("click", function () {
        var ps = Player.state();
        var sameTrack = ps.surah === n && ps.code === S.reciter;
        Player.load({ code: S.reciter, surah: n, ayah: sameTrack ? ps.ayah : 1, play: true });
      });
    }
    var ts = $("#toggleTextSize");
    if (ts) {
      ts.addEventListener("click", function () {
        var mushaf = $("#mushaf");
        var cur = Number(mushaf.getAttribute("data-size") || 0);
        var next = (cur + 1) % 3;
        mushaf.setAttribute("data-size", next);
        mushaf.style.setProperty("--ayah-size", ["", "1.16em", "1.34em"][next] || "");
        $$("#ayat .ayah").forEach(function (el) {
          el.style.fontSize = next === 0 ? "" : (next === 1 ? "1.9rem" : "2.15rem");
          if (window.innerWidth < 720) el.style.fontSize = next === 0 ? "" : (next === 1 ? "1.5rem" : "1.7rem");
        });
      });
    }

    var play = S.autoplay || !!ayahParam;
    S.autoplay = false;
    Player.load({ code: S.reciter, surah: n, ayah: ayahParam || 1, play: play });
    highlightAyah(Player.state().ayah);
  }

  function highlightAyah(k) {
    $$("#ayat .ayah.playing").forEach(function (el) { el.classList.remove("playing"); });
    var bas = $("#basmala");
    if (bas) bas.classList.remove("playing");
    if (k === 0) {
      if (bas) {
        bas.classList.add("playing");
        if (S.follow) bas.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    var el = $('#ayat .ayah[data-ayah="' + k + '"]');
    if (!el) return;
    el.classList.add("playing");
    if (S.follow) {
      var r = el.getBoundingClientRect();
      if (r.top < 90 || r.bottom > window.innerHeight - 120) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }

  /* ------------------------------------------------------------ reciters page */
  function renderReciters() {
    var q = norm(S.reciterQuery);
    var list = D.reciters.filter(function (r) {
      if (!q) return true;
      return norm(r.name).indexOf(q) !== -1 || norm(r.name_latin || "").toLowerCase().indexOf(String(S.reciterQuery).toLowerCase()) !== -1;
    });
    var feat = App.FEATURED.map(function (c) { return D.byCode.get(c); }).filter(Boolean);

    var html =
      '<div class="page-head"><h1>القراء</h1>' +
      "<p>" + D.reciters.length + " قارئًا، كلهم بتسجيلات حقيقية متاحة من mp3quran. القراء الثمانية المميزون أولًا، ثم بقية القراء.</p></div>" +
      '<div class="filter-bar"><div class="search-field">' +
      '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>' +
      '<input id="reciterSearch" type="search" placeholder="ابحث باسم القارئ…" aria-label="ابحث باسم القارئ" value="' + esc(S.reciterQuery) + '">' +
      "</div></div>" +
      '<div class="section-head"><h2>قراء مميزون</h2><span class="hint">8 قراء</span></div>' +
      '<div class="reciters-grid" id="featGrid">' + feat.map(reciterCard).join("") + "</div>" +
      '<div class="section-head"><h2>' + (q ? "نتائج البحث" : "كل القراء") + '</h2><span class="hint">' + list.length + " قارئًا</span></div>" +
      '<div class="reciters-grid" id="allGrid">' + (list.length ? list.map(reciterCard).join("") : '<p class="empty-state">لا يوجد قارئ بهذا الاسم.</p>') + "</div>";

    $("#view").innerHTML = html;
    bindReciterCards();
    var inp = $("#reciterSearch");
    inp.addEventListener("input", function () {
      S.reciterQuery = inp.value;
      var qq = norm(S.reciterQuery);
      var filtered = D.reciters.filter(function (r) {
        if (!qq) return true;
        return norm(r.name).indexOf(qq) !== -1 || norm(r.name_latin || "").toLowerCase().indexOf(String(S.reciterQuery).toLowerCase()) !== -1;
      });
      $("#allGrid").innerHTML = filtered.length ? filtered.map(reciterCard).join("") : '<p class="empty-state">لا يوجد قارئ بهذا الاسم.</p>';
      bindReciterCards();
    });
  }

  function reciterCard(r) {
    var active = r.code === S.reciter;
    return '<div class="reciter-card' + (active ? " active" : "") + '" data-reciter-card="' + r.code + '" tabindex="0" role="button" aria-label="' + esc(r.name) + '">' +
      App.avatarHTML(r.name, "lg") +
      '<span class="rc-text"><b>' + esc(r.name) + "</b><small>" + esc(r.name_latin || "") + "</small></span>" +
      '<span class="rc-badge">' + r.surahs.length + " سورة</span>" +
      '<button class="icon-btn" data-fav-reciter="' + r.code + '" aria-label="أضف إلى المفضلة" title="المفضلة" aria-pressed="' + (App.isFavReciter(r.code) ? "true" : "false") + '">' + ICON_STAR + "</button>" +
      "</div>";
  }

  function bindReciterCards() {
    $$("[data-reciter-card]").forEach(function (card) {
      card.addEventListener("click", function (e) {
        if (e.target.closest("[data-fav-reciter]")) return;
        App.selectReciter(card.getAttribute("data-reciter-card"));
        $$("[data-reciter-card]").forEach(function (c) { c.classList.toggle("active", c === card); });
      });
      card.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); card.click(); }
      });
    });
    $$("[data-fav-reciter]").forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        App.toggleFavReciter(b.getAttribute("data-fav-reciter"));
      });
    });
    App.syncFavButtons();
  }

  /* ------------------------------------------------------------ favorites page */
  function renderFavorites() {
    var surahs = S.favSurahs.slice().sort(function (a, b) { return a - b; }).map(function (n) { return D.byNum.get(n); }).filter(Boolean);
    var recs = S.favReciters.map(function (c) { return D.byCode.get(c); }).filter(Boolean);

    var html = '<div class="page-head"><h1>المفضلة</h1><p>السور والقراء الذين حفظتهم على هذا الجهاز.</p></div>';

    html += '<div class="section-head"><h2>السور المفضلة</h2><span class="hint">' + surahs.length + '</span></div>';
    if (surahs.length) {
      html += '<div class="surah-grid">' + surahs.map(function (s) {
        return '<a class="surah-card" href="#/surah/' + s.n + '"><span class="top"><span class="surah-num">' + s.n + "</span></span><h3>" + esc(s.name) + '</h3><span class="surah-meta">' + App.revelationLabel(s.revelation) + '<span class="sep"></span>' + s.ayahs + " آية</span></a>";
      }).join("") + "</div>";
    } else {
      html += '<div class="card empty-state"><h3>لا توجد سور في المفضلة بعد</h3><p>اضغط رمز القلب في صفحة السورة أو في المشغل لإضافتها.</p><a class="btn btn-primary" href="#/">تصفّح السور</a></div>';
    }

    html += '<div class="section-head"><h2>القراء المفضلون</h2><span class="hint">' + recs.length + '</span></div>';
    if (recs.length) {
      html += '<div class="reciters-grid">' + recs.map(reciterCard).join("") + "</div>";
    } else {
      html += '<div class="card empty-state"><h3>لا يوجد قراء في المفضلة بعد</h3><p>من صفحة القراء اضغط النجمة بجانب اسم القارئ.</p><a class="btn btn-primary" href="#/reciters">تصفّح القراء</a></div>';
    }

    $("#view").innerHTML = html;
    bindReciterCards();
  }

  App.renderSurah = renderSurah;
  App.renderReciters = renderReciters;
  App.renderFavorites = renderFavorites;
  App.highlightAyah = highlightAyah;
  App.copyText = copyText;
  App.ayahShareText = ayahShareText;
  App.ICON_STAR = ICON_STAR;
  App.reciterCard = reciterCard;
  App.bindReciterCards = bindReciterCards;
})();
/* نور التلاوة — app.js  (part 3: about, adhkar, player wiring, router, init) */
(function () {
  "use strict";
  var App = window.App;
  var D = App.D, S = App.S, esc = App.esc, fmtTime = App.fmtTime;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var view = { name: "home", surah: null };
  var lastPersist = 0;

  /* ------------------------------------------------------------ about */
  function renderAbout() {
    $("#view").innerHTML =
      '<div class="page-head"><h1>عن الموقع</h1><p>نور التلاوة — القرآن الكريم كاملًا بصوت أشهر القراء، بدون إعلانات.</p></div>' +
      '<div class="about-grid">' +
      '<div class="card prose"><h2>ما هو الموقع</h2>' +
      "<p>موقع لسماع القرآن الكريم كاملًا وقراءته: 114 سورة بالرسم العثماني بالتشكيل، مع " + D.reciters.length + " قارئًا، ومشغل يتابع الآية التي تُتلى الآن ويسمح بالانتقال بين الآيات.</p>" +
      "<p>لا يوجد تسجيل دخول ولا إعلانات ولا تتبّع. تفضيلاتك (المفضلة، آخر موضع، الوضع الليلي، عدّاد التسبيح) محفوظة في متصفحك فقط.</p>" +
      "<h2>كيف يعمل المشغل</h2>" +
      "<p>كل سورة تُبثّ كملف صوتي واحد من خوادم mp3quran، ويأتي معه جدول توقيتات يحدد بداية ونهاية كل آية بالمللي ثانية. يقرأ المشغل هذا الجدول ليميّز الآية الحالية ويسمح بالضغط على أي آية للانتقال إليها.</p>" +
      "<p>بعض التلاوات تُعيد آية كاملة بصوت القارئ؛ يُحتفظ بكل تكرار في الجدول حتى يبقى التمييز صحيحًا.</p>" +
      "</div>" +
      '<div class="card prose"><h2>المصادر</h2>' +
      "<ul>" +
      "<li><strong>النص القرآني والتلاوات وتوقيتات الآيات:</strong> واجهة mp3quran البرمجية (v4). الموقع يُصرّح بإتاحة إعادة استخدام مواده وروابطه.</li>" +
      "<li><strong>التحقق من النص:</strong> قُوبل النص حرفًا بحرف مع نسخة مستقلة من مصحف حفص (alquran.cloud) للتأكد من الترتيب وعدد الآيات.</li>" +
      "<li><strong>الأذكار:</strong> حصن المسلم (hisnmuslim.com).</li>" +
      "<li><strong>الخطوط:</strong> Cairo وAmiri وAmiri Quran من Google Fonts.</li>" +
      "</ul>" +
      '<p class="src">mp3quran: <a href="https://mp3quran.net" target="_blank" rel="noopener">mp3quran.net</a> · إذن إعادة الاستخدام: <a href="https://www.mp3quran.net/eng/contact-us" target="_blank" rel="noopener">mp3quran.net/eng/contact-us</a> · التوثيق: <a href="https://docs.mp3quran.net" target="_blank" rel="noopener">docs.mp3quran.net</a></p>' +
      '<p class="src">alquran.cloud: <a href="https://alquran.cloud" target="_blank" rel="noopener">alquran.cloud</a> (استُخدم للتحقق فقط)</p>' +
      '<p class="src">حصن المسلم: <a href="https://www.hisnmuslim.com" target="_blank" rel="noopener">hisnmuslim.com</a></p>' +
      "</div>" +
      '<div class="card prose"><h2>ملاحظات صريحة</h2>' +
      "<ul>" +
      "<li>الصوت يُبثّ مباشرة من خوادم mp3quran ولا يُستضاف عندنا.</li>" +
      "<li>لا توجد صور مرخّصة للقراء، لذلك يظهر لكل قارئ أيقونة بحرف من اسمه بدلًا من صورة غير مرخّصة.</li>" +
      "<li>لا يظهر أي قارئ إلا إذا كانت لديه تسجيلات فعلية، وتُعرض السور المتاحة له فقط.</li>" +
      "<li>عدد السور المتاحة يختلف من قارئ لآخر؛ تُخفى السورة التي لا يوجد لها تسجيل لدى القارئ الحالي وتُفتح بأول قارئ متاح.</li>" +
      "</ul>" +
      "<p>الكود المصدري للموقع منشور على GitHub Pages، ويمكن استضافته على أي خادم ملفات ثابتة.</p>" +
      "</div>" +
      "</div>";
    view = { name: "about", surah: null };
  }

  /* ------------------------------------------------------------ adhkar */
  function renderAdhkar() {
    var cats = D.adhkar || [];
    if (!cats.length) {
      $("#view").innerHTML = '<div class="empty-state"><h3>الأذكار غير متاحة</h3><p>تعذّر تحميل ملف الأذكار.</p></div>';
      return;
    }
    var active = S.adhkarTab || 0;
    if (active >= cats.length) active = 0;
    S.adhkarTab = active;
    var cat = cats[active];

    var html = '<div class="page-head"><h1>الأذكار</h1><p>أذكار الصباح والمساء والنوم وأذكار بعد الصلاة، من حصن المسلم.</p></div>' +
      '<div class="tabs">' + cats.map(function (c, i) {
        return '<button class="tab' + (i === active ? " active" : "") + '" data-tab="' + i + '">' + esc(c.title) + "</button>";
      }).join("") + "</div>" +
      '<div class="adhkar-list">' + cat.items.map(function (it) {
        return '<div class="card adhkar-item"><p class="z-text">' + esc(it.text) + "</p>" +
          '<div class="z-foot">' + (it.repeat && it.repeat !== "1" ? '<span class="z-repeat">تُقال ' + esc(it.repeat) + " مرات</span>" : "") +
          (it.source ? "<span>" + esc(it.source) + "</span>" : "") + "</div></div>";
      }).join("") + "</div>";

    $("#view").innerHTML = html;
    $$("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () {
        S.adhkarTab = Number(b.getAttribute("data-tab"));
        renderAdhkar();
      });
    });
    view = { name: "adhkar", surah: null };
  }

  /* ------------------------------------------------------------ player wiring */
  function bindPlayer() {
    var player = $("#player");
    var playBtn = $("#pPlay");
    var seek = $("#pSeek");
    var speedBtn = $("#pSpeed");
    var speeds = [1, 1.25, 1.5, 1.75, 2, 0.75];
    var dragging = false;

    playBtn.addEventListener("click", function () { Player.toggle(); });
    $("#pPrev").addEventListener("click", function () { Player.prevAyah(); });
    $("#pNext").addEventListener("click", function () { Player.nextAyah(); });
    $("#pClose").addEventListener("click", function () {
      Player.stop();
      player.hidden = true;
      document.body.classList.remove("has-player");
    });
    $("#pFav").addEventListener("click", function () {
      var ps = Player.state();
      if (ps.surah) App.toggleFavSurah(ps.surah);
    });
    $("#pFollow").addEventListener("click", function () {
      S.follow = !S.follow;
      Player.setFollow(S.follow);
      App.writeJSON("nt.follow", S.follow);
      $("#pFollow").setAttribute("aria-pressed", S.follow ? "true" : "false");
      App.toast(S.follow ? "تتبّع الآية الحالية: مفعّل" : "تتبّع الآية الحالية: متوقف");
    });
    speedBtn.addEventListener("click", function () {
      var cur = Player.state().speed;
      var i = speeds.indexOf(cur);
      var next = speeds[(i + 1) % speeds.length];
      Player.setSpeed(next);
    });
    seek.addEventListener("input", function () {
      dragging = true;
      var f = Number(seek.value) / 1000;
      var d = Player.state().duration;
      if (isFinite(d)) $("#pCur").textContent = fmtTime(d * f);
    });
    seek.addEventListener("change", function () {
      dragging = false;
      Player.seekFraction(Number(seek.value) / 1000);
    });

    Player.on("track", function (t) {
      if (!t) { player.hidden = true; document.body.classList.remove("has-player"); return; }
      player.hidden = false;
      document.body.classList.add("has-player");
      $("#pSurah").textContent = "سورة " + (D.byNum.get(t.surah) ? D.byNum.get(t.surah).name : t.surah);
      $("#pReciter").textContent = t.reciter.name;
      $("#pFav").setAttribute("aria-pressed", App.isFavSurah(t.surah) ? "true" : "false");
      view.surah = t.surah;
      App.syncFavButtons();
    });
    Player.on("ayah", function (k) {
      $("#pAyah").textContent = k > 0 ? "الآية " + k : (k === 0 ? "البسملة" : "");
      if (view.name === "surah" && view.surah === Player.state().surah) App.highlightAyah(k);
      var ps = Player.state();
      var now = Date.now();
      if (now - lastPersist > 2500) {
        lastPersist = now;
        App.writeJSON(App.LS.state, { code: ps.code, surah: ps.surah, ayah: k > 0 ? k : 1, t: Math.floor(ps.time || 0) });
      }
    });
    Player.on("time", function (o) {
      var d = o.d;
      if (!dragging && isFinite(d) && d > 0) {
        seek.value = String(Math.round((o.t / d) * 1000));
        $("#pCur").textContent = fmtTime(o.t);
      }
      if (isFinite(d)) $("#pDur").textContent = fmtTime(d);
    });
    Player.on("duration", function (d) {
      if (isFinite(d)) $("#pDur").textContent = fmtTime(d);
    });
    Player.on("playing", function (p) {
      player.classList.toggle("playing", p);
      playBtn.setAttribute("aria-label", p ? "إيقاف مؤقت" : "تشغيل");
    });
    Player.on("loading", function (l) { player.classList.toggle("loading", !!l); });
    Player.on("speed", function (v) {
      speedBtn.textContent = (v === Math.floor(v) ? v : v.toFixed(2).replace(/0$/, "")) + "×";
    });
    Player.on("error", function (msg) {
      var el = $("#pError");
      el.textContent = msg || "";
      el.hidden = !msg;
    });
    Player.on("ended", function () {
      var ps = Player.state();
      if (ps.surah && ps.surah < 114) {
        var next = ps.surah + 1;
        if (App.reciterHasSurah(ps.code, next)) {
          Player.load({ code: ps.code, surah: next, ayah: 1, play: true });
          if (location.hash.indexOf("#/surah/") === 0) location.hash = "#/surah/" + next;
        }
      }
    });
  }

  /* ------------------------------------------------------------ chrome */
  function bindChrome() {
    $("#themeBtn").addEventListener("click", function () {
      App.applyTheme(S.theme === "dark" ? "light" : "dark");
    });

    var drawer = $("#drawer");
    function openDrawer() { drawer.hidden = false; $("#burger").setAttribute("aria-expanded", "true"); }
    function closeDrawer() { drawer.hidden = true; $("#burger").setAttribute("aria-expanded", "false"); }
    $("#burger").addEventListener("click", openDrawer);
    $("#drawerClose").addEventListener("click", closeDrawer);
    drawer.addEventListener("click", function (e) { if (e.target === drawer) closeDrawer(); });
    $$("#drawer a").forEach(function (a) { a.addEventListener("click", closeDrawer); });

    var t = null;
    function searchTo(value) {
      S.query = String(value || "").trim();
      if (location.hash.replace(/^#\/?/, "").split("/")[0] !== "" && location.hash !== "#/" && location.hash !== "") {
        location.hash = "#/";
        setTimeout(function () { App.renderHome(); }, 0);
      } else {
        App.renderHome();
      }
    }
    var navSearch = $("#navSearch");
    if (navSearch) {
      navSearch.addEventListener("input", function () {
        clearTimeout(t);
        t = setTimeout(function () { searchTo(navSearch.value); }, 220);
      });
      $("#navSearchForm").addEventListener("submit", function (e) {
        e.preventDefault();
        searchTo(navSearch.value);
      });
    }
    var ds = $("#drawerSearch");
    if (ds) {
      ds.addEventListener("input", function () {
        clearTimeout(t);
        t = setTimeout(function () { searchTo(ds.value); closeDrawer(); }, 220);
      });
      $("#drawerSearchForm").addEventListener("submit", function (e) {
        e.preventDefault();
        searchTo(ds.value);
        closeDrawer();
      });
    }

    document.addEventListener("keydown", function (e) {
      var tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable) return;
      if (e.code === "Space" && !$("#player").hidden) { e.preventDefault(); Player.toggle(); }
      if (e.key === "ArrowRight" && !$("#player").hidden) { Player.prevAyah(); }
      if (e.key === "ArrowLeft" && !$("#player").hidden) { Player.nextAyah(); }
    });
  }

  /* ------------------------------------------------------------ router */
  function route2() {
    var hash = location.hash.replace(/^#\/?/, "");
    var parts = hash.split("/").filter(Boolean);
    var name = parts[0] || "home";
    view = { name: name === "surah" ? "surah" : name, surah: name === "surah" ? Number(parts[1] || 1) : null };
    $$(".nav-links a, .drawer-links a").forEach(function (a) {
      var target = (a.getAttribute("href") || "").replace(/^#\/?/, "").split("/")[0] || "home";
      a.classList.toggle("active", target === name || (name === "surah" && target === "home"));
    });
    if (name === "surah") return App.renderSurah(Number(parts[1] || 1), parts[2] ? Number(parts[2]) : null);
    if (name === "reciters") return App.renderReciters();
    if (name === "favorites") return App.renderFavorites();
    if (name === "about") return App.renderAbout();
    if (name === "adhkar") return App.renderAdhkar();
    return App.renderHome();
  }

  /* ------------------------------------------------------------ init */
  function init() {
    Promise.all([
      fetch("surahs.json?v=2").then(function (r) { return r.json(); }),
      fetch("quran.json?v=2").then(function (r) { return r.json(); }),
      fetch("reciters.json?v=2").then(function (r) { return r.json(); }),
      fetch("adhkar.json?v=2").then(function (r) { return r.json(); }).catch(function () { return []; })
    ]).then(function (res) {
      D.surahs = res[0];
      D.quran = res[1];
      D.reciters = res[2];
      D.adhkar = res[3] || [];
      D.surahs.forEach(function (s) { D.byNum.set(s.n, s); });
      D.reciters.forEach(function (r) { D.byCode.set(r.code, r); });

      S.theme = App.readJSON(App.LS.theme, null) || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      App.applyTheme(S.theme);
      S.favSurahs = App.readJSON(App.LS.favSurahs, []);
      S.favReciters = App.readJSON(App.LS.favReciters, []);
      S.follow = App.readJSON("nt.follow", true);
      var savedRec = App.readJSON("nt.reciter", null);
      S.reciter = (savedRec && D.byCode.get(savedRec)) ? savedRec : App.FEATURED[0];
      if (!D.byCode.get(S.reciter)) S.reciter = D.reciters[0].code;

      Player.configure({ reciters: D.reciters, surahs: D.surahs });
      Player.setFollow(S.follow);
      $("#pFollow").setAttribute("aria-pressed", S.follow ? "true" : "false");
      bindPlayer();
      bindChrome();

      var saved = App.readJSON(App.LS.state, null);
      if (saved && saved.surah && D.byCode.get(saved.code) && App.reciterHasSurah(saved.code, saved.surah)) {
        Player.load({ code: saved.code, surah: saved.surah, ayah: saved.ayah, seekToAyah: true }).catch(function () {});
        S.reciter = saved.code;
      }

      window.addEventListener("hashchange", route2);
      route2();
      document.body.classList.add("ready");
    }).catch(function (err) {
      console.error(err);
      $("#view").innerHTML = '<div class="empty-state"><h3>تعذّر تحميل بيانات الموقع</h3><p>أعد تحميل الصفحة، أو تحقق من اتصال الإنترنت.</p></div>';
    });
  }

  App.renderAbout = renderAbout;
  App.renderAdhkar = renderAdhkar;
  App.route = route2;
  App.init = init;
})();

/* نور التلاوة — app.js (part 4: ayah action sheet, tafsir, notes, ayah favourites) */
(function () {
  "use strict";
  var App = window.App;
  var D = App.D, S = App.S, esc = App.esc;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var NOTES_KEY = "nt.notes";
  var FAV_AYAH_KEY = "nt.favAyahs";
  var tafsirPromise = null;

  var ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none"/></svg>';
  var ICON_BOOK = '<svg viewBox="0 0 24 24"><path d="M4 5.5A2 2 0 0 1 6 3.5h5v17H6a2 2 0 0 1-2-2v-13Z"/><path d="M20 5.5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 0 2-2v-13Z"/></svg>';
  var ICON_NOTE = '<svg viewBox="0 0 24 24"><path d="M5 4.5h9l5 5v10a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19.5v-13A2 2 0 0 1 6 4.5Z"/><path d="M13.5 4.5V10h5"/></svg>';
  var ICON_HEART = '<svg viewBox="0 0 24 24"><path d="M12 20s-7.2-4.4-7.2-9.3A4.2 4.2 0 0 1 12 8a4.2 4.2 0 0 1 7.2 2.7C19.2 15.6 12 20 12 20Z"/></svg>';
  var ICON_BACK = '<svg viewBox="0 0 24 24"><path d="M14.5 6 8.5 12l6 6"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';

  function key(s, a) { return s + ":" + a; }
  function notes() { return App.readJSON(NOTES_KEY, {}); }
  function favAyahs() { return App.readJSON(FAV_AYAH_KEY, []); }
  function isFavAyah(s, a) { return favAyahs().indexOf(key(s, a)) !== -1; }

  function loadTafsir() {
    if (!tafsirPromise) {
      tafsirPromise = fetch("tafsir.json?v=2")
        .then(function (r) { if (!r.ok) throw new Error("tafsir " + r.status); return r.json(); })
        .catch(function () { tafsirPromise = null; return null; });
    }
    return tafsirPromise;
  }
  function tafsirFor(s, a) {
    return loadTafsir().then(function (all) {
      if (!all) return null;
      var arr = all[String(s)];
      return arr && arr[a - 1] ? arr[a - 1] : "";
    });
  }

  /* ---------------------------------------------------------------- sheet */
  function sheetEl() {
    var el = $("#sheetRoot");
    if (!el) {
      el = document.createElement("div");
      el.id = "sheetRoot";
      document.body.appendChild(el);
    }
    return el;
  }
  function closeSheet() {
    var el = $("#sheetRoot");
    if (el) el.innerHTML = "";
    document.body.style.removeProperty("overflow");
  }
  function mountSheet(inner) {
    var el = sheetEl();
    el.innerHTML = '<div class="sheet-backdrop" role="dialog" aria-modal="true"><div class="sheet">' + inner + "</div></div>";
    document.body.style.overflow = "hidden";
    var bd = el.querySelector(".sheet-backdrop");
    bd.addEventListener("click", function (e) { if (e.target === bd) closeSheet(); });
    var close = el.querySelector("[data-close]");
    if (close) close.addEventListener("click", closeSheet);
    return el;
  }

  function ayahText(s, a) {
    var arr = D.quran[String(s)] || [];
    return arr[a - 1] || "";
  }

  function openAyahSheet(s, a) {
    s = Number(s); a = Number(a);
    var surah = D.byNum.get(s);
    var fav = isFavAyah(s, a);
    var hasNote = !!notes()[key(s, a)];
    var inner =
      '<div class="sheet-head"><span class="sheet-title">سورة ' + esc(surah.name) + " — الآية " + a + "</span>" +
      '<button class="icon-btn" data-close aria-label="إغلاق">' + ICON_CLOSE + "</button></div>" +
      '<div class="sheet-ayah">' + esc(ayahText(s, a)) + "</div>" +
      '<div class="sheet-actions">' +
      '<button class="sheet-btn" data-act="play">' + ICON_PLAY + "<span>تشغيل الآية</span></button>" +
      '<button class="sheet-btn" data-act="tafsir">' + ICON_BOOK + '<span>تفسير الآية</span><span class="sub">الميسر</span></button>' +
      '<button class="sheet-btn" data-act="note">' + ICON_NOTE + "<span>" + (hasNote ? "تعديل الملاحظة" : "إضافة ملاحظة") + "</span>" +
      (hasNote ? '<span class="sub">محفوظة</span>' : "") + "</button>" +
      '<button class="sheet-btn" data-act="fav" aria-pressed="' + (fav ? "true" : "false") + '">' + ICON_HEART +
      "<span>" + (fav ? "إزالة من المفضلة" : "إضافة للمفضلة") + "</span></button>" +
      "</div>";
    var el = mountSheet(inner);

    el.querySelector('[data-act="play"]').addEventListener("click", function () {
      closeSheet();
      S.follow = true;
      Player.setFollow(true);
      Player.load({ code: S.reciter, surah: s, ayah: a, play: true });
    });
    el.querySelector('[data-act="tafsir"]').addEventListener("click", function () {
      openTafsir(s, a);
    });
    el.querySelector('[data-act="note"]').addEventListener("click", function () {
      openNote(s, a);
    });
    el.querySelector('[data-act="fav"]').addEventListener("click", function () {
      var list = favAyahs();
      var k = key(s, a);
      var i = list.indexOf(k);
      if (i === -1) { list.push(k); App.toast("أُضيفت الآية " + a + " إلى المفضلة"); }
      else { list.splice(i, 1); App.toast("أُزيلت الآية " + a + " من المفضلة"); }
      App.writeJSON(FAV_AYAH_KEY, list);
      openAyahSheet(s, a);
    });
  }

  function openTafsir(s, a) {
    var inner =
      '<div class="sheet-head"><button class="icon-btn" data-back aria-label="رجوع">' + ICON_BACK + "</button>" +
      '<span class="sheet-title">تفسير الآية ' + a + "</span>" +
      '<button class="icon-btn" data-close aria-label="إغلاق">' + ICON_CLOSE + "</button></div>" +
      '<div class="sheet-ayah">' + esc(ayahText(s, a)) + "</div>" +
      '<div class="tafsir-text" id="tafsirBody">جارٍ تحميل التفسير…</div>' +
      '<p class="tafsir-source">تفسير: «الميسر» — عبر واجهة quran.com</p>';
    var el = mountSheet(inner);
    el.querySelector("[data-back]").addEventListener("click", function () { openAyahSheet(s, a); });
    tafsirFor(s, a).then(function (txt) {
      var body = $("#tafsirBody");
      if (!body) return;
      body.textContent = txt ? txt : "لا يتوفر نص التفسير لهذه الآية في المصدر المتاح.";
    });
  }

  function openNote(s, a) {
    var cur = notes()[key(s, a)] || "";
    var inner =
      '<div class="sheet-head"><button class="icon-btn" data-back aria-label="رجوع">' + ICON_BACK + "</button>" +
      '<span class="sheet-title">ملاحظة على الآية ' + a + "</span>" +
      '<button class="icon-btn" data-close aria-label="إغلاق">' + ICON_CLOSE + "</button></div>" +
      '<div class="sheet-ayah">' + esc(ayahText(s, a)) + "</div>" +
      '<textarea class="note-area" id="noteInput" placeholder="اكتب ملاحظتك على هذه الآية…">' + esc(cur) + "</textarea>" +
      '<p class="note-saved">تُحفظ الملاحظات في متصفحك فقط.</p>' +
      '<div class="sheet-actions" style="margin-top:10px">' +
      '<button class="sheet-btn" data-act="save">' + ICON_NOTE + "<span>حفظ الملاحظة</span></button>" +
      (cur ? '<button class="sheet-btn" data-act="delete">' + ICON_CLOSE + "<span>حذف الملاحظة</span></button>" : "") +
      "</div>";
    var el = mountSheet(inner);
    el.querySelector("[data-back]").addEventListener("click", function () { openAyahSheet(s, a); });
    el.querySelector('[data-act="save"]').addEventListener("click", function () {
      var val = $("#noteInput").value.trim();
      var all = notes();
      if (val) all[key(s, a)] = val; else delete all[key(s, a)];
      App.writeJSON(NOTES_KEY, all);
      App.toast(val ? "حُفظت الملاحظة" : "حُذفت الملاحظة");
      markNotes(s);
      openAyahSheet(s, a);
    });
    var del = el.querySelector('[data-act="delete"]');
    if (del) del.addEventListener("click", function () {
      var all = notes();
      delete all[key(s, a)];
      App.writeJSON(NOTES_KEY, all);
      App.toast("حُذفت الملاحظة");
      markNotes(s);
      openAyahSheet(s, a);
    });
  }

  function markNotes(s) {
    var all = notes();
    $$("#ayat .ayah").forEach(function (el) {
      var a = Number(el.getAttribute("data-ayah"));
      el.classList.toggle("has-note", !!all[key(s, a)]);
    });
  }

  /* favourites page: add an ayat section under the existing content */
  var baseFavorites = App.renderFavorites;
  App.renderFavorites = function () {
    baseFavorites();
    var list = favAyahs();
    var view = $("#view");
    if (!view) return;
    var html = '<div class="section-head"><h2>الآيات المفضلة</h2><span class="hint">' + list.length + "</span></div>";
    if (list.length) {
      html += list.slice().reverse().map(function (k) {
        var p = k.split(":");
        var s = Number(p[0]), a = Number(p[1]);
        var surah = D.byNum.get(s);
        if (!surah) return "";
        return '<div class="card fav-ayah-item"><p class="fa-text">' + esc(ayahText(s, a)) + "</p>" +
          '<div class="fa-meta"><span>سورة ' + esc(surah.name) + " · الآية " + a + "</span>" +
          '<a class="btn btn-ghost btn-sm" href="#/surah/' + s + "/" + a + '" style="margin-inline-start:auto">افتح</a>' +
          '<button class="btn btn-ghost btn-sm" data-unfav-ayah="' + k + '">إزالة</button></div></div>';
      }).join("");
    } else {
      html += '<div class="card empty-state"><h3>لا توجد آيات في المفضلة بعد</h3><p>اضغط على أي آية ثم «إضافة للمفضلة».</p></div>';
    }
    view.insertAdjacentHTML("beforeend", html);
    $$("[data-unfav-ayah]").forEach(function (b) {
      b.addEventListener("click", function () {
        var k = b.getAttribute("data-unfav-ayah");
        var l = favAyahs();
        var i = l.indexOf(k);
        if (i !== -1) l.splice(i, 1);
        App.writeJSON(FAV_AYAH_KEY, l);
        App.renderFavorites();
      });
    });
  };

  /* mark notes when a surah page renders */
  var baseRenderSurah = App.renderSurah;
  App.renderSurah = function (n, ayahParam) {
    var out = baseRenderSurah(n, ayahParam);
    setTimeout(function () { markNotes(Number(n)); }, 0);
    return out;
  };

  App.openAyahSheet = openAyahSheet;
  App.ayahText = ayahText;
  App.favAyahs = favAyahs;
  App.notes = notes;
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && $("#sheetRoot") && $("#sheetRoot").innerHTML) closeSheet();
  });
})();

/* boot */
if (window.App && typeof window.App.init === "function") { window.App.init(); }
