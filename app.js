/* Baby Tracker. Free and open source under the MIT licence — see LICENSE.
   SPDX-License-Identifier: MIT */
(function () {
  "use strict";

  // ---------- the clock the app keeps ----------
  //
  // Everything is stored in UTC, so how long since the last feed survives any
  // journey. What does not is everything read off a clock face: which day a
  // feed falls on, the routine's hours, where the night starts. Flown eight
  // hours west, the phone's clock would make the travelling day thirty-two
  // hours long, put the routine's bedtime in the middle of her afternoon,
  // and on the way home lose a day altogether. So the app can be held to a
  // zone of its own — home, until she has settled into the new one — and
  // every Date below is made in it. Kept on this phone only: the other phone
  // may well have stayed at home.
  var CLOCK_KEY = "baby-tracker-clock";
  var PhoneDate = window.Date;
  var phoneZone = clockZoneName(null);
  // The zone asked for, and the zone in force: the same, except that a zone
  // the phone is already in needs no keeping to. Set at home before leaving,
  // it changes nothing until the phone's clock moves.
  var clockChosen = loadClockZone();
  var clockZone = clockChosen !== phoneZone ? clockChosen : "";
  // Shadows the browser's own for the rest of this file, and only when the
  // chosen zone is not the phone's own, so a phone at home runs on exactly
  // the Date it always did.
  var Date = clockZone ? zonedDate(PhoneDate, clockZone) : PhoneDate;

  function clockZoneName(zone) {
    try {
      return new Intl.DateTimeFormat("en-GB", zone ? { timeZone: zone } : {}).resolvedOptions().timeZone || "";
    } catch (e) {
      return "";
    }
  }

  function loadClockZone() {
    var saved = "";
    try { saved = localStorage.getItem(CLOCK_KEY) || ""; } catch (e) { /* phone time */ }
    return saved ? clockZoneName(saved) : "";
  }

  // A Date whose local fields — the hours, the day, the weekday, and the
  // time a bare "2026-10-22T14:30" stands for — are read in the given zone
  // rather than the phone's. The instant itself, and so every duration, is
  // untouched.
  function zonedDate(N, zone) {
    var fmt = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric" });
    var QUARTER = 15 * 60 * 1000;
    var LOCAL_TEXT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/;
    var offsets = {};
    // Taken from a real instance rather than N.prototype: a stand-in Date
    // (a test's fake clock, say) may hand back plain Dates of its own.
    var proto = Object.getPrototypeOf(new N(0));

    // How far the zone's clock is ahead of UTC at this instant. Clocks only
    // ever change on a quarter hour, so one lookup serves the whole quarter.
    function offsetAt(ms) {
      if (ms !== ms) return 0;
      var key = Math.floor(ms / QUARTER);
      if (offsets[key] !== undefined) return offsets[key];
      var at = key * QUARTER;
      var p = {};
      fmt.formatToParts(new N(at)).forEach(function (x) { p[x.type] = x.value; });
      var wall = N.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
      offsets[key] = wall - at;
      return offsets[key];
    }

    function toWall(ms) { return ms + offsetAt(ms); }

    // The instant a wall-clock time stands for. Twice round, because the
    // offset to take off is the one at the answer, not at the question.
    function fromWall(wall) {
      var ms = wall - offsetAt(wall);
      var again = wall - offsetAt(ms);
      return toWall(again) === wall ? again : ms;
    }

    function Zoned(y, mo, d, h, mi, s, ms) {
      var n = arguments.length;
      if (!(this instanceof Zoned)) return new N().toString();
      var at;
      if (n === 0) at = N.now();
      else if (n === 1) at = typeof y === "string" && LOCAL_TEXT.test(y) ? fromWall(N.parse(y + "Z")) : +new N(y);
      else at = fromWall(N.UTC(y, mo, n > 2 ? d : 1, h || 0, mi || 0, s || 0, ms || 0));
      var made = new N(at);
      Object.setPrototypeOf(made, Zoned.prototype);
      return made;
    }
    Zoned.prototype = Object.create(proto, { constructor: { value: Zoned, writable: true, configurable: true } });
    Zoned.now = N.now;
    Zoned.UTC = N.UTC;
    Zoned.parse = function (text) {
      return typeof text === "string" && LOCAL_TEXT.test(text) ? fromWall(N.parse(text + "Z")) : N.parse(text);
    };

    function wallOf(date) { return new N(toWall(proto.getTime.call(date))); }

    ["FullYear", "Month", "Date", "Day", "Hours", "Minutes", "Seconds", "Milliseconds"].forEach(function (f) {
      var get = proto["getUTC" + f];
      Zoned.prototype["get" + f] = function () { return get.call(wallOf(this)); };
      if (f === "Day") return;
      var set = proto["setUTC" + f];
      Zoned.prototype["set" + f] = function () {
        var wall = wallOf(this);
        set.apply(wall, arguments);
        return proto.setTime.call(this, fromWall(wall.getTime()));
      };
    });
    Zoned.prototype.getTimezoneOffset = function () {
      var at = proto.getTime.call(this);
      return at !== at ? NaN : -offsetAt(at) / 60000;
    };
    return Zoned;
  }

  var EVENTS_KEY = "baby-tracker-events";
  var NAME_KEY = "baby-tracker-name";
  var INTERVALS_KEY = "baby-tracker-intervals";
  var DOB_KEY = "baby-tracker-dob";
  // A shared default: where the photos behind a note (a rash, say) actually
  // live. Never a photo itself — this app stores no images — just a link to
  // a folder the parent already shares (Google Drive, iCloud), offered as a
  // starting point on each new note and editable per entry.
  var PHOTO_ALBUM_KEY = "baby-tracker-photo-album";
  // Diary notes, and the two settings that belong to one phone rather than
  // to the family: who is holding it, and a link to the baby's calendar.
  // None of the three is synced as part of the log, backed up, shared or
  // put into an AI summary — the notes travel as their own files instead.
  var DNOTES_KEY = "baby-tracker-notes";
  var AUTHOR_KEY = "baby-tracker-author";
  var CALENDAR_KEY = "baby-tracker-calendar-url";
  var NIGHT_KEY = "baby-tracker-night";
  // When the night starts and ends, as local hours. A household decision, not
  // a fact about babies: cluster feeding until nine is one family's evening
  // and another's night, and every night figure below is only as right as
  // this is. Kept with the other settings so both phones cut the night in
  // the same place and cannot quote different numbers off the same log.
  var NIGHT_DEFAULT = { start: 19, end: 7 };
  // The shape of the day, as clock times rather than gaps: when each sleep is
  // meant to start and when it is meant to end, and when each feed falls
  // between them. Intervals answer "how long since the last one"; this
  // answers "what should be happening now", which is the question a day that
  // has slid needs. Off until somebody turns it on, so nothing about the app
  // changes for a household that never asked for a routine.
  var ROUTINE_KEY = "baby-tracker-routine";
  var GOALS_KEY = "baby-tracker-goals";
  // The day the app suggests, at six ages.
  //
  // A sleep carries the time it is expected to end as well as the time it
  // starts, which is what makes the awake stretch between two naps a number
  // the app can hold the day to rather than a setting somebody has to guess
  // at. That is also why there is no wake-window setting anywhere in this
  // app: widen the gaps in the table and the window widens with them.
  //
  // Which is the whole reason these are graded by age. A baby outgrows a
  // stretch every few months — and grows out of naps as well as into longer
  // waking, which is why each of these is a whole day rather than the same
  // day with the gaps stretched. Six tables is what it takes to say that
  // honestly: four naps become three, then two, then one, and the night
  // feeds fall away in between.
  //
  // Offered, never applied. The app picks the one for the age it knows and
  // puts it behind the reset button; what somebody has tuned by hand is left
  // alone until they ask, the same way the immunisation dates are offered as
  // a starting point rather than written into the diary.
  //
  // The hours are the common shape of published guidance rather than any one
  // source, and every table closes: sleeps plus awake stretches come to
  // twenty-four hours, with the total sleep inside the range usually given
  // for the age. Sources differ by a quarter of an hour either way, which is
  // about what a baby differs by from herself on two days running.
  var ROUTINE_SUGGESTIONS = [
    {
      // Five naps and two night feeds. The stretches are short enough that
      // the day is mostly sleep — about eighteen hours of it.
      fromDays: 0,
      label: "up to 6 weeks",
      slots: [
        { time: "21:00", until: "01:00", kind: "sleep" },
        { time: "01:00", kind: "feed" },
        { time: "01:30", until: "04:30", kind: "sleep" },
        { time: "04:30", kind: "feed" },
        { time: "05:00", until: "08:00", kind: "sleep" },
        { time: "08:00", kind: "feed" },
        { time: "08:45", until: "10:30", kind: "sleep" },
        { time: "10:30", kind: "feed" },
        { time: "11:15", until: "13:00", kind: "sleep" },
        { time: "13:00", kind: "feed" },
        { time: "13:45", until: "15:30", kind: "sleep" },
        { time: "15:30", kind: "feed" },
        { time: "16:15", until: "18:00", kind: "sleep" },
        { time: "18:00", kind: "feed" },
        { time: "18:45", until: "19:45", kind: "sleep" },
        { time: "19:45", kind: "feed" }
      ]
    },
    {
      // Four naps, two night feeds, seventeen hours of sleep. The table this
      // app shipped with before it knew about ages, and still the one it
      // falls back to when there is no date of birth to go on.
      fromDays: 42,
      label: "6 weeks to 4 months",
      slots: [
        { time: "21:00", until: "01:30", kind: "sleep" },
        { time: "01:30", kind: "feed" },
        { time: "02:00", until: "04:30", kind: "sleep" },
        { time: "04:30", kind: "feed" },
        { time: "05:00", until: "08:00", kind: "sleep" },
        { time: "08:00", kind: "feed" },
        { time: "09:00", until: "11:00", kind: "sleep" },
        { time: "11:00", kind: "feed" },
        { time: "12:00", until: "14:00", kind: "sleep" },
        { time: "14:00", kind: "feed" },
        { time: "15:00", until: "17:00", kind: "sleep" },
        { time: "17:00", kind: "feed" },
        { time: "18:00", until: "19:00", kind: "sleep" },
        { time: "20:00", kind: "feed" }
      ]
    },
    {
      // Three naps and a short one late on to reach bedtime — the bridge nap
      // the NHS pages describe. One night feed left, and about fifteen hours
      // of sleep in all.
      fromDays: 122,
      label: "4 to 7 months",
      slots: [
        { time: "20:45", until: "02:00", kind: "sleep" },
        { time: "02:00", kind: "feed" },
        { time: "02:30", until: "07:00", kind: "sleep" },
        { time: "07:00", kind: "feed" },
        { time: "08:45", until: "10:15", kind: "sleep" },
        { time: "10:15", kind: "feed" },
        { time: "12:00", until: "13:45", kind: "sleep" },
        { time: "13:45", kind: "feed" },
        { time: "15:30", until: "16:30", kind: "sleep" },
        { time: "16:30", kind: "feed" },
        { time: "18:15", until: "19:00", kind: "sleep" },
        { time: "19:00", kind: "feed" }
      ]
    },
    {
      // The bridge nap goes and the night runs unbroken. Two naps, meals
      // rather than only feeds, and a long stretch before bed.
      fromDays: 213,
      label: "7 to 11 months",
      slots: [
        { time: "19:30", until: "07:00", kind: "sleep" },
        { time: "07:00", kind: "feed" },
        { time: "09:30", until: "10:30", kind: "sleep" },
        { time: "10:30", kind: "feed" },
        { time: "12:00", kind: "feed" },
        { time: "13:30", until: "15:00", kind: "sleep" },
        { time: "15:00", kind: "feed" },
        { time: "17:30", kind: "feed" }
      ]
    },
    {
      // Still two naps, but the morning one is shrinking towards the day it
      // is dropped.
      fromDays: 335,
      label: "11 to 15 months",
      slots: [
        { time: "19:30", until: "07:00", kind: "sleep" },
        { time: "07:00", kind: "feed" },
        { time: "10:00", until: "10:45", kind: "sleep" },
        { time: "10:45", kind: "feed" },
        { time: "12:30", kind: "feed" },
        { time: "14:15", until: "15:30", kind: "sleep" },
        { time: "15:30", kind: "feed" },
        { time: "17:45", kind: "feed" }
      ]
    },
    {
      // One nap after lunch, and two long stretches either side of it.
      fromDays: 456,
      label: "15 months and up",
      slots: [
        { time: "20:00", until: "07:00", kind: "sleep" },
        { time: "07:00", kind: "feed" },
        { time: "11:30", kind: "feed" },
        { time: "12:30", until: "14:30", kind: "sleep" },
        { time: "14:30", kind: "feed" },
        { time: "17:30", kind: "feed" }
      ]
    }
  ];
  // Which table a phone with no date of birth gets. The one this app shipped
  // with, so nothing moves under anybody who has not told it an age.
  var ROUTINE_NO_AGE_BAND = 1;
  // A routine with more steps than this is not a routine any more, and the
  // screen that edits it stops being readable on a phone.
  var MAX_ROUTINE_SLOTS = 24;
  // What the household is working towards, first one first. Their own record
  // with their own timestamp, so changing the routine, the intervals or the
  // night on one phone never carries a stale copy of them over the other's;
  // and, once one phone has said so, set from that phone alone.
  var MAX_GOALS = 5;
  var GOALS_NAME_MAX = 30;
  var GOALS_EPOCH = "1970-01-01T00:00:00.000Z";
  var MAX_GOAL_TEXT = 80;
  var MAX_GOAL_TARGET = 120;
  var MAX_STEP_TEXT = 120;
  var MAX_PLAN_STEPS = 12;
  var GOAL_STATUSES = ["active", "paused", "done"];
  // Steps are shown and nudged in plan days that begin at this hour, so
  // 02:00 comes after 22:45 and not before 19:50.
  var PLAN_DAY_START_MIN = 6 * 60;
  // Written once a week by the diary chat into the synced repository; read
  // here, never written.
  var GOALS_PROGRESS_PATH = "goals-progress.json";
  // A plan the diary chat proposes, in the same shape as the goals. Offered
  // on the phone that sets the goals, and taken only when somebody there
  // says so; this phone never writes it.
  var GOALS_PLAN_PATH = "goals-plan.json";
  var GOALS_PLAN_KEY = "baby-tracker-goals-plan";
  var GOALS_PROGRESS_KEY = "baby-tracker-goals-progress";
  var PLAN_NUDGE_KEY = "baby-tracker-plan-nudge";
  var TONIGHT_OPEN_KEY = "baby-tracker-tonight-open";
  // Tonight's plan shows from this long before its first step.
  var TONIGHT_LEAD_MS = 60 * 60 * 1000;
  // Tonight's timed steps moved earlier or later by a few minutes, for the
  // plan day it was set on only. Synced, so both phones see the same times.
  var TONIGHT_SHIFT_KEY = "baby-tracker-tonight-shift";
  var MAX_TONIGHT_SHIFT = 180;
  var SUGGESTED_GOALS = ["Self-settling", "Longer night stretch", "Consistent bedtime", "Fewer night feeds"];
  // The two a new phone is offered to start from, first one first, each with
  // what success looks like and a plan already written. Only ever added when
  // somebody asks, and only to an empty list: goals already set are theirs.
  var STANDARD_GOALS = [
    { title: "Self-settling",
      target: "Into the cot drowsy but awake and falls asleep on her own; settled within 15 min, no 40-minute battles",
      plan: [
        { text: "Watch for tired signs (rubbing eyes, yawning) and don't let her get overtired" },
        { text: "20 minutes in a quiet, dimmed room before sleep" },
        { text: "Into the cot drowsy but awake; a dummy is fine" },
        { text: "Log how she went down (on her own = Self) and how long it took" }
      ] },
    { title: "Longer night stretch",
      target: "The longest stretch at night reliably 4 h or more",
      reviewDays: 21,
      plan: [
        { text: "Last daytime nap ends", at: "19:30" },
        { text: "A long breastfeed to start the bedtime routine, then swaddle and quiet", at: "19:50" },
        { text: "Top-up bottle, 60–90 ml", at: "20:20" },
        { text: "Down for the night, into the cot drowsy", at: "20:40" },
        { text: "Dream feed, 120–150 ml (22:30–23:00)", at: "23:00" },
        { text: "Woke under 3 h since a feed: 3–5 min of dummy, shushing, a hand on her chest; feed if crying builds for 10 min", at: "02:00" },
        { text: "Every 2–3 nights, stretch the shortest gap by 15 min (3 h → 3 h 15 → 3 h 30)" },
        { text: "At night keep it dark and quiet; change the nappy only if dirty; straight back to the cot after a feed" },
        { text: "By day, feed every 2.5–3 h; no daytime nap longer than 2 h" },
        { text: "Parents sleep in shifts: 21:00–02:00 and 02:00–07:00" }
      ] }
  ];
  // A gap this far past the planned wake window is worth colouring rather
  // than merely stating: past it a baby is not a little late for a nap, she
  // is overtired, which is the thing this whole screen exists to prevent.
  var ROUTINE_LATE_MS = 15 * 60 * 1000;
  // How far the awake stretch may pull a sleep away from the hour in the
  // table before the app stops quoting that hour. Inside it the routine's own
  // time is named, so the same clock times are heard day after day and a
  // household learns them; outside it the honest time is named instead,
  // because a table nobody can follow teaches nothing. Fixed rather than
  // configurable: it is the width of "near enough", not a preference.
  var ROUTINE_HOLD_MS = 30 * 60 * 1000;
  // How far from its planned hour something logged may be and still be taken
  // as that step of the routine rather than an extra. Wide enough for a nap
  // that started three quarters of an hour late, narrower than the gap
  // between one sleep in the suggested routine and the next.
  var ROUTINE_MATCH_MS = 90 * 60 * 1000;
  // How long a baby of each age is usually happy awake between daytime
  // sleeps, in minutes: the range, and the middle of it for when there is
  // nothing of her own to go on. The common shape of published guidance, the
  // same as the tables above. Used when the routine's own gap before the next
  // sleep is nowhere near it — a hand-made routine with a five-hour gap, or a
  // day that has gained a nap the table never had — so that the next sleep
  // is timed from when she actually woke, not from the table's next hour.
  var WAKE_WINDOWS = [
    { fromDays: 0, min: 35, max: 60, typical: 45, label: "under 4 weeks" },
    { fromDays: 28, min: 45, max: 75, typical: 60, label: "4 to 6 weeks" },
    { fromDays: 42, min: 60, max: 90, typical: 75, label: "6 to 12 weeks" },
    { fromDays: 84, min: 75, max: 120, typical: 90, label: "3 to 4 months" },
    { fromDays: 122, min: 105, max: 165, typical: 135, label: "4 to 7 months" },
    { fromDays: 213, min: 150, max: 225, typical: 180, label: "7 to 11 months" },
    { fromDays: 335, min: 180, max: 270, typical: 210, label: "11 to 15 months" },
    { fromDays: 456, min: 240, max: 360, typical: 300, label: "15 months and up" }
  ];
  // Her own usual awake stretch needs this many daytime ones in the last week
  // before it is trusted over the middle of the range for her age.
  var WAKE_OWN_MIN = 5;
  // Her usual nap length needs this many daytime naps in the last week, and
  // "at this time of day" means one that began within this much either side.
  var NAP_OWN_MIN = 3;
  var NAP_NEAR_MS = 90 * 60 * 1000;
  // With no naps of her own to measure, how little of a night's sleep has to
  // be left for one begun then to count as the morning's first nap.
  var NIGHT_TAIL_MS = 60 * 60 * 1000;
  // How much of the day the strip on the main screen shows: two steps just
  // gone and two still to come.
  //
  // It was four back and two on, and the weighting was deliberate — what is
  // coming is named twice over, by the banner above and the sleep card below,
  // while how the last hours went against the plan is said nowhere else. That
  // reasoning holds for the two rows nearest now. It does not stretch to the
  // fourth one back: at breakfast that row is a quarter past three, and the
  // history already has it. With half as many rows to spend, they are spent
  // either side of the minute the screen is being read in.
  var ROUTINE_STRIP_BACK = 2;
  var ROUTINE_STRIP_ON = 2;
  var META_STAMP_KEY = "baby-tracker-meta-updated";
  var SYNC_KEY = "baby-tracker-sync";
  var FEEDING_KEY = "baby-tracker-feeding";
  var PLANS_KEY = "baby-tracker-plans";
  // Which dates the carer actually worked — sparse, one entry per date,
  // merged the same last-write-wins, tombstoned way as the diary and the
  // shopping list. See the comment above normaliseRotaShift for why this is
  // not a recurring weekly pattern.
  var ROTA_SHIFTS_KEY = "baby-tracker-rota-shifts";
  var ROTA_PLAN_PATH = "rota-plan.json";
  var ROTA_PLAN_KEY = "baby-tracker-rota-plan";
  var ROTA_NAME_MAX = 30;
  var NAME_FONT_KEY = "baby-tracker-name-font";
  // Which language the handover screen is read in. A property of the handset
  // and the person holding it, not of the baby, so unlike the name and its
  // style this one never travels between phones.
  var LANG_KEY = "baby-tracker-lang";
  var SYNC_PATH = "baby-tracker-log.json";
  // Where a voice shortcut (Siri, run entirely on-device) drops one small
  // file per logged moment, named "<type>__<id>__<time>.json" — everything
  // sync needs to turn it into a real event lives in the filename, so
  // picking the queue up again never requires reading a file's contents.
  // Each filename is unique, so the shortcut can always create without
  // reading a sha first, and sync can always delete without a write race.
  var VOICE_QUEUE_DIR = "voice-queue";
  var VOICE_LOG_TYPES = { feed: true, diaper: true, sleep_start: true, sleep_end: true };
  // Dropped into the same queue, by the same helper Shortcut, but not an
  // entry: "cry" is the phone in the nursery saying it heard crying. It is
  // never turned into an event and never claimed by the first phone to see
  // it — every phone has to hear it — so it stays until it is old news.
  var VOICE_SIGNAL_TYPES = { cry: true };
  // The time segment is optional: a source that cannot reliably state a
  // timezone-correct instant (a voice automation with no equivalent of
  // Shortcuts' "Change Time Zone") can leave it out and get "whenever sync
  // next notices the file" instead — still correct to within the poll
  // interval, and never silently an hour out from a mismatched zone.
  //
  // The id accepts letters, digits and dashes — not just hex — so a
  // different automation platform's own idea of "something unique" (a
  // formatted date, a run count) can be used as-is instead of app.js
  // needing to know each source's shape. It deliberately stops short of
  // "anything": an id that reaches events some other way — pasted in as a
  // JSON backup, or pulled from another phone's copy of the log — passes
  // through normaliseImported first, which strips every character outside
  // this exact set (see the comment there). A voice id with a character
  // that sanitiser would strip survives its own first push fine, but comes
  // back stripped on the very next pull and reads as a second, new event —
  // so the two must agree on what "safe" means, not each invent their own.
  // Built from the type list itself rather than written out, so the two can
  // never drift apart. Spelling the types out also settles what used to be
  // ambiguous: a loose [a-z_]+ is greedy and underscores are letters to it,
  // so "sleep_start__abc__<time>.json" was read as the type
  // "sleep_start__abc" - unknown, therefore dropped and deleted unlogged.
  // Only an id of pure lowercase letters alongside a time segment hit it,
  // which the Siri recipe's numeric id never produces, but anything else
  // filling the queue could.
  var VOICE_NAME_RE = new RegExp("^(" +
    Object.keys(VOICE_LOG_TYPES).concat(Object.keys(VOICE_SIGNAL_TYPES)).join("|") +
    ")__([0-9A-Za-z-]{1,80})(?:__(\\d{8}T\\d{6}Z))?\\.json$");
  // What shape of entry this build can hold — not which release it is. Bumped
  // by one only when a field is added that an older copy has never heard of;
  // the diary in v83 was the last, and the releases either side of it leave
  // this alone.
  //
  // It is here to stop an out-of-date phone writing over a newer one's work.
  // normaliseImported rebuilds every entry field by field and drops whatever it
  // was not told about — deliberately, since that is what stops a hostile link
  // putting anything it likes into the log. The price is that a copy running
  // older code silently strips fields it has never heard of, and a push from
  // that copy writes the whole document back, stripped fields and all.
  //
  // So a copy that meets a document of a newer shape now reads nothing from it
  // and writes nothing to it, and says why. Half-reading it would put stripped
  // entries on this phone with their timestamps untouched, which no later
  // update could tell from the real thing.
  // 5: the live file may leave out entries that sit, at the same or a newer
  // version, in a month file of the archive. A copy that does not know about
  // the archive would take their absence for loss and push the whole past
  // back, so it is kept out by this number like any other newer shape.
  var DOC_FORMAT = 5;
  // Long enough to gather a burst of taps into one commit, short enough that
  // the other phone has it by the time anyone thinks to look.
  var SYNC_DEBOUNCE = 4000;
  var SYNC_POLL = 60000;
  // How long one request to GitHub may take before it is given up on. The
  // whole log going up or coming down gets longer: on a weak signal a log of
  // a few thousand entries is a good part of a megabyte.
  var SYNC_TIMEOUT = 25000;
  var SYNC_BIG_TIMEOUT = 90000;
  // A sync that failed for want of a connection — typically the first one
  // after the phone wakes, before its radio is back — is tried again this
  // many times, this far apart, rather than waiting out a minute's poll.
  var SYNC_RETRY_AFTER = 8000;
  var SYNC_RETRY_TIMES = 3;
  // With the screen off, every other tick instead of every one. The only
  // reason to poll in the dark at all is that the other phone may have logged
  // the wake-up this one is waiting to be nudged about, and a minute either
  // way makes no difference to a nudge whose minute is fixed by when the baby
  // woke rather than by when the news arrived.
  var SYNC_DARK_EVERY = 2;
  var SYNC_RETRIES = 3;
  // The settled past, one file per month, in a folder beside the live file.
  // An entry leaves the live file once it has gone unchanged for HOT_DAYS,
  // and a fold to move such entries out happens once any have gone unchanged
  // for HOT_DAYS + FOLD_SLACK_DAYS, so the live file holds a week to ten days.
  var ARCHIVE_DIR = "archive";
  var ARCHIVE_NAME_RE = /^events-(\d{4}-\d{2})\.json$/;
  var ARCHIVE_DB = "baby-tracker-archive";
  var ARCHIVE_STORE = "months";
  var HOT_DAYS = 7;
  var FOLD_SLACK_DAYS = 3;
  // One source of truth for the version on screen. It is read from this
  // script's own ?v= cache-busting query, so bumping the URL in index.html is
  // the only edit needed and the number shown can never disagree with the file
  // the browser actually loaded. Opened straight from disk there is no query,
  // which is what the fallback is for — a test keeps it level with the HTML.
  var APP_VERSION = (function () {
    var fallback = "147";
    var src = document.currentScript ? document.currentScript.src : "";
    var m = /[?&]v=([^&#]+)/.exec(src);
    return m ? decodeURIComponent(m[1]) : fallback;
  })();

  var MS_MIN = 60 * 1000;
  var VERSION_URL = "version.json";
  // Often enough that a phone left open all day learns about a release, rare
  // enough that returning to the app twenty times a night costs one request.
  var VERSION_CHECK_GAP = 15 * 60 * 1000;

  var MS_HOUR = 60 * MS_MIN;
  var MS_DAY = 24 * MS_HOUR;

  // The same clock time n calendar days on. Not n * MS_DAY: the day the
  // clocks go back is 25 hours long and the day they go forward 23, so a
  // midnight plus 24 hours lands at 23:00 the same day on one of them and at
  // 01:00 the day after next on the other.
  function daysOn(date, n) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n,
      date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
  }

  // How long a tombstone has to convince every device that an entry is gone.
  // Long enough that a phone left alone for weeks still learns about it,
  // short enough that the stored file does not carry deletions forever.
  // Must stay below MS_DAY: declared earlier it would quietly evaluate to NaN,
  // and every comparison against NaN is false, so nothing would ever expire.
  var TOMBSTONE_TTL = 30 * MS_DAY;

  // Gaps shorter than this come from an accidental double tap, not from a
  // real second event. Averaging them in drags the forecast hours off.
  var MIN_VALID_INTERVAL = 10 * MS_MIN;
  // The longest a baby is taken to have gone between feeds. Past a day the
  // likelier story is a feed nobody wrote down, not a fast.
  var FED_GAP_MAX = MS_DAY;
  // An "active" sleep longer than this is almost certainly a wake-up that
  // nobody remembered to log.
  var SUSPICIOUS_SLEEP = 12 * MS_HOUR;
  var UNDO_TIMEOUT = 7000;
  // The gap the wake+change+feed combo button backdates by. Fixed rather
  // than configurable: it stands in for "however long that usually takes",
  // not a schedule anyone is asked to tune.
  var WAKE_CHANGE_FEED_GAP = 5 * MS_MIN;
  // How long the combo button assumes the feed itself took, since nobody
  // is there to answer the usual "how long did it take?" chip mid-sequence.
  var WAKE_CHANGE_FEED_MIN = 15;
  var DEFAULT_EXPANDED_DAYS = 2;
  var FORECAST_SAMPLE = 5;

  // Predictions run off a plan the parent sets, not off whatever the last
  // few gaps happened to be. Stored in minutes.
  var DEFAULT_INTERVALS = { feed: 180, diaper: 180, sleep: 180 };
  var INTERVAL_CHOICES = [60, 90, 120, 150, 180, 210, 240, 300, 360, 480, 600, 720];
  var CHIP_CHOICES = [120, 180, 240, 360, 480];
  var KINDS = ["feed", "diaper", "sleep"];
  var KIND_META = {
    feed: { label: "Feed", icon: "🍼", logged: "Feed logged" },
    diaper: { label: "Nappy", icon: "🧷", logged: "Nappy logged" },
    sleep: { label: "Sleep", icon: "🌙", logged: "Sleep logged" }
  };
  // Optional detail on a nappy change. Absent means nobody recorded it.
  var NAPPY_TYPES = {
    wet:   { label: "Wee",       chip: "💧 Wee",  detail: "💧 Wee" },
    dirty: { label: "Poo",       chip: "💩 Poo",  detail: "💩 Poo" },
    both:  { label: "Wee & poo", chip: "Both",    detail: "💧💩 Wee & poo" },
    dry:   { label: "Dry",       chip: "Dry",     detail: "Dry" }
  };
  var NAPPY_ORDER = ["wet", "dirty", "both", "dry"];

  // How long a feed took, offered as one tap after the feed is already saved.
  // Denser at the short end because that is where feeds actually land; a
  // parent who needs 35 minutes exactly has the manual form. Absent means
  // nobody answered, the same as the nappy detail, and never means zero.
  var FEED_MINUTES = [5, 10, 15, 20, 25, 30, 45, 60];
  // Only until the log can suggest the parent's own figure instead.
  var FEED_MINUTES_DEFAULT = 20;
  // A bottle is measured, not timed. Nobody stands over one with a stopwatch
  // when the bottle itself says what went in, and minutes off a bottle say
  // nothing anyway — the same 90 ml takes five minutes or twenty depending on
  // the teat. Thirty-millilitre steps because that is an ounce, which is how
  // bottles are marked; anything else goes through the manual form.
  var FEED_ML = [30, 60, 90, 120, 150, 180];
  var FEED_ML_DEFAULT = 60;
  var MAX_FEED_ML = 1000;
  // Index 0 is "not recorded", so a share link that predates this column
  // reads as absent rather than as breast.
  var FEED_SOURCE_IDS = ["", "breast", "formula", "expressed"];
  // Which breast, on a breast feed: left, right, or both in the one feed.
  // Index 0 is "not recorded" for share links, as above.
  var FEED_SIDE_IDS = ["", "L", "R", "LR"];
  var FEED_SIDES = {
    L:  { short: "L",   label: "Left",  en: "left side",  ru: "левая грудь" },
    R:  { short: "R",   label: "Right", en: "right side", ru: "правая грудь" },
    LR: { short: "L+R", label: "Both",  en: "both sides", ru: "обе груди" }
  };
  var FEED_SIDE_ORDER = ["L", "R", "LR"];
  // What a tap on L or R records as the length, so one tap is a whole feed.
  // It is selected on the card and changed there with one more tap.
  var FEED_SIDE_DEFAULT_MIN = 10;

  // What is coming up. Kept in its own list rather than among the entries: the
  // log is a record of what happened, and teaching the forecast, the day
  // summaries, the history and every export to filter out the future would
  // touch far more than it is worth.
  var PLAN_TITLES = [
    "Midwife", "Health visitor", "GP", "Immunisations", "Weigh-in", "Scan", "Nursery"
  ];
  var MAX_PLAN_TITLE = 60;
  var MAX_PLAN_PLACE = 60;
  var MAX_PLAN_NOTE = 200;
  // A past appointment stops being useful long before it stops being true.
  var PLAN_PAST_SHOWN = 30 * MS_DAY;

  // The routine NHS schedule for a baby's first year, in weeks from birth.
  // Offered as a starting point to edit, never as a substitute for the letter
  // that actually arrives — the app says so on the button.
  var IMMUNISATION_WEEKS = [
    { weeks: 8,  label: "Immunisations — 8 weeks" },
    { weeks: 12, label: "Immunisations — 12 weeks" },
    { weeks: 16, label: "Immunisations — 16 weeks" },
    { weeks: 52, label: "Immunisations — 1 year" }
  ];

  // The ten fussy phases of the popular "leaps" chart, in weeks from birth:
  // the band a baby may be unsettled through, the week the storm is most
  // likely, the week the sun is most likely back out, and the week the chart
  // itself names the leap by.
  //
  // Read off the chart and kept to whole weeks, which is all the precision it
  // has — the bands are drawn by hand and the book says a few days either way.
  // A popular chart, not a clinical one, and the app says so wherever it shows
  // it. Counted from the day of birth; a baby who came early is a due date the
  // app does not hold, so the screen says to count from that instead.
  var LEAPS = [
    { week: 5,  from: 5,  to: 6,  storm: 5,  sun: 6  },
    { week: 8,  from: 8,  to: 10, storm: 8,  sun: 10 },
    { week: 12, from: 12, to: 13, storm: 12, sun: 13 },
    { week: 19, from: 15, to: 20, storm: 17, sun: 21 },
    { week: 26, from: 23, to: 29, storm: 26, sun: 31 },
    { week: 37, from: 35, to: 38, storm: 36, sun: 39 },
    { week: 46, from: 42, to: 47, storm: 44, sun: 48 },
    { week: 55, from: 51, to: 56, storm: 53, sun: 58 },
    { week: 64, from: 60, to: 65, storm: 61, sun: 66 },
    { week: 75, from: 71, to: 76, storm: 72, sun: 79 }
  ];

  // Not a leap, and the one band on the chart that explains itself: around
  // here a baby works out that somebody who walks away is still somewhere.
  // Worth more than the rest of the chart put together, because it answers
  // the question the fussiness actually raises.
  var LEAP_SETTLING = { from: 29, to: 31 };

  // Where the chart stops. Past it there is nothing drawn and nothing to say,
  // so the whole thing goes quiet rather than showing an empty grid.
  var LEAP_LAST_WEEK = 84;
  var LEAP_ROW_WEEKS = 7;
  var LEAP_ROWS = LEAP_LAST_WEEK / LEAP_ROW_WEEKS;

  // How long the main screen is allowed to talk about one band. The bands
  // cover 38 of the chart's 84 weeks, so a line that honoured every day of
  // them would be lit for half of the first eighteen months — which is
  // wallpaper, not a warning, and a standing excuse for every bad night.
  // A few days' notice, the opening stretch, a word as it closes, then quiet.
  // The 📅 screen keeps every band whole; this is only what the main screen is
  // allowed to interrupt with.
  var LEAP_NOTICE_DAYS = 3;
  var LEAP_OPENING_DAYS = 10;
  var LEAP_EASING_DAYS = 4;
  // Either side of the storm week, where the wording changes from "unsettled"
  // to "at its worst".
  var LEAP_PEAK_DAYS = 4;

  // How the app checks the chart against what it has actually seen. Seven days
  // against the seven before them: a baby's week has a shape — a carer some
  // days and not others, a different Sunday — and a week against a week
  // cancels most of it. Today is in neither, because it is not over and half a
  // day looks exactly like a bad one.
  var LEAP_SLEEP_DAYS = 7;
  // Both have to be cleared before a change is worth saying out loud: the
  // share so that a twenty-minute wobble in a long nap week is not news, the
  // floor so that a baby who naps briefly is not declared changed by six
  // minutes.
  var LEAP_SLEEP_MIN_SHIFT = 30 * MS_MIN;
  var LEAP_SLEEP_MIN_SHARE = 0.12;
  // Under this there is not enough logged to say anything. A week missing
  // three days is a week somebody forgot to log, and reading a drop out of
  // that would be inventing one.
  var LEAP_SLEEP_MIN_DAYS = 5;

  // Drawn rather than set in emoji: at seventeen pixels these have to read the
  // same on every phone, and an emoji cloud is a different picture on each.
  var LEAP_ICONS = {
    storm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M17.3 15.5H7.4a3.4 3.4 0 0 1-.3-6.8 5 5 0 0 1 9.5 1.2 2.9 2.9 0 0 1 .7 5.6Z"></path>' +
      '<path d="M8.8 18.2 7.9 21"></path><path d="M12.6 18.2 11.7 21"></path>' +
      '<path d="M16.4 18.2 15.5 21"></path></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="8.6" cy="7.4" r="3"></circle><path d="M8.6 1.6v1.4"></path>' +
      '<path d="M3.4 7.4H2"></path><path d="M4.9 3.7 3.9 2.7"></path>' +
      '<path d="M12.3 3.7l1-1"></path><path d="M4.9 11.1l-1 1"></path>' +
      '<path d="M17.3 20.4H7.9a3.3 3.3 0 0 1 .2-6.5 4.4 4.4 0 0 1 8.3 1.1 2.8 2.8 0 0 1 .9 5.4Z" ' +
      'fill="var(--bg)"></path></svg>',
    calm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M17.3 17.5H7.4a3.6 3.6 0 0 1-.3-7.2 5.2 5.2 0 0 1 9.8 1.3 3 3 0 0 1 .4 5.9Z"></path></svg>'
  };

  // How the baby is fed. A standing fact about the baby rather than something
  // to answer at every feed, so it lives in Settings — but the first thing any
  // adviser asks, which is why it is worth carrying at all.
  // `fallsBackTo` is what a new feed is stamped with unless the parent says
  // otherwise on the card. Mixed has no single answer, so it asks and stamps
  // nothing; "prefer not to say" switches the whole question off.
  var FEEDING_OPTIONS = [
    { id: "",          label: "Prefer not to say", summary: "",                                       fallsBackTo: "", asks: false },
    { id: "breast",    label: "Breastfed",         summary: "breastfed",                              fallsBackTo: "breast",    asks: true },
    { id: "formula",   label: "Formula fed",       summary: "formula fed",                            fallsBackTo: "formula",   asks: true },
    { id: "mixed",     label: "Mixed — both",      summary: "mixed feeding, breast and formula",      fallsBackTo: "",          asks: true },
    { id: "expressed", label: "Expressed milk",    summary: "expressed breast milk, from a bottle",   fallsBackTo: "expressed", asks: true }
  ];

  // What one feed was. Stamped when the feed is logged rather than read back
  // through the setting, so changing the regime later cannot rewrite what
  // already happened.
  var FEED_SOURCES = [
    { id: "breast",    label: "Breast",    detail: "🤱 Breast" },
    { id: "formula",   label: "Formula",   detail: "🍼 Formula" },
    { id: "expressed", label: "Expressed", detail: "🥛 Expressed" }
  ];

  // How the baby's name is set on the main screen. Only system typefaces: a
  // web font would mean an external request, which this app does not make.
  // `probe` names the faces worth having — an entry with none is always on
  // offer, because its stack ends in a generic every device can satisfy.
  var NAME_FONTS = [
    { id: "classic",   label: "Classic",   probe: [] },
    { id: "plain",     label: "Plain",     probe: [] },
    { id: "storybook", label: "Storybook", probe: [] },
    { id: "elegant",   label: "Elegant",   probe: ["Didot", "Bodoni 72", "Hoefler Text"] },
    { id: "script",    label: "Script",    probe: ["Snell Roundhand", "Apple Chancery", "Segoe Script"] },
    { id: "delicate",  label: "Delicate",  probe: ["Savoye LET", "Snell Roundhand"] },
    { id: "flourish",  label: "Flourish",  probe: ["Zapfino"] },
    { id: "hand",      label: "Handwritten", probe: ["Bradley Hand", "Noteworthy", "Segoe Script"] }
  ];
  var DEFAULT_NAME_FONT = "classic";

  // Handing the log to an assistant the parent already pays for, rather than
  // building one in. There is no key, no account and no bill attached to this
  // app, and nothing is sent until they have read the exact text and tapped a
  // service. Every tap copies the summary; `param` carries it in the URL on top
  // of that, for the services that read one and where it is short enough to
  // fit. That order matters — a link tapped on a phone often opens the
  // company's own app, which keeps the address and drops the question — and it
  // is why the preview box is not decorative: it is what is left when even the
  // clipboard is refused.
  var AI_TARGETS = [
    { id: "claude",     label: "Claude",     url: "https://claude.ai/new",            param: "q" },
    { id: "chatgpt",    label: "ChatGPT",    url: "https://chatgpt.com/",             param: "q" },
    { id: "perplexity", label: "Perplexity", url: "https://www.perplexity.ai/search", param: "q" }
  ];
  // Browsers carry far longer URLs than this; the limit that matters is the
  // receiving service quietly truncating one, which would hand the model half
  // a summary and tell nobody. This sits well under anything they are known to
  // baulk at, and a fortnight of entries still fits inside it.
  var AI_URL_LIMIT = 4000;
  var AI_KEY = "baby-tracker-ai";
  // What the helper could not place, for whoever looks after the app. Per
  // device, never synced, exported or shared.
  var HELPER_MISSES_KEY = "baby-tracker-helper-misses";
  var HELPER_MISSES_MAX = 50;
  // Whether this phone may hand speech to the browser's recogniser, and the
  // language it was last spoken in. Per device, never synced, exported or
  // shared: like Ask an AI, it is a way out of the phone, and that is each
  // phone's own decision.
  var HELPER_VOICE_KEY = "baby-tracker-helper-voice";
  var HELPER_HOLD_MS = 450;
  var HELPER_LISTEN_MAX = 30 * 1000;
  // When this phone last saved a JSON backup. Per device too: it is about
  // this phone's copy, and a backup made on another phone says nothing of it.
  var BACKUP_AT_KEY = "baby-tracker-backup-at";
  var BACKUP_NUDGE_AFTER = 30 * MS_DAY;
  // Every time the app has named — next sleep, wake-up, feed — kept so it can
  // be checked against what was logged. Per device, never synced, exported or
  // shared: it is the app marking its own homework, not part of the log.
  var GUESS_KEY = "baby-tracker-guesses";
  var GUESS_KEEP_MS = 60 * MS_DAY;
  var GUESS_MAX = 1500;
  var GUESS_SHOW_MS = 14 * MS_DAY;
  var GUESS_CLOSE_MS = 15 * MS_MIN;
  // A miss bigger than this is far likelier an entry never made than a guess
  // that bad, and one such entry would swamp a fortnight of honest figures.
  var GUESS_WILD_MS = 3 * MS_HOUR;
  var AI_DEFAULT_DAYS = 3;
  var AI_MAX_QUESTION = 500;
  var AI_MAX_FREEFORM = 8;
  // What counts as overnight, in local hours: from 19:00 to 05:00.
  var AI_NIGHT_FROM = 19;
  var AI_NIGHT_TO = 5;
  // Far enough ahead to plan a week around, near enough to stay relevant.
  var AI_PLAN_HORIZON = 28 * MS_DAY;
  var AI_MAX_PLANS = 6;
  // Three is enough to show the rhythm and where the night falls.
  var AI_EXPECTED_AHEAD = 3;
  var AI_FALLBACK_QUESTION = "What stands out in this, and is there anything I should keep an eye on?";
  // Openers worth a tap at 3am, when composing a question is the hard part.
  var AI_SUGGESTIONS = [
    "Is this normal for this age?",
    "Is the baby feeding enough?",
    "Why so many night wakings?",
    "What changed this week?"
  ];
  // The handover screen. Six hours covers a shift that has just started,
  // twelve covers the night somebody else had, and a full day is there for
  // the appointment where all of it gets asked about at once.
  var HANDOVER_HOURS = [6, 12, 24];
  // Labelled with the two-letter code rather than the language's own name:
  // "en" and "ru" are read the same by everybody, which is what the chip that
  // fixes an unreadable screen has to be. Shared by every screen that offers
  // the choice — handover today, the shopping list from v38.
  var LANG_CHOICES = [
    { id: "en", label: "en" },
    { id: "ru", label: "ru" }
  ];
  var HANDOVER_DEFAULT_HOURS = 12;
  // Whoever is taking over needs today and tomorrow, not the term ahead.
  var HANDOVER_PLAN_HORIZON = 2 * MS_DAY;
  var HANDOVER_MAX_PLANS = 3;
  var HANDOVER_SPREAD_WORTH_SAYING = 20 * MS_MIN;
  // Below this, "due" and "now" are the same word.
  var HANDOVER_DUE_NOW = 2 * MS_MIN;

  var SHOPPING_KEY = "baby-tracker-shopping";
  var MAX_SHOP_TITLE = 80;
  var MAX_SHOP_LINK = 500;
  // Long enough that a mis-tap is still undoable the same evening, short
  // enough that "bought" does not quietly turn into a second, permanent list.
  var SHOP_DONE_LINGER = 24 * MS_HOUR;
  // Everything in the app so far has been UK English and NHS numbers; this
  // assumes a UK Amazon the same way. There is no setting for it because
  // there is nowhere else in the app that would need one.
  var AMAZON_SEARCH = "https://www.amazon.co.uk/s?k=";
  // Where an item stands before it is bought. "new" is the default and is
  // never written explicitly by a human — tapping the pill only ever moves it
  // forward, wrapping back to "new" so a mis-tap is one more tap from undone.
  // Once ticked off (done), the status stops mattering and is not shown.
  var SHOP_STATUSES = ["new", "ordered", "arrived"];
  // A plain YYYY-MM-DD, same shape as a plan's date — no time of day, so
  // there is no timezone to get wrong. Only meaningful once ordered; set
  // it once, the app clears it if the status ever moves off "ordered", so
  // a later re-order can't inherit a stale date left over from a first one.
  var SHOP_ETA_RE = /^\d{4}-\d{2}-\d{2}$/;

  // ---------- the diary of how it felt ----------

  // The only subjective thing the app records. Everything else in it is a
  // fact somebody tapped — a feed happened, a bag came out of the freezer —
  // and none of that says whether the day was survivable. Two shapes of
  // record share one list: a dated entry, which carries a line of text and
  // up to three ratings, and a standing note, which is not about a day at
  // all but about a room or a bedtime routine and stays pinned where a sleep
  // or feeding consultant can be shown it.
  var JOURNAL_KEY = "baby-tracker-journal";
  var JOURNAL_KINDS = ["day", "note"];
  // Long enough for a description of a bedroom, which is the longest thing
  // anybody has a reason to put here.
  var MAX_JOURNAL_TEXT = 2000;
  var MAX_JOURNAL_TITLE = 60;
  // Who a day can be rated for. The baby is the obvious one; the other two
  // are the point of the exercise, because nothing else in this app has ever
  // asked how the parents are.
  var JOURNAL_WHO = ["baby", "mum", "dad"];
  // 1 is the hardest day and 5 the easiest, on one scale for all three —
  // three different scales could not be laid beside each other, and laying
  // them beside each other is the whole reason to keep them.
  var JOURNAL_FACES = ["\uD83D\uDE2D", "\uD83D\uDE23", "\uD83D\uDE10", "\uD83D\uDE42", "\uD83D\uDE04"];
  // Where a day stops being ordinary in either direction. Deliberately not
  // the midpoint: 3 is "it was a day", and counting it as either good or
  // hard would make both tallies meaningless.
  var JOURNAL_GOOD = 4;
  var JOURNAL_HARD = 2;
  var JOURNAL_TREND_DAYS = 14;
  var JOURNAL_TALLY_WINDOWS = [7, 14, 30];
  var JOURNAL_DEFAULT_WINDOW = 14;
  var JOURNAL_FEED_ROWS = 30;
  // How much of the diary rides in the AI summary. Capped rather than
  // complete: the summary has to stay short enough to paste, and the tallies
  // above it carry the shape of a month that five entries cannot.
  var JOURNAL_AI_ENTRIES = 5;
  var JOURNAL_AI_CHARS = 280;
  var JOURNAL_AI_NOTES = 3;
  var JOURNAL_AI_NOTE_CHARS = 500;

  // ---------- the freezer ----------

  // Not a list of bags but a ledger of movements, which is what lets the
  // chart answer "how much was in the freezer three weeks ago" without
  // storing a row per bag per day. Three kinds, and the third is the one
  // that makes the other two safe to get wrong: a stocktake states the
  // balance outright at that moment, so a miscounted week is corrected by
  // counting the freezer rather than by hunting for the entry that was
  // missed.
  var MILK_KEY = "baby-tracker-milk";
  var MILK_KINDS = ["in", "out", "set"];
  // A bag, not a bottle. The top of the range is generous on purpose: some
  // people freeze into 250 ml pots, and a cap that rejects what somebody
  // actually has in the freezer is a cap that teaches them to lie to it.
  var MAX_MILK_ML = 400;
  var MAX_MILK_BAGS = 99;
  // The sizes the bags themselves are sold in, so the usual case is one tap.
  var MILK_ML_CHOICES = [60, 80, 100, 120, 150, 180, 200, 250];
  var MILK_DEFAULT_ML = 120;
  // How many days back the two charts reach. Fourteen bars is the most that
  // still reads on a phone — the same limit the statistics screen found.
  var MILK_CHART_DAYS = 14;
  var MILK_CHART_WEEKS = 10;
  // Which windows the rate can be read over. Three days is this week's
  // appetite, seven is the settled figure, five is there because the honest
  // answer often sits between them.
  var MILK_RATE_WINDOWS = [3, 5, 7];
  var MILK_DEFAULT_WINDOW = 7;
  // How much of the log the page shows before it stops. Enough to check a
  // week's entries and correct one; the whole ledger is in the backup.
  var MILK_LOG_ROWS = 30;

  var ROTA_DEFAULT_HOURS = 6;
  // How far past the start the "until" dropdown reaches. A day's care, with
  // room for a late evening; a shift still running at the next morning is
  // not one this list needs to offer.
  var ROTA_MAX_HOURS = 16;
  var ROTA_DEFAULT_START = "12:00";
  // Half-hour steps, not one-minute — a native time input scrolls a minute
  // at a time, which is a lot of scrolling for a number that is never more
  // precise than "roughly half nine" in practice.
  var ROTA_TIME_OPTIONS = (function () {
    var out = [];
    for (var h = 0; h < 24; h++) {
      out.push(pad2(h) + ":00");
      out.push(pad2(h) + ":30");
    }
    return out;
  })();

  var NEXTUP_TIMEOUT = 20000;
  // Catching up on a whole sequence — woke, nappy, fed, asleep again —
  // happens in one sitting well after the fact, and needs a time rather than
  // a handful of round numbers to fix it against. Kept to today: the entry is
  // stamped onto the day it was originally logged on, and correcting
  // something onto a different day — spanning midnight — goes through the
  // manual form below, which has an actual date to set.
  // How long the button says what it just did. Long enough to be read by
  // somebody who tapped and looked away, short enough to be gone before the
  // next feed.
  var LOGGED_NOTE = 5000;
  // Two of the same thing this close together is more likely a second tap
  // than a second feed, so the card says so rather than deciding for anyone.
  var RAPID_WINDOW = 3 * 60 * 1000;
  // Only flag the gap between plan and reality once it is worth mentioning.
  var DRIFT_TOLERANCE = 0.25;

  // Measurements are ordinary events with a numeric value. They deliberately
  // stay out of KINDS: predicting "next weight in 3h" would be nonsense.
  var MEASURES = {
    weight: { label: "Weight", icon: "⚖️", unit: "g",  step: "10",  max: 30000, decimals: 0 },
    height: { label: "Length", icon: "📏", unit: "cm", step: "0.5", max: 150,   decimals: 1 },
    temp:   { label: "Temperature", icon: "🌡", unit: "°C", step: "0.1", max: 45, decimals: 1 },
    head:   { label: "Head circumference", icon: "🧢", unit: "cm", step: "0.1", max: 70, decimals: 1 },
    // Anything a clinic hands you a number for. The parent supplies the name
    // and the unit; the app records and shows it and interprets nothing.
    other:  { label: "Something else", icon: "🔬", unit: "", step: "any", max: 1000000, decimals: 2, freeform: true }
  };
  var MEASURE_ORDER = ["weight", "height", "head", "temp", "other"];
  var MAX_LABEL = 40;
  var MAX_UNIT = 12;
  var MAX_NOTE_TEXT = 200;
  // Two weighings closer together than this say nothing about a daily rate.
  var WEIGHT_RATE_MIN_GAP = 20 * 60 * 60 * 1000;

  // Mirrors the guidance already in the app, which follows NHS advice.
  var FEVER_UNDER_3M = 38;
  var FEVER_OVER_3M = 39;
  var LOW_TEMP = 36;
  var FEVER_BANNER_MAX_AGE = 6 * 60 * 60 * 1000;

  var TYPE_META = {
    feed: { label: "Feed", icon: "🍼" },
    diaper: { label: "Nappy", icon: "🧷" },
    sleep_start: { label: "Fell asleep", icon: "🌙" },
    sleep_end: { label: "Woke up", icon: "☀️" },
    weight: { label: "Weight", icon: "⚖️" },
    height: { label: "Length", icon: "📏" },
    temp: { label: "Temperature", icon: "🌡" },
    head: { label: "Head circumference", icon: "🧢" },
    other: { label: "Measurement", icon: "🔬" },
    // A rash, or anything else worth writing down that isn't a number and
    // isn't one of the three big buttons. The photo itself never lives in
    // the app — text is optional context, link is a pointer to wherever the
    // photo actually is (a shared album), never fetched or embedded.
    note: { label: "Note", icon: "📝" }
  };

  var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // ---------- storage ----------

  function loadEvents() {
    try {
      var raw = localStorage.getItem(EVENTS_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveEvents(list) {
    try {
      localStorage.setItem(EVENTS_KEY, JSON.stringify(list));
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save your data");
      return false;
    }
  }

  function loadName() {
    try {
      return localStorage.getItem(NAME_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function saveName(name) {
    try {
      localStorage.setItem(NAME_KEY, name);
      touchMeta();
      hideError();
      scheduleSync();
    } catch (e) {
      showError("Couldn't save the name");
    }
  }

  function loadIntervals() {
    var stored = null;
    try {
      var raw = localStorage.getItem(INTERVALS_KEY);
      stored = raw ? JSON.parse(raw) : null;
    } catch (e) {
      stored = null;
    }
    var out = {};
    KINDS.forEach(function (kind) {
      var value = stored ? Number(stored[kind]) : NaN;
      out[kind] = (value > 0 && value <= 24 * 60) ? Math.round(value) : DEFAULT_INTERVALS[kind];
    });
    return out;
  }

  function saveIntervals() {
    try {
      localStorage.setItem(INTERVALS_KEY, JSON.stringify(intervals));
      touchMeta();
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save your settings");
      return false;
    }
  }

  function loadDob() {
    try {
      return localStorage.getItem(DOB_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function loadPlans() {
    try {
      var raw = localStorage.getItem(PLANS_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      showError("Couldn't read your saved appointments");
      return [];
    }
  }

  function savePlans(list) {
    try {
      localStorage.setItem(PLANS_KEY, JSON.stringify(list));
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save — this browser's storage is full");
      return false;
    }
  }

  // No weekly template — tried first, and it did not survive contact with a
  // real rota: which day starts the week and what time it starts on both
  // move from one week to the next, so a recurring Mon/Tue/Wed pattern would
  // be wrong about as often as it was right. What is kept instead is a
  // sparse, date-keyed shift, one per date that actually has one — the same
  // shape IDEAS.md set aside for a leave-day exception, generalised to be
  // the only record there is. A date with nothing in it simply is not
  // worked; nothing here says why.
  // A date has one of three states: nothing recorded (no entry at all),
  // explicitly off, or working a number of hours. Off is its own record
  // rather than an absence, on purpose — "nobody has said anything about
  // Monday" and "Monday is off" read the same on a calendar unless one of
  // them is actually written down.
  function normaliseRotaShift(raw) {
    if (!raw || typeof raw !== "object") return null;
    var date = (typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)) ? raw.date : "";
    if (!date) return null;
    var updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString();
    var by = cleanText(raw.by || "", ROTA_NAME_MAX);
    var signed = function (shift) { if (by) shift.by = by; return shift; };
    if (raw.deleted) return signed({ id: date, date: date, deleted: true, updatedAt: updatedAt });
    if (raw.off) return signed({ id: date, date: date, off: true, updatedAt: updatedAt });
    var hours = Number(raw.hours);
    var validHours = (hours > 0 && hours <= 24) ? Math.round(hours * 2) / 2 : 0;
    if (!validHours) return null;
    var start = (typeof raw.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.start)) ? raw.start : "";
    return signed({ id: date, date: date, hours: validHours, start: start, updatedAt: updatedAt });
  }

  function loadRotaShifts() {
    try {
      var raw = localStorage.getItem(ROTA_SHIFTS_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveRotaShifts(list) {
    try {
      localStorage.setItem(ROTA_SHIFTS_KEY, JSON.stringify(list));
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save — this browser's storage is full");
      return false;
    }
  }

  function pruneRotaShiftTombstones() {
    var before = rotaShifts.length;
    rotaShifts = rotaShifts.filter(function (s) { return !tombstoneExpired(s); });
    return before - rotaShifts.length;
  }

  function mergeRotaShifts(remoteList) {
    var byId = {};
    rotaShifts.forEach(function (s) { byId[s.id] = s; });
    var changed = 0;
    (remoteList || []).forEach(function (raw) {
      var shift = normaliseRotaShift(raw);
      if (!shift || !shift.id) return;
      if (tombstoneExpired(shift)) return;
      var existing = byId[shift.id];
      if (!existing) {
        rotaShifts.push(shift);
        byId[shift.id] = shift;
        changed++;
      } else if (shift.updatedAt > updatedAtOf(existing)) {
        rotaShifts[rotaShifts.indexOf(existing)] = shift;
        byId[shift.id] = shift;
        changed++;
      }
    });
    return changed;
  }

  function rotaShiftFor(dateKey) {
    return rotaShifts.filter(function (s) { return s.date === dateKey && !s.deleted; })[0] || null;
  }

  function liveRotaShifts() {
    return rotaShifts.filter(function (s) { return !s.deleted; });
  }

  function remoteMissesOurRotaShifts(remoteList) {
    var remoteById = {};
    (remoteList || []).forEach(function (s) { if (s && s.date) remoteById[s.date] = s; });
    return rotaShifts.some(function (s) {
      var mirror = remoteById[s.date];
      return !mirror || updatedAtOf(s) > (mirror.updatedAt || "");
    });
  }

  // One entry per date, id and date the same string, so setting a date
  // twice replaces rather than duplicates, on this phone or any other.
  // One call for both working states: pass hours (and optionally a start
  // time) to record a shift, or { off: true } to record the day as off.
  function saveRotaDay(dateKey, fields) {
    setRotaDay(dateKey, fields);
    return saveRotaShifts(rotaShifts);
  }

  // The record itself, stamped and signed by this phone, without saving —
  // so a whole plan of days goes up as one save and one sync.
  function setRotaDay(dateKey, fields) {
    var existing = rotaShifts.filter(function (s) { return s.date === dateKey; })[0];
    var record = existing || { id: dateKey, date: dateKey };
    record.deleted = false;
    record.updatedAt = new Date().toISOString();
    var me = loadAuthor();
    if (me) record.by = me; else delete record.by;
    if (fields.off) {
      record.off = true;
      delete record.hours;
      delete record.start;
    } else {
      delete record.off;
      record.hours = fields.hours;
      record.start = fields.start || "";
    }
    if (!existing) rotaShifts.push(record);
    return record;
  }

  // Back to nothing recorded at all — not "off", which is itself a record.
  function clearRotaDay(dateKey) {
    var existing = rotaShifts.filter(function (s) { return s.date === dateKey; })[0];
    if (!existing) return true;
    existing.deleted = true;
    existing.updatedAt = new Date().toISOString();
    var me = loadAuthor();
    if (me) existing.by = me; else delete existing.by;
    return saveRotaShifts(rotaShifts);
  }

  function feedingOption(id) {
    for (var i = 0; i < FEEDING_OPTIONS.length; i++) {
      if (FEEDING_OPTIONS[i].id === id) return FEEDING_OPTIONS[i];
    }
    return null;
  }

  function loadFeeding() {
    var raw = localStorage.getItem(FEEDING_KEY) || "";
    return feedingOption(raw) ? raw : "";
  }

  function saveFeeding(value) {
    try {
      if (value) localStorage.setItem(FEEDING_KEY, value);
      else localStorage.removeItem(FEEDING_KEY);
      touchMeta();
      hideError();
      scheduleSync();
    } catch (e) {
      showError("Couldn't save how your baby is fed");
    }
  }

  function saveDob(value) {
    try {
      if (value) localStorage.setItem(DOB_KEY, value);
      else localStorage.removeItem(DOB_KEY);
      touchMeta();
      hideError();
      scheduleSync();
    } catch (e) {
      showError("Couldn't save the date of birth");
    }
  }

  function loadNightWindow() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(NIGHT_KEY) || "null"); } catch (e) { raw = null; }
    return sanitiseNightWindow(raw);
  }

  // An hour has to be a whole 0-23, and a window that starts and ends at the
  // same hour is not a window - either would divide the day into nothing.
  function sanitiseNightWindow(raw) {
    if (!raw) return { start: NIGHT_DEFAULT.start, end: NIGHT_DEFAULT.end };
    var s = Number(raw.start), e = Number(raw.end);
    if (!isFinite(s) || !isFinite(e)) return { start: NIGHT_DEFAULT.start, end: NIGHT_DEFAULT.end };
    s = Math.round(s); e = Math.round(e);
    if (s < 0 || s > 23 || e < 0 || e > 23 || s === e) {
      return { start: NIGHT_DEFAULT.start, end: NIGHT_DEFAULT.end };
    }
    return { start: s, end: e };
  }

  function saveNightWindow(next) {
    var clean = sanitiseNightWindow(next);
    try {
      localStorage.setItem(NIGHT_KEY, JSON.stringify(clean));
      nightWindow = clean;
      touchMeta();
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save when the night starts");
      return false;
    }
  }

  // How many hours the night runs for, wrapping past midnight.
  function nightLengthHours(win) {
    return (win.end - win.start + 24) % 24;
  }

  // ---------- the daily routine ----------

  function isClockTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));
  }

  // Minutes past midnight, which is the only form worth comparing two clock
  // times in. Times never carry a date here: a routine is the same every day.
  function clockMinutes(value) {
    var parts = String(value).split(":");
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }

  // A slot has to name a time and a kind; a sleep may also name when it is
  // meant to end. Anything else in the stored object is dropped rather than
  // carried, so a hand-edited or half-synced routine cannot smuggle fields
  // the rest of the app would then have to guard against.
  function sanitiseRoutineSlot(raw) {
    if (!raw) return null;
    var kind = raw.kind === "sleep" ? "sleep" : (raw.kind === "feed" ? "feed" : null);
    if (!kind || !isClockTime(raw.time)) return null;
    var slot = { time: String(raw.time), kind: kind };
    // An end time on a feed would mean nothing, and a sleep that ends the
    // minute it starts is a typo rather than a nap.
    if (kind === "sleep" && isClockTime(raw.until) && String(raw.until) !== slot.time) {
      slot.until = String(raw.until);
    }
    return slot;
  }

  function sanitiseRoutine(raw) {
    var slots = [];
    if (raw && Array.isArray(raw.slots)) {
      raw.slots.forEach(function (item) {
        var slot = sanitiseRoutineSlot(item);
        if (slot && slots.length < MAX_ROUTINE_SLOTS) slots.push(slot);
      });
    }
    // An empty routine would leave the screen with nothing to edit and the
    // main line with nothing to say, so fall back to the suggested one and
    // let the switch decide whether any of it is used.
    if (!slots.length) {
      slots = suggestedRoutine().slots.map(function (s) { return sanitiseRoutineSlot(s); });
    }
    slots.sort(function (a, b) { return clockMinutes(a.time) - clockMinutes(b.time); });
    // Goals used to live in here (137, 138). They have a record of their own
    // now, and a copy found in here is only ever read once, to move it.
    return { on: !!(raw && raw.on), slots: slots };
  }

  // A goal is a card: what it is called, what success looks like, when it
  // started and when it is looked at again, whether it is still being worked
  // on, and the steps of the plan. Every field but the title is optional, and
  // a goal written before 141 — a bare line of text — reads as a card with a
  // title and nothing else. Ids are left empty here when missing, so reading
  // the same thing twice always gives the same answer; the phone that next
  // saves them hands them out.
  function isDayKey(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) &&
      !isNaN(new Date(String(value) + "T12:00:00").getTime());
  }

  function cleanId(value) {
    return String(value == null ? "" : value).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  }

  function sanitisePlanStep(raw) {
    if (typeof raw === "string") raw = { text: raw };
    if (!raw || typeof raw !== "object") return null;
    var text = cleanText(raw.text, MAX_STEP_TEXT);
    if (!text) return null;
    var step = { id: cleanId(raw.id), text: text };
    if (isClockTime(raw.at)) step.at = raw.at;
    return step;
  }

  function sanitiseGoal(raw) {
    if (typeof raw === "string") raw = { title: raw };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var title = cleanText(raw.title, MAX_GOAL_TEXT);
    if (!title) return null;
    var goal = { id: cleanId(raw.id), title: title };
    var target = cleanText(raw.target, MAX_GOAL_TARGET);
    if (target) goal.target = target;
    if (isDayKey(raw.start)) goal.start = raw.start;
    if (isDayKey(raw.review)) goal.review = raw.review;
    goal.status = GOAL_STATUSES.indexOf(raw.status) !== -1 ? raw.status : "active";
    var plan = [];
    if (Array.isArray(raw.plan)) {
      raw.plan.forEach(function (item) {
        var step = sanitisePlanStep(item);
        if (step && plan.length < MAX_PLAN_STEPS) plan.push(step);
      });
    }
    goal.plan = plan;
    var at = new Date(String(raw.updatedAt || ""));
    if (!isNaN(at.getTime())) goal.updatedAt = at.toISOString();
    var by = cleanText(raw.by, GOALS_NAME_MAX);
    if (by) goal.by = by;
    return goal;
  }

  // Cards, in priority order, never two with the same title.
  function sanitiseGoals(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    raw.forEach(function (item) {
      var goal = sanitiseGoal(item);
      if (!goal || out.length >= MAX_GOALS) return;
      var dup = out.some(function (g) { return g.title.toLowerCase() === goal.title.toLowerCase(); });
      if (!dup) out.push(goal);
    });
    return out;
  }

  function goalTitles(items) {
    return items.map(function (g) { return g.title; });
  }

  // ---------- goals: the record ----------

  // { items, owner, by, updatedAt }. `owner` is the name of the phone that
  // sets them (Settings -> This phone), empty while either may; `by` is the
  // name of whichever phone made this version of them.
  function sanitiseGoalsRecord(raw) {
    var rec = { items: [], owner: "", by: "", updatedAt: GOALS_EPOCH };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return rec;
    rec.items = sanitiseGoals(raw.items);
    rec.owner = cleanText(raw.owner, GOALS_NAME_MAX);
    rec.by = cleanText(raw.by, GOALS_NAME_MAX);
    var at = new Date(String(raw.updatedAt || ""));
    if (!isNaN(at.getTime())) rec.updatedAt = at.toISOString();
    return rec;
  }

  function goalsRecordEmpty(rec) {
    return !rec.items.length && !rec.owner && rec.updatedAt === GOALS_EPOCH;
  }

  // A phone updated from 138 still has its goals inside the routine. They
  // come across stamped as old as can be, so any record a phone has made
  // since — the one that sets them, above all — wins over them.
  function loadGoals() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(GOALS_KEY) || "null"); } catch (e) { raw = null; }
    if (raw) return sanitiseGoalsRecord(raw);
    var old = null;
    try { old = JSON.parse(localStorage.getItem(ROUTINE_KEY) || "null"); } catch (e) { old = null; }
    return sanitiseGoalsRecord({ items: old && old.goals, updatedAt: GOALS_EPOCH });
  }

  function storeGoals(rec) {
    try {
      localStorage.setItem(GOALS_KEY, JSON.stringify(rec));
      goalsState = rec;
      return true;
    } catch (e) {
      showError("Couldn't save the goals");
      return false;
    }
  }

  function sameName(a, b) {
    return !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  }

  // A version is taken only if it is newer than ours and was made by the
  // phone that sets them (or nobody sets them). Older copies — a phone that
  // had not heard the latest yet — never win on time; and one that somehow
  // changed them without being the owner does not win at all.
  function goalsAcceptable(rec) {
    return !rec.owner || sameName(rec.by, rec.owner);
  }

  // Ours are newer than what is up there, or up there has none and we do.
  function goalsUnsent(remote) {
    if (goalsRecordEmpty(goalsState)) return false;
    var theirs = remote ? sanitiseGoalsRecord(remote) : null;
    return !theirs || goalsRecordEmpty(theirs) || goalsState.updatedAt > theirs.updatedAt;
  }

  // A phone still on 140 or before writes its goals back as bare lines. A
  // line whose title this phone already has a card for keeps that card's
  // plan and dates, so the plan is not lost to a phone that cannot show it.
  function keepCardsFor(rec, raw) {
    var lines = raw && Array.isArray(raw.items) ? raw.items : [];
    rec.items = rec.items.map(function (goal) {
      var bare = lines.some(function (item) {
        return typeof item === "string" && cleanText(item, MAX_GOAL_TEXT).toLowerCase() === goal.title.toLowerCase();
      });
      if (!bare) return goal;
      var mine = goalsState.items.filter(function (g) {
        return g.title.toLowerCase() === goal.title.toLowerCase();
      })[0];
      return mine || goal;
    });
    return rec;
  }

  function mergeGoals(raw, outright) {
    if (!raw) return false;
    var rec = keepCardsFor(sanitiseGoalsRecord(raw), raw);
    if (goalsRecordEmpty(rec)) return false;
    var take = outright
      ? true
      : rec.updatedAt > goalsState.updatedAt && goalsAcceptable(rec);
    if (!take || JSON.stringify(rec) === JSON.stringify(goalsState)) return false;
    return storeGoals(rec);
  }

  // Goals from a phone still on 138, found inside its routine: only ever
  // filling a phone that has none of its own yet.
  function adoptOldGoals(list) {
    if (!goalsRecordEmpty(goalsState)) return false;
    var items = sanitiseGoals(list);
    if (!items.length) return false;
    return storeGoals(sanitiseGoalsRecord({ items: items, updatedAt: GOALS_EPOCH }));
  }

  // What goes up with the routine for a phone still on 138, which reads the
  // goals from there. Read only: nothing here ever takes goals back from it.
  function routineForDoc() {
    if (!goalsState.items.length) return routine;
    return { on: routine.on, slots: routine.slots, goals: goalTitles(goalsState.items) };
  }

  function loadRoutine() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(ROUTINE_KEY) || "null"); } catch (e) { raw = null; }
    return sanitiseRoutine(raw);
  }

  function saveRoutine(next) {
    var clean = sanitiseRoutine(next);
    try {
      localStorage.setItem(ROUTINE_KEY, JSON.stringify(clean));
      routine = clean;
      touchMeta();
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save the routine");
      return false;
    }
  }

  function routineSleepSlots() {
    return routine.slots.filter(function (s) { return s.kind === "sleep"; });
  }

  // The suggested day for the age the app knows, or the one it shipped with
  // when it knows no age. The bands are walked rather than searched so that
  // a date of birth in the future — a pregnancy, a typo — lands on the
  // youngest table instead of nothing.
  function suggestedRoutine(now) {
    var days = ageDaysAt(now || new Date());
    if (days === null) return ROUTINE_SUGGESTIONS[ROUTINE_NO_AGE_BAND];
    var pick = ROUTINE_SUGGESTIONS[0];
    ROUTINE_SUGGESTIONS.forEach(function (band) {
      if (days >= band.fromDays) pick = band;
    });
    return pick;
  }

  // The awake stretch a table asks for before one particular sleep: the gap
  // back to whichever other sleep ends nearest before it.
  function gapBeforeSleepMins(slot, sleeps) {
    var startMins = clockMinutes(slot.time);
    var best = null;
    sleeps.forEach(function (other) {
      if (other === slot || !other.until) return;
      var gap = (startMins - clockMinutes(other.until) + 1440) % 1440;
      if (gap > 0 && (best === null || gap < best)) best = gap;
    });
    return best;
  }

  // The stretch a whole table asks for, as the middle one of its gaps. Not
  // the average: the short gaps for night feeds and the long one before bed
  // would drag that to a number the day never actually uses. Rounded to the
  // quarter hour, which is all the precision "about an hour and three
  // quarters" has, and the same rounding either side of a comparison so two
  // tables that agree are never reported as differing.
  function routineTypicalWindowMs(slots) {
    var sleeps = slots.filter(function (s) { return s.kind === "sleep"; });
    if (sleeps.length < 2) return null;
    var gaps = [];
    sleeps.forEach(function (slot) {
      var gap = gapBeforeSleepMins(slot, sleeps);
      if (gap !== null) gaps.push(gap);
    });
    if (!gaps.length) return null;
    gaps.sort(function (a, b) { return a - b; });
    var half = gaps.length / 2;
    var mid = gaps.length % 2 ? gaps[Math.floor(half)] : (gaps[half - 1] + gaps[half]) / 2;
    return Math.round(mid / 15) * 15 * MS_MIN;
  }

  // Which side of the household's own night a clock time falls on. Derived
  // rather than stored per slot, so moving the night under Settings moves
  // what counts as a nap with it instead of leaving the two disagreeing.
  function isNightClock(mins) {
    var start = nightWindow.start * 60, end = nightWindow.end * 60;
    return start < end ? (mins >= start && mins < end) : (mins >= start || mins < end);
  }

  function routineTargets() {
    var day = 0, night = 0;
    routineSleepSlots().forEach(function (s) {
      if (isNightClock(clockMinutes(s.time))) night++; else day++;
    });
    return { day: day, night: night };
  }

  // Every slot laid out on real dates across yesterday, today and tomorrow,
  // so the stretch that wraps past midnight has both of its ends present and
  // "the next one" never falls off the end of the day.
  function routineOccurrences(now) {
    var midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    var out = [];
    routine.slots.forEach(function (slot) {
      for (var d = -1; d <= 1; d++) {
        var at = daysOn(midnight, d);
        at.setMinutes(clockMinutes(slot.time));
        var item = { at: at, kind: slot.kind, slot: slot };
        if (slot.until) {
          var until = new Date(at);
          until.setMinutes(until.getMinutes() + ((clockMinutes(slot.until) - clockMinutes(slot.time) + 1440) % 1440));
          item.until = until;
        }
        out.push(item);
      }
    });
    out.sort(function (a, b) { return a.at - b.at; });
    return out;
  }

  function nextOccurrence(list, now, kind) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].at > now && (!kind || list[i].kind === kind)) return list[i];
    }
    return null;
  }

  function lastOccurrence(list, now, kind) {
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].at <= now && (!kind || list[i].kind === kind)) return list[i];
    }
    return null;
  }

  // How long the routine expects the baby to be awake before a given sleep:
  // from the end of the sleep before it to the start of this one. Taken from
  // the routine's own times rather than asked for as a separate setting,
  // because the two would only ever drift apart — and it is why the evening
  // stretch is allowed to run longer than the ones between daytime naps.
  function routineWakeWindowMs(occurrence) {
    if (!occurrence) return null;
    var sleeps = routineSleepSlots();
    if (sleeps.length < 2) return null;
    var gap = gapBeforeSleepMins(occurrence.slot, sleeps);
    return gap === null ? null : gap * MS_MIN;
  }

  function wakeWindowBand(now) {
    var days = ageDaysAt(now);
    if (days === null) return null;
    var pick = WAKE_WINDOWS[0];
    WAKE_WINDOWS.forEach(function (band) {
      if (days >= band.fromDays) pick = band;
    });
    return pick;
  }

  // The middle of this baby's own daytime awake stretches over the last
  // week: from a daytime wake-up to the next time she went down. Stretches
  // under twenty minutes are a resettle, over six hours a sleep nobody
  // logged; neither says anything about how long she lasts.
  function usualAwakeMs(analysis, now) {
    var since = +now - 7 * MS_DAY;
    var spans = [];
    analysis.awakeSessions.forEach(function (s) {
      if (s.startMs < since || s.endMs > +now) return;
      var at = new Date(s.startMs);
      if (isNightClock(at.getHours() * 60 + at.getMinutes())) return;
      var len = s.endMs - s.startMs;
      if (len >= 20 * MS_MIN && len <= 6 * MS_HOUR) spans.push(len);
    });
    if (spans.length < WAKE_OWN_MIN) return null;
    spans.sort(function (a, b) { return a - b; });
    var half = spans.length / 2;
    var mid = spans.length % 2 ? spans[Math.floor(half)] : (spans[half - 1] + spans[half]) / 2;
    return Math.round(mid / (5 * MS_MIN)) * 5 * MS_MIN;
  }

  // How long her night sleeps begun near this time of night have run over
  // the last week: the middle of them, to five minutes. At least three are
  // needed, or it is a guess dressed as a figure. Under ten minutes is a
  // stir, not a sleep; over half a day a wake-up nobody logged.
  function usualNightSleepMs(analysis, startedAt) {
    var since = +startedAt - 7 * MS_DAY;
    var clock = startedAt.getHours() * 60 + startedAt.getMinutes();
    var near = [];
    analysis.sessions.forEach(function (s) {
      if (s.startMs < since || s.endMs > +startedAt) return;
      var at = new Date(s.startMs);
      var mins = at.getHours() * 60 + at.getMinutes();
      if (!isNightClock(mins)) return;
      var len = s.endMs - s.startMs;
      if (len < 10 * MS_MIN || len > SUSPICIOUS_SLEEP) return;
      var apart = Math.abs(mins - clock);
      if (Math.min(apart, 1440 - apart) * MS_MIN <= NAP_NEAR_MS) near.push(len);
    });
    if (near.length < NAP_OWN_MIN) return null;
    near.sort(function (a, b) { return a - b; });
    var half = near.length / 2;
    var mid = near.length % 2 ? near[Math.floor(half)] : (near[half - 1] + near[half]) / 2;
    return Math.round(mid / (5 * MS_MIN)) * 5 * MS_MIN;
  }

  // How long her daytime naps usually run: the middle of last week's naps
  // that began near this time of day — an afternoon nap is often a shorter
  // one than the morning's — or of all last week's daytime naps when there
  // are too few of those. Under ten minutes is a doze in the pram, over four
  // hours a wake-up nobody logged; neither is a nap length.
  function usualNapMs(analysis, startedAt) {
    var since = +startedAt - 7 * MS_DAY;
    var clock = startedAt.getHours() * 60 + startedAt.getMinutes();
    var near = [], all = [];
    analysis.sessions.forEach(function (s) {
      if (s.startMs < since || s.endMs > +startedAt) return;
      var at = new Date(s.startMs);
      var mins = at.getHours() * 60 + at.getMinutes();
      if (isNightClock(mins)) return;
      var len = s.endMs - s.startMs;
      if (len < 10 * MS_MIN || len > 4 * MS_HOUR) return;
      all.push(len);
      var apart = Math.abs(mins - clock);
      if (Math.min(apart, 1440 - apart) * MS_MIN <= NAP_NEAR_MS) near.push(len);
    });
    var pick = near.length >= NAP_OWN_MIN ? near : all.length >= NAP_OWN_MIN ? all : null;
    if (!pick) return null;
    pick.sort(function (a, b) { return a - b; });
    var half = pick.length / 2;
    var mid = pick.length % 2 ? pick[Math.floor(half)] : (pick[half - 1] + pick[half]) / 2;
    return { ms: Math.round(mid / (5 * MS_MIN)) * 5 * MS_MIN, nearby: pick === near };
  }

  // How long she should be awake before the next sleep, and where that came
  // from. The routine's own gap when it is a sensible one for her age — it
  // is the household's plan, and the evening stretch before the night is
  // allowed to run half as long again. Otherwise her own usual stretch, kept
  // inside the range for her age, or the middle of that range. At night, and
  // with no age to go on, the routine is all there is.
  function wakeWindowFor(now, analysis, planMs, nextSleep, awakeSince) {
    var plan = planMs === null ? null : { ms: planMs, from: "routine" };
    var band = wakeWindowBand(now);
    if (!band || !awakeSince) return plan;
    var woke = awakeSince.getHours() * 60 + awakeSince.getMinutes();
    if (isNightClock(woke)) return plan;
    var bedtime = nextSleep && isNightClock(clockMinutes(nextSleep.slot.time));
    var max = (bedtime ? band.max * 1.5 : band.max) * MS_MIN;
    if (planMs !== null && planMs >= band.min * MS_MIN && planMs <= max) return plan;
    var own = usualAwakeMs(analysis, now);
    if (own !== null) {
      return { ms: Math.min(band.max * MS_MIN, Math.max(band.min * MS_MIN, own)), from: "baby" };
    }
    return { ms: band.typical * MS_MIN, from: "age", band: band };
  }

  // The words for where the awake stretch came from, for the lines that
  // name it.
  function wakeWindowWords(status) {
    var length = formatDuration(status.windowMs);
    if (status.windowFrom === "baby") return "her usual " + length + " awake";
    if (status.windowFrom === "age") return "the " + length + " awake usual at " + status.windowBand.label;
    return "the " + length + " this routine allows";
  }

  // The night that is either running now or, in the middle of the day, the
  // one that has just finished — the same window the Nights charts use.
  function currentNightRange(now) {
    var evening = new Date(now);
    evening.setHours(nightWindow.start, 0, 0, 0);
    if (now < evening) evening = daysOn(evening, -1);
    // Ended by the clock, not by counting hours from the start, so the night
    // the clocks change on still ends at the hour it was set to.
    var morning = daysOn(evening, nightWindow.end > nightWindow.start ? 0 : 1);
    morning.setHours(nightWindow.end, 0, 0, 0);
    return { from: +evening, to: +morning };
  }

  // What the day has actually managed against what the routine asks for.
  // Counted by when each sleep began: a nap belongs to the day it started on
  // and a night sleep to the night it started in, so the one that runs past
  // midnight is not counted twice or lost.
  function routineTally(analysis, now) {
    var targets = routineTargets();
    var night = currentNightRange(now);
    var dayFrom = new Date(now); dayFrom.setHours(0, 0, 0, 0);
    var starts = analysis.sessions.map(function (s) { return s.startMs; });
    if (analysis.active) starts.push(+new Date(analysis.active.time));
    var dayDone = 0, nightDone = 0;
    starts.forEach(function (startMs) {
      var at = new Date(startMs);
      if (isNightClock(at.getHours() * 60 + at.getMinutes())) {
        if (startMs >= night.from && startMs < night.to) nightDone++;
      } else if (startMs >= +dayFrom && startMs < +daysOn(dayFrom, 1)) {
        dayDone++;
      }
    });
    return { dayDone: dayDone, dayTarget: targets.day, nightDone: nightDone, nightTarget: targets.night };
  }

  // Everything the main line and the routine screen both need, worked out
  // once. The plan says when a sleep is meant to start; the awake stretch
  // says when this particular baby has had enough, measured from when she
  // actually woke. The prompt follows the awake stretch, because a nap the
  // plan wants at noon cannot be taken by a baby who woke at ten to.
  function routineStatus(now) {
    var analysis = analyzeSleep();
    var list = routineOccurrences(now);
    var sleeping = !!analysis.active;
    var nextSleep = nextOccurrence(list, now, "sleep");
    var nextFeed = nextOccurrence(list, now, "feed");
    var status = {
      on: routine.on,
      sleeping: sleeping,
      nextSleep: nextSleep,
      nextFeed: nextFeed,
      awakeSince: null,
      windowMs: null,
      dueAt: null,
      lateBy: 0,
      wakeDue: null,
      windowUpAt: null,
      tally: routineTally(analysis, now)
    };
    if (sleeping) {
      // Asleep in the day: the useful figure is when she is likely to wake,
      // which is how long her naps at this time of day usually run. The
      // table's wake-up hour would have a nap that began late cut to minutes.
      var startedAt = new Date(analysis.active.time);
      status.asleepSince = startedAt;
      var nap = usualNapMs(analysis, startedAt);
      var began = lastOccurrence(list, startedAt, "sleep");
      var inSlot = !!(began && began.until && began.until > startedAt);
      // Down with less of the night's sleep left than one of her naps: that
      // is the morning's first nap, not more of the night. Held to the night's
      // end, a baby who went down at 07:15 was due up at 07:30.
      var tail = inSlot && isNightClock(clockMinutes(began.slot.time)) &&
        began.until - startedAt < (nap ? nap.ms : NIGHT_TAIL_MS);
      var downAtNight = isNightClock(startedAt.getHours() * 60 + startedAt.getMinutes());
      // Down at night, and not for the morning's first nap: how long her own
      // sleeps begun at about this time of night have run lately. The table's
      // hour is a plan for the night as a whole; a baby who goes down at
      // 23:30 and usually wakes two hours later is not going to sleep to the
      // table's 03:30 because it says so, and the parent at 23:30 wants to
      // know how long they have.
      if (downAtNight && !tail) {
        var stretch = usualNightSleepMs(analysis, startedAt);
        if (stretch) {
          status.wakeDue = new Date(+startedAt + stretch);
          status.wakeFrom = "baby";
          status.napMs = stretch;
          status.napNight = true;
          return status;
        }
      }
      if (nap && (tail || !isNightClock(startedAt.getHours() * 60 + startedAt.getMinutes()))) {
        status.wakeDue = new Date(+startedAt + nap.ms);
        status.wakeFrom = "baby";
        status.napMs = nap.ms;
        status.napNearby = nap.nearby;
        return status;
      }
      if (tail) {
        // No naps of her own yet: as long as the routine's next one.
        var after = nextOccurrence(list, startedAt, "sleep");
        if (after && after.until && !isNightClock(clockMinutes(after.slot.time))) {
          status.wakeDue = new Date(+startedAt + (after.until - after.at));
          status.wakeFrom = "routine";
        }
        return status;
      }
      // Otherwise the sleep slot she was actually put down for. At night its
      // hour stands; a nap begun late in its slot runs the slot's length
      // rather than being woken a few minutes in. Night is judged by when
      // she went down as well as by when the slot begins: an evening slot of
      // 19:45 to 00:45, before a night that starts at 21:00, is the first of
      // the night's sleeps and not a nap, and a baby put down for it at 23:27
      // was told she would sleep the slot's whole five hours, until 04:27.
      if (inSlot) {
        status.wakeDue = began.until;
        status.wakeFrom = "routine";
        var length = began.until - began.at;
        if (!downAtNight && !isNightClock(clockMinutes(began.slot.time)) &&
            began.until - startedAt < length / 2) {
          status.wakeDue = new Date(+startedAt + length);
        }
      }
      return status;
    }
    status.windowMs = routineWakeWindowMs(nextSleep);
    status.planned = nextSleep ? nextSleep.at : null;
    if (analysis.awakeActive) {
      status.awakeSince = new Date(analysis.awakeActive.time);
      var fit = wakeWindowFor(now, analysis, status.windowMs, nextSleep, status.awakeSince);
      status.windowMs = fit ? fit.ms : null;
      status.windowFrom = fit ? fit.from : null;
      status.windowBand = fit ? fit.band : null;
      if (status.windowMs !== null) {
        status.dueAt = new Date(+status.awakeSince + status.windowMs);
        // Kept as it was before the table is allowed to pull it about. The
        // hour on the screen may be rounded to the routine; the minute this
        // baby has actually been awake her stretch may not.
        status.windowUpAt = status.dueAt;
      }
    }
    // Near enough to the table, the table wins: naming the same hour every
    // day is how a routine is learned, and a quarter of an hour either way is
    // not a difference a baby notices. Far from it, the stretch awake wins —
    // a nap the table wants at noon cannot be taken by a baby who woke at ten
    // to, and quoting noon anyway would only teach that the app is wrong.
    if (status.dueAt && status.planned) {
      status.driftMs = status.dueAt - status.planned;
      status.anchored = Math.abs(status.driftMs) <= ROUTINE_HOLD_MS;
      // Due long before the table's next sleep, this is not that sleep come
      // early but one the table does not have — a nap after a short one, a
      // day that started at five. The table's sleep is still ahead of it.
      status.extra = status.driftMs < -ROUTINE_MATCH_MS;
      if (status.anchored) status.dueAt = status.planned;
      // Off the table, the way back onto it is the wake-up the plan had in
      // mind for this sleep — worth naming, since it is a single decision
      // that puts the rest of the day straight.
      else if (!status.extra && nextSleep && nextSleep.until) status.recoverBy = nextSleep.until;
    }
    // With no wake-up logged there is no stretch to measure, so the plan is
    // all there is to go on.
    if (!status.dueAt && nextSleep) {
      status.dueAt = nextSleep.at;
      status.anchored = true;
    }
    if (status.dueAt) status.lateBy = Math.max(0, now - status.dueAt);
    return status;
  }

  // What the day actually did against what the routine asked of it. Each
  // logged sleep and feed is claimed by the step it lands nearest, so a nap
  // three quarters of an hour late still reads as that nap rather than as an
  // extra one alongside a step nobody kept.
  function routineDay(now) {
    var analysis = analyzeSleep();
    var sessions = analysis.sessions.slice();
    if (analysis.active) {
      sessions.push({ startMs: +new Date(analysis.active.time), endMs: null });
    }
    var feeds = eventsOfKind("feed").map(function (e) { return +new Date(e.time); });
    var rows = routineOccurrences(now).filter(function (o) {
      return Math.abs(o.at - now) <= 12 * MS_HOUR;
    }).map(function (o) {
      return { at: o.at, until: o.until, kind: o.kind, slot: o.slot, doneAt: null, sleptMs: null };
    });

    function claim(times, kind, onClaim) {
      times.forEach(function (t) {
        var best = null;
        rows.forEach(function (row) {
          if (row.kind !== kind || row.doneAt) return;
          var off = Math.abs(row.at - t);
          if (off <= ROUTINE_MATCH_MS && (!best || off < Math.abs(best.at - t))) best = row;
        });
        if (best) onClaim(best, t);
      });
    }

    claim(sessions.map(function (s) { return s.startMs; }), "sleep", function (row, t) {
      row.doneAt = new Date(t);
      sessions.forEach(function (s) {
        if (s.startMs === t && s.endMs) row.sleptMs = s.endMs - s.startMs;
      });
    });
    claim(feeds, "feed", function (row, t) { row.doneAt = new Date(t); });
    return rows;
  }

  function loadPhotoAlbum() {
    try {
      return localStorage.getItem(PHOTO_ALBUM_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function savePhotoAlbum(value) {
    var typed = cleanText(value, MAX_SHOP_LINK);
    var link = safeLink(typed);
    if (typed && !link) {
      showError("A link has to start with http:// or https://");
      return false;
    }
    try {
      if (link) localStorage.setItem(PHOTO_ALBUM_KEY, link);
      else localStorage.removeItem(PHOTO_ALBUM_KEY);
      touchMeta();
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save the photo album link");
      return false;
    }
  }

  // Midnight local on the day of birth, or null when it is not set.
  function dobDate() {
    var raw = loadDob();
    if (!raw) return null;
    var parts = raw.split("-");
    if (parts.length !== 3) return null;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? null : d;
  }

  function ageDaysAt(time) {
    var dob = dobDate();
    if (!dob) return null;
    var at = new Date(time);
    var midnight = new Date(at.getFullYear(), at.getMonth(), at.getDate());
    // Rounded, not floored. Both ends are local midnights, so the gap is a
    // whole number of days give or take the hour the clocks moved — and
    // floored, the spring's short day cost the baby a day of age from March
    // until the clocks went back in October.
    return Math.round((midnight - dob) / MS_DAY);
  }

  function formatAge(days) {
    if (days === null || days < 0) return "";
    if (days < 14) return "day " + days;
    var weeks = Math.floor(days / 7);
    var rest = days % 7;
    if (weeks < 9) {
      return weeks + (weeks === 1 ? " week" : " weeks") + (rest ? " " + rest + (rest === 1 ? " day" : " days") : "");
    }
    var months = Math.floor(days / 30.44);
    return months + (months === 1 ? " month" : " months");
  }

  // The same age in as few characters as it can be said in, for the top line
  // — which now carries the name and the date as well. "5W 6D", not "5 weeks
  // 6 days". Everywhere else in the app the long form stays: this is the only
  // place where the room ran out.
  function formatAgeShort(days) {
    if (days === null || days < 0) return "";
    if (days < 14) return "day " + days;
    var weeks = Math.floor(days / 7);
    var rest = days % 7;
    if (weeks < 9) return weeks + "w" + (rest ? " " + rest + "d" : "");
    return Math.floor(days / 30.44) + "m";
  }

  // Name, date of birth and intervals travel together and change rarely, so a
  // single timestamp for the group decides which side wins.
  function metaStamp() {
    try {
      return localStorage.getItem(META_STAMP_KEY) || "1970-01-01T00:00:00.000Z";
    } catch (e) {
      return "1970-01-01T00:00:00.000Z";
    }
  }

  function setMetaStamp(iso) {
    try {
      localStorage.setItem(META_STAMP_KEY, iso);
    } catch (e) { /* nothing worth reporting */ }
  }

  function touchMeta() {
    try {
      localStorage.setItem(META_STAMP_KEY, new Date().toISOString());
    } catch (e) { /* the write that mattered has already reported failure */ }
  }

  // Deliberately not carried by sync, backup or a share link: whether this
  // phone is willing to send anything outwards is that phone's own business,
  // and it should never arrive switched on from somewhere else.
  function loadAiPrefs() {
    try {
      var raw = localStorage.getItem(AI_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object") {
        return { on: false, name: false, journal: false };
      }
      return { on: parsed.on === true, name: parsed.name === true,
        journal: parsed.journal === true };
    } catch (e) {
      return { on: false, name: false, journal: false };
    }
  }

  function saveAiPrefs(prefs) {
    try {
      localStorage.setItem(AI_KEY, JSON.stringify({ on: !!prefs.on, name: !!prefs.name,
        journal: !!prefs.journal }));
    } catch (e) {
      showError("Couldn't save that setting");
    }
  }

  function loadSyncConfig() {
    try {
      var raw = localStorage.getItem(SYNC_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || !parsed.repo || !parsed.token) return null;
      return { repo: String(parsed.repo), token: String(parsed.token), sha: parsed.sha || null };
    } catch (e) {
      return null;
    }
  }

  function saveSyncConfig(config) {
    try {
      if (config) localStorage.setItem(SYNC_KEY, JSON.stringify(config));
      else localStorage.removeItem(SYNC_KEY);
      return true;
    } catch (e) {
      showError("Couldn't save the sync settings");
      return false;
    }
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  var events = loadEvents();
  var prunedOnLoad = 0;

  // Two phones both writing means the log has to merge cleanly in any order.
  // Every record carries when it last changed, and deleting marks a record
  // rather than dropping it — a dropped row is indistinguishable from one the
  // other device has not seen yet, and would come back to life on the next
  // import.
  function touch(event) {
    event.updatedAt = new Date().toISOString();
    return event;
  }

  function isDeleted(event) {
    return !!(event && event.deleted);
  }

  // A tombstone only has to say "this id is gone". Keeping the reading, the
  // nappy detail or the one-off gap alongside it would store the contents of
  // something the parent deliberately deleted, and sync it to the repository
  // on top of that.
  function stripToTombstone(event) {
    var carried = { nappy: event.nappy, value: event.value, nextMin: event.nextMin,
      label: event.label, unit: event.unit, fedMin: event.fedMin, fedMl: event.fedMl,
      fedWith: event.fedWith, text: event.text, link: event.link, settle: event.settle,
      side: event.side, how: event.how, marks: event.marks };
    delete event.nappy;
    delete event.value;
    delete event.nextMin;
    delete event.label;
    delete event.unit;
    delete event.fedMin;
    delete event.fedMl;
    delete event.fedWith;
    delete event.text;
    delete event.link;
    delete event.settle;
    delete event.side;
    delete event.how;
    delete event.marks;
    event.deleted = true;
    return carried;
  }

  function restoreFromTombstone(event, carried) {
    delete event.deleted;
    if (carried.nappy !== undefined) event.nappy = carried.nappy;
    if (carried.value !== undefined) event.value = carried.value;
    if (carried.nextMin !== undefined) event.nextMin = carried.nextMin;
    if (carried.label !== undefined) event.label = carried.label;
    if (carried.unit !== undefined) event.unit = carried.unit;
    if (carried.fedMin !== undefined) event.fedMin = carried.fedMin;
    if (carried.fedMl !== undefined) event.fedMl = carried.fedMl;
    if (carried.fedWith !== undefined) event.fedWith = carried.fedWith;
    if (carried.text !== undefined) event.text = carried.text;
    if (carried.link !== undefined) event.link = carried.link;
    if (carried.settle !== undefined) event.settle = carried.settle;
    if (carried.side !== undefined) event.side = carried.side;
    if (carried.how !== undefined) event.how = carried.how;
    if (carried.marks !== undefined) event.marks = carried.marks;
  }

  function tombstoneExpired(event) {
    return isDeleted(event) && (Date.now() - new Date(updatedAtOf(event)) > TOMBSTONE_TTL);
  }

  // Every device applies the same rule to the same timestamps, so they all
  // drop the same tombstones and nobody pushes them back at anyone.
  function pruneTombstones() {
    var before = events.length;
    events = events.filter(function (e) { return !tombstoneExpired(e); });
    return before - events.length;
  }

  function updatedAtOf(event) {
    // Records written before this existed fall back to their own timestamp.
    return event.updatedAt || event.time;
  }

  // Everything the app shows works from this; only sync and backup see the
  // tombstones.
  function liveEvents() {
    return events.filter(function (e) { return !isDeleted(e); });
  }

  function pruneOnStartup() {
    prunedOnLoad = pruneTombstones();
    if (prunedOnLoad) saveEvents(events);
    if (prunePlanTombstones()) savePlans(plans);
    var shopRetired = retireBoughtShopping();
    var shopPruned = pruneShopTombstones();
    if (shopRetired || shopPruned) saveShopping(shopping);
    if (pruneMilkTombstones()) saveMilk(milk);
    if (pruneJournalTombstones()) saveJournal(journal);
    if (pruneRotaShiftTombstones()) saveRotaShifts(rotaShifts);
  }
  var intervals = loadIntervals();
  var nightWindow = loadNightWindow();
  var routine = loadRoutine();
  var goalsState = loadGoals();

  // ---------- dom ----------

  var el = {
    topDate: document.getElementById("topDate"),
    babyName: document.getElementById("babyName"),
    errorBanner: document.getElementById("errorBanner"),
    errorText: document.getElementById("errorText"),
    errorClose: document.getElementById("errorClose"),
    sleepBanner: document.getElementById("sleepBanner"),
    sleepDuration: document.getElementById("sleepDuration"),
    sleepWarning: document.getElementById("sleepWarning"),
    tempBanner: document.getElementById("tempBanner"),
    tempBannerLine: document.getElementById("tempBannerLine"),
    tempBannerAdvice: document.getElementById("tempBannerAdvice"),
    measureToggle: document.getElementById("measureToggle"),
    measureToggleText: document.getElementById("measureToggleText"),
    measurePanel: document.getElementById("measurePanel"),
    measureCards: document.getElementById("measureCards"),
    manualValueField: document.getElementById("manualValueField"),
    manualValueLabel: document.getElementById("manualValueLabel"),
    manualValue: document.getElementById("manualValue"),
    manualValueEcho: document.getElementById("manualValueEcho"),
    manualLabelField: document.getElementById("manualLabelField"),
    manualMeasureLabel: document.getElementById("manualMeasureLabel"),
    manualLabelSuggest: document.getElementById("manualLabelSuggest"),
    manualUnitField: document.getElementById("manualUnitField"),
    manualMeasureUnit: document.getElementById("manualMeasureUnit"),
    manualNoteTextField: document.getElementById("manualNoteTextField"),
    manualNoteText: document.getElementById("manualNoteText"),
    manualLinkField: document.getElementById("manualLinkField"),
    manualSettleField: document.getElementById("manualSettleField"),
    manualGoDown: document.getElementById("manualGoDown"),
    goDownBlock: document.getElementById("goDownBlock"),
    goDownChips: document.getElementById("goDownChips"),
    goDownSettle: document.getElementById("goDownSettle"),
    manualLink: document.getElementById("manualLink"),
    addNoteBtn: document.getElementById("addNoteBtn"),
    photoAlbum: document.getElementById("photoAlbum"),
    babyDob: document.getElementById("babyDob"),
    babyFeeding: document.getElementById("babyFeeding"),
    babyDobEcho: document.getElementById("babyDobEcho"),
    btnFeed: document.getElementById("btnFeed"),
    btnDiaper: document.getElementById("btnDiaper"),
    btnSleep: document.getElementById("btnSleep"),
    btnWakeChangeFeed: document.getElementById("btnWakeChangeFeed"),
    feedNote: document.getElementById("feedNote"),
    diaperNote: document.getElementById("diaperNote"),
    sleepNote: document.getElementById("sleepNote"),
    nextUpUndo: document.getElementById("nextUpUndo"),
    nextUpRepeat: document.getElementById("nextUpRepeat"),
    sleepLabel: document.getElementById("sleepLabel"),
    forecastList: document.getElementById("forecastList"),
    nextUp: document.getElementById("nextUp"),
    nextUpTitle: document.getElementById("nextUpTitle"),
    nextUpFed: document.getElementById("nextUpFed"),
    nextUpLine: document.getElementById("nextUpLine"),
    nextUpChips: document.getElementById("nextUpChips"),
    nextUpForecastBlock: document.getElementById("nextUpForecastBlock"),
    timeScroll: document.getElementById("timeScroll"),
    timeScrollNow: document.getElementById("timeScrollNow"),
    sourceBlock: document.getElementById("sourceBlock"),
    sourceChips: document.getElementById("sourceChips"),
    feedBlock: document.getElementById("feedBlock"),
    feedChips: document.getElementById("feedChips"),
    feedSublabel: document.getElementById("feedSublabel"),
    nappyBlock: document.getElementById("nappyBlock"),
    nappyChips: document.getElementById("nappyChips"),
    manualSourceField: document.getElementById("manualSourceField"),
    manualSideField: document.getElementById("manualSideField"),
    manualSide: document.getElementById("manualSide"),
    actions: document.getElementById("actions"),
    feedSplit: document.getElementById("feedSplit"),
    btnFeedL: document.getElementById("btnFeedL"),
    btnFeedR: document.getElementById("btnFeedR"),
    btnFeedBottle: document.getElementById("btnFeedBottle"),
    feedNoteL: document.getElementById("feedNoteL"),
    feedNoteR: document.getElementById("feedNoteR"),
    feedNoteBottle: document.getElementById("feedNoteBottle"),
    feedBadgeL: document.getElementById("feedBadgeL"),
    feedBadgeR: document.getElementById("feedBadgeR"),
    sideBlock: document.getElementById("sideBlock"),
    sideChips: document.getElementById("sideChips"),
    manualSource: document.getElementById("manualSource"),
    manualFedField: document.getElementById("manualFedField"),
    manualFed: document.getElementById("manualFed"),
    manualFedLabel: document.getElementById("manualFedLabel"),
    manualNappyField: document.getElementById("manualNappyField"),
    manualNappy: document.getElementById("manualNappy"),
    nextUpClose: document.getElementById("nextUpClose"),
    logToggle: document.getElementById("logToggle"),
    logToggleText: document.getElementById("logToggleText"),
    logList: document.getElementById("logList"),
    manualToggle: document.getElementById("manualToggle"),
    manualToggleText: document.getElementById("manualToggleText"),
    manualPanel: document.getElementById("manualPanel"),
    manualTitle: document.getElementById("manualTitle"),
    manualType: document.getElementById("manualType"),
    manualDateTime: document.getElementById("manualDateTime"),
    manualError: document.getElementById("manualError"),
    manualSubmit: document.getElementById("manualSubmit"),
    manualCancel: document.getElementById("manualCancel"),
    screenInfo: document.getElementById("screenInfo"),
    syncStatus: document.getElementById("syncStatus"),
    syncRepo: document.getElementById("syncRepo"),
    syncToken: document.getElementById("syncToken"),
    syncConnect: document.getElementById("syncConnect"),
    syncNow: document.getElementById("syncNow"),
    syncDisconnect: document.getElementById("syncDisconnect"),
    infoOpenBtn: document.getElementById("infoOpen"),
    infoBack: document.getElementById("infoBack"),
    moreOpen: document.getElementById("moreOpen"),
    moreMenu: document.getElementById("moreMenu"),
    moreBackdrop: document.getElementById("moreBackdrop"),
    gettingStarted: document.getElementById("gettingStarted"),
    gsMore: document.getElementById("gsMore"),
    sharedIn: document.getElementById("sharedIn"),
    sharedLine: document.getElementById("sharedLine"),
    sharedMerge: document.getElementById("sharedMerge"),
    sharedDiscard: document.getElementById("sharedDiscard"),
    shareRange: document.getElementById("shareRange"),
    shareCreate: document.getElementById("shareCreate"),
    inviteCreate: document.getElementById("inviteCreate"),
    sharedTip: document.getElementById("sharedTip"),
    sharedCopy: document.getElementById("sharedCopy"),
    pasteBox: document.getElementById("pasteBox"),
    pasteMerge: document.getElementById("pasteMerge"),
    shareSend: document.getElementById("shareSend"),
    shareStatus: document.getElementById("shareStatus"),
    shareBox: document.getElementById("shareBox"),
    screenMain: document.getElementById("screenMain"),
    screenSettings: document.getElementById("screenSettings"),
    screenAi: document.getElementById("screenAi"),
    screenPlan: document.getElementById("screenPlan"),
    screenHandover: document.getElementById("screenHandover"),
    handoverOpenBtn: document.getElementById("handoverOpen"),
    handoverBack: document.getElementById("handoverBack"),
    handoverTitle: document.getElementById("handoverTitle"),
    handoverWindowLabel: document.getElementById("handoverWindowLabel"),
    handoverLangLabel: document.getElementById("handoverLangLabel"),
    handoverLangs: document.getElementById("handoverLangs"),
    handoverFooter: document.getElementById("handoverFooter"),
    screenShop: document.getElementById("screenShop"),
    shopOpenBtn: document.getElementById("shopOpen"),
    shopBack: document.getElementById("shopBack"),
    shopTitle: document.getElementById("shopTitle"),
    shopLangLabel: document.getElementById("shopLangLabel"),
    shopLangs: document.getElementById("shopLangs"),
    shopWhatLabel: document.getElementById("shopWhatLabel"),
    shopWhat: document.getElementById("shopWhat"),
    shopLinkLabel: document.getElementById("shopLinkLabel"),
    shopLink: document.getElementById("shopLink"),
    shopBadge: document.getElementById("shopBadge"),
    shopMenuCount: document.getElementById("shopMenuCount"),
    shopSubmit: document.getElementById("shopSubmit"),
    shopCancel: document.getElementById("shopCancel"),
    shopList: document.getElementById("shopList"),
    shopQuiet: document.getElementById("shopQuiet"),
    shopAmazonNote: document.getElementById("shopAmazonNote"),
    screenMilk: document.getElementById("screenMilk"),
    milkOpenBtn: document.getElementById("milkOpen"),
    milkBack: document.getElementById("milkBack"),
    milkTitle: document.getElementById("milkTitle"),
    milkNowBags: document.getElementById("milkNowBags"),
    milkNowMl: document.getElementById("milkNowMl"),
    milkAvg: document.getElementById("milkAvg"),
    milkWarn: document.getElementById("milkWarn"),
    milkWindowLabel: document.getElementById("milkWindowLabel"),
    milkWindows: document.getElementById("milkWindows"),
    milkRate: document.getElementById("milkRate"),
    milkMlLabel: document.getElementById("milkMlLabel"),
    milkMl: document.getElementById("milkMl"),
    milkMlChips: document.getElementById("milkMlChips"),
    milkBagsLabel: document.getElementById("milkBagsLabel"),
    milkBags: document.getElementById("milkBags"),
    milkAdd: document.getElementById("milkAdd"),
    milkUse: document.getElementById("milkUse"),
    milkSet: document.getElementById("milkSet"),
    milkCharts: document.getElementById("milkCharts"),
    milkDailyTitle: document.getElementById("milkDailyTitle"),
    milkDailyChart: document.getElementById("milkDailyChart"),
    milkWeeklyTitle: document.getElementById("milkWeeklyTitle"),
    milkWeeklyChart: document.getElementById("milkWeeklyChart"),
    milkLogTitle: document.getElementById("milkLogTitle"),
    milkLog: document.getElementById("milkLog"),
    milkEmpty: document.getElementById("milkEmpty"),
    milkHelp1: document.getElementById("milkHelp1"),
    milkHelp2: document.getElementById("milkHelp2"),
    screenNoise: document.getElementById("screenNoise"),
    noiseOpenBtn: document.getElementById("noiseOpen"),
    noiseBack: document.getElementById("noiseBack"),
    noisePlayer: document.getElementById("noisePlayer"),
    noisePlay: document.getElementById("noisePlay"),
    noisePlayIcon: document.getElementById("noisePlayIcon"),
    noisePlayLabel: document.getElementById("noisePlayLabel"),
    noisePlayNote: document.getElementById("noisePlayNote"),
    noiseSounds: document.getElementById("noiseSounds"),
    noiseLevels: document.getElementById("noiseLevels"),
    noiseLevelLabel: document.getElementById("noiseLevelLabel"),
    noiseMusicVolume: document.getElementById("noiseMusicVolume"),
    musicList: document.getElementById("musicList"),
    musicAdd: document.getElementById("musicAdd"),
    musicFile: document.getElementById("musicFile"),
    musicError: document.getElementById("musicError"),
    noiseTimers: document.getElementById("noiseTimers"),
    noisePrev: document.getElementById("noisePrev"),
    noiseNext: document.getElementById("noiseNext"),
    remindOn: document.getElementById("remindOn"),
    cryOn: document.getElementById("cryOn"),
    cryState: document.getElementById("cryState"),
    cryBanner: document.getElementById("cryBanner"),
    cryLine: document.getElementById("cryLine"),
    crySub: document.getElementById("crySub"),
    remindLeads: document.getElementById("remindLeads"),
    remindLeadLabel: document.getElementById("remindLeadLabel"),
    remindState: document.getElementById("remindState"),
    remindStart: document.getElementById("remindStart"),
    noiseAwake: document.getElementById("noiseAwake"),
    noiseAwakeCount: document.getElementById("noiseAwakeCount"),
    noiseAwakeVerdict: document.getElementById("noiseAwakeVerdict"),
    noiseAwakeWhy: document.getElementById("noiseAwakeWhy"),
    noiseFab: document.getElementById("noiseFab"),
    noiseFabIcon: document.getElementById("noiseFabIcon"),
    noiseFabLeft: document.getElementById("noiseFabLeft"),
    screenJournal: document.getElementById("screenJournal"),
    journalOpenBtn: document.getElementById("journalOpen"),
    dnPrev: document.getElementById("dnPrev"),
    dnNext: document.getElementById("dnNext"),
    dnDay: document.getElementById("dnDay"),
    dnList: document.getElementById("dnList"),
    dnText: document.getElementById("dnText"),
    dnSave: document.getElementById("dnSave"),
    dnCancel: document.getElementById("dnCancel"),
    dnWho: document.getElementById("dnWho"),
    dnSync: document.getElementById("dnSync"),
    calendarOpen: document.getElementById("calendarOpen"),
    authorName: document.getElementById("authorName"),
    calendarUrl: document.getElementById("calendarUrl"),
    journalBack: document.getElementById("journalBack"),
    journalTitle: document.getElementById("journalTitle"),
    journalTodayTitle: document.getElementById("journalTodayTitle"),
    journalDateLabel: document.getElementById("journalDateLabel"),
    journalDate: document.getElementById("journalDate"),
    journalLabelBaby: document.getElementById("journalLabelBaby"),
    journalRowBaby: document.getElementById("journalRowBaby"),
    journalLabelMum: document.getElementById("journalLabelMum"),
    journalRowMum: document.getElementById("journalRowMum"),
    journalLabelDad: document.getElementById("journalLabelDad"),
    journalRowDad: document.getElementById("journalRowDad"),
    journalTextLabel: document.getElementById("journalTextLabel"),
    journalText: document.getElementById("journalText"),
    journalTextHint: document.getElementById("journalTextHint"),
    journalSave: document.getElementById("journalSave"),
    journalCancel: document.getElementById("journalCancel"),
    journalTrendTitle: document.getElementById("journalTrendTitle"),
    journalTrend: document.getElementById("journalTrend"),
    journalTrendEmpty: document.getElementById("journalTrendEmpty"),
    journalTallyLabel: document.getElementById("journalTallyLabel"),
    journalWindows: document.getElementById("journalWindows"),
    journalFeedTitle: document.getElementById("journalFeedTitle"),
    journalFeedOrder: document.getElementById("journalFeedOrder"),
    journalFeed: document.getElementById("journalFeed"),
    journalFeedEmpty: document.getElementById("journalFeedEmpty"),
    journalNotesTitle: document.getElementById("journalNotesTitle"),
    journalNotesHint: document.getElementById("journalNotesHint"),
    journalNoteAdd: document.getElementById("journalNoteAdd"),
    journalNoteForm: document.getElementById("journalNoteForm"),
    journalNoteTitleLabel: document.getElementById("journalNoteTitleLabel"),
    journalNoteTitle: document.getElementById("journalNoteTitle"),
    journalNoteTextLabel: document.getElementById("journalNoteTextLabel"),
    journalNoteText: document.getElementById("journalNoteText"),
    journalNoteSave: document.getElementById("journalNoteSave"),
    journalNoteCancel: document.getElementById("journalNoteCancel"),
    journalNotes: document.getElementById("journalNotes"),
    journalNotesEmpty: document.getElementById("journalNotesEmpty"),
    journalPrivacy: document.getElementById("journalPrivacy"),
    handoverWho: document.getElementById("handoverWho"),
    handoverWhen: document.getElementById("handoverWhen"),
    handoverHours: document.getElementById("handoverHours"),
    handoverStrip: document.getElementById("handoverStrip"),
    handoverEmpty: document.getElementById("handoverEmpty"),
    handoverLines: document.getElementById("handoverLines"),
    planOpenBtn: document.getElementById("planOpen"),
    planBack: document.getElementById("planBack"),
    planSoon: document.getElementById("planSoon"),
    planSoonBtn: document.getElementById("planSoonBtn"),
    planSoonText: document.getElementById("planSoonText"),
    planAddToggle: document.getElementById("planAddToggle"),
    planAddToggleText: document.getElementById("planAddToggleText"),
    planForm: document.getElementById("planForm"),
    planChips: document.getElementById("planChips"),
    planTitle: document.getElementById("planTitle"),
    planDate: document.getElementById("planDate"),
    planTime: document.getElementById("planTime"),
    planPlace: document.getElementById("planPlace"),
    planNote: document.getElementById("planNote"),
    planError: document.getElementById("planError"),
    planSubmit: document.getElementById("planSubmit"),
    planCancel: document.getElementById("planCancel"),
    planList: document.getElementById("planList"),
    planJabs: document.getElementById("planJabs"),
    leapBanner: document.getElementById("leapBanner"),
    leapIcon: document.getElementById("leapIcon"),
    leapLine: document.getElementById("leapLine"),
    leapSub: document.getElementById("leapSub"),
    leapPanel: document.getElementById("leapPanel"),
    leapNoDob: document.getElementById("leapNoDob"),
    leapUnset: document.getElementById("leapUnset"),
    leapPast: document.getElementById("leapPast"),
    leapChart: document.getElementById("leapChart"),
    leapSay: document.getElementById("leapSay"),
    leapLegend: document.getElementById("leapLegend"),
    leapOpenBtn: document.getElementById("leapOpen"),
    leapBack: document.getElementById("leapBack"),
    screenLeaps: document.getElementById("screenLeaps"),
    screenRoutine: document.getElementById("screenRoutine"),
    routineOpenBtn: document.getElementById("routineOpen"),
    routineBack: document.getElementById("routineBack"),
    routineEnabled: document.getElementById("routineEnabled"),
    goalOwner: document.getElementById("goalOwner"),
    goalClaim: document.getElementById("goalClaim"),
    goalList: document.getElementById("goalList"),
    goalEmpty: document.getElementById("goalEmpty"),
    goalAddRow: document.getElementById("goalAddRow"),
    goalText: document.getElementById("goalText"),
    goalAdd: document.getElementById("goalAdd"),
    goalSuggest: document.getElementById("goalSuggest"),
    goalStarter: document.getElementById("goalStarter"),
    goalStarterAdd: document.getElementById("goalStarterAdd"),
    screenGoals: document.getElementById("screenGoals"),
    goalsOpenBtn: document.getElementById("goalsOpen"),
    goalsBack: document.getElementById("goalsBack"),
    planNudgeOn: document.getElementById("planNudgeOn"),
    planNudgeState: document.getElementById("planNudgeState"),
    tonightPlan: document.getElementById("tonightPlan"),
    goalPlanBanner: document.getElementById("goalPlanBanner"),
    goalPlanOffer: document.getElementById("goalPlanOffer"),
    goalPlanWhen: document.getElementById("goalPlanWhen"),
    goalPlanList: document.getElementById("goalPlanList"),
    goalPlanNote: document.getElementById("goalPlanNote"),
    goalPlanApply: document.getElementById("goalPlanApply"),
    goalPlanIgnore: document.getElementById("goalPlanIgnore"),
    tonightPlanGoal: document.getElementById("tonightPlanGoal"),
    tonightPlanList: document.getElementById("tonightPlanList"),
    tonightPlanToggle: document.getElementById("tonightPlanToggle"),
    tonightPlanArrow: document.getElementById("tonightPlanArrow"),
    tonightPlanBody: document.getElementById("tonightPlanBody"),
    tonightPlanGoals: document.getElementById("tonightPlanGoals"),
    tonightShiftBar: document.getElementById("tonightShiftBar"),
    tonightShiftState: document.getElementById("tonightShiftState"),
    tonightShiftReset: document.getElementById("tonightShiftReset"),
    routineProgress: document.getElementById("routineProgress"),
    routineSlots: document.getElementById("routineSlots"),
    routineAddSleep: document.getElementById("routineAddSleep"),
    routineAddFeed: document.getElementById("routineAddFeed"),
    routineReset: document.getElementById("routineReset"),
    routineWindow: document.getElementById("routineWindow"),
    routineNow: document.getElementById("routineNow"),
    routineStrip: document.getElementById("routineStrip"),
    routineStripNote: document.getElementById("routineStripNote"),
    routineStripList: document.getElementById("routineStripList"),
    routineStripMore: document.getElementById("routineStripMore"),
    routineStripToggle: document.getElementById("routineStripToggle"),
    routineStripBody: document.getElementById("routineStripBody"),
    routineIcon: document.getElementById("routineIcon"),
    routineLine: document.getElementById("routineLine"),
    routineSub: document.getElementById("routineSub"),
    routineTally: document.getElementById("routineTally"),
    screenRota: document.getElementById("screenRota"),
    rotaOpenBtn: document.getElementById("rotaOpen"),
    rotaBack: document.getElementById("rotaBack"),
    rotaBanner: document.getElementById("rotaBanner"),
    rotaBannerBtn: document.getElementById("rotaBannerBtn"),
    rotaBannerText: document.getElementById("rotaBannerText"),
    rotaWeekPrev: document.getElementById("rotaWeekPrev"),
    rotaWeekNext: document.getElementById("rotaWeekNext"),
    rotaWeekRange: document.getElementById("rotaWeekRange"),
    rotaWeekTotal: document.getElementById("rotaWeekTotal"),
    rotaWeekDays: document.getElementById("rotaWeekDays"),
    rotaPlanOffer: document.getElementById("rotaPlanOffer"),
    rotaPlanWhen: document.getElementById("rotaPlanWhen"),
    rotaPlanNote: document.getElementById("rotaPlanNote"),
    rotaPlanList: document.getElementById("rotaPlanList"),
    rotaPlanApply: document.getElementById("rotaPlanApply"),
    rotaPlanIgnore: document.getElementById("rotaPlanIgnore"),
    screenHelper: document.getElementById("screenHelper"),
    helperOpen: document.getElementById("helperOpen"),
    helperTopOpen: document.getElementById("helperTopOpen"),
    helperMissesState: document.getElementById("helperMissesState"),
    helperMissesCopy: document.getElementById("helperMissesCopy"),
    helperMissesClear: document.getElementById("helperMissesClear"),
    helperBack: document.getElementById("helperBack"),
    helperLog: document.getElementById("helperLog"),
    helperChips: document.getElementById("helperChips"),
    helperForm: document.getElementById("helperForm"),
    helperInput: document.getElementById("helperInput"),
    helperMic: document.getElementById("helperMic"),
    helperVoice: document.getElementById("helperVoice"),
    helperVoiceState: document.getElementById("helperVoiceState"),
    helperRu: document.getElementById("helperRu"),
    helperVoiceOn: document.getElementById("helperVoiceOn"),
    helperVoiceHint: document.getElementById("helperVoiceHint"),
    aiRow: document.getElementById("aiRow"),
    aiOpen: document.getElementById("aiOpen"),
    aiBack: document.getElementById("aiBack"),
    aiQuestion: document.getElementById("aiQuestion"),
    aiChips: document.getElementById("aiChips"),
    aiRange: document.getElementById("aiRange"),
    aiPreview: document.getElementById("aiPreview"),
    aiSize: document.getElementById("aiSize"),
    aiTargets: document.getElementById("aiTargets"),
    aiCopy: document.getElementById("aiCopy"),
    aiShare: document.getElementById("aiShare"),
    aiShareHint: document.getElementById("aiShareHint"),
    aiEnabled: document.getElementById("aiEnabled"),
    aiUseName: document.getElementById("aiUseName"),
    aiUseJournal: document.getElementById("aiUseJournal"),
    settingsOpenBtn: document.getElementById("settingsOpen"),
    settingsBack: document.getElementById("settingsBack"),
    babyNameDisplay: document.getElementById("babyNameDisplay"),
    nameFonts: document.getElementById("nameFonts"),
    nameFontsToggle: document.getElementById("nameFontsToggle"),
    nameFontsPanel: document.getElementById("nameFontsPanel"),
    nameFontsCurrent: document.getElementById("nameFontsCurrent"),
    exportCsv: document.getElementById("exportCsv"),
    exportMd: document.getElementById("exportMd"),
    exportJson: document.getElementById("exportJson"),
    importBtn: document.getElementById("importBtn"),
    importFile: document.getElementById("importFile"),
    appVersion: document.getElementById("appVersion"),
    updateBanner: document.getElementById("updateBanner"),
    updateVersion: document.getElementById("updateVersion"),
    updateReload: document.getElementById("updateReload"),
    updateDismiss: document.getElementById("updateDismiss"),
    settingsVersion: document.getElementById("settingsVersion"),
    settingsZone: document.getElementById("settingsZone"),
    clockZone: document.getElementById("clockZone"),
    clockHint: document.getElementById("clockHint"),
    clockBanner: document.getElementById("clockBanner"),
    clockBannerBtn: document.getElementById("clockBannerBtn"),
    clockBannerText: document.getElementById("clockBannerText"),
    toast: document.getElementById("toast"),
    toastText: document.getElementById("toastText"),
    toastAction: document.getElementById("toastAction"),
    screenStats: document.getElementById("screenStats"),
    statsOpenBtn: document.getElementById("statsOpen"),
    statsBack: document.getElementById("statsBack"),
    statsPeriodChips: document.getElementById("statsPeriodChips"),
    statsEmpty: document.getElementById("statsEmpty"),
    statsCharts: document.getElementById("statsCharts"),
    statsFeedChart: document.getElementById("statsFeedChart"),
    statsFeedSummary: document.getElementById("statsFeedSummary"),
    splitsSection: document.getElementById("splitsSection"),
    splitsToggle: document.getElementById("splitsToggle"),
    guessSection: document.getElementById("guessSection"),
    patternSection: document.getElementById("patternSection"),
    patternToggle: document.getElementById("patternToggle"),
    patternBody: document.getElementById("patternBody"),
    patternChart: document.getElementById("patternChart"),
    patternSummary: document.getElementById("patternSummary"),
    patternDay: document.getElementById("patternDay"),
    guessTiles: document.getElementById("guessTiles"),
    splitsBody: document.getElementById("splitsBody"),
    splitsRangeChips: document.getElementById("splitsRangeChips"),
    splitsPartChips: document.getElementById("splitsPartChips"),
    splitsTiles: document.getElementById("splitsTiles"),
    splitsList: document.getElementById("splitsList"),
    splitsCharts: document.getElementById("splitsCharts"),
    splitsDayChart: document.getElementById("splitsDayChart"),
    splitsAgeChart: document.getElementById("splitsAgeChart"),
    splitsAgeNote: document.getElementById("splitsAgeNote"),
    splitsWeeks: document.getElementById("splitsWeeks"),
    statsDiaperChart: document.getElementById("statsDiaperChart"),
    statsDiaperSummary: document.getElementById("statsDiaperSummary"),
    statsSleepChart: document.getElementById("statsSleepChart"),
    fixUps: document.getElementById("fixUps"),
    fixUpList: document.getElementById("fixUpList"),
    fixUpMore: document.getElementById("fixUpMore"),
    statsNights: document.getElementById("statsNights"),
    statsNightWindow: document.getElementById("statsNightWindow"),
    statsLongestChart: document.getElementById("statsLongestChart"),
    statsLongestSummary: document.getElementById("statsLongestSummary"),
    statsWakingsChart: document.getElementById("statsWakingsChart"),
    statsWakingsSummary: document.getElementById("statsWakingsSummary"),
    nightStart: document.getElementById("nightStart"),
    nightEnd: document.getElementById("nightEnd"),
    statsMeasures: document.getElementById("statsMeasures"),
    statsMeasureCharts: document.getElementById("statsMeasureCharts"),
    statsSleepSummary: document.getElementById("statsSleepSummary"),
    statsAwakeChart: document.getElementById("statsAwakeChart"),
    statsAwakeSummary: document.getElementById("statsAwakeSummary")
  };

  var logOpen = false;
  var manualOpen = false;
  var measureOpen = false;
  var editingId = null;
  var expandedDays = {};
  var lastLogDayKey = null;
  var STATS_PERIODS = [7, 14, 30];
  var statsPeriod = 7;

  // ---------- helpers ----------

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function showError(msg) {
    el.errorText.textContent = msg;
    el.errorBanner.hidden = false;
  }

  function hideError() {
    el.errorBanner.hidden = true;
  }

  // It is fixed over the top bar, so it must be possible to get rid of.
  el.errorClose.addEventListener("click", hideError);

  function sortedByTimeAsc(list) {
    return list.slice().sort(function (a, b) {
      return new Date(a.time) - new Date(b.time);
    });
  }

  function sortedByTimeDesc(list) {
    return list.slice().sort(function (a, b) {
      return new Date(b.time) - new Date(a.time);
    });
  }

  function median(nums) {
    var s = nums.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  // One decimal, but no ".0" hanging off a whole number.
  function perDay(total, days) {
    var value = total / days;
    return String(Math.round(value * 10) / 10);
  }

  function formatDuration(ms) {
    if (ms < 0) ms = 0;
    var totalMin = Math.floor(ms / MS_MIN);
    var h = Math.floor(totalMin / 60);
    var m = totalMin % 60;
    if (h <= 0) return m + "m";
    if (m === 0) return h + "h";
    return h + "h " + m + "m";
  }

  function formatClockTime(date) {
    return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }

  function toDateTimeLocalValue(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate()) +
      "T" + pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }

  function formatDateTimeLocal(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate()) +
      " " + pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }

  function dayKeyOf(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
  }

  // The top bar has to hold a date, a clock and four buttons on a phone held
  // in one hand. Spelling out "Wednesday" wraps it onto two lines, and the
  // three letters say the same thing.
  function formatDateShort(date) {
    return WEEKDAYS[date.getDay()].slice(0, 3) + ", " + date.getDate() + " " +
      MONTHS[date.getMonth()].slice(0, 3);
  }

  function formatDateHeader(date) {
    return WEEKDAYS[date.getDay()] + ", " + date.getDate() + " " + MONTHS[date.getMonth()];
  }

  // Same clock time, but says which day it lands on when that is not today.
  function formatWhen(date) {
    var now = new Date();
    var key = dayKeyOf(date);
    var time = formatClockTime(date);
    if (key === dayKeyOf(now)) return time;
    if (key === dayKeyOf(daysOn(now, 1))) return "tomorrow " + time;
    if (key === dayKeyOf(daysOn(now, -1))) return "yesterday " + time;
    return date.getDate() + " " + MONTHS[date.getMonth()] + " " + time;
  }

  function dayLabel(date) {
    var now = new Date();
    var key = dayKeyOf(date);
    if (key === dayKeyOf(now)) return "Today";
    if (key === dayKeyOf(daysOn(now, -1))) return "Yesterday";
    return formatDateHeader(date);
  }

  function formatMeasure(type, value, unit) {
    if (type === "other") {
      var shown = Number(value.toFixed(2));
      return unit ? shown + " " + unit : String(shown);
    }
    if (type === "weight") {
      // 3470 -> "3.47 kg", 3200 -> "3.2 kg", 3000 -> "3 kg"
      return String(Math.round(value) / 1000) + " kg";
    }
    var meta = MEASURES[type];
    if (!meta) return String(value);
    return value.toFixed(meta.decimals) + " " + meta.unit;
  }

  // Birth weights get quoted in pounds and ounces constantly in the UK.
  function formatImperial(grams) {
    var totalOunces = grams / 28.349523125;
    var pounds = Math.floor(totalOunces / 16);
    var ounces = Math.round(totalOunces - pounds * 16);
    if (ounces === 16) {
      pounds += 1;
      ounces = 0;
    }
    return pounds + " lb " + ounces + " oz";
  }

  function cleanText(value, limit) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, limit);
  }

  // cleanText flattens a paragraph into one line, which is right for a name
  // or a shopping item and wrong for a description of a bedroom. This keeps
  // the line breaks and nothing else: spaces and tabs collapse, a run of
  // blank lines becomes one, and trailing space on a line goes. Everything
  // is still put on screen through textContent, so nothing kept here can
  // change how the text around it is read.
  function cleanLines(value, limit) {
    return String(value == null ? "" : value)
      .replace(/\r\n?/g, "\n")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, limit);
  }

  function measureLabelOf(event) {
    return (event && MEASURES[event.type] && MEASURES[event.type].freeform)
      ? cleanText(event.label, MAX_LABEL) : "";
  }

  function measureUnitOf(event) {
    return (event && MEASURES[event.type] && MEASURES[event.type].freeform)
      ? cleanText(event.unit, MAX_UNIT) : "";
  }

  // Labels the parent has already used, most recent first, offered back so a
  // repeat reading takes one tap instead of retyping.
  function knownMeasureLabels() {
    var seen = {};
    var out = [];
    sortedByTimeDesc(liveEvents()).forEach(function (e) {
      var label = measureLabelOf(e);
      if (!label) return;
      var key = label.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      out.push({ label: label, unit: measureUnitOf(e) });
    });
    return out;
  }

  function measureValueOf(event) {
    if (!event || !MEASURES[event.type]) return null;
    var value = Number(event.value);
    return (isFinite(value) && value > 0) ? value : null;
  }

  function measurementsOf(type, label) {
    return sortedByTimeAsc(liveEvents().filter(function (e) {
      if (e.type !== type || measureValueOf(e) === null) return false;
      if (label === undefined) return true;
      return measureLabelOf(e).toLowerCase() === label.toLowerCase();
    }));
  }

  function feverThresholdAt(time) {
    var days = ageDaysAt(time);
    // Without a date of birth, assume the youngest and therefore lowest bar.
    if (days === null) return FEVER_UNDER_3M;
    return days < 92 ? FEVER_UNDER_3M : FEVER_OVER_3M;
  }

  function temperatureConcern(event) {
    var value = measureValueOf(event);
    if (value === null || event.type !== "temp") return null;
    var threshold = feverThresholdAt(event.time);
    if (value >= threshold) {
      return {
        level: "high",
        headline: formatMeasure("temp", value) + " is a high temperature",
        advice: ageDaysAt(event.time) === null
          ? "At 38°C or above in a baby under 3 months, call an ambulance now — 999 in the UK, 112 across Europe. Set the date of birth in Settings and this will use the right threshold for your baby's age."
          : "Call an ambulance straight away for a baby this age — 999 in the UK, 112 across Europe. For anything less urgent, NHS 111 in the UK, or your doctor."
      };
    }
    if (value < LOW_TEMP) {
      return {
        level: "low",
        headline: formatMeasure("temp", value) + " is low",
        advice: "A temperature below 36°C in a baby needs checking — ring your doctor, or NHS 111 in the UK. Call an ambulance (999, or 112 across Europe) if they are also floppy, pale or hard to wake."
      };
    }
    return null;
  }

  function eventTypeLabel(type) {
    return TYPE_META[type] ? TYPE_META[type].label : type;
  }

  function eventTypeIcon(type) {
    return TYPE_META[type] ? TYPE_META[type].icon : "•";
  }

  // ---------- sleep pairing ----------

  // Walks sleep events in order and pairs each "fell asleep" with the
  // "woke up" that follows it. Unpaired records are flagged so they can be spotted and
  // fixed in the log instead of silently skewing everything.
  function analyzeSleep() {
    var asc = sortedByTimeAsc(liveEvents().filter(function (e) {
      return e.type === "sleep_start" || e.type === "sleep_end";
    }));
    var sessions = [];
    var durationById = {};
    var warningById = {};
    // The mirror of a sleep session: the stretch between a "woke up" and
    // the "fell asleep" that follows it, kept on the same walk since the
    // two are opposite sides of the same alternating timeline. Recorded
    // against the fell-asleep entry, which is where it is shown.
    var awakeSessions = [];
    var awakeMsById = {};
    var open = null;
    var lastWoke = null;

    asc.forEach(function (e) {
      if (e.type === "sleep_start") {
        if (open) warningById[open.id] = "No matching \u2018Woke up\u2019 entry";
        if (lastWoke) {
          var awakeStart = +new Date(lastWoke.time);
          var awakeEnd = +new Date(e.time);
          if (awakeEnd > awakeStart) {
            awakeSessions.push({ startMs: awakeStart, endMs: awakeEnd });
            awakeMsById[e.id] = awakeEnd - awakeStart;
          }
        }
        open = e;
        lastWoke = null;
      } else {
        if (!open) {
          warningById[e.id] = "No matching \u2018Fell asleep\u2019 entry";
        } else {
          var startMs = +new Date(open.time);
          var endMs = +new Date(e.time);
          sessions.push({ startMs: startMs, endMs: endMs });
          durationById[open.id] = endMs - startMs;
          durationById[e.id] = endMs - startMs;
          open = null;
        }
        lastWoke = e;
      }
    });

    return {
      sessions: sessions, active: open, durationById: durationById, warningById: warningById,
      awakeSessions: awakeSessions, awakeActive: lastWoke, awakeMsById: awakeMsById
    };
  }

  function isSleepingNow() {
    return !!analyzeSleep().active;
  }

  function sleepMsInRange(analysis, fromMs, toMs, nowMs) {
    var total = 0;
    analysis.sessions.forEach(function (s) {
      total += Math.max(0, Math.min(s.endMs, toMs) - Math.max(s.startMs, fromMs));
    });
    if (analysis.active) {
      var aStart = +new Date(analysis.active.time);
      total += Math.max(0, Math.min(nowMs, toMs) - Math.max(aStart, fromMs));
    }
    return total;
  }

  // Same clipping as sleepMsInRange, over the awake sessions instead — so a
  // stretch that runs past midnight is split correctly between the two
  // days rather than counted whole against one of them.
  function awakeMsInRange(analysis, fromMs, toMs, nowMs) {
    var total = 0;
    analysis.awakeSessions.forEach(function (s) {
      total += Math.max(0, Math.min(s.endMs, toMs) - Math.max(s.startMs, fromMs));
    });
    if (analysis.awakeActive) {
      var wStart = +new Date(analysis.awakeActive.time);
      total += Math.max(0, Math.min(nowMs, toMs) - Math.max(wStart, fromMs));
    }
    return total;
  }

  // ---------- forecast ----------

  function eventsOfKind(kind) {
    return kind === "sleep"
      ? liveEvents().filter(function (e) { return e.type === "sleep_start"; })
      : liveEvents().filter(function (e) { return e.type === kind; });
  }

  // What actually happened, kept only so the plan can be checked against
  // reality. Median, not mean, so one long night does not dominate.
  function observedIntervalMs(kind) {
    var asc = sortedByTimeAsc(eventsOfKind(kind));
    var gaps = [];
    for (var i = 1; i < asc.length; i++) {
      var gap = new Date(asc[i].time) - new Date(asc[i - 1].time);
      if (gap >= MIN_VALID_INTERVAL) gaps.push(gap);
    }
    var lastN = gaps.slice(-FORECAST_SAMPLE);
    return lastN.length ? median(lastN) : null;
  }

  function nappyOf(event) {
    return (event && NAPPY_TYPES[event.nappy]) ? event.nappy : null;
  }

  function feedSource(id) {
    for (var i = 0; i < FEED_SOURCES.length; i++) {
      if (FEED_SOURCES[i].id === id) return FEED_SOURCES[i];
    }
    return null;
  }

  function fedWithOf(event) {
    if (!event || event.type !== "feed") return "";
    return feedSource(event.fedWith) ? event.fedWith : "";
  }

  function noteTextOf(event) {
    return (event && event.type === "note") ? cleanText(event.text, MAX_NOTE_TEXT) : "";
  }

  function noteLinkOf(event) {
    return (event && event.type === "note") ? safeLink(event.link) : "";
  }

  function defaultFedWith() {
    var regime = feedingOption(loadFeeding());
    return regime ? regime.fallsBackTo : "";
  }

  function asksFedWith() {
    var regime = feedingOption(loadFeeding());
    return !!(regime && regime.asks);
  }

  function fedMinutesOf(event) {
    if (!event || event.type !== "feed") return null;
    var value = Number(event.fedMin);
    return (value > 0 && value <= 24 * 60) ? Math.round(value) : null;
  }

  function fedMlOf(event) {
    if (!event || event.type !== "feed") return null;
    var value = Number(event.fedMl);
    return (value > 0 && value <= MAX_FEED_ML) ? Math.round(value) : null;
  }

  // How hard it was to get her down, on a "fell asleep": 1 is asleep on her
  // own or within five minutes, 5 is two hours of rocking. Optional and never
  // asked for — an entry without one is simply unrated, as every entry made
  // before this existed is.
  var SETTLE_EVENING_FROM = 18;
  var SETTLE_EVENING_TO = 22;
  var SETTLE_HINTS = ["", "≤5 min", "~15 min", "~30 min", "~1 h", "~2 h"];
  var SETTLE_NAMES = ["", "Settled within 5 minutes", "About 15 minutes to settle",
    "About 30 minutes to settle", "About an hour to settle", "About two hours to settle"];

  function cleanSettle(raw) {
    var value = Number(raw);
    return (value % 1 === 0 && value >= 1 && value <= 5) ? value : null;
  }

  function settleOf(event) {
    if (!event || event.type !== "sleep_start") return null;
    return cleanSettle(event.settle);
  }

  // How she went down, beside how long it took: the ways of getting her off
  // (often more than one — fed, then rocked) and any of the things around it. Kept so the household can see, over a
  // fortnight, what helps her settle on her own and what does not — so the
  // list is the handful a parent actually uses, not every method there is.
  var SETTLE_HOW = [
    { id: "self", label: "Self" },
    { id: "rocked", label: "Rocked" },
    { id: "breast", label: "Breast" },
    { id: "bottle", label: "Bottle" },
    { id: "held", label: "Held" }
  ];
  var SETTLE_MARKS = [
    { id: "dummy", label: "Dummy" },
    { id: "noise", label: "White noise" },
    { id: "quiet", label: "Quiet time" },
    { id: "cried", label: "Cried" }
  ];

  function settleLabel(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label;
    return null;
  }

  // Always in the list's own order and never twice, so two phones that ticked
  // the same things store the same array.
  function cleanPicks(list, raw) {
    if (!Array.isArray(raw)) return [];
    return list.map(function (m) { return m.id; })
      .filter(function (id) { return raw.indexOf(id) !== -1; });
  }

  // A sleep logged by 137 holds a single way as a plain string; it reads as a
  // list of one.
  function cleanHow(raw) {
    return cleanPicks(SETTLE_HOW, typeof raw === "string" ? [raw] : raw);
  }

  function cleanMarks(raw) {
    return cleanPicks(SETTLE_MARKS, raw);
  }

  function howOf(event) {
    if (!event || event.type !== "sleep_start") return [];
    return cleanHow(event.how);
  }

  function marksOf(event) {
    if (!event || event.type !== "sleep_start") return [];
    return cleanMarks(event.marks);
  }

  // "Self · Dummy · Cried", for the history, the exports and the summary.
  function settleDetailText(event) {
    var parts = [];
    howOf(event).forEach(function (id) { parts.push(settleLabel(SETTLE_HOW, id)); });
    marksOf(event).forEach(function (id) { parts.push(settleLabel(SETTLE_MARKS, id)); });
    return parts.join(" · ");
  }

  function setHow(event, how) {
    var clean = cleanHow(how);
    if (clean.length) event.how = clean;
    else delete event.how;
  }

  function setMarks(event, marks) {
    var clean = cleanMarks(marks);
    if (clean.length) event.marks = clean;
    else delete event.marks;
  }

  function sideOf(event) {
    if (!event || event.type !== "feed") return null;
    return FEED_SIDES[event.side] ? event.side : null;
  }

  // The breast the last feed with a side ended on — the one Huckleberry calls
  // "last side". A feed on both ended on the right.
  function lastFeedSide() {
    var last = sortedByTimeDesc(liveEvents()).filter(function (e) { return sideOf(e); })[0];
    if (!last) return null;
    return { side: sideOf(last) === "L" ? "L" : "R", at: new Date(last.time) };
  }

  // What the history and the export say about a feed: what it was and,
  // for the breast, which side.
  function feedDetailText(event) {
    var source = feedSource(fedWithOf(event));
    var side = sideOf(event);
    if (!source && !side) return "";
    if (!source) return "🤱 " + FEED_SIDES[side].short;
    return source.detail + (side ? " · " + FEED_SIDES[side].short : "");
  }

  // Breast is timed, a bottle is measured, and which of the two this was is
  // already recorded. So the card asks whichever question can be answered
  // rather than offering both and leaving one of them meaningless.
  function isBottleFeed(event) {
    var id = fedWithOf(event);
    return id === "formula" || id === "expressed";
  }

  // The chip to suggest: the parent's own recent middle, once there is one.
  // Rounded to whichever chip is nearest, so the suggestion is always a chip
  // that exists rather than a seventh option nobody can tap.
  function suggestedFeedMinutes() {
    var recorded = [];
    sortedByTimeDesc(liveEvents()).forEach(function (e) {
      var mins = fedMinutesOf(e);
      if (mins !== null && recorded.length < FORECAST_SAMPLE) recorded.push(mins);
    });
    if (!recorded.length) return FEED_MINUTES_DEFAULT;
    var middle = median(recorded);
    var best = FEED_MINUTES[0];
    FEED_MINUTES.forEach(function (mins) {
      if (Math.abs(mins - middle) < Math.abs(best - middle)) best = mins;
    });
    return best;
  }

  function suggestedFeedMl() {
    var recorded = [];
    sortedByTimeDesc(liveEvents()).forEach(function (e) {
      var ml = fedMlOf(e);
      if (ml !== null && recorded.length < FORECAST_SAMPLE) recorded.push(ml);
    });
    if (!recorded.length) return FEED_ML_DEFAULT;
    var middle = median(recorded);
    var best = FEED_ML[0];
    FEED_ML.forEach(function (ml) {
      if (Math.abs(ml - middle) < Math.abs(best - middle)) best = ml;
    });
    return best;
  }

  function customMinutesOf(event) {
    var value = event && Number(event.nextMin);
    return (value > 0 && value <= 24 * 60) ? Math.round(value) : null;
  }

  function plannedMinutesFor(kind, lastEvent) {
    return customMinutesOf(lastEvent) || intervals[kind];
  }

  function computeForecast(kind) {
    var ofKind = eventsOfKind(kind);
    var lastEvent = ofKind.length ? sortedByTimeDesc(ofKind)[0] : null;
    var plannedMin = plannedMinutesFor(kind, lastEvent);
    var baseTime = lastEvent ? new Date(lastEvent.time) : new Date();

    return {
      hasData: !!lastEvent,
      plannedMin: plannedMin,
      isCustom: !!customMinutesOf(lastEvent),
      observedMs: observedIntervalMs(kind),
      nextTime: new Date(baseTime.getTime() + plannedMin * MS_MIN)
    };
  }

  // ---------- how close the guesses are ----------

  // The app names three times: when she will be ready to sleep, when she
  // will wake, and when she will want a feed. Each is kept the first time it
  // is worked out after whatever it counts from — the wake-up, the falling
  // asleep, the last feed — and checked later against what was logged.
  // Nobody is asked whether it was right: the next entry says so, to the
  // minute, which is a better answer than any button.
  //
  // A wake-up guess is kept even when the screen does not show one (no
  // routine on): it is still worth knowing how good it would have been, and
  // a time nobody saw cannot have been acted on.

  function loadGuesses() {
    try {
      var list = JSON.parse(localStorage.getItem(GUESS_KEY) || "[]");
      if (!Array.isArray(list)) return [];
      return list.filter(function (g) {
        return g && (g.k === "sleep" || g.k === "wake" || g.k === "feed") && typeof g.a === "string" &&
          isFinite(g.p) && isFinite(g.m);
      });
    } catch (e) {
      return [];
    }
  }

  function currentGuesses(now) {
    var out = [];
    var analysis = analyzeSleep();
    var rs = routine.on ? routineStatus(now) : null;
    if (analysis.active) {
      var start = new Date(analysis.active.time);
      if (rs && rs.wakeDue) {
        out.push({ k: "wake", a: analysis.active.id, p: +rs.wakeDue, by: rs.wakeFrom || "routine", s: 1 });
      } else if (!isNightClock(start.getHours() * 60 + start.getMinutes())) {
        var nap = usualNapMs(analysis, start);
        if (nap) out.push({ k: "wake", a: analysis.active.id, p: +start + nap.ms, by: "baby", s: 0 });
      }
    } else if (analysis.awakeActive) {
      if (rs && rs.dueAt) {
        out.push({ k: "sleep", a: analysis.awakeActive.id, p: +rs.dueAt,
          by: rs.anchored ? "routine" : (rs.windowFrom || "routine"), s: 1 });
      } else if (!rs) {
        var f = computeForecast("sleep");
        if (f.hasData) out.push({ k: "sleep", a: analysis.awakeActive.id, p: +f.nextTime, by: "interval", s: 1 });
      }
    }
    var feeds = sortedByTimeDesc(eventsOfKind("feed"));
    if (feeds.length) {
      var feed = computeForecast("feed");
      out.push({ k: "feed", a: feeds[0].id, p: +feed.nextTime, by: feed.isCustom ? "one-off" : "interval", s: 1 });
    }
    return out;
  }

  // Only the first guess for each starting point: the one made before
  // anything could be known, not the one tidied up as the day went on.
  function recordGuesses(now) {
    var fresh = currentGuesses(now);
    if (!fresh.length) return;
    var list = loadGuesses();
    var added = false;
    fresh.forEach(function (g) {
      var known = list.some(function (x) { return x.k === g.k && x.a === g.a; });
      if (known) return;
      g.m = +now;
      list.push(g);
      added = true;
    });
    if (!added) return;
    list = list.filter(function (g) { return g.m >= +now - GUESS_KEEP_MS; }).slice(-GUESS_MAX);
    try { localStorage.setItem(GUESS_KEY, JSON.stringify(list)); } catch (e) { /* checked another time */ }
  }

  // The first entry of a type after a moment, from a list sorted earliest
  // first.
  function firstTimeAfter(times, after) {
    var lo = 0, hi = times.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (times[mid] <= after) lo = mid + 1; else hi = mid;
    }
    return lo < times.length ? times[lo] : null;
  }

  // Each kind's misses over the last fortnight, in milliseconds: positive
  // when she was later than guessed. A guess still waiting on its answer,
  // one counted from an entry since deleted, one made after the thing had
  // already happened (an entry logged late) and one that missed by hours are
  // all left out.
  function guessMisses(now) {
    var byId = {};
    var times = { sleep_start: [], sleep_end: [], feed: [] };
    liveEvents().forEach(function (e) {
      byId[e.id] = e;
      if (times[e.type]) times[e.type].push(+new Date(e.time));
    });
    Object.keys(times).forEach(function (k) { times[k].sort(function (a, b) { return a - b; }); });
    var out = { sleep: [], wake: [], feed: [] };
    loadGuesses().forEach(function (g) {
      if (g.m < +now - GUESS_SHOW_MS) return;
      var from = byId[g.a];
      if (!from) return;
      var type = g.k === "sleep" ? "sleep_start" : g.k === "wake" ? "sleep_end" : "feed";
      var at = firstTimeAfter(times[type], +new Date(from.time));
      if (at === null || at < g.m) return;
      var miss = at - g.p;
      if (Math.abs(miss) > GUESS_WILD_MS) return;
      out[g.k].push(miss);
    });
    return out;
  }

  function medianOf(values) {
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var half = sorted.length / 2;
    return sorted.length % 2 ? sorted[Math.floor(half)] : (sorted[half - 1] + sorted[half]) / 2;
  }

  function renderGuesses() {
    var misses = guessMisses(new Date());
    var kinds = [
      { k: "sleep", label: "Falling asleep" },
      { k: "wake", label: "Waking up" },
      { k: "feed", label: "Next feed" }
    ];
    el.guessTiles.innerHTML = kinds.map(function (kind, i) {
      var list = misses[kind.k];
      var value = "—", subs = [];
      if (list.length < 3) {
        subs.push(list.length ? list.length + " checked so far — 3 needed" : "nothing checked yet");
      } else {
        var off = Math.round(medianOf(list.map(Math.abs)) / MS_MIN) * MS_MIN;
        var lean = Math.round(medianOf(list) / MS_MIN) * MS_MIN;
        var close = list.filter(function (m) { return Math.abs(m) <= GUESS_CLOSE_MS; }).length;
        value = "±" + formatDuration(off);
        subs.push(Math.round(close / list.length * 100) + "% within 15m");
        subs.push(Math.abs(lean) < 5 * MS_MIN ? "no lean either way"
          : "she runs " + formatDuration(Math.abs(lean)) + (lean > 0 ? " later" : " earlier"));
        subs.push(list.length + " checked");
      }
      return '<div class="sp-tile' + (i === kinds.length - 1 ? " sp-tile-wide" : "") + '" data-guess="' + kind.k + '">' +
        '<span class="sp-tile-label">' + kind.label + '</span>' +
        '<span class="sp-tile-value">' + escapeHtml(value) + '</span>' +
        subs.map(function (t) { return '<span class="sp-tile-sub">' + escapeHtml(t) + '</span>'; }).join("") +
        '</div>';
    }).join("");
  }

  // A sleep step's name in the same words the day strip uses, so the same nap
  // is not a "nap" in one place and a "sleep" in the other.
  function routineSleepLabel(occurrence) {
    if (!occurrence) return "Sleep";
    return isNightClock(clockMinutes(occurrence.slot.time)) ? "Night sleep" : "Nap";
  }

  function napWords(status) {
    if (status.napNight) return "her sleeps at this time of night run about " + formatDuration(status.napMs);
    return (status.napNearby ? "her naps at this time of day run about " : "her daytime naps run about ") +
      formatDuration(status.napMs);
  }

  function routineForecastBody(status, now) {
    var label = routineSleepLabel(status.nextSleep);
    if (status.sleeping) {
      return '<div class="f-type">Sleep</div>' +
        '<div class="f-time">asleep right now</div>' +
        '<div class="f-note">' + (status.wakeFrom === "baby"
          ? 'likely up about ' + escapeHtml(formatClockTime(status.wakeDue)) + ' · ' + escapeHtml(napWords(status))
          : status.wakeDue
          ? 'the routine has her up at ' + escapeHtml(formatClockTime(status.wakeDue))
          : 'by the daily routine') + '</div>';
    }
    var diff = status.dueAt - now;
    var timeHtml = diff < 0
      ? '<span class="f-time overdue">overdue by ' + formatDuration(-diff) + '</span>'
      : '<span class="f-time">in ' + formatDuration(diff) + '</span>';
    // When the routine is quoting its own hour there is nothing more to say.
    // When it is not, the hour it wanted is the one thing this card would
    // otherwise hide, and the banner above is already naming it.
    var note = "by the daily routine";
    if (!status.anchored && status.planned && status.awakeSince && status.windowMs) {
      note = "after " + escapeHtml(wakeWindowWords(status)) +
        (status.extra ? " · the routine's next sleep is " : " · the routine had ") +
        escapeHtml(formatClockTime(status.planned));
    } else if (!status.anchored && status.planned) {
      note += ' · its own table says ' + escapeHtml(formatClockTime(status.planned));
    }
    return '<div class="f-type">' + label + ' · expected ' + escapeHtml(formatWhen(status.dueAt)) + '</div>' +
      '<div>' + timeHtml + '</div>' +
      '<div class="f-note">' + note + '</div>';
  }

  function renderForecast() {
    var now = new Date();
    var items = [
      { kind: "feed", icon: "🍼", label: "Feed" },
      { kind: "diaper", icon: "🧷", label: "Nappy" },
      { kind: "sleep", icon: "🌙", label: "Sleep" }
    ];
    var sleeping = isSleepingNow();
    // With a routine on, the next sleep is the routine's business, not the
    // interval's: an interval counts three hours from whenever the last one
    // happened, so a day that has slipped keeps being told it is overdue
    // against a time the routine has already moved past. Take the same
    // instant the banner leads with, so nothing on the screen disagrees.
    var rs = routine.on ? routineStatus(now) : null;

    el.forecastList.innerHTML = "";
    items.forEach(function (item) {
      var div = document.createElement("div");
      div.className = "forecast-item";

      if (item.kind === "sleep" && rs && (sleeping || rs.dueAt)) {
        div.innerHTML =
          '<span class="f-icon">' + item.icon + '</span>' +
          '<div class="f-body">' + routineForecastBody(rs, now) + '</div>';
        el.forecastList.appendChild(div);
        return;
      }

      if (item.kind === "sleep" && sleeping) {
        div.innerHTML =
          '<span class="f-icon">' + item.icon + '</span>' +
          '<div class="f-body">' +
            '<div class="f-type">' + item.label + '</div>' +
            '<div class="f-time">asleep right now</div>' +
          '</div>';
        el.forecastList.appendChild(div);
        return;
      }

      var f = computeForecast(item.kind);
      var diff = f.nextTime - now;

      var timeHtml = diff < 0
        ? '<span class="f-time overdue">overdue by ' + formatDuration(-diff) + '</span>'
        : '<span class="f-time">in ' + formatDuration(diff) + '</span>';
      if (!f.hasData) timeHtml += ' <span class="f-estimate-tag">(nothing logged yet)</span>';

      var note = f.isCustom
        ? '<span class="f-custom">one-off ' + formatDuration(f.plannedMin * MS_MIN) + '</span>'
        : 'planned every ' + formatDuration(intervals[item.kind] * MS_MIN);
      // Say so when the routine has drifted away from the plan.
      if (f.observedMs) {
        var plannedMs = f.plannedMin * MS_MIN;
        if (Math.abs(f.observedMs - plannedMs) / plannedMs > DRIFT_TOLERANCE) {
          note += ' · actually averaging ' + formatDuration(f.observedMs);
        }
      }

      div.innerHTML =
        '<span class="f-icon">' + item.icon + '</span>' +
        '<div class="f-body">' +
          '<div class="f-type">' + item.label + ' · expected ' + formatWhen(f.nextTime) + '</div>' +
          '<div>' + timeHtml + '</div>' +
          '<div class="f-note">' + note + '</div>' +
        '</div>';
      el.forecastList.appendChild(div);
    });
  }

  // ---------- sleep banner ----------

  // Its own banner only when there is no routine to carry the same sentence.
  // With one on, its line already opens with how long she has been down and
  // goes on to say what the routine makes of it — a second banner above that
  // saying "Asleep for 57m" and nothing else pushed the three buttons this
  // screen exists for further down it, for no reading anybody gained.
  function renderSleepBanner() {
    var analysis = analyzeSleep();
    if (!analysis.active || routine.on) {
      el.sleepBanner.hidden = true;
      return;
    }
    var dur = Date.now() - new Date(analysis.active.time);
    el.sleepDuration.textContent = formatDuration(dur);
    el.sleepWarning.hidden = dur <= SUSPICIOUS_SLEEP;
    el.sleepBanner.hidden = false;
  }

  function renderSleepButton() {
    var sleeping = isSleepingNow();
    el.sleepLabel.textContent = sleeping ? "Wake up" : "Sleep";
    el.btnSleep.classList.toggle("sleeping", sleeping);
    // Only while asleep: the first thing it logs is a wake-up. Shown while
    // awake it sat right under the button just tapped for that wake-up, and
    // a second tap a moment later logged a second wake ten minutes back,
    // a nappy and a feed nobody had given.
    el.btnWakeChangeFeed.hidden = !sleeping;
  }

  // ---------- the routine on the main screen ----------

  // One line for the thing to do next, one for the reasoning behind it, and
  // one for how the day is going against the plan. Everything a parent at
  // three in the morning should have to read before acting.
  function renderRoutineNow() {
    if (!routine.on) {
      el.routineNow.hidden = true;
      return;
    }
    var now = new Date();
    var status = routineStatus(now);
    var line, sub = "", icon = "⏰", state = "", warn = false;

    if (status.sleeping) {
      icon = "😴";
      // How long she has been down goes first and stays first. It is the one
      // figure here nobody can work out in their head at 3am, and it is why
      // this line replaced the separate sleep banner rather than sitting
      // under it saying half the same thing.
      var slept = now - status.asleepSince;
      line = "Asleep for " + formatDuration(slept) + (!status.wakeDue ? ""
        : status.wakeFrom === "baby" ? " · likely up about " + formatClockTime(status.wakeDue)
        : " · the routine has her up at " + formatClockTime(status.wakeDue));
      if (slept > SUSPICIOUS_SLEEP) {
        // Past half a day the likeliest reading is that the wake-up was never
        // logged, and if that is so then "past the planned wake-up" would be
        // blaming the baby for a gap in the record. Say the likelier thing.
        sub = "You may have forgotten to log the wake-up";
        warn = true;
      } else if (status.wakeFrom === "baby") {
        // Her own usual, not a plan: running past it is a good long nap,
        // not something to put right.
        sub = (now > status.wakeDue ? "longer than usual by " + formatDuration(now - status.wakeDue)
          : "in " + formatDuration(status.wakeDue - now)) + " · " + napWords(status);
      } else if (status.wakeDue && now > status.wakeDue) {
        sub = formatDuration(now - status.wakeDue) + " past the planned wake-up";
      } else if (status.wakeDue) {
        sub = "in " + formatDuration(status.wakeDue - now);
      }
    } else if (!status.dueAt) {
      icon = "⏰";
      line = "No sleeps in this routine";
      sub = "Add one under ⏰ Daily routine and this line will have something to say.";
    } else if (status.lateBy > 0) {
      icon = "🌙";
      state = status.lateBy > ROUTINE_LATE_MS ? "late" : "due";
      line = "Time to put her down";
      if (status.anchored) {
        sub = "the routine asked for it at " + formatClockTime(status.dueAt) +
          (status.awakeSince ? " · awake " + formatDuration(now - status.awakeSince) : "");
      } else {
        sub = "awake " + formatDuration(now - status.awakeSince) +
          (status.windowMs ? " — " + formatDuration(status.lateBy) + " past " + wakeWindowWords(status) : "");
        // The way back on: this is exactly the moment it is worth naming.
        if (status.recoverBy) {
          sub += " · up by " + formatClockTime(status.recoverBy) + " and the day is back on it";
        }
      }
    } else if (status.anchored) {
      // On the table, quote the table. Hearing the same hour every day is the
      // whole of how a routine is learned.
      icon = "🌙";
      line = "Sleep at " + formatClockTime(status.dueAt) + " by the routine · in " +
        formatDuration(status.dueAt - now);
      sub = status.awakeSince
        ? "awake " + formatDuration(now - status.awakeSince)
        : "straight from the routine — no wake-up logged to measure from";
    } else {
      // Off the table by more than the app is willing to pretend: the honest
      // time, what the routine had wanted, and the one wake-up that puts the
      // rest of the day back on it.
      icon = "🌙";
      line = (status.extra ? "Nap at " : "Put her down at ") + formatClockTime(status.dueAt) + " · in " +
        formatDuration(status.dueAt - now);
      sub = "awake " + formatDuration(now - status.awakeSince) + " · after " + wakeWindowWords(status) +
        (status.extra ? " · the routine's next sleep is " : " · the routine had ") + formatClockTime(status.planned);
      if (status.recoverBy) {
        sub += " · up by " + formatClockTime(status.recoverBy) + " and the day is back on it";
      }
    }

    var tally = status.tally;
    var parts = [];
    // The feed in hand, the same one the list under What's next marks: a feed
    // whose hour has only just gone is still the next one, not the one after.
    var feedDue = routineDay(now).filter(function (r) {
      return r.kind === "feed" && !r.doneAt && !(r.at <= now && now - r.at > ROUTINE_MATCH_MS);
    })[0];
    var feedAt = feedDue ? feedDue.at : (status.nextFeed ? status.nextFeed.at : null);
    if (feedAt) parts.push("🍼 " + (feedAt <= now ? "due now" : formatClockTime(feedAt)));
    parts.push("naps " + tally.dayDone + " of " + tally.dayTarget);
    parts.push("nights " + tally.nightDone + " of " + tally.nightTarget);

    el.routineIcon.textContent = icon;
    el.routineLine.textContent = line;
    el.routineSub.textContent = sub;
    el.routineSub.className = "routine-sub" + (warn ? " warn" : "");
    el.routineSub.hidden = !sub;
    el.routineTally.textContent = parts.join(" · ");
    el.routineNow.className = "banner banner-routine" + (state ? " " + state : "");
    el.routineNow.hidden = false;
  }

  // The day either side of this minute: the step just gone, the one in hand,
  // and the two after it. Enough to see the shape being kept to without the
  // main screen turning into a timetable — the whole of it is one tap away.
  function routineStripRows(now) {
    var rows = routineDay(now);
    // A nap the table does not have, but her awake time says is next: shown
    // in its place in the day rather than left for the main line alone to
    // mention, so the list under "What's next" is what is actually next.
    var status = routineStatus(now);
    if (status.extra && !status.sleeping && status.dueAt) {
      rows.push({ at: status.dueAt, kind: "sleep", extra: true, doneAt: null, sleptMs: null });
      rows.sort(function (a, b) { return a.at - b.at; });
    }
    var at = 0;
    while (at < rows.length && rows[at].at <= now) at++;
    var from = Math.max(0, at - ROUTINE_STRIP_BACK);
    return rows.slice(from, from + ROUTINE_STRIP_BACK + ROUTINE_STRIP_ON);
  }

  // How far behind or ahead of its own table the day is running, taken from
  // the most recent step that actually happened.
  function routineDrift(now) {
    var done = routineDay(now).filter(function (r) { return r.doneAt && r.at <= now; });
    if (!done.length) return null;
    var last = done[done.length - 1];
    return last.doneAt - last.at;
  }

  // Folded away under the forecast cards until asked for: a routine that no
  // longer fits the day reads as an instruction when it sits open mid-screen.
  // Opened, it stays open until the app is next loaded.
  var routineStripOpen = false;

  function renderRoutineStrip() {
    el.routineStripToggle.setAttribute("aria-expanded", routineStripOpen ? "true" : "false");
    el.routineStripBody.hidden = !routineStripOpen;
    el.routineStrip.classList.toggle("open", routineStripOpen);
    if (!routine.on) {
      el.routineStrip.hidden = true;
      return;
    }
    var now = new Date();
    var rows = routineStripRows(now);
    var drift = routineDrift(now);
    var heading = "on plan";
    if (drift !== null && Math.abs(drift) >= ROUTINE_LATE_MS) {
      heading = "running " + formatDuration(Math.abs(drift)) + (drift > 0 ? " late" : " early");
    }
    el.routineStripNote.textContent = heading;
    el.routineStripNote.className = "routine-strip-note" +
      (heading === "on plan" ? "" : " adrift");

    // Exactly one step is the one in hand: the earliest that is neither done
    // nor gone for good. An hour that has only just passed wins it over the
    // hour still to come, since that is the one somebody is in the middle of.
    var claimed = false;
    el.routineStripList.innerHTML = rows.map(function (r) {
      // A step whose hour has just passed has not been missed — it is the one
      // being done. It only reads as missed once it is too late to count.
      var overdue = !r.doneAt && r.at <= now;
      // Passed over: a later step of the same kind has already happened, so
      // this one is not still to do, however recently its hour went.
      var skipped = overdue && !r.extra && rows.some(function (o) {
        return o.kind === r.kind && o.doneAt && o.at > r.at;
      });
      var missed = overdue && !r.extra && (skipped || (now - r.at) > ROUTINE_MATCH_MS);
      var current = !r.doneAt && !missed && !claimed;
      if (current) claimed = true;
      var mark = r.doneAt ? "✅" : (overdue ? (missed ? "—" : "▶") : "○");
      var detail = "";
      if (r.doneAt) {
        var off = r.doneAt - r.at;
        detail = r.kind === "sleep" && r.sleptMs
          ? "slept " + formatDuration(r.sleptMs)
          : formatClockTime(r.doneAt);
        if (Math.abs(off) >= ROUTINE_LATE_MS) {
          detail += " · " + formatDuration(Math.abs(off)) + (off > 0 ? " late" : " early");
        }
      } else if (r.extra) {
        detail = (r.at > now ? "in " + formatDuration(r.at - now) : "due now") + " · extra";
      } else if (r.at > now) {
        detail = "in " + formatDuration(r.at - now);
      } else {
        detail = skipped ? "skipped" : missed ? "not logged" : "due now";
      }
      return '<div class="routine-step' + (current ? " next" : "") +
          (missed ? " missed" : "") + (r.extra ? " extra" : "") + '">' +
        '<span class="rst-mark">' + mark + '</span>' +
        '<span class="rst-time">' + formatClockTime(r.at) + '</span>' +
        '<span class="rst-what">' + (r.extra ? "Nap" : r.kind === "sleep"
          ? (isNightClock(clockMinutes(r.slot.time)) ? "Night sleep" : "Nap") : "Feed") + '</span>' +
        '<span class="rst-detail">' + escapeHtml(detail) + '</span>' +
        '</div>';
    }).join("");
    el.routineStrip.hidden = false;
  }

  // ---------- the routine screen ----------

  function renderRoutineProgress() {
    var status = routineStatus(new Date());
    var t = status.tally;
    var rows = [
      { label: "Naps through the day", done: t.dayDone, target: t.dayTarget },
      { label: "Sleeps overnight", done: t.nightDone, target: t.nightTarget }
    ];
    el.routineProgress.innerHTML = rows.map(function (r) {
      var full = r.target > 0 && r.done >= r.target;
      return '<div class="routine-progress-row">' +
        '<span class="rp-label">' + escapeHtml(r.label) + '</span>' +
        '<span class="rp-count' + (full ? " done" : "") + '">' + r.done + ' of ' + r.target + '</span>' +
        '</div>';
    }).join("");
  }

  // Each step edits in place: a time, an end time for a sleep, and a way to
  // remove it. A form would be one more screen to cross at the exact moment
  // somebody is trying to nudge a nap fifteen minutes earlier.
  function renderRoutineSlots() {
    el.routineSlots.innerHTML = "";
    routine.slots.forEach(function (slot, index) {
      var row = document.createElement("div");
      row.className = "routine-slot" + (slot.kind === "sleep" ? " is-sleep" : " is-feed");
      var night = slot.kind === "sleep" && isNightClock(clockMinutes(slot.time));
      row.innerHTML =
        '<span class="rs-icon">' + (slot.kind === "sleep" ? (night ? "🌙" : "☁️") : "🍼") + '</span>' +
        '<div class="rs-body">' +
          '<div class="rs-head">' +
            '<input type="time" class="rs-time" data-index="' + index + '" data-field="time" value="' +
              escapeHtml(slot.time) + '" aria-label="Start time">' +
            (slot.kind === "sleep"
              ? '<span class="rs-until">' +
                  '<span class="rs-dash">–</span>' +
                  '<input type="time" class="rs-time" data-index="' + index + '" data-field="until" value="' +
                    escapeHtml(slot.until || "") + '" aria-label="Expected wake-up">' +
                '</span>'
              : '') +
          '</div>' +
          '<div class="rs-label">' + (slot.kind === "sleep"
            ? (night ? "Night sleep" : "Nap") : "Feed") + '</div>' +
        '</div>' +
        '<button class="rs-delete" data-index="' + index + '" aria-label="Remove this step">✕</button>';
      el.routineSlots.appendChild(row);
    });
  }

  function renderRoutineScreen() {
    disarmRoutineReset();
    el.routineEnabled.checked = routine.on;
    renderRoutineProgress();
    renderRoutineSlots();
    renderRoutineWindow();
  }

  // The line that tells somebody their table has been outgrown. Nothing here
  // changes the routine — a day a household has settled into is theirs, and
  // the app's job is to say what it now asks for against what is usual at
  // this age, and leave the swap to the button underneath.
  function renderRoutineWindow() {
    var mine = routineTypicalWindowMs(routine.slots);
    el.routineWindow.hidden = !mine;
    el.routineWindow.classList.remove("rt-grown");
    if (!mine) return;
    var band = suggestedRoutine();
    var theirs = routineTypicalWindowMs(band.slots);
    var text = "This day allows about " + formatDuration(mine) + " awake between sleeps";
    if (ageDaysAt(new Date()) === null) {
      text += ". Set the date of birth under \u2699\ufe0f Settings and the day " +
        "suggested below will be the one for her age.";
    } else if (theirs && Math.abs(theirs - mine) >= ROUTINE_LATE_MS) {
      text += ". The suggested day at " + band.label + " allows about " +
        formatDuration(theirs) + ".";
      el.routineWindow.classList.add("rt-grown");
    } else {
      text += ", which is about usual at " + band.label + ".";
    }
    el.routineWindow.textContent = text;
  }

  // ---------- goals ----------

  function routineGoals() {
    return goalsState.items;
  }

  // Either nobody sets them, or this phone carries the name of the one that
  // does.
  function canEditGoals() {
    return !goalsState.owner || sameName(loadAuthor(), goalsState.owner);
  }

  var goalTakeArmed = null;

  function disarmGoalTake() {
    clearTimeout(goalTakeArmed);
    goalTakeArmed = null;
    el.goalClaim.classList.remove("armed");
  }

  // Which cards are open and what is being edited. Screen state only: never
  // stored, and a goal that moves keeps its state because it is keyed by
  // title, not place.
  var goalOpen = {};
  var goalEditing = null;   // title of the card whose details are being edited
  var stepEditing = null;   // { goal: title, index: n }

  function goalKey(goal) {
    return goal.title.toLowerCase();
  }

  function goalIsOpen(goal) {
    var k = goalKey(goal);
    return goalOpen[k] === undefined ? goal.status === "active" : goalOpen[k];
  }

  function dayKeyDate(key) {
    var p = String(key).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function shortDayMonth(key) {
    var d = dayKeyDate(key);
    return d.getDate() + " " + MONTHS[d.getMonth()].slice(0, 3);
  }

  // Whole days from one day to another, counted on the calendar rather than
  // in hours, so a clock change never makes a fortnight thirteen days long.
  function daysBetween(fromKey, toKey) {
    var a = dayKeyDate(fromKey), b = dayKeyDate(toKey);
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / MS_DAY);
  }

  // The day a plan step belongs to: it begins at six in the morning, so the
  // feed at two belongs to the evening before it.
  function planDayKey(now) {
    var d = new Date(now);
    if (d.getHours() * 60 + d.getMinutes() < PLAN_DAY_START_MIN) d.setDate(d.getDate() - 1);
    return dayKeyOf(d);
  }

  function goalDatesLine(goal, today) {
    var parts = [];
    if (goal.start) parts.push("From " + shortDayMonth(goal.start));
    if (goal.review) {
      var line = "review " + shortDayMonth(goal.review);
      if (goal.status === "active") {
        var left = daysBetween(today, goal.review);
        if (left > 1) line += " — " + left + " days to go";
        else if (left === 1) line += " — tomorrow";
        else if (left === 0) line += " — today";
        else line += " — due";
      }
      parts.push(parts.length ? line : line.charAt(0).toUpperCase() + line.slice(1));
    }
    return parts.join(" · ");
  }

  var GOAL_STATUS_LABEL = { active: "Active", paused: "Paused", done: "Done" };

  function stepTimeHtml(step) {
    return step.at
      ? '<span class="plan-time">' + step.at + '</span>'
      : '<span class="plan-time plan-untimed">—</span>';
  }

  function renderGoalCard(goal, i, count, mine, today) {
    var title = escapeHtml(goal.title);
    var open = goalIsOpen(goal);
    var html = '<li class="goal-item goal-' + goal.status + (i === 0 ? ' goal-first' : '') + '" data-index="' + i + '">';
    html += '<div class="goal-top"><span class="goal-rank">' + (i + 1) + '</span>' +
      '<span class="goal-text">' + title + '</span>' +
      '<span class="goal-status">' + GOAL_STATUS_LABEL[goal.status] + '</span></div>';

    if (mine && goalEditing === goalKey(goal)) {
      html += '<div class="goal-edit">' +
        '<label class="goal-field"><span>Goal</span><input class="manual-input" data-field="title" maxlength="' + MAX_GOAL_TEXT + '" value="' + title + '"></label>' +
        '<label class="goal-field"><span>What success looks like</span><input class="manual-input" data-field="target" maxlength="' + MAX_GOAL_TARGET + '" value="' + escapeHtml(goal.target || "") + '" placeholder="e.g. One stretch of 4 hours"></label>' +
        '<div class="goal-field-row">' +
          '<label class="goal-field"><span>From</span><input class="manual-input" type="date" data-field="start" value="' + (goal.start || "") + '"></label>' +
          '<label class="goal-field"><span>Review</span><input class="manual-input" type="date" data-field="review" value="' + (goal.review || "") + '"></label>' +
        '</div>' +
        '<div class="goal-acts"><button type="button" class="goal-btn goal-wide" data-act="edit-cancel">Cancel</button>' +
        '<button type="button" class="goal-btn goal-wide goal-save" data-act="edit-save">Save</button></div>' +
        '</div>';
      return html + '</li>';
    }

    if (goal.target) html += '<div class="goal-target">' + escapeHtml(goal.target) + '</div>';
    var dates = goalDatesLine(goal, today);
    if (dates) html += '<div class="goal-dates">' + escapeHtml(dates) + '</div>';

    var steps = goal.plan;
    if (steps.length || mine) {
      if (!open) {
        html += '<button type="button" class="goal-toggle" data-act="open">▸ Plan · ' +
          steps.length + (steps.length === 1 ? ' step' : ' steps') + '</button>';
      } else {
        html += '<div class="goal-sub"><button type="button" class="goal-sub-btn" data-act="close">▾ Plan · ' +
          steps.length + (steps.length === 1 ? ' step' : ' steps') + '</button>' +
          (mine && steps.length ? '<span>tap a step to change it</span>' : '') + '</div>';
        if (steps.length) {
          html += '<ol class="plan-list">' + steps.map(function (step, j) {
            var editing = mine && stepEditing && stepEditing.goal === goalKey(goal) && stepEditing.index === j;
            if (editing) {
              return '<li class="plan-step plan-editing" data-step="' + j + '">' +
                '<input class="plan-edit-text" maxlength="' + MAX_STEP_TEXT + '" value="' + escapeHtml(step.text) + '" aria-label="The step">' +
                '<div class="plan-edit-row">' +
                  '<input type="time" class="plan-edit-at" value="' + (step.at || "") + '" aria-label="At what time (optional)">' +
                  '<button type="button" class="plan-btn" data-act="step-up" data-step="' + j + '"' + (j === 0 ? ' disabled' : '') + ' aria-label="Move up">↑</button>' +
                  '<button type="button" class="plan-btn" data-act="step-down" data-step="' + j + '"' + (j === steps.length - 1 ? ' disabled' : '') + ' aria-label="Move down">↓</button>' +
                  '<button type="button" class="plan-btn" data-act="step-del" data-step="' + j + '" aria-label="Remove this step">✕</button>' +
                  '<button type="button" class="plan-btn plan-done" data-act="step-save" data-step="' + j + '">Done</button>' +
                '</div></li>';
            }
            return '<li class="plan-step" data-step="' + j + '">' +
              (mine ? '<button type="button" class="plan-row" data-act="step-edit" data-step="' + j + '">' : '<div class="plan-row">') +
              stepTimeHtml(step) + '<span class="plan-text">' + escapeHtml(step.text) + '</span>' +
              (mine ? '</button>' : '</div>') + '</li>';
          }).join("") + '</ol>';
        }
        if (mine && steps.length < MAX_PLAN_STEPS) {
          html += '<div class="plan-add">' +
            '<input class="manual-input plan-add-text" maxlength="' + MAX_STEP_TEXT + '" placeholder="Add a step" aria-label="A new step">' +
            '<input type="time" class="plan-add-at" aria-label="At what time (optional)">' +
            '<button type="button" class="goal-add-btn" data-act="step-add" aria-label="Add the step">➕</button>' +
            '</div>';
        }
        html += goalProgressHtml(goal);
      }
    }

    if (mine) {
      html += '<div class="goal-acts">' +
        '<button type="button" class="goal-btn" data-act="up" data-index="' + i + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move up">↑</button>' +
        '<button type="button" class="goal-btn" data-act="down" data-index="' + i + '"' + (i === count - 1 ? ' disabled' : '') + ' aria-label="Move down">↓</button>' +
        (goal.status === "active"
          ? '<button type="button" class="goal-btn" data-act="pause" data-index="' + i + '" aria-label="Pause">⏸</button>' +
            '<button type="button" class="goal-btn" data-act="done" data-index="' + i + '" aria-label="Mark done">✓</button>'
          : '<button type="button" class="goal-btn goal-wide" data-act="resume" data-index="' + i + '">' +
            (goal.status === "done" ? "↺ Reopen" : "▶ Resume") + '</button>') +
        '<button type="button" class="goal-btn" data-act="edit" data-index="' + i + '" aria-label="Edit">✎</button>' +
        '<button type="button" class="goal-btn goal-del" data-act="del" data-index="' + i + '" aria-label="Remove">✕</button>' +
        '</div>';
    }
    return html + '</li>';
  }

  function renderGoals() {
    var goals = routineGoals();
    var mine = canEditGoals();
    var today = dayKeyOf(new Date());
    el.goalList.innerHTML = goals.map(function (goal, i) {
      return renderGoalCard(goal, i, goals.length, mine, today);
    }).join("");
    el.goalList.hidden = !goals.length;
    el.goalEmpty.hidden = goals.length > 0;
    el.goalEmpty.textContent = mine
      ? "What you are working towards — say, getting her to settle on her own. Add one or a few; the first is the one that matters most."
      : "No goals set yet.";
    var full = goals.length >= MAX_GOALS;
    el.goalAddRow.hidden = full || !mine;
    var lower = goals.map(function (g) { return g.title.toLowerCase(); });
    var offer = (full || !mine) ? [] : SUGGESTED_GOALS.filter(function (g) { return lower.indexOf(g.toLowerCase()) === -1; });
    el.goalSuggest.innerHTML = offer.map(function (g) {
      return '<button type="button" class="nextup-chip goal-chip" data-goal="' + escapeHtml(g) + '">+ ' +
        escapeHtml(g) + '</button>';
    }).join("");
    el.goalSuggest.hidden = !offer.length;
    el.goalStarter.hidden = !(mine && !goals.length);
    renderPlanNudge();
    renderGoalsPlanOffer();

    // Who sets them, and the one button that changes that.
    var owner = goalsState.owner;
    el.goalOwner.classList.toggle("goal-owner-locked", !!owner && !mine);
    if (!owner) {
      el.goalOwner.textContent = "Either phone can change these.";
      el.goalClaim.textContent = "📌 Goals are set from this phone";
      el.goalClaim.setAttribute("data-act", "claim");
    } else if (mine) {
      el.goalOwner.textContent = "Set from this phone, as " + owner +
        ". The other phone shows them but cannot change them.";
      el.goalClaim.textContent = "Let either phone change them";
      el.goalClaim.setAttribute("data-act", "release");
    } else {
      el.goalOwner.textContent = "🔒 Set by " + owner + " — change them on that phone.";
      el.goalClaim.textContent = goalTakeArmed
        ? "Tap again to set them from this phone instead"
        : "Take over goals";
      el.goalClaim.setAttribute("data-act", "take");
    }
  }

  // Every change made here: stamped now, and signed with this phone's name.
  // Each card that changed carries its own stamp and name as well, and every
  // card and step that has none yet is given an id, which is what the weekly
  // progress file is keyed by.
  function saveGoalsRecord(items, owner) {
    var now = new Date().toISOString();
    var me = loadAuthor();
    var before = {};
    goalsState.items.forEach(function (g) { if (g.id) before[g.id] = g; });
    var stamped = items.map(function (raw) {
      var goal = sanitiseGoal(raw);
      if (!goal) return null;
      if (!goal.id) goal.id = uuid();
      goal.plan.forEach(function (step) { if (!step.id) step.id = uuid(); });
      var was = before[goal.id];
      var bare = function (g) {
        return JSON.stringify({ title: g.title, target: g.target, start: g.start, review: g.review,
          status: g.status, plan: g.plan });
      };
      if (!was || bare(was) !== bare(goal) || !goal.updatedAt) {
        goal.updatedAt = now;
        if (me) goal.by = me; else delete goal.by;
      }
      return goal;
    }).filter(Boolean);
    var rec = sanitiseGoalsRecord({ items: stamped, owner: owner, by: me, updatedAt: now });
    if (!storeGoals(rec)) return false;
    scheduleSync();
    renderGoals();
    renderTonightPlan();
    return true;
  }

  function saveGoals(goals) {
    if (!canEditGoals()) {
      showError("The goals are set from " + goalsState.owner + "'s phone");
      renderGoals();
      return false;
    }
    return saveGoalsRecord(goals, goalsState.owner);
  }

  function copyGoals() {
    return JSON.parse(JSON.stringify(routineGoals()));
  }

  function addGoal(text) {
    var clean = cleanText(text, MAX_GOAL_TEXT);
    if (!clean) return false;
    var goals = copyGoals();
    if (goals.some(function (g) { return g.title.toLowerCase() === clean.toLowerCase(); })) {
      showToast("That goal is already there");
      return false;
    }
    if (goals.length >= MAX_GOALS) return false;
    return saveGoals(goals.concat([standardGoal(clean)]));
  }

  // A new card, filled in from the standard one of that name if there is one.
  function standardGoal(title) {
    var today = new Date();
    var goal = { title: title, status: "active", start: dayKeyOf(today), plan: [] };
    STANDARD_GOALS.forEach(function (t) {
      if (t.title.toLowerCase() !== title.toLowerCase()) return;
      goal.target = t.target;
      if (t.reviewDays) goal.review = dayKeyOf(new Date(+today + t.reviewDays * MS_DAY));
      goal.plan = t.plan.map(function (step) { return step.at ? { text: step.text, at: step.at } : { text: step.text }; });
    });
    return goal;
  }

  function addStandardGoals() {
    if (routineGoals().length) return false;
    return saveGoals(STANDARD_GOALS.map(function (t) { return standardGoal(t.title); }));
  }

  el.goalStarterAdd.addEventListener("click", addStandardGoals);

  el.goalAdd.addEventListener("click", function () {
    if (addGoal(el.goalText.value)) el.goalText.value = "";
  });
  el.goalText.addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    if (addGoal(el.goalText.value)) el.goalText.value = "";
  });
  el.goalSuggest.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".goal-chip");
    if (chip) addGoal(chip.getAttribute("data-goal"));
  });

  function addPlanStep(card, goals, i) {
    var text = cleanText(card.querySelector(".plan-add-text").value, MAX_STEP_TEXT);
    if (!text) {
      showToast("Write the step first");
      return;
    }
    if (goals[i].plan.length >= MAX_PLAN_STEPS) return;
    var at = card.querySelector(".plan-add-at").value;
    var step = { text: text };
    if (isClockTime(at)) step.at = at;
    goals[i].plan.push(step);
    saveGoals(goals);
  }

  el.goalList.addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter") return;
    var card = ev.target.closest(".goal-item");
    if (!card) return;
    if (ev.target.classList.contains("plan-add-text")) {
      ev.preventDefault();
      addPlanStep(card, copyGoals(), parseInt(card.getAttribute("data-index"), 10));
    } else if (ev.target.classList.contains("plan-edit-text")) {
      ev.preventDefault();
      var done = card.querySelector('[data-act="step-save"]');
      if (done) done.click();
    }
  });

  el.goalList.addEventListener("click", function (ev) {
    var btn = ev.target.closest("[data-act]");
    if (!btn || btn.disabled) return;
    var card = btn.closest(".goal-item");
    if (!card) return;
    var i = parseInt(card.getAttribute("data-index"), 10);
    var goals = copyGoals();
    var goal = goals[i];
    if (!goal) return;
    var key = goalKey(goal);
    var act = btn.getAttribute("data-act");
    var j = parseInt(btn.getAttribute("data-step"), 10);

    // Opening and closing changes nothing stored, so either phone may.
    if (act === "open" || act === "close") {
      goalOpen[key] = act === "open";
      if (act === "close" && stepEditing && stepEditing.goal === key) stepEditing = null;
      renderGoals();
      return;
    }
    if (act === "step-edit") {
      stepEditing = { goal: key, index: j };
      renderGoals();
      var input = el.goalList.querySelector(".plan-editing .plan-edit-text");
      if (input) input.focus();
      return;
    }
    if (act === "edit") {
      goalEditing = key;
      stepEditing = null;
      renderGoals();
      return;
    }
    if (act === "edit-cancel") {
      goalEditing = null;
      renderGoals();
      return;
    }

    if (act === "edit-save") {
      var field = function (name) {
        var f = card.querySelector('[data-field="' + name + '"]');
        return f ? f.value : "";
      };
      var title = cleanText(field("title"), MAX_GOAL_TEXT);
      if (!title) {
        showToast("A goal needs a name");
        return;
      }
      if (goals.some(function (g, k) { return k !== i && g.title.toLowerCase() === title.toLowerCase(); })) {
        showToast("That goal is already there");
        return;
      }
      var start = field("start"), review = field("review");
      if (isDayKey(start) && isDayKey(review) && review < start) {
        showToast("The review comes after the start");
        return;
      }
      goal.title = title;
      goal.target = cleanText(field("target"), MAX_GOAL_TARGET);
      if (isDayKey(start)) goal.start = start; else delete goal.start;
      if (isDayKey(review)) goal.review = review; else delete goal.review;
      if (!goal.target) delete goal.target;
      if (goalOpen[key] !== undefined && title.toLowerCase() !== key) {
        goalOpen[title.toLowerCase()] = goalOpen[key];
      }
      goalEditing = null;
      saveGoals(goals);
      return;
    }

    if (act === "step-add") {
      addPlanStep(card, goals, i);
      return;
    }
    if (act === "step-save") {
      var li = btn.closest(".plan-step");
      var text = cleanText(li.querySelector(".plan-edit-text").value, MAX_STEP_TEXT);
      var at = li.querySelector(".plan-edit-at").value;
      if (!goal.plan[j]) return;
      stepEditing = null;
      if (!text) {
        goal.plan.splice(j, 1);
      } else {
        goal.plan[j].text = text;
        if (isClockTime(at)) goal.plan[j].at = at; else delete goal.plan[j].at;
      }
      saveGoals(goals);
      return;
    }
    if (act === "step-del") {
      if (!goal.plan[j]) return;
      goal.plan.splice(j, 1);
      stepEditing = null;
      saveGoals(goals);
      return;
    }
    if (act === "step-up" || act === "step-down") {
      var to = act === "step-up" ? j - 1 : j + 1;
      if (!goal.plan[j] || !goal.plan[to]) return;
      // Whatever has been typed into the step so far moves with it.
      var row = btn.closest(".plan-step");
      var typed = cleanText(row.querySelector(".plan-edit-text").value, MAX_STEP_TEXT);
      var typedAt = row.querySelector(".plan-edit-at").value;
      if (typed) goal.plan[j].text = typed;
      if (isClockTime(typedAt)) goal.plan[j].at = typedAt; else delete goal.plan[j].at;
      var keep = goal.plan[j];
      goal.plan[j] = goal.plan[to];
      goal.plan[to] = keep;
      stepEditing = { goal: key, index: to };
      saveGoals(goals);
      return;
    }

    if (act === "pause" || act === "done" || act === "resume") {
      goal.status = act === "resume" ? "active" : act === "pause" ? "paused" : "done";
      delete goalOpen[key];
      if (saveGoals(goals) && act !== "resume") {
        showToast(act === "done" ? "Done: " + goal.title : "Paused: " + goal.title);
      }
      return;
    }
    if (act === "del") {
      var gone = goals.splice(i, 1)[0];
      if (saveGoals(goals)) showToast("Removed: " + gone.title);
      return;
    }
    if (act === "up" || act === "down") {
      var k = act === "up" ? i - 1 : i + 1;
      if (!goals[k]) return;
      var held = goals[i];
      goals[i] = goals[k];
      goals[k] = held;
      saveGoals(goals);
    }
  });

  // ---------- goals: weekly progress, read from the synced repository ----------

  // The diary chat writes goals-progress.json once a week: for each goal, a
  // week before the plan began, the latest week, and a line on how it is
  // going. This phone only ever reads it, and keeps its own copy so the
  // block is there with no signal. The copy is this phone's alone: never
  // synced, exported or shared.
  var PROGRESS_ROWS = [
    { key: "first_stretch_min", label: "First stretch", minutes: true },
    { key: "longest_min", label: "Longest stretch", minutes: true },
    { key: "nights_4h", label: "Nights with 4 h+" },
    { key: "night_feeds", label: "Night feeds" }
  ];

  function sanitiseProgressWeek(raw) {
    var week = { period: "", values: {} };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return week;
    week.period = cleanText(raw.period, 30);
    Object.keys(raw).slice(0, 12).forEach(function (k) {
      if (k === "period" || !/^[a-z0-9_]{1,40}$/.test(k)) return;
      var v = raw[k];
      if (typeof v === "number" && isFinite(v)) week.values[k] = v;
      else if (typeof v === "string" && cleanText(v, 20)) week.values[k] = cleanText(v, 20);
    });
    return week;
  }

  function sanitiseProgress(raw) {
    var out = { updatedAt: "", goals: {} };
    if (!raw || typeof raw !== "object" || !raw.goals || typeof raw.goals !== "object") return out;
    var at = new Date(String(raw.updatedAt || ""));
    if (!isNaN(at.getTime())) out.updatedAt = at.toISOString();
    Object.keys(raw.goals).slice(0, 20).forEach(function (id) {
      var g = raw.goals[id];
      if (!g || typeof g !== "object") return;
      out.goals[String(id).slice(0, 80)] = {
        baseline: sanitiseProgressWeek(g.baseline),
        latest: sanitiseProgressWeek(g.latest),
        note: cleanText(g.note, 200)
      };
    });
    return out;
  }

  function loadGoalsProgress() {
    try {
      var raw = JSON.parse(localStorage.getItem(GOALS_PROGRESS_KEY) || "null");
      if (raw && typeof raw === "object") return { sha: String(raw.sha || ""), data: sanitiseProgress(raw.data) };
    } catch (e) { /* read again on the next sync */ }
    return null;
  }

  var goalsProgress = loadGoalsProgress();

  function storeGoalsProgress(value) {
    goalsProgress = value;
    try {
      if (value) localStorage.setItem(GOALS_PROGRESS_KEY, JSON.stringify(value));
      else localStorage.removeItem(GOALS_PROGRESS_KEY);
    } catch (e) { /* shown from memory until the next sync */ }
  }

  // Keyed by the goal's id; a file written before the goal had one may use
  // its title instead.
  function progressFor(goal) {
    if (!goalsProgress || !goalsProgress.data) return null;
    var all = goalsProgress.data.goals;
    if (goal.id && all[goal.id]) return all[goal.id];
    var t = goal.title.toLowerCase();
    var key = Object.keys(all).filter(function (k) { return k.toLowerCase() === t; })[0];
    return key ? all[key] : null;
  }

  function progressValue(row, v) {
    if (v === undefined || v === null || v === "") return "—";
    if (row && row.minutes && typeof v === "number") {
      var m = Math.round(v);
      return Math.floor(m / 60) + " h " + pad2(m % 60);
    }
    if (typeof v === "string" && /^\d+\/\d+$/.test(v)) return v.replace("/", " of ");
    return String(v);
  }

  function goalProgressHtml(goal) {
    var p = progressFor(goal);
    if (!p) return "";
    var keys = PROGRESS_ROWS.map(function (r) { return r.key; });
    var extra = Object.keys(p.baseline.values).concat(Object.keys(p.latest.values)).filter(function (k, n, all) {
      return keys.indexOf(k) === -1 && all.indexOf(k) === n;
    });
    var rows = PROGRESS_ROWS.filter(function (r) {
      return r.key in p.baseline.values || r.key in p.latest.values;
    }).concat(extra.map(function (k) {
      var label = k.replace(/_/g, " ");
      return { key: k, label: label.charAt(0).toUpperCase() + label.slice(1) };
    }));
    var updated = goalsProgress.data.updatedAt
      ? "updated " + shortDayMonth(dayKeyOf(new Date(goalsProgress.data.updatedAt))) : "";
    var html = '<div class="goal-sub goal-progress-head"><span>Progress</span><span>' + escapeHtml(updated) + '</span></div>' +
      '<div class="goal-progress">';
    if (rows.length) {
      html += '<table><tr><th></th><th>' + escapeHtml(p.baseline.period || "Before") + '</th><th>' +
        escapeHtml(p.latest.period || "Latest") + '</th></tr>' +
        rows.map(function (r) {
          var a = progressValue(r, p.baseline.values[r.key]);
          var b = progressValue(r, p.latest.values[r.key]);
          return '<tr><td>' + escapeHtml(r.label) + '</td><td' + (a === "—" ? ' class="pg-wait"' : '') + '>' + escapeHtml(a) +
            '</td><td' + (b === "—" ? ' class="pg-wait"' : '') + '>' + escapeHtml(b) + '</td></tr>';
        }).join("") + '</table>';
    }
    if (p.note) html += '<p class="goal-progress-note">' + escapeHtml(p.note) + '</p>';
    return html + '</div>';
  }

  // Once per sync, from the listing of the repository's top folder that the
  // sync already asks for: nothing is fetched unless the file changed, and a
  // file that has gone takes the block with it.
  function syncGoalsProgress(config, listing) {
    if (!listing) return Promise.resolve();
    var sha = listing.progressSha || null;
    if (!sha) {
      if (goalsProgress) {
        storeGoalsProgress(null);
        if (!el.screenGoals.hidden) renderGoals();
      }
      return Promise.resolve();
    }
    if (goalsProgress && goalsProgress.sha === sha) return Promise.resolve();
    return getRemoteFile(config, GOALS_PROGRESS_PATH).then(function (got) {
      if (!got) return;
      var parsed = null;
      try { parsed = JSON.parse(got.text); } catch (e) { return; }
      storeGoalsProgress({ sha: got.sha || sha, data: sanitiseProgress(parsed) });
      if (!el.screenGoals.hidden) renderGoals();
    });
  }

  // ---------- goals: a plan proposed by the diary chat ----------

  // goals-plan.json: { updatedAt, note, items: [cards as in goals.items] }.
  // Kept here once read, with the sha it came with and the last sha somebody
  // on this phone answered — applied or ignored — so the same file is never
  // offered twice and a changed one is offered afresh. This phone's alone:
  // never synced, exported or shared.
  function loadGoalsPlan() {
    try {
      var raw = JSON.parse(localStorage.getItem(GOALS_PLAN_KEY) || "null");
      if (raw && typeof raw === "object") {
        return { sha: String(raw.sha || ""), answered: String(raw.answered || ""),
          data: raw.data ? sanitiseGoalsPlan(raw.data) : null };
      }
    } catch (e) { /* read again on the next sync */ }
    return { sha: "", answered: "", data: null };
  }

  function sanitiseGoalsPlan(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var items = sanitiseGoals(raw.items);
    if (!items.length) return null;
    var at = new Date(String(raw.updatedAt || ""));
    return { items: items, note: cleanText(raw.note, 200),
      updatedAt: isNaN(at.getTime()) ? "" : at.toISOString() };
  }

  var goalsPlan = loadGoalsPlan();

  function storeGoalsPlan() {
    try {
      localStorage.setItem(GOALS_PLAN_KEY, JSON.stringify(goalsPlan));
    } catch (e) { /* offered from memory until the next sync */ }
  }

  // Something to offer: a plan read and not yet answered, on a phone that
  // may change the goals.
  function goalsPlanWaiting() {
    return !!(goalsPlan.data && goalsPlan.sha && goalsPlan.sha !== goalsPlan.answered && canEditGoals());
  }

  function syncGoalsPlan(config, listing) {
    if (!listing) return Promise.resolve();
    var sha = listing.planSha || null;
    var redraw = function () {
      if (!el.screenGoals.hidden) renderGoals();
      renderGoalsPlanBanner();
    };
    if (!sha) {
      if (goalsPlan.data) {
        goalsPlan.data = null;
        goalsPlan.sha = "";
        storeGoalsPlan();
        redraw();
      }
      return Promise.resolve();
    }
    if (goalsPlan.sha === sha) return Promise.resolve();
    return getRemoteFile(config, GOALS_PLAN_PATH).then(function (got) {
      if (!got) return;
      var parsed = null;
      try { parsed = JSON.parse(got.text); } catch (e) { parsed = null; }
      goalsPlan.sha = got.sha || sha;
      goalsPlan.data = sanitiseGoalsPlan(parsed);
      storeGoalsPlan();
      redraw();
    });
  }

  function goalsPlanSummary(goal) {
    var bits = [];
    if (goal.status !== "active") bits.push(goal.status);
    if (goal.plan.length) bits.push(goal.plan.length + (goal.plan.length === 1 ? " step" : " steps"));
    return goal.title + (bits.length ? " — " + bits.join(", ") : "");
  }

  function renderGoalsPlanOffer() {
    var waiting = goalsPlanWaiting();
    el.goalPlanOffer.hidden = !waiting;
    if (!waiting) return;
    var d = goalsPlan.data;
    el.goalPlanWhen.textContent = d.updatedAt ? "written " + shortDayMonth(dayKeyOf(new Date(d.updatedAt))) : "";
    el.goalPlanList.innerHTML = d.items.map(function (g) {
      return '<li>' + escapeHtml(goalsPlanSummary(g)) + '</li>';
    }).join("");
    el.goalPlanNote.hidden = !d.note;
    el.goalPlanNote.textContent = d.note;
  }

  function renderGoalsPlanBanner() {
    el.goalPlanBanner.hidden = !goalsPlanWaiting();
  }

  // Taken as the goals in full, in its order, and signed by this phone like
  // any change made here. A goal already here under the same title keeps its
  // id when the plan gives none, so the weekly progress still finds it.
  function applyGoalsPlan() {
    if (!goalsPlanWaiting()) return;
    var have = {};
    routineGoals().forEach(function (g) { if (g.id) have[g.title.toLowerCase()] = g.id; });
    var items = JSON.parse(JSON.stringify(goalsPlan.data.items)).map(function (g) {
      if (!g.id && have[g.title.toLowerCase()]) g.id = have[g.title.toLowerCase()];
      delete g.updatedAt;
      delete g.by;
      return g;
    });
    var answered = goalsPlan.sha;
    if (!saveGoals(items)) return;
    goalOpen = {};
    goalEditing = null;
    stepEditing = null;
    goalsPlan.answered = answered;
    storeGoalsPlan();
    renderGoals();
    renderGoalsPlanBanner();
    showToast("Plan applied");
  }

  function ignoreGoalsPlan() {
    goalsPlan.answered = goalsPlan.sha;
    storeGoalsPlan();
    renderGoals();
    renderGoalsPlanBanner();
  }

  el.goalPlanApply.addEventListener("click", applyGoalsPlan);
  el.goalPlanIgnore.addEventListener("click", ignoreGoalsPlan);
  function openGoals() {
    showScreen("goals");
    renderGoals();
  }

  el.goalsOpenBtn.addEventListener("click", openGoals);
  el.goalsBack.addEventListener("click", function () { showScreen("main"); });
  el.goalPlanBanner.addEventListener("click", openGoals);

  // ---------- goals: tonight's plan ----------

  // Every timed step of every goal still being worked on, as moments of the
  // plan day now under way: from six in the morning to six the next.
  function planStepsToday(now) {
    var day = dayKeyDate(planDayKey(now));
    var out = [];
    routineGoals().forEach(function (goal) {
      if (goal.status !== "active") return;
      if (goal.start && planDayKey(now) < goal.start) return;
      goal.plan.forEach(function (step) {
        if (!step.at) return;
        var mins = clockMinutes(step.at);
        var at = new Date(day.getFullYear(), day.getMonth(), day.getDate() +
          (mins < PLAN_DAY_START_MIN ? 1 : 0), Math.floor(mins / 60), mins % 60);
        out.push({ goal: goal, step: step, at: at, order: (mins - PLAN_DAY_START_MIN + 1440) % 1440 });
      });
    });
    out.sort(function (a, b) { return a.order - b.order; });
    var shift = tonightShiftFor(now);
    if (shift) {
      out.forEach(function (r) {
        r.planned = r.at;
        r.at = new Date(+r.at + shift * MS_MIN);
      });
    }
    return out;
  }

  // ---------- goals: tonight's plan, moved ----------

  // `{ day, mins, updatedAt, by }`: the plan day it is for, minutes earlier
  // (negative) or later, and who moved it when. The latest move wins on
  // either phone; nothing here is held by the goals' owner.
  function sanitiseTonightShift(raw) {
    var out = { day: "", mins: 0, updatedAt: "", by: "" };
    if (!raw || typeof raw !== "object") return out;
    var mins = Math.round(Number(raw.mins));
    if (!isDayKey(raw.day) || !isFinite(mins)) return out;
    out.day = raw.day;
    out.mins = Math.max(-MAX_TONIGHT_SHIFT, Math.min(MAX_TONIGHT_SHIFT, mins));
    out.updatedAt = typeof raw.updatedAt === "string" && !isNaN(Date.parse(raw.updatedAt))
      ? new Date(raw.updatedAt).toISOString() : "";
    out.by = cleanText(raw.by || "", 40);
    return out;
  }

  function loadTonightShift() {
    try {
      return sanitiseTonightShift(JSON.parse(localStorage.getItem(TONIGHT_SHIFT_KEY) || "null"));
    } catch (e) {
      return sanitiseTonightShift(null);
    }
  }

  var tonightShift = loadTonightShift();

  function storeTonightShift(next) {
    try {
      localStorage.setItem(TONIGHT_SHIFT_KEY, JSON.stringify(next));
    } catch (e) {
      showError("Couldn't save that change");
      return false;
    }
    tonightShift = next;
    // Steps the move has put behind us are not news; never nudge for them.
    planNudge.done = Math.max(planNudge.done, Date.now());
    savePlanNudge();
    return true;
  }

  // Minutes to move tonight's steps by, or 0 once that night is over.
  function tonightShiftFor(now) {
    return tonightShift.day && tonightShift.day === planDayKey(now) ? tonightShift.mins : 0;
  }

  function moveTonight(delta) {
    var now = new Date();
    var mins = delta === 0 ? 0 : tonightShiftFor(now) + delta;
    mins = Math.max(-MAX_TONIGHT_SHIFT, Math.min(MAX_TONIGHT_SHIFT, mins));
    if (!storeTonightShift({ day: planDayKey(now), mins: mins,
      updatedAt: new Date().toISOString(), by: loadAuthor() || "" })) return;
    scheduleSync();
    renderTonightPlan();
  }

  function formatShift(mins) {
    var sign = mins < 0 ? "−" : "+";
    var abs = Math.abs(mins);
    return sign + (abs >= 60 ? Math.floor(abs / 60) + "h" + (abs % 60 ? " " + (abs % 60) + "m" : "") : abs + "m");
  }

  // Newer than ours comes down; ours goes up while it is the newer one.
  function mergeTonightShift(raw) {
    var theirs = sanitiseTonightShift(raw);
    if (!theirs.updatedAt || theirs.updatedAt <= tonightShift.updatedAt) return false;
    return storeTonightShift(theirs);
  }

  function tonightShiftUnsent(raw) {
    if (!tonightShift.updatedAt) return false;
    return tonightShift.updatedAt > sanitiseTonightShift(raw).updatedAt;
  }

  // Per phone, and remembered: whether the card is opened out. Folded to one
  // line unless somebody on this phone has asked for more.
  function loadTonightOpen() {
    try { return localStorage.getItem(TONIGHT_OPEN_KEY) === "1"; } catch (e) { return false; }
  }

  var tonightOpen = loadTonightOpen();

  function renderTonightPlan() {
    var now = new Date();
    var rows = planStepsToday(now);
    // Out of the way until an hour before the first step of the plan day; it
    // then stays until the day ends at six in the morning.
    var showing = rows.length > 0 && +now >= +rows[0].at - TONIGHT_LEAD_MS;
    el.tonightPlan.hidden = !showing;
    if (!showing) return;
    var goals = [];
    rows.forEach(function (r) { if (goals.indexOf(r.goal) === -1) goals.push(r.goal); });
    var next = rows.filter(function (r) { return r.at > now; })[0];
    var sub = "";
    var shift = tonightShiftFor(now);
    if (!tonightOpen) {
      sub = next ? "next " + formatClockTime(next.at) : "done for tonight";
      if (shift) sub += " · " + formatShift(shift);
    } else if (goals.length === 1) {
      var g = goals[0];
      sub = g.title;
      var today = planDayKey(now);
      if (g.start && g.review && g.review > g.start) {
        var total = daysBetween(g.start, g.review);
        var n = daysBetween(g.start, today) + 1;
        sub += n <= total ? " · day " + n + " of " + total : " · review due";
      } else if (g.start) {
        sub += " · day " + (daysBetween(g.start, today) + 1);
      }
    } else {
      sub = goals.length + " goals";
    }
    el.tonightPlanGoal.textContent = sub;
    el.tonightPlanArrow.textContent = tonightOpen ? "▾" : "▸";
    el.tonightPlanToggle.setAttribute("aria-expanded", tonightOpen ? "true" : "false");
    el.tonightPlanBody.hidden = !tonightOpen;
    el.tonightPlan.classList.toggle("tp-folded", !tonightOpen);
    el.tonightPlanList.innerHTML = rows.map(function (r) {
      var cls = r === next ? "tp-next" : r.at <= now ? "tp-past" : "";
      var tag = goals.length > 1 ? '<span class="tp-tag">' + escapeHtml(r.goal.title) + '</span>' : "";
      var inLine = r === next && r.at - now <= 3 * 60 * MS_MIN
        ? '<span class="tp-in">in ' + escapeHtml(formatDuration(r.at - now)) + '</span>' : "";
      var was = r.planned ? '<span class="tp-was">' + r.step.at + '</span>' : "";
      return '<li class="' + cls + '"><span class="tp-time">' + formatClockTime(r.at) + was + '</span>' +
        '<span class="tp-text">' + escapeHtml(r.step.text) + tag + '</span>' + inLine + '</li>';
    }).join("");
    el.tonightShiftState.textContent = shift
      ? "Moved " + formatShift(shift) + (tonightShift.by ? " by " + tonightShift.by : "")
      : "Running late or early?";
    el.tonightShiftReset.hidden = !shift;
    Array.prototype.forEach.call(el.tonightShiftBar.querySelectorAll("[data-shift]"), function (b) {
      var d = parseInt(b.getAttribute("data-shift"), 10);
      b.disabled = d < 0 ? shift <= -MAX_TONIGHT_SHIFT : shift >= MAX_TONIGHT_SHIFT;
    });
  }

  el.tonightShiftBar.addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (!b || b.disabled) return;
    if (b === el.tonightShiftReset) { moveTonight(0); return; }
    var d = parseInt(b.getAttribute("data-shift"), 10);
    if (isFinite(d)) moveTonight(d);
  });

  el.tonightPlanToggle.addEventListener("click", function () {
    tonightOpen = !tonightOpen;
    try { localStorage.setItem(TONIGHT_OPEN_KEY, tonightOpen ? "1" : "0"); } catch (e) { /* only a convenience */ }
    renderTonightPlan();
  });
  el.tonightPlanGoals.addEventListener("click", openGoals);

  // ---------- goals: a nudge at each timed step ----------

  // Per phone, like the nap nudge, and off until somebody asks for it.
  // `done` is the latest step time already nudged for, so a step is never
  // announced twice and turning it on never announces the ones gone by.
  function loadPlanNudge() {
    try {
      var raw = JSON.parse(localStorage.getItem(PLAN_NUDGE_KEY) || "null");
      if (raw && typeof raw === "object") {
        return { on: raw.on === true, done: typeof raw.done === "number" ? raw.done : 0 };
      }
    } catch (e) { /* off */ }
    return { on: false, done: 0 };
  }

  var planNudge = loadPlanNudge();

  function savePlanNudge() {
    try {
      localStorage.setItem(PLAN_NUDGE_KEY, JSON.stringify(planNudge));
    } catch (e) {
      showError("Couldn't save that setting");
    }
  }

  function renderPlanNudge() {
    el.planNudgeOn.checked = planNudge.on;
    var line = "";
    if (planNudge.on) {
      if (!remindCanNotify()) {
        line = isStandalone() ? "This browser cannot show notifications."
          : "Add the app to your Home Screen — a tab in Safari cannot show notifications.";
      } else if (!remindAllowed()) {
        line = "Notifications are not allowed yet. Turn them on for this app in iOS Settings.";
      } else if (!routineGoals().some(function (g) {
        return g.status === "active" && g.plan.some(function (st) { return st.at; });
      })) {
        line = "No step has a time yet — give one a time and it will nudge you then.";
      } else if (!noiseOn) {
        line = "With the screen off this needs Standby on, the same as the nap nudge above.";
      } else {
        line = "Ready.";
      }
    }
    el.planNudgeState.hidden = !line;
    el.planNudgeState.textContent = line;
  }

  function checkPlanNudge() {
    if (!planNudge.on || !remindAllowed()) return;
    var now = new Date();
    var due = planStepsToday(now).filter(function (r) {
      return +r.at <= +now && +r.at > planNudge.done;
    });
    if (!due.length) return;
    var last = due[due.length - 1];
    planNudge.done = +last.at;
    savePlanNudge();
    if (+now - +last.at > REMIND_STALE_MS) return;
    try {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification("🎯 " + formatClockTime(last.at) + " — " + last.goal.title, {
          body: last.step.text,
          tag: "plan-step",
          renotify: true,
          icon: NOTIFY_ICON,
          badge: NOTIFY_ICON
        });
      }).catch(function () { /* the card on the main screen still says it */ });
    } catch (e) { /* the card on the main screen still says it */ }
  }

  el.planNudgeOn.addEventListener("change", function () {
    planNudge.on = el.planNudgeOn.checked;
    planNudge.done = Date.now();
    savePlanNudge();
    if (planNudge.on && !remindAllowed()) {
      askToNotify(function () {
        planNudge.on = false;
        savePlanNudge();
        renderPlanNudge();
      });
    }
    renderPlanNudge();
  });

  el.goalClaim.addEventListener("click", function () {
    var act = el.goalClaim.getAttribute("data-act");
    var me = loadAuthor();
    if (act === "release") {
      disarmGoalTake();
      if (saveGoalsRecord(routineGoals(), "")) showToast("Either phone can change the goals");
      return;
    }
    // Owning them needs a name the other phone can show and check against.
    if (!me) {
      showError("Put your name under ⚙️ Settings → This phone first");
      return;
    }
    // Taking them from another phone deserves a second thought; this app has
    // no dialogs, so the button asks for the second tap itself.
    if (act === "take" && !goalTakeArmed) {
      el.goalClaim.classList.add("armed");
      goalTakeArmed = setTimeout(function () { disarmGoalTake(); renderGoals(); }, 5000);
      renderGoals();
      return;
    }
    disarmGoalTake();
    if (saveGoalsRecord(routineGoals(), me)) showToast("Goals are set from this phone now");
  });

  function updateRoutineSlot(index, field, value) {
    var next = { on: routine.on, slots: routine.slots.map(function (s) {
      return { time: s.time, until: s.until, kind: s.kind };
    }) };
    if (!next.slots[index]) return;
    if (field === "until" && !value) delete next.slots[index].until;
    else if (!isClockTime(value)) return;
    else next.slots[index][field] = value;
    if (!saveRoutine(next)) return;
    renderRoutineScreen();
    renderRoutineNow();
    renderRoutineStrip();
  }

  // ---------- measurements ----------

  function measureLine(event) {
    var value = measureValueOf(event);
    if (value === null) return "";
    var text = formatMeasure(event.type, value, measureUnitOf(event));
    if (event.type === "weight") text += " · " + formatImperial(value);
    var label = measureLabelOf(event);
    return label ? label + " " + text : text;
  }

  function signed(delta, digits, unit) {
    // Round to the precision that suits the measurement, then drop the
    // padding: "+1.3 cm", not "+1.30 cm".
    var rounded = Number(delta.toFixed(digits));
    var sign = rounded > 0 ? "+" : "";
    return sign + String(rounded) + unit;
  }

  function renderMeasureCards() {
    el.measureCards.innerHTML = "";
    MEASURE_ORDER.forEach(function (type) {
      if (MEASURES[type].freeform) {
        // One card per thing the parent has named, rather than one for all.
        knownMeasureLabels().forEach(function (known) {
          renderMeasureCard(type, measurementsOf(type, known.label), known.label);
        });
        return;
      }
      renderMeasureCard(type, measurementsOf(type), "");
    });
  }

  function renderMeasureCard(type, list, freeLabel) {
    var meta = MEASURES[type];
    var heading = freeLabel || meta.label;
    var card = document.createElement("div");
    card.className = "measure-card" + (list.length ? "" : " is-empty");

    if (!list.length) {
      card.innerHTML =
        '<span class="m-icon">' + meta.icon + '</span>' +
        '<div class="m-body">' +
          '<div class="m-label">' + escapeHtml(heading) + '</div>' +
          '<div class="m-value">Nothing recorded yet</div>' +
        '</div>';
      el.measureCards.appendChild(card);
      return;
    }

    var latest = list[list.length - 1];
    var value = measureValueOf(latest);
    var when = new Date(latest.time);
    var subParts = [];

    var age = ageDaysAt(latest.time);
    subParts.push(formatDateHeader(when) + (age !== null ? " · " + formatAge(age) : ""));

    if (list.length > 1) {
      var previous = measureValueOf(list[list.length - 2]);
      var delta = value - previous;
      var digits = type === "weight" ? 0 : (meta.freeform ? 2 : 1);
      var freeUnit = measureUnitOf(latest);
      var unit = type === "weight" ? " g" : (freeUnit ? " " + freeUnit : (meta.unit ? " " + meta.unit : ""));
      var cls = delta >= 0 ? "m-up" : "m-down";
      subParts.push('<span class="' + cls + '">' + escapeHtml(signed(delta, digits, unit)) + '</span> since last');

      // Grams a day is the figure a midwife or health visitor actually asks
      // for, and it is not something you can do in your head from "+300 g"
      // and two dates. Weight only: nobody quotes a daily rate for a head.
      //
      // Needs about a day between the two weighings to mean anything - the
      // same baby weighed twice in an afternoon would otherwise be reported
      // as gaining a kilo a day.
      var previousAt = +new Date(list[list.length - 2].time);
      var gapMs = when.getTime() - previousAt;
      if (type === "weight" && gapMs >= WEIGHT_RATE_MIN_GAP) {
        var perDay = delta / (gapMs / MS_DAY);
        subParts.push(escapeHtml(signed(perDay, 0, " g")) + " a day");
      }
    }

    // Weight against birth weight is what gets watched in the first weeks.
    if (type === "weight") {
      var birth = measureValueOf(list[0]);
      if (list.length > 1 && birth) {
        var pct = ((value - birth) / birth) * 100;
        subParts.push(signed(pct, 1, "%") + " of birth weight");
      }
    }

    card.innerHTML =
      '<span class="m-icon">' + meta.icon + '</span>' +
      '<div class="m-body">' +
        '<div class="m-label">' + escapeHtml(heading) + '</div>' +
        '<div class="m-value">' + escapeHtml(
            freeLabel ? formatMeasure(type, value, measureUnitOf(latest)) : measureLine(latest)
          ) + '</div>' +
        '<div class="m-sub">' + subParts.join(" · ") + '</div>' +
      '</div>';
    el.measureCards.appendChild(card);
  }

  function renderMeasurements() {
    el.measureToggleText.textContent = measureOpen ? "Hide measurements" : "Measurements";
    el.measurePanel.hidden = !measureOpen;
    if (measureOpen) renderMeasureCards();
  }

  // The sleeps that could not be paired off. analyzeSleep already spots them
  // one by one for the history; this is only about being able to find them,
  // which until now meant scrolling the whole log looking for a warning.
  //
  // The sleep in progress is deliberately not here: an unclosed sleep that is
  // simply still going is not a mistake, and the banner above already says so
  // once it has run improbably long.
  var FIXUPS_SHOWN = 5;

  function unpairedSleeps() {
    var warnings = analyzeSleep().warningById;
    return sortedByTimeDesc(liveEvents().filter(function (e) {
      return Object.prototype.hasOwnProperty.call(warnings, e.id);
    })).map(function (e) {
      return { id: e.id, type: e.type, time: e.time, warning: warnings[e.id] };
    });
  }

  function renderFixUps() {
    var list = unpairedSleeps();
    el.fixUps.hidden = !list.length;
    el.fixUpList.innerHTML = "";
    if (!list.length) return;

    list.slice(0, FIXUPS_SHOWN).forEach(function (item) {
      var when = new Date(item.time);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fixup-item";
      btn.setAttribute("data-fix", item.id);
      btn.innerHTML =
        '<span class="fixup-icon">' + eventTypeIcon(item.type) + '</span>' +
        '<span class="fixup-body">' +
          '<span class="fixup-when">' + escapeHtml(formatDateShort(when) + " · " + formatClockTime(when)) + '</span>' +
          '<span class="fixup-what">' + escapeHtml(item.warning) + '</span>' +
        '</span>';
      el.fixUpList.appendChild(btn);
    });

    var hidden = list.length - FIXUPS_SHOWN;
    el.fixUpMore.hidden = hidden <= 0;
    if (hidden > 0) {
      el.fixUpMore.textContent = "and " + hidden + (hidden === 1 ? " more" : " more") +
        " further back in the history";
    }
  }

  function renderGettingStarted() {
    el.gettingStarted.hidden = liveEvents().length > 0;
  }

  function renderTempBanner() {
    var temps = measurementsOf("temp");
    var latest = temps.length ? temps[temps.length - 1] : null;
    var concern = latest ? temperatureConcern(latest) : null;
    // Only while it is recent — an old reading is history, not a live worry.
    if (!concern || Date.now() - new Date(latest.time) > FEVER_BANNER_MAX_AGE) {
      el.tempBanner.hidden = true;
      return;
    }
    el.tempBannerLine.textContent = concern.headline + " (" + formatClockTime(new Date(latest.time)) + ")";
    el.tempBannerAdvice.textContent = concern.advice;
    el.tempBanner.hidden = false;
  }

  el.measureToggle.addEventListener("click", function () {
    measureOpen = !measureOpen;
    renderMeasurements();
  });

  document.querySelectorAll(".measure-add").forEach(function (btn) {
    btn.addEventListener("click", function () {
      startMeasurement(btn.getAttribute("data-measure"));
    });
  });

  // ---------- log ----------

  function groupByDay(descEvents) {
    var groups = [];
    var index = {};
    descEvents.forEach(function (e) {
      var d = new Date(e.time);
      var key = dayKeyOf(d);
      if (!index[key]) {
        index[key] = { key: key, date: d, events: [] };
        groups.push(index[key]);
      }
      index[key].events.push(e);
    });
    return groups;
  }

  function daySummary(group, analysis) {
    var feeds = 0;
    var fedMs = 0;
    var fedMl = 0;
    var diapers = 0;
    var wet = 0;
    var dirty = 0;
    var settleSum = 0;
    var settled = 0;
    group.events.forEach(function (e) {
      // Bedtime is what the rating is mostly about, so the day's line carries
      // only the evening's: sleeps that began from 18:00 up to 22:00.
      var settle = settleOf(e);
      if (settle) {
        var hour = new Date(e.time).getHours();
        if (hour >= SETTLE_EVENING_FROM && hour < SETTLE_EVENING_TO) {
          settleSum += settle;
          settled++;
        }
      }
      if (e.type === "feed") {
        feeds++;
        fedMs += (fedMinutesOf(e) || 0) * MS_MIN;
        fedMl += fedMlOf(e) || 0;
      }
      if (e.type !== "diaper") return;
      diapers++;
      var kind = nappyOf(e);
      if (kind === "wet" || kind === "both") wet++;
      if (kind === "dirty" || kind === "both") dirty++;
    });
    var dayStart = new Date(group.date);
    dayStart.setHours(0, 0, 0, 0);
    var sleepMs = sleepMsInRange(analysis, +dayStart, +daysOn(dayStart, 1), Date.now());
    // Wet-nappy counts are what a health visitor asks about, so surface them
    // once there is anything to show.
    var nappies = "🧷 " + diapers;
    if (wet || dirty) nappies += " (💧" + wet + " 💩" + dirty + ")";
    var feedLabel = "🍼 " + feeds;
    var fedParts = [];
    if (fedMs) fedParts.push(formatDuration(fedMs));
    if (fedMl) fedParts.push(fedMl + " ml");
    if (fedParts.length) feedLabel += " (" + fedParts.join(" · ") + ")";
    return feedLabel + " · " + nappies + " · 🌙 " + (sleepMs ? formatDuration(sleepMs) : "0m") +
      (settled ? " · settling " + (Math.round(settleSum / settled * 10) / 10).toFixed(1) + " (n=" + settled + ")" : "");
  }

  // ---------- statistics ----------

  // One row per calendar day, oldest first, so the chart reads left to
  // right the same way the clock does. Feeds and diapers come from a
  // single pass over the log; sleep reuses the same range math the sleep
  // banner and handover strip already use, so a nap that crosses
  // midnight is split the same way everywhere in the app.
  function statsRange(days) {
    var byDay = {};
    liveEvents().forEach(function (e) {
      var key = dayKeyOf(new Date(e.time));
      if (!byDay[key]) byDay[key] = { feeds: 0, diapers: 0 };
      if (e.type === "feed") byDay[key].feeds++;
      else if (e.type === "diaper") byDay[key].diapers++;
    });
    var analysis = analyzeSleep();
    var now = Date.now();
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var out = [];
    for (var i = days - 1; i >= 0; i--) {
      var dayStart = new Date(today);
      dayStart.setDate(dayStart.getDate() - i);
      var key = dayKeyOf(dayStart);
      var counts = byDay[key] || { feeds: 0, diapers: 0 };
      out.push({
        date: dayStart,
        feeds: counts.feeds,
        diapers: counts.diapers,
        sleepMs: sleepMsInRange(analysis, +dayStart, +daysOn(dayStart, 1), now),
        awakeMs: awakeMsInRange(analysis, +dayStart, +daysOn(dayStart, 1), now)
      });
    }
    return out;
  }

  // Hours and minutes run together, so "2h40" still fits over a bar a week
  // wide, where "2h 40m" did not and a rounded "3h" says nothing.
  function statsGapLabel(hours) {
    var mins = Math.round(hours * 60);
    var h = Math.floor(mins / 60), m = mins % 60;
    return h ? h + "h" + (m ? pad2(m) : "") : m + "m";
  }

  // ---------- sleep pattern ----------

  // Every day since the first sleep was logged, one thin row each, midnight
  // to midnight across: asleep, awake, and a hard settle. Seen together the
  // rows show what no single day does — the night drawing together and the
  // naps finding their hours. Nothing records crying as such, so a settle
  // rated about half an hour or longer stands in for it: that long, awake,
  // just before she went down. Anything quicker is not counted as crying.
  var PATTERN_OPEN_KEY = "baby-tracker-pattern-open";
  var PATTERN_CRY_MIN = [0, 0, 0, 30, 60, 120];
  var PATTERN_MAX_DAYS = 366;
  var patternPicked = null;

  function loadPatternOpen() {
    try { return localStorage.getItem(PATTERN_OPEN_KEY) === "1"; } catch (e) { return false; }
  }

  function savePatternOpen(open) {
    try { localStorage.setItem(PATTERN_OPEN_KEY, open ? "1" : "0"); } catch (e) { /* only a convenience */ }
  }

  // The stretches to draw, oldest first: { from, to, k } with k one of
  // sleep, awake or cry. A sleep still going, or a wake-up with nothing
  // after it, runs to now. Time in none of them is time nothing says
  // anything about, and is drawn as no data.
  function patternSpans(analysis, nowMs) {
    var out = [];
    analysis.awakeSessions.forEach(function (a) { out.push({ from: a.startMs, to: a.endMs, k: "awake" }); });
    if (analysis.awakeActive) {
      var w = +new Date(analysis.awakeActive.time);
      if (nowMs > w) out.push({ from: w, to: nowMs, k: "awake" });
    }
    analysis.sessions.forEach(function (x) { out.push({ from: x.startMs, to: x.endMs, k: "sleep" }); });
    if (analysis.active) {
      var a = +new Date(analysis.active.time);
      if (nowMs > a) out.push({ from: a, to: nowMs, k: "sleep" });
    }
    var ends = analysis.sessions.map(function (x) { return x.endMs; }).sort(function (p, q) { return p - q; });
    liveEvents().forEach(function (e) {
      if (e.type !== "sleep_start") return;
      var mins = PATTERN_CRY_MIN[settleOf(e) || 0];
      if (!mins) return;
      var at = +new Date(e.time);
      // Never back into the sleep before it.
      var floor = -Infinity;
      for (var i = ends.length - 1; i >= 0; i--) { if (ends[i] <= at) { floor = ends[i]; break; } }
      var from = Math.max(at - mins * MS_MIN, floor);
      if (at > from) out.push({ from: from, to: at, k: "cry" });
    });
    return out;
  }

  // One entry per day from the first with a sleep to today, each with its
  // own midnights — found on the calendar, so the day the clocks change is
  // drawn 23 or 25 hours wide in the same row width rather than spilling.
  function patternDays(spans, nowMs) {
    var first = Infinity;
    spans.forEach(function (x) { if (x.k === "sleep" && x.from < first) first = x.from; });
    if (first === Infinity) return [];
    var today = new Date(nowMs);
    today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    var start = new Date(first);
    start = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    var oldest = daysOn(today, -(PATTERN_MAX_DAYS - 1));
    if (start < oldest) start = oldest;
    var days = [];
    for (var d = start; d <= today; d = daysOn(d, 1)) {
      var to = daysOn(d, 1);
      var row = { date: d, from: +d, to: +to, spans: [], sleep: 0, awake: 0, cry: 0 };
      spans.forEach(function (x) {
        var a = Math.max(x.from, row.from), b = Math.min(x.to, row.to);
        if (b > a) row.spans.push({ from: a, to: b, k: x.k });
      });
      days.push(row);
    }
    // Totals: crying is time awake, so it comes out of awake rather than
    // being counted twice.
    days.forEach(function (row) {
      row.spans.forEach(function (x) { row[x.k] += x.to - x.from; });
      row.awake = Math.max(0, row.awake - row.cry);
    });
    return days;
  }

  // The label at the start of a stretch of rows: weeks while there are few
  // enough rows for a label every seven, months after that; her age when a
  // birth date is set, the calendar when not.
  function patternLabel(row, i, weekly) {
    var age = ageDaysAt(row.from);
    if (weekly) {
      if (age === 0) return "Birth";
      if (age !== null && age > 0) return age % 7 === 0 ? "Wk " + (age / 7) : "";
      return i % 7 === 0 ? row.date.getDate() + " " + MONTHS[row.date.getMonth()].slice(0, 3) : "";
    }
    if (age === 0) return "Birth";
    if (age !== null && age > 0) {
      var month = Math.floor(age / 30.44);
      return Math.floor((age - 1) / 30.44) !== month ? "Mo " + month : "";
    }
    return row.date.getDate() === 1 || i === 0 ? MONTHS[row.date.getMonth()].slice(0, 3) : "";
  }

  function patternSvg(days) {
    var WIDTH = 320, LEFT = 38, RIGHT = 4, TOP = 6, AXIS = 16;
    var plotW = WIDTH - LEFT - RIGHT;
    var rowH = Math.max(3, Math.min(12, Math.floor(420 / days.length)));
    var gap = rowH >= 6 ? 1 : 0;
    var height = TOP + days.length * rowH + AXIS;
    var weekly = days.length <= 70;
    var r1 = function (n) { return Math.round(n * 10) / 10; };
    var out = ['<svg class="ho-svg pattern-svg" id="patternSvg" viewBox="0 0 ' + WIDTH + ' ' + height +
      '" shape-rendering="crispEdges" role="img" aria-label="Sleep pattern, one row per day for ' +
      days.length + ' days">'];
    days.forEach(function (row, i) {
      var y = TOP + i * rowH;
      var span = row.to - row.from;
      out.push('<rect class="pt-none" x="' + LEFT + '" y="' + y + '" width="' + plotW + '" height="' + (rowH - gap) + '"/>');
      ["awake", "sleep", "cry"].forEach(function (k) {
        row.spans.forEach(function (x) {
          if (x.k !== k) return;
          // Both ends rounded the same way, so a sleep and the waking that
          // follows it meet exactly instead of leaving a hairline between.
          var x0 = r1(LEFT + plotW * (x.from - row.from) / span);
          var x1 = r1(LEFT + plotW * (x.to - row.from) / span);
          var w = Math.max(0.6, r1(x1 - x0));
          out.push('<rect class="pt-' + k + '" x="' + x0 + '" y="' + y + '" width="' + w + '" height="' + (rowH - gap) + '"/>');
        });
      });
      var label = patternLabel(row, i, weekly);
      if (label) {
        out.push('<text class="ho-tick" x="' + (LEFT - 4) + '" y="' + (y + Math.min(rowH, 8)) + '" text-anchor="end">' + escapeHtml(label) + '</text>');
        out.push('<line class="pt-mark" x1="' + LEFT + '" y1="' + y + '" x2="' + (LEFT + plotW) + '" y2="' + y + '"/>');
      }
      if (patternPicked === dayKeyOf(row.date)) {
        out.push('<rect class="pt-picked" x="' + (LEFT - 0.5) + '" y="' + (y - 0.5) + '" width="' + (plotW + 1) + '" height="' + rowH + '"/>');
      }
    });
    var bottom = TOP + days.length * rowH;
    [6, 12, 18].forEach(function (h) {
      var x = r1(LEFT + plotW * h / 24);
      out.push('<line class="pt-grid" x1="' + x + '" y1="' + TOP + '" x2="' + x + '" y2="' + bottom + '"/>');
    });
    // The hours along the bottom, every two — as many as fit at phone width.
    for (var h = 0; h <= 24; h += 2) {
      var hx = r1(LEFT + plotW * h / 24);
      out.push('<line class="pt-tick" x1="' + hx + '" y1="' + bottom + '" x2="' + hx + '" y2="' + (bottom + 3) + '"/>');
      out.push('<text class="ho-tick" x="' + hx + '" y="' + (bottom + 12) + '" text-anchor="' +
        (h === 0 ? "start" : h === 24 ? "end" : "middle") + '">' + h + '</text>');
    }
    out.push('</svg>');
    return { html: out.join(""), top: TOP, rowH: rowH, height: height };
  }

  // Share of the logged time she spent asleep — logged, not of 24 hours, so
  // a day half written down does not read as a day half slept.
  function patternShare(rows) {
    var sleep = 0, known = 0;
    rows.forEach(function (r) { sleep += r.sleep; known += r.sleep + r.awake + r.cry; });
    return known >= MS_HOUR * 12 * rows.length / 2 && known ? Math.round(sleep / known * 100) : null;
  }

  function patternDayLine(row) {
    var parts = [formatDateShort(row.date) + ":",
      "asleep " + formatDuration(row.sleep), "· awake " + formatDuration(row.awake)];
    if (row.cry) parts.push("· hard settling " + formatDuration(row.cry));
    return parts.join(" ");
  }

  var patternLayout = null;

  function renderPattern() {
    var open = loadPatternOpen();
    el.patternToggle.setAttribute("aria-expanded", open ? "true" : "false");
    el.patternBody.hidden = !open;
    if (!open) return;
    var now = Date.now();
    var days = patternDays(patternSpans(analyzeSleep(), now), now);
    if (!days.length) {
      patternLayout = null;
      el.patternChart.innerHTML = '<p class="data-hint">Needs a sleep logged, with its wake-up.</p>';
      el.patternSummary.textContent = "";
      el.patternDay.textContent = "";
      return;
    }
    var drawn = patternSvg(days);
    patternLayout = { days: days, top: drawn.top, rowH: drawn.rowH, height: drawn.height };
    el.patternChart.innerHTML = drawn.html;
    var first = patternShare(days.slice(0, 7));
    var last = patternShare(days.slice(-8, -1));
    el.patternSummary.textContent = days.length >= 14 && first !== null && last !== null
      ? "Asleep " + first + "% of the logged time in the first week, " + last + "% in the last seven full days."
      : days.length + (days.length === 1 ? " day" : " days") + " so far — the shape shows after a few weeks.";
    var picked = days.filter(function (r) { return dayKeyOf(r.date) === patternPicked; })[0];
    el.patternDay.textContent = picked ? patternDayLine(picked) : "Tap a row to see that day.";
  }

  el.patternToggle.addEventListener("click", function () {
    savePatternOpen(!loadPatternOpen());
    renderPattern();
  });
  el.patternChart.addEventListener("click", function (ev) {
    var svg = el.patternChart.querySelector("svg");
    if (!svg || !patternLayout) return;
    var box = svg.getBoundingClientRect();
    var y = (ev.clientY - box.top) * patternLayout.height / box.height;
    var i = Math.floor((y - patternLayout.top) / patternLayout.rowH);
    var row = patternLayout.days[Math.max(0, Math.min(patternLayout.days.length - 1, i))];
    var key = dayKeyOf(row.date);
    patternPicked = patternPicked === key ? null : key;
    renderPattern();
  });

  // ---------- feed → wake splits ----------

  // One row per wake-up, the way a run is read kilometre by kilometre: how
  // long since the last feed by the time she woke, split into the part she
  // spent awake after that feed and the part she spent asleep.
  //
  // The awake part is also what gives a missing feed away. A long gap with a
  // long sleep in it is a baby who slept well; a long gap with a short sleep
  // in it means hours awake and unfed before that sleep — far more often a
  // feed nobody wrote down. So each wake-up's awake part is weighed against
  // the same baby's own over the fortnight before it, which moves with her as
  // she grows where a fixed table by age would not.
  var SPLIT_BASE_DAYS = 14;
  // Fewer earlier wake-ups than this and there is no "usual" yet, so a plain
  // three hours awake and unfed stands in for one.
  var SPLIT_BASE_MIN = 5;
  var SPLIT_FALLBACK_MS = 3 * MS_HOUR;
  // Never flag anything within an hour of the usual, however steady she is:
  // a feed half an hour later than normal is a day, not a mistake.
  var SPLIT_SLACK_MS = 60 * MS_MIN;
  var SPLIT_RANGES = [
    { id: "today", label: "Today" },
    { id: "yesterday", label: "Yesterday" },
    { id: 7, label: "7 days" },
    { id: 14, label: "14 days" },
    { id: 30, label: "30 days" }
  ];
  var SPLIT_PARTS = [
    { id: "all", label: "Day and night" },
    { id: "day", label: "☀️ Day" },
    { id: "night", label: "🌙 Night" }
  ];
  var SPLITS_OPEN_KEY = "baby-tracker-splits-open";
  var splitRange = 7;
  var splitPart = "all";

  // Oldest first. A wake-up with no feed before it, or one a day and more
  // back, is not a split — the same rule as the card and the history.
  function feedWakeSplits() {
    var out = [];
    var lastFeed = null, fellAsleep = null;
    sortedByTimeAsc(liveEvents()).forEach(function (e) {
      var at = +new Date(e.time);
      if (e.type === "feed") { lastFeed = at; return; }
      if (e.type === "sleep_start") { fellAsleep = at; return; }
      if (e.type !== "sleep_end") return;
      var slept = fellAsleep !== null && fellAsleep < at ? fellAsleep : null;
      fellAsleep = null;
      if (lastFeed === null) return;
      var gap = at - lastFeed;
      if (gap < MS_MIN || gap > FED_GAP_MAX) return;
      // A feed given while she slept — a dream feed — leaves no awake part.
      var asleepFrom = slept === null ? null : Math.max(slept, lastFeed);
      var woke = new Date(at);
      out.push({
        id: e.id, wakeAt: at, feedAt: lastFeed, sleptAt: slept,
        gapMs: gap,
        sleepMs: slept === null ? null : at - slept,
        awakeMs: asleepFrom === null ? null : asleepFrom - lastFeed,
        night: isNightClock(woke.getHours() * 60 + woke.getMinutes()),
        suspect: false
      });
    });

    var lo = 0;
    out.forEach(function (s, i) {
      if (s.awakeMs === null) return;
      while (out[lo].wakeAt < s.wakeAt - SPLIT_BASE_DAYS * MS_DAY) lo++;
      var base = [];
      for (var j = lo; j < i; j++) if (out[j].awakeMs !== null) base.push(out[j].awakeMs);
      var limit = SPLIT_FALLBACK_MS;
      if (base.length >= SPLIT_BASE_MIN) {
        var mid = median(base);
        var spread = median(base.map(function (b) { return Math.abs(b - mid); }));
        limit = mid + Math.max(3 * spread, SPLIT_SLACK_MS);
      }
      s.suspect = s.awakeMs > limit;
    });
    return out;
  }

  function splitInPart(s) {
    return splitPart === "all" || (splitPart === "night") === s.night;
  }

  function splitDayStart(back) {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - back);
    return +d;
  }

  function splitRangeBounds() {
    if (splitRange === "today") return { from: splitDayStart(0), to: Infinity };
    if (splitRange === "yesterday") return { from: splitDayStart(1), to: splitDayStart(0) };
    return { from: splitDayStart(splitRange - 1), to: Infinity };
  }

  function loadSplitsOpen() {
    try { return localStorage.getItem(SPLITS_OPEN_KEY) !== "0"; } catch (e) { return true; }
  }

  function saveSplitsOpen(open) {
    try { localStorage.setItem(SPLITS_OPEN_KEY, open ? "1" : "0"); } catch (e) { /* only a convenience */ }
  }

  function renderSplitChips(box, list, current, pick) {
    box.innerHTML = "";
    list.forEach(function (item) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "ho-chip" + (item.id === current ? " on" : "");
      chip.textContent = item.label;
      chip.addEventListener("click", function () { pick(item.id); renderSplits(); });
      box.appendChild(chip);
    });
  }

  function splitTile(label, value, sub, cls) {
    return '<div class="sp-tile' + (cls ? " " + cls : "") + '"><span class="sp-tile-label">' + escapeHtml(label) +
      '</span><span class="sp-tile-value">' + escapeHtml(value) + '</span>' +
      (sub ? '<span class="sp-tile-sub">' + escapeHtml(sub) + '</span>' : "") + '</div>';
  }

  function splitWhen(at) {
    var d = new Date(at);
    return formatDateShort(d) + " " + formatClockTime(d);
  }

  function renderSplits() {
    var open = loadSplitsOpen();
    el.splitsToggle.setAttribute("aria-expanded", open ? "true" : "false");
    el.splitsBody.hidden = !open;
    if (!open) return;

    renderSplitChips(el.splitsRangeChips, SPLIT_RANGES, splitRange, function (id) { splitRange = id; });
    renderSplitChips(el.splitsPartChips, SPLIT_PARTS, splitPart, function (id) { splitPart = id; });

    var all = feedWakeSplits().filter(splitInPart);
    if (!all.length) {
      el.splitsTiles.innerHTML = '<p class="data-hint">Needs a feed and then a wake-up logged after it.</p>';
      el.splitsCharts.hidden = true;
      return;
    }
    el.splitsCharts.hidden = false;

    var bounds = splitRangeBounds();
    var shown = all.filter(function (s) { return s.wakeAt >= bounds.from && s.wakeAt < bounds.to; });
    var clean = shown.filter(function (s) { return !s.suspect; });
    var flagged = shown.length - clean.length;

    // ---- the figures ----
    // Median and the week's trend side by side on top; under them how long
    // the sleeps themselves ran, night and day apart.
    var tiles = [];
    tiles.push(clean.length
      ? splitTile("Median", formatDuration(median(clean.map(function (s) { return s.gapMs; }))),
        clean.length + (clean.length === 1 ? " wake-up" : " wake-ups"))
      : splitTile("Median", "—", "no wake-ups here"));
    // The last seven days against the seven before, whatever range is picked
    // above: a trend needs two weeks to compare, and "today" has one day.
    var weekOf = function (back) {
      var from = splitDayStart(back + 6), to = back ? splitDayStart(back - 1) : Infinity;
      return all.filter(function (s) { return !s.suspect && s.wakeAt >= from && s.wakeAt < to; })
        .map(function (s) { return s.gapMs; });
    };
    var trend = splitTrend(weekOf(0), weekOf(7));
    tiles.push(trend
      ? splitTile("This week", trend.text, "median vs the week before", trend.cls)
      : splitTile("This week", "—", "needs two weeks logged"));
    tiles.push(splitSleepTile(true, bounds));
    tiles.push(splitSleepTile(false, bounds));
    el.splitsTiles.innerHTML = tiles.join("") + (flagged
      ? '<p class="sp-flagged">⚠ ' + flagged + (flagged === 1 ? " wake-up looks" : " wake-ups look") +
        ' like a feed was missed — left out of the figures.</p>'
      : "");

    renderSplitList(shown, clean);
    renderSplitDays(all);
    renderSplitAges(all);
  }

  // This week's median against last week's, as "↑ +12m", or null while either
  // week has too little in it to have a median worth comparing.
  function splitTrend(thisWeek, lastWeek) {
    if (thisWeek.length < 3 || lastWeek.length < 3) return null;
    var diff = median(thisWeek) - median(lastWeek);
    if (Math.abs(diff) < MS_MIN) return { text: "= same", cls: "" };
    return diff > 0
      ? { text: "↑ +" + formatDuration(diff), cls: "sp-tile-up" }
      : { text: "↓ −" + formatDuration(-diff), cls: "sp-tile-down" };
  }

  // How long the sleeps ran that ended at night, or by day — the same split
  // by the clock of the wake-up the chips above use — over the range picked,
  // with this week's median against last week's underneath. Taken from every
  // logged sleep, not only those with a feed before them: how long she slept
  // does not depend on whether the feed was written down.
  function splitSleepTile(night, bounds) {
    var sessions = analyzeSleep().sessions.filter(function (x) {
      var end = new Date(x.endMs);
      return isNightClock(end.getHours() * 60 + end.getMinutes()) === night;
    });
    var within = function (from, to) {
      return sessions.filter(function (x) { return x.endMs >= from && x.endMs < to; })
        .map(function (x) { return x.endMs - x.startMs; });
    };
    var inRange = within(bounds.from, bounds.to);
    var trend = splitTrend(within(splitDayStart(6), Infinity), within(splitDayStart(13), splitDayStart(6)));
    var label = night ? "🌙 Night sleep" : "☀️ Day sleep";
    return '<div class="sp-tile' + (night ? " sp-tile-night" : " sp-tile-day") + '">' +
      '<span class="sp-tile-label">' + label + '</span>' +
      '<span class="sp-tile-value">' + (inRange.length ? escapeHtml(formatDuration(median(inRange))) : "—") + '</span>' +
      '<span class="sp-tile-sub">' + (inRange.length
        ? "median of " + inRange.length + (inRange.length === 1 ? " sleep" : " sleeps")
        : "none in this range") + '</span>' +
      '<span class="sp-tile-sub sp-tile-trend ' + (trend ? trend.cls : "") + '">' +
        (trend ? escapeHtml(trend.text) + " vs last week" : "needs two weeks logged") + '</span>' +
      '</div>';
  }

  // Newest first, under a heading per day, inside a box of its own height so
  // a month of ten wake-ups a day scrolls there instead of burying the charts.
  function renderSplitList(shown, clean) {
    if (!shown.length) {
      el.splitsList.innerHTML = '<p class="data-hint sp-empty">No wake-ups in this range.</p>';
      return;
    }
    // Scaled to the longest believable gap, so one forgotten feed does not
    // shrink every other bar to a sliver; a flagged one just runs full width.
    var scale = 0;
    (clean.length ? clean : shown).forEach(function (s) { scale = Math.max(scale, s.gapMs); });
    var pct = function (ms) { return Math.round(Math.min(1, ms / scale) * 1000) / 10; };

    var out = ['<div class="sp-row sp-row-head"><span>Woke</span><span>Slept</span>' +
      '<span class="sp-key"><i class="sp-k-awake"></i>awake <i class="sp-k-sleep"></i>asleep</span><span>No food</span></div>'];
    var lastKey = null;
    shown.slice().reverse().forEach(function (s) {
      var d = new Date(s.wakeAt);
      var key = dayKeyOf(d);
      if (key !== lastKey) {
        lastKey = key;
        var day = shown.filter(function (x) { return dayKeyOf(new Date(x.wakeAt)) === key && !x.suspect; });
        out.push('<p class="sp-day">' + escapeHtml(formatDateHeader(d)) +
          (day.length ? ' <span>· median ' + escapeHtml(formatDuration(median(day.map(function (x) { return x.gapMs; })))) + '</span>' : "") +
          '</p>');
      }
      var awake = s.awakeMs === null ? 0 : s.awakeMs;
      var awakeW = pct(awake), totalW = pct(s.gapMs);
      out.push('<div class="sp-row' + (s.suspect ? " sp-suspect" : "") + (s.night ? " sp-night" : "") +
        '" data-id="' + escapeHtml(s.id) + '">' +
        '<span class="sp-time">' + (s.night ? '<span class="sp-moon" aria-label="night">🌙</span> ' : "") + formatClockTime(d) + '</span>' +
        '<span class="sp-slept">' + (s.sleepMs === null ? "—" : escapeHtml(formatDuration(s.sleepMs))) + '</span>' +
        '<span class="sp-bar" title="' + escapeHtml("Fed " + formatClockTime(new Date(s.feedAt)) +
          (s.awakeMs === null ? "" : " · awake " + formatDuration(s.awakeMs) + " before sleeping")) + '">' +
        '<i class="sp-b-awake" style="width:' + awakeW + '%"></i>' +
        '<i class="sp-b-sleep" style="width:' + Math.max(0, Math.round((totalW - awakeW) * 10) / 10) + '%"></i></span>' +
        '<span class="sp-gap">' + escapeHtml(formatDuration(s.gapMs)) + '</span></div>');
      if (s.suspect) {
        out.push('<button type="button" class="sp-fix" data-id="' + escapeHtml(s.id) + '">⚠ ' +
          escapeHtml(formatDuration(s.awakeMs)) + ' awake and unfed before that sleep — feed not logged? Add it</button>');
      }
    });
    el.splitsList.innerHTML = out.join("");
    Array.prototype.forEach.call(el.splitsList.querySelectorAll(".sp-fix"), function (btn) {
      var split = shown.filter(function (s) { return s.id === btn.getAttribute("data-id"); })[0];
      btn.addEventListener("click", function () { startMissingFeed(split); });
    });
  }

  // The feed that was not logged most likely came just before that sleep —
  // feeding to sleep is the commonest way a baby goes down — so the form opens
  // there, on the five-minute grid behind it, for the real time to be set.
  function startMissingFeed(split) {
    if (!split) return;
    var at = new Date(split.sleptAt === null ? split.wakeAt : split.sleptAt);
    at.setMinutes(at.getMinutes() - (at.getMinutes() % MANUAL_STEP_MIN), 0, 0);
    showScreen("main");
    resetManualForm();
    openManualPanel();
    el.manualTitle.textContent = "Missing feed";
    el.manualType.value = "feed";
    syncManualFields();
    setManualTime(at);
    showManualNotice("Set to when the sleep began — change it to when the feed was.", true);
    el.manualPanel.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // The daily view the statistics screen had before this section existed,
  // now the median of each day's believable wake-ups. A week at the least, so
  // "Today" still has days around it to be read against.
  function renderSplitDays(all) {
    var days = typeof splitRange === "number" ? splitRange : 7;
    var rows = [];
    var every = [];
    for (var back = days - 1; back >= 0; back--) {
      var from = splitDayStart(back), to = back ? splitDayStart(back - 1) : Infinity;
      var gaps = all.filter(function (s) { return !s.suspect && s.wakeAt >= from && s.wakeAt < to; })
        .map(function (s) { return s.gapMs; });
      every = every.concat(gaps);
      rows.push({ date: new Date(from), v: gaps.length ? median(gaps) / MS_HOUR : 0 });
    }
    el.splitsDayChart.innerHTML = statsBarSvg(rows, function (r) { return r.v; }, "m-feed",
      every.length ? median(every) / MS_HOUR : 0, statsGapLabel);
  }

  // Every wake-up ever logged, across by the baby's age and up by how long she
  // had gone without food; the bigger the dot, the longer the sleep it ended.
  // The line through them is each week's median, which is the growth the
  // section is there to show. Flagged ones are hollow and kept off the line.
  function renderSplitAges(all) {
    var dob = dobDate();
    if (!dob) {
      el.splitsAgeChart.innerHTML = "";
      el.splitsWeeks.innerHTML = "";
      el.splitsAgeNote.textContent = "Add the date of birth under ⚙️ Settings to see this by age in weeks.";
      return;
    }
    var pts = all.map(function (s) {
      return { s: s, age: (s.wakeAt - +dob) / MS_DAY };
    }).filter(function (p) { return p.age >= 0; });
    if (!pts.length) {
      el.splitsAgeChart.innerHTML = "";
      el.splitsWeeks.innerHTML = "";
      el.splitsAgeNote.textContent = "Nothing logged since the date of birth yet.";
      return;
    }

    var WIDTH = 320, LEFT = 24, RIGHT = 6, TOP = 12, PLOT = 150, AXIS = 16;
    var plotW = WIDTH - LEFT - RIGHT;
    var minAge = pts[0].age, maxAge = pts[pts.length - 1].age;
    var x0 = Math.floor(minAge / 7) * 7;
    var x1 = Math.max(x0 + 7, Math.ceil((maxAge + 0.01) / 7) * 7);
    var topMs = 0;
    pts.forEach(function (p) { if (!p.s.suspect) topMs = Math.max(topMs, p.s.gapMs); });
    if (!topMs) pts.forEach(function (p) { topMs = Math.max(topMs, p.s.gapMs); });
    var yHours = Math.max(1, Math.ceil(topMs / MS_HOUR));
    var r1 = function (v) { return Math.round(v * 10) / 10; };
    var xOf = function (age) { return r1(LEFT + (age - x0) / (x1 - x0) * plotW); };
    var yOf = function (ms) { return r1(TOP + PLOT - Math.min(1, ms / (yHours * MS_HOUR)) * PLOT); };

    var out = ['<svg class="ho-svg" viewBox="0 0 ' + WIDTH + ' ' + (TOP + PLOT + AXIS) +
      '" role="img" aria-label="Time without food at each wake-up, by age in weeks">'];
    var yStep = yHours > 8 ? 2 : 1;
    for (var h = 0; h <= yHours; h += yStep) {
      var y = yOf(h * MS_HOUR);
      out.push('<line class="ho-grid" x1="' + LEFT + '" y1="' + y + '" x2="' + (LEFT + plotW) + '" y2="' + y + '"/>');
      out.push('<text class="ho-tick" x="' + (LEFT - 3) + '" y="' + r1(y + 3) + '" text-anchor="end">' + h + 'h</text>');
    }
    var weeks = (x1 - x0) / 7;
    var wStep = Math.max(1, Math.ceil(weeks / 8));
    for (var w = x0 / 7; w <= x1 / 7; w += wStep) {
      out.push('<text class="ho-tick" x="' + xOf(w * 7) + '" y="' + (TOP + PLOT + AXIS - 4) +
        '" text-anchor="middle">' + (w ? "w" + w : "birth") + '</text>');
    }
    pts.forEach(function (p) {
      var slept = p.s.sleepMs === null ? 0 : p.s.sleepMs / MS_HOUR;
      var r = r1(1.6 + Math.min(4.4, Math.sqrt(slept) * 1.8));
      out.push('<circle class="sp-dot ' + (p.s.suspect ? "sp-dot-suspect" : p.s.night ? "sp-dot-night" : "sp-dot-day") +
        '" cx="' + xOf(p.age) + '" cy="' + yOf(p.s.gapMs) + '" r="' + r + '"><title>' +
        escapeHtml(splitWhen(p.s.wakeAt) + " · " + formatDuration(p.s.gapMs) + " without food" +
          (p.s.sleepMs === null ? "" : " · slept " + formatDuration(p.s.sleepMs)) + (p.s.suspect ? " · feed not logged?" : "")) +
        '</title></circle>');
    });

    // Each week of age: its median, longest and count, for the line and the
    // table under it alike.
    var byWeek = {};
    pts.forEach(function (p) {
      if (p.s.suspect) return;
      var wk = Math.floor(p.age / 7);
      (byWeek[wk] = byWeek[wk] || []).push(p.s.gapMs);
    });
    var weekRows = Object.keys(byWeek).map(Number).sort(function (a, b) { return a - b; }).map(function (wk) {
      var g = byWeek[wk];
      return { week: wk, median: median(g), longest: Math.max.apply(null, g), n: g.length };
    });
    var line = weekRows.filter(function (r) { return r.n >= 3; }).map(function (r) {
      return xOf(r.week * 7 + 3.5) + "," + yOf(r.median);
    });
    if (line.length > 1) out.push('<polyline class="sp-median" points="' + line.join(" ") + '"/>');
    line.forEach(function (xy) {
      var c = xy.split(",");
      out.push('<circle class="sp-median-dot" cx="' + c[0] + '" cy="' + c[1] + '" r="2.2"/>');
    });
    out.push('</svg>');
    el.splitsAgeChart.innerHTML = out.join("");
    el.splitsAgeNote.textContent = "Every wake-up since birth. Up: time without food; bigger dot: longer sleep; " +
      "☀️ orange by day, 🌙 violet at night; the white line is each week's median. Hollow: a feed probably not logged.";

    el.splitsWeeks.innerHTML = '<table class="sp-weeks"><thead><tr><th>Age</th><th>Median</th><th>Longest</th><th>Wake-ups</th></tr></thead><tbody>' +
      weekRows.slice().reverse().slice(0, 8).map(function (r) {
        return '<tr><td>' + (r.week ? "Week " + r.week : "Week 0") + '</td><td>' + escapeHtml(formatDuration(r.median)) +
          '</td><td>' + escapeHtml(formatDuration(r.longest)) + '</td><td>' + r.n + '</td></tr>';
      }).join("") + '</tbody></table>';
  }

  el.splitsToggle.addEventListener("click", function () {
    saveSplitsOpen(!loadSplitsOpen());
    renderSplits();
  });

  // Plain counts, shown as they are; an average gets the one decimal place
  // the summary line already uses, so a bar and the dashed line it is read
  // against never disagree about how many places matter.
  function statsCountLabel(v) {
    return (v % 1 === 0) ? String(Math.round(v)) : v.toFixed(1);
  }

  // Minutes would crowd a bar barely wide enough for two digits, so this
  // stays deliberately rounded — the exact figure is still one tap away, in
  // the tooltip and in the summary line underneath.
  function statsHoursLabel(hours) {
    return Math.round(hours) + "h";
  }

  // A small hand-drawn bar chart, same reasoning as the handover strip a
  // little further down: no charting library, so it is drawn once here and
  // reused for all three counts. valueOf reads the number from a row; cls
  // picks the colour, from the same m-feed/m-diaper/m-sleep set the strip
  // already defines. avg draws as a dashed reference line — the one thing a
  // row of bare bars cannot say on its own is which of them are actually
  // above or below the run's own average. formatLabel turns a number into
  // the text drawn on a bar and on the average line alike.
  function statsBarSvg(rows, valueOf, cls, avg, formatLabel) {
    var WIDTH = 320, LEFT = 2, RIGHT = 2, TOP = 13, BARH = 60, AXIS = 14;
    var height = TOP + BARH + AXIS;
    var plotW = WIDTH - LEFT - RIGHT;
    var n = rows.length;
    var gap = n > 14 ? 1 : 3;
    var barW = (plotW - gap * (n - 1)) / n;
    var max = 1;
    rows.forEach(function (r) { max = Math.max(max, valueOf(r)); });
    // An outlier day, or a quiet run sitting well under it, can each put the
    // average outside the tallest bar's own range — the scale has to fit
    // whichever of the two reaches further.
    max = Math.max(max, avg);

    var out = ['<svg class="ho-svg" viewBox="0 0 ' + WIDTH + ' ' + height +
      '" role="img" aria-label="' + n + '-day chart, average ' + escapeHtml(formatLabel(avg)) + '">'];
    out.push('<line class="ho-rail" x1="' + LEFT + '" y1="' + (TOP + BARH) +
      '" x2="' + (LEFT + plotW) + '" y2="' + (TOP + BARH) + '"/>');

    if (avg > 0) {
      var avgY = TOP + BARH - (avg / max) * BARH;
      out.push('<line class="stats-avg" x1="' + LEFT + '" y1="' + (Math.round(avgY * 10) / 10) +
        '" x2="' + (LEFT + plotW) + '" y2="' + (Math.round(avgY * 10) / 10) + '"/>');
      // On a small plate of the panel's own colour: the average sits wherever
      // the numbers put it, which is sometimes exactly where the last bar's
      // own label already is, and two figures on top of each other are worse
      // than either alone.
      var avgText = "avg " + formatLabel(avg);
      var plateW = avgText.length * 4.2 + 4;
      var plateY = Math.round((avgY - 11) * 10) / 10;
      out.push('<rect class="stats-avg-plate" x="' + (Math.round((LEFT + plotW - plateW) * 10) / 10) +
        '" y="' + plateY + '" width="' + (Math.round(plateW * 10) / 10) + '" height="10" rx="2"/>');
      out.push('<text class="stats-avg-label" x="' + (LEFT + plotW - 2) + '" y="' + (Math.round((avgY - 3) * 10) / 10) +
        '" text-anchor="end">' + escapeHtml(avgText) + '</text>');
    }

    // Every label would collide past about ten bars, so only enough of
    // them are drawn to still tell roughly where in the range a bar sits.
    var labelEvery = Math.max(1, Math.ceil(n / 6));
    // A number on every bar is only legible up to the 14-day view; past
    // that the dashed average line above is what carries the shape.
    var showValues = n <= 14;
    rows.forEach(function (row, i) {
      var v = valueOf(row);
      var h = (v / max) * BARH;
      var x = LEFT + i * (barW + gap);
      var y = TOP + BARH - h;
      out.push('<rect class="' + cls + '" x="' + (Math.round(x * 10) / 10) +
        '" y="' + (Math.round(y * 10) / 10) + '" width="' + (Math.round(Math.max(1, barW) * 10) / 10) +
        '" height="' + (Math.round(Math.max(0, h) * 10) / 10) + '" rx="1">' +
        '<title>' + escapeHtml(formatDateHeader(row.date) + ': ' + formatLabel(v)) + '</title></rect>');
      if (showValues && v > 0) {
        out.push('<text class="stats-bar-label" x="' + (Math.round((x + barW / 2) * 10) / 10) +
          '" y="' + (Math.round(Math.max(9, y - 3) * 10) / 10) +
          '" text-anchor="middle">' + escapeHtml(formatLabel(v)) + '</text>');
      }
      if (n <= 10 || i % labelEvery === 0 || i === n - 1) {
        out.push('<text class="ho-tick" x="' + (Math.round((x + barW / 2) * 10) / 10) +
          '" y="' + (height - 2) + '" text-anchor="middle">' + row.date.getDate() + '</text>');
      }
    });
    out.push('</svg>');
    return out.join("");
  }

  // How long before its end a night may be counted early. Only the night going
  // on now can ever be inside this: every other one ended a day or more ago.
  var NIGHT_EARLY_MS = 90 * MS_MIN;

  // One row per night, newest last, for the same period the chips above pick.
  //
  // A night is named for the evening it begins and runs from nightWindow.start
  // that evening to nightWindow.end the next morning.
  //
  // This is the whole point of the section: everything else on this screen is
  // measured in calendar days, and a night is not one. It starts in the
  // evening and ends the next morning, so midnight falls in the middle of it.
  function nightsRange(days) {
    var analysis = analyzeSleep();
    var awake = !analysis.active;
    var now = Date.now();
    var lengthMs = nightLengthHours(nightWindow) * MS_HOUR;
    var grace = Math.min(NIGHT_EARLY_MS, lengthMs / 2);
    var feeds = liveEvents().filter(function (e) { return e.type === "feed"; })
      .map(function (e) { return +new Date(e.time); });

    var rows = [];
    // days evenings, not days + 1. A night belongs to the evening it began on,
    // so the night before the first day of the period began outside it —
    // counting it made this one section reach back a day further than every
    // other card on the screen, and let "best night" name a day the chosen
    // period did not contain.
    for (var back = days - 1; back >= 0; back--) {
      var evening = new Date();
      evening.setHours(nightWindow.start, 0, 0, 0);
      evening.setDate(evening.getDate() - back);
      var from = +evening;
      var morning = daysOn(evening, nightWindow.end > nightWindow.start ? 0 : 1);
      morning.setHours(nightWindow.end, 0, 0, 0);
      var to = +morning;
      // A night counts once it is over. The exception is the morning itself:
      // at ten to eight, of an eleven-hour night ending at eight, ten and a
      // half hours have happened and the baby is up — and this screen is being
      // looked at precisely to see how that night went. Holding the last ten
      // minutes back leaves the chart a night behind at the one moment
      // somebody wants it.
      //
      // Still asleep, though, and the night really is unfinished: a short bar
      // would then read as a terrible night rather than an unended one, which
      // is the thing this rule was written to avoid in the first place.
      if (to > now && !(awake && now >= to - grace)) continue;

      var longest = 0;
      var wakings = 0;
      var sleepMs = 0;
      analysis.sessions.forEach(function (s) {
        var overlap = Math.min(s.endMs, to) - Math.max(s.startMs, from);
        if (overlap <= 0) return;
        sleepMs += overlap;
        wakings++;
        if (overlap > longest) longest = overlap;
      });

      var fed = 0;
      feeds.forEach(function (t) { if (t >= from && t < to) fed++; });

      rows.push({
        date: new Date(from), from: from, to: to,
        sleepMs: sleepMs, longestMs: longest,
        // Stretches and wakings are the same count seen from either end: three
        // separate sleeps in a night is a baby who surfaced twice inside it
        // plus the morning. "Times up" is what the person who was up counts.
        wakings: Math.max(0, wakings - 1),
        stretches: wakings, feeds: fed
      });
    }
    return rows;
  }

  function statsNightLabel(hours) {
    return formatDuration(hours * MS_HOUR);
  }

  function renderStatsNights() {
    var rows = nightsRange(statsPeriod);
    var complete = rows.length;
    el.statsNights.hidden = !complete;
    if (!complete) return;

    var totalLongest = 0, totalSleep = 0, totalWakings = 0;
    rows.forEach(function (r) {
      totalLongest += r.longestMs;
      totalSleep += r.sleepMs;
      totalWakings += r.wakings;
    });

    el.statsNightWindow.textContent = "Night counted from " +
      pad2(nightWindow.start) + ":00 to " + pad2(nightWindow.end) + ":00" +
      (complete === 1 ? " · 1 night so far" : " · " + complete + " nights");

    el.statsLongestChart.innerHTML = statsBarSvg(rows,
      function (r) { return r.longestMs / MS_HOUR; }, "m-sleep",
      (totalLongest / complete) / MS_HOUR, statsNightLabel);
    el.statsWakingsChart.innerHTML = statsBarSvg(rows,
      function (r) { return r.wakings; }, "m-feed",
      totalWakings / complete, statsCountLabel);

    var best = rows[0];
    rows.forEach(function (r) { if (r.longestMs > best.longestMs) best = r; });

    el.statsLongestSummary.textContent =
      "Average " + formatDuration(totalLongest / complete) + " unbroken · best " +
      formatDuration(best.longestMs) + " on " + formatDateShort(best.date);
    el.statsWakingsSummary.textContent =
      "Average " + (totalWakings / complete).toFixed(1) + " a night · " +
      formatDuration(totalSleep / complete) + " asleep across the night";
  }

  function renderStatsPeriodChips() {
    el.statsPeriodChips.innerHTML = "";
    STATS_PERIODS.forEach(function (days) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "ho-chip" + (days === statsPeriod ? " on" : "");
      chip.textContent = days + " days";
      chip.addEventListener("click", function () {
        statsPeriod = days;
        renderStats();
      });
      el.statsPeriodChips.appendChild(chip);
    });
  }

  function renderStats() {
    renderStatsPeriodChips();

    if (!liveEvents().length) {
      el.statsEmpty.hidden = false;
      el.statsCharts.hidden = true;
      el.splitsSection.hidden = true;
      el.guessSection.hidden = true;
      el.patternSection.hidden = true;
      return;
    }
    el.statsEmpty.hidden = true;
    el.statsCharts.hidden = false;
    el.splitsSection.hidden = false;
    el.guessSection.hidden = false;
    el.patternSection.hidden = false;
    renderSplits();
    renderGuesses();
    renderPattern();

    var rows = statsRange(statsPeriod);
    var n = rows.length;

    var totalFeeds = 0, totalDiapers = 0, totalSleepMs = 0, totalAwakeMs = 0;
    rows.forEach(function (r) {
      totalFeeds += r.feeds;
      totalDiapers += r.diapers;
      totalSleepMs += r.sleepMs;
      totalAwakeMs += r.awakeMs;
    });

    el.statsFeedChart.innerHTML = statsBarSvg(rows, function (r) { return r.feeds; }, "m-feed",
      totalFeeds / n, statsCountLabel);
    el.statsDiaperChart.innerHTML = statsBarSvg(rows, function (r) { return r.diapers; }, "m-diaper",
      totalDiapers / n, statsCountLabel);
    el.statsSleepChart.innerHTML = statsBarSvg(rows, function (r) { return r.sleepMs / MS_HOUR; }, "m-sleep",
      (totalSleepMs / n) / MS_HOUR, statsHoursLabel);
    el.statsAwakeChart.innerHTML = statsBarSvg(rows, function (r) { return r.awakeMs / MS_HOUR; }, "m-awake",
      (totalAwakeMs / n) / MS_HOUR, statsHoursLabel);

    el.statsFeedSummary.textContent =
      "Average " + (totalFeeds / n).toFixed(1) + " a day · " + totalFeeds + " over " + n + " days";
    el.statsDiaperSummary.textContent =
      "Average " + (totalDiapers / n).toFixed(1) + " a day · " + totalDiapers + " over " + n + " days";
    el.statsSleepSummary.textContent =
      "Average " + formatDuration(totalSleepMs / n) + " a day · " + formatDuration(totalSleepMs) + " over " + n + " days";
    el.statsAwakeSummary.textContent =
      "Average " + formatDuration(totalAwakeMs / n) + " a day · " + formatDuration(totalAwakeMs) + " over " + n + " days";

    renderStatsNights();

    // Its own scale, and drawn after the three above so the two axes are
    // never read as one: the chips overhead do not apply to it.
    renderStatsMeasures();
  }

  // Every measurement worth drawing a trend for: one series per thing that
  // has been read more than once, since a single dot is not a trend and the
  // card on the main screen already says what it was.
  function statsMeasureSeries() {
    var out = [];
    var add = function (type, label, list) {
      if (list.length < 2) return;
      var meta = MEASURES[type];
      out.push({
        type: type,
        icon: meta.icon,
        heading: label || meta.label,
        unit: label ? measureUnitOf(list[list.length - 1]) : meta.unit,
        points: list.map(function (e) {
          return { at: new Date(e.time).getTime(), value: measureValueOf(e) };
        })
      });
    };
    MEASURE_ORDER.forEach(function (type) {
      if (MEASURES[type].freeform) {
        knownMeasureLabels().forEach(function (known) {
          add(type, known.label, measurementsOf(type, known.label));
        });
        return;
      }
      add(type, "", measurementsOf(type));
    });
    return out;
  }

  // Just the figure, for the value axis: the unit is stated once in the
  // heading instead, since a long one ("µmol/L") is wider than the gutter
  // and would be clipped against the edge of the chart.
  function measureAxisNumber(type, value) {
    // Both ends of the axis to the same precision: "3.52" above "3.165" reads
    // as a mistake even though both are right.
    if (type === "weight") return (Math.round(value) / 1000).toFixed(2);
    if (type === "other") return String(Number(value.toFixed(2)));
    var meta = MEASURES[type];
    return meta ? value.toFixed(meta.decimals) : String(value);
  }

  function measureUnitOfSeries(series) {
    if (series.type === "weight") return "kg";
    return series.unit || "";
  }

  // A reading is a point in time, not a slot in a row of days, so this plots
  // against the calendar itself: two readings a month apart sit a month
  // apart, and the gap where nobody weighed anybody is visible as a gap.
  // That is the whole reason it is not the bar chart above — measurements
  // are sparse and irregular, and evenly spacing them would draw a growth
  // curve that never happened.
  //
  // The value axis deliberately does not start at zero either. A baby going
  // from 3.2 to 4.5 kg is the entire story, and against a zero baseline it
  // is a flat line near the top; both ends are labelled so the scale it
  // does use is never a guess.
  function statsLineSvg(series) {
    var WIDTH = 320, LEFT = 38, RIGHT = 8, TOP = 10, PLOTH = 62, AXIS = 14;
    var height = TOP + PLOTH + AXIS;
    var plotW = WIDTH - LEFT - RIGHT;
    var points = series.points;

    var minV = points[0].value, maxV = points[0].value;
    var minT = points[0].at, maxT = points[0].at;
    points.forEach(function (p) {
      if (p.value < minV) minV = p.value;
      if (p.value > maxV) maxV = p.value;
      if (p.at < minT) minT = p.at;
      if (p.at > maxT) maxT = p.at;
    });
    var spanV = maxV - minV;
    var spanT = maxT - minT;
    var label = function (v) { return formatMeasure(series.type, v, series.unit); };
    var axis = function (v) { return measureAxisNumber(series.type, v); };
    // Everything read at the same value, or all on one day, still has to land
    // somewhere sensible rather than divide by nothing.
    var xAt = function (t) { return spanT ? LEFT + ((t - minT) / spanT) * plotW : LEFT + plotW / 2; };
    var yAt = function (v) { return spanV ? TOP + PLOTH - ((v - minV) / spanV) * PLOTH : TOP + PLOTH / 2; };
    var round = function (n) { return Math.round(n * 10) / 10; };

    var out = ['<svg class="ho-svg" viewBox="0 0 ' + WIDTH + ' ' + height +
      '" role="img" aria-label="' + escapeHtml(series.heading) + ' over time, ' +
      points.length + ' readings, ' + escapeHtml(label(minV)) + ' to ' + escapeHtml(label(maxV)) + '">'];

    out.push('<line class="ho-rail" x1="' + LEFT + '" y1="' + (TOP + PLOTH) +
      '" x2="' + (LEFT + plotW) + '" y2="' + (TOP + PLOTH) + '"/>');

    // The two ends of the value scale, so the shape can be read as figures.
    out.push('<text class="ho-tick" x="' + (LEFT - 4) + '" y="' + (TOP + 4) +
      '" text-anchor="end">' + escapeHtml(axis(maxV)) + '</text>');
    if (spanV) {
      out.push('<text class="ho-tick" x="' + (LEFT - 4) + '" y="' + (TOP + PLOTH) +
        '" text-anchor="end">' + escapeHtml(axis(minV)) + '</text>');
    }

    var line = points.map(function (p) { return round(xAt(p.at)) + "," + round(yAt(p.value)); }).join(" ");
    out.push('<polyline class="stats-line ' + escapeHtml("m-" + series.type) + '" points="' + line + '"/>');

    points.forEach(function (p) {
      out.push('<circle class="stats-dot ' + escapeHtml("m-" + series.type) + '" cx="' + round(xAt(p.at)) +
        '" cy="' + round(yAt(p.value)) + '" r="2.5"><title>' +
        escapeHtml(formatDateHeader(new Date(p.at)) + ": " + label(p.value)) + '</title></circle>');
    });

    out.push('<text class="ho-tick" x="' + LEFT + '" y="' + (height - 2) +
      '">' + escapeHtml(formatDateShort(new Date(minT))) + '</text>');
    if (spanT) {
      out.push('<text class="ho-tick" x="' + (LEFT + plotW) + '" y="' + (height - 2) +
        '" text-anchor="end">' + escapeHtml(formatDateShort(new Date(maxT))) + '</text>');
    }
    out.push('</svg>');
    return out.join("");
  }

  function statsMeasureSummary(series) {
    var points = series.points;
    var first = points[0], last = points[points.length - 1];
    var span = Math.round((last.at - first.at) / MS_DAY);
    var shown = function (p) { return formatMeasure(series.type, p.value, series.unit); };
    // Stated as where it started and where it is now, rather than as a total
    // change: a weight adds up over months, a temperature does not, and one
    // sentence has to be true of both.
    var parts = [points.length + " readings"];
    parts.push(first.value === last.value ? "unchanged at " + shown(last)
      : shown(first) + " → " + shown(last));
    if (span > 0) parts.push("over " + span + (span === 1 ? " day" : " days"));
    return parts.join(" · ");
  }

  function renderStatsMeasures() {
    var series = statsMeasureSeries();
    el.statsMeasures.hidden = !series.length;
    el.statsMeasureCharts.innerHTML = "";
    series.forEach(function (one) {
      var block = document.createElement("div");
      block.className = "ho-strip";
      var unit = measureUnitOfSeries(one);
      block.innerHTML =
        '<p class="section-title">' + one.icon + ' ' + escapeHtml(one.heading) +
          (unit ? ' <span class="stats-unit">(' + escapeHtml(unit) + ')</span>' : '') + '</p>' +
        statsLineSvg(one) +
        '<p class="data-hint">' + escapeHtml(statsMeasureSummary(one)) + '</p>';
      el.statsMeasureCharts.appendChild(block);
    });
  }

  function isDayExpanded(key, index) {
    return Object.prototype.hasOwnProperty.call(expandedDays, key)
      ? expandedDays[key]
      : index < DEFAULT_EXPANDED_DAYS;
  }

  // How long since the last one of the same kind, per entry.
  //
  // Measured start to start, which is what "every three hours" means to
  // anybody saying it: a feed at nine that ran twenty minutes and the next at
  // ten is an hour apart, not forty minutes. The gap therefore includes the
  // feed itself, and is the same quantity the forecast is built from.
  //
  // Only feeds and nappies. A sleep already carries its own length on the
  // row, and the gap between one sleep and the next is time awake, which is a
  // different thing that would read as the same one here. Measurements are
  // weeks apart and have the chart on the statistics screen for that.
  var GAP_TYPES = { feed: true, diaper: true };
  var GAP_LABEL = { feed: "feed", diaper: "nappy" };

  function gapsByEventId() {
    var previous = {};
    var out = {};
    sortedByTimeAsc(liveEvents()).forEach(function (e) {
      if (!GAP_TYPES[e.type]) return;
      var at = +new Date(e.time);
      if (previous[e.type] !== undefined) {
        var gap = at - previous[e.type];
        // Two taps in the same minute are a slip, not a gap worth quoting;
        // the card that follows a tap already counts those out loud.
        if (gap >= MS_MIN) out[e.id] = gap;
      }
      previous[e.type] = at;
    });
    return out;
  }

  // How long she had gone without a feed when she woke, per wake-up: from the
  // start of the last feed before it to the wake-up itself. Start rather than
  // end, for the same reason as the gaps above — it is what "since the last
  // feed" means everywhere else in the app, and a feed's length is often not
  // logged at all. Past FED_GAP_MAX it is a feed nobody wrote down.

  function sinceFeedByWakeId() {
    var lastFeed = null;
    var out = {};
    sortedByTimeAsc(liveEvents()).forEach(function (e) {
      var at = +new Date(e.time);
      if (e.type === "feed") lastFeed = at;
      else if (e.type === "sleep_end" && lastFeed !== null) {
        var gap = at - lastFeed;
        if (gap >= MS_MIN && gap <= FED_GAP_MAX) out[e.id] = gap;
      }
    });
    return out;
  }

  // ---------- the settling strip ----------

  // Five faint segments under a "fell asleep": tap one, or run a finger along
  // them, to say how long it took to get her down. Tapping the value already
  // chosen clears it. No labels and no dialog — the hint ("~30 min") shows
  // only while choosing, so logging a sleep is not one step longer.
  function settleStripHtml(value, id) {
    var out = ['<div class="settle" role="radiogroup" aria-label="How hard to settle" data-v="' + (value || 0) + '"' +
      (id ? ' data-id="' + escapeHtml(id) + '"' : '') + '><span class="settle-tip" aria-hidden="true"></span>'];
    for (var v = 1; v <= 5; v++) {
      out.push('<button type="button" class="settle-seg s' + v + (value && v <= value ? ' on' : '') +
        '" data-v="' + v + '" role="radio" aria-checked="' + (v === value ? 'true' : 'false') +
        '" aria-label="' + escapeHtml(SETTLE_NAMES[v]) + '"></button>');
    }
    out.push('</div>');
    return out.join("");
  }

  function paintSettle(strip, value) {
    Array.prototype.forEach.call(strip.querySelectorAll(".settle-seg"), function (seg) {
      var v = Number(seg.getAttribute("data-v"));
      seg.classList.toggle("on", !!value && v <= value);
    });
  }

  var settleTipTimer = null;

  function showSettleTip(strip, value) {
    if (!strip) return;
    var tip = strip.querySelector(".settle-tip");
    tip.textContent = value ? SETTLE_HINTS[value] : "cleared";
    tip.style.left = ((value ? value - 0.5 : 2.5) * 20) + "%";
    tip.classList.add("show");
    clearTimeout(settleTipTimer);
    settleTipTimer = setTimeout(function () { tip.classList.remove("show"); }, 1200);
  }

  function settleAt(strip, clientX) {
    var rect = strip.getBoundingClientRect();
    var v = Math.floor((clientX - rect.left) / rect.width * 5) + 1;
    return Math.max(1, Math.min(5, v));
  }

  // One handler for every strip inside a container, the history list and
  // the edit form alike; commit(strip, value) is told what was picked.
  function bindSettleStrips(container, commit) {
    var drag = null;
    container.addEventListener("pointerdown", function (ev) {
      var strip = ev.target.closest(".settle");
      if (!strip || (ev.pointerType === "mouse" && ev.button !== 0)) return;
      var v = settleAt(strip, ev.clientX);
      drag = { strip: strip, id: ev.pointerId, start: v, value: v, moved: false };
      try { strip.setPointerCapture(ev.pointerId); } catch (e) { /* older browsers */ }
      paintSettle(strip, v);
      showSettleTip(strip, v);
    });
    container.addEventListener("pointermove", function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var v = settleAt(drag.strip, ev.clientX);
      if (v === drag.value) return;
      drag.value = v;
      drag.moved = true;
      paintSettle(drag.strip, v);
      showSettleTip(drag.strip, v);
    });
    container.addEventListener("pointerup", function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var d = drag;
      drag = null;
      var current = Number(d.strip.getAttribute("data-v")) || 0;
      // A plain tap on the value already set takes it away again.
      var value = (!d.moved && d.value === current) ? 0 : d.value;
      if (!value) showSettleTip(d.strip, 0);
      commit(d.strip, value);
    });
    // The browser took the gesture over for a scroll: put the strip back.
    container.addEventListener("pointercancel", function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      paintSettle(drag.strip, Number(drag.strip.getAttribute("data-v")) || 0);
      drag = null;
    });
    // Enter or Space on a focused segment: the keyboard's tap.
    container.addEventListener("click", function (ev) {
      var seg = ev.target.closest(".settle-seg");
      if (!seg || ev.detail !== 0) return;
      var strip = seg.closest(".settle");
      var v = Number(seg.getAttribute("data-v"));
      var value = v === (Number(strip.getAttribute("data-v")) || 0) ? 0 : v;
      showSettleTip(strip, value);
      commit(strip, value);
    });
  }

  function setSettle(id, value) {
    var target = events.filter(function (e) { return e.id === id; })[0];
    if (!target || isDeleted(target) || target.type !== "sleep_start") return;
    if ((settleOf(target) || 0) === value) return;
    if (value) target.settle = value;
    else delete target.settle;
    touch(target);
    if (!saveEvents(events)) return;
    renderAll();
    var strip = el.logList.querySelector('.settle[data-id="' + id + '"]');
    showSettleTip(strip, value);
  }

  bindSettleStrips(el.logList, function (strip, value) {
    setSettle(strip.getAttribute("data-id"), value);
  });

  // The edit form keeps its choice until Save, like every other field in it.
  var manualSettle = 0;

  function renderManualSettle() {
    el.manualSettleField.innerHTML = settleStripHtml(manualSettle, "");
  }

  bindSettleStrips(el.manualSettleField, function (strip, value) {
    manualSettle = value;
    strip.setAttribute("data-v", String(value));
    paintSettle(strip, value);
    Array.prototype.forEach.call(strip.querySelectorAll(".settle-seg"), function (seg) {
      seg.setAttribute("aria-checked", Number(seg.getAttribute("data-v")) === value ? "true" : "false");
    });
  });

  // ---------- how she went down ----------

  // Two rows of chips, each a tap on and a tap off: the ways of getting her
  // off, and the things around it. The same rows on the card that
  // opens after "Sleep" and in the edit form.
  function goDownChipsHtml(how, marks) {
    var out = ['<div class="nextup-chips go-chips">'];
    SETTLE_HOW.forEach(function (h) {
      var on = how.indexOf(h.id) !== -1;
      out.push('<button type="button" class="nextup-chip go-chip' + (on ? ' selected' : '') +
        '" data-how="' + h.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        escapeHtml(h.label) + '</button>');
    });
    out.push('</div><div class="nextup-chips go-chips">');
    SETTLE_MARKS.forEach(function (m) {
      var on = marks.indexOf(m.id) !== -1;
      out.push('<button type="button" class="nextup-chip go-chip go-mark' + (m.id === "cried" ? ' go-cried' : '') +
        (on ? ' selected' : '') + '" data-mark="' + m.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        escapeHtml(m.label) + '</button>');
    });
    out.push('</div>');
    return out.join("");
  }

  // What a tap on one of those chips turns the pair into.
  function toggled(list, id) {
    return list.indexOf(id) !== -1
      ? list.filter(function (x) { return x !== id; })
      : list.concat([id]);
  }

  function goDownAfterTap(chip, how, marks) {
    var pickHow = chip.getAttribute("data-how");
    if (pickHow) return { how: cleanHow(toggled(how, pickHow)), marks: marks };
    var mark = chip.getAttribute("data-mark");
    if (!mark) return null;
    return { how: how, marks: cleanMarks(toggled(marks, mark)) };
  }

  var manualHow = [];
  var manualMarks = [];

  function renderManualGoDown() {
    el.manualGoDown.innerHTML = '<span class="manual-label">How did she go down? ' +
      '<span class="manual-optional">— optional</span></span>' + goDownChipsHtml(manualHow, manualMarks);
  }

  el.manualGoDown.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".go-chip");
    if (!chip) return;
    var next = goDownAfterTap(chip, manualHow, manualMarks);
    if (!next) return;
    manualHow = next.how;
    manualMarks = next.marks;
    renderManualGoDown();
  });

  function renderLog() {
    var visible = liveEvents();
    el.logToggleText.textContent =
      (logOpen ? "Hide history" : "Show history") + " (" + visible.length + ")";
    el.logList.hidden = !logOpen;
    if (!logOpen) return;

    lastLogDayKey = dayKeyOf(new Date());
    el.logList.innerHTML = "";

    if (!visible.length) {
      var empty = document.createElement("div");
      empty.className = "log-empty";
      empty.textContent = "No entries yet";
      el.logList.appendChild(empty);
      return;
    }

    var analysis = analyzeSleep();
    var gaps = gapsByEventId();
    var sinceFeed = sinceFeedByWakeId();
    var groups = groupByDay(sortedByTimeDesc(visible));

    groups.forEach(function (group, i) {
      var expanded = isDayExpanded(group.key, i);
      var section = document.createElement("div");
      section.className = "log-day";

      var header = document.createElement("button");
      header.className = "log-day-header" + (expanded ? " expanded" : "");
      header.setAttribute("data-day", group.key);
      header.setAttribute("data-index", i);
      header.innerHTML =
        '<span class="log-day-chevron">▶</span>' +
        '<span class="log-day-titles">' +
          '<span class="log-day-name">' + escapeHtml(dayLabel(group.date)) + '</span>' +
          '<div class="log-day-summary">' + daySummary(group, analysis) + '</div>' +
        '</span>';
      section.appendChild(header);

      if (expanded) {
        group.events.forEach(function (e) {
          var d = new Date(e.time);
          var duration = analysis.durationById[e.id];
          var awake = analysis.awakeMsById[e.id];
          var warning = analysis.warningById[e.id];
          // Everything that used to be its own line reads as one metrics
          // line instead, each part keeping the colour it always had.
          var metrics = [];
          if (duration) metrics.push('<span class="l-duration">slept ' + formatDuration(duration) + '</span>');
          if (awake) metrics.push('<span class="l-awake">awake ' + formatDuration(awake) + '</span>');
          if (sinceFeed[e.id]) metrics.push('<span class="l-fedgap">' +
            formatDuration(sinceFeed[e.id]) + ' since the last feed</span>');
          if (fedMinutesOf(e)) metrics.push('<span class="l-duration">took ' +
            formatDuration(fedMinutesOf(e) * MS_MIN) + '</span>');
          if (fedMlOf(e)) metrics.push('<span class="l-duration">' +
            fedMlOf(e) + ' ml</span>');
          if (gaps[e.id]) metrics.push('<span class="l-gap">' +
            formatDuration(gaps[e.id]) + ' since the last ' + GAP_LABEL[e.type] + '</span>');
          var row = document.createElement("div");
          row.className = "log-item";
          row.setAttribute("data-id", e.id);
          row.innerHTML =
            '<span class="l-icon">' + eventTypeIcon(e.type) + '</span>' +
            '<div class="l-body">' +
              '<div class="l-type">' + escapeHtml(eventTypeLabel(e.type)) +
                '<span class="l-sep"> · </span><span class="l-time">' + formatClockTime(d) + '</span></div>' +
              (metrics.length ? '<div class="l-metrics">' + metrics.join(' · ') + '</div>' : '') +
              (nappyOf(e) ? '<div class="l-detail">' + NAPPY_TYPES[e.nappy].detail + '</div>' : '') +
              (feedDetailText(e) ? '<div class="l-detail">' + escapeHtml(feedDetailText(e)) + '</div>' : '') +
              (measureValueOf(e) !== null
                ? '<div class="l-measure">' + escapeHtml(measureLine(e)) + '</div>' : '') +
              (noteTextOf(e) ? '<div class="l-detail">' + escapeHtml(noteTextOf(e)) + '</div>' : '') +
              (noteLinkOf(e) ? '<a class="l-link" href="' + escapeHtml(noteLinkOf(e)) +
                '" target="_blank" rel="noopener">📷 Photo</a>' : '') +
              (warning ? '<div class="l-warn">⚠ ' + escapeHtml(warning) + '</div>' : '') +
              (settleDetailText(e) ? '<div class="l-detail">' + escapeHtml(settleDetailText(e)) + '</div>' : '') +
              (e.type === "sleep_start" ? settleStripHtml(settleOf(e), e.id) : '') +
            '</div>' +
            '<button class="l-delete" data-id="' + escapeHtml(e.id) + '" aria-label="Delete entry">✕</button>';
          section.appendChild(row);
        });
      }

      el.logList.appendChild(section);
    });
  }

  el.logList.addEventListener("click", function (ev) {
    // The strip under a sleep is its own control; a tap on it is a rating,
    // not a request to open the entry.
    if (ev.target.closest(".settle")) return;
    var delBtn = ev.target.closest(".l-delete");
    if (delBtn) {
      deleteEvent(delBtn.getAttribute("data-id"));
      return;
    }

    var header = ev.target.closest(".log-day-header");
    if (header) {
      var key = header.getAttribute("data-day");
      var idx = parseInt(header.getAttribute("data-index"), 10);
      expandedDays[key] = !isDayExpanded(key, idx);
      renderLog();
      return;
    }

    var row = ev.target.closest(".log-item");
    if (row) startEdit(row.getAttribute("data-id"));
  });

  el.fixUpList.addEventListener("click", function (ev) {
    var btn = ev.target.closest(".fixup-item");
    if (btn) startEdit(btn.getAttribute("data-fix"));
  });

  el.logToggle.addEventListener("click", function () {
    logOpen = !logOpen;
    renderLog();
  });

  // Tombstones one event without touching storage or the screen — so a
  // caller undoing several at once (see quickWakeChangeFeed below) can save
  // and render once for the whole batch rather than once per entry.
  function tombstoneEventQuiet(id) {
    var target = events.filter(function (e) { return e.id === id; })[0];
    if (!target || isDeleted(target)) return null;
    var carried = stripToTombstone(target);
    touch(target);
    return { target: target, carried: carried };
  }

  function deleteEvent(id) {
    var stripped = tombstoneEventQuiet(id);
    if (!stripped) return;
    if (!saveEvents(events)) return;
    if (editingId === id) resetManualForm();
    renderAll();
    showToast("Entry deleted", function () {
      restoreFromTombstone(stripped.target, stripped.carried);
      touch(stripped.target);
      saveEvents(events);
      renderAll();
    });
  }

  // ---------- toast ----------

  var toastTimer = null;
  var pendingUndo = null;

  function showToast(text, undoFn) {
    el.toastText.textContent = text;
    pendingUndo = undoFn || null;
    el.toastAction.hidden = !undoFn;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, UNDO_TIMEOUT);
  }

  function hideToast() {
    el.toast.hidden = true;
    pendingUndo = null;
  }

  el.toastAction.addEventListener("click", function () {
    if (!pendingUndo) return;
    var fn = pendingUndo;
    hideToast();
    fn();
  });

  // ---------- manual entry / editing ----------

  function showManualNotice(msg, isWarning) {
    el.manualError.textContent = msg;
    el.manualError.classList.toggle("is-warning", !!isWarning);
    el.manualError.hidden = false;
  }

  function hideManualNotice() {
    el.manualError.hidden = true;
    el.manualError.classList.remove("is-warning");
  }

  function openManualPanel() {
    manualOpen = true;
    el.manualPanel.hidden = false;
    el.manualToggleText.textContent = "Hide form";
  }

  function syncManualNappyField() {
    var isNappy = el.manualType.value === "diaper";
    el.manualNappyField.hidden = !isNappy;
    if (!isNappy) el.manualNappy.value = "";
  }

  function renderLabelSuggestions() {
    el.manualLabelSuggest.innerHTML = "";
    knownMeasureLabels().slice(0, 6).forEach(function (known) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "label-chip";
      chip.textContent = known.label;
      chip.addEventListener("click", function () {
        el.manualMeasureLabel.value = known.label;
        if (known.unit) el.manualMeasureUnit.value = known.unit;
      });
      el.manualLabelSuggest.appendChild(chip);
    });
  }

  function syncManualValueField() {
    var meta = MEASURES[el.manualType.value];
    var freeform = !!(meta && meta.freeform);
    el.manualLabelField.hidden = !freeform;
    el.manualUnitField.hidden = !freeform;
    if (freeform) renderLabelSuggestions();
    else {
      el.manualMeasureLabel.value = "";
      el.manualMeasureUnit.value = "";
    }
    el.manualValueField.hidden = !meta;
    if (!meta) {
      el.manualValue.value = "";
      el.manualValueEcho.textContent = "";
      return;
    }
    el.manualValueLabel.textContent = freeform
      ? "Reading"
      : meta.label + " in " + meta.unit;
    el.manualValue.setAttribute("step", meta.step);
    el.manualValue.setAttribute("max", String(meta.max));
    renderValueEcho();
  }

  function renderValueEcho() {
    var type = el.manualType.value;
    var meta = MEASURES[type];
    var value = Number(el.manualValue.value);
    if (!meta || !el.manualValue.value || !isFinite(value) || value <= 0) {
      el.manualValueEcho.textContent = "";
      return;
    }
    if (type === "weight") {
      el.manualValueEcho.textContent = formatMeasure(type, value) + " · " + formatImperial(value);
      return;
    }
    if (type === "temp") {
      var concern = temperatureConcern({ type: "temp", value: value, time: el.manualDateTime.value || new Date().toISOString() });
      el.manualValueEcho.textContent = concern ? concern.headline : "";
      return;
    }
    el.manualValueEcho.textContent = "";
  }

  el.manualValue.addEventListener("input", renderValueEcho);

  function syncManualFedField() {
    var isFeed = el.manualType.value === "feed";
    el.manualFedField.hidden = !isFeed;
    if (!isFeed) el.manualFed.value = "";
    el.manualSourceField.hidden = !(isFeed && asksFedWith());
    if (!isFeed) el.manualSource.value = "";
    if (isFeed) buildFedOptions(parseInt(el.manualFed.value, 10) || 0);
    if (!isFeed) el.manualSide.value = "";
    el.manualSideField.hidden = !(isFeed && (feedSplitMode() || el.manualSide.value));
  }

  // Switching between breast and bottle changes the question, and the answer
  // to the old one does not carry over: 20 does not mean 20 ml because it
  // meant twenty minutes a moment ago.
  el.manualSource.addEventListener("change", function () { buildFedOptions(0); });

  function syncManualNoteField() {
    var isNote = el.manualType.value === "note";
    el.manualNoteTextField.hidden = !isNote;
    el.manualLinkField.hidden = !isNote;
    if (!isNote) {
      el.manualNoteText.value = "";
      el.manualLink.value = "";
    // A fresh note starts from whatever album link is already saved, so
    // there is nothing to retype for the common case of one shared album.
    // Editing an existing note leaves it alone — startEdit fills it in.
    } else if (!editingId && !el.manualLink.value) {
      el.manualLink.value = loadPhotoAlbum();
    }
  }

  function syncManualSettleField() {
    var isSleep = el.manualType.value === "sleep_start";
    el.manualSettleField.hidden = !isSleep;
    el.manualGoDown.hidden = !isSleep;
    if (!isSleep) {
      manualSettle = 0;
      manualHow = [];
      manualMarks = [];
    }
    renderManualSettle();
    renderManualGoDown();
  }

  function syncManualFields() {
    syncManualSettleField();
    syncManualFedField();
    syncManualNappyField();
    syncManualValueField();
    syncManualNoteField();
  }

  el.manualType.addEventListener("change", syncManualFields);

  function resetManualForm() {
    editingId = null;
    manualSettle = 0;
    manualHow = [];
    manualMarks = [];
    el.manualFed.value = "";
    el.manualSource.value = defaultFedWith();
    el.manualSide.value = "";
    el.manualNappy.value = "";
    el.manualValue.value = "";
    el.manualMeasureLabel.value = "";
    el.manualMeasureUnit.value = "";
    el.manualNoteText.value = "";
    el.manualLink.value = "";
    syncManualFields();
    el.manualTitle.textContent = "New entry";
    el.manualSubmit.textContent = "Add entry";
    el.manualCancel.hidden = true;
    setManualTime(null);
    hideManualNotice();
  }

  // The manual form asks for a time that has already happened, and asking for
  // it to the minute means dragging a wheel past thirty numbers to say "half an
  // hour ago". Five-minute steps make that six drags. Nothing recorded through
  // this form is measured finely enough to miss the other four — a nap is not
  // four minutes long — and the buttons on the main screen still take the
  // minute they were tapped, which is where "just now" gets logged anyway.
  var MANUAL_STEP_MIN = 5;

  // Rounded down, never up. An entry is written after the thing happened, so
  // the grid line behind is the truthful one; the one ahead would also be an
  // entry in the future, which this form turns away.
  function manualNowValue() {
    var now = new Date();
    now.setMinutes(now.getMinutes() - (now.getMinutes() % MANUAL_STEP_MIN), 0, 0);
    return toDateTimeLocalValue(now);
  }

  // Editing an entry that sits between two grid lines is the one case where
  // the step has to come off. A wheel offering only multiples of five cannot
  // put 12:43 back where it was, and a picker that moves the value onto the
  // grid as it opens would shift a time the person came here to leave alone
  // while they corrected the nappy type. So that entry is edited to the
  // minute, exactly as it was written; everything else gets the coarse wheel.
  function setManualTime(date) {
    var stepped = !date || date.getMinutes() % MANUAL_STEP_MIN === 0;
    el.manualDateTime.step = stepped ? MANUAL_STEP_MIN * 60 : 60;
    el.manualDateTime.value = date ? toDateTimeLocalValue(date) : manualNowValue();
  }

  function startEdit(id) {
    var found = events.filter(function (e) { return e.id === id; })[0];
    if (!found) return;
    editingId = id;
    openManualPanel();
    el.manualTitle.textContent = "Edit entry";
    el.manualType.value = found.type;
    el.manualSource.value = fedWithOf(found);
    el.manualSide.value = sideOf(found) || "";
    buildFedOptions(isBottleFeed(found)
      ? (fedMlOf(found) || 0)
      : (fedMinutesOf(found) || 0));
    el.manualNappy.value = nappyOf(found) || "";
    el.manualValue.value = measureValueOf(found) === null ? "" : String(found.value);
    el.manualMeasureLabel.value = measureLabelOf(found);
    el.manualMeasureUnit.value = measureUnitOf(found);
    el.manualNoteText.value = noteTextOf(found);
    el.manualLink.value = noteLinkOf(found);
    manualSettle = settleOf(found) || 0;
    manualHow = howOf(found);
    manualMarks = marksOf(found);
    syncManualFields();
    setManualTime(new Date(found.time));
    el.manualSubmit.textContent = "Save";
    el.manualCancel.hidden = false;
    hideManualNotice();
    el.manualPanel.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function startMeasurement(type) {
    if (!MEASURES[type]) return;
    resetManualForm();
    openManualPanel();
    el.manualTitle.textContent = "New " + MEASURES[type].label.toLowerCase();
    el.manualType.value = type;
    syncManualFields();
    setManualTime(null);
    el.manualPanel.scrollIntoView({ behavior: "smooth", block: "center" });
    el.manualValue.focus();
  }

  function startNote() {
    resetManualForm();
    openManualPanel();
    el.manualTitle.textContent = "New note";
    el.manualType.value = "note";
    syncManualFields();
    setManualTime(null);
    el.manualPanel.scrollIntoView({ behavior: "smooth", block: "center" });
    el.manualNoteText.focus();
  }

  el.addNoteBtn.addEventListener("click", startNote);

  setManualTime(null);

  el.manualToggle.addEventListener("click", function () {
    manualOpen = !manualOpen;
    el.manualPanel.hidden = !manualOpen;
    el.manualToggleText.textContent = manualOpen ? "Hide form" : "Add a past entry";
    if (!manualOpen) resetManualForm();
    else hideManualNotice();
  });

  el.manualCancel.addEventListener("click", function () {
    resetManualForm();
  });

  el.manualSubmit.addEventListener("click", function () {
    var type = el.manualType.value;
    var raw = el.manualDateTime.value;

    if (!raw) {
      showManualNotice("Enter a date and time");
      return;
    }
    var picked = new Date(raw);
    if (isNaN(picked.getTime())) {
      showManualNotice("That date and time isn't valid");
      return;
    }
    // The grid itself is worth two and a half minutes either way, so turning
    // away an entry two minutes ahead while accepting the same one at the line
    // behind would be a distinction without a difference. What this guard is
    // for — a date set to next week — it still catches.
    if (picked.getTime() > Date.now() + MANUAL_STEP_MIN * MS_MIN) {
      showManualNotice("You can't add an entry in the future");
      return;
    }

    var measureMeta = MEASURES[type];
    var measureValue = null;
    var measureLabel = "";
    var measureUnit = "";
    if (measureMeta && measureMeta.freeform) {
      measureLabel = cleanText(el.manualMeasureLabel.value, MAX_LABEL);
      measureUnit = cleanText(el.manualMeasureUnit.value, MAX_UNIT);
      if (!measureLabel) {
        showManualNotice("Give it a name, so you can tell it apart later");
        return;
      }
    }
    if (measureMeta) {
      measureValue = Number(el.manualValue.value);
      if (!el.manualValue.value || !isFinite(measureValue) || measureValue <= 0) {
        showManualNotice("Enter a " + measureMeta.label.toLowerCase() + " in " + measureMeta.unit);
        return;
      }
      if (measureValue > measureMeta.max) {
        showManualNotice(measureMeta.freeform
          ? "That number is larger than this app will store"
          : "That looks too high for a " + measureMeta.label.toLowerCase() + " in " + measureMeta.unit);
        return;
      }
    }

    var noteText = "";
    var noteLink = "";
    if (type === "note") {
      noteText = cleanText(el.manualNoteText.value, MAX_NOTE_TEXT);
      if (!noteText) {
        showManualNotice("Write a few words, so you can tell it apart later");
        return;
      }
      var typedLink = cleanText(el.manualLink.value, MAX_SHOP_LINK);
      noteLink = safeLink(typedLink);
      if (typedLink && !noteLink) {
        showManualNotice("A link has to start with http:// or https://");
        return;
      }
    }

    var fedAmount = parseInt(el.manualFed.value, 10);
    if (!isFinite(fedAmount) || fedAmount <= 0) fedAmount = 0;
    var fedIsMl = manualFedIsMl();
    var fedMinutes = fedIsMl ? 0 : fedAmount;
    var fedMillilitres = fedIsMl ? fedAmount : 0;

    hideManualNotice();
    var savedId;

    if (editingId) {
      var target = events.filter(function (e) { return e.id === editingId; })[0];
      if (!target) {
        resetManualForm();
        return;
      }
      // datetime-local carries minutes only, so re-saving an untouched time
      // would drop the seconds and could reorder two entries logged in the
      // same minute. Keep the original instant when the minute is unchanged.
      var previous = new Date(target.time);
      if (toDateTimeLocalValue(previous) === raw) picked = previous;
      target.type = type;
      target.time = picked.toISOString();
      if (type === "diaper" && NAPPY_TYPES[el.manualNappy.value]) target.nappy = el.manualNappy.value;
      else delete target.nappy;
      if (type === "feed" && fedMinutes) target.fedMin = fedMinutes;
      else delete target.fedMin;
      if (type === "feed" && fedMillilitres) target.fedMl = fedMillilitres;
      else delete target.fedMl;
      if (type === "feed" && feedSource(el.manualSource.value)) target.fedWith = el.manualSource.value;
      else delete target.fedWith;
      if (type === "feed" && FEED_SIDES[el.manualSide.value]) target.side = el.manualSide.value;
      else delete target.side;
      if (measureMeta) target.value = measureValue;
      else delete target.value;
      if (measureLabel) target.label = measureLabel;
      else delete target.label;
      if (measureUnit) target.unit = measureUnit;
      else delete target.unit;
      if (noteText) target.text = noteText;
      else delete target.text;
      if (noteLink) target.link = noteLink;
      else delete target.link;
      if (type === "sleep_start" && manualSettle) target.settle = manualSettle;
      else delete target.settle;
      setHow(target, type === "sleep_start" ? manualHow : []);
      setMarks(target, type === "sleep_start" ? manualMarks : []);
      touch(target);
      savedId = editingId;
      if (!saveEvents(events)) return;
      resetManualForm();
      renderAll();
      showToast("Entry updated");
    } else {
      savedId = addEvent(type, picked.toISOString(),
        type === "diaper" ? el.manualNappy.value : "", measureValue,
        measureLabel, measureUnit, type === "feed" ? fedMinutes : 0,
        type === "feed" ? el.manualSource.value : "", noteText, noteLink,
        type === "feed" ? fedMillilitres : 0, type === "sleep_start" ? manualSettle : 0,
        type === "feed" ? el.manualSide.value : "");
      if (!savedId) return;
      if (type === "sleep_start" && (manualHow.length || manualMarks.length)) {
        var added = events.filter(function (e) { return e.id === savedId; })[0];
        if (added) {
          setHow(added, manualHow);
          setMarks(added, manualMarks);
          saveEvents(events);
        }
      }
      setManualTime(null);
      // The form is the one place where the entry vanishes from view the
      // moment it is saved — the fields reset and nothing on screen says it
      // worked. Naming the time it went in answers the question the button
      // press asked, and the short disable stops the impatient second tap
      // that produced two identical entries.
      var original = el.manualSubmit.textContent;
      el.manualSubmit.textContent = "Added ✓ at " + formatClockTime(picked);
      el.manualSubmit.disabled = true;
      setTimeout(function () { el.manualSubmit.disabled = false; }, 1200);
      setTimeout(function () {
        if (!editingId) el.manualSubmit.textContent = original;
      }, 3000);
    }

    // Backfilling history one record at a time easily produces a "fell
    // asleep" with no matching "woke up" - say so instead of silently
    // flipping the app into sleep mode.
    var saved = events.filter(function (e) { return e.id === savedId; })[0];
    var concern = saved ? temperatureConcern(saved) : null;
    if (concern) {
      showManualNotice(concern.headline + ". " + concern.advice);
      return;
    }

    var warning = analyzeSleep().warningById[savedId];
    if (warning) showManualNotice(warning + ". Add it so the sleep is counted correctly.", true);
  });

  // ---------- "next up" prompt ----------

  var nextUpTimer = null;
  var nextUpKind = null;
  var nextUpEventId = null;
  // The moment this entry was actually tapped, fixed for the life of the
  // card. Backdating reads and writes against this rather than against "now"
  // at the moment of the tap, so picking 20m and then 30m lands 30 minutes
  // before the original tap, not 30 minutes before whenever the second tap
  // happened to land.
  var nextUpBaseTime = null;

  function hideNextUp() {
    clearTimeout(nextUpTimer);
    el.nextUp.hidden = true;
    nextUpKind = null;
    nextUpEventId = null;
    nextUpBaseTime = null;
  }

  function chipChoices(currentMin) {
    var list = CHIP_CHOICES.slice();
    if (list.indexOf(currentMin) === -1) list.push(currentMin);
    return list.sort(function (a, b) { return a - b; });
  }

  // Every kind of entry can be backdated the same way, so this renders on its
  // own rather than inside any of the type-specific blocks below it.
  // A native time control rather than a row of round numbers: on a phone it
  // opens as a wheel already sitting on the moment this was logged, and
  // winding it back is one continuous gesture instead of a search through
  // fixed choices for the nearest one. No date on it — this is always today
  // by construction, and touching a different day belongs to the manual form.
  function renderTimeScroll(event) {
    if (document.activeElement === el.timeScroll) return;
    el.timeScroll.value = formatClockTime(new Date(event.time));
  }

  // On the wake-up card only: how long she has been without a feed, which is
  // the first thing anybody picking up a waking baby wants to know. Redrawn
  // with the rest of the card, so moving the time above moves it too.
  function renderWakeFedGap(event, isWake) {
    var gap = isWake ? sinceFeedByWakeId()[event.id] : 0;
    el.nextUpFed.hidden = !gap;
    if (!gap) return;
    var fedAt = new Date(+new Date(event.time) - gap);
    el.nextUpFed.innerHTML = '🍼 <span class="nextup-when">' + escapeHtml(formatDuration(gap)) +
      '</span> since the last feed, at ' + escapeHtml(formatClockTime(fedAt));
  }

  function renderNextUp() {
    if (!nextUpKind) return;
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (!event) {
      hideNextUp();
      return;
    }
    // Waking up does not start a new gap, so there is no "next" to plan —
    // but it still deserves the same time correction as everything else,
    // which is the only reason this card shows for it at all.
    var isWake = event.type === "sleep_end";
    el.nextUpForecastBlock.hidden = isWake;

    el.nextUpTitle.textContent =
      (isWake ? "Woke up" : KIND_META[nextUpKind].logged) + " at " + formatClockTime(new Date(event.time));
    renderRepeatWarning(event);
    renderTimeScroll(event);
    renderWakeFedGap(event, isWake);

    if (!isWake) {
      var planned = plannedMinutesFor(nextUpKind, event);
      var when = new Date(new Date(event.time).getTime() + planned * MS_MIN);
      el.nextUpLine.innerHTML = "Next " + KIND_META[nextUpKind].label.toLowerCase() +
        ' <span class="nextup-when">' + escapeHtml(formatWhen(when)) + '</span>';
    }

    var isFeed = nextUpKind === "feed";
    var asksSource = isFeed && asksFedWith();
    el.sourceBlock.hidden = !asksSource;
    if (asksSource) {
      var chosen = fedWithOf(event);
      el.sourceChips.innerHTML = "";
      FEED_SOURCES.forEach(function (source) {
        var chip = document.createElement("button");
        chip.className = "nextup-chip source-chip" + (source.id === chosen ? " selected" : "");
        chip.setAttribute("data-source", source.id);
        chip.textContent = source.label;
        el.sourceChips.appendChild(chip);
      });
    }

    // Which breast: for a feed from the breast, or one not yet said, while
    // the feeding set up is one with a breast in it — or the feed already
    // carries a side from wherever it was logged.
    var asksSide = isFeed && !isBottleFeed(event) && (!!feedSplitMode() || !!sideOf(event));
    el.sideBlock.hidden = !asksSide;
    if (asksSide) {
      var side = sideOf(event);
      el.sideChips.innerHTML = "";
      FEED_SIDE_ORDER.forEach(function (id) {
        var chip = document.createElement("button");
        chip.className = "nextup-chip side-chip" + (id === side ? " selected" : "");
        chip.setAttribute("data-side", id);
        chip.textContent = FEED_SIDES[id].short + " · " + FEED_SIDES[id].label;
        el.sideChips.appendChild(chip);
      });
    }

    el.feedBlock.hidden = !isFeed;
    if (isFeed) {
      // A bottle gets asked how much, the breast how long. Same row, same
      // height of card either way: the source above has already been tapped,
      // so this costs nobody an extra decision.
      var bottle = isBottleFeed(event);
      var values = bottle ? FEED_ML : FEED_MINUTES;
      var recorded = bottle ? fedMlOf(event) : fedMinutesOf(event);
      var suggestion = recorded !== null ? recorded
        : (bottle ? suggestedFeedMl() : suggestedFeedMinutes());
      el.feedSublabel.textContent = bottle ? "How much did she take?" : "How long did it take?";
      el.feedChips.innerHTML = "";
      values.forEach(function (value) {
        var chip = document.createElement("button");
        // Nothing is selected until the parent answers — the suggestion is
        // only marked out, so the card never looks as though it recorded a
        // length on their behalf.
        chip.className = "nextup-chip feed-chip" +
          (value === recorded ? " selected" : "") +
          (recorded === null && value === suggestion ? " suggested" : "");
        chip.setAttribute("data-fed", String(value));
        chip.textContent = bottle ? value + " ml" : formatDuration(value * MS_MIN);
        el.feedChips.appendChild(chip);
      });
    }

    var isGoDown = event.type === "sleep_start";
    el.goDownBlock.hidden = !isGoDown;
    if (isGoDown) {
      el.goDownChips.innerHTML = goDownChipsHtml(howOf(event), marksOf(event));
      el.goDownSettle.innerHTML = settleStripHtml(settleOf(event), event.id);
    }

    var isNappy = nextUpKind === "diaper";
    el.nappyBlock.hidden = !isNappy;
    if (isNappy) {
      var current = nappyOf(event);
      el.nappyChips.innerHTML = "";
      NAPPY_ORDER.forEach(function (key) {
        var chip = document.createElement("button");
        chip.className = "nextup-chip nappy-chip" + (key === current ? " selected" : "");
        chip.setAttribute("data-nappy", key);
        chip.textContent = NAPPY_TYPES[key].chip;
        el.nappyChips.appendChild(chip);
      });
    }

    if (!isWake) {
      el.nextUpChips.innerHTML = "";
      chipChoices(planned).forEach(function (mins) {
        var chip = document.createElement("button");
        chip.className = "nextup-chip" + (mins === planned ? " selected" : "");
        chip.setAttribute("data-min", String(mins));
        chip.textContent = formatDuration(mins * MS_MIN);
        el.nextUpChips.appendChild(chip);
      });
    }
  }

  function showNextUp(kind, eventId) {
    nextUpKind = kind;
    nextUpEventId = eventId;
    var event = events.filter(function (e) { return e.id === eventId; })[0];
    nextUpBaseTime = event ? +new Date(event.time) : Date.now();
    el.nextUp.hidden = false;
    renderNextUp();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
  }

  // Nobody feeds a baby twice in three minutes, so a second entry that close
  // together is almost certainly a second tap by somebody who could not tell
  // the first had worked. Said plainly, with the way out next to it — never
  // blocked, because "almost certainly" is not certainly and this app does not
  // overrule the person holding the baby.
  function renderRepeatWarning(event) {
    var until = +new Date(event.time);
    var recent = events.filter(function (e) {
      if (isDeleted(e) || e.type !== event.type) return false;
      var at = +new Date(e.time);
      return at <= until && until - at <= RAPID_WINDOW;
    }).length;
    if (recent < 2) {
      el.nextUpRepeat.hidden = true;
      return;
    }
    el.nextUpRepeat.textContent = "That is the " + ordinal(recent) + " " +
      KIND_META[nextUpKind].label.toLowerCase() + " in three minutes. Tap Undo if it was a slip.";
    el.nextUpRepeat.hidden = false;
  }

  function ordinal(n) {
    var rest = n % 100;
    if (rest >= 11 && rest <= 13) return n + "th";
    var suffix = { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
    return n + suffix;
  }

  el.nextUpClose.addEventListener("click", hideNextUp);

  // The entry it removes is the one this card is about, so there is no doubt
  // about which of four identical taps goes.
  el.nextUpUndo.addEventListener("click", function () {
    var id = nextUpEventId;
    hideNextUp();
    if (id) deleteEvent(id);
  });

  // The button that just confirmed the tap still says when it was logged,
  // and moving the time invalidates that — so every correction below
  // refreshes it too, exactly as the chips elsewhere on this card already do.
  function reconfirmLoggedButton() {
    var buttons = { feed: feedButtonInUse || [el.btnFeed, el.feedNote, "feed"],
      diaper: [el.btnDiaper, el.diaperNote, "diaper"], sleep: [el.btnSleep, el.sleepNote, "sleep"] };
    var target = buttons[nextUpKind];
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (target && event) confirmOnButton(target[0], target[1], target[2], new Date(event.time));
  }

  function applyTimeScroll(newTime) {
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (!event) return;
    event.time = newTime.toISOString();
    touch(event);
    if (!saveEvents(events)) return;
    renderAll();
    renderNextUp();
    reconfirmLoggedButton();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
  }

  el.timeScroll.addEventListener("input", function () {
    if (!nextUpKind) return;
    // Fires on every notch of the wheel, including the instant between
    // picking the hour and picking the minute — a half-typed value is not
    // acted on, it is simply waited out.
    var m = /^(\d{2}):(\d{2})$/.exec(el.timeScroll.value);
    if (!m) return;
    var base = new Date(nextUpBaseTime);
    applyTimeScroll(new Date(base.getFullYear(), base.getMonth(), base.getDate(),
      +m[1], +m[2], 0, 0));
  });

  el.timeScrollNow.addEventListener("click", function () {
    if (!nextUpKind) return;
    applyTimeScroll(new Date(nextUpBaseTime));
  });

  el.sourceChips.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".source-chip");
    if (!chip) return;
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (!event) return;

    var id = chip.getAttribute("data-source");
    // Tapping the same answer again clears it, so a mis-tap is undoable — and
    // clearing means "not recorded", not "back to the setting", or a later
    // change of regime would rewrite this feed.
    if (fedWithOf(event) === id) delete event.fedWith;
    else event.fedWith = id;
    // A bottle has no side.
    if (isBottleFeed(event)) delete event.side;
    // Changing what it was changes which question is asked below, but never
    // throws away an answer already given: a length recorded before the
    // source was tapped stays on the entry and stays in the log.
    touch(event);

    if (!saveEvents(events)) return;
    renderAll();
    renderNextUp();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
  });

  el.sideChips.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".side-chip");
    if (!chip) return;
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (!event) return;
    var id = chip.getAttribute("data-side");
    // Same rule as every chip on this card: the answer again clears it.
    if (sideOf(event) === id) delete event.side;
    else {
      event.side = id;
      // A side is a breast feed, whatever was or was not said about it.
      if (!fedWithOf(event)) event.fedWith = "breast";
    }
    touch(event);
    if (!saveEvents(events)) return;
    renderAll();
    renderNextUp();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
  });

  el.feedChips.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".feed-chip");
    if (!chip) return;
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (!event) return;

    var value = parseInt(chip.getAttribute("data-fed"), 10);
    // Tapping the same answer again clears it, so a mis-tap is undoable. One
    // row asked one question, so recording an amount drops any length and the
    // other way round — an entry never carries two answers to a question that
    // was only put once.
    if (isBottleFeed(event)) {
      if (fedMlOf(event) === value) delete event.fedMl;
      else { event.fedMl = value; delete event.fedMin; }
    } else if (fedMinutesOf(event) === value) {
      delete event.fedMin;
    } else {
      event.fedMin = value;
      delete event.fedMl;
    }
    touch(event);

    if (!saveEvents(events)) return;
    renderAll();
    renderNextUp();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
  });

  el.nappyChips.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".nappy-chip");
    if (!chip) return;
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (!event) return;

    var key = chip.getAttribute("data-nappy");
    // Tapping the same answer again clears it, so a mis-tap is undoable.
    if (nappyOf(event) === key) delete event.nappy;
    else event.nappy = key;
    touch(event);

    if (!saveEvents(events)) return;
    renderAll();
    renderNextUp();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
  });

  // How she went down, from the card: saved at once, like the nappy above.
  function nextUpSleepEvent() {
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    return event && !isDeleted(event) && event.type === "sleep_start" ? event : null;
  }

  function afterNextUpEdit(event) {
    touch(event);
    if (!saveEvents(events)) return false;
    renderAll();
    renderNextUp();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
    return true;
  }

  el.goDownChips.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".go-chip");
    var event = nextUpSleepEvent();
    if (!chip || !event) return;
    var next = goDownAfterTap(chip, howOf(event), marksOf(event));
    if (!next) return;
    setHow(event, next.how);
    setMarks(event, next.marks);
    afterNextUpEdit(event);
  });

  bindSettleStrips(el.goDownSettle, function (strip, value) {
    var event = nextUpSleepEvent();
    if (!event) return;
    if ((settleOf(event) || 0) === value) return;
    if (value) event.settle = value;
    else delete event.settle;
    if (afterNextUpEdit(event)) showSettleTip(el.goDownSettle.querySelector(".settle"), value);
  });

  el.nextUpChips.addEventListener("click", function (ev) {
    var chip = ev.target.closest(".nextup-chip");
    if (!chip || !nextUpKind) return;
    var event = events.filter(function (e) { return e.id === nextUpEventId; })[0];
    if (!event) return;

    var mins = parseInt(chip.getAttribute("data-min"), 10);
    // Picking the everyday plan means there is no exception to remember.
    if (mins === intervals[nextUpKind]) delete event.nextMin;
    else event.nextMin = mins;
    touch(event);

    if (!saveEvents(events)) return;
    renderAll();
    renderNextUp();
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(hideNextUp, NEXTUP_TIMEOUT);
  });

  // ---------- planned interval settings ----------

  var settingsSelects = {
    feed: document.getElementById("intervalFeed"),
    diaper: document.getElementById("intervalDiaper"),
    sleep: document.getElementById("intervalSleep")
  };

  function buildIntervalOptions() {
    KINDS.forEach(function (kind) {
      var select = settingsSelects[kind];
      var choices = INTERVAL_CHOICES.slice();
      if (choices.indexOf(intervals[kind]) === -1) choices.push(intervals[kind]);
      choices.sort(function (a, b) { return a - b; });
      select.innerHTML = "";
      choices.forEach(function (mins) {
        var option = document.createElement("option");
        option.value = String(mins);
        option.textContent = formatDuration(mins * MS_MIN);
        select.appendChild(option);
      });
      select.value = String(intervals[kind]);
    });
  }

  KINDS.forEach(function (kind) {
    settingsSelects[kind].addEventListener("change", function () {
      var value = parseInt(settingsSelects[kind].value, 10);
      if (!(value > 0)) return;
      intervals[kind] = value;
      if (!saveIntervals()) return;
      renderAll();
      renderNextUp();
      showToast(KIND_META[kind].label + " planned every " + formatDuration(value * MS_MIN));
    });
  });

  // ---------- routine handlers ----------

  function openRoutine() {
    showScreen("routine");
    renderRoutineScreen();
    renderRemind();
  }

  el.routineOpenBtn.addEventListener("click", openRoutine);
  el.routineNow.addEventListener("click", openRoutine);
  el.routineStripMore.addEventListener("click", openRoutine);
  el.routineStripToggle.addEventListener("click", function () {
    routineStripOpen = !routineStripOpen;
    renderRoutineStrip();
  });
  el.routineBack.addEventListener("click", function () { showScreen("main"); });

  el.routineEnabled.addEventListener("change", function () {
    if (!saveRoutine({ on: el.routineEnabled.checked, slots: routine.slots })) {
      el.routineEnabled.checked = routine.on;
      return;
    }
    renderRoutineNow();
    renderRoutineStrip();
    // Switching the routine off takes the nudge with it, since the minute it
    // would fire at is worked out from the routine and nothing else.
    renderRemind();
    // The sleep forecast takes its hour from the routine while it is on, and
    // the sleep banner steps aside for it, so both have to change hands the
    // moment this does rather than on the next tick — switched off mid-sleep,
    // a second with no line about the sleep at all reads as a lost entry.
    renderForecast();
    renderSleepBanner();
    showToast(routine.on ? "Following the routine" : "Routine switched off");
  });

  el.routineSlots.addEventListener("change", function (ev) {
    var input = ev.target.closest ? ev.target.closest(".rs-time") : null;
    if (!input) return;
    updateRoutineSlot(parseInt(input.getAttribute("data-index"), 10),
      input.getAttribute("data-field"), input.value);
  });

  el.routineSlots.addEventListener("click", function (ev) {
    var btn = ev.target.closest ? ev.target.closest(".rs-delete") : null;
    if (!btn) return;
    var index = parseInt(btn.getAttribute("data-index"), 10);
    var slots = routine.slots.filter(function (s, i) { return i !== index; });
    if (!slots.length) {
      showError("A routine needs at least one step");
      return;
    }
    if (!saveRoutine({ on: routine.on, slots: slots })) return;
    renderRoutineScreen();
    renderRoutineNow();
    renderRoutineStrip();
  });

  // A new step lands on the current hour rather than at midnight: nearer to
  // whatever prompted adding it, and a shorter drag from there to the time
  // actually wanted.
  function addRoutineSlot(kind) {
    if (routine.slots.length >= MAX_ROUTINE_SLOTS) {
      showError("That is as long as a routine can get");
      return;
    }
    var now = new Date();
    var slot = { time: pad2(now.getHours()) + ":00", kind: kind };
    if (kind === "sleep") slot.until = pad2((now.getHours() + 2) % 24) + ":00";
    if (!saveRoutine({ on: routine.on, slots: routine.slots.concat([slot]) })) return;
    renderRoutineScreen();
    renderRoutineNow();
    renderRoutineStrip();
  }

  el.routineAddSleep.addEventListener("click", function () { addRoutineSlot("sleep"); });
  el.routineAddFeed.addEventListener("click", function () { addRoutineSlot("feed"); });

  // Throwing away a routine somebody has tuned deserves a second thought, and
  // this app has no dialogs — so the button asks for the second tap itself,
  // the same way the main buttons say what they logged on their own faces.
  var resetArmed = null;

  // The button names what it would put there, because at six different ages
  // it is six different days and "the suggested routine" would not say which.
  function disarmRoutineReset() {
    clearTimeout(resetArmed);
    resetArmed = null;
    el.routineReset.textContent = ageDaysAt(new Date()) === null
      ? "\u21a9\ufe0f Back to the suggested routine"
      : "\u21a9\ufe0f The suggested day at " + suggestedRoutine().label;
    el.routineReset.classList.remove("armed");
  }

  el.routineReset.addEventListener("click", function () {
    if (!resetArmed) {
      el.routineReset.textContent = "\u21a9\ufe0f Tap again to replace this routine";
      el.routineReset.classList.add("armed");
      resetArmed = setTimeout(disarmRoutineReset, 5000);
      return;
    }
    disarmRoutineReset();
    var band = suggestedRoutine();
    if (!saveRoutine({ on: routine.on, slots: band.slots })) return;
    renderRoutineScreen();
    renderRoutineNow();
    renderRoutineStrip();
    showToast("The suggested day at " + band.label);
  });

  // ---------- actions ----------

  function addEvent(type, isoTime, nappy, value, label, unit, fedMin, fedWith, text, link, fedMl, settle, side) {
    var event = { id: uuid(), type: type, time: isoTime || new Date().toISOString() };
    if (NAPPY_TYPES[nappy]) event.nappy = nappy;
    if (type === "feed" && fedMin > 0) event.fedMin = Math.round(fedMin);
    if (type === "feed" && fedMl > 0) event.fedMl = Math.round(fedMl);
    // Stamped now rather than looked up later: the setting is a default for
    // feeds as they happen, not a verdict on ones already logged.
    if (type === "feed") {
      var source = feedSource(fedWith === undefined ? defaultFedWith() : fedWith);
      if (source) event.fedWith = source.id;
    }
    if (MEASURES[type] && isFinite(value) && value > 0) event.value = value;
    if (label) event.label = label;
    if (unit) event.unit = unit;
    if (type === "note" && text) event.text = text;
    if (type === "note" && link) event.link = link;
    if (type === "sleep_start" && cleanSettle(settle)) event.settle = cleanSettle(settle);
    if (type === "feed" && FEED_SIDES[side]) event.side = side;
    touch(event);
    events.push(event);
    if (!saveEvents(events)) return null;
    renderAll();
    return event.id;
  }

  function flashButton(btn) {
    btn.classList.add("active-flash");
    setTimeout(function () {
      btn.classList.remove("active-flash");
    }, 250);
  }

  // The card below the buttons already says what was logged, but the eye is on
  // the button that was just pressed, and a quarter-second flash is easy to
  // miss in the dark with a baby in the other arm. Saying it on the button
  // itself, with the time, is what stops the same feed being tapped in four
  // times: the second tap now visibly disagrees with the first.
  var noteTimers = {};

  function confirmOnButton(btn, note, key, at) {
    // A part of the split Feed button is too narrow for the word.
    note.textContent = (btn.classList.contains("feed-part") ? "✓ " : "Logged ") + formatClockTime(at);
    btn.classList.add("just-logged");
    clearTimeout(noteTimers[key]);
    noteTimers[key] = setTimeout(function () {
      note.textContent = "";
      btn.classList.remove("just-logged");
    }, LOGGED_NOTE);
  }

  function quickLog(type, btn, note, key) {
    flashButton(btn);
    var id = addEvent(type);
    if (!id) return null;
    var saved = events.filter(function (e) { return e.id === id; })[0];
    confirmOnButton(btn, note, key, new Date(saved ? saved.time : Date.now()));
    return id;
  }

  // Which of the feed buttons logged the feed the card is about, so moving
  // its time re-stamps "Logged …" on that one.
  var feedButtonInUse = null;

  el.btnFeed.addEventListener("click", function () {
    feedButtonInUse = [el.btnFeed, el.feedNote, "feed"];
    var id = quickLog("feed", el.btnFeed, el.feedNote, "feed");
    if (id) showNextUp("feed", id);
  });

  // ---------- the feed button split by breast ----------

  // Breastfed: the Feed button becomes L | R, and a tap is a whole feed — the
  // breast, that side, ten minutes — with the card open to change any of it.
  // Mixed: L | 🍼 | R, the bottle in the middle asking how much as before.
  // Anything else keeps the one button.
  function feedSplitMode() {
    var regime = loadFeeding();
    if (regime === "breast") return "LR";
    if (regime === "mixed") return "LBR";
    return "";
  }

  function renderFeedSplit() {
    var mode = feedSplitMode();
    el.actions.classList.toggle("feed-split-on", !!mode);
    el.btnFeed.hidden = !!mode;
    el.feedSplit.hidden = !mode;
    el.btnFeedBottle.hidden = mode !== "LBR";
    if (!mode) return;
    var last = lastFeedSide();
    [["L", el.feedBadgeL, el.btnFeedL], ["R", el.feedBadgeR, el.btnFeedR]].forEach(function (part) {
      var isLast = !!last && last.side === part[0];
      part[1].hidden = !isLast;
      part[2].setAttribute("aria-label", "Breast feed, " + FEED_SIDES[part[0]].en +
        (isLast ? " — the last side, at " + formatClockTime(last.at) : ""));
    });
  }

  function logBreastFeed(side, btn, note) {
    feedButtonInUse = [btn, note, "feed" + side];
    flashButton(btn);
    var id = addEvent("feed", null, "", null, "", "", FEED_SIDE_DEFAULT_MIN, "breast",
      "", "", 0, 0, side);
    if (!id) return;
    var saved = events.filter(function (e) { return e.id === id; })[0];
    confirmOnButton(btn, note, "feed" + side, new Date(saved ? saved.time : Date.now()));
    showNextUp("feed", id);
  }

  el.btnFeedL.addEventListener("click", function () { logBreastFeed("L", el.btnFeedL, el.feedNoteL); });
  el.btnFeedR.addEventListener("click", function () { logBreastFeed("R", el.btnFeedR, el.feedNoteR); });
  el.btnFeedBottle.addEventListener("click", function () {
    feedButtonInUse = [el.btnFeedBottle, el.feedNoteBottle, "feedB"];
    flashButton(el.btnFeedBottle);
    var id = addEvent("feed", null, "", null, "", "", 0, "formula");
    if (!id) return;
    var saved = events.filter(function (e) { return e.id === id; })[0];
    confirmOnButton(el.btnFeedBottle, el.feedNoteBottle, "feedB", new Date(saved ? saved.time : Date.now()));
    showNextUp("feed", id);
  });

  el.btnDiaper.addEventListener("click", function () {
    var id = quickLog("diaper", el.btnDiaper, el.diaperNote, "diaper");
    if (id) showNextUp("diaper", id);
  });

  el.btnSleep.addEventListener("click", function () {
    var sleeping = isSleepingNow();
    var id = quickLog(sleeping ? "sleep_end" : "sleep_start", el.btnSleep, el.sleepNote, "sleep");
    // Put down to the app's own white noise: that much is already known, so
    // the card opens with it ticked rather than asking for it.
    if (id && !sleeping && noiseOn && !noiseIsStandby() && !musicTrackFor(noise.sound)) {
      var down = events.filter(function (e) { return e.id === id; })[0];
      if (down) {
        setMarks(down, ["noise"]);
        saveEvents(events);
      }
    }
    // Never starts a sound; it only lets go of a borrowed Standby.
    if (id) afterSleepLogged(!sleeping);
    // Waking up does not start a new gap, so there is nothing to plan there —
    // but the card still opens for it, purely for the time correction below,
    // which renderNextUp hides the forecast half of when the event is a wake.
    if (id) showNextUp("sleep", id);
  });

  // One tap for the sequence that otherwise means three: baby wakes, the
  // nappy gets changed (assumed wee & poo — the common case on waking) a
  // few minutes later, feeding starts a few minutes after that and takes
  // WAKE_CHANGE_FEED_MIN itself. Backdated at fixed five-minute steps
  // ending now, rather than opened as three separate taps — the "what
  // time did this actually start" card is what the manual form and each
  // entry's own edit are for if five minutes or fifteen minutes was not
  // quite right this time.
  function quickWakeChangeFeed() {
    if (!isSleepingNow()) return;
    var now = Date.now();
    var wakeId = addEvent("sleep_end", new Date(now - 2 * WAKE_CHANGE_FEED_GAP).toISOString());
    if (!wakeId) return;
    var nappyId = addEvent("diaper", new Date(now - WAKE_CHANGE_FEED_GAP).toISOString(), "both");
    var feedId = addEvent("feed", new Date(now).toISOString(), null, undefined, undefined, undefined,
      WAKE_CHANGE_FEED_MIN);
    var ids = [wakeId, nappyId, feedId].filter(Boolean);

    afterSleepLogged(false);

    var atWake = eventById(wakeId), atNappy = eventById(nappyId), atFeed = eventById(feedId);
    var summary = "Logged: woke " + (atWake ? formatClockTime(new Date(atWake.time)) : "") +
      (atNappy ? " · nappy (wee & poo) " + formatClockTime(new Date(atNappy.time)) : "") +
      (atFeed ? " · feed " + formatClockTime(new Date(atFeed.time)) : "");

    showToast(summary, function () {
      var stripped = ids.map(tombstoneEventQuiet).filter(Boolean);
      if (!stripped.length) return;
      saveEvents(events);
      renderAll();
    });
  }

  function eventById(id) {
    return id ? events.filter(function (e) { return e.id === id; })[0] : null;
  }

  el.btnWakeChangeFeed.addEventListener("click", quickWakeChangeFeed);

  // ---------- export ----------

  function downloadFile(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      return true;
    } catch (e) {
      showError("Couldn't save the file");
      return false;
    }
  }

  function exportBaseName() {
    return "baby-tracker-" + dayKeyOf(new Date());
  }

  function csvEscape(value) {
    var s = value == null ? "" : String(value);
    if (/[";,\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function buildCsv() {
    var analysis = analyzeSleep();
    var rows = [["id", "type", "label", "time_local", "time_iso", "duration_min", "fed_ml", "next_interval_min", "fed_with", "nappy", "value", "label", "unit", "updated_iso", "note", "link", "settle", "side", "settle_how", "settle_marks"]];
    sortedByTimeDesc(liveEvents()).forEach(function (e) {
      var duration = analysis.durationById[e.id];
      rows.push([
        e.id,
        e.type,
        eventTypeLabel(e.type),
        formatDateTimeLocal(new Date(e.time)),
        e.time,
        duration ? Math.round(duration / MS_MIN) : (fedMinutesOf(e) || ""),
        fedMlOf(e) || "",
        customMinutesOf(e) || "",
        fedWithOf(e),
        nappyOf(e) || "",
        measureValueOf(e) === null ? "" : e.value,
        measureLabelOf(e),
        measureUnitOf(e),
        updatedAtOf(e),
        noteTextOf(e),
        noteLinkOf(e),
        settleOf(e) || "",
        sideOf(e) || "",
        howOf(e).join(" "),
        marksOf(e).join(" ")
      ]);
    });
    return rows.map(function (r) { return r.map(csvEscape).join(","); }).join("\r\n");
  }

  function buildMarkdown() {
    var analysis = analyzeSleep();
    var name = loadName().trim() || "Baby";
    var groups = groupByDay(sortedByTimeDesc(liveEvents()));
    var out = [];

    out.push("# " + name + " — log");
    out.push("");
    out.push("Exported: " + formatDateTimeLocal(new Date()) + "  ");
    out.push("Entries: " + liveEvents().length);
    out.push("");

    groups.forEach(function (group) {
      out.push("## " + formatDateHeader(group.date));
      out.push("");
      out.push(daySummary(group, analysis));
      out.push("");
      out.push("| Time | Event | Duration |");
      out.push("| --- | --- | --- |");
      sortedByTimeAsc(group.events).forEach(function (e) {
        var duration = analysis.durationById[e.id] ||
          (fedMinutesOf(e) ? fedMinutesOf(e) * MS_MIN : 0);
        // A pipe in a note's own text would otherwise split the table row.
        var noteText = noteTextOf(e).replace(/\|/g, "\\|");
        var noteLink = noteLinkOf(e);
        out.push("| " + formatClockTime(new Date(e.time)) +
          " | " + eventTypeIcon(e.type) + " " + eventTypeLabel(e.type) +
          (nappyOf(e) ? " (" + NAPPY_TYPES[e.nappy].label.toLowerCase() + ")" : "") +
          (feedDetailText(e) ? " (" + feedDetailText(e) + ")" : "") +
          (settleDetailText(e) ? " (" + settleDetailText(e) + ")" : "") +
          (measureValueOf(e) !== null ? " — " + measureLine(e) : "") +
          (noteText ? " — " + noteText : "") +
          (noteLink ? " ([photo](" + noteLink + "))" : "") +
          " | " + (duration ? formatDuration(duration) : "—") + " |");
      });
      out.push("");
    });

    return out.join("\n");
  }

  function guardEmpty() {
    if (liveEvents().length) return false;
    showToast("Nothing to export yet");
    return true;
  }

  el.exportCsv.addEventListener("click", function () {
    if (guardEmpty()) return;
    // BOM so Excel detects UTF-8 and Cyrillic labels survive.
    if (downloadFile(exportBaseName() + ".csv", "﻿" + buildCsv(), "text/csv;charset=utf-8")) {
      showToast("CSV saved");
    }
  });

  el.exportMd.addEventListener("click", function () {
    if (guardEmpty()) return;
    if (downloadFile(exportBaseName() + ".md", buildMarkdown(), "text/markdown;charset=utf-8")) {
      showToast("Markdown saved");
    }
  });

  el.exportJson.addEventListener("click", function () {
    // A full backup, not a log report — CSV, Markdown and the AI summary all
    // guard on events because that is all they contain, but a family with
    // appointments or a shopping list and nothing logged yet still has
    // something worth saving here.
    if (!liveEvents().length && !livePlans().length && !liveShopping().length &&
        !liveRotaShifts().length && !liveMilk().length && !liveJournal().length) {
      showToast("Nothing to export yet");
      return;
    }
    var payload = JSON.stringify({
      name: loadName(),
      nameFont: storedNameFont(),
      dob: loadDob(),
      feeding: loadFeeding(),
      intervals: intervals,
      photoAlbum: loadPhotoAlbum(),
      night: nightWindow,
      routine: routineForDoc(),
      goals: goalsState,
      rotaShifts: rotaShifts,
      plans: plans,
      shopping: shopping,
      milk: milk,
      journal: journal,
      events: sortedByTimeDesc(events)   // tombstones included on purpose
    }, null, 2);
    if (downloadFile(exportBaseName() + ".json", payload, "application/json;charset=utf-8")) {
      try { localStorage.setItem(BACKUP_AT_KEY, new Date().toISOString()); } catch (e) { /* only a reminder */ }
      showToast("Backup saved");
    }
  });

  // ---------- share links ----------

  // The payload rides in the URL fragment, which browsers never send to the
  // server — so GitHub Pages sees none of it. Order here is part of the wire
  // format: appending is safe, reordering is not.
  // Append only — the index is the wire format, so reordering breaks old links.
  var SHARE_TYPES = ["feed", "diaper", "sleep_start", "sleep_end", "weight", "height", "temp", "head", "other"];
  var SHARE_NAPPIES = ["", "wet", "dirty", "both", "dry"];
  var SHARE_VERSION = 1;
  // Past this, messaging apps start mangling links.
  var SHARE_COMFORTABLE_CHARS = 8000;

  function bytesToBase64Url(bytes) {
    var binary = "";
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function base64UrlToBytes(text) {
    var b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var binary = atob(b64);
    var out = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  function deflate(text) {
    var bytes = new TextEncoder().encode(text);
    if (typeof CompressionStream !== "function") return Promise.resolve({ bytes: bytes, packed: false });
    return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw")))
      .arrayBuffer()
      .then(function (buf) { return { bytes: new Uint8Array(buf), packed: true }; })
      .catch(function () { return { bytes: bytes, packed: false }; });
  }

  function inflate(bytes, packed) {
    if (!packed) return Promise.resolve(new TextDecoder().decode(bytes));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")))
      .arrayBuffer()
      .then(function (buf) { return new TextDecoder().decode(buf); });
  }

  function secondsOf(iso) {
    return Math.round(new Date(iso).getTime() / 1000);
  }

  function eventsToShare(days) {
    if (!days) return events.slice();
    var cutoff = Date.now() - days * MS_DAY;
    // An old entry deleted this morning has a recent updatedAt, and that
    // deletion is exactly what the other phone needs.
    return events.filter(function (e) {
      return new Date(e.time) >= cutoff || new Date(updatedAtOf(e)) >= cutoff;
    });
  }

  function buildSharePayload(days) {
    // A note's text and any link can run well past the size a share link
    // stays comfortable at, and there is no column here for them anyway —
    // left out, rather than shipped as a row missing its own content. Sync
    // and a full JSON backup still carry it in full.
    var chosen = eventsToShare(days).filter(function (e) {
      return SHARE_TYPES.indexOf(e.type) !== -1;
    });
    return {
      v: SHARE_VERSION,
      n: loadName(),
      s: storedNameFont(),
      b: loadDob(),
      f: loadFeeding(),
      i: [intervals.feed, intervals.diaper, intervals.sleep],
      e: chosen.map(function (e) {
        return [
          e.id,
          SHARE_TYPES.indexOf(e.type),
          secondsOf(e.time),
          secondsOf(updatedAtOf(e)),
          SHARE_NAPPIES.indexOf(nappyOf(e) || ""),
          measureValueOf(e) === null ? 0 : e.value,
          customMinutesOf(e) || 0,
          isDeleted(e) ? 1 : 0,
          measureLabelOf(e),
          measureUnitOf(e),
          fedMinutesOf(e) || 0,
          FEED_SOURCE_IDS.indexOf(fedWithOf(e)),
          fedMlOf(e) || 0,
          settleOf(e) || 0,
          FEED_SIDE_IDS.indexOf(sideOf(e) || ""),
          // 137 read one way here, by its place in the list; it still finds
          // the first of them. The whole set goes at the end.
          SETTLE_HOW.map(function (h) { return h.id; }).indexOf(howOf(e)[0] || ""),
          pickBits(SETTLE_MARKS, marksOf(e)),
          pickBits(SETTLE_HOW, howOf(e))
        ];
      })
    };
  }

  function pickBits(list, ids) {
    return list.reduce(function (bits, item, i) {
      return ids.indexOf(item.id) !== -1 ? bits | (1 << i) : bits;
    }, 0);
  }

  function bitsToPicks(list, bits) {
    return list.filter(function (item, i) { return bits & (1 << i); }).map(function (item) { return item.id; });
  }

  function readSharePayload(payload) {
    if (!payload || payload.v !== SHARE_VERSION || !Array.isArray(payload.e)) return null;
    // `s` was appended later, so a link made before it simply has no style.
    var out = { name: payload.n || "", nameFont: payload.s || "", dob: payload.b || "",
      feeding: payload.f || "", intervals: null, events: [] };
    if (Array.isArray(payload.i) && payload.i.length === 3) {
      out.intervals = { feed: payload.i[0], diaper: payload.i[1], sleep: payload.i[2] };
    }
    payload.e.forEach(function (row) {
      if (!Array.isArray(row) || row.length < 8) return;
      var type = SHARE_TYPES[row[1]];
      if (!type) return;
      var entry = {
        id: row[0],
        type: type,
        time: new Date(row[2] * 1000).toISOString(),
        updatedAt: new Date(row[3] * 1000).toISOString()
      };
      if (SHARE_NAPPIES[row[4]]) entry.nappy = SHARE_NAPPIES[row[4]];
      if (row[5]) entry.value = row[5];
      if (row[6]) entry.nextMin = row[6];
      if (row[7]) entry.deleted = true;
      if (row[8]) entry.label = cleanText(row[8], MAX_LABEL);
      if (row[9]) entry.unit = cleanText(row[9], MAX_UNIT);
      // Appended after the fact: an older link simply has no tenth column.
      if (row[10] && type === "feed") entry.fedMin = row[10];
      if (row[11] > 0 && type === "feed") entry.fedWith = FEED_SOURCE_IDS[row[11]];
      // Appended after the fact in its turn: a link made before bottles were
      // measured simply has no twelfth column.
      if (row[12] && type === "feed") entry.fedMl = row[12];
      // And again: a link from before settling was rated has no thirteenth.
      if (cleanSettle(row[13]) && type === "sleep_start") entry.settle = cleanSettle(row[13]);
      // And the breast, after that.
      if (row[14] > 0 && FEED_SIDE_IDS[row[14]] && type === "feed") entry.side = FEED_SIDE_IDS[row[14]];
      // How she went down, and what was around it, after that again.
      if (type === "sleep_start" && row[17] > 0) setHow(entry, bitsToPicks(SETTLE_HOW, row[17]));
      else if (type === "sleep_start" && row[15] >= 0 && SETTLE_HOW[row[15]]) setHow(entry, [SETTLE_HOW[row[15]].id]);
      if (type === "sleep_start" && row[16] > 0) setMarks(entry, bitsToPicks(SETTLE_MARKS, row[16]));
      out.events.push(entry);
    });
    return out;
  }

  function encodeShare(days) {
    var payload = buildSharePayload(days);
    return deflate(JSON.stringify(payload)).then(function (result) {
      return {
        count: payload.e.length,
        text: (result.packed ? "1" : "0") + bytesToBase64Url(result.bytes)
      };
    });
  }

  function decodeShare(text) {
    if (!text || text.length < 2) return Promise.resolve(null);
    var packed = text.charAt(0) === "1";
    var bytes;
    try {
      bytes = base64UrlToBytes(text.slice(1));
    } catch (e) {
      return Promise.resolve(null);
    }
    return inflate(bytes, packed)
      .then(function (json) { return readSharePayload(JSON.parse(json)); })
      .catch(function () { return null; });
  }

  function shareUrlFor(text) {
    return location.origin + location.pathname + "#s=" + text;
  }

  // ---------- import ----------

  function parseCsvLine(line, delim) {
    var out = [];
    var cur = "";
    var inQuotes = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (line.charAt(i + 1) === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delim) {
        out.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function parseCsvImport(text) {
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim() !== ""; });
    if (lines.length < 2) return null;
    var delim = lines[0].split(";").length >= lines[0].split(",").length ? ";" : ",";
    var header = parseCsvLine(lines[0], delim).map(function (h) { return h.trim().toLowerCase(); });

    var iType = header.indexOf("type");
    var iId = header.indexOf("id");
    var iIso = header.indexOf("time_iso");
    var iTime = header.indexOf("time");
    var iLocal = header.indexOf("time_local");
    var iNext = header.indexOf("next_interval_min");
    var iNappy = header.indexOf("nappy");
    var iValue = header.indexOf("value");
    var iUpdated = header.indexOf("updated_iso");
    var iLabel = header.indexOf("label");
    var iUnit = header.indexOf("unit");
    var timeCol = iIso >= 0 ? iIso : (iTime >= 0 ? iTime : iLocal);
    if (iType < 0 || timeCol < 0) return null;

    var out = [];
    for (var i = 1; i < lines.length; i++) {
      var cells = parseCsvLine(lines[i], delim);
      out.push({
        id: iId >= 0 ? cells[iId] : "",
        type: (cells[iType] || "").trim(),
        time: (cells[timeCol] || "").trim(),
        nextMin: iNext >= 0 ? cells[iNext] : "",
        nappy: iNappy >= 0 ? (cells[iNappy] || "").trim() : "",
        value: iValue >= 0 ? (cells[iValue] || "").trim() : "",
        updatedAt: iUpdated >= 0 ? (cells[iUpdated] || "").trim() : "",
        label: iLabel >= 0 ? cells[iLabel] : "",
        unit: iUnit >= 0 ? cells[iUnit] : ""
      });
    }
    return out;
  }

  // The lists a backup carries alongside the entries. A backup may hold
  // none of the latter at all — the export guard has always allowed one
  // carrying only the diary, the shopping list, the rota or the freezer —
  // and until the freezer arrived nobody had tried restoring such a file to
  // notice it was refused on the way back in.
  var BACKUP_LISTS = ["plans", "shopping", "rotaShifts", "milk", "journal"];

  function parseJsonImport(text) {
    try {
      var parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
      if (!parsed || typeof parsed !== "object") return null;
      if (Array.isArray(parsed.events)) return parsed.events;
      var carries = BACKUP_LISTS.some(function (key) { return Array.isArray(parsed[key]); });
      return carries ? [] : null;
    } catch (e) {
      return null;
    }
  }

  // Two independent decisions: overwrite is for settings that are genuinely
  // newer than ours, takeIntervals for cases where the incoming numbers should
  // be adopted at all. Intervals always hold a value, so they can never be
  // "filled in when missing" the way a blank name can.
  function applyIncomingSettings(parsed) {
    if (!parsed) return;
    if (parsed.intervals && parsed.takeIntervals) {
      var changed = false;
      KINDS.forEach(function (kind) {
        var value = Number(parsed.intervals[kind]);
        if (value > 0 && value <= 24 * 60) {
          intervals[kind] = Math.round(value);
          changed = true;
        }
      });
      if (changed) {
        saveIntervals();
        buildIntervalOptions();
      }
    }
    // Only fill in a name when there isn't one, so an incoming file or link
    // never quietly renames a baby that already has one.
    if (parsed.dob && (parsed.overwrite || !loadDob())) {
      saveDob(String(parsed.dob));
      el.babyDob.value = loadDob();
      renderDobEcho();
    }
    if (parsed.name && (parsed.overwrite || !loadName().trim())) {
      saveName(String(parsed.name));
      el.babyName.value = String(parsed.name);
      renderName();
      renderNameFonts();
    }
    if (parsed.feeding && feedingOption(String(parsed.feeding)) &&
        (parsed.overwrite || !loadFeeding())) {
      saveFeeding(String(parsed.feeding));
      el.babyFeeding.value = loadFeeding();
    }
    // A style this phone has no font for is still worth storing: it is the
    // other phone's choice, it displays as the default here, and it survives
    // to be handed on rather than being quietly dropped.
    if (parsed.nameFont && knownNameFont(String(parsed.nameFont)) &&
        (parsed.overwrite || !storedNameFont())) {
      saveNameFont(String(parsed.nameFont));
      renderName();
      renderNameFonts();
    }
    // Same rule as the intervals beside it: taken when the incoming settings
    // are the newer ones, ignored otherwise.
    if (parsed.night && parsed.takeIntervals) {
      var incomingNight = sanitiseNightWindow(parsed.night);
      if (incomingNight.start !== nightWindow.start || incomingNight.end !== nightWindow.end) {
        try {
          localStorage.setItem(NIGHT_KEY, JSON.stringify(incomingNight));
          nightWindow = incomingNight;
        } catch (e) { /* a full store is reported elsewhere */ }
        if (el.nightStart.options.length) syncNightSelects();
      }
    }
    if (parsed.photoAlbum && (parsed.overwrite || !loadPhotoAlbum())) {
      savePhotoAlbum(String(parsed.photoAlbum));
      el.photoAlbum.value = loadPhotoAlbum();
    }
    // Same rule again: a routine is a household decision, so it travels with
    // the intervals and the night rather than being merged step by step.
    if (parsed.routine && parsed.takeIntervals) {
      var incomingRoutine = sanitiseRoutine(parsed.routine);
      if (JSON.stringify(incomingRoutine) !== JSON.stringify(routine)) {
        try {
          localStorage.setItem(ROUTINE_KEY, JSON.stringify(incomingRoutine));
          routine = incomingRoutine;
        } catch (e) { /* a full store is reported elsewhere */ }
        if (!el.screenRoutine.hidden) renderRoutineScreen();
        renderRoutineNow();
        renderRoutineStrip();
      }
    }
  }

  function applyBackupSettings(text) {
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return;
    }
    if (!parsed || Array.isArray(parsed)) return;
    // A restore is deliberate, so take the intervals it carries; the name and
    // date of birth still only fill blanks, so a file never renames a baby.
    applyIncomingSettings({
      name: parsed.name, nameFont: parsed.nameFont, dob: parsed.dob, feeding: parsed.feeding,
      intervals: parsed.intervals, photoAlbum: parsed.photoAlbum, night: parsed.night,
      routine: parsed.routine, takeIntervals: true, overwrite: false
    });
    // The same rule as sync: newer, and made by the phone that sets them.
    var restoredGoals = parsed.goals ? mergeGoals(parsed.goals, false)
      : adoptOldGoals(parsed.routine && parsed.routine.goals);
    if (restoredGoals) {
      if (!el.screenGoals.hidden) renderGoals();
      renderTonightPlan();
    }
    if (Array.isArray(parsed.plans) && mergePlans(parsed.plans)) {
      savePlans(plans);
      renderPlans();
    }
    if (Array.isArray(parsed.shopping) && mergeShopping(parsed.shopping)) {
      saveShopping(shopping);
      renderShopping();
    }
    if (Array.isArray(parsed.rotaShifts) && mergeRotaShifts(parsed.rotaShifts)) {
      saveRotaShifts(rotaShifts);
      renderRotaBanner();
      renderRotaWeek();
    }
    if (Array.isArray(parsed.milk) && mergeMilk(parsed.milk)) {
      saveMilk(milk);
      renderMilk();
    }
    if (Array.isArray(parsed.journal) && mergeJournal(parsed.journal)) {
      saveJournal(journal);
      loadJournalForm();
      renderJournal();
    }
  }

  // Anything arriving from another phone or a file, made safe to store.
  function normalisePlan(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim().replace(/[^A-Za-z0-9_-]/g, "");
    if (!id) return null;
    var date = String(raw.date || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    var plan = { id: id, title: cleanText(raw.title, MAX_PLAN_TITLE), date: date };
    if (/^\d{2}:\d{2}$/.test(String(raw.time || ""))) plan.time = String(raw.time);
    var place = cleanText(raw.place, MAX_PLAN_PLACE);
    if (place) plan.place = place;
    var note = cleanText(raw.note, MAX_PLAN_NOTE);
    if (note) plan.note = note;
    if (raw.deleted) plan.deleted = true;
    // A live appointment with no name is junk; a tombstone has none by design.
    if (!plan.title && !plan.deleted) return null;
    var stamped = new Date(String(raw.updatedAt || "").trim().replace(" ", "T"));
    plan.updatedAt = isNaN(stamped.getTime()) ? new Date().toISOString() : stamped.toISOString();
    return plan;
  }

  // Turns one incoming record into the shape we store, or null if it is junk.
  function normaliseImported(raw) {
    if (!raw || !TYPE_META[raw.type]) return null;
    var parsedTime = new Date(String(raw.time || "").trim().replace(" ", "T"));
    if (isNaN(parsedTime.getTime())) return null;

    var entry = { id: "", type: raw.type, time: parsedTime.toISOString() };

    var nextMin = Number(raw.nextMin);
    if (nextMin > 0 && nextMin <= 24 * 60) entry.nextMin = Math.round(nextMin);
    if (raw.type === "diaper" && NAPPY_TYPES[raw.nappy]) entry.nappy = raw.nappy;
    if (raw.type === "feed") {
      var fedMin = Number(raw.fedMin);
      if (fedMin > 0 && fedMin <= 24 * 60) entry.fedMin = Math.round(fedMin);
      var fedMl = Number(raw.fedMl);
      if (fedMl > 0 && fedMl <= MAX_FEED_ML) entry.fedMl = Math.round(fedMl);
      if (feedSource(raw.fedWith)) entry.fedWith = raw.fedWith;
      if (!raw.deleted && FEED_SIDES[raw.side]) entry.side = raw.side;
    }
    if (raw.type === "sleep_start" && !raw.deleted && cleanSettle(raw.settle)) {
      entry.settle = cleanSettle(raw.settle);
    }
    if (raw.type === "sleep_start" && !raw.deleted) {
      setHow(entry, raw.how);
      setMarks(entry, raw.marks);
    }
    // Skipped for a tombstone, which by design carries no reading at all:
    // deleting a weight strips its value the same way deleting a note strips
    // its text. Demanding one back here is what used to drop the tombstone on
    // arrival, so a measurement deleted on one phone stayed on the other.
    if (MEASURES[raw.type] && !raw.deleted) {
      var measured = Number(raw.value);
      if (!isFinite(measured) || measured <= 0) return null;
      entry.value = measured;
      if (MEASURES[raw.type].freeform) {
        var label = cleanText(raw.label, MAX_LABEL);
        if (!label) return null;
        entry.label = label;
        var unit = cleanText(raw.unit, MAX_UNIT);
        if (unit) entry.unit = unit;
      }
    }
    // A tombstone carries neither — deleting a note strips its text and
    // link the same way deleting anything else strips its reading.
    if (raw.type === "note" && !raw.deleted) {
      var noteText = cleanText(raw.text, MAX_NOTE_TEXT);
      if (!noteText) return null;
      entry.text = noteText;
      var noteLink = safeLink(raw.link);
      if (noteLink) entry.link = noteLink;
    }
    if (raw.deleted) entry.deleted = true;

    var stamped = new Date(String(raw.updatedAt || "").trim().replace(" ", "T"));
    entry.updatedAt = isNaN(stamped.getTime()) ? entry.time : stamped.toISOString();

    // Ids arrive from a file, so keep only characters safe to put in markup.
    // Every other id-producing path in the app (VOICE_NAME_RE included) has
    // to stay inside this same set — an id that gets through elsewhere but
    // is stripped here comes back different on its next pull and reads as
    // a second, new event rather than the same one again.
    entry.id = String(raw.id || "").trim().replace(/[^A-Za-z0-9_-]/g, "");
    return entry;
  }

  function mergeImported(list) {
    var byId = {};
    var seenKeys = {};
    events.forEach(function (e) {
      byId[e.id] = e;
      seenKeys[e.type + "|" + e.time] = true;
    });

    var added = 0;
    var updated = 0;
    var skipped = 0;
    var invalid = 0;

    list.forEach(function (raw) {
      var entry = normaliseImported(raw);
      if (!entry) {
        invalid++;
        return;
      }

      // Without an id there is nothing to match on but the content itself.
      if (!entry.id) {
        var contentKey = entry.type + "|" + entry.time;
        if (seenKeys[contentKey]) {
          skipped++;
          return;
        }
        entry.id = uuid();
        seenKeys[contentKey] = true;
        byId[entry.id] = entry;
        events.push(entry);
        added++;
        return;
      }

      var existing = byId[entry.id];
      if (!existing) {
        byId[entry.id] = entry;
        seenKeys[entry.type + "|" + entry.time] = true;
        events.push(entry);
        added++;
        return;
      }

      // Same record on both sides: the newer edit wins, whichever device made
      // it. A tie keeps what is here, so re-importing the same file is quiet.
      if (entry.updatedAt > updatedAtOf(existing)) {
        events[events.indexOf(existing)] = entry;
        byId[entry.id] = entry;
        updated++;
      } else {
        skipped++;
      }
    });

    if ((added || updated) && !saveEvents(events)) return;

    renderAll();
    var msg = "Added " + added + (added === 1 ? " entry" : " entries");
    if (updated) msg += ", " + updated + " updated";
    if (skipped) msg += ", " + skipped + " unchanged";
    if (invalid) msg += ", " + invalid + " not recognised";
    showToast(msg);
  }

  function importFromText(text) {
    var clean = text.replace(/^﻿/, "").trim();
    if (!clean) {
      showToast("That file is empty");
      return;
    }
    var first = clean.charAt(0);
    var isJson = first === "[" || first === "{";
    var list = isJson ? parseJsonImport(clean) : parseCsvImport(clean);
    if (!list) {
      showToast("Couldn't read that file");
      return;
    }
    if (isJson) applyBackupSettings(clean);
    // Everything in a file with no entries has already been taken by the
    // line above. Running the entry merge over an empty list would answer
    // "Added 0 entries" on top of work it had nothing to do with.
    if (isJson && !list.length) {
      showToast("Backup restored");
      return;
    }
    mergeImported(list);
  }

  el.importBtn.addEventListener("click", function () {
    el.importFile.click();
  });

  el.importFile.addEventListener("change", function () {
    var file = el.importFile.files && el.importFile.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      importFromText(String(reader.result || ""));
      // Reset so picking the same file again still fires a change event.
      el.importFile.value = "";
    };
    reader.onerror = function () {
      showToast("Couldn't open that file");
      el.importFile.value = "";
    };
    reader.readAsText(file);
  });

  // ---------- screens ----------

  // The ⋯ list. Opening any screen shuts it, so it can never be left hanging
  // over a screen it does not belong to.
  function closeMoreMenu() {
    el.moreMenu.hidden = true;
    el.moreBackdrop.hidden = true;
    el.moreOpen.setAttribute("aria-expanded", "false");
  }

  function toggleMoreMenu() {
    if (el.moreMenu.hidden) {
      el.moreMenu.hidden = false;
      el.moreBackdrop.hidden = false;
      el.moreOpen.setAttribute("aria-expanded", "true");
    } else {
      closeMoreMenu();
    }
  }

  el.moreOpen.addEventListener("click", toggleMoreMenu);
  el.moreBackdrop.addEventListener("click", closeMoreMenu);
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && !el.moreMenu.hidden) closeMoreMenu();
  });

  // Which screen is up. The white-noise shortcut sits outside all of them
  // and needs to know: it belongs on the main screen, and anywhere at all
  // while the sound is running, so that stopping it is never a journey.
  var currentScreen = "main";

  function showScreen(name) {
    closeMoreMenu();
    currentScreen = name;
    el.screenMain.hidden = name !== "main";
    el.screenSettings.hidden = name !== "settings";
    el.screenInfo.hidden = name !== "info";
    el.screenAi.hidden = name !== "ai";
    el.screenPlan.hidden = name !== "plan";
    el.screenLeaps.hidden = name !== "leaps";
    el.screenHandover.hidden = name !== "handover";
    el.screenShop.hidden = name !== "shop";
    el.screenMilk.hidden = name !== "milk";
    el.screenJournal.hidden = name !== "journal";
    el.screenNoise.hidden = name !== "noise";
    el.screenRota.hidden = name !== "rota";
    el.screenRoutine.hidden = name !== "routine";
    el.screenGoals.hidden = name !== "goals";
    el.screenStats.hidden = name !== "stats";
    el.screenHelper.hidden = name !== "helper";
    if (name !== "helper") helperVoiceStop();
    renderNoiseFab();
    window.scrollTo(0, 0);
  }

  function showSettings(focusName) {
    renderHelperMisses();
    renderHelperVoice();
    showScreen("settings");
    if (focusName) el.babyName.focus();
  }

  function showMain() {
    showScreen("main");
  }

  el.settingsOpenBtn.addEventListener("click", function () { showSettings(false); });
  el.clockBannerBtn.addEventListener("click", function () {
    showSettings(false);
    el.clockZone.scrollIntoView({ block: "center" });
  });
  // Every Date in the app is made by the clock chosen at load, so a new one
  // takes a fresh start; nothing is lost, everything is already saved.
  el.clockZone.addEventListener("change", function () {
    try {
      if (el.clockZone.value) localStorage.setItem(CLOCK_KEY, el.clockZone.value);
      else localStorage.removeItem(CLOCK_KEY);
    } catch (e) {
      el.clockZone.value = clockChosen;
      return;
    }
    location.reload();
  });
  el.settingsBack.addEventListener("click", showMain);
  el.infoOpenBtn.addEventListener("click", function () { showScreen("info"); });
  el.infoBack.addEventListener("click", showMain);
  el.gsMore.addEventListener("click", function () { showScreen("info"); });
  el.statsOpenBtn.addEventListener("click", function () {
    showScreen("stats");
    renderStats();
  });
  el.statsBack.addEventListener("click", showMain);

  // ---------- sharing: sending ----------

  function describeSize(chars) {
    return (chars / 1024).toFixed(1) + " KB";
  }

  function legacyCopy(text) {
    try {
      var box = document.createElement("textarea");
      box.value = text;
      box.setAttribute("readonly", "");
      box.style.position = "fixed";
      box.style.top = "-1000px";
      document.body.appendChild(box);
      box.select();
      box.setSelectionRange(0, text.length);
      var ok = document.execCommand("copy");
      document.body.removeChild(box);
      return ok;
    } catch (e) {
      return false;
    }
  }

  // The Clipboard API needs a secure context, which an in-app browser may not
  // give us, so fall back to the old selection trick.
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text)
        .then(function () { return true; })
        .catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function appUrl() {
    return location.origin + location.pathname;
  }

  // Installed to the home screen, rather than sitting in a browser tab.
  function isStandalone() {
    if (window.navigator.standalone === true) return true;
    return !!(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  }

  function inviteText() {
    var who = loadName().trim();
    return "Baby Tracker — a simple log for " + (who ? who + "'s" : "our baby's") +
      " feeds, nappies and sleep.\n\n" +
      "Open this on your phone:\n" + appUrl() + "\n\n" +
      "You can use it straight from Safari, or add it to your Home Screen so it behaves like " +
      "an app. Worth knowing: on an iPhone those two keep separate copies of the data, so pick " +
      "one and stick to it.\n\n" +
      "Then I'll send you links with the entries I have logged. If you use Safari, just tap " +
      "one. If you added it to your Home Screen, don't tap the link — hold it, copy it, open " +
      "the app and paste it into Settings under Share. Either way it asks before merging, and " +
      "you can send one back the same way, so whatever either of us records ends up in both.";
  }

  var pendingSharePayload = null;

  // The share sheet takes the payload; the box is the fallback for copying by
  // hand, so it holds whatever is useful to paste.
  function offerToShare(payload, note, boxValue) {
    pendingSharePayload = payload;
    el.shareBox.value = boxValue;
    el.shareBox.hidden = false;
    el.shareStatus.textContent = note;
    el.shareStatus.hidden = false;
    el.shareSend.hidden = typeof navigator.share !== "function";
  }

  el.inviteCreate.addEventListener("click", function () {
    var text = inviteText();
    offerToShare(
      { title: "Baby Tracker", text: text, url: appUrl() },
      "Invitation ready — send it, then share entries once they have opened it.",
      text
    );
  });

  el.shareCreate.addEventListener("click", function () {
    var days = parseInt(el.shareRange.value, 10) || 0;
    el.shareCreate.disabled = true;
    encodeShare(days).then(function (result) {
      el.shareCreate.disabled = false;
      if (!result.count) {
        el.shareStatus.textContent = "Nothing to share in that period.";
        el.shareStatus.hidden = false;
        el.shareBox.hidden = true;
        el.shareSend.hidden = true;
        return;
      }
      var url = shareUrlFor(result.text);
      var note = result.count + (result.count === 1 ? " entry" : " entries") +
        " · " + describeSize(url.length);
      if (url.length > SHARE_COMFORTABLE_CHARS) {
        note += " — long enough that some messaging apps may break it. Try a shorter period, or send the JSON backup instead.";
      }
      offerToShare({
        title: "Baby Tracker",
        text: "Recent entries from " + (loadName().trim() || "the baby") + "'s log",
        url: url
      }, note, url);
    }).catch(function () {
      el.shareCreate.disabled = false;
      showError("Couldn't build the share link");
    });
  });

  el.shareSend.addEventListener("click", function () {
    if (typeof navigator.share !== "function" || !pendingSharePayload) return;
    navigator.share(pendingSharePayload).catch(function () { /* dismissed by the user */ });
  });

  // ---------- sharing: receiving ----------

  var pendingShare = null;
  var pendingShareLink = "";

  function clearShareHash() {
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {
      location.hash = "";
    }
  }

  function hideSharedIn() {
    pendingShare = null;
    pendingShareLink = "";
    el.sharedIn.hidden = true;
  }

  function offerSharedLog(incoming) {
    pendingShare = incoming;
    var live = incoming.events.filter(function (e) { return !e.deleted; }).length;
    var removed = incoming.events.length - live;
    var line = "This link carries " + live + (live === 1 ? " entry" : " entries");
    if (removed) line += " and " + removed + " deletion" + (removed === 1 ? "" : "s");
    line += ". Merging keeps everything you already have — only newer versions of the same entry replace yours.";
    el.sharedLine.textContent = line;
    // On iOS a Home Screen app and Safari keep entirely separate storage, and
    // a tapped link always lands in Safari. Offer a way to carry it across.
    var browserTab = !isStandalone();
    el.sharedTip.hidden = !browserTab;
    el.sharedCopy.hidden = !browserTab || !pendingShareLink;
    el.sharedIn.hidden = false;
  }

  el.sharedMerge.addEventListener("click", function () {
    if (!pendingShare) return;
    var incoming = pendingShare;
    hideSharedIn();
    applyIncomingSettings({
      name: incoming.name, nameFont: incoming.nameFont, dob: incoming.dob,
      feeding: incoming.feeding, intervals: incoming.intervals,
      takeIntervals: true, overwrite: false
    });
    mergeImported(incoming.events);
  });

  el.sharedCopy.addEventListener("click", function () {
    if (!pendingShareLink) return;
    copyText(shareUrlFor(pendingShareLink)).then(function (ok) {
      showToast(ok
        ? "Copied. Open the app from your Home Screen, then Settings → paste it under Share."
        : "Couldn't copy — select the link in the address bar instead.");
    });
  });

  el.sharedDiscard.addEventListener("click", function () {
    hideSharedIn();
    showToast("Shared log discarded");
  });

  // Opening a share link while the app is already on screen only changes the
  // fragment, which does not reload anything — so listen for that too.
  window.addEventListener("hashchange", function () { handleShareHash(); });

  // Accepts a whole link or just the payload, however it survived being
  // copied out of a chat.
  function payloadFromText(text) {
    var trimmed = String(text || "").trim();
    if (!trimmed) return "";
    var marker = trimmed.indexOf("#s=");
    if (marker >= 0) trimmed = trimmed.slice(marker + 3);
    return trimmed.replace(/\s+/g, "");
  }

  function receiveShareText(payload, onFailure) {
    return decodeShare(payload).then(function (incoming) {
      if (!incoming || !incoming.events.length) {
        onFailure();
        return false;
      }
      pendingShareLink = payload;
      showScreen("main");
      offerSharedLog(incoming);
      return true;
    });
  }

  el.pasteMerge.addEventListener("click", function () {
    var payload = payloadFromText(el.pasteBox.value);
    if (!payload) {
      showToast("Paste a share link first");
      return;
    }
    receiveShareText(payload, function () {
      showToast("That does not look like a share link");
    }).then(function (ok) {
      if (ok) el.pasteBox.value = "";
    });
  });

  function handleShareHash() {
    var match = /^#s=(.+)$/.exec(location.hash || "");
    if (!match) return;
    clearShareHash();
    receiveShareText(match[1], function () {
      showToast("That share link could not be read");
    });
  }

  // ---------- sync through a private repository ----------

  var syncConfig = loadSyncConfig();
  var syncTimer = null;
  var syncPoller = null;
  var syncInFlight = false;
  var applyingRemote = false;
  var syncQueued = false;
  var syncRetries = 0;
  var lastListing = null;
  var syncStartedAt = 0;
  var syncRun = 0;
  var syncRetryTimer = null;
  // The last document a fetch actually brought back, kept with the sha it
  // had. Before downloading it again, sync asks the cheap question — is the
  // sha still that one? — and on a match reuses this body instead, so every
  // line of the merge below runs on identical data having paid almost
  // nothing for it. Held in memory only: after a reload there is nothing to
  // compare against, so the next fetch is a plain download.
  var remoteCache = { repo: "", sha: null, doc: null };

  function forgetRemoteCache() {
    remoteCache = { repo: "", sha: null, doc: null };
  }
  var syncState = { kind: "idle", text: "", at: null };

  function bytesToBase64(bytes) {
    var binary = "";
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function textToBase64(text) {
    return bytesToBase64(new TextEncoder().encode(text));
  }

  function base64ToText(text) {
    var binary = atob(String(text).replace(/\s+/g, ""));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // An omitted path means the main document; an empty one means the
  // repository root, which is how the listing asks for it.
  function githubUrl(repo, path) {
    var at = (path === undefined || path === null) ? SYNC_PATH : path;
    return "https://api.github.com/repos/" + repo + "/contents/" + at;
  }

  function githubHeaders(token) {
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
  }

  // Every request to GitHub goes through here, and every one has a deadline.
  // A phone put away mid-sync can come back with its request neither answered
  // nor failed — iOS freezes it rather than ending it — and a sync that never
  // finishes holds the in-flight flag for good, so every later sync quietly
  // queues behind it and the phone stops hearing from the other one until the
  // app is closed. The deadline covers reading the body as well as the reply,
  // since a large log can stall halfway down just as easily.
  //
  // Resolves to { status, ok, body } with the body already parsed (null if it
  // was not JSON), or rejects with { timeout: true } or the network error.
  function githubRequest(url, opts, ms) {
    var options = opts || {};
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    if (controller) options.signal = controller.signal;
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        if (controller) { try { controller.abort(); } catch (e) {} }
        reject({ timeout: true });
      }, ms || SYNC_TIMEOUT);
      function finish(fn, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      }
      fetch(url, options).then(function (response) {
        return response.text().then(function (text) {
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
          finish(resolve, { status: response.status, ok: response.ok, body: body });
        });
      }).catch(function (err) {
        finish(reject, err);
      });
    });
  }

  function describeHttp(status) {
    if (status === 401) return "Token rejected — check it, or make a new one.";
    if (status === 403) return "GitHub refused. The token may lack Contents write access, or you have hit a rate limit.";
    if (status === 404) return "Repository or path not found. Check the owner/repo, and that the token can see it.";
    if (status === 409) return "Someone else wrote at the same moment.";
    return "GitHub returned " + status + ".";
  }

  // Reads the stored document. A 404 simply means nothing has been written yet.
  //
  // Past a megabyte the Contents API stops sending the file: the reply still
  // names it and its sha, but the content comes back empty. A log of a few
  // thousand entries gets there in a few months, and an empty reply read as
  // an empty log is the worst thing sync can do — the phone would find
  // nothing of the other phone's up there, conclude the copy up there was
  // missing everything of its own, and write its own log over the top. So a
  // reply with a sha and no content fetches the same file again as a git
  // blob by that sha, which is good to a hundred megabytes; and a document
  // that still cannot be read is refused outright rather than treated as
  // empty, so nothing is pushed over it.
  function downloadRemote(config, path) {
    return githubRequest(githubUrl(config.repo, path) + "?ref=HEAD&t=" + Date.now(), {
      headers: githubHeaders(config.token),
      cache: "no-store"
    }).then(function (reply) {
      if (reply.status === 404) {
        if (!path) forgetRemoteCache();
        return { doc: null, sha: null };
      }
      if (!reply.ok) throw { http: reply.status };
      var body = reply.body || {};
      var sha = body.sha || null;
      var content = body.content ? Promise.resolve(body.content) :
        (sha && body.size ? downloadBlob(config, sha) : Promise.resolve(""));
      return content.then(function (encoded) {
        var doc = null;
        try {
          doc = JSON.parse(base64ToText(encoded || ""));
        } catch (e) {
          doc = null;
        }
        if (doc !== null && (typeof doc !== "object" || Array.isArray(doc))) doc = null;
        // Only a document that came back whole may be served from memory
        // later; anything we could not parse is not worth keeping.
        if (!path) {
          if (doc && sha) remoteCache = { repo: config.repo, sha: sha, doc: doc };
          else forgetRemoteCache();
        }
        // A file that is really empty — made by hand, say — has nothing in
        // it to lose, so that one is still written over as before.
        if (sha && !doc && (body.size || encoded)) throw { unreadable: true };
        return { doc: doc, sha: sha };
      });
    });
  }

  // The same file by its sha, through the git database rather than the
  // Contents API, which is what still answers once the log is over a
  // megabyte. Base64 like the other, so the caller cannot tell them apart.
  function downloadBlob(config, sha) {
    return githubRequest("https://api.github.com/repos/" + config.repo + "/git/blobs/" + sha, {
      headers: githubHeaders(config.token),
      cache: "no-store"
    }, SYNC_BIG_TIMEOUT).then(function (reply) {
      if (!reply.ok) throw { http: reply.status };
      return (reply.body && reply.body.content) || "";
    });
  }

  // Asks what the stored document's sha is without downloading it, and the
  // archive folder's with it. The listing names every file and folder in the
  // repository root with its sha and no contents, so it stays small however
  // long the log grows — which is the whole point: a poll that finds the same
  // sha we already hold has learned everything it needed for a few hundred
  // bytes instead of the lot. A folder's sha is its tree's, which moves
  // whenever anything inside it does, so the same one request also says
  // whether any month of the archive has been written since we last looked.
  function remoteListing(config) {
    return listRemoteDir(config, "").then(function (entries) {
      var found = { logSha: null, archiveSha: null, journalSha: null, progressSha: null, planSha: null, rotaPlanSha: null };
      entries.forEach(function (entry) {
        if (!entry) return;
        if (entry.name === SYNC_PATH) found.logSha = entry.sha || null;
        if (entry.name === ARCHIVE_DIR && entry.type === "dir") found.archiveSha = entry.sha || null;
        if (entry.name === DNOTES_ROOT && entry.type === "dir") found.journalSha = entry.sha || null;
        if (entry.name === GOALS_PROGRESS_PATH && entry.type === "file") found.progressSha = entry.sha || null;
        if (entry.name === GOALS_PLAN_PATH && entry.type === "file") found.planSha = entry.sha || null;
        if (entry.name === ROTA_PLAN_PATH && entry.type === "file") found.rotaPlanSha = entry.sha || null;
      });
      return found;
    });
  }

  // The listing is asked for by the caller, once per sync, and handed in; a
  // listing that failed arrives as null and tells us nothing, so it falls
  // through to the ordinary download rather than guessing.
  function fetchRemote(config, listing) {
    var cached = remoteCache.doc && remoteCache.sha &&
      remoteCache.repo === config.repo ? remoteCache : null;
    if (cached && listing && listing.logSha && listing.logSha === cached.sha) {
      return Promise.resolve({ doc: cached.doc, sha: cached.sha, unchanged: true });
    }
    return downloadRemote(config);
  }

  // ---------- the archive: one file per month of the past ----------
  //
  // The settled past moves out of the live file into one file per calendar
  // month (UTC, by the entry's own time), which hardly ever changes, so a tap
  // sends about a week rather than the whole history. The rules that keep it
  // from ever losing an entry:
  //   - an entry is left out of the live file only when the index says its
  //     month file holds that version or a newer one (archiveCovers);
  //   - months are written before the live file that leaves them out, so a
  //     failure between the two leaves duplicates, never a gap;
  //   - a month is only ever merged into, over the sha just read, and one
  //     that cannot be read is not written at all;
  //   - the index is filled only from files read or written up there, and a
  //     month listing an entry this phone lacks is read again.

  function archivePath(month) {
    return ARCHIVE_DIR + "/events-" + month + ".json";
  }

  function monthOfEntry(event) {
    return String((event && event.time) || "").slice(0, 7);
  }

  // [{ month, sha }] for every month file in the folder; none at all when the
  // folder is not there yet.
  function listArchive(config) {
    return listRemoteDir(config, ARCHIVE_DIR).then(function (entries) {
      var months = [];
      entries.forEach(function (entry) {
        var m = entry && entry.type === "file" && ARCHIVE_NAME_RE.exec(entry.name || "");
        if (m && entry.sha) months.push({ month: m[1], sha: entry.sha });
      });
      return months;
    });
  }

  // { doc, sha }, with the same handling of a file past a megabyte and the
  // same refusal of one that cannot be read as the live document gets.
  function downloadArchiveMonth(config, month) {
    return downloadRemote(config, archivePath(month));
  }

  function archiveDocument(month, list) {
    return { app: "baby-tracker", kind: "archive", version: DOC_FORMAT, month: month,
      writtenBy: APP_VERSION, events: list };
  }

  function putArchiveMonth(config, month, list, sha) {
    return putRemote(config, archiveDocument(month, list), sha, archivePath(month));
  }

  // What this phone knows to be in each month's file up there: for every id,
  // the updatedAt of the copy in that file and whether it is a tombstone.
  // It is filled only from files actually read or actually written, never
  // from this phone's own log, because its one job is to answer "is this
  // entry safely up there already?" — and an entry is only ever left out of
  // the live file when the answer is yes. Kept in IndexedDB, so a phone does
  // not fetch the whole past again every time it is opened; held in memory
  // for the session wherever IndexedDB is not to be had, which costs one
  // full read of the archive per start and nothing in correctness.
  var archiveIndex = { months: {}, dirSha: null, repo: "" };
  var archiveIndexLoading = null;
  var archiveDbOpening = null;

  function archiveDb() {
    if (archiveDbOpening) return archiveDbOpening;
    archiveDbOpening = new Promise(function (resolve, reject) {
      var req;
      try {
        req = window.indexedDB.open(ARCHIVE_DB, 1);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(ARCHIVE_STORE)) {
          req.result.createObjectStore(ARCHIVE_STORE);
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error("blocked")); };
    });
    archiveDbOpening.catch(function () { archiveDbOpening = null; });
    return archiveDbOpening;
  }

  function archiveTx(mode, work) {
    if (!window.indexedDB) return Promise.reject(new Error("no IndexedDB"));
    return archiveDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(ARCHIVE_STORE, mode);
        var store = tx.objectStore(ARCHIVE_STORE);
        var result;
        var req = work(store);
        if (req) req.onsuccess = function () { result = req.result; };
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error("aborted")); };
      });
    });
  }

  // Resolves once the index is in memory, whatever became of IndexedDB.
  function loadArchiveIndex() {
    if (archiveIndexLoading) return archiveIndexLoading;
    archiveIndexLoading = archiveTx("readonly", function (store) {
      return store.getAll ? store.getAll() : null;
    }).then(function (records) {
      var loaded = { months: {}, dirSha: null, repo: "" };
      (records || []).forEach(function (rec) {
        if (!rec || !rec.key) return;
        if (rec.key === "__dir") {
          loaded.dirSha = rec.sha || null;
          loaded.repo = rec.repo || "";
        } else if (rec.sha && rec.ids && typeof rec.ids === "object") {
          loaded.months[rec.key] = { sha: rec.sha, ids: rec.ids };
        }
      });
      archiveIndex = loaded;
    }, function () { /* memory only, this session */ }).then(function () {
      // Kept for another repository, or another log entirely.
      if (syncConfig && archiveIndex.repo && archiveIndex.repo !== syncConfig.repo) archiveForget();
    });
    return archiveIndexLoading;
  }

  function archiveIdsOf(list) {
    var ids = {};
    (list || []).forEach(function (e) {
      if (e && e.id) ids[e.id] = [updatedAtOf(e), isDeleted(e) ? 1 : 0];
    });
    return ids;
  }

  // Memory first, always; the disk copy is a convenience and a failure to
  // write it is forgiven.
  function archiveSaveMonth(month, sha, list) {
    var rec = { key: month, sha: sha, ids: archiveIdsOf(list) };
    archiveIndex.months[month] = { sha: rec.sha, ids: rec.ids };
    archiveTx("readwrite", function (store) { return store.put(rec, month); }).catch(function () {});
  }

  function archiveDropMonth(month) {
    delete archiveIndex.months[month];
    archiveTx("readwrite", function (store) { return store.delete(month); }).catch(function () {});
  }

  function archiveSaveDir(sha, repo) {
    archiveIndex.dirSha = sha || null;
    archiveIndex.repo = repo || "";
    var rec = { key: "__dir", sha: archiveIndex.dirSha, repo: archiveIndex.repo };
    archiveTx("readwrite", function (store) { return store.put(rec, "__dir"); }).catch(function () {});
  }

  function archiveForget() {
    archiveIndex = { months: {}, dirSha: null, repo: "" };
    archiveTx("readwrite", function (store) { return store.clear(); }).catch(function () {});
  }

  // Is this very version of the entry, or a newer one, in its month's file
  // up there? The only question that allows an entry out of the live file.
  function archiveCovers(event) {
    var rec = archiveIndex.months[monthOfEntry(event)];
    var held = rec && rec.ids[event.id];
    return !!held && held[0] >= updatedAtOf(event);
  }

  function archiveHasMonths() {
    return Object.keys(archiveIndex.months).length > 0;
  }

  function putRemote(config, doc, sha, path) {
    var payload = {
      message: (doc && doc.kind === "archive" ? "Archive baby log " + doc.month : "Update baby log") +
        " (" + new Date().toISOString() + ")",
      // Sent without the indentation it used to carry: this file is a
      // transport between two phones, read only by the app, and the spaces
      // were about a fifth of every upload. The backup a person actually
      // opens is a separate export and is still laid out to be read.
      content: textToBase64(JSON.stringify(doc))
    };
    if (sha) payload.sha = sha;
    return githubRequest(githubUrl(config.repo, path), {
      method: "PUT",
      headers: githubHeaders(config.token),
      body: JSON.stringify(payload)
    }, SYNC_BIG_TIMEOUT).then(function (reply) {
      if (!reply.ok) throw { http: reply.status };
      var body = reply.body || {};
      return (body.content && body.content.sha) || null;
    });
  }

  // Lists the queue directory. Each file's name alone carries type + id +
  // time, so this one request is all sync needs to know what a voice
  // shortcut has dropped since the last look — no per-file read.
  function listRemoteDir(config, path) {
    return githubRequest(githubUrl(config.repo, path) + "?ref=HEAD&t=" + Date.now(), {
      headers: githubHeaders(config.token),
      cache: "no-store"
    }).then(function (reply) {
      if (reply.status === 404) return [];
      if (!reply.ok) throw { http: reply.status };
      return Array.isArray(reply.body) ? reply.body : [];
    });
  }

  // Best-effort: if it is already gone (another sync got there first) that
  // is the outcome we wanted anyway.
  function deleteRemoteFile(config, path, sha, message) {
    return githubRequest(githubUrl(config.repo, path), {
      method: "DELETE",
      headers: githubHeaders(config.token),
      body: JSON.stringify({ message: message || "Baby tracker: processed voice entry", sha: sha })
    }).then(function (reply) {
      if (!reply.ok && reply.status !== 404 && reply.status !== 409) throw { http: reply.status };
    }).catch(function () {});
  }

  // "feed__3f9c2b7a-…__20260815T153000Z.json" -> { id, type, time }. No
  // JSON body to parse — the filename is the whole record, which is why the
  // shortcut never needs to read the queue before it can write to it.
  function parseVoiceFilename(name) {
    var m = VOICE_NAME_RE.exec(String(name || ""));
    if (!m) return null;
    if (!VOICE_LOG_TYPES[m[1]] && !VOICE_SIGNAL_TYPES[m[1]]) return null;
    var time = null;
    if (m[3]) {
      var iso = m[3].replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z");
      time = new Date(iso);
      if (isNaN(time.getTime())) return null;
      time = time.toISOString();
    }
    return { id: m[2], type: m[1], time: time };
  }

  // The queue is turned into real events by id, so seeing the same file twice
  // is harmless, and the files are cleared out once taken. Failures here are
  // swallowed by the caller: a stalled voice entry waits for the next sync
  // rather than breaking the ordinary one.
  //
  // Listing and claiming are two functions rather than one because they carry
  // different risks. Listing is a read and costs nothing to be wrong about, so
  // it rides alongside the document fetch. Claiming deletes the file it took —
  // and a phone that claimed an entry and then found itself locked out of the
  // log would be sitting on the only copy left of it.
  function listVoiceQueue(config) {
    return listRemoteDir(config, VOICE_QUEUE_DIR).then(function (entries) {
      return (entries || []).filter(function (e) {
        return e && e.type === "file" && e.name && e.sha;
      });
    });
  }

  function claimVoiceQueue(config, files) {
    return Promise.resolve().then(function () {
      if (!files || !files.length) return 0;
      var byId = {};
      events.forEach(function (e) { byId[e.id] = e; });
      var changed = 0;
      var gone = [];
      files.forEach(function (file) {
        var parsed = parseVoiceFilename(file.name);
        if (parsed && VOICE_SIGNAL_TYPES[parsed.type]) {
          // Left for the other phones until it is old enough that none of
          // them would say anything about it anyway.
          if (cryIsOld(parsed)) gone.push(file);
          return;
        }
        gone.push(file);
        if (!parsed || byId[parsed.id]) return;
        var event = { id: parsed.id, type: parsed.type, time: parsed.time || new Date().toISOString() };
        if (event.type === "feed") {
          var source = feedSource(defaultFedWith());
          if (source) event.fedWith = source.id;
        }
        touch(event);
        events.push(event);
        byId[event.id] = event;
        changed++;
      });
      return Promise.all(gone.map(function (file) {
        return deleteRemoteFile(config, VOICE_QUEUE_DIR + "/" + file.name, file.sha);
      })).then(function () { return changed; });
    });
  }

  // Months whose index lists an entry this phone no longer has — a restored
  // backup, a browser that was cleared, anything that took the local copy
  // back behind the archive. Read again whatever their sha says. Tombstones
  // do not count: those are pruned here once old, and asking for them back
  // would mean reading the month again on every sync for ever.
  function archiveStaleMonths() {
    var have = {};
    events.forEach(function (e) { have[e.id] = true; });
    return Object.keys(archiveIndex.months).filter(function (month) {
      var ids = archiveIndex.months[month].ids;
      for (var id in ids) {
        if (Object.prototype.hasOwnProperty.call(ids, id) && !ids[id][1] && !have[id]) return true;
      }
      return false;
    });
  }

  // Brings the archive's news in: the month files written since we last
  // looked are read and merged, and the index is made to match the folder.
  // Nothing in here can fail the sync it rides in on. A month that cannot be
  // read, or does not arrive, is simply left out of the index, and an entry
  // the index does not cover always goes up in the live file — so the worst
  // a bad day for the archive can do is make that file bigger for a while.
  //
  // Resolves to { pulled, complete }: complete only when every month listed
  // up there is now in the index at its current sha.
  var archiveUnreadable = {};

  function syncArchive(config, listing) {
    return loadArchiveIndex().then(function () {
      if (!listing) return { pulled: 0, complete: false };
      if (!listing.archiveSha) {
        // No folder up there: nothing archived yet, or it was taken away by
        // hand. Either way the index has nothing true left to say.
        if (archiveHasMonths() || archiveIndex.dirSha) archiveForget();
        return { pulled: 0, complete: true };
      }
      var stale = archiveStaleMonths();
      if (listing.archiveSha === archiveIndex.dirSha && archiveIndex.repo === config.repo && !stale.length) {
        return { pulled: 0, complete: true };
      }
      return listArchive(config).then(function (months) {
        var listed = {};
        months.forEach(function (m) { listed[m.month] = m.sha; });
        Object.keys(archiveIndex.months).forEach(function (month) {
          if (!listed[month]) archiveDropMonth(month);
        });
        var pulled = 0;
        var complete = true;
        var todo = months.filter(function (m) {
          // Already found unreadable at this very sha: not worth fetching
          // again every minute. Its entries stay in the live file meanwhile.
          if (archiveUnreadable[m.month] === m.sha) {
            complete = false;
            return false;
          }
          var known = archiveIndex.months[m.month];
          return !known || known.sha !== m.sha || stale.indexOf(m.month) !== -1;
        });
        // One at a time: usually there are none, and on the day a phone
        // first meets the archive there is no hurry worth a burst.
        return todo.reduce(function (chain, m) {
          return chain.then(function () {
            return downloadArchiveMonth(config, m.month).then(function (got) {
              if (!got.doc || !got.sha) {
                archiveDropMonth(m.month);
                complete = false;
                return;
              }
              var list = (Array.isArray(got.doc.events) ? got.doc.events : [])
                .map(normaliseImported).filter(Boolean);
              pulled += mergeIntoLocal(list);
              archiveSaveMonth(m.month, got.sha, list);
            }, function (err) {
              if (err && err.unreadable) archiveUnreadable[m.month] = m.sha;
              archiveDropMonth(m.month);
              complete = false;
            });
          });
        }, Promise.resolve()).then(function () {
          if (complete) archiveSaveDir(listing.archiveSha, config.repo);
          return { pulled: pulled, complete: complete };
        });
      }, function () {
        return { pulled: 0, complete: false };
      });
    });
  }

  // ---------- folding the settled past into the archive ----------

  // Months found unreadable while folding, kept for the session so a broken
  // file is not fetched again on every sync. Whatever they would have taken
  // stays in the live file meanwhile.
  var foldBlocked = {};

  function foldableMonth(event) {
    var month = monthOfEntry(event);
    return /^\d{4}-\d{2}$/.test(month) && !foldBlocked[month];
  }

  // Due once anything has gone unchanged for HOT_DAYS + FOLD_SLACK_DAYS and
  // is not yet in the archive; it then takes everything past HOT_DAYS. So a
  // fold happens every few days, and the live file holds a week to ten days.
  function foldDue() {
    var limit = new Date(Date.now() - (HOT_DAYS + FOLD_SLACK_DAYS) * MS_DAY).toISOString();
    return events.some(function (e) {
      return updatedAtOf(e) < limit && foldableMonth(e) && !archiveCovers(e);
    });
  }

  // One list from two, by id, the newer version winning — the merge rule
  // everywhere else — with tombstones past their time left behind.
  function mergeArchiveLists(current, additions) {
    var byId = {};
    current.concat(additions).forEach(function (e) {
      if (!e || !e.id || tombstoneExpired(e)) return;
      var held = byId[e.id];
      if (!held || updatedAtOf(e) > updatedAtOf(held)) byId[e.id] = e;
    });
    return Object.keys(byId).map(function (id) { return byId[id]; }).sort(function (a, b) {
      return a.time < b.time ? -1 : a.time > b.time ? 1 : 0;
    });
  }

  // One month: read what is up there now, merge ours in, write it back over
  // the sha just read. Never a blind write — a month is only ever added to —
  // and a month that cannot be read is not written at all. A conflict means
  // another phone folded first: read again, merge again, try again.
  // Resolves to the number of entries the month brought down that this
  // phone did not have; rejects if the month could not be written.
  function foldMonth(config, month, additions, remaining) {
    return downloadArchiveMonth(config, month).then(function (got) {
      var current = (got.doc && Array.isArray(got.doc.events) ? got.doc.events : [])
        .map(normaliseImported).filter(Boolean);
      var brought = mergeIntoLocal(current);
      var merged = mergeArchiveLists(current, additions);
      return putArchiveMonth(config, month, merged, got.sha).then(function (sha) {
        if (!sha) throw { http: 0 };
        archiveSaveMonth(month, sha, merged);
        return brought;
      }, function (err) {
        if (err && (err.http === 409 || err.http === 422) && remaining > 0) {
          return foldMonth(config, month, additions, remaining - 1).then(function (more) {
            return brought + more;
          });
        }
        throw err;
      });
    }, function (err) {
      if (err && err.unreadable) foldBlocked[month] = true;
      throw err;
    });
  }

  // Every entry unchanged for HOT_DAYS and not yet in the archive goes into
  // its month's file, a month at a time, oldest first. The live file is
  // written afterwards by the ordinary push, and only leaves out what the
  // index now says is up there — so stopping part way, for any reason, just
  // leaves the rest in the live file until next time.
  // Resolves to the number of months written.
  function foldArchive(config) {
    var cutoff = new Date(Date.now() - HOT_DAYS * MS_DAY).toISOString();
    var byMonth = {};
    events.forEach(function (e) {
      if (updatedAtOf(e) >= cutoff || !foldableMonth(e) || archiveCovers(e)) return;
      var month = monthOfEntry(e);
      (byMonth[month] = byMonth[month] || []).push(e);
    });
    var written = 0;
    var brought = 0;
    var stopped = false;
    return Object.keys(byMonth).sort().reduce(function (chain, month) {
      return chain.then(function () {
        if (stopped) return;
        return foldMonth(config, month, byMonth[month], SYNC_RETRIES).then(function (n) {
          written++;
          brought += n;
        }, function () {
          stopped = true;
        });
      });
    }, Promise.resolve()).then(function () {
      if (brought) {
        saveEvents(events);
        renderAll();
      }
      return written;
    });
  }

  // Every entry, less those the archive is known to hold at this version or a
  // newer one. Nothing else is ever left out — not for being old, not for
  // anything — so a phone that has not managed to read the archive simply
  // sends more than it needs to.
  function liveFileEvents() {
    return events.filter(function (e) { return !archiveCovers(e); });
  }

  function localDocument() {
    var live = liveFileEvents();
    var doc = {
      app: "baby-tracker",
      // Still the old number while nothing is left out, so a copy that has
      // not been updated yet keeps working until the day it would not.
      version: live.length < events.length ? DOC_FORMAT : 4,
      // Not read by anything — it is for whoever opens the file on GitHub and
      // wants to know which release last touched it.
      writtenBy: APP_VERSION,
      meta: {
        name: loadName(),
        nameFont: storedNameFont(),
        dob: loadDob(),
        feeding: loadFeeding(),
        intervals: { feed: intervals.feed, diaper: intervals.diaper, sleep: intervals.sleep },
        photoAlbum: loadPhotoAlbum(),
        night: nightWindow,
        routine: routineForDoc(),
        updatedAt: metaStamp()
      },
      // Left out while there are none, so a phone with nothing to say never
      // puts an empty record up over one still on 138's way of keeping them.
      goals: goalsRecordEmpty(goalsState) ? undefined : goalsState,
      tonightShift: tonightShift.updatedAt ? tonightShift : undefined,
      events: live,
      plans: plans,
      shopping: shopping,
      rotaShifts: rotaShifts,
      milk: milk,
      journal: journal
    };
    // Not read by anything: for whoever opens the file on GitHub and wonders
    // where the rest went.
    if (archiveHasMonths()) {
      doc.archive = { dir: ARCHIVE_DIR, months: Object.keys(archiveIndex.months).sort() };
    }
    return doc;
  }

  function mergePlans(remotePlans) {
    var byId = {};
    plans.forEach(function (p) { byId[p.id] = p; });
    var changed = 0;
    (remotePlans || []).forEach(function (raw) {
      var plan = normalisePlan(raw);
      if (!plan || !plan.id) return;
      if (tombstoneExpired(plan)) return;
      var existing = byId[plan.id];
      if (!existing) {
        plans.push(plan);
        byId[plan.id] = plan;
        changed++;
      } else if (plan.updatedAt > updatedAtOf(existing)) {
        plans[plans.indexOf(existing)] = plan;
        byId[plan.id] = plan;
        changed++;
      }
    });
    return changed;
  }

  // Same rule as an imported file: newer wins per entry, ties keep what is here.
  function mergeIntoLocal(remoteEvents) {
    var byId = {};
    events.forEach(function (e) { byId[e.id] = e; });
    var changed = 0;
    (remoteEvents || []).forEach(function (raw) {
      var entry = normaliseImported(raw);
      if (!entry || !entry.id) return;
      if (tombstoneExpired(entry)) return;
      var existing = byId[entry.id];
      if (!existing) {
        events.push(entry);
        byId[entry.id] = entry;
        changed++;
      } else if (entry.updatedAt > updatedAtOf(existing)) {
        events[events.indexOf(existing)] = entry;
        byId[entry.id] = entry;
        changed++;
      }
    });
    return changed;
  }

  // "Up there" is the live file and the archive together: an entry the
  // archive holds at this version or newer needs nothing from us.
  function remoteHasNothingOfOurs(remoteEvents) {
    var remoteById = {};
    (remoteEvents || []).forEach(function (e) { if (e && e.id) remoteById[e.id] = e; });
    return events.some(function (e) {
      if (archiveCovers(e)) return false;
      var mirror = remoteById[e.id];
      return !mirror || updatedAtOf(e) > (mirror.updatedAt || mirror.time);
    });
  }

  function remoteMissesOurPlans(remotePlans) {
    var remoteById = {};
    (remotePlans || []).forEach(function (p) { if (p && p.id) remoteById[p.id] = p; });
    return plans.some(function (p) {
      var mirror = remoteById[p.id];
      return !mirror || updatedAtOf(p) > (mirror.updatedAt || "");
    });
  }

  function setSyncState(kind, text) {
    syncState = { kind: kind, text: text, at: kind === "ok" ? new Date() : syncState.at };
    renderSyncState();
  }

  function renderSyncState() {
    var node = el.syncStatus;
    node.classList.remove("is-ok", "is-busy", "is-bad");
    if (!syncConfig) {
      node.textContent = "Not connected. This phone keeps its entries to itself.";
      el.syncNow.hidden = true;
      el.syncDisconnect.hidden = true;
      el.syncConnect.textContent = "Connect and sync";
      return;
    }
    el.syncNow.hidden = false;
    el.syncDisconnect.hidden = false;
    el.syncConnect.textContent = "Save changes";
    if (syncState.kind === "busy") node.classList.add("is-busy");
    if (syncState.kind === "ok") node.classList.add("is-ok");
    if (syncState.kind === "bad") node.classList.add("is-bad");
    var when = syncState.at ? " · last synced " + formatClockTime(syncState.at) : "";
    node.textContent = (syncState.text || "Connected to " + syncConfig.repo) + when;
  }

  function syncNow(reason, joining) {
    if (!syncConfig) return Promise.resolve(false);
    // One still running is normally left to finish. But a phone put away in
    // the middle of one can be frozen with it, and its timers with it, so the
    // deadlines above have not had a chance to run; by the clock on the wall
    // it is long dead. That one is abandoned rather than waited for. Whatever
    // it was doing is harmless to let finish — a merge only ever adds, and a
    // write over a sha that has moved on is simply refused — but it no
    // longer gets a say in the status line or the in-flight flag.
    if (syncInFlight && Date.now() - syncStartedAt < SYNC_BIG_TIMEOUT + SYNC_TIMEOUT) {
      syncQueued = true;
      return Promise.resolve(false);
    }
    syncInFlight = true;
    syncStartedAt = Date.now();
    var run = ++syncRun;
    setSyncState("busy", "Syncing…");

    var attempt = function (remaining) {
      var config = syncConfig;
      // The voice queue lives in its own file per entry, so listing it runs
      // alongside the main document rather than blocking on it. A queue
      // hiccup (offline, a bad token) must never fail the sync it rode in
      // on, so it is swallowed here rather than left to reject the pair.
      var voicePromise = listVoiceQueue(config).catch(function () { return []; });
      // A refusal of the listing alone is survivable — the document is still
      // fetched the plain way. No answer at all is not: the download would
      // only sit through the same wait again.
      var listingPromise = remoteListing(config).catch(function (err) {
        if (err && err.http) return null;
        throw err;
      });
      var docPromise = listingPromise.then(function (listing) {
        return fetchRemote(config, listing).then(function (found) {
          found.listing = listing;
          lastListing = listing;
          return found;
        });
      });
      return Promise.all([docPromise, voicePromise]).then(function (results) {
        var found = results[0];
        var queued = results[1];
        // Before anything that could refuse the log: a phone that is behind
        // on the format can still tell somebody the baby is crying.
        hearCries(queued);
        var remoteDoc = found.doc || {};
        // Written in a shape this build has never heard of. Read nothing from
        // it, send nothing to it, claim nothing out of the queue — and hand
        // the number back so the status line can name it.
        var remoteFormat = parseInt(remoteDoc.version, 10);
        if (found.sha && isFinite(remoteFormat) && remoteFormat > DOC_FORMAT) {
          return { locked: remoteFormat, pulled: 0, pushed: 0 };
        }
        return claimVoiceQueue(config, queued)
          .catch(function () { return 0; })
          .then(function (pulledVoice) {
            return syncArchive(config, found.listing).then(function (fromArchive) {
              return mergeAndPush(config, found, remoteDoc, pulledVoice + fromArchive.pulled, remaining,
                fromArchive.complete);
            });
          });
      });
    };

    // Everything past the shape check: what came down is merged in, and what
    // this phone holds goes back up if the copy up there is missing any of it.
    function mergeAndPush(config, found, remoteDoc, pulledVoice, remaining, archiveComplete) {
      var remoteEvents = Array.isArray(remoteDoc.events) ? remoteDoc.events : [];
      var pulled = mergeIntoLocal(remoteEvents);
      var remotePlans = Array.isArray(remoteDoc.plans) ? remoteDoc.plans : [];
      var pulledPlans = mergePlans(remotePlans);
      if (pulledPlans) savePlans(plans);
      var remoteShopping = Array.isArray(remoteDoc.shopping) ? remoteDoc.shopping : [];
      var pulledShopping = mergeShopping(remoteShopping);
      if (pulledShopping) saveShopping(shopping);
      var remoteRotaShifts = Array.isArray(remoteDoc.rotaShifts) ? remoteDoc.rotaShifts : [];
      var pulledRotaShifts = mergeRotaShifts(remoteRotaShifts);
      if (pulledRotaShifts) saveRotaShifts(rotaShifts);
      var remoteMilk = Array.isArray(remoteDoc.milk) ? remoteDoc.milk : [];
      var pulledMilk = mergeMilk(remoteMilk);
      if (pulledMilk) saveMilk(milk);
      var remoteJournal = Array.isArray(remoteDoc.journal) ? remoteDoc.journal : [];
      var pulledJournal = mergeJournal(remoteJournal);
      if (pulledJournal) saveJournal(journal);

      var remoteMeta = remoteDoc.meta;
      // Before the settings, and on their own clock: see mergeGoals.
      var pulledGoals = remoteDoc.goals
        ? mergeGoals(remoteDoc.goals, joining)
        : adoptOldGoals(remoteMeta && remoteMeta.routine && remoteMeta.routine.goals);
      var pulledShift = mergeTonightShift(remoteDoc.tonightShift);
      if (pulledGoals || pulledShift) {
        if (pulledGoals && !el.screenGoals.hidden) renderGoals();
        renderTonightPlan();
      }
      applyingRemote = true;
      try {
        if (remoteMeta) {
          var stampBefore = metaStamp();
          // Three cases, in order. Connecting is a decision to join the log
          // that is already there, so on a first connection its settings win
          // outright however old they are — without that, a phone with a
          // name typed into it keeps that name and pushes it over everybody
          // else's on its first commit. After that, genuinely newer settings
          // replace ours. Failing both we still take what we are missing,
          // which is how a log written before settings carried a timestamp
          // still fills in a blank phone.
          var remoteNewer = joining || (remoteMeta.updatedAt || "") > metaStamp();
          applyIncomingSettings({
            name: remoteMeta.name,
            nameFont: remoteMeta.nameFont,
            dob: remoteMeta.dob,
            feeding: remoteMeta.feeding,
            intervals: remoteMeta.intervals,
            photoAlbum: remoteMeta.photoAlbum,
            night: remoteMeta.night,
            routine: remoteMeta.routine,
            takeIntervals: remoteNewer,
            overwrite: remoteNewer
          });
          // Adopt their stamp rather than stamping ourselves, or each pull
          // would look like a local edit and push straight back.
          // Filling in blanks is not a local edit, so keep our own stamp
          // where it was rather than claiming to be the newer side.
          setMetaStamp(remoteNewer ? remoteMeta.updatedAt : stampBefore);
        }
        if (pulled || pulledVoice) saveEvents(events);
      } finally {
        applyingRemote = false;
      }
      if (pulledPlans) renderPlans();
      if (pulledShopping) renderShopping();
      if (pulledRotaShifts) { renderRotaBanner(); renderRotaWeek(); }
      if (pulledMilk) renderMilk();
      if (pulledJournal) { loadJournalForm(); renderJournal(); }
      if (pulled || pulledVoice || remoteMeta) renderAll();

      // Drop what has aged out before comparing, so the cleaned-up log is
      // what gets compared and sent.
      var pruned = pruneTombstones();
      if (pruned) saveEvents(events);
      if (prunePlanTombstones()) savePlans(plans);
      var shopRetired = retireBoughtShopping();
      var shopPruned = pruneShopTombstones();
      if (shopRetired || shopPruned) saveShopping(shopping);
      if (pruneRotaShiftTombstones()) saveRotaShifts(rotaShifts);
      if (pruneMilkTombstones()) saveMilk(milk);
      if (pruneJournalTombstones()) saveJournal(journal);

      // Only with the whole archive known: a fold merges into the months up
      // there, and a month this phone has not read is one it cannot merge
      // into safely.
      var folding = archiveComplete && foldDue() ? foldArchive(config) : Promise.resolve(0);
      return folding.then(function (folded) {
        return pushIfNeeded(folded);
      });

      function pushIfNeeded(folded) {
        var remoteCarriesExpired = remoteEvents.some(tombstoneExpired) ||
          remotePlans.some(tombstoneExpired) || remoteShopping.some(tombstoneExpired) ||
          remoteRotaShifts.some(tombstoneExpired) || remoteMilk.some(tombstoneExpired) ||
          remoteJournal.some(tombstoneExpired);
        // The live file still carrying what the archive now holds — left there
        // by a fold that wrote the months and then lost the race for the live
        // file, say. Sending it again without them is what shrinks it.
        var remoteCarriesArchived = remoteEvents.some(function (e) {
          return e && e.id && archiveCovers(e);
        });
        var mustPush = !found.sha || folded > 0 || remoteCarriesExpired || remoteCarriesArchived ||
          remoteHasNothingOfOurs(remoteEvents) ||
          remoteMissesOurPlans(remotePlans) || remoteMissesOurShopping(remoteShopping) ||
          remoteMissesOurRotaShifts(remoteRotaShifts) || remoteMissesOurMilk(remoteMilk) ||
          remoteMissesOurJournal(remoteJournal) ||
          goalsUnsent(remoteDoc.goals) || tonightShiftUnsent(remoteDoc.tonightShift) ||
          metaStamp() > ((remoteMeta && remoteMeta.updatedAt) || "");
        if (!mustPush) return { pulled: pulled + pulledVoice, pushed: 0 };

        return putRemote(config, localDocument(), found.sha).then(function (sha) {
          // What is up there is ours now, and carries an ETag we have never
          // seen; the next fetch asks plainly and caches the answer afresh.
          forgetRemoteCache();
          syncConfig.sha = sha;
          saveSyncConfig(syncConfig);
          return { pulled: pulled + pulledVoice, pushed: 1 };
        }).catch(function (err) {
          // Another phone committed between our read and our write. (422 is
          // what GitHub says instead when the file appeared since we looked.)
          if (err && (err.http === 409 || err.http === 422) && remaining > 0) return attempt(remaining - 1);
          throw err;
        });
      }
    }

    return attempt(SYNC_RETRIES).then(function (result) {
      // The diary notes ride along once the log itself is done. Their own
      // files, their own failures: a note that did not go up waits for the
      // next sync and never fails this one.
      if (run !== syncRun || result.locked || !syncConfig) return result;
      var config = syncConfig;
      return syncDiaryNotes(config, lastListing).then(function () {}, function () {}).then(function () {
        return syncGoalsProgress(config, lastListing);
      }).then(function () {
        return syncGoalsPlan(config, lastListing);
      }).then(function () {
        return syncRotaPlan(config, lastListing);
      }).then(function () { return result; }, function () { return result; });
    }).then(function (result) {
      if (run !== syncRun) return false;
      syncInFlight = false;
      if (result.locked) {
        // Not a fault of the connection, and not something waiting will mend.
        // This is a phone whose taps are going nowhere until somebody updates
        // it, so the line says that plainly and keeps saying it.
        syncQueued = false;
        setSyncState("bad", "This phone is behind the log — it was last written by a newer " +
          "version. Nothing is read or sent until you update. What you log meanwhile is " +
          "safe here and goes up afterwards.");
        // Being locked out is the one moment the update banner is worth more
        // than anything else on the screen, so ask now rather than waiting out
        // the quarter of an hour between the ordinary checks.
        lastVersionCheck = 0;
        checkForUpdate();
        if (reason === "manual") showToast("Update this phone to sync again");
        return false;
      }
      setSyncState("ok", "Connected to " + syncConfig.repo);
      syncRetries = 0;
      if (result.pulled) {
        showToast("Synced — " + result.pulled + (result.pulled === 1 ? " new entry" : " new entries"));
      }
      if (syncQueued) {
        syncQueued = false;
        scheduleSync(1000);
      }
      return true;
    }).catch(function (err) {
      if (run !== syncRun) return false;
      syncInFlight = false;
      syncQueued = false;
      var message = (err && err.http) ? describeHttp(err.http) :
        (err && err.unreadable) ? "Couldn't read the log on GitHub, so nothing was sent and nothing " +
          "up there was written over. Try again in a minute." :
        (err && err.timeout) ? "GitHub took too long to answer. Trying again shortly." :
        "No connection to GitHub.";
      setSyncState("bad", message);
      if (reason === "manual") showToast("Sync failed. " + message);
      // No answer at all is usually a phone just woken, its radio not back
      // yet. Waiting for the next poll would leave it a minute behind just
      // when somebody has opened it to look, so try again soon, a few times.
      // A refusal from GitHub is not mended by asking again straight away.
      if (!(err && (err.http || err.unreadable)) && syncRetries < SYNC_RETRY_TIMES) {
        syncRetries++;
        clearTimeout(syncRetryTimer);
        syncRetryTimer = setTimeout(function () {
          // Same rule as the poll: in the dark with nothing playing, nobody
          // is waiting on this phone, and opening it syncs anyway.
          if (document.hidden && !noiseOn) return;
          syncNow("retry");
        }, SYNC_RETRY_AFTER * syncRetries);
      }
      return false;
    });
  }

  // A burst of taps should become one commit, not one each.
  function scheduleSync(delay) {
    if (!syncConfig || applyingRemote) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncNow("auto"); }, delay || SYNC_DEBOUNCE);
  }

  var syncDarkTicks = 0;

  function startSyncPolling() {
    clearInterval(syncPoller);
    if (!syncConfig) return;
    syncPoller = setInterval(function () {
      if (!document.hidden) {
        syncDarkTicks = 0;
        syncNow("poll");
        return;
      }
      // Screen off. This used to poll never, on the grounds that nobody was
      // looking — but the nudge is for the phone whose owner is not looking,
      // and it needs the wake-up the other phone logged. Only while something
      // is playing, which is both when the timers run at all and the sign
      // that this phone is meant to be on duty.
      if (!noiseOn) return;
      syncDarkTicks++;
      // Listening for the nursery is the one job where the minute matters,
      // so it keeps the lit rate. Otherwise every other minute is plenty.
      if (syncDarkTicks < (cry.on ? 1 : SYNC_DARK_EVERY)) return;
      syncDarkTicks = 0;
      syncNow("poll");
    }, SYNC_POLL);
  }

  el.syncConnect.addEventListener("click", function () {
    var repo = el.syncRepo.value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, "");
    var token = el.syncToken.value.trim();
    if (!/^[^\/\s]+\/[^\/\s]+$/.test(repo)) {
      setSyncState("bad", "Give the repository as owner/name, for example jane/baby-log.");
      return;
    }
    if (!token) {
      setSyncState("bad", "Paste the access token as well.");
      return;
    }
    // Only a first connection is a join. The same button says "Save changes"
    // once connected, and correcting a token there must not throw away a
    // setting changed a minute earlier.
    var joining = !syncConfig;
    // A different repository, or the same one reached with a different
    // token, has nothing to do with the body we were holding.
    forgetRemoteCache();
    if (!syncConfig || syncConfig.repo !== repo) archiveForget();
    syncConfig = { repo: repo, token: token, sha: null };
    if (!saveSyncConfig(syncConfig)) return;
    renderSyncState();
    startSyncPolling();
    syncNow("manual", joining).then(function (ok) {
      if (ok) showToast("Connected. Both phones will keep themselves in step.");
    });
  });

  el.syncNow.addEventListener("click", function () { syncNow("manual"); });

  el.syncDisconnect.addEventListener("click", function () {
    forgetRemoteCache();
    archiveForget();
    syncConfig = null;
    saveSyncConfig(null);
    clearTimeout(syncTimer);
    clearTimeout(syncRetryTimer);
    clearInterval(syncPoller);
    el.syncToken.value = "";
    renderSyncState();
    showToast("Disconnected. Your entries stay on this phone.");
  });

  // ---------- name ----------

  // A font the phone does not have fails silently: the browser drops to the
  // next in the stack and two options end up looking identical. Measuring a
  // string in the candidate against each generic says whether it is really
  // there, so only styles that will actually look different get offered.
  var fontProbeCtx = null;
  function fontAvailable(family) {
    if (!fontProbeCtx) {
      var canvas = document.createElement("canvas");
      fontProbeCtx = canvas.getContext && canvas.getContext("2d");
    }
    if (!fontProbeCtx) return false;
    var sample = "WMmiiil1Laetitia";
    var generics = ["monospace", "sans-serif", "serif"];
    for (var i = 0; i < generics.length; i++) {
      fontProbeCtx.font = "48px " + generics[i];
      var plain = fontProbeCtx.measureText(sample).width;
      fontProbeCtx.font = '48px "' + family + '", ' + generics[i];
      if (fontProbeCtx.measureText(sample).width !== plain) return true;
    }
    return false;
  }

  function availableNameFonts() {
    return NAME_FONTS.filter(function (font) {
      if (!font.probe.length) return true;
      return font.probe.some(fontAvailable);
    });
  }

  function loadNameFont() {
    var saved = localStorage.getItem(NAME_FONT_KEY);
    var known = availableNameFonts().some(function (f) { return f.id === saved; });
    return known ? saved : DEFAULT_NAME_FONT;
  }

  // Stored raw, so "nothing chosen yet" stays distinguishable from "chose the
  // default": one is a blank an incoming setting may fill, the other is not.
  function storedNameFont() {
    try {
      return localStorage.getItem(NAME_FONT_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function knownNameFont(id) {
    return NAME_FONTS.some(function (font) { return font.id === id; });
  }

  function saveNameFont(id) {
    try {
      localStorage.setItem(NAME_FONT_KEY, id);
      // The style belongs to the baby's name, not to the handset, so it
      // travels with the other settings and dates itself the same way.
      touchMeta();
      scheduleSync();
    } catch (e) {
      showError("Couldn't save the name style");
    }
  }

  function applyNameFont(node, id) {
    NAME_FONTS.forEach(function (font) {
      node.classList.toggle("nf-" + font.id, font.id === id);
    });
  }

  function renderName() {
    var name = loadName().trim();
    el.babyNameDisplay.textContent = name || "Baby's name";
    el.babyNameDisplay.classList.toggle("is-empty", !name);
    applyNameFont(el.babyNameDisplay, loadNameFont());
  }

  var nameFontsOpen = false;

  function toggleNameFonts(open) {
    nameFontsOpen = open;
    el.nameFontsPanel.hidden = !open;
    el.nameFontsToggle.classList.toggle("expanded", open);
    el.nameFontsToggle.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function renderNameFonts() {
    var current = loadNameFont();
    // Folded away by default: eight big previews is the tallest thing on the
    // screen, and it is a choice made once. The name of the current style
    // sits on the closed row so it still answers what is set.
    var currentFont = null;
    availableNameFonts().forEach(function (font) {
      if (font.id === current) currentFont = font;
    });
    el.nameFontsCurrent.textContent = currentFont ? currentFont.label : "";
    // The chip shows the real name, since that is the only preview that
    // answers the question being asked.
    var sample = loadName().trim() || "Baby";
    el.nameFonts.innerHTML = "";
    availableNameFonts().forEach(function (font) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "name-chip nf-" + font.id + (font.id === current ? " is-selected" : "");
      chip.textContent = sample;
      chip.title = font.label;
      chip.setAttribute("aria-label", font.label);
      chip.setAttribute("aria-pressed", font.id === current ? "true" : "false");
      chip.addEventListener("click", function () {
        saveNameFont(font.id);
        renderNameFonts();
        renderName();
      });
      el.nameFonts.appendChild(chip);
    });
  }

  // Every time in the app is stored in UTC and shown through the browser's own
  // local methods, so the zone is whatever the phone is set to. Printing it
  // makes that checkable: a log an hour out is a phone an hour out, and this
  // is where you find that.
  function localZoneName() {
    return clockZone || phoneZone;
  }

  function localZoneOffset(date) {
    var mins = -(date || new Date()).getTimezoneOffset();
    var sign = mins < 0 ? "-" : "+";
    var abs = Math.abs(mins);
    return "UTC" + sign + pad2(Math.floor(abs / 60)) + ":" + pad2(abs % 60);
  }

  function describeZone() {
    var name = localZoneName();
    return name ? name + " (" + localZoneOffset() + ")" : localZoneOffset();
  }

  function renderZone() {
    el.settingsZone.textContent = clockZone
      ? "Times shown in " + describeZone() + ", set under 🕐 Clock above. This phone is on " +
        (phoneZone ? phoneZone + " (" + localZoneOffset(new PhoneDate()) + ")" : localZoneOffset(new PhoneDate())) + "."
      : "Times shown in " + describeZone() + ", taken from this phone. Change it in the phone's own settings.";
    renderClockZone();
  }

  // The zones worth having at the top: the phone's own, the one in use, and
  // the ones a household leaving London is likeliest to want. Every other
  // zone the browser knows follows them.
  var CLOCK_COMMON = ["Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles",
    "Pacific/Honolulu", "Asia/Dubai", "Asia/Tokyo", "Australia/Sydney"];

  function clockZoneLabel(zone) {
    var off = "";
    try { off = localZoneOffset(new (zonedDate(PhoneDate, zone))()); } catch (e) { /* no offset to give */ }
    return zone.split("/").pop().replace(/_/g, " ") + (off ? " · " + off : "");
  }

  var CLOCK_HINT = el.clockHint.textContent;

  function renderClockZone() {
    var top = [];
    [clockChosen, phoneZone].concat(CLOCK_COMMON).forEach(function (z) {
      if (z && top.indexOf(z) < 0 && clockZoneName(z)) top.push(z);
    });
    var all = [];
    try { all = Intl.supportedValuesOf("timeZone"); } catch (e) { /* the short list will do */ }
    var html = '<option value="">This phone' + (phoneZone ? " — " + escapeHtml(phoneZone.split("/").pop().replace(/_/g, " ")) : "") + '</option>' +
      '<optgroup label="Keep to">' + top.map(function (z) {
        return '<option value="' + escapeHtml(z) + '">' + escapeHtml(clockZoneLabel(z)) + '</option>';
      }).join("") + '</optgroup>';
    var rest = all.filter(function (z) { return top.indexOf(z) < 0; });
    if (rest.length) {
      html += '<optgroup label="Every zone">' + rest.map(function (z) {
        return '<option value="' + escapeHtml(z) + '">' + escapeHtml(z.replace(/_/g, " ")) + '</option>';
      }).join("") + '</optgroup>';
    }
    el.clockZone.innerHTML = html;
    el.clockZone.value = clockChosen;
    el.clockHint.textContent = clockChosen && !clockZone
      ? "Kept to " + clockChosen.replace(/_/g, " ") + " — the zone this phone is in now, so nothing changes " +
        "until its clock moves. From then on the app stays on " + clockChosen.replace(/_/g, " ") +
        " time and says so at the top of the main screen."
      : CLOCK_HINT;
  }

  // Only while the app's clock and the phone's disagree, and saying both, so
  // nobody logs a feed at what they think is 2pm and finds it at 10pm.
  function renderClockBanner() {
    if (!clockZone) {
      el.clockBanner.hidden = true;
      return;
    }
    var now = new Date();
    var here = new PhoneDate(+now);
    el.clockBannerText.textContent = "Showing " + clockZone.split("/").pop().replace(/_/g, " ") +
      " time, " + formatClockTime(now) + " · on this phone it is " +
      pad2(here.getHours()) + ":" + pad2(here.getMinutes());
    el.clockBanner.hidden = false;
  }

  function renderDobEcho() {
    var days = ageDaysAt(new Date());
    el.babyDobEcho.textContent = days === null
      ? "Not set — the app will assume the strictest temperature threshold."
      : "Today: " + formatAge(days) + " old";
  }

  // The same options the card offers, so the two never disagree about what a
  // recordable feed is. Rebuilt whenever the source changes, because a bottle
  // is asked how much and the breast how long — and it keeps whatever figure
  // is already on the entry even when that is not one of the offered ones, so
  // editing a 35-minute feed imported from somewhere else cannot silently
  // blank it.
  function buildFedOptions(keep) {
    var bottle = el.manualSource.value === "formula" || el.manualSource.value === "expressed";
    var values = (bottle ? FEED_ML : FEED_MINUTES).slice();
    if (keep > 0 && values.indexOf(keep) === -1) values.push(keep);
    values.sort(function (a, b) { return a - b; });
    el.manualFedLabel.textContent = bottle ? "How much did she take?" : "How long did it take?";
    el.manualFed.innerHTML = "";
    var blank = document.createElement("option");
    blank.value = "";
    blank.textContent = "Not recorded";
    el.manualFed.appendChild(blank);
    values.forEach(function (value) {
      var node = document.createElement("option");
      node.value = String(value);
      node.textContent = bottle ? value + " ml" : formatDuration(value * MS_MIN);
      el.manualFed.appendChild(node);
    });
    el.manualFed.value = keep > 0 ? String(keep) : "";
  }

  function manualFedIsMl() {
    return el.manualSource.value === "formula" || el.manualSource.value === "expressed";
  }

  function buildFeedingOptions() {
    el.babyFeeding.innerHTML = "";
    FEEDING_OPTIONS.forEach(function (option) {
      var node = document.createElement("option");
      node.value = option.id;
      node.textContent = option.label;
      el.babyFeeding.appendChild(node);
    });
    el.babyFeeding.value = loadFeeding();
  }

  el.babyFeeding.addEventListener("change", function () {
    saveFeeding(el.babyFeeding.value);
    // The form's default and whether the question is asked at all both hang
    // off this, and neither should wait for a reload.
    if (!editingId) el.manualSource.value = defaultFedWith();
    syncManualFields();
    renderFeedSplit();
    renderNextUp();
  });

  el.babyDob.value = loadDob();
  el.babyDob.addEventListener("change", function () {
    saveDob(el.babyDob.value);
    renderDobEcho();
    renderAll();
  });

  function fillNightSelects() {
    [el.nightStart, el.nightEnd].forEach(function (sel) {
      sel.innerHTML = "";
      for (var h = 0; h < 24; h++) {
        var opt = document.createElement("option");
        opt.value = String(h);
        opt.textContent = pad2(h) + ":00";
        sel.appendChild(opt);
      }
    });
    syncNightSelects();
  }

  function syncNightSelects() {
    el.nightStart.value = String(nightWindow.start);
    el.nightEnd.value = String(nightWindow.end);
  }

  function onNightChange() {
    var next = { start: Number(el.nightStart.value), end: Number(el.nightEnd.value) };
    // Refused rather than quietly reset, so what is on screen never disagrees
    // with what is stored.
    if (next.start === next.end) {
      showError("The night has to start and end at different times");
      syncNightSelects();
      return;
    }
    if (saveNightWindow(next)) {
      syncNightSelects();
      renderStats();
    }
  }

  fillNightSelects();
  el.nightStart.addEventListener("change", onNightChange);
  el.nightEnd.addEventListener("change", onNightChange);

  el.photoAlbum.value = loadPhotoAlbum();
  el.photoAlbum.addEventListener("change", function () {
    if (savePhotoAlbum(el.photoAlbum.value)) el.photoAlbum.value = loadPhotoAlbum();
  });

  el.babyName.value = loadName();
  el.babyName.addEventListener("input", function () {
    saveName(el.babyName.value);
    renderName();
    renderNameFonts();
  });

  // ---------- what's coming up ----------

  var plans = loadPlans();
  var planFormOpen = false;
  var editingPlanId = null;

  function livePlans() {
    return plans.filter(function (p) { return !isDeleted(p); });
  }

  function prunePlanTombstones() {
    var before = plans.length;
    plans = plans.filter(function (p) { return !tombstoneExpired(p); });
    return before - plans.length;
  }

  // Local midnight, so an appointment belongs to the day it is written on
  // rather than to whatever UTC makes of it.
  function planStart(plan) {
    var parts = String(plan.date || "").split("-");
    if (parts.length !== 3) return NaN;
    var hours = 0;
    var minutes = 0;
    var time = String(plan.time || "").split(":");
    if (time.length === 2) {
      hours = parseInt(time[0], 10) || 0;
      minutes = parseInt(time[1], 10) || 0;
    }
    return +new Date(+parts[0], parts[1] - 1, +parts[2], hours, minutes, 0, 0);
  }

  function sortedPlans() {
    return livePlans().slice().sort(function (a, b) { return planStart(a) - planStart(b); });
  }

  function planWhen(plan) {
    var at = new Date(planStart(plan));
    var midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    var days = Math.round((+new Date(at.getFullYear(), at.getMonth(), at.getDate()) - +midnight) / MS_DAY);
    var day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday"
      : formatDateHeader(at);
    return plan.time ? day + " at " + formatClockTime(at) : day;
  }

  // Three headings, because a parent asks "is it today", "is it this week" or
  // "is it later" and never anything finer than that.
  function planBucket(plan, nowMs) {
    var start = planStart(plan);
    var midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    if (start < +midnight) return "past";
    if (start < +daysOn(midnight, 1)) return "today";
    if (start < +daysOn(midnight, 7)) return "week";
    return "later";
  }

  // The one that earns a line on the main screen: the next thing today or
  // tomorrow, and nothing else. Anything further off is not urgent enough to
  // put in front of somebody holding a baby.
  function nextPlanSoon() {
    var nowMidnight = new Date();
    nowMidnight.setHours(0, 0, 0, 0);
    var cutoff = +daysOn(nowMidnight, 2);
    var found = null;
    sortedPlans().forEach(function (plan) {
      var start = planStart(plan);
      if (!isFinite(start) || start < +nowMidnight || start >= cutoff) return;
      if (!found) found = plan;
    });
    return found;
  }

  function renderPlanSoon() {
    var plan = nextPlanSoon();
    el.planSoon.hidden = !plan;
    if (plan) el.planSoonText.textContent = planWhen(plan) + " — " + plan.title;
  }

  function planRow(plan) {
    var row = document.createElement("div");
    row.className = "plan-item";
    row.innerHTML =
      '<div class="plan-body">' +
        '<div class="plan-when">' + escapeHtml(planWhen(plan)) + '</div>' +
        '<div class="plan-title">' + escapeHtml(plan.title) + '</div>' +
        (plan.place ? '<div class="plan-detail">' + escapeHtml(plan.place) + '</div>' : '') +
        (plan.note ? '<div class="plan-note">' + escapeHtml(plan.note) + '</div>' : '') +
      '</div>' +
      '<div class="plan-actions">' +
        '<button class="plan-ics" data-ics="' + escapeHtml(plan.id) + '">Add to phone calendar</button>' +
        '<button class="plan-edit" data-edit="' + escapeHtml(plan.id) + '">Edit</button>' +
        '<button class="plan-delete" data-plan="' + escapeHtml(plan.id) + '" aria-label="Delete">✕</button>' +
      '</div>';
    return row;
  }

  function renderPlanList() {
    el.planList.innerHTML = "";
    var all = sortedPlans();
    if (!all.length) {
      var empty = document.createElement("div");
      empty.className = "log-empty";
      empty.textContent = "Nothing in the diary yet";
      el.planList.appendChild(empty);
      return;
    }

    var now = Date.now();
    var buckets = { today: [], week: [], later: [], past: [] };
    all.forEach(function (plan) { buckets[planBucket(plan, now)].push(plan); });
    // Most recent first among the ones already gone, and only the recent past:
    // last spring's midwife appointment is not something anybody scrolls to.
    buckets.past = buckets.past.filter(function (plan) {
      return now - planStart(plan) < PLAN_PAST_SHOWN;
    }).reverse();

    [["today", "Today"], ["week", "This week"], ["later", "Later"], ["past", "Just gone"]]
      .forEach(function (pair) {
        var list = buckets[pair[0]];
        if (!list.length) return;
        var heading = document.createElement("div");
        heading.className = "plan-heading";
        heading.textContent = pair[1];
        el.planList.appendChild(heading);
        list.forEach(function (plan) { el.planList.appendChild(planRow(plan)); });
      });
  }

  function renderPlans() {
    renderPlanList();
    renderPlanSoon();
  }

  function renderPlanChips() {
    el.planChips.innerHTML = "";
    PLAN_TITLES.forEach(function (title) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "plan-chip";
      chip.textContent = title;
      chip.addEventListener("click", function () {
        el.planTitle.value = title;
        el.planDate.focus();
      });
      el.planChips.appendChild(chip);
    });
  }

  function showPlanError(msg) {
    el.planError.textContent = msg;
    el.planError.hidden = false;
  }

  function resetPlanForm() {
    editingPlanId = null;
    el.planTitle.value = "";
    el.planDate.value = "";
    el.planTime.value = "";
    el.planPlace.value = "";
    el.planNote.value = "";
    el.planError.hidden = true;
    el.planSubmit.textContent = "Add it";
    el.planCancel.hidden = true;
  }

  function openPlanForm(open) {
    planFormOpen = open;
    el.planForm.hidden = !open;
    el.planAddToggleText.textContent = open ? "Hide the form" : "Add an appointment";
    if (!open) resetPlanForm();
  }

  function startPlanEdit(id) {
    var found = livePlans().filter(function (p) { return p.id === id; })[0];
    if (!found) return;
    editingPlanId = id;
    openPlanForm(true);
    el.planTitle.value = found.title;
    el.planDate.value = found.date;
    el.planTime.value = found.time || "";
    el.planPlace.value = found.place || "";
    el.planNote.value = found.note || "";
    el.planError.hidden = true;
    el.planSubmit.textContent = "Save";
    el.planCancel.hidden = false;
    el.planForm.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function addPlan(fields) {
    var plan = {
      id: uuid(),
      title: fields.title,
      date: fields.date
    };
    if (fields.time) plan.time = fields.time;
    if (fields.place) plan.place = fields.place;
    if (fields.note) plan.note = fields.note;
    touch(plan);
    plans.push(plan);
    return plan;
  }

  el.planAddToggle.addEventListener("click", function () { openPlanForm(!planFormOpen); });
  el.planCancel.addEventListener("click", function () { openPlanForm(false); });

  el.planSubmit.addEventListener("click", function () {
    var title = cleanText(el.planTitle.value, MAX_PLAN_TITLE);
    var date = el.planDate.value;
    if (!title) {
      showPlanError("Give it a name, so you know what it is");
      return;
    }
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      showPlanError("Pick a date");
      return;
    }
    var fields = {
      title: title,
      date: date,
      time: /^\d{2}:\d{2}$/.test(el.planTime.value) ? el.planTime.value : "",
      place: cleanText(el.planPlace.value, MAX_PLAN_PLACE),
      note: cleanText(el.planNote.value, MAX_PLAN_NOTE)
    };

    if (editingPlanId) {
      var target = plans.filter(function (p) { return p.id === editingPlanId; })[0];
      if (!target) {
        openPlanForm(false);
        return;
      }
      target.title = fields.title;
      target.date = fields.date;
      if (fields.time) target.time = fields.time; else delete target.time;
      if (fields.place) target.place = fields.place; else delete target.place;
      if (fields.note) target.note = fields.note; else delete target.note;
      touch(target);
      if (!savePlans(plans)) return;
      openPlanForm(false);
      renderPlans();
      showToast("Appointment updated");
      return;
    }

    addPlan(fields);
    if (!savePlans(plans)) return;
    openPlanForm(false);
    renderPlans();
    showToast("Added to the diary");
  });

  el.planList.addEventListener("click", function (ev) {
    var remove = ev.target.closest("[data-plan]");
    if (remove) {
      deletePlan(remove.getAttribute("data-plan"));
      return;
    }
    var edit = ev.target.closest("[data-edit]");
    if (edit) {
      startPlanEdit(edit.getAttribute("data-edit"));
      return;
    }
    var ics = ev.target.closest("[data-ics]");
    if (ics) downloadIcs(ics.getAttribute("data-ics"));
  });

  function deletePlan(id) {
    var target = plans.filter(function (p) { return p.id === id; })[0];
    if (!target) return;
    // A tombstone, for the same reason entries get one: the other phone has
    // to be told it went, and carrying the detail would defeat deleting it.
    var carried = { title: target.title, date: target.date, time: target.time,
      place: target.place, note: target.note };
    delete target.time;
    delete target.place;
    delete target.note;
    target.title = "";
    target.deleted = true;
    touch(target);
    if (!savePlans(plans)) return;
    renderPlans();
    showToast("Appointment deleted", function () {
      delete target.deleted;
      target.title = carried.title;
      target.date = carried.date;
      if (carried.time) target.time = carried.time;
      if (carried.place) target.place = carried.place;
      if (carried.note) target.note = carried.note;
      touch(target);
      if (!savePlans(plans)) return;
      renderPlans();
    });
  }

  // ---------- handing an appointment to the phone's own calendar ----------

  function icsStamp(ms) {
    var d = new Date(ms);
    function pad(n) { return String(n).padStart ? String(n).padStart(2, "0") : pad2(n); }
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + "T" +
      pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + "00Z";
  }

  function icsDate(date) {
    return String(date).replace(/-/g, "");
  }

  // Long lines have to be folded and commas escaped, or half the calendar
  // apps on earth quietly drop the event.
  function icsEscape(text) {
    return String(text || "").replace(/\\/g, "\\\\").replace(/[,;]/g, function (m) {
      return "\\" + m;
    }).replace(/\r?\n/g, "\\n");
  }

  function buildIcs(plan) {
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Baby Tracker//EN",
      "BEGIN:VEVENT",
      "UID:" + plan.id + "@baby-tracker",
      "DTSTAMP:" + icsStamp(Date.now())
    ];
    if (plan.time) {
      var start = planStart(plan);
      lines.push("DTSTART:" + icsStamp(start));
      lines.push("DTEND:" + icsStamp(start + MS_HOUR));
    } else {
      // No time given means the whole day, which is what a date-only VEVENT
      // is for — better than inventing 9am and reminding them at the wrong
      // moment.
      var next = daysOn(new Date(planStart(plan)), 1);
      lines.push("DTSTART;VALUE=DATE:" + icsDate(plan.date));
      lines.push("DTEND;VALUE=DATE:" + icsDate(
        next.getFullYear() + "-" + pad2(next.getMonth() + 1) + "-" + pad2(next.getDate())));
    }
    lines.push("SUMMARY:" + icsEscape(plan.title));
    if (plan.place) lines.push("LOCATION:" + icsEscape(plan.place));
    if (plan.note) lines.push("DESCRIPTION:" + icsEscape(plan.note));
    lines.push("END:VEVENT");
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }

  function downloadIcs(id) {
    var plan = livePlans().filter(function (p) { return p.id === id; })[0];
    if (!plan) return;
    var safe = plan.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
    if (downloadFile((safe || "appointment") + ".ics", buildIcs(plan), "text/calendar;charset=utf-8")) {
      showToast("Open it to add it to your calendar");
    }
  }

  // ---------- leaps ----------

  // Everything here is worked out from the date of birth and a fixed table.
  // Nothing is stored, nothing is synced, and no entry gains a field — which
  // is the whole reason it can be added without touching the document format.

  // Calendar days, never milliseconds. A band boundary is a date, and adding
  // a week's worth of ms across the October clock change lands an hour short
  // and reports the day before — the same trap the immunisation dates fell
  // into once already.
  function leapDate(dob, weeks) {
    return new Date(dob.getFullYear(), dob.getMonth(), dob.getDate() + weeks * 7);
  }

  function formatDayMonth(date) {
    return date.getDate() + " " + MONTHS[date.getMonth()];
  }

  // Age in weeks as a fraction, or null when there is no date of birth, the
  // date is in the future, or the baby has outgrown the chart.
  function leapAgeWeeks() {
    var dob = dobDate();
    if (!dob) return null;
    var days = ageDaysAt(Date.now());
    if (days === null || days < 0) return null;
    var weeks = days / 7;
    return weeks > LEAP_LAST_WEEK ? null : weeks;
  }

  // Every band on the chart, the one that is not a leap included, in the order
  // a match should be taken — last wins. Band five closes on the very week the
  // settling band opens, and when both could speak it is the one with the
  // explanation that should.
  function leapBands() {
    var bands = LEAPS.map(function (lp) {
      return { week: lp.week, from: lp.from, to: lp.to, storm: lp.storm, leap: true };
    });
    bands.push({ week: LEAP_SETTLING.from, from: LEAP_SETTLING.from, to: LEAP_SETTLING.to, leap: false });
    return bands;
  }

  // ---------- leaps: what the log actually says ----------

  // Daytime only. A small baby's night is ruled by feeds, and it is the naps
  // that go first when something is up — which is also the thing a parent
  // notices first. The window is the one Settings already keeps for the night,
  // turned inside out, so nobody has to answer the same question twice.
  function daytimeSleepMsOn(analysis, date, nowMs) {
    var dayHours = 24 - nightLengthHours(nightWindow);
    if (dayHours <= 0) return 0;
    // Built as two dates rather than one plus an offset in milliseconds: the
    // hour the clocks go back would otherwise stretch or shrink the day.
    var from = new Date(date.getFullYear(), date.getMonth(), date.getDate(),
      nightWindow.end, 0, 0, 0);
    var to = new Date(date.getFullYear(), date.getMonth(), date.getDate(),
      nightWindow.end + dayHours, 0, 0, 0);
    return sleepMsInRange(analysis, +from, +to, nowMs);
  }

  // The app's own answer to the chart, or null when it has not seen enough to
  // have one. Null is the honest answer there; a zero would be a lie.
  function leapSleepShift() {
    if (24 - nightLengthHours(nightWindow) <= 0) return null;
    var analysis = analyzeSleep();
    var now = Date.now();
    var today = new Date();

    // Averaged over the days that have something logged, never over seven. A
    // day nobody logged is a day unknown, and counting it as no sleep at all
    // would manufacture exactly the drop this is meant to detect.
    function span(offset) {
      var total = 0;
      var days = 0;
      for (var i = 0; i < LEAP_SLEEP_DAYS; i++) {
        var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset - i);
        var ms = daytimeSleepMsOn(analysis, d, now);
        if (ms > 0) {
          total += ms;
          days++;
        }
      }
      return { avg: days ? total / days : 0, days: days };
    }

    var recent = span(1);
    var prior = span(1 + LEAP_SLEEP_DAYS);
    if (recent.days < LEAP_SLEEP_MIN_DAYS || prior.days < LEAP_SLEEP_MIN_DAYS) return null;
    var delta = recent.avg - prior.avg;
    var worth = Math.abs(delta) >= LEAP_SLEEP_MIN_SHIFT &&
      prior.avg > 0 && Math.abs(delta) / prior.avg >= LEAP_SLEEP_MIN_SHARE;
    return {
      recentAvg: recent.avg,
      priorAvg: prior.avg,
      delta: delta,
      way: !worth ? "level" : delta < 0 ? "down" : "up"
    };
  }

  // One plain sentence of arithmetic, no interpretation attached.
  function leapSleepSentence(shift) {
    if (!shift) return "";
    if (shift.way === "down") {
      return "Daytime sleep is down " + formatDuration(-shift.delta) +
        " a day on the week before, at " + formatDuration(shift.recentAvg) + " a day.";
    }
    if (shift.way === "up") {
      return "Daytime sleep is up " + formatDuration(shift.delta) +
        " a day on the week before, at " + formatDuration(shift.recentAvg) + " a day.";
    }
    return "Daytime sleep is holding at about " + formatDuration(shift.recentAvg) +
      " a day, the same as the week before.";
  }

  // What, if anything, the main screen may say right now. Null most of the
  // time, on purpose.
  function leapNotice() {
    var dob = dobDate();
    var weeks = leapAgeWeeks();
    if (!dob || weeks === null) return null;
    var days = ageDaysAt(Date.now());
    var found = null;
    leapBands().forEach(function (band) {
      var startDay = band.from * 7;
      var endDay = band.to * 7;
      if (band.leap && days >= startDay - LEAP_NOTICE_DAYS && days < startDay) {
        found = { kind: "soon", band: band, at: leapDate(dob, band.from) };
      } else if (days >= startDay && days < endDay && days < startDay + LEAP_OPENING_DAYS) {
        found = { kind: band.leap ? "in" : "settling", band: band, at: leapDate(dob, band.to) };
      } else if (band.leap && days >= endDay && days < endDay + LEAP_EASING_DAYS) {
        found = { kind: "easing", band: band, at: leapDate(dob, band.to) };
      }
    });
    if (found && found.kind === "in" && found.band.storm) {
      var stormDay = found.band.storm * 7;
      if (Math.abs(days - stormDay) <= LEAP_PEAK_DAYS) found.kind = "peak";
    }
    return found;
  }

  // Plain sentences, and never a promise. "About" and "roughly" are doing real
  // work here: this chart was already a few days out on this baby's first band.
  // The chart says what it always says; the sub-line is where this baby gets a
  // word in. When there is enough logged, the generic sentence gives way to
  // the arithmetic — including when the arithmetic disagrees, which is the
  // reading worth having. A chart that only ever confirms itself is a
  // horoscope.
  function leapWords(notice, shift) {
    var week = notice.band.week;
    var when = formatDayMonth(notice.at);
    // Both lines are written to fit one line each on a phone. The banner used
    // to run to four and sat at the top of a screen that was already full;
    // every word here is paying rent. The long version of all of it is one
    // tap away on the leaps screen, which is where this banner goes.
    var agrees = shift && shift.way === "down"
      ? "Naps down " + formatDuration(-shift.delta) + " a day \u2014 the log agrees"
      : shift && shift.way === "up"
      ? "Napping more than the week before, though"
      : shift
      ? "Sleeping about as much as usual, though"
      : "Daytime sleep is usually the first to go";
    if (notice.kind === "settling") {
      return { tone: "calm",
        line: "Fussy at " + week + " weeks \u2014 not a leap",
        sub: "They are learning you come back" };
    }
    if (notice.kind === "soon") {
      return { tone: "calm",
        line: week + "-week leap from about " + when,
        sub: "Nothing to do \u2014 just so it is not a surprise" };
    }
    if (notice.kind === "peak") {
      return { tone: "storm",
        line: week + "-week leap at its worst about now",
        sub: agrees };
    }
    if (notice.kind === "easing") {
      return { tone: "sun",
        line: week + "-week leap should be easing off",
        sub: "An easier stretch next, by the chart" };
    }
    return { tone: "storm",
      line: week + "-week leap \u2014 to about " + when,
      sub: agrees };
  }

  function renderLeapBanner() {
    var notice = leapNotice();
    el.leapBanner.hidden = !notice;
    if (!notice) return;
    var words = leapWords(notice, leapSleepShift());
    el.leapBanner.className = "banner banner-leap tone-" + words.tone;
    el.leapIcon.innerHTML = LEAP_ICONS[words.tone === "sun" ? "sun" : words.tone === "calm" ? "calm" : "storm"];
    el.leapLine.textContent = words.line;
    el.leapSub.textContent = words.sub;
  }

  // ---------- leaps: the chart ----------

  // One row is seven weeks, the same seven the printed chart uses. Bands,
  // gridlines and markers are placed by percentage across it, so the row is
  // whatever width the phone gives it.
  function leapRowHtml(row, weeksNow) {
    var base = row * LEAP_ROW_WEEKS;
    var top = base + LEAP_ROW_WEEKS;
    // Rows share their edges, so anything sitting exactly on one would be
    // drawn by both. It belongs to the row it opens, not the one it closes —
    // except on the last row, which has nothing after it to hand the edge to.
    var lastRow = row === LEAP_ROWS - 1;
    function pct(w) { return ((w - base) / LEAP_ROW_WEEKS * 100).toFixed(3) + "%"; }
    var bands = "";
    var marks = "";
    LEAPS.concat([{ from: LEAP_SETTLING.from, to: LEAP_SETTLING.to, hatch: true }])
      .forEach(function (lp) {
        var a = Math.max(base, lp.from);
        var b = Math.min(top, lp.to);
        if (b - a > 0.001) {
          bands += '<i class="leap-band' + (lp.hatch ? " leap-band-hatch" : "") +
            '" style="left:' + pct(a) + ';width:' + ((b - a) / LEAP_ROW_WEEKS * 100).toFixed(3) + '%"></i>';
        }
        if (lp.hatch) return;
        if (lp.storm >= base && (lastRow ? lp.storm <= top : lp.storm < top)) {
          marks += '<i class="leap-mark leap-mark-storm" style="left:' + pct(lp.storm) + '">' +
            LEAP_ICONS.storm + '</i>';
        }
        if (lp.sun >= base && (lastRow ? lp.sun <= top : lp.sun < top)) {
          marks += '<i class="leap-mark leap-mark-sun" style="left:' + pct(lp.sun) + '">' +
            LEAP_ICONS.sun + '</i>';
        }
      });
    var ticks = "";
    var labels = "";
    for (var i = 0; i <= LEAP_ROW_WEEKS; i++) {
      var wk = base + i;
      if (i > 0 && i < LEAP_ROW_WEEKS) ticks += '<i class="leap-tick" style="left:' + pct(wk) + '"></i>';
      // Every other number: eight of them across a narrow phone collide.
      if (i === 0 || i === LEAP_ROW_WEEKS || wk % 2 === 0) {
        labels += '<i class="leap-num" style="left:' + pct(wk) + '">' + wk + '</i>';
      }
    }
    var here = "";
    var now = weeksNow !== null && weeksNow >= base && (lastRow ? weeksNow <= top : weeksNow < top);
    if (now) here = '<i class="leap-here" style="left:' + pct(weeksNow) + '"></i>';
    return '<div class="leap-row' + (now ? " leap-row-now" : "") + '">' +
      '<div class="leap-marks">' + marks + '</div>' +
      '<div class="leap-track">' + bands + ticks + here + '</div>' +
      '<div class="leap-nums">' + labels + '</div>' +
    '</div>';
  }

  // The line under the strip. Unlike the banner this always has something to
  // say, because the parent came looking.
  function leapSentence(dob, days, weeks) {
    var age = formatAge(days);
    var here = age ? age + " today. " : "";
    var inBand = null;
    leapBands().forEach(function (band) {
      if (weeks >= band.from && weeks < band.to) inBand = band;
    });
    var shift = leapSleepShift();
    var said = leapSleepSentence(shift);
    // Off the chart and sleeping less is the case the chart cannot see at all,
    // and the one the parent here spotted before it did. It says so plainly
    // rather than staying quiet, but only here — the main screen keeps its
    // discipline, and a drop that lasts a month would otherwise light a line
    // for a month.
    if (!inBand && shift && shift.way === "down") {
      said = "Daytime sleep is down " + formatDuration(-shift.delta) +
        " a day on the week before, though the chart has nothing here.";
    }
    var tail = said ? " " + said : "";
    if (inBand && !inBand.leap) {
      return here + "Fussy around now is common, and the chart says it is not a leap." + tail;
    }
    if (inBand) {
      return here + "The " + inBand.week + "-week leap runs to about " +
        formatDayMonth(leapDate(dob, inBand.to)) + "." + tail;
    }
    var next = null;
    leapBands().forEach(function (band) {
      if (band.leap && next === null && band.from > weeks) next = band;
    });
    if (!next) return here + "Nothing more on the chart from here on." + tail;
    return here + "Nothing due. The " + next.week + "-week leap starts about " +
      formatDayMonth(leapDate(dob, next.from)) + "." + tail;
  }

  // All eighty-four weeks at once. On a screen of its own there is nothing to
  // make room for, so the button that used to unfold them is gone and with it
  // the state it needed — the chart is worth more whole, and the week you are
  // in is scrolled to rather than picked out for you.
  function renderLeapPanel() {
    var dob = dobDate();
    var weeks = leapAgeWeeks();
    var ready = !!dob && weeks !== null;
    el.leapPanel.hidden = !ready;
    el.leapNoDob.hidden = ready;
    el.leapUnset.hidden = !!dob;
    el.leapPast.hidden = !dob;
    if (!ready) return;
    var html = "";
    for (var r = 0; r < LEAP_ROWS; r++) html += leapRowHtml(r, weeks);
    el.leapChart.innerHTML = html;
    el.leapSay.textContent = leapSentence(dob, ageDaysAt(Date.now()), weeks);
  }

  function showLeaps() {
    renderLeapPanel();
    showScreen("leaps");
    // After the screen is up and scrolled to the top, or there is nothing laid
    // out yet to scroll within. An eighteen-month-old's row is eleven rows
    // down, and nobody should have to go looking for the only line that is
    // about today.
    var row = el.leapChart.querySelector(".leap-row-now");
    if (row) row.scrollIntoView({ block: "center" });
  }

  el.leapOpenBtn.addEventListener("click", showLeaps);
  el.leapBack.addEventListener("click", showMain);
  el.leapBanner.addEventListener("click", showLeaps);

  // ---------- the routine schedule ----------

  el.planJabs.addEventListener("click", function () {
    var dob = dobDate();
    if (!dob) {
      showToast("Set the date of birth in Settings first");
      return;
    }
    var existing = {};
    livePlans().forEach(function (plan) { existing[plan.title + "|" + plan.date] = true; });
    var added = 0;
    IMMUNISATION_WEEKS.forEach(function (jab) {
      // Counted in calendar days, not in milliseconds: adding 112 days' worth
      // of ms across the October clock change lands an hour short and reports
      // the day before.
      var at = new Date(dob.getFullYear(), dob.getMonth(), dob.getDate() + jab.weeks * 7);
      var date = at.getFullYear() + "-" + pad2(at.getMonth() + 1) + "-" + pad2(at.getDate());
      if (existing[jab.label + "|" + date]) return;
      addPlan({ title: jab.label, date: date, time: "", place: "",
        note: "Routine date — your letter decides it" });
      added++;
    });
    if (!added) {
      showToast("They are already in the diary");
      return;
    }
    if (!savePlans(plans)) return;
    renderPlans();
    showToast(added + (added === 1 ? " date added" : " dates added") + " — edit them when the letter comes");
  });

  el.planOpenBtn.addEventListener("click", function () {
    renderPlans();
    showScreen("plan");
  });
  el.planBack.addEventListener("click", showMain);
  el.planSoonBtn.addEventListener("click", function () {
    renderPlans();
    showScreen("plan");
  });

  // ---------- carer rota ----------

  var rotaShifts = loadRotaShifts();

  function todaysRotaShift() {
    return rotaShiftFor(dayKeyOf(new Date()));
  }

  function rotaClockMinutes(text) {
    return Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
  }

  // "4h", "4h 30m" — a shift is kept in half-hours.
  function rotaHoursLabel(hours) {
    var mins = Math.round(hours * 60);
    var h = Math.floor(mins / 60), m = mins % 60;
    return m ? h + "h " + m + "m" : h + "h";
  }

  // Calendar-local minutes since midnight, not epoch arithmetic — adding
  // hours straight across a clock change is how the immunisation dates once
  // came out a day early, and a shift window would drift the same way.
  function rotaShiftRange(shift, atDate) {
    if (!shift || !shift.hours || !shift.start) return null;
    var mins = rotaClockMinutes(shift.start);
    var y = atDate.getFullYear(), m = atDate.getMonth(), d = atDate.getDate();
    var from = new Date(y, m, d, 0, mins);
    var to = new Date(y, m, d, 0, mins + Math.round(shift.hours * 60));
    return { from: from, to: to };
  }

  // A quiet line on the main screen, and only while today's shift has a
  // known start time and is actually on — a shift with no start time has
  // nothing to count down to, so it earns no line here.
  function renderRotaBanner() {
    var range = rotaShiftRange(todaysRotaShift(), new Date());
    var now = Date.now();
    var active = !!range && now >= +range.from && now < +range.to;
    el.rotaBanner.hidden = !active;
    if (active) el.rotaBannerText.textContent = "Carer here until " + formatClockTime(range.to);
  }

  // ---------- carer rota: the week editor ----------

  // One week on screen at a time, every day of it editable in place — no
  // separate add-a-shift form to open and close. The first version of this
  // asked for a date, hours and a start time through a form for every single
  // shift; direct feedback was that a week's worth of that is too many taps,
  // and that a native time input scrolling a minute at a time made the start
  // time the worst of it. This is the reply to both: tap a day to cycle it
  // through nothing set, off, and working (in that order, so marking a day
  // off — the thing asked to be quicker — is always a single tap away), and
  // the two dropdowns that appear are pre-set to sensible defaults rather
  // than left blank.
  function startOfWeek(d) {
    var weekday = (d.getDay() + 6) % 7; // 0 = Monday
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - weekday);
  }

  var rotaWeekStart = startOfWeek(new Date());

  function rotaWeekDates(weekStart) {
    var days = [];
    for (var i = 0; i < 7; i++) days.push(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
    return days;
  }

  function rotaWeekRangeLabel(weekStart) {
    var days = rotaWeekDates(weekStart);
    var first = days[0], last = days[6];
    var firstLabel = first.getDate() + " " + MONTHS[first.getMonth()].slice(0, 3);
    var lastLabel = (first.getMonth() === last.getMonth())
      ? String(last.getDate())
      : (last.getDate() + " " + MONTHS[last.getMonth()].slice(0, 3));
    return firstLabel + "–" + lastLabel;
  }

  function rotaDayState(shift) {
    if (!shift) return "unset";
    return shift.off ? "off" : "on";
  }

  function buildRotaTimeOptions(select) {
    select.innerHTML = "";
    ROTA_TIME_OPTIONS.forEach(function (t) {
      var opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      select.appendChild(opt);
    });
  }

  // The end of a shift, as minutes after the start day's midnight: 18:00
  // is 1080, and 01:00 the next morning is 1500.
  function buildRotaEndOptions(select, startMins) {
    select.innerHTML = "";
    for (var at = startMins + 30; at <= startMins + ROTA_MAX_HOURS * 60; at += 30) {
      var opt = document.createElement("option");
      opt.value = String(at);
      opt.textContent = pad2(Math.floor(at / 60) % 24) + ":" + pad2(at % 60) + (at >= 24 * 60 ? " +1" : "");
      select.appendChild(opt);
    }
  }

  // From and until, both in half-hour steps; the hours are what lies
  // between them, worked out rather than picked. What is kept is still the
  // start and the hours, so a shift reads the same on a phone that has not
  // updated yet.
  function rotaDayRow(date) {
    var key = dayKeyOf(date);
    var shift = rotaShiftFor(key);
    var state = rotaDayState(shift);
    var row = document.createElement("div");
    row.className = "rota-row";
    row.innerHTML =
      '<button type="button" class="rota-toggle" data-state="' + state + '">' +
        '<span class="rota-day-name">' + WEEKDAYS[date.getDay()].slice(0, 3) + ' ' + date.getDate() + '</span>' +
        '<span class="rota-day-state">' + (state === "off" ? "Off" : state === "unset" ? "—" : "") + '</span>' +
      '</button>' +
      '<div class="rota-detail"' + (state === "on" ? "" : " hidden") + '>' +
        '<select class="rota-start-select" aria-label="From"></select>' +
        '<span class="rota-dash" aria-hidden="true">–</span>' +
        '<select class="rota-end-select" aria-label="Until"></select>' +
      '</div>';

    var toggle = row.querySelector(".rota-toggle");
    var stateText = row.querySelector(".rota-day-state");
    var startSelect = row.querySelector(".rota-start-select");
    var endSelect = row.querySelector(".rota-end-select");

    var hours = (shift && shift.hours) || ROTA_DEFAULT_HOURS;
    buildRotaTimeOptions(startSelect);
    startSelect.value = (shift && shift.start) || ROTA_DEFAULT_START;
    if (!startSelect.value) startSelect.value = ROTA_DEFAULT_START;
    var startMins = rotaClockMinutes(startSelect.value);
    var endMins = startMins + Math.min(Math.round(hours * 2) * 30, ROTA_MAX_HOURS * 60);
    buildRotaEndOptions(endSelect, startMins);
    endSelect.value = String(endMins);
    if (state === "on") stateText.textContent = rotaHoursLabel((endMins - startMins) / 60);

    var saveWorking = function () {
      var from = rotaClockMinutes(startSelect.value || ROTA_DEFAULT_START);
      var until = Number(endSelect.value) || from + ROTA_DEFAULT_HOURS * 60;
      return saveRotaDay(key, { hours: (until - from) / 60, start: startSelect.value || ROTA_DEFAULT_START });
    };
    var saved = function () {
      if (!saveWorking()) return;
      renderRotaWeek();
      renderRotaBanner();
    };

    toggle.addEventListener("click", function () {
      var ok = state === "unset" ? saveRotaDay(key, { off: true })
        : state === "off" ? saveWorking()
        : clearRotaDay(key);
      if (!ok) return;
      renderRotaWeek();
      renderRotaBanner();
    });
    // A new start keeps the end where it was while that still follows it,
    // and otherwise keeps the length.
    startSelect.addEventListener("change", function () {
      var oldStart = startMins, oldEnd = Number(endSelect.value);
      startMins = rotaClockMinutes(startSelect.value);
      var end = oldEnd > startMins && oldEnd <= startMins + ROTA_MAX_HOURS * 60
        ? oldEnd : startMins + (oldEnd - oldStart);
      buildRotaEndOptions(endSelect, startMins);
      endSelect.value = String(end);
      saved();
    });
    endSelect.addEventListener("change", saved);

    return row;
  }

  function renderRotaWeek() {
    el.rotaWeekRange.textContent = rotaWeekRangeLabel(rotaWeekStart);
    var days = rotaWeekDates(rotaWeekStart);
    var total = 0;
    el.rotaWeekDays.innerHTML = "";
    days.forEach(function (d) {
      var shift = rotaShiftFor(dayKeyOf(d));
      if (shift && !shift.off) total += shift.hours;
      el.rotaWeekDays.appendChild(rotaDayRow(d));
    });
    el.rotaWeekTotal.textContent = !total ? "—"
      : total % 1 ? rotaHoursLabel(total) : (total + (total === 1 ? " hour" : " hours"));
  }

  el.rotaWeekPrev.addEventListener("click", function () {
    rotaWeekStart = new Date(rotaWeekStart.getFullYear(), rotaWeekStart.getMonth(), rotaWeekStart.getDate() - 7);
    renderRotaWeek();
  });
  el.rotaWeekNext.addEventListener("click", function () {
    rotaWeekStart = new Date(rotaWeekStart.getFullYear(), rotaWeekStart.getMonth(), rotaWeekStart.getDate() + 7);
    renderRotaWeek();
  });

  el.rotaOpenBtn.addEventListener("click", function () {
    rotaWeekStart = startOfWeek(new Date());
    renderRotaWeek();
    showScreen("rota");
  });
  el.rotaBack.addEventListener("click", showMain);
  el.rotaBannerBtn.addEventListener("click", function () {
    rotaWeekStart = startOfWeek(new Date());
    renderRotaWeek();
    showScreen("rota");
  });

  // ---------- carer rota: shifts proposed by the diary chat ----------

  // rota-plan.json: { updatedAt, note, for?, shifts: [{ date, start, hours }
  // or { date, off: true }] } — the same shape as a rota day, written by the
  // diary chat and only ever read here. Kept on this phone once read, with
  // the sha it came with and the last sha somebody here answered, so the
  // same file is never offered twice and a changed one is offered afresh.
  // "for", when given, names the phone it is meant for (Settings → your
  // name); without it any phone that syncs may take it. This phone's alone:
  // never synced, exported or shared.
  function sanitiseRotaPlan(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.shifts)) return null;
    var seen = {};
    var shifts = [];
    raw.shifts.forEach(function (item) {
      if (!item || typeof item !== "object" || item.deleted) return;
      var shift = normaliseRotaShift({ date: item.date, start: item.start, hours: item.hours, off: !!item.off, updatedAt: "" });
      if (!shift || seen[shift.date] || shifts.length >= 62) return;
      seen[shift.date] = true;
      var out = { date: shift.date };
      if (shift.off) out.off = true; else { out.hours = shift.hours; out.start = shift.start; }
      shifts.push(out);
    });
    if (!shifts.length) return null;
    shifts.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var at = new Date(String(raw.updatedAt || ""));
    return { shifts: shifts, note: cleanText(raw.note, 300), who: cleanText(raw["for"] || "", ROTA_NAME_MAX),
      updatedAt: isNaN(at.getTime()) ? "" : at.toISOString() };
  }

  function loadRotaPlan() {
    try {
      var raw = JSON.parse(localStorage.getItem(ROTA_PLAN_KEY) || "null");
      if (raw && typeof raw === "object") {
        return { sha: String(raw.sha || ""), answered: String(raw.answered || ""),
          data: raw.data ? sanitiseRotaPlan(raw.data) : null };
      }
    } catch (e) { /* read again on the next sync */ }
    return { sha: "", answered: "", data: null };
  }

  var rotaPlan = loadRotaPlan();

  function storeRotaPlan() {
    try {
      var data = rotaPlan.data ? { updatedAt: rotaPlan.data.updatedAt, note: rotaPlan.data.note,
        "for": rotaPlan.data.who, shifts: rotaPlan.data.shifts } : null;
      localStorage.setItem(ROTA_PLAN_KEY, JSON.stringify({ sha: rotaPlan.sha, answered: rotaPlan.answered, data: data }));
    } catch (e) { /* offered from memory until the next sync */ }
  }

  function rotaPlanDayLabel(shift) {
    if (!shift) return "nothing set";
    if (shift.off) return "Off";
    if (!shift.start) return rotaHoursLabel(shift.hours);
    var end = (rotaClockMinutes(shift.start) + Math.round(shift.hours * 60)) % (24 * 60);
    return shift.start + "–" + pad2(Math.floor(end / 60)) + ":" + pad2(end % 60);
  }

  function sameRotaDay(have, want) {
    if (!have) return false;
    if (want.off) return !!have.off;
    return !have.off && have.hours === want.hours && (have.start || "") === (want.start || "");
  }

  // Each day of the plan against the rota as it stands: a day already gone
  // is passed over, and a day that already reads the same needs nothing.
  function rotaPlanRows(now) {
    if (!rotaPlan.data) return [];
    var today = dayKeyOf(now || new Date());
    return rotaPlan.data.shifts.map(function (want) {
      var have = rotaShiftFor(want.date);
      return { want: want, have: have, past: want.date < today, same: sameRotaDay(have, want) };
    });
  }

  // Something to offer: a file read and not yet answered, meant for this
  // phone, on a phone that syncs, with at least one day still to come that
  // it would actually change — so once one phone has applied it and the
  // days have synced across, the other has nothing left to ask.
  function rotaPlanWaiting(now) {
    var d = rotaPlan.data;
    if (!d || !rotaPlan.sha || rotaPlan.sha === rotaPlan.answered || !syncConfig) return false;
    if (d.who && !sameName(loadAuthor(), d.who)) return false;
    return rotaPlanRows(now).some(function (r) { return !r.past && !r.same; });
  }

  function syncRotaPlan(config, listing) {
    if (!listing) return Promise.resolve();
    var sha = listing.rotaPlanSha || null;
    if (!sha) {
      if (rotaPlan.data) {
        rotaPlan.data = null;
        rotaPlan.sha = "";
        storeRotaPlan();
        renderRotaPlanOffer();
      }
      return Promise.resolve();
    }
    if (rotaPlan.sha === sha) return Promise.resolve();
    return getRemoteFile(config, ROTA_PLAN_PATH).then(function (got) {
      if (!got) return;
      var parsed = null;
      try { parsed = JSON.parse(got.text); } catch (e) { parsed = null; }
      rotaPlan.sha = got.sha || sha;
      rotaPlan.data = sanitiseRotaPlan(parsed);
      storeRotaPlan();
      renderRotaPlanOffer();
    });
  }

  function renderRotaPlanOffer() {
    var now = new Date();
    var waiting = rotaPlanWaiting(now);
    el.rotaPlanOffer.hidden = !waiting;
    if (!waiting) return;
    var d = rotaPlan.data;
    el.rotaPlanWhen.textContent = d.updatedAt ? "written " + shortDayMonth(dayKeyOf(new Date(d.updatedAt))) : "";
    el.rotaPlanNote.hidden = !d.note;
    el.rotaPlanNote.textContent = d.note;
    el.rotaPlanList.innerHTML = rotaPlanRows(now).map(function (r) {
      var day = dayKeyDate(r.want.date);
      var label = WEEKDAYS[day.getDay()].slice(0, 3) + " " + shortDayMonth(r.want.date);
      var change = r.same ? escapeHtml(rotaPlanDayLabel(r.want)) + " — already set"
        : escapeHtml(rotaPlanDayLabel(r.have)) + " → <strong>" + escapeHtml(rotaPlanDayLabel(r.want)) + "</strong>";
      return '<li class="' + (r.past ? "rpl-past" : r.same ? "rpl-same" : "rpl-new") + '">' +
        '<span class="rpl-day">' + escapeHtml(label) + '</span>' +
        '<span class="rpl-change">' + change + (r.past ? ' <em>past — skipped</em>' : '') + '</span></li>';
    }).join("");
  }

  // Only the days named, and only those still to come; each one stamped and
  // signed here exactly as a tap on the week would, then one save and sync.
  function applyRotaPlan() {
    var now = new Date();
    if (!rotaPlanWaiting(now)) return;
    var changed = 0;
    rotaPlanRows(now).forEach(function (r) {
      if (r.past || r.same) return;
      setRotaDay(r.want.date, r.want.off ? { off: true } : { hours: r.want.hours, start: r.want.start });
      changed++;
    });
    var answered = rotaPlan.sha;
    if (!saveRotaShifts(rotaShifts)) return;
    rotaPlan.answered = answered;
    storeRotaPlan();
    renderRotaPlanOffer();
    renderRotaBanner();
    if (!el.screenRota.hidden) renderRotaWeek();
    showToast(changed + (changed === 1 ? " day" : " days") + " written into the rota");
  }

  function ignoreRotaPlan() {
    rotaPlan.answered = rotaPlan.sha;
    storeRotaPlan();
    renderRotaPlanOffer();
  }

  el.rotaPlanApply.addEventListener("click", applyRotaPlan);
  el.rotaPlanIgnore.addEventListener("click", ignoreRotaPlan);

  // ---------- handover: the words ----------

  // Russian counts in three forms, and which one you need depends on the last
  // digit: 1 кормление, 2 кормления, 5 кормлений — with the teens breaking the
  // rule they otherwise look like they follow.
  function pluralRu(n, one, few, many) {
    var ten = n % 10;
    var hundred = n % 100;
    if (ten === 1 && hundred !== 11) return one;
    if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return few;
    return many;
  }

  // Months in the genitive, because a Russian date reads "13 августа" and
  // never "13 август".
  var MONTHS_RU = ["января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  var WEEKDAYS_RU = ["воскресенье", "понедельник", "вторник", "среда",
    "четверг", "пятница", "суббота"];

  function durationRu(ms) {
    if (ms < 0) ms = 0;
    var totalMin = Math.floor(ms / MS_MIN);
    var h = Math.floor(totalMin / 60);
    var m = totalMin % 60;
    if (h <= 0) return m + " мин";
    if (m === 0) return h + " ч";
    return h + " ч " + m + " мин";
  }

  function ageRu(days) {
    if (days === null || days < 0) return "";
    if (days < 14) return days + "-й день";
    var weeks = Math.floor(days / 7);
    var rest = days % 7;
    if (weeks < 9) {
      return weeks + " " + pluralRu(weeks, "неделя", "недели", "недель") +
        (rest ? " " + rest + " " + pluralRu(rest, "день", "дня", "дней") : "");
    }
    var months = Math.floor(days / 30.44);
    return months + " " + pluralRu(months, "месяц", "месяца", "месяцев");
  }

  var MEASURE_RU = {
    weight: "Вес",
    height: "Рост",
    temp: "Температура",
    head: "Окружность головы",
    other: ""
  };

  // A decimal point is a thousands separator to a Russian reader, so 37.2 has
  // to become 37,2 before it goes on screen.
  function measureValueRu(event) {
    var value = measureValueOf(event);
    var comma = function (shown) { return String(shown).replace(".", ","); };
    if (event.type === "weight") return comma(Math.round(value) / 1000) + " кг";
    if (event.type === "temp") return comma(value.toFixed(1)) + " °C";
    if (event.type === "height" || event.type === "head") return comma(value.toFixed(1)) + " см";
    var unit = measureUnitOf(event);
    return comma(Number(value.toFixed(2))) + (unit ? " " + unit : "");
  }

  // Every sentence on the handover screen, in both languages, written as
  // functions rather than as strings with holes punched in them. Russian puts
  // the words in a different order from English and bends their endings to
  // match what is being counted, so a fragment translated on its own comes out
  // wrong however carefully it is translated. The two halves of each entry sit
  // next to each other on purpose: that is the only thing stopping them
  // drifting apart as the screen changes.
  //
  // Nothing here says "he" or "she". The app is never told which, and Russian
  // verbs in the past tense would have to pick one, so every line is phrased
  // around a noun instead — "Сон начался", not "он заснул".
  var HANDOVER_TEXT = {
    en: {
      screenTitle: "Handover",
      back: "Back",
      windowLabel: "The last",
      langLabel: "Language",
      hours: function (n) { return n + " hours"; },
      noName: "The baby",
      age: function (days) { return formatAge(days); },
      now: function (clock, date, hours) {
        return "It is " + clock + " on " + date + ". Everything below covers the last " +
          hours + ", up to this minute.";
      },
      empty: "Nothing has been logged in this stretch.",
      footer: "All of this is worked out from what has been logged. Anything nobody " +
        "tapped in is not here — a quiet strip can mean a quiet night or a phone left " +
        "in another room.",
      stripLabel: function (hours) {
        return "The last " + hours + " drawn as a strip. Everything marked on it is " +
          "written out in words underneath.";
      },

      duration: function (ms) { return formatDuration(ms); },
      dateHeader: function (date) { return formatDateHeader(date); },
      // The day word trails the time in English and leads it in Russian, which
      // is exactly why this cannot be assembled from shared pieces.
      at: function (date, day) {
        var time = formatClockTime(date);
        if (day === "today") return "at " + time;
        if (day === "yesterday") return "at " + time + " yesterday";
        if (day === "tomorrow") return "at " + time + " tomorrow";
        return "at " + time + " on " + formatDateHeader(date);
      },
      ago: function (ms) { return formatDuration(ms) + " ago"; },

      asleepFor: function (dur) { return "Asleep for " + dur; },
      wentDown: function (at) { return "Went down " + at + "."; },
      longSleep: "That is a long stretch — the wake-up may never have been logged.",
      awake: "Awake",
      woke: function (atAgo) { return "Woke " + atAgo + "."; },

      feeds: function (n) { return n + (n === 1 ? " feed" : " feeds"); },
      noFeeds: "No feeds",
      lastFeed: function (atAgo, extras) {
        return "Last " + atAgo + (extras ? " — " + extras : "") + ".";
      },
      feedLength: function (dur) { return dur + " on it"; },
      feedAmount: function (ml) { return ml + " ml"; },
      feedTaken: function (ml, bottles, all) {
        return ml + " ml taken" + (bottles
          ? ", though only " + bottles + " of the " + all + (bottles === 1 ? " was measured." : " were measured.")
          : ".");
      },
      feedSource: function (source) { return source.label.toLowerCase(); },
      feedSide: function (side) { return FEED_SIDES[side].en; },
      nothingLogged: "Nothing has been logged yet.",
      spacing: function (middle, shortest, longest) {
        return "About " + middle + " apart" +
          (shortest ? " — anything from " + shortest + " to " + longest : "") + ".";
      },
      feedingTotal: function (dur, timed, all) {
        return dur + " spent feeding" + (timed
          ? ", though only " + timed + " of the " + all + (timed === 1 ? " was timed." : " were timed.")
          : ".");
      },

      nappies: function (n) { return n + (n === 1 ? " nappy" : " nappies"); },
      noNappies: "No nappies",
      wet: function (n) { return n + " wet"; },
      dirty: function (n) { return n + " dirty"; },
      dry: function (n) { return n + " dry"; },
      unsaid: function (n) { return n + " not recorded"; },
      lastNappy: function (atAgo) { return "Last " + atAgo + "."; },
      noDirty: function (atAgo) {
        return "Nothing dirty in this stretch — the last was " + atAgo + ".";
      },

      asleepTotal: function (dur) { return dur + " asleep"; },
      noSleep: "No sleep logged",
      stretches: function (n, longest) {
        return "In " + n + (n === 1 ? " stretch" : " stretches") +
          (longest ? ", the longest " + longest : "") + ".";
      },
      clipped: "One of those began before this stretch and is counted only from where it starts.",

      dueTitle: "Due next",
      kind: function (kind) { return KIND_META[kind].label; },
      dueIn: function (dur) { return "in " + dur; },
      dueLate: function (dur) { return "was due " + dur + " ago"; },
      dueNow: "due about now",
      dueLine: function (icon, label, phrase, at) {
        return icon + " " + label + " " + phrase + ", " + at + ".";
      },
      dueAsleep: function (icon, label) { return icon + " " + label + " — asleep right now."; },
      dueNote: "These come off the plan in Settings, not off the baby.",

      readingsTitle: "Readings taken",
      readingLine: function (event, at) {
        var named = MEASURES[event.type].freeform ? "" : MEASURES[event.type].label + " ";
        return named + measureLine(event) + " " + at + ".";
      },
      tempHigh: function (event) {
        return formatMeasure("temp", measureValueOf(event)) + " is a high temperature.";
      },
      tempHighAdvice: function (knowsAge) {
        return knowsAge
          ? "Call an ambulance straight away for a baby this age — 999 in the UK, 112 across " +
            "Europe. For anything less urgent, NHS 111 in the UK, or your doctor."
          : "At 38°C or above in a baby under 3 months, call an ambulance now — 999 in the UK, " +
            "112 across Europe. Set the date of birth in Settings and this will use the right " +
            "threshold for your baby's age.";
      },
      tempLow: function (event) {
        return formatMeasure("temp", measureValueOf(event)) + " is low.";
      },
      tempLowAdvice: "A temperature below 36°C in a baby needs checking — ring your doctor, or " +
        "NHS 111 in the UK. Call an ambulance (999, or 112 across Europe) if they are also " +
        "floppy, pale or hard to wake.",

      planTitle: "Coming up",
      planWhen: function (date, hasTime, day) {
        var named = day === "today" ? "Today" : day === "tomorrow" ? "Tomorrow"
          : day === "yesterday" ? "Yesterday" : formatDateHeader(date);
        return hasTime ? named + " at " + formatClockTime(date) : named;
      },
      planLine: function (when, title, place) {
        return when + " — " + title + (place ? ", " + place : "") + ".";
      }
    },

    ru: {
      screenTitle: "Передача смены",
      back: "Назад",
      windowLabel: "Последние",
      langLabel: "Язык",
      hours: function (n) { return n + " " + pluralRu(n, "час", "часа", "часов"); },
      noName: "Ребёнок",
      age: function (days) { return ageRu(days); },
      now: function (clock, date, hours) {
        return "Сейчас " + clock + ", " + date + ". Всё ниже — за последние " +
          hours + ", до текущей минуты.";
      },
      empty: "За это время ничего не записано.",
      footer: "Всё это посчитано по тому, что записали. Чего никто не отметил — здесь нет: " +
        "пустая полоска может значить и спокойную ночь, и телефон, забытый в другой комнате.",
      stripLabel: function (hours) {
        return "Последние " + hours + " в виде полоски. Всё, что на ней отмечено, ниже " +
          "написано словами.";
      },

      duration: function (ms) { return durationRu(ms); },
      dateHeader: function (date) {
        return WEEKDAYS_RU[date.getDay()] + ", " + date.getDate() + " " + MONTHS_RU[date.getMonth()];
      },
      at: function (date, day) {
        var time = formatClockTime(date);
        if (day === "today") return "в " + time;
        if (day === "yesterday") return "вчера в " + time;
        if (day === "tomorrow") return "завтра в " + time;
        return date.getDate() + " " + MONTHS_RU[date.getMonth()] + " в " + time;
      },
      ago: function (ms) { return durationRu(ms) + " назад"; },

      asleepFor: function (dur) { return "Спит " + dur; },
      wentDown: function (at) { return "Сон начался " + at + "."; },
      longSleep: "Это очень долго — возможно, пробуждение не записали.",
      awake: "Не спит",
      woke: function (atAgo) { return "Пробуждение " + atAgo + "."; },

      feeds: function (n) { return n + " " + pluralRu(n, "кормление", "кормления", "кормлений"); },
      noFeeds: "Кормлений нет",
      lastFeed: function (atAgo, extras) {
        return "Последнее " + atAgo + (extras ? " — " + extras : "") + ".";
      },
      feedLength: function (dur) { return dur; },
      feedAmount: function (ml) { return ml + " мл"; },
      feedTaken: function (ml, bottles, all) {
        return "Выпито " + ml + " мл" + (bottles
          ? ", но объём записан только у " + bottles + " из " + all + "."
          : ".");
      },
      feedSource: function (source) {
        return { breast: "грудь", formula: "смесь", expressed: "сцеженное" }[source.id] || "";
      },
      feedSide: function (side) { return FEED_SIDES[side].ru; },
      nothingLogged: "Пока ничего не записано.",
      spacing: function (middle, shortest, longest) {
        return "В среднем каждые " + middle +
          (shortest ? " — от " + shortest + " до " + longest : "") + ".";
      },
      feedingTotal: function (dur, timed, all) {
        return "На кормления ушло " + dur + (timed
          ? ", но длительность записана только у " + timed + " из " + all + "."
          : ".");
      },

      nappies: function (n) { return n + " " + pluralRu(n, "подгузник", "подгузника", "подгузников"); },
      noNappies: "Подгузников нет",
      wet: function (n) { return n + " " + pluralRu(n, "мокрый", "мокрых", "мокрых"); },
      dirty: function (n) { return n + " " + pluralRu(n, "грязный", "грязных", "грязных"); },
      dry: function (n) { return n + " " + pluralRu(n, "сухой", "сухих", "сухих"); },
      unsaid: function (n) { return n + " без пометки"; },
      lastNappy: function (atAgo) { return "Последний " + atAgo + "."; },
      noDirty: function (atAgo) {
        return "Грязных за это время не было — последний " + atAgo + ".";
      },

      asleepTotal: function (dur) { return "Сон " + dur; },
      noSleep: "Сон не записан",
      stretches: function (n, longest) {
        return "За " + n + " " + pluralRu(n, "заход", "захода", "заходов") +
          (longest ? ", самый долгий " + longest : "") + ".";
      },
      clipped: "Один из них начался раньше этого отрезка и посчитан только с его начала.",

      dueTitle: "Дальше по плану",
      kind: function (kind) {
        return { feed: "Кормление", diaper: "Подгузник", sleep: "Сон" }[kind];
      },
      dueIn: function (dur) { return "через " + dur; },
      // "просрочено" would have to agree in gender with the word in front of
      // it, and it cannot agree with both "кормление" and "подгузник". A
      // prepositional phrase agrees with nothing, which is the point.
      dueLate: function (dur) { return "с опозданием на " + dur; },
      dueNow: "пора сейчас",
      dueLine: function (icon, label, phrase, at) {
        return icon + " " + label + " — " + phrase + " (" + at + ").";
      },
      dueAsleep: function (icon, label) { return icon + " " + label + " — сейчас спит."; },
      dueNote: "Это расчёт по интервалам из настроек, а не наблюдение за ребёнком.",

      readingsTitle: "Замеры",
      readingLine: function (event, at) {
        var label = MEASURES[event.type].freeform
          ? measureLabelOf(event) : MEASURE_RU[event.type];
        return (label ? label + " " : "") + measureValueRu(event) + " " + at + ".";
      },
      tempHigh: function (event) {
        return measureValueRu(event) + " — высокая температура.";
      },
      tempHighAdvice: function (knowsAge) {
        return knowsAge
          ? "Для ребёнка такого возраста сразу вызывайте скорую. " +
            "В Великобритании 999, по Европе 112. " +
            "Если случай не срочный — в Великобритании NHS 111 или ваш врач."
          : "При 38 °C и выше у ребёнка младше 3 месяцев вызывайте скорую немедленно. " +
            "В Великобритании 999, по Европе 112. " +
            "Укажите дату рождения в настройках, и порог будет считаться по возрасту.";
      },
      tempLow: function (event) {
        return measureValueRu(event) + " — низкая температура.";
      },
      tempLowAdvice: "Температура ниже 36 °C у ребёнка требует проверки — позвоните врачу, " +
        "в Великобритании это NHS 111. " +
        "Вызывайте скорую (в Великобритании 999, по Европе 112), если ребёнок к тому же " +
        "вялый, бледный или его трудно разбудить.",

      planTitle: "Дальше в календаре",
      planWhen: function (date, hasTime, day) {
        var named = day === "today" ? "Сегодня" : day === "tomorrow" ? "Завтра"
          : day === "yesterday" ? "Вчера"
          : WEEKDAYS_RU[date.getDay()] + ", " + date.getDate() + " " + MONTHS_RU[date.getMonth()];
        return hasTime ? named + " в " + formatClockTime(date) : named;
      },
      planLine: function (when, title, place) {
        return when + " — " + title + (place ? ", " + place : "") + ".";
      }
    }
  };

  // ---------- handover ----------

  // What somebody arriving at the door asks for, in the order they ask for it.
  // Deliberately a rolling window ending now rather than "today": at nine in
  // the morning today is three hours old, and a handover measured that way
  // says nothing at all about the night the other person just had.
  var handoverHours = HANDOVER_DEFAULT_HOURS;
  var uiLang = storedUiLang();

  // Which language the handover and shopping screens are read in — shared
  // between them, since it is a property of the handset and the person
  // holding it rather than of either screen. Deliberately kept out of the
  // synced settings: the carer's phone reads Russian and the parents' read
  // English at the same time, so one of them choosing must never change it
  // for the others. It stays out of backups, reports and share links too.
  function storedUiLang() {
    try { return localStorage.getItem(LANG_KEY) === "ru" ? "ru" : "en"; }
    catch (e) { return "en"; }
  }

  function saveUiLang(id) {
    try { localStorage.setItem(LANG_KEY, id === "ru" ? "ru" : "en"); }
    catch (e) { showError("Couldn't save the language"); }
  }

  // A duration in whichever language is currently on, shared by every screen
  // that states one rather than each carrying its own copy.
  function uiDuration(ms) { return uiLang === "ru" ? durationRu(ms) : formatDuration(ms); }

  function ho() { return HANDOVER_TEXT[uiLang] || HANDOVER_TEXT.en; }

  function handoverWindow() {
    var toMs = Date.now();
    return { fromMs: toMs - handoverHours * MS_HOUR, toMs: toMs, hours: handoverHours };
  }

  function inHandoverWindow(list, w) {
    return list.filter(function (e) {
      var t = +new Date(e.time);
      return t >= w.fromMs && t <= w.toMs;
    });
  }

  // Which day a time falls on, named rather than formatted, because English
  // trails the day word after the clock and Russian leads with it.
  function handoverDay(date) {
    var now = new Date();
    var key = dayKeyOf(date);
    if (key === dayKeyOf(now)) return "today";
    if (key === dayKeyOf(daysOn(now, -1))) return "yesterday";
    if (key === dayKeyOf(daysOn(now, 1))) return "tomorrow";
    return "";
  }

  function handoverAt(date) {
    return ho().at(date, handoverDay(date));
  }

  function handoverAgo(date) {
    return handoverAt(date) + ", " + ho().ago(Date.now() - +date);
  }

  // Three numbers rather than one: the middle says what to expect, the spread
  // says whether it is worth expecting anything.
  function handoverSpacing(gaps) {
    if (gaps.length < 2) return "";
    var T = ho();
    var lengths = gaps.map(function (g) { return g.ms; });
    var shortest = Math.min.apply(null, lengths);
    var longest = Math.max.apply(null, lengths);
    // "anything from 3h 24m to 3h 36m" is not a spread, it is the same number
    // said three times. Only a gap wide enough to change what somebody expects
    // earns the extra clause; an empty shortest is how that is asked for.
    var wide = longest - shortest >= HANDOVER_SPREAD_WORTH_SAYING;
    return T.spacing(T.duration(median(lengths)),
      wide ? T.duration(shortest) : "", wide ? T.duration(longest) : "");
  }

  function handoverStateRow(analysis) {
    var T = ho();
    var now = Date.now();
    var row = { icon: "👶", title: "", details: [] };
    if (analysis.active) {
      var down = new Date(analysis.active.time);
      row.title = T.asleepFor(T.duration(now - +down));
      row.details.push(T.wentDown(handoverAt(down)));
      if (now - +down > SUSPICIOUS_SLEEP) row.details.push(T.longSleep);
    } else {
      row.title = T.awake;
      var woke = sortedByTimeDesc(liveEvents().filter(function (e) {
        return e.type === "sleep_end";
      }))[0];
      if (woke) row.details.push(T.woke(handoverAgo(new Date(woke.time))));
    }
    return row;
  }

  function handoverFeedRow(w, live) {
    var T = ho();
    var all = live.filter(function (e) { return e.type === "feed"; });
    var feeds = inHandoverWindow(all, w);
    var row = {
      icon: KIND_META.feed.icon,
      title: feeds.length ? T.feeds(feeds.length) : T.noFeeds,
      details: []
    };
    var last = sortedByTimeDesc(all)[0];
    if (last) {
      var extras = [];
      var mins = fedMinutesOf(last);
      if (mins !== null) extras.push(T.feedLength(T.duration(mins * MS_MIN)));
      var ml = fedMlOf(last);
      if (ml !== null) extras.push(T.feedAmount(ml));
      var source = feedSource(fedWithOf(last));
      var side = sideOf(last);
      // The side says "breast" already: "грудь, левая грудь" reads twice.
      if (source && !(side && source.id === "breast")) {
        var named = T.feedSource(source);
        if (named) extras.push(named);
      }
      if (side) extras.push(T.feedSide(side));
      row.details.push(T.lastFeed(handoverAgo(new Date(last.time)), extras.join(", ")));
    } else {
      row.details.push(T.nothingLogged);
    }
    var spacing = handoverSpacing(aiGaps("feed", w.fromMs));
    if (spacing) row.details.push(spacing);

    // Only ever the feeds somebody actually timed, and it says how many those
    // were — a total over three of eight feeds is not a total. A zero for the
    // count is how "all of them were timed" is asked for.
    var fedMs = 0;
    var timed = 0;
    var fedMl = 0;
    var measured = 0;
    feeds.forEach(function (e) {
      var m = fedMinutesOf(e);
      if (m !== null) { fedMs += m * MS_MIN; timed++; }
      var ml = fedMlOf(e);
      if (ml !== null) { fedMl += ml; measured++; }
    });
    if (timed) {
      row.details.push(T.feedingTotal(T.duration(fedMs),
        timed < feeds.length ? timed : 0, feeds.length));
    }
    if (measured) {
      row.details.push(T.feedTaken(fedMl,
        measured < feeds.length ? measured : 0, feeds.length));
    }
    return row;
  }

  function handoverNappyRow(w, live) {
    var T = ho();
    var all = live.filter(function (e) { return e.type === "diaper"; });
    var nappies = inHandoverWindow(all, w);
    var wet = 0, dirty = 0, dry = 0, unsaid = 0;
    nappies.forEach(function (e) {
      var kind = nappyOf(e);
      if (!kind) { unsaid++; return; }
      if (kind === "wet" || kind === "both") wet++;
      if (kind === "dirty" || kind === "both") dirty++;
      if (kind === "dry") dry++;
    });
    var row = {
      icon: KIND_META.diaper.icon,
      title: nappies.length ? T.nappies(nappies.length) : T.noNappies,
      details: []
    };
    var made = [];
    if (wet) made.push(T.wet(wet));
    if (dirty) made.push(T.dirty(dirty));
    if (dry) made.push(T.dry(dry));
    if (unsaid) made.push(T.unsaid(unsaid));
    if (made.length) row.details.push(made.join(", ") + ".");
    var last = sortedByTimeDesc(all)[0];
    if (last) row.details.push(T.lastNappy(handoverAgo(new Date(last.time))));

    // How long since a dirty one is the question a stranger is likeliest to be
    // asked, so it is answered rather than left to be counted off the log.
    if (!dirty) {
      var lastDirty = sortedByTimeDesc(all.filter(function (e) {
        var kind = nappyOf(e);
        return kind === "dirty" || kind === "both";
      }))[0];
      if (lastDirty) row.details.push(T.noDirty(handoverAgo(new Date(lastDirty.time))));
    }
    return row;
  }

  function handoverSleepRow(w, analysis) {
    var T = ho();
    var now = Date.now();
    var stretches = 0;
    var longest = 0;
    var clipped = false;
    var count = function (startMs, endMs) {
      var overlap = Math.min(endMs, w.toMs) - Math.max(startMs, w.fromMs);
      if (overlap <= 0) return;
      stretches++;
      longest = Math.max(longest, overlap);
      if (startMs < w.fromMs) clipped = true;
    };
    analysis.sessions.forEach(function (s) { count(s.startMs, s.endMs); });
    if (analysis.active) count(+new Date(analysis.active.time), now);

    var total = sleepMsInRange(analysis, w.fromMs, w.toMs, now);
    var row = {
      icon: KIND_META.sleep.icon,
      title: total ? T.asleepTotal(T.duration(total)) : T.noSleep,
      details: []
    };
    if (stretches) {
      row.details.push(T.stretches(stretches, stretches > 1 ? T.duration(longest) : ""));
      // Only said when it happened. A sleep that began before the window is
      // counted from where the window starts, and the figure above would
      // otherwise look like the length of the whole sleep.
      if (clipped) row.details.push(T.clipped);
    }
    return row;
  }

  // `only` narrows it to some of the kinds, for the helper answering about one.
  function handoverDueRow(analysis, only) {
    var T = ho();
    var now = Date.now();
    var row = { icon: "⏭", title: T.dueTitle, details: [] };
    (only || KINDS).forEach(function (kind) {
      if (kind === "sleep" && analysis.active) {
        row.details.push(T.dueAsleep(KIND_META.sleep.icon, T.kind("sleep")));
        return;
      }
      var forecast = computeForecast(kind);
      if (!forecast.hasData) return;
      var diff = +forecast.nextTime - now;
      var phrase = Math.abs(diff) < HANDOVER_DUE_NOW ? T.dueNow
        : diff < 0 ? T.dueLate(T.duration(-diff))
        : T.dueIn(T.duration(diff));
      row.details.push(T.dueLine(KIND_META[kind].icon, T.kind(kind), phrase,
        handoverAt(forecast.nextTime)));
    });
    if (!row.details.length) return null;
    // Said plainly, because a time on a screen looks like knowledge and this
    // is arithmetic on an interval somebody typed into Settings.
    row.details.push(T.dueNote);
    return row;
  }

  function handoverReadingRow(w, live) {
    var T = ho();
    var readings = inHandoverWindow(live.filter(function (e) {
      return MEASURES[e.type] && measureValueOf(e) !== null;
    }), w);
    if (!readings.length) return null;
    var row = { icon: "🌡", title: T.readingsTitle, details: [] };
    sortedByTimeDesc(readings).forEach(function (e) {
      row.details.push(T.readingLine(e, handoverAt(new Date(e.time))));
      // The one thing on this screen that has to be understood rather than
      // merely read, so it is translated with everything else rather than
      // being left in a language the person holding the baby may not have.
      var concern = temperatureConcern(e);
      if (!concern) return;
      if (concern.level === "high") {
        row.details.push(T.tempHigh(e));
        row.details.push(T.tempHighAdvice(ageDaysAt(e.time) !== null));
      } else {
        row.details.push(T.tempLow(e));
        row.details.push(T.tempLowAdvice);
      }
    });
    return row;
  }

  function handoverPlanRow(w) {
    var T = ho();
    var now = Date.now();
    var horizon = now + HANDOVER_PLAN_HORIZON;
    var lines = [];
    sortedPlans().forEach(function (plan) {
      var start = planStart(plan);
      if (start < w.fromMs || start > horizon) return;
      if (lines.length >= HANDOVER_MAX_PLANS) return;
      var at = new Date(start);
      // The title and the place stay exactly as somebody typed them. Nothing
      // here translates what a person wrote, and nothing ever will: that would
      // need a service to ask, and this app asks nobody anything.
      lines.push(T.planLine(T.planWhen(at, !!plan.time, handoverDay(at)),
        plan.title, plan.place || ""));
    });
    return lines.length ? { icon: "📅", title: T.planTitle, details: lines } : null;
  }

  function handoverRows(w) {
    var live = liveEvents();
    var analysis = analyzeSleep();
    var rows = [
      handoverStateRow(analysis),
      handoverFeedRow(w, live),
      handoverNappyRow(w, live),
      handoverSleepRow(w, analysis),
      handoverDueRow(analysis),
      handoverShopRow(),
      handoverReadingRow(w, live),
      handoverPlanRow(w)
    ];
    return rows.filter(function (row) { return !!row; });
  }

  function renderHandoverLines(rows) {
    el.handoverLines.innerHTML = "";
    rows.forEach(function (row) {
      var wrap = document.createElement("div");
      wrap.className = "ho-row";
      var icon = document.createElement("span");
      icon.className = "ho-icon";
      icon.textContent = row.icon;
      var body = document.createElement("div");
      body.className = "ho-body";
      var title = document.createElement("div");
      title.className = "ho-title";
      title.textContent = row.title;
      body.appendChild(title);
      row.details.forEach(function (text) {
        var line = document.createElement("div");
        line.className = "ho-detail";
        line.textContent = text;
        body.appendChild(line);
      });
      wrap.appendChild(icon);
      wrap.appendChild(body);
      el.handoverLines.appendChild(wrap);
    });
  }

  // Drawn by hand as inline SVG, because the alternative is a charting library
  // and this app fetches nothing. Time runs left to right and ends at now;
  // the three rails are the three buttons on the main screen, in that order.
  // Colour never carries meaning on its own — each rail is labelled with the
  // same icon as its button, and every mark on it is written out underneath.
  // It is also the one part of the screen that needs no translation: an icon
  // and a clock read the same in both languages.
  function handoverStripSvg(w) {
    var WIDTH = 320, LEFT = 22, RIGHT = 4, TOP = 4, LANE = 20, GAP = 6, AXIS = 15;
    var lanes = [
      { kind: "feed", cls: "m-feed" },
      { kind: "diaper", cls: "m-diaper" },
      { kind: "sleep", cls: "m-sleep" }
    ];
    var plotW = WIDTH - LEFT - RIGHT;
    var band = lanes.length * (LANE + GAP) - GAP;
    var height = TOP + band + AXIS;
    var span = w.toMs - w.fromMs;
    var live = liveEvents();
    var analysis = analyzeSleep();
    var T = ho();

    function x(ms) {
      var at = LEFT + (Math.max(w.fromMs, Math.min(w.toMs, ms)) - w.fromMs) / span * plotW;
      return Math.round(at * 10) / 10;
    }
    function laneTop(i) { return TOP + i * (LANE + GAP); }

    var out = ['<svg class="ho-svg" viewBox="0 0 ' + WIDTH + ' ' + height + '" role="img" ' +
      'aria-label="' + escapeHtml(T.stripLabel(T.hours(w.hours))) + '">'];

    // Night shaded behind everything, walked hour by hour on the local clock
    // rather than by adding milliseconds, so a clock change cannot slide the
    // band sideways.
    var seg = w.fromMs;
    while (seg < w.toMs) {
      var startsAt = new Date(seg);
      var next = new Date(seg);
      next.setMinutes(0, 0, 0);
      next.setHours(next.getHours() + 1);
      var end = Math.min(+next, w.toMs);
      if (end <= seg) break;
      var hour = startsAt.getHours();
      if (hour >= AI_NIGHT_FROM || hour < AI_NIGHT_TO) {
        out.push('<rect class="ho-night" x="' + x(seg) + '" y="' + TOP +
          '" width="' + (x(end) - x(seg)) + '" height="' + band + '"/>');
      }
      seg = end;
    }

    // Enough hours named to place a mark, few enough that the numbers do not
    // collide on a phone held in one hand.
    var step = w.hours <= 6 ? 1 : (w.hours <= 12 ? 3 : 6);
    var tick = new Date(w.fromMs);
    tick.setMinutes(0, 0, 0);
    tick.setHours(tick.getHours() + 1);
    while (+tick < w.toMs) {
      if (tick.getHours() % step === 0) {
        var tx = x(+tick);
        if (tx > LEFT + 9 && tx < LEFT + plotW - 9) {
          out.push('<line class="ho-grid" x1="' + tx + '" y1="' + TOP + '" x2="' + tx +
            '" y2="' + (TOP + band) + '"/>');
          out.push('<text class="ho-tick" x="' + tx + '" y="' + (height - 3) +
            '" text-anchor="middle">' + pad2(tick.getHours()) + ':00</text>');
        }
      }
      tick.setHours(tick.getHours() + 1);
    }

    lanes.forEach(function (lane, i) {
      var cy = laneTop(i) + LANE / 2;
      out.push('<line class="ho-rail" x1="' + LEFT + '" y1="' + cy + '" x2="' +
        (LEFT + plotW) + '" y2="' + cy + '"/>');
      out.push('<text class="ho-lane-icon" x="0" y="' + (cy + 4) + '">' +
        KIND_META[lane.kind].icon + '</text>');

      if (lane.kind === "sleep") {
        var bars = analysis.sessions.slice();
        if (analysis.active) {
          bars.push({ startMs: +new Date(analysis.active.time), endMs: w.toMs });
        }
        bars.forEach(function (s) {
          if (s.endMs < w.fromMs || s.startMs > w.toMs) return;
          var wide = Math.max(3, x(s.endMs) - x(s.startMs));
          out.push('<rect class="' + lane.cls + '" x="' +
            Math.min(x(s.startMs), LEFT + plotW - wide) + '" y="' + (cy - 6) +
            '" width="' + (Math.round(wide * 10) / 10) + '" height="12" rx="3"/>');
        });
        return;
      }

      inHandoverWindow(live.filter(function (e) { return e.type === lane.kind; }), w)
        .forEach(function (e) {
          var at = x(+new Date(e.time));
          // A timed feed is drawn as long as it took, so a forty-minute feed
          // does not look the same as a five-minute one.
          var mins = lane.kind === "feed" ? fedMinutesOf(e) : null;
          var wide = Math.max(3, mins ? (mins * MS_MIN) / span * plotW : 3);
          // Something logged this minute sits exactly on the right-hand edge,
          // where a mark of any width would be drawn outside the strip. It is
          // the one thing on here nobody can afford to miss, so it is nudged
          // back inside rather than clipped away.
          out.push('<rect class="' + lane.cls + '" x="' +
            Math.min(at, LEFT + plotW - wide) + '" y="' + (cy - 7) +
            '" width="' + (Math.round(wide * 10) / 10) + '" height="14" rx="1.5"/>');
        });
    });

    out.push('</svg>');
    return out.join("");
  }

  // Shared by every screen that offers a language choice — handover and the
  // shopping list both read it, so both build the same two buttons rather
  // than each keeping its own copy that could drift out of step.
  function buildLangChips(container) {
    LANG_CHOICES.forEach(function (lang) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ho-chip ho-chip-lang";
      // Never translated and never restyled by which language is on: whichever
      // one somebody cannot read, both chips look the same to them.
      btn.textContent = lang.label;
      btn.addEventListener("click", function () {
        uiLang = lang.id;
        saveUiLang(lang.id);
        renderHandover();
        renderShopping();
      });
      container.appendChild(btn);
    });
  }

  function markLangChips(container) {
    Array.prototype.forEach.call(container.children, function (btn, i) {
      var on = LANG_CHOICES[i].id === uiLang;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function buildHandoverChips() {
    HANDOVER_HOURS.forEach(function (hours) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ho-chip";
      btn.addEventListener("click", function () {
        handoverHours = hours;
        renderHandover();
      });
      el.handoverHours.appendChild(btn);
    });
    buildLangChips(el.handoverLangs);
  }

  function markHandoverChips() {
    var T = ho();
    Array.prototype.forEach.call(el.handoverHours.children, function (btn, i) {
      var on = HANDOVER_HOURS[i] === handoverHours;
      btn.textContent = T.hours(HANDOVER_HOURS[i]);
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    markLangChips(el.handoverLangs);
  }

  // The heading and the two labels a screen reader announces. Set at startup
  // too, so the button in the top bar is named in the right language before
  // anybody has opened the screen behind it.
  function applyHandoverChrome() {
    var T = ho();
    el.handoverTitle.textContent = T.screenTitle;
    el.handoverBack.setAttribute("aria-label", T.back);
    el.handoverOpenBtn.setAttribute("aria-label", T.screenTitle);
  }

  function renderHandover() {
    var T = ho();
    var w = handoverWindow();
    var now = new Date();
    var typed = loadName().trim();
    var ageDays = ageDaysAt(Date.now());
    var age = ageDays === null ? "" : T.age(ageDays);

    el.handoverWho.textContent = (typed || T.noName) + (age ? ", " + age : "");
    el.handoverWhen.textContent = T.now(formatClockTime(now), T.dateHeader(now), T.hours(w.hours));
    el.handoverWindowLabel.textContent = T.windowLabel;
    el.handoverLangLabel.textContent = T.langLabel;
    el.handoverEmpty.textContent = T.empty;
    el.handoverFooter.textContent = T.footer;

    applyHandoverChrome();
    markHandoverChips();
    el.handoverStrip.innerHTML = handoverStripSvg(w);
    el.handoverEmpty.hidden = inHandoverWindow(liveEvents(), w).length > 0;
    renderHandoverLines(handoverRows(w));
  }

  el.handoverOpenBtn.addEventListener("click", function () {
    showScreen("handover");
    renderHandover();
  });
  el.handoverBack.addEventListener("click", showMain);


  // ---------- a shopping list ----------

  // Structurally the diary again: a list of records with an id, an updatedAt
  // and a tombstone, merged by the same last-write-wins rule and carried in
  // the same synced document. Where it differs is that ticking something off
  // is a state and not a deletion — a mis-tap has to be undoable, and "bought
  // this morning" is worth being able to see for the rest of the day.
  var SHOPPING_TEXT = {
    en: {
      screenTitle: "Shopping list",
      back: "Back",
      langLabel: "Language",
      badge: function (n) { return String(n); },
      whatLabel: "What is needed",
      linkLabel: "Link",
      linkOptional: "— optional",
      // Whichever of the two is on the pill is where a tap sends it next —
      // said as the destination, not the current state, matching the tick's
      // own "Mark as bought" / "Put it back" pattern.
      statusLabel: { "new": "New", ordered: "Ordered", arrived: "Arrived" },
      statusNext: { "new": "Mark as ordered", ordered: "Mark as arrived", arrived: "Mark as new" },
      etaFieldLabel: "Expected arrival",
      etaLabel: function (days) {
        if (days === null) return "";
        if (days === 0) return "today";
        if (days === 1) return "tomorrow";
        if (days === -1) return "overdue by a day";
        if (days > 1) return "in " + days + " days";
        return "overdue by " + (-days) + " days";
      },
      add: "Add",
      save: "Save",
      cancel: "Cancel",
      empty: "Nothing on the list.",
      toBuy: "To buy",
      bought: "Bought",
      addedAgo: function (dur) { return "added " + dur + " ago"; },
      boughtAgo: function (dur) { return "bought " + dur + " ago"; },
      openLink: "🛒 Open",
      searchAmazon: "🛒 Amazon",
      markBought: "Mark as bought",
      markNotBought: "Put it back on the list",
      remove: "Delete",
      edit: "Edit item",
      added: "Added to the list",
      updated: "Item updated",
      removed: "Item deleted",
      needText: "Type what is needed, or paste a link",
      badLink: "A link has to start with http:// or https://",
      quiet: "Nobody is told. There is no server behind this app and a web page cannot ring " +
        "a phone, so an item added at eight is seen when the other person next opens the app.",
      amazonNote: "Either box is enough on its own. A link with nothing typed shows as the " +
        "link itself until you rename it; a name with no link searches Amazon UK for it " +
        "instead. A link is opened by the phone, which hands it to the Amazon app if one is " +
        "installed. Nothing is sent anywhere until somebody taps it.",
      // Read out on the handover screen, so the list is seen without a
      // separate trip to its own screen.
      handoverTitle: function (n) { return n === 1 ? "1 item to buy" : n + " items to buy"; },
      handoverLine: function (titles, more) {
        return titles.join(", ") + (more ? " and " + more + " more." : ".");
      }
    },
    ru: {
      screenTitle: "Список покупок",
      back: "Назад",
      langLabel: "Язык",
      badge: function (n) { return String(n); },
      whatLabel: "Что нужно купить",
      linkLabel: "Ссылка",
      linkOptional: "— необязательно",
      statusLabel: { "new": "Новое", ordered: "Заказано", arrived: "Приехало" },
      statusNext: { "new": "Отметить заказанным", ordered: "Отметить прибывшим",
        arrived: "Вернуть в «новое»" },
      etaFieldLabel: "Ожидаемая дата",
      etaLabel: function (days) {
        if (days === null) return "";
        if (days === 0) return "сегодня";
        if (days === 1) return "завтра";
        if (days === -1) return "просрочено на день";
        if (days > 1) return "через " + pluralRu(days, days + " день", days + " дня", days + " дней");
        var n = -days;
        return "просрочено на " + pluralRu(n, n + " день", n + " дня", n + " дней");
      },
      add: "Добавить",
      save: "Сохранить",
      cancel: "Отмена",
      empty: "В списке пусто.",
      toBuy: "Нужно купить",
      bought: "Куплено",
      addedAgo: function (dur) { return "добавлено " + dur + " назад"; },
      boughtAgo: function (dur) { return "куплено " + dur + " назад"; },
      openLink: "🛒 Открыть",
      searchAmazon: "🛒 Amazon",
      markBought: "Отметить купленным",
      markNotBought: "Вернуть в список",
      remove: "Удалить",
      edit: "Изменить позицию",
      added: "Добавлено в список",
      updated: "Позиция изменена",
      removed: "Позиция удалена",
      needText: "Напишите, что нужно купить, или вставьте ссылку",
      badLink: "Ссылка должна начинаться с http:// или https://",
      quiet: "Никого не уведомит. Сервера за приложением нет, а веб-страница не может позвонить " +
        "на телефон, поэтому добавленное в восемь утра увидят, когда в следующий раз откроют " +
        "приложение.",
      amazonNote: "Достаточно заполнить только одно поле. Если есть только ссылка, вместо " +
        "названия покажется сама ссылка — пока её не переименуют; если есть только название, " +
        "кнопка ищет его на Amazon UK. Ссылку открывает телефон: если установлено приложение " +
        "Amazon, он передаст её туда. Никуда ничего не уходит, пока кнопку не нажали.",
      handoverTitle: function (n) {
        return pluralRu(n, "1 позиция на покупку", n + " позиции на покупку", n + " позиций на покупку");
      },
      handoverLine: function (titles, more) {
        return titles.join(", ") + (more ? " и ещё " + more + "." : ".");
      }
    }
  };

  function sh() { return SHOPPING_TEXT[uiLang] || SHOPPING_TEXT.en; }

  var shopping = loadShopping();
  var editingShopId = null;

  function loadShopping() {
    try {
      var raw = localStorage.getItem(SHOPPING_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      showError("Couldn't read your shopping list");
      return [];
    }
  }

  function saveShopping(list) {
    try {
      localStorage.setItem(SHOPPING_KEY, JSON.stringify(list));
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save — this browser's storage is full");
      return false;
    }
  }

  // This list is the one place in the app where something one person typed
  // becomes a link on somebody else's phone, so only an ordinary web address
  // is ever allowed through. A pasted "javascript:" would otherwise be one
  // tap away, and it would be a tap the other person had no reason to distrust.
  function safeLink(raw) {
    var text = cleanText(raw, MAX_SHOP_LINK);
    if (!text) return "";
    return /^https?:\/\/\S+$/i.test(text) ? text : "";
  }

  // A bare YYYY-MM-DD, and nothing that merely looks like one — a native
  // date input can only ever hand back this shape, but an incoming sync or
  // a pasted backup gets no such guarantee.
  function safeEtaDate(raw) {
    var text = String(raw || "").trim();
    if (!SHOP_ETA_RE.test(text)) return "";
    return isNaN(new Date(text + "T00:00:00").getTime()) ? "" : text;
  }

  // Anything arriving from another phone or a file, made safe to store.
  function normaliseShopItem(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim().replace(/[^A-Za-z0-9_-]/g, "");
    if (!id) return null;
    var item = { id: id, title: cleanText(raw.title, MAX_SHOP_TITLE) };
    var link = safeLink(raw.link);
    if (link) item.link = link;
    if (raw.done) item.done = true;
    if (raw.deleted) item.deleted = true;
    // A live item needs a name or a link to be worth keeping — either is
    // enough on its own. A tombstone has neither, by design.
    if (!item.title && !item.link && !item.deleted) return null;
    var added = new Date(String(raw.addedAt || "").trim().replace(" ", "T"));
    var stamped = new Date(String(raw.updatedAt || "").trim().replace(" ", "T"));
    item.updatedAt = isNaN(stamped.getTime()) ? new Date().toISOString() : stamped.toISOString();
    item.addedAt = isNaN(added.getTime()) ? item.updatedAt : added.toISOString();
    if (item.done) {
      var ticked = new Date(String(raw.doneAt || "").trim().replace(" ", "T"));
      item.doneAt = isNaN(ticked.getTime()) ? item.updatedAt : ticked.toISOString();
    }
    // Absent or unrecognised reads as "new" — the same thing an item added
    // before this existed should read as.
    item.status = SHOP_STATUSES.indexOf(String(raw.status)) >= 0 ? String(raw.status) : "new";
    // Only kept alongside "ordered" — see the comment on SHOP_ETA_RE.
    if (item.status === "ordered") {
      var eta = safeEtaDate(raw.eta);
      if (eta) item.eta = eta;
    }
    return item;
  }

  // Read this way everywhere rather than trusting item.status to be set,
  // because loadShopping() hands back whatever was written before this
  // existed without normalising it.
  function shopStatusOf(item) {
    return SHOP_STATUSES.indexOf(item.status) >= 0 ? item.status : "new";
  }

  function nextShopStatus(status) {
    var i = SHOP_STATUSES.indexOf(status);
    return SHOP_STATUSES[(i + 1) % SHOP_STATUSES.length];
  }

  // A link with nothing typed is shown as the link itself, stripped of the
  // part that says nothing — "amazon.co.uk/dp/…" rather than
  // "https://www.amazon.co.uk/dp/…" — until somebody renames it.
  function shopTitleText(item) {
    if (item.title) return item.title;
    return String(item.link || "").replace(/^https?:\/\/(www\.)?/i, "");
  }

  function liveShopping() {
    return shopping.filter(function (item) { return !isDeleted(item); });
  }

  // Oldest first: a list where the thing somebody forgot sinks to the bottom
  // is a list that forgets it again.
  function outstandingShopping() {
    return liveShopping().filter(function (item) { return !item.done; })
      .sort(function (a, b) { return a.addedAt > b.addedAt ? 1 : -1; });
  }

  function boughtShopping() {
    var now = Date.now();
    return liveShopping().filter(function (item) {
      return item.done && now - +new Date(item.doneAt || item.updatedAt) < SHOP_DONE_LINGER;
    }).sort(function (a, b) { return a.doneAt > b.doneAt ? -1 : 1; });
  }

  // A bought item stays in view for a day so a mis-tap can be undone, then it
  // is retired as a tombstone rather than merely hidden — otherwise every
  // phone keeps a growing list of things bought last month and hands them
  // back to each other forever. Both phones work the rule out from the same
  // two fields, so they agree on it without discussing it.
  function retireBoughtShopping() {
    var now = Date.now();
    var changed = 0;
    shopping.forEach(function (item) {
      if (isDeleted(item) || !item.done) return;
      if (now - +new Date(item.doneAt || item.updatedAt) < SHOP_DONE_LINGER) return;
      item.title = "";
      delete item.link;
      delete item.done;
      delete item.doneAt;
      delete item.status;
      delete item.eta;
      item.deleted = true;
      touch(item);
      changed++;
    });
    return changed;
  }

  function pruneShopTombstones() {
    var before = shopping.length;
    shopping = shopping.filter(function (item) { return !tombstoneExpired(item); });
    return before - shopping.length;
  }

  function mergeShopping(remoteList) {
    var byId = {};
    shopping.forEach(function (item) { byId[item.id] = item; });
    var changed = 0;
    (remoteList || []).forEach(function (raw) {
      var item = normaliseShopItem(raw);
      if (!item || !item.id) return;
      if (tombstoneExpired(item)) return;
      var existing = byId[item.id];
      if (!existing) {
        shopping.push(item);
        byId[item.id] = item;
        changed++;
      } else if (item.updatedAt > updatedAtOf(existing)) {
        shopping[shopping.indexOf(existing)] = item;
        byId[item.id] = item;
        changed++;
      }
    });
    return changed;
  }

  function remoteMissesOurShopping(remoteList) {
    var remoteById = {};
    (remoteList || []).forEach(function (item) {
      if (item && item.id) remoteById[item.id] = item;
    });
    return shopping.some(function (item) {
      var mirror = remoteById[item.id];
      return !mirror || updatedAtOf(item) > (mirror.updatedAt || "");
    });
  }

  // Where a tap on the trolley goes. A link the phone recognises is handed to
  // whichever app claims that address by the phone itself — nothing here
  // arranges that, and nothing here is sent until somebody taps.
  function shopLinkFor(item) {
    if (item.link) return item.link;
    return AMAZON_SEARCH + encodeURIComponent(item.title);
  }

  function addShopItem(title, link) {
    var item = {
      id: uuid(), title: cleanText(title, MAX_SHOP_TITLE), status: "new",
      addedAt: new Date().toISOString()
    };
    if (link) item.link = link;
    touch(item);
    shopping.push(item);
    if (!saveShopping(shopping)) return null;
    renderShopping();
    return item.id;
  }

  function setShopStatus(id, status) {
    var target = shopping.filter(function (item) { return item.id === id; })[0];
    if (!target) return;
    target.status = status;
    // Only "ordered" has an expected-arrival date to lose — moving off it
    // (arrived, or a mis-tap wrapping back to new) drops any date already
    // set, so a later re-order does not inherit a stale one.
    if (status !== "ordered") delete target.eta;
    touch(target);
    if (!saveShopping(shopping)) return;
    renderShopping();
  }

  function setShopEta(id, value) {
    var target = shopping.filter(function (item) { return item.id === id; })[0];
    if (!target || shopStatusOf(target) !== "ordered") return;
    var eta = safeEtaDate(value);
    if (eta) target.eta = eta; else delete target.eta;
    touch(target);
    if (!saveShopping(shopping)) return;
    renderShopping();
  }

  // Calendar-day difference, not epoch arithmetic — the same reason the
  // rota and the immunisation dates work this way. Adding milliseconds
  // across a clock change is how an ETA would read a day early or late.
  function shopEtaDays(dateStr) {
    var parts = String(dateStr || "").split("-");
    if (parts.length !== 3) return null;
    var at = new Date(+parts[0], +parts[1] - 1, +parts[2]);
    if (isNaN(at.getTime())) return null;
    var midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    return Math.round((+at - +midnight) / MS_DAY);
  }

  function setShopDone(id, done) {
    var target = shopping.filter(function (item) { return item.id === id; })[0];
    if (!target) return;
    if (done) {
      target.done = true;
      target.doneAt = new Date().toISOString();
    } else {
      delete target.done;
      delete target.doneAt;
    }
    touch(target);
    if (!saveShopping(shopping)) return;
    renderShopping();
  }

  function deleteShopItem(id) {
    var target = shopping.filter(function (item) { return item.id === id; })[0];
    if (!target) return;
    var carried = {
      title: target.title, link: target.link, done: target.done, doneAt: target.doneAt,
      status: target.status, eta: target.eta
    };
    target.title = "";
    delete target.link;
    delete target.done;
    delete target.doneAt;
    delete target.status;
    delete target.eta;
    target.deleted = true;
    touch(target);
    if (!saveShopping(shopping)) return;
    renderShopping();
    var T = sh();
    showToast(T.removed, function () {
      delete target.deleted;
      target.title = carried.title;
      if (carried.link) target.link = carried.link;
      if (carried.done) {
        target.done = true;
        target.doneAt = carried.doneAt;
      }
      target.status = carried.status || "new";
      if (carried.eta && target.status === "ordered") target.eta = carried.eta;
      touch(target);
      if (!saveShopping(shopping)) return;
      renderShopping();
    });
  }

  function startShopEdit(id) {
    var target = liveShopping().filter(function (item) { return item.id === id; })[0];
    if (!target) return;
    editingShopId = id;
    el.shopWhat.value = target.title;
    el.shopLink.value = target.link || "";
    renderShopForm();
    el.shopWhat.focus();
  }

  function cancelShopEdit() {
    editingShopId = null;
    el.shopWhat.value = "";
    el.shopLink.value = "";
    renderShopForm();
  }

  function renderShopForm() {
    var T = sh();
    el.shopWhatLabel.textContent = T.whatLabel;
    el.shopLinkLabel.innerHTML = escapeHtml(T.linkLabel) + ' <span class="manual-optional">' +
      escapeHtml(T.linkOptional) + '</span>';
    el.shopSubmit.textContent = editingShopId ? T.save : T.add;
    el.shopCancel.textContent = T.cancel;
    el.shopCancel.hidden = !editingShopId;
  }

  function submitShopForm() {
    var T = sh();
    var title = cleanText(el.shopWhat.value, MAX_SHOP_TITLE);
    var typed = cleanText(el.shopLink.value, MAX_SHOP_LINK);
    var link = safeLink(typed);
    if (typed && !link) {
      showError(T.badLink);
      el.shopLink.focus();
      return;
    }
    // Either box is enough on its own — a link with nothing typed still
    // names something, shown as the link itself until somebody renames it.
    if (!title && !link) {
      showError(T.needText);
      el.shopWhat.focus();
      return;
    }
    hideError();
    if (editingShopId) {
      var target = shopping.filter(function (item) { return item.id === editingShopId; })[0];
      if (target) {
        target.title = title;
        if (link) target.link = link; else delete target.link;
        touch(target);
        if (!saveShopping(shopping)) return;
      }
      cancelShopEdit();
      renderShopping();
      showToast(T.updated);
      return;
    }
    if (!addShopItem(title, link)) return;
    el.shopWhat.value = "";
    el.shopLink.value = "";
    el.shopWhat.focus();
    showToast(T.added);
  }

  function shopRow(item) {
    var T = sh();
    var row = document.createElement("div");
    row.className = "shop-item" + (item.done ? " is-done" : "");

    var tick = document.createElement("button");
    tick.type = "button";
    tick.className = "shop-tick";
    tick.textContent = item.done ? "☑" : "☐";
    tick.setAttribute("aria-label", item.done ? T.markNotBought : T.markBought);
    tick.setAttribute("aria-pressed", item.done ? "true" : "false");
    tick.addEventListener("click", function () { setShopDone(item.id, !item.done); });

    // A column of its own so the tappable "edit" area (a <button>, below) and
    // the link (an <a>, which a button cannot legally contain) can sit one
    // above the other without one being nested inside the other.
    var content = document.createElement("div");
    content.className = "shop-content";

    var body = document.createElement("button");
    body.type = "button";
    body.className = "shop-body";
    body.setAttribute("aria-label", T.edit);
    var title = document.createElement("div");
    title.className = "shop-title" + (item.title ? "" : " is-link-only");
    title.textContent = shopTitleText(item);
    var when = document.createElement("div");
    when.className = "shop-when";
    when.textContent = item.done
      ? T.boughtAgo(uiDuration(Date.now() - +new Date(item.doneAt || item.updatedAt)))
      : T.addedAgo(uiDuration(Date.now() - +new Date(item.addedAt || item.updatedAt)));
    body.appendChild(title);
    body.appendChild(when);
    body.addEventListener("click", function () { startShopEdit(item.id); });
    content.appendChild(body);

    var actions = document.createElement("div");
    actions.className = "shop-actions";

    // Before it is bought, one tap moves it on to the next stage; once
    // bought, the journey is over and the pill would say nothing useful.
    if (!item.done) {
      var status = shopStatusOf(item);
      var pill = document.createElement("button");
      pill.type = "button";
      pill.className = "shop-status st-" + status;
      pill.textContent = T.statusLabel[status];
      pill.setAttribute("aria-label", T.statusNext[status]);
      pill.addEventListener("click", function () { setShopStatus(item.id, nextShopStatus(status)); });
      actions.appendChild(pill);

      // Only once ordered — an expected date means nothing before that,
      // and once it has arrived the pill already says so on its own.
      if (status === "ordered") {
        var etaInput = document.createElement("input");
        etaInput.type = "date";
        etaInput.className = "shop-eta";
        etaInput.setAttribute("aria-label", T.etaFieldLabel);
        etaInput.value = item.eta || "";
        etaInput.addEventListener("change", function () { setShopEta(item.id, etaInput.value); });
        actions.appendChild(etaInput);

        if (item.eta) {
          var etaNote = document.createElement("span");
          etaNote.className = "shop-eta-note";
          etaNote.textContent = T.etaLabel(shopEtaDays(item.eta));
          actions.appendChild(etaNote);
        }
      }
    }

    // A real anchor rather than a scripted open, so the phone treats it as an
    // ordinary link and hands it to whichever app claims that address.
    var open = document.createElement("a");
    open.className = "shop-open";
    open.href = shopLinkFor(item);
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    open.textContent = item.link ? T.openLink : T.searchAmazon;
    actions.appendChild(open);
    content.appendChild(actions);

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "shop-delete";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", T.remove);
    remove.addEventListener("click", function () { deleteShopItem(item.id); });

    row.appendChild(tick);
    row.appendChild(content);
    row.appendChild(remove);
    return row;
  }

  function renderShopList() {
    var T = sh();
    el.shopList.innerHTML = "";
    var waiting = outstandingShopping();
    var done = boughtShopping();
    if (!waiting.length && !done.length) {
      var empty = document.createElement("div");
      empty.className = "log-empty";
      empty.textContent = T.empty;
      el.shopList.appendChild(empty);
      return;
    }
    [[T.toBuy, waiting], [T.bought, done]].forEach(function (pair) {
      if (!pair[1].length) return;
      var heading = document.createElement("div");
      heading.className = "shop-heading";
      heading.textContent = pair[0];
      el.shopList.appendChild(heading);
      pair[1].forEach(function (item) { el.shopList.appendChild(shopRow(item)); });
    });
  }

  function applyShopChrome() {
    var T = sh();
    el.shopTitle.textContent = T.screenTitle;
    el.shopBack.setAttribute("aria-label", T.back);
    el.shopOpenBtn.setAttribute("aria-label", T.screenTitle);
    el.shopLangLabel.textContent = T.langLabel;
    el.shopQuiet.textContent = T.quiet;
    el.shopAmazonNote.textContent = T.amazonNote;
  }

  // A small count on the ⋯ the list now lives behind, so being tucked away
  // costs it no visibility, and the same count on its row once that is open.
  // Both are the only way this app can hint that something needs doing,
  // having no server to send a real notification from.
  //
  // The row's own name is left in English in the markup and never set from
  // here. The shopping screen reads in whichever language is chosen, but the
  // ⋯ list is main-screen furniture, and the main screen is English by the
  // same scoping that keeps the rest of it English — a Russian line in the
  // top bar would be the one translated thing on a screen that is not.
  function renderShopBadge() {
    var n = outstandingShopping().length;
    var T = sh();
    el.shopBadge.textContent = T.badge(n);
    el.shopBadge.hidden = n === 0;
    el.shopMenuCount.textContent = T.badge(n);
    el.shopMenuCount.hidden = n === 0;
  }

  function renderShopping() {
    renderShopBadge();
    if (el.screenShop.hidden) return;
    applyShopChrome();
    markLangChips(el.shopLangs);
    renderShopForm();
    renderShopList();
  }

  // Read out on the handover screen: three names is a glance, and the count
  // covers whatever does not fit.
  var HANDOVER_SHOP_NAMES = 3;
  function handoverShopRow() {
    var waiting = outstandingShopping();
    if (!waiting.length) return null;
    var T = sh();
    var shown = waiting.slice(0, HANDOVER_SHOP_NAMES).map(function (item) { return item.title; });
    var more = waiting.length - shown.length;
    return { icon: "🛒", title: T.handoverTitle(waiting.length),
      details: [T.handoverLine(shown, more)] };
  }

  el.shopOpenBtn.addEventListener("click", function () {
    showScreen("shop");
    cancelShopEdit();
    renderShopping();
  });
  el.shopBack.addEventListener("click", showMain);
  el.shopSubmit.addEventListener("click", submitShopForm);
  el.shopCancel.addEventListener("click", cancelShopEdit);
  [el.shopWhat, el.shopLink].forEach(function (input) {
    input.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      submitShopForm();
    });
  });

  // ---------- what is in the freezer ----------

  // Structurally the shopping list again — records with an id, an updatedAt
  // and a tombstone, merged last-write-wins and carried in the same synced
  // document. What it stores is a ledger rather than a list: three kinds of
  // movement, from which the balance on any past day can be worked out. No
  // bag is tracked individually, so there is no FIFO to keep honest and no
  // bag left half-used in the data when the real one went in the bin.
  var MILK_TEXT = {
    screenTitle: "Milk stash",
    back: "Back",
    bags: function (n) { return n + (Math.abs(n) === 1 ? " bag" : " bags"); },
    ml: function (n) { return n + " ml"; },
    num: function (n) { return String(n); },
    perBag: function (n) { return "about " + n + " ml a bag"; },
    emptyHead: "The freezer is empty.",
    windowLabel: "Read over",
    windowChip: function (d) { return d + " days"; },
    rate: function (bags, ml, days) {
      return "Going out: " + bags + " a day, " + ml + " ml — over " +
        (days === 1 ? "one day" : days + " days") + ".";
    },
    rateNone: function (days) {
      return "Nothing taken out in the last " + (days === 1 ? "day" : days + " days") + ".";
    },
    lasts: function (days) {
      if (days < 1) return "At that rate it runs out today.";
      return "At that rate it lasts about " +
        (days === 1 ? "one more day" : days + " more days") + ".";
    },
    negative: "The count has gone below zero, so a bag left the freezer without " +
      "being written down. Count what is actually in there and tap Stocktake — " +
      "nothing before today has to be corrected.",
    mlLabel: "Millilitres in a bag",
    bagsLabel: "How many bags",
    add: "➕ Froze it",
    use: "➖ Took it out",
    set: "⚖️ Stocktake — that is what is in there now",
    added: function (bags, ml) { return "Frozen: " + bags + ", " + ml + " ml"; },
    used: function (bags, ml) { return "Taken out: " + bags + ", " + ml + " ml"; },
    stocktook: function (bags, ml) { return "Stocktake: " + bags + ", " + ml + " ml"; },
    removed: "Entry deleted",
    needMl: "Type how many millilitres are in a bag.",
    needBags: "Type how many bags.",
    dailyTitle: "Left at the end of each day",
    weeklyTitle: "Left at the end of each week",
    logTitle: "What has been recorded",
    logIn: "Froze",
    logOut: "Took out",
    logSet: "Stocktake",
    logLeft: function (bags, ml) { return "left: " + bags + " · " + ml + " ml"; },
    deleteOne: "Delete this entry",
    empty: "Nothing recorded yet. Count what is in the freezer and tap Stocktake — " +
      "that is the whole of the setting up.",
    help1: "The bag count and the millilitres are two separate running totals, so " +
      "taking out a 150 ml bag when the average is 120 leaves the average where it " +
      "should be. There is no first-in-first-out here on purpose: the freezer is a " +
      "pile, not a queue, and the only questions this page answers are how much is " +
      "left and how fast it is going.",
    help2: "Nothing here leaves the phone except through the sync you already set up. " +
      "A stocktake states the balance outright at the moment you tap it — everything " +
      "before it is left alone, and everything after it is counted on top. That is the " +
      "way to correct a week nobody kept up with: count the freezer, tap it once. The " +
      "rate above counts what was recorded as taken out, so a bag a stocktake quietly " +
      "corrected away is not in it."
  };
  var milk = loadMilk();
  var milkWindow = MILK_DEFAULT_WINDOW;

  function loadMilk() {
    try {
      var raw = localStorage.getItem(MILK_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      showError("Couldn't read the milk stash");
      return [];
    }
  }

  function saveMilk(list) {
    try {
      localStorage.setItem(MILK_KEY, JSON.stringify(list));
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save — this browser's storage is full");
      return false;
    }
  }

  // Anything arriving from another phone or a file, made safe to store. A
  // stocktake is the one kind allowed to be zero: "there is nothing left" is
  // a real thing to record, where "froze nothing" is not.
  function normaliseMilkRecord(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim().replace(/[^A-Za-z0-9_-]/g, "");
    if (!id) return null;
    var at = new Date(String(raw.at || "").trim().replace(" ", "T"));
    var stamped = new Date(String(raw.updatedAt || "").trim().replace(" ", "T"));
    var record = { id: id };
    if (raw.deleted) {
      record.deleted = true;
      record.at = isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString();
      record.updatedAt = isNaN(stamped.getTime()) ? record.at : stamped.toISOString();
      return record;
    }
    if (isNaN(at.getTime())) return null;
    if (MILK_KINDS.indexOf(String(raw.kind)) < 0) return null;
    var bags = Math.round(Number(raw.bags));
    var ml = Math.round(Number(raw.ml));
    if (!isFinite(bags) || !isFinite(ml)) return null;
    if (bags < 0 || ml < 0) return null;
    if (bags > MAX_MILK_BAGS || ml > MAX_MILK_BAGS * MAX_MILK_ML) return null;
    if (raw.kind !== "set" && (bags < 1 || ml < 1)) return null;
    record.kind = String(raw.kind);
    record.bags = bags;
    record.ml = ml;
    record.at = at.toISOString();
    record.updatedAt = isNaN(stamped.getTime()) ? record.at : stamped.toISOString();
    return record;
  }

  function liveMilk() {
    return milk.filter(function (r) { return !isDeleted(r); });
  }

  function sortedMilk() {
    return liveMilk().slice().sort(function (a, b) {
      return a.at > b.at ? 1 : a.at < b.at ? -1 : 0;
    });
  }

  // The whole of the arithmetic. Walking forward and letting a stocktake
  // overwrite the running total is what makes a stocktake a correction
  // rather than one more movement to reconcile: everything before it stops
  // mattering the moment it is passed.
  function milkBalanceFrom(list, ms) {
    var bags = 0, ml = 0;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (+new Date(r.at) > ms) break;
      if (r.kind === "set") { bags = r.bags; ml = r.ml; }
      else if (r.kind === "out") { bags -= r.bags; ml -= r.ml; }
      else { bags += r.bags; ml += r.ml; }
    }
    return { bags: bags, ml: ml };
  }

  function milkBalanceNow() {
    return milkBalanceFrom(sortedMilk(), Date.now());
  }

  // Millilitres per bag, as the freezer actually stands — not an average of
  // what was typed, which would drift the moment a big bag went out.
  function milkPerBag(balance) {
    if (!balance.bags || balance.ml <= 0) return 0;
    return Math.round(balance.ml / balance.bags);
  }

  // Calendar days, built with new Date(y, m, d + n) rather than millisecond
  // offsets — a week of milliseconds across a clock change lands an hour out
  // and puts a movement in the wrong bucket.
  function endOfDayMs(date) {
    return +new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1) - 1;
  }

  function milkBalanceRows(count, step) {
    var list = sortedMilk();
    var today = new Date();
    var rows = [];
    for (var i = count - 1; i >= 0; i--) {
      var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i * step);
      var at = milkBalanceFrom(list, endOfDayMs(d));
      rows.push({ date: d, bags: at.bags, ml: at.ml });
    }
    return rows;
  }

  // How fast it is going. Averaged over the window asked for, but never over
  // more days than the log has been kept — a freezer first counted on Tuesday
  // has not been quietly emptying itself since the previous Wednesday.
  //
  // Deliberately the opposite of the way daytime sleep is averaged, where a
  // day with nothing logged is dropped. Here a day with nothing taken out is
  // real information: nobody needed a bag.
  function milkRate(days) {
    var list = sortedMilk();
    if (!list.length) return null;
    var today = new Date();
    var midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    var from = +new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1);
    var first = new Date(list[0].at);
    var firstDay = new Date(first.getFullYear(), first.getMonth(), first.getDate());
    var span = days;
    if (+firstDay > from) span = Math.round((+midnight - +firstDay) / MS_DAY) + 1;
    if (span < 1) span = 1;
    var bags = 0, ml = 0;
    list.forEach(function (r) {
      if (r.kind !== "out" || +new Date(r.at) < from) return;
      bags += r.bags;
      ml += r.ml;
    });
    return { days: span, bags: bags / span, ml: ml / span, anyOut: ml > 0 || bags > 0 };
  }

  function milkDaysLeft(balance, rate) {
    if (!rate || !rate.ml || balance.ml <= 0) return null;
    return Math.floor(balance.ml / rate.ml);
  }

  function addMilkRecord(kind, bags, ml) {
    var record = { id: uuid(), kind: kind, bags: bags, ml: ml, at: new Date().toISOString() };
    touch(record);
    milk.push(record);
    if (!saveMilk(milk)) return null;
    renderMilk();
    return record.id;
  }

  function deleteMilkRecord(id) {
    var target = milk.filter(function (r) { return r.id === id; })[0];
    if (!target) return;
    var carried = { kind: target.kind, bags: target.bags, ml: target.ml };
    delete target.kind;
    delete target.bags;
    delete target.ml;
    target.deleted = true;
    touch(target);
    if (!saveMilk(milk)) return;
    renderMilk();
    showToast(MILK_TEXT.removed, function () {
      delete target.deleted;
      target.kind = carried.kind;
      target.bags = carried.bags;
      target.ml = carried.ml;
      touch(target);
      if (!saveMilk(milk)) return;
      renderMilk();
    });
  }

  function pruneMilkTombstones() {
    var before = milk.length;
    milk = milk.filter(function (r) { return !tombstoneExpired(r); });
    return before - milk.length;
  }

  function mergeMilk(remoteList) {
    var byId = {};
    milk.forEach(function (r) { byId[r.id] = r; });
    var changed = 0;
    (remoteList || []).forEach(function (raw) {
      var record = normaliseMilkRecord(raw);
      if (!record || !record.id) return;
      if (tombstoneExpired(record)) return;
      var existing = byId[record.id];
      if (!existing) {
        milk.push(record);
        byId[record.id] = record;
        changed++;
      } else if (record.updatedAt > updatedAtOf(existing)) {
        milk[milk.indexOf(existing)] = record;
        byId[record.id] = record;
        changed++;
      }
    });
    return changed;
  }

  function remoteMissesOurMilk(remoteList) {
    var remoteById = {};
    (remoteList || []).forEach(function (r) {
      if (r && r.id) remoteById[r.id] = r;
    });
    return milk.some(function (r) {
      var mirror = remoteById[r.id];
      return !mirror || updatedAtOf(r) > (mirror.updatedAt || "");
    });
  }

  // ---------- the freezer, drawn ----------

  // The same hand-drawn bars the statistics screen uses, minus the average
  // line: a running balance has no average worth drawing a rule at, and the
  // shape of the slope is the whole of what this chart is for.
  function milkChartSvg(rows, label) {
    var WIDTH = 320, LEFT = 2, RIGHT = 2, TOP = 13, BARH = 60, AXIS = 14;
    var height = TOP + BARH + AXIS;
    var plotW = WIDTH - LEFT - RIGHT;
    var n = rows.length;
    var gap = n > 14 ? 1 : 3;
    var barW = (plotW - gap * (n - 1)) / n;
    var max = 1;
    rows.forEach(function (r) { max = Math.max(max, r.ml); });

    var out = ['<svg class="ho-svg" viewBox="0 0 ' + WIDTH + ' ' + height +
      '" role="img" aria-label="' + escapeHtml(label) + '">'];
    out.push('<line class="ho-rail" x1="' + LEFT + '" y1="' + (TOP + BARH) +
      '" x2="' + (LEFT + plotW) + '" y2="' + (TOP + BARH) + '"/>');

    var labelEvery = Math.max(1, Math.ceil(n / 6));
    var T = MILK_TEXT;
    rows.forEach(function (row, i) {
      // A negative balance means a bag left unlogged. It draws as nothing
      // rather than as a bar below the rail: the hint above already names
      // the problem, and an upside-down bar would only make the chart
      // harder to read on the days either side of it.
      var v = Math.max(0, row.ml);
      var h = (v / max) * BARH;
      var x = LEFT + i * (barW + gap);
      var y = TOP + BARH - h;
      out.push('<rect class="m-milk" x="' + (Math.round(x * 10) / 10) +
        '" y="' + (Math.round(y * 10) / 10) + '" width="' + (Math.round(Math.max(1, barW) * 10) / 10) +
        '" height="' + (Math.round(Math.max(0, h) * 10) / 10) + '" rx="1">' +
        '<title>' + escapeHtml(formatDateShort(row.date) + ': ' +
          T.bags(row.bags) + ' · ' + T.ml(row.ml)) + '</title></rect>');
      if (n <= 14 && v > 0) {
        out.push('<text class="stats-bar-label" x="' + (Math.round((x + barW / 2) * 10) / 10) +
          '" y="' + (Math.round(Math.max(9, y - 3) * 10) / 10) +
          '" text-anchor="middle">' + row.bags + '</text>');
      }
      if (n <= 10 || i % labelEvery === 0 || i === n - 1) {
        out.push('<text class="ho-tick" x="' + (Math.round((x + barW / 2) * 10) / 10) +
          '" y="' + (height - 2) + '" text-anchor="middle">' + row.date.getDate() + '</text>');
      }
    });
    out.push('</svg>');
    return out.join("");
  }

  function milkWhen(date) {
    return formatDateShort(date) + ", " + formatClockTime(date);
  }

  function milkRow(entry) {
    var T = MILK_TEXT;
    var record = entry.record;
    var row = document.createElement("div");
    row.className = "milk-entry milk-entry-" + record.kind;

    var body = document.createElement("div");
    body.className = "milk-entry-body";

    var head = document.createElement("div");
    head.className = "milk-entry-head";
    var what = record.kind === "in" ? T.logIn : record.kind === "out" ? T.logOut : T.logSet;
    var sign = record.kind === "in" ? "+" : record.kind === "out" ? "−" : "=";
    head.textContent = what + " " + sign + " " + T.bags(record.bags) + " · " + T.ml(record.ml);

    var sub = document.createElement("div");
    sub.className = "milk-entry-sub";
    sub.textContent = milkWhen(new Date(record.at)) + " · " +
      T.logLeft(T.bags(entry.after.bags), entry.after.ml);

    body.appendChild(head);
    body.appendChild(sub);

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "milk-entry-del";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", T.deleteOne);
    remove.addEventListener("click", function () { deleteMilkRecord(record.id); });

    row.appendChild(body);
    row.appendChild(remove);
    return row;
  }

  // Newest first on screen, but the running balance can only be worked out
  // forwards, so it is built in order and reversed.
  function milkLedger() {
    var list = sortedMilk();
    var bags = 0, ml = 0;
    var out = [];
    list.forEach(function (r) {
      if (r.kind === "set") { bags = r.bags; ml = r.ml; }
      else if (r.kind === "out") { bags -= r.bags; ml -= r.ml; }
      else { bags += r.bags; ml += r.ml; }
      out.push({ record: r, after: { bags: bags, ml: ml } });
    });
    return out.reverse();
  }

  function readMilkNumber(input, max) {
    var n = Math.round(Number(String(input.value).replace(",", ".")));
    if (!isFinite(n) || n < 1 || n > max) return null;
    return n;
  }

  function submitMilk(kind) {
    var T = MILK_TEXT;
    var ml = readMilkNumber(el.milkMl, MAX_MILK_ML);
    var bags = readMilkNumber(el.milkBags, MAX_MILK_BAGS);
    // A stocktake of nothing is the one legitimate zero: it is how a freezer
    // that has just been emptied gets said out loud.
    if (kind === "set") {
      if (String(el.milkBags.value).trim() === "0") bags = 0;
      if (String(el.milkMl.value).trim() === "0") ml = 0;
      if (bags === 0) ml = 0;
    }
    if (ml === null) { showToast(T.needMl); el.milkMl.focus(); return; }
    if (bags === null) { showToast(T.needBags); el.milkBags.focus(); return; }
    // The form asks for one bag's worth; the ledger stores the total, so a
    // batch of four is one record and the chart never has to multiply. Both
    // numbers are already capped above, so the product cannot run away.
    var total = ml * bags;
    if (!addMilkRecord(kind, bags, total)) return;
    showToast((kind === "in" ? T.added : kind === "out" ? T.used : T.stocktook)(
      T.bags(bags), total));
    el.milkBags.value = "1";
  }

  function buildMilkChips() {
    MILK_ML_CHOICES.forEach(function (ml) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ho-chip";
      btn.textContent = String(ml);
      btn.addEventListener("click", function () {
        el.milkMl.value = String(ml);
        markMilkChips();
      });
      el.milkMlChips.appendChild(btn);
    });
    MILK_RATE_WINDOWS.forEach(function (days) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ho-chip";
      btn.addEventListener("click", function () {
        milkWindow = days;
        renderMilk();
      });
      el.milkWindows.appendChild(btn);
    });
  }

  function markMilkChips() {
    var typed = String(el.milkMl.value).trim();
    Array.prototype.forEach.call(el.milkMlChips.children, function (btn, i) {
      var on = String(MILK_ML_CHOICES[i]) === typed;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var T = MILK_TEXT;
    Array.prototype.forEach.call(el.milkWindows.children, function (btn, i) {
      var on = MILK_RATE_WINDOWS[i] === milkWindow;
      btn.textContent = T.windowChip(MILK_RATE_WINDOWS[i]);
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  // The heading and the button that opens it, named in the chosen language
  // at startup too — so a screen reader has the right word for it before
  // anybody has been there.
  function applyMilkChrome() {
    var T = MILK_TEXT;
    el.milkTitle.textContent = T.screenTitle;
    el.milkBack.setAttribute("aria-label", T.back);
    el.milkOpenBtn.setAttribute("aria-label", T.screenTitle);
  }

  function renderMilkHead() {
    var T = MILK_TEXT;
    var balance = milkBalanceNow();
    var perBag = milkPerBag(balance);
    el.milkNowBags.textContent = T.bags(balance.bags);
    el.milkNowMl.textContent = T.ml(balance.ml);
    el.milkAvg.textContent = balance.bags > 0 ? T.perBag(perBag)
      : balance.bags === 0 ? T.emptyHead : "";
    el.milkWarn.hidden = balance.bags >= 0 && balance.ml >= 0;
    el.milkWarn.textContent = T.negative;

    var rate = milkRate(milkWindow);
    if (!rate || !rate.anyOut) {
      el.milkRate.textContent = T.rateNone(milkWindow);
    } else {
      var left = milkDaysLeft(balance, rate);
      el.milkRate.textContent = T.rate(
        T.num(Math.round(rate.bags * 10) / 10), Math.round(rate.ml), rate.days) +
        (left === null ? "" : " " + T.lasts(left));
    }
  }

  function renderMilkCharts() {
    var T = MILK_TEXT;
    var any = liveMilk().length > 0;
    el.milkCharts.hidden = !any;
    if (!any) return;
    el.milkDailyTitle.textContent = T.dailyTitle;
    el.milkWeeklyTitle.textContent = T.weeklyTitle;
    el.milkDailyChart.innerHTML =
      milkChartSvg(milkBalanceRows(MILK_CHART_DAYS, 1), T.dailyTitle);
    el.milkWeeklyChart.innerHTML =
      milkChartSvg(milkBalanceRows(MILK_CHART_WEEKS, 7), T.weeklyTitle);
  }

  function renderMilkLog() {
    var T = MILK_TEXT;
    var ledger = milkLedger();
    el.milkLog.innerHTML = "";
    el.milkLogTitle.hidden = !ledger.length;
    el.milkLogTitle.textContent = T.logTitle;
    el.milkEmpty.hidden = ledger.length > 0;
    el.milkEmpty.textContent = T.empty;
    ledger.slice(0, MILK_LOG_ROWS).forEach(function (entry) {
      el.milkLog.appendChild(milkRow(entry));
    });
  }

  function renderMilk() {
    if (el.screenMilk.hidden) return;
    applyMilkChrome();
    var T = MILK_TEXT;
    el.milkWindowLabel.textContent = T.windowLabel;
    el.milkMlLabel.textContent = T.mlLabel;
    el.milkBagsLabel.textContent = T.bagsLabel;
    el.milkAdd.textContent = T.add;
    el.milkUse.textContent = T.use;
    el.milkSet.textContent = T.set;
    el.milkHelp1.textContent = T.help1;
    el.milkHelp2.textContent = T.help2;
    markMilkChips();
    renderMilkHead();
    renderMilkCharts();
    renderMilkLog();
  }

  buildMilkChips();
  applyMilkChrome();

  el.milkOpenBtn.addEventListener("click", function () {
    showScreen("milk");
    // Pre-filled with what the freezer averages, so the usual "took one out"
    // is two taps and no typing. An empty freezer has no average to offer.
    var perBag = milkPerBag(milkBalanceNow());
    el.milkMl.value = String(perBag || MILK_DEFAULT_ML);
    el.milkBags.value = "1";
    renderMilk();
  });
  el.milkBack.addEventListener("click", showMain);
  el.milkAdd.addEventListener("click", function () { submitMilk("in"); });
  el.milkUse.addEventListener("click", function () { submitMilk("out"); });
  el.milkSet.addEventListener("click", function () { submitMilk("set"); });
  el.milkMl.addEventListener("input", markMilkChips);

  // Read out in the summary the AI screen builds, because "how much is in the
  // freezer" is exactly the sort of thing a feeding question turns on — and
  // because a model told nothing about it will invent a number from the
  // bottle feeds it can see.
  function milkSummaryLines() {
    if (!liveMilk().length) return [];
    var balance = milkBalanceNow();
    var rate = milkRate(MILK_DEFAULT_WINDOW);
    var out = ["Frozen milk in the freezer: " + balance.bags + " bags, " +
      balance.ml + " ml in total" +
      (balance.bags > 0 ? " — about " + milkPerBag(balance) + " ml a bag" : "") + "."];
    if (rate && rate.anyOut) {
      var left = milkDaysLeft(balance, rate);
      out.push("Taken out of the freezer: " + (Math.round(rate.bags * 10) / 10) +
        " bags a day, " + Math.round(rate.ml) + " ml, averaged over the last " +
        rate.days + (rate.days === 1 ? " day" : " days") +
        (left === null ? "" : " — about " + left + " days' worth left at that rate") + ".");
    } else {
      out.push("Nothing has been taken out of the freezer in the last " +
        MILK_DEFAULT_WINDOW + " days.");
    }
    return out;
  }

  // ---------- the diary ----------

  // Same record shape and the same last-write-wins merge as the shopping
  // list and the freezer. What is different is that nothing here is ever
  // worked out: a rating is what somebody said the day was like, and the
  // app's job is to keep it and lay it beside the other two, not to grade it.
  var JOURNAL_TEXT = {
    screenTitle: "Diary",
    back: "Back",
    todayTitle: "How was today",
    dayLabel: "Which day",
    pickDay: function (when) { return "Fill in " + when; },
    whoLabel: { baby: "Baby", mum: "Mum", dad: "Dad" },
    // Read out by a screen reader instead of the face, which it would
    // otherwise announce by its Unicode name.
    faceLabel: ["a hard day", "a trying day", "an ordinary day",
      "a good day", "a lovely day"],
    clearRating: "no answer",
    textLabel: "Anything worth remembering",
    textHint: "A line is plenty. Nobody reads this but you two.",
    // The button names the day it will write to. It said "Save today" whatever
    // day the form was pointed at, which is the one moment somebody is most
    // likely to be saving to the wrong one.
    save: function (when) { return "Save " + when; },
    today: "today",
    moving: function (from, to) { return "Moving " + from + " to " + to; },
    moved: function (when) { return "Moved to " + when; },
    clash: function (when) { return when + " already has an entry \u2014 open that one instead."; },
    saved: "Saved",
    updated: "Updated",
    removed: "Entry deleted",
    nothing: "Nothing to save yet — tap a face, or write a line.",
    trendTitle: "The last fortnight",
    tallyLabel: "Count over",
    tallyChip: function (d) { return d + " days"; },
    // Short enough to sit on the end of the strip it belongs to. The
    // sentence behind it is what a screen reader and a long press get.
    tallyBadge: function (good, hard) {
      return "\u{1F60A}" + good + " · \u{1F629}" + hard;
    },
    tallyLong: function (who, good, hard, days) {
      return who + ", over " + days + " days: " +
        good + (good === 1 ? " good day" : " good days") + ", " +
        hard + (hard === 1 ? " hard day" : " hard days");
    },
    faceOrder: "The faces run baby, mum, dad.",
    trendEmpty: "Rate a day or two and the strip fills in.",
    feedTitle: "Days written down",
    feedEmpty: "Nothing written down yet.",
    notesTitle: "Notes for a specialist",
    notesHint: "Not about a day. A description of the bedroom, the bedtime routine, " +
      "how feeds actually go — the things a sleep or feeding consultant asks for and " +
      "nobody can recall on the spot. Kept where they can be read out or pasted.",
    noteAdd: "＋ Add a note",
    noteTitleLabel: "What it is about",
    noteTextLabel: "The note",
    noteSave: "Save the note",
    noteSaved: "Note saved",
    noteRemoved: "Note deleted",
    noteNothing: "Give the note a name and something to say.",
    noteEmpty: "No notes yet.",
    cancel: "Cancel",
    edit: "Edit",
    deleteOne: "Delete",
    editing: function (when) { return "Editing " + when; },
    editingToday: "Editing today",
    privacy: "This stays on your phones and in your own repository, like everything " +
      "else here. It is the one part of the log nobody else has written a word of, so " +
      "it is also the part worth thinking twice about before it goes into a summary " +
      "for an AI — that is a switch under Settings, and it is off until you turn it on."
  };
  var journal = loadJournal();
  var journalWindow = JOURNAL_DEFAULT_WINDOW;
  // Which day the form is pointed at. Today unless somebody tapped an older
  // entry to edit it.
  var journalDay = null;
  // Which day the entry now in the form was loaded from, or null when the
  // form was not loaded from a saved one. journalDay says where a save will
  // land; this says where it came from, and the two differing is what makes
  // a save a move. Without it, correcting a date meant typing the whole
  // entry again on the right day and deleting it off the wrong one.
  var journalFrom = null;
  var editingNoteId = null;
  var noteFormOpen = false;

  function loadJournal() {
    try {
      var raw = localStorage.getItem(JOURNAL_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      showError("Couldn't read the diary");
      return [];
    }
  }

  function saveJournal(list) {
    try {
      localStorage.setItem(JOURNAL_KEY, JSON.stringify(list));
      hideError();
      scheduleSync();
      return true;
    } catch (e) {
      showError("Couldn't save — this browser's storage is full");
      return false;
    }
  }

  function safeRating(raw) {
    var n = Math.round(Number(raw));
    return isFinite(n) && n >= 1 && n <= JOURNAL_FACES.length ? n : null;
  }

  // Anything arriving from another phone or a file, made safe to store. A
  // dated entry with neither a rating nor a word in it is not an entry —
  // it is what is left when somebody cleared the form, and it is dropped
  // rather than kept as a blank row on the other phone.
  function normaliseJournalEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim().replace(/[^A-Za-z0-9_-]/g, "");
    if (!id) return null;
    var at = new Date(String(raw.at || "").trim().replace(" ", "T"));
    var stamped = new Date(String(raw.updatedAt || "").trim().replace(" ", "T"));
    var entry = { id: id };
    if (raw.deleted) {
      entry.deleted = true;
      entry.at = isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString();
      entry.updatedAt = isNaN(stamped.getTime()) ? entry.at : stamped.toISOString();
      return entry;
    }
    if (isNaN(at.getTime())) return null;
    if (JOURNAL_KINDS.indexOf(String(raw.kind)) < 0) return null;
    entry.kind = String(raw.kind);
    entry.at = at.toISOString();
    entry.updatedAt = isNaN(stamped.getTime()) ? entry.at : stamped.toISOString();
    var text = cleanLines(raw.text, MAX_JOURNAL_TEXT);
    if (entry.kind === "note") {
      var title = cleanText(raw.title, MAX_JOURNAL_TITLE);
      if (!title || !text) return null;
      entry.title = title;
      entry.text = text;
      return entry;
    }
    var day = String(raw.day || "").trim();
    if (!SHOP_ETA_RE.test(day) || isNaN(new Date(day + "T00:00:00").getTime())) return null;
    entry.day = day;
    var any = false;
    JOURNAL_WHO.forEach(function (who) {
      var score = safeRating(raw[who]);
      if (score !== null) { entry[who] = score; any = true; }
    });
    if (text) entry.text = text;
    if (!any && !text) return null;
    return entry;
  }

  function liveJournal() {
    return journal.filter(function (e) { return !isDeleted(e); });
  }

  // Newest day first. Two entries on the same day cannot happen through the
  // form — it edits the one that is there — but a merge from a phone that
  // was offline can produce them, and they are shown rather than hidden.
  function journalDays() {
    return liveJournal().filter(function (e) { return e.kind === "day"; })
      .sort(function (a, b) {
        if (a.day !== b.day) return a.day > b.day ? -1 : 1;
        return a.at > b.at ? -1 : 1;
      });
  }

  function journalNotes() {
    return liveJournal().filter(function (e) { return e.kind === "note"; })
      .sort(function (a, b) { return a.updatedAt > b.updatedAt ? -1 : 1; });
  }

  function entryForDay(day) {
    return journalDays().filter(function (e) { return e.day === day; })[0] || null;
  }

  function currentDay() {
    return journalDay || dayKeyOf(new Date());
  }

  // Both ways into an older day come through here — the date field and a tap
  // on the strip — so there is one rule about what a day may be and one place
  // that repaints after it changes. Today is stored as null rather than as
  // today's key: the screen can be left open across midnight, and a form
  // pinned to yesterday's date because that is what it was when it opened
  // would be the worst kind of wrong.
  function pointFormAt(day) {
    var today = dayKeyOf(new Date());
    // A native date input hands back a bare YYYY-MM-DD when it is picked,
    // and whatever was typed when it is typed into. A day in the future is
    // not a day anybody can say how they got through.
    if (!SHOP_ETA_RE.test(day) || isNaN(new Date(day + "T00:00:00").getTime()) ||
        day > today) {
      day = today;
    }
    journalDay = day === today ? null : day;
    loadJournalForm();
    renderJournal();
  }

  // Whether the form is holding anything somebody would mind losing.
  function journalFormHasContent() {
    if (cleanLines(el.journalText.value, MAX_JOURNAL_TEXT)) return true;
    return JOURNAL_WHO.some(function (who) { return journalPicked[who] !== null; });
  }

  // The date field is part of the form, so it does not navigate away from
  // what is in it. An empty form has nothing to lose, so picking a date
  // simply opens that day. A form with something in it is retargeted: the
  // ratings and the text stay put and the save lands on the new day, which
  // is how a date entered wrongly is corrected without typing the entry out
  // again.
  //
  // The strip and the feed are a list of days, not part of the form, so
  // tapping one there still opens that day — a list that showed you
  // yesterday's entry only when the form happened to be empty would be
  // worse than one that discards a half-typed line.
  function retargetFormAt(day) {
    var today = dayKeyOf(new Date());
    if (!SHOP_ETA_RE.test(day) || isNaN(new Date(day + "T00:00:00").getTime()) ||
        day > today) {
      renderJournal();
      return;
    }
    if (!journalFormHasContent()) {
      pointFormAt(day);
      return;
    }
    journalDay = day === today ? null : day;
    renderJournal();
  }

  // ---------- the trend ----------

  // One row per person, oldest on the left, so the strip reads the way a
  // fortnight is remembered. A day nobody rated draws as an outline rather
  // than as a middling score: "we did not say" and "it was ordinary" are
  // different answers and the strip must not conflate them.
  function journalTrendRows(who) {
    var byDay = {};
    journalDays().forEach(function (e) {
      if (byDay[e.day] === undefined && e[who] !== undefined) byDay[e.day] = e[who];
    });
    var today = new Date();
    var out = [];
    for (var i = JOURNAL_TREND_DAYS - 1; i >= 0; i--) {
      var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      var key = dayKeyOf(d);
      out.push({ date: d, day: key, score: byDay[key] === undefined ? null : byDay[key] });
    }
    return out;
  }

  // Counted over the window asked for, and only over the days that carry an
  // answer — an unrated day is not a good one and not a hard one either.
  function journalTally(who, days) {
    var today = new Date();
    var from = dayKeyOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1));
    var good = 0, hard = 0, rated = 0;
    var seen = {};
    journalDays().forEach(function (e) {
      if (e.day < from || e[who] === undefined || seen[e.day]) return;
      seen[e.day] = true;
      rated++;
      if (e[who] >= JOURNAL_GOOD) good++;
      else if (e[who] <= JOURNAL_HARD) hard++;
    });
    return { good: good, hard: hard, rated: rated };
  }

  // ---------- writing it down ----------

  function saveJournalDay() {
    var T = JOURNAL_TEXT;
    var day = currentDay();
    var text = cleanLines(el.journalText.value, MAX_JOURNAL_TEXT);
    var scores = {};
    var any = false;
    JOURNAL_WHO.forEach(function (who) {
      var picked = journalPicked[who];
      if (picked !== null) { scores[who] = picked; any = true; }
    });
    var onDay = entryForDay(day);
    // The record this form was loaded from, if it was loaded from one. When
    // the date has since been changed it is not the one sitting on the day
    // being saved to, and that is a move.
    var source = journalFrom && journalFrom !== day ? entryForDay(journalFrom) : null;
    var moving = !!source;
    var existing = source || onDay;

    if (!any && !text) {
      // Clearing everything out of a day that had something in it is a
      // deletion, not a refusal — otherwise there would be no way to undo
      // having written it.
      if (existing) { deleteJournalEntry(existing.id); return; }
      showToast(T.nothing);
      return;
    }
    // Moving onto a day that already has its own entry would put two on one
    // day, or silently overwrite one nobody was looking at. Neither is worth
    // guessing at, so it says so and leaves both alone.
    if (moving && onDay) {
      showToast(T.clash(journalWhen(day)));
      return;
    }

    var entry = existing || { id: uuid(), kind: "day", day: day, at: new Date().toISOString() };
    // Same record, new date: the id survives, so the other phone sees the
    // entry it already has on a different day rather than a deletion and an
    // arrival it has to work out are the same thing.
    entry.day = day;
    JOURNAL_WHO.forEach(function (who) { delete entry[who]; });
    JOURNAL_WHO.forEach(function (who) {
      if (scores[who] !== undefined) entry[who] = scores[who];
    });
    if (text) entry.text = text; else delete entry.text;
    touch(entry);
    if (!existing) journal.push(entry);
    if (!saveJournal(journal)) return;
    journalDay = null;
    loadJournalForm();
    renderJournal();
    showToast(moving ? T.moved(journalWhen(day)) : existing ? T.updated : T.saved);
  }

  function saveJournalNote() {
    var T = JOURNAL_TEXT;
    var title = cleanText(el.journalNoteTitle.value, MAX_JOURNAL_TITLE);
    var text = cleanLines(el.journalNoteText.value, MAX_JOURNAL_TEXT);
    if (!title || !text) { showToast(T.noteNothing); return; }
    var existing = editingNoteId
      ? journal.filter(function (e) { return e.id === editingNoteId; })[0] : null;
    var entry = existing || { id: uuid(), kind: "note", at: new Date().toISOString() };
    entry.title = title;
    entry.text = text;
    touch(entry);
    if (!existing) journal.push(entry);
    if (!saveJournal(journal)) return;
    closeNoteForm();
    renderJournal();
    showToast(T.noteSaved);
  }

  function deleteJournalEntry(id) {
    var T = JOURNAL_TEXT;
    var target = journal.filter(function (e) { return e.id === id; })[0];
    if (!target) return;
    var carried = { kind: target.kind, day: target.day, title: target.title, text: target.text,
      baby: target.baby, mum: target.mum, dad: target.dad };
    var note = target.kind === "note";
    delete target.kind;
    delete target.day;
    delete target.title;
    delete target.text;
    JOURNAL_WHO.forEach(function (who) { delete target[who]; });
    target.deleted = true;
    touch(target);
    if (!saveJournal(journal)) return;
    if (journalDay && carried.day === journalDay) journalDay = null;
    loadJournalForm();
    renderJournal();
    showToast(note ? T.noteRemoved : T.removed, function () {
      delete target.deleted;
      Object.keys(carried).forEach(function (key) {
        if (carried[key] !== undefined) target[key] = carried[key];
      });
      touch(target);
      if (!saveJournal(journal)) return;
      loadJournalForm();
      renderJournal();
    });
  }

  function pruneJournalTombstones() {
    var before = journal.length;
    journal = journal.filter(function (e) { return !tombstoneExpired(e); });
    return before - journal.length;
  }

  function mergeJournal(remoteList) {
    var byId = {};
    journal.forEach(function (e) { byId[e.id] = e; });
    var changed = 0;
    (remoteList || []).forEach(function (raw) {
      var entry = normaliseJournalEntry(raw);
      if (!entry || !entry.id) return;
      if (tombstoneExpired(entry)) return;
      var existing = byId[entry.id];
      if (!existing) {
        journal.push(entry);
        byId[entry.id] = entry;
        changed++;
      } else if (entry.updatedAt > updatedAtOf(existing)) {
        journal[journal.indexOf(existing)] = entry;
        byId[entry.id] = entry;
        changed++;
      }
    });
    return changed;
  }

  function remoteMissesOurJournal(remoteList) {
    var remoteById = {};
    (remoteList || []).forEach(function (e) {
      if (e && e.id) remoteById[e.id] = e;
    });
    return journal.some(function (e) {
      var mirror = remoteById[e.id];
      return !mirror || updatedAtOf(e) > (mirror.updatedAt || "");
    });
  }

  // ---------- the diary, drawn ----------

  // The three rows have ids of their own in the markup rather than being
  // found by a data attribute, so a typo is a missing element at startup
  // and not a row that silently never responds to a tap.
  function whoCap(who) { return who.charAt(0).toUpperCase() + who.slice(1); }
  function journalRowId(who) { return "journalRow" + whoCap(who); }
  function journalLabelId(who) { return "journalLabel" + whoCap(who); }

  // What the three rows of faces currently say. Kept out of the DOM because
  // a rating can be cleared, and "nothing chosen" has no element to hold it.
  var journalPicked = { baby: null, mum: null, dad: null };

  function buildJournalFaces() {
    JOURNAL_WHO.forEach(function (who) {
      var row = el[journalRowId(who)];
      JOURNAL_FACES.forEach(function (face, i) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "jr-face";
        btn.textContent = face;
        btn.addEventListener("click", function () {
          // Tapping the face already chosen clears it, which is the only
          // way back to "we did not say" once something has been tapped.
          journalPicked[who] = journalPicked[who] === i + 1 ? null : i + 1;
          markJournalFaces();
        });
        row.appendChild(btn);
      });
    });
    JOURNAL_TALLY_WINDOWS.forEach(function (days) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ho-chip";
      btn.addEventListener("click", function () {
        journalWindow = days;
        renderJournal();
      });
      el.journalWindows.appendChild(btn);
    });
  }

  function markJournalFaces() {
    var T = JOURNAL_TEXT;
    JOURNAL_WHO.forEach(function (who) {
      el[journalLabelId(who)].textContent = T.whoLabel[who];
      Array.prototype.forEach.call(el[journalRowId(who)].children, function (btn, i) {
        var on = journalPicked[who] === i + 1;
        btn.classList.toggle("on", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.setAttribute("aria-label", T.whoLabel[who] + ": " +
          (on ? T.clearRating : T.faceLabel[i]));
      });
    });
    Array.prototype.forEach.call(el.journalWindows.children, function (btn, i) {
      var on = JOURNAL_TALLY_WINDOWS[i] === journalWindow;
      btn.textContent = T.tallyChip(JOURNAL_TALLY_WINDOWS[i]);
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  // Fills the form from whatever is stored for the day it is pointed at, so
  // opening the screen twice in an evening shows what was written the first
  // time rather than an empty box over the top of it.
  function loadJournalForm() {
    var entry = entryForDay(currentDay());
    journalFrom = entry ? entry.day : null;
    JOURNAL_WHO.forEach(function (who) {
      journalPicked[who] = entry && entry[who] !== undefined ? entry[who] : null;
    });
    el.journalText.value = entry && entry.text ? entry.text : "";
    markJournalFaces();
  }

  function journalWhen(day) {
    var parts = String(day).split("-");
    return formatDateShort(new Date(+parts[0], +parts[1] - 1, +parts[2]));
  }

  function renderJournalForm() {
    var T = JOURNAL_TEXT;
    var day = currentDay();
    var today = dayKeyOf(new Date());
    var moving = journalFrom && journalFrom !== day;
    el.journalTodayTitle.textContent = moving
      ? T.moving(journalWhen(journalFrom), journalWhen(day))
      : day === today ? T.todayTitle : T.editing(journalWhen(day));
    el.journalDateLabel.textContent = T.dayLabel;
    el.journalDate.value = day;
    // Nothing later than today is offerable, and the check in pointFormAt
    // still refuses one — a date input's max is a hint to the picker, not a
    // guarantee about what arrives.
    el.journalDate.max = today;
    el.journalTextLabel.textContent = T.textLabel;
    el.journalTextHint.textContent = T.textHint;
    el.journalSave.textContent = T.save(day === today ? T.today : journalWhen(day));
    // Also while a move is staged onto today: the day is today, but there is
    // still something to back out of.
    el.journalCancel.hidden = day === today && !moving;
    el.journalCancel.textContent = T.cancel;
  }

  function renderJournalTrend() {
    var T = JOURNAL_TEXT;
    el.journalTrendTitle.textContent = T.trendTitle;
    el.journalTallyLabel.textContent = T.tallyLabel;
    el.journalTrend.innerHTML = "";
    var anyRated = false;
    JOURNAL_WHO.forEach(function (who) {
      var rows = journalTrendRows(who);
      var line = document.createElement("div");
      line.className = "jr-trend-row";
      var label = document.createElement("span");
      label.className = "jr-trend-label";
      label.textContent = T.whoLabel[who];
      var strip = document.createElement("div");
      strip.className = "jr-strip";
      rows.forEach(function (row) {
        // A button, not a swatch: the commonest thing anybody wants from
        // this strip is to fill in the gap they can see in it. Each cell is
        // narrower than a fingertip and there is no way around that with a
        // fortnight across a phone — so the date field below is the reliable
        // way in, and a mistap here lands on the day next door, which the
        // heading then names and one more tap corrects.
        var cell = document.createElement("button");
        cell.type = "button";
        cell.className = "jr-cell" + (row.score === null ? " jr-cell-none" : " jr-s" + row.score);
        cell.title = journalWhen(row.day) +
          (row.score === null ? "" : " · " + JOURNAL_FACES[row.score - 1] +
            " " + T.faceLabel[row.score - 1]);
        cell.setAttribute("aria-label", T.pickDay(journalWhen(row.day)) +
          (row.score === null ? "" : " — " + T.faceLabel[row.score - 1]));
        cell.addEventListener("click", function () { pointFormAt(row.day); });
        if (row.score !== null) anyRated = true;
        strip.appendChild(cell);
      });

      // The count sits on the end of the strip rather than under it: a
      // sentence below each row pushed the next person's label away from
      // their own strip, and three rows meant to be read against each other
      // stopped looking like three rows.
      var tally = journalTally(who, journalWindow);
      var badge = document.createElement("span");
      badge.className = "jr-tally";
      badge.textContent = T.tallyBadge(tally.good, tally.hard);
      badge.title = T.tallyLong(T.whoLabel[who], tally.good, tally.hard, journalWindow);

      line.appendChild(label);
      line.appendChild(strip);
      line.appendChild(badge);
      line.setAttribute("aria-label",
        T.tallyLong(T.whoLabel[who], tally.good, tally.hard, journalWindow));
      el.journalTrend.appendChild(line);
    });
    el.journalTrendEmpty.hidden = anyRated;
    el.journalTrendEmpty.textContent = T.trendEmpty;
  }

  function journalDayRow(entry) {
    var T = JOURNAL_TEXT;
    var row = document.createElement("div");
    row.className = "jr-entry";

    var body = document.createElement("button");
    body.type = "button";
    body.className = "jr-entry-body";
    body.setAttribute("aria-label", T.edit + " — " + journalWhen(entry.day));

    var head = document.createElement("div");
    head.className = "jr-entry-head";
    var when = document.createElement("span");
    when.className = "jr-entry-when";
    when.textContent = journalWhen(entry.day);
    head.appendChild(when);
    JOURNAL_WHO.forEach(function (who) {
      if (entry[who] === undefined) return;
      var face = document.createElement("span");
      face.className = "jr-entry-face";
      face.textContent = JOURNAL_FACES[entry[who] - 1];
      face.title = T.whoLabel[who] + ": " + T.faceLabel[entry[who] - 1];
      head.appendChild(face);
    });
    body.appendChild(head);

    if (entry.text) {
      var said = document.createElement("div");
      said.className = "jr-entry-text";
      said.textContent = entry.text;
      body.appendChild(said);
    }
    body.addEventListener("click", function () {
      pointFormAt(entry.day);
      el.journalText.focus();
      window.scrollTo(0, 0);
    });

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "jr-del";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", T.deleteOne);
    remove.addEventListener("click", function () { deleteJournalEntry(entry.id); });

    row.appendChild(body);
    row.appendChild(remove);
    return row;
  }

  function journalNoteRow(entry) {
    var T = JOURNAL_TEXT;
    var row = document.createElement("div");
    row.className = "jr-entry jr-note";

    var body = document.createElement("button");
    body.type = "button";
    body.className = "jr-entry-body";
    body.setAttribute("aria-label", T.edit + " — " + entry.title);
    var title = document.createElement("div");
    title.className = "jr-note-title";
    title.textContent = entry.title;
    var said = document.createElement("div");
    said.className = "jr-entry-text";
    said.textContent = entry.text;
    body.appendChild(title);
    body.appendChild(said);
    body.addEventListener("click", function () { openNoteForm(entry.id); });

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "jr-del";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", T.deleteOne);
    remove.addEventListener("click", function () { deleteJournalEntry(entry.id); });

    row.appendChild(body);
    row.appendChild(remove);
    return row;
  }

  function openNoteForm(id) {
    var entry = id ? journal.filter(function (e) { return e.id === id; })[0] : null;
    editingNoteId = entry ? entry.id : null;
    noteFormOpen = true;
    el.journalNoteTitle.value = entry ? entry.title : "";
    el.journalNoteText.value = entry ? entry.text : "";
    renderJournal();
    el.journalNoteTitle.focus();
  }

  function closeNoteForm() {
    editingNoteId = null;
    noteFormOpen = false;
    el.journalNoteTitle.value = "";
    el.journalNoteText.value = "";
  }

  function renderJournalFeed() {
    var T = JOURNAL_TEXT;
    var days = journalDays();
    el.journalFeedTitle.hidden = !days.length;
    el.journalFeedTitle.textContent = T.feedTitle;
    el.journalFeedOrder.textContent = T.faceOrder;
    el.journalFeedOrder.hidden = !days.length;
    el.journalFeedEmpty.hidden = days.length > 0;
    el.journalFeedEmpty.textContent = T.feedEmpty;
    el.journalFeed.innerHTML = "";
    days.slice(0, JOURNAL_FEED_ROWS).forEach(function (entry) {
      el.journalFeed.appendChild(journalDayRow(entry));
    });
  }

  function renderJournalNotes() {
    var T = JOURNAL_TEXT;
    var notes = journalNotes();
    el.journalNotesTitle.textContent = T.notesTitle;
    el.journalNotesHint.textContent = T.notesHint;
    el.journalNoteAdd.textContent = T.noteAdd;
    el.journalNoteAdd.hidden = noteFormOpen;
    el.journalNoteForm.hidden = !noteFormOpen;
    el.journalNoteTitleLabel.textContent = T.noteTitleLabel;
    el.journalNoteTextLabel.textContent = T.noteTextLabel;
    el.journalNoteSave.textContent = T.noteSave;
    el.journalNoteCancel.textContent = T.cancel;
    el.journalNotesEmpty.hidden = notes.length > 0 || noteFormOpen;
    el.journalNotesEmpty.textContent = T.noteEmpty;
    el.journalNotes.innerHTML = "";
    notes.forEach(function (entry) {
      el.journalNotes.appendChild(journalNoteRow(entry));
    });
  }

  function applyJournalChrome() {
    var T = JOURNAL_TEXT;
    el.journalTitle.textContent = T.screenTitle;
    el.journalBack.setAttribute("aria-label", T.back);
    el.journalOpenBtn.setAttribute("aria-label", T.screenTitle);
  }

  function renderJournal() {
    if (el.screenJournal.hidden) return;
    applyJournalChrome();
    var T = JOURNAL_TEXT;
    el.journalPrivacy.textContent = T.privacy;
    markJournalFaces();
    renderJournalForm();
    renderJournalTrend();
    renderJournalFeed();
    renderJournalNotes();
  }

  buildJournalFaces();
  applyJournalChrome();

  el.journalOpenBtn.addEventListener("click", function () {
    showScreen("journal");
    journalDay = null;
    closeNoteForm();
    loadJournalForm();
    renderJournal();
    dnDay = null;
    renderDiaryNotes();
  });

  // ---------- diary notes ----------
  //
  // Short notes through the day — how she woke, how settling went, what she
  // ate — signed by whoever is holding the phone. Each note is its own
  // Markdown file in the private repository, under journal/notes/, so two
  // phones never write the same file and nothing here can collide with the
  // log. The family's diary chat reads them there and folds them into one
  // page per day; this screen only adds, shows and corrects them.
  //
  // A note belongs to a baby-day, which runs from one morning wake to the
  // next: the first wake between 05:00 and 11:00 that ends a sleep begun at
  // night, or 06:00 when none was logged. A note at 02:00 is part of the
  // night before, not of a new day.

  var DNOTES_ROOT = "journal";
  var DNOTES_DIR = DNOTES_ROOT + "/notes";
  var DNOTE_NAME_RE = /^(\d{8}T\d{6}Z)__([a-z0-9-]+)__([A-Za-z0-9_-]+)\.md$/;
  var DNOTE_MAX = 4000;
  var DNOTE_AUTHOR_MAX = 30;
  // How far back a phone fetches the other phones' notes. Older ones stay
  // in the repository and in the day pages; a phone joining late does not
  // download months of them one file at a time.
  var DNOTE_FETCH_DAYS = 14;

  function loadAuthor() {
    try { return cleanText(localStorage.getItem(AUTHOR_KEY) || "", DNOTE_AUTHOR_MAX); } catch (e) { return ""; }
  }

  function saveAuthor(value) {
    var name = cleanText(value, DNOTE_AUTHOR_MAX);
    try {
      if (name) localStorage.setItem(AUTHOR_KEY, name);
      else localStorage.removeItem(AUTHOR_KEY);
    } catch (e) { /* the field still shows what was typed */ }
    return name;
  }

  // Only a web address, and only https: the button opens it as it is.
  function loadCalendarUrl() {
    try {
      var url = String(localStorage.getItem(CALENDAR_KEY) || "");
      return /^https:\/\/\S+$/i.test(url) ? url : "";
    } catch (e) { return ""; }
  }

  function saveCalendarUrl(value) {
    var url = cleanText(value, 500);
    if (url && !/^https:\/\/\S+$/i.test(url)) {
      showError("The calendar link has to start with https://");
      return false;
    }
    try {
      if (url) localStorage.setItem(CALENDAR_KEY, url);
      else localStorage.removeItem(CALENDAR_KEY);
      hideError();
      return true;
    } catch (e) {
      showError("Couldn't save the calendar link");
      return false;
    }
  }

  function validIso(value) {
    var d = new Date(String(value || ""));
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  function normaliseDiaryNote(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").replace(/[^A-Za-z0-9_-]/g, "");
    var at = validIso(raw.at);
    if (!id || !at) return null;
    var note = {
      id: id,
      author: cleanText(raw.author, DNOTE_AUTHOR_MAX),
      at: at,
      updated: validIso(raw.updated) || at,
      text: cleanLines(raw.text, DNOTE_MAX)
    };
    if (raw.deleted) note.deleted = true;
    if (raw.pending) note.pending = true;
    if (raw.own) note.own = true;
    if (typeof raw.path === "string" && raw.path.indexOf(DNOTES_DIR + "/") === 0) note.path = raw.path;
    if (typeof raw.sha === "string" && raw.sha) note.sha = raw.sha;
    return note;
  }

  function loadDiaryNotes() {
    try {
      var list = JSON.parse(localStorage.getItem(DNOTES_KEY) || "[]");
      return Array.isArray(list) ? list.map(normaliseDiaryNote).filter(Boolean) : [];
    } catch (e) { return []; }
  }

  function saveDiaryNotes() {
    try { localStorage.setItem(DNOTES_KEY, JSON.stringify(dnotes)); } catch (e) {
      showError("Couldn't save the note on this phone");
    }
  }

  var dnotes = loadDiaryNotes();
  var dnDay = null;        // the baby-day on screen, as a local-midnight Date; null means the current one
  var dnEditing = null;    // id of the note in the box, when it is being corrected
  var dnSeenSha = null;    // the journal folder's sha when its notes were last read

  // Cyrillic spelled out in Latin letters, for the file name only; the name
  // itself is read back from inside the file.
  var DNOTE_TRANSLIT = { "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh",
    "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r",
    "с": "s", "т": "t", "у": "u", "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya" };

  function authorSlug(name) {
    var out = String(name || "").toLowerCase().split("").map(function (c) {
      return Object.prototype.hasOwnProperty.call(DNOTE_TRANSLIT, c) ? DNOTE_TRANSLIT[c] : c;
    }).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
    return out || "anon";
  }

  function noteStamp(iso) {
    return iso.replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "");
  }

  function diaryNotePath(note) {
    return DNOTES_DIR + "/" + note.at.slice(0, 4) + "/" + note.at.slice(5, 7) + "/" +
      noteStamp(note.at) + "__" + authorSlug(note.author) + "__" + note.id + ".md";
  }

  function diaryNoteFile(note) {
    var line = function (v) { return String(v || "").replace(/[\r\n]+/g, " "); };
    return "---\n" +
      "id: " + note.id + "\n" +
      "author: " + line(note.author) + "\n" +
      "at: " + note.at.replace(/\.\d+Z$/, "Z") + "\n" +
      "updated: " + note.updated.replace(/\.\d+Z$/, "Z") + "\n" +
      "source: app\n" +
      "---\n" + note.text + "\n";
  }

  // The front matter written above, or by the diary chat in the same shape.
  function parseDiaryNoteFile(text) {
    var m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(String(text || ""));
    if (!m) return null;
    var head = {};
    m[1].split(/\r?\n/).forEach(function (row) {
      var i = row.indexOf(":");
      if (i > 0) head[row.slice(0, i).trim()] = row.slice(i + 1).trim();
    });
    return normaliseDiaryNote({ id: head.id, author: head.author, at: head.at,
      updated: head.updated, text: m[2].replace(/\s+$/, "") });
  }

  // ----- baby-days -----

  function morningWakeOn(dayStart, sessions) {
    var from = new Date(dayStart); from.setHours(5, 0, 0, 0);
    var to = new Date(dayStart); to.setHours(11, 0, 0, 0);
    var best = null;
    sessions.forEach(function (s) {
      if (s.endMs === null || s.endMs < +from || s.endMs >= +to) return;
      var began = new Date(s.startMs);
      if (!isNightClock(began.getHours() * 60 + began.getMinutes())) return;
      if (best === null || s.endMs < best) best = s.endMs;
    });
    if (best === null) {
      var six = new Date(dayStart); six.setHours(6, 0, 0, 0);
      best = +six;
    }
    return best;
  }

  // The local-midnight Date of the baby-day a moment belongs to.
  function babyDayOf(ms, sessions) {
    var day = new Date(ms); day.setHours(0, 0, 0, 0);
    if (ms < morningWakeOn(day, sessions)) day.setDate(day.getDate() - 1);
    return day;
  }

  // ----- adding, correcting, deleting -----

  function liveDiaryNotes() {
    return dnotes.filter(function (n) { return !n.deleted; });
  }

  function isMyNote(note) {
    var me = loadAuthor().toLowerCase();
    return !!note.own || (!!me && note.author.toLowerCase() === me);
  }

  function saveDiaryNoteFromBox() {
    var text = cleanLines(el.dnText.value, DNOTE_MAX);
    if (!text) {
      showToast("Nothing to save yet — say or type a line.");
      return;
    }
    var now = new Date().toISOString();
    if (dnEditing) {
      var note = dnotes.filter(function (n) { return n.id === dnEditing; })[0];
      if (note) {
        note.text = text;
        note.updated = now;
        note.pending = true;
      }
      showToast("Note updated");
    } else {
      dnotes.push({ id: uuid(), author: loadAuthor(), at: now, updated: now, text: text,
        pending: true, own: true });
      showToast("Note added");
    }
    dnEditing = null;
    el.dnText.value = "";
    dnDay = null;
    saveDiaryNotes();
    renderDiaryNotes();
    scheduleSync();
  }

  function editDiaryNote(id) {
    var note = dnotes.filter(function (n) { return n.id === id; })[0];
    if (!note) return;
    dnEditing = id;
    el.dnText.value = note.text;
    renderDiaryNotes();
    el.dnText.focus();
  }

  function deleteDiaryNote(id) {
    var note = dnotes.filter(function (n) { return n.id === id; })[0];
    if (!note) return;
    var wasPending = !!note.pending;
    note.deleted = true;
    note.pending = true;
    if (dnEditing === id) {
      dnEditing = null;
      el.dnText.value = "";
    }
    saveDiaryNotes();
    renderDiaryNotes();
    scheduleSync();
    showToast("Note deleted", function () {
      if (!note.deleted) return;
      delete note.deleted;
      if (!wasPending && note.sha) delete note.pending;
      saveDiaryNotes();
      renderDiaryNotes();
    });
  }

  // ----- the panel -----

  function renderDiaryNotes() {
    var sessions = analyzeSleep().sessions.slice();
    var current = babyDayOf(Date.now(), sessions);
    var day = dnDay && +dnDay < +current ? dnDay : current;
    var key = dayKeyOf(day);
    var wakeAt = morningWakeOn(day, sessions);
    var isCurrent = +day === +current;
    el.dnDay.textContent = (isCurrent ? "Today" : formatDateShort(day)) +
      " · from " + formatClockTime(new Date(wakeAt));
    el.dnNext.disabled = isCurrent;

    var shown = liveDiaryNotes().filter(function (n) {
      return dayKeyOf(babyDayOf(+new Date(n.at), sessions)) === key;
    }).sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    el.dnList.innerHTML = "";
    if (!shown.length) {
      var empty = document.createElement("p");
      empty.className = "data-hint dn-empty";
      empty.textContent = isCurrent ? "No notes yet today." : "No notes that day.";
      el.dnList.appendChild(empty);
    }
    shown.forEach(function (n) {
      var row = document.createElement("div");
      row.className = "dn-item" + (dnEditing === n.id ? " editing" : "");
      var meta = document.createElement("div");
      meta.className = "dn-meta";
      meta.textContent = formatClockTime(new Date(n.at)) + " · " + (n.author || "—") +
        (n.pending && syncConfig ? " · not sent yet" : "");
      var body = document.createElement("div");
      body.className = "dn-text";
      body.textContent = n.text;
      row.appendChild(meta);
      row.appendChild(body);
      if (isMyNote(n)) {
        var actions = document.createElement("div");
        actions.className = "dn-actions";
        var edit = document.createElement("button");
        edit.className = "dn-act";
        edit.textContent = "Edit";
        edit.addEventListener("click", function () { editDiaryNote(n.id); });
        var del = document.createElement("button");
        del.className = "dn-act";
        del.textContent = "Delete";
        del.addEventListener("click", function () { deleteDiaryNote(n.id); });
        actions.appendChild(edit);
        actions.appendChild(del);
        row.appendChild(actions);
      }
      el.dnList.appendChild(row);
    });

    el.dnSave.textContent = dnEditing ? "Save the change" : "Add note";
    el.dnCancel.hidden = !dnEditing;
    var me = loadAuthor();
    el.dnWho.textContent = me ? "Signed as " + me + " — set under Settings → This phone."
      : "Put your name under Settings → This phone, so the notes say who wrote them.";
    el.dnSync.hidden = !!syncConfig;
    el.dnSync.textContent = "Sync isn't connected, so these notes stay on this phone. " +
      "Connected, each one goes to your repository for the other phone and the diary chat.";
    var cal = loadCalendarUrl();
    el.calendarOpen.hidden = !cal;
    if (cal) el.calendarOpen.href = cal;
    else el.calendarOpen.removeAttribute("href");
  }

  function diaryNotesOnScreen() {
    return !el.dnList.closest(".screen").hidden;
  }

  el.dnSave.addEventListener("click", saveDiaryNoteFromBox);
  el.dnCancel.addEventListener("click", function () {
    dnEditing = null;
    el.dnText.value = "";
    renderDiaryNotes();
  });
  el.dnPrev.addEventListener("click", function () {
    var sessions = analyzeSleep().sessions;
    var base = dnDay || babyDayOf(Date.now(), sessions);
    dnDay = new Date(base); dnDay.setDate(dnDay.getDate() - 1);
    renderDiaryNotes();
  });
  el.dnNext.addEventListener("click", function () {
    if (!dnDay) return;
    dnDay = new Date(dnDay); dnDay.setDate(dnDay.getDate() + 1);
    renderDiaryNotes();
  });

  el.authorName.value = loadAuthor();
  el.authorName.addEventListener("change", function () {
    el.authorName.value = saveAuthor(el.authorName.value);
  });
  el.calendarUrl.value = loadCalendarUrl();
  el.calendarUrl.addEventListener("change", function () {
    if (saveCalendarUrl(el.calendarUrl.value)) el.calendarUrl.value = loadCalendarUrl();
  });

  // ----- going up and coming down -----

  function getRemoteFile(config, path) {
    return githubRequest(githubUrl(config.repo, path) + "?ref=HEAD&t=" + Date.now(), {
      headers: githubHeaders(config.token),
      cache: "no-store"
    }).then(function (reply) {
      if (reply.status === 404) return null;
      if (!reply.ok) throw { http: reply.status };
      var body = reply.body || {};
      return { sha: body.sha || null, text: body.content ? base64ToText(body.content) : "" };
    });
  }

  function dropDiaryNote(note) {
    dnotes = dnotes.filter(function (n) { return n !== note; });
  }

  // One note: written, rewritten or removed. A conflict means the file moved
  // under us — read its sha again and try once more; this phone's own note
  // is this phone's to say.
  function pushDiaryNote(config, note, retry) {
    if (note.deleted) {
      if (!note.path || !note.sha) {
        dropDiaryNote(note);
        return Promise.resolve(true);
      }
      return githubRequest(githubUrl(config.repo, note.path), {
        method: "DELETE",
        headers: githubHeaders(config.token),
        body: JSON.stringify({ message: "Journal: note removed (" + authorSlug(note.author) + ")", sha: note.sha })
      }).then(function (reply) {
        if (reply.ok || reply.status === 404) {
          dropDiaryNote(note);
          return true;
        }
        if ((reply.status === 409 || reply.status === 422) && retry) {
          return getRemoteFile(config, note.path).then(function (got) {
            if (!got) { dropDiaryNote(note); return true; }
            note.sha = got.sha;
            return pushDiaryNote(config, note, false);
          });
        }
        throw { http: reply.status };
      });
    }
    var path = note.path || diaryNotePath(note);
    var payload = { message: "Journal: note by " + authorSlug(note.author),
      content: textToBase64(diaryNoteFile(note)) };
    if (note.sha) payload.sha = note.sha;
    return githubRequest(githubUrl(config.repo, path), {
      method: "PUT",
      headers: githubHeaders(config.token),
      body: JSON.stringify(payload)
    }).then(function (reply) {
      if (reply.ok) {
        note.path = path;
        note.sha = (reply.body && reply.body.content && reply.body.content.sha) || note.sha || null;
        delete note.pending;
        return true;
      }
      if ((reply.status === 409 || reply.status === 422) && retry) {
        return getRemoteFile(config, path).then(function (got) {
          note.path = path;
          if (got) note.sha = got.sha;
          else delete note.sha;
          return pushDiaryNote(config, note, false);
        });
      }
      throw { http: reply.status };
    });
  }

  // The month folders that can hold a note from the last DNOTE_FETCH_DAYS.
  function diaryNoteMonths(now) {
    var months = {};
    for (var d = 0; d <= DNOTE_FETCH_DAYS; d += 7) {
      var iso = new Date(now - d * MS_DAY).toISOString();
      months[iso.slice(0, 4) + "/" + iso.slice(5, 7)] = true;
    }
    var iso0 = new Date(now - DNOTE_FETCH_DAYS * MS_DAY).toISOString();
    months[iso0.slice(0, 4) + "/" + iso0.slice(5, 7)] = true;
    return Object.keys(months).sort();
  }

  // Reads what the other phones and the diary chat have written lately.
  // Resolves to whether anything here changed.
  function pullDiaryNotes(config) {
    var now = Date.now();
    var since = new Date(now - DNOTE_FETCH_DAYS * MS_DAY).toISOString();
    var months = diaryNoteMonths(now);
    var listed = [];
    return months.reduce(function (chain, month) {
      return chain.then(function () {
        return listRemoteDir(config, DNOTES_DIR + "/" + month).then(function (entries) {
          entries.forEach(function (entry) {
            var m = entry && entry.type === "file" && DNOTE_NAME_RE.exec(entry.name || "");
            if (m && entry.sha) listed.push({ path: DNOTES_DIR + "/" + month + "/" + entry.name,
              sha: entry.sha, id: m[3], stamp: m[1] });
          });
        });
      });
    }, Promise.resolve()).then(function () {
      var changed = false;
      var seen = {};
      listed.forEach(function (f) { seen[f.path] = true; });
      // Gone up there, and not something of ours still waiting to go up.
      dnotes.slice().forEach(function (n) {
        if (!n.path || n.pending) return;
        var month = n.path.slice(DNOTES_DIR.length + 1, DNOTES_DIR.length + 8);
        if (months.indexOf(month) !== -1 && !seen[n.path]) {
          dropDiaryNote(n);
          changed = true;
        }
      });
      var todo = listed.filter(function (f) {
        var mine = dnotes.filter(function (n) { return n.path === f.path || n.id === f.id; })[0];
        if (mine && (mine.pending || mine.sha === f.sha)) return false;
        var at = f.stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6.000Z");
        return !!mine || at >= since;
      });
      return todo.reduce(function (chain, f) {
        return chain.then(function () {
          return getRemoteFile(config, f.path).then(function (got) {
            var parsed = got && parseDiaryNoteFile(got.text);
            if (!parsed) return;
            parsed.path = f.path;
            parsed.sha = got.sha || f.sha;
            var mine = dnotes.filter(function (n) { return n.path === f.path || n.id === parsed.id; })[0];
            if (mine && mine.pending) return;
            if (mine) {
              mine.author = parsed.author;
              mine.at = parsed.at;
              mine.updated = parsed.updated;
              mine.text = parsed.text;
              mine.path = parsed.path;
              mine.sha = parsed.sha;
            } else {
              dnotes.push(parsed);
            }
            changed = true;
          }, function () { /* that one waits for next time */ });
        });
      }, Promise.resolve()).then(function () { return changed; });
    });
  }

  function syncDiaryNotes(config, listing) {
    var pushed = 0;
    var waiting = dnotes.filter(function (n) { return n.pending; });
    return waiting.reduce(function (chain, note) {
      return chain.then(function () {
        return pushDiaryNote(config, note, true).then(function () { pushed++; }, function () {});
      });
    }, Promise.resolve()).then(function () {
      if (pushed) saveDiaryNotes();
      if (!listing) return;
      var sha = listing.journalSha || null;
      // Nothing written up there since we last read it, and nothing of ours
      // just went up: there is nothing new to fetch.
      if (!pushed && dnSeenSha && sha === dnSeenSha) return;
      if (!sha && !dnotes.some(function (n) { return n.path; })) {
        dnSeenSha = null;
        return;
      }
      return pullDiaryNotes(config).then(function (changed) {
        dnSeenSha = pushed ? null : sha;
        if (changed) saveDiaryNotes();
        if ((changed || pushed) && diaryNotesOnScreen()) renderDiaryNotes();
      });
    }).then(function () {
      if (pushed && diaryNotesOnScreen()) renderDiaryNotes();
    });
  }

  el.journalBack.addEventListener("click", showMain);
  el.journalSave.addEventListener("click", saveJournalDay);
  el.journalCancel.addEventListener("click", function () {
    pointFormAt(dayKeyOf(new Date()));
  });
  el.journalDate.addEventListener("change", function () {
    retargetFormAt(el.journalDate.value);
  });
  el.journalNoteAdd.addEventListener("click", function () { openNoteForm(null); });
  el.journalNoteSave.addEventListener("click", saveJournalNote);
  el.journalNoteCancel.addEventListener("click", function () {
    closeNoteForm();
    renderJournal();
  });

  // What the diary contributes to the summary the AI screen builds. Behind
  // its own switch, off until somebody turns it on: everything else in the
  // summary is a count of something that happened, and this is the one part
  // where a person wrote down how they were coping.
  function journalSummaryLines() {
    if (!loadAiPrefs().journal) return [];
    var days = journalDays();
    var notes = journalNotes();
    if (!days.length && !notes.length) return [];
    var out = [];
    var names = { baby: "the baby", mum: "mum", dad: "dad" };
    var tallies = [];
    JOURNAL_WHO.forEach(function (who) {
      var tally = journalTally(who, journalWindow);
      if (!tally.rated) return;
      tallies.push(names[who] + " " + tally.good + " good, " + tally.hard + " hard, out of " +
        tally.rated + " rated");
    });
    if (tallies.length) {
      out.push("How the days have felt, rated by hand from 1 (hardest) to 5 (easiest), " +
        "over the last " + journalWindow + " days — " + tallies.join("; ") + ".");
    }
    var written = days.filter(function (e) { return e.text; }).slice(0, JOURNAL_AI_ENTRIES);
    if (written.length) {
      out.push("");
      out.push("What was written on those days, most recent first:");
      written.forEach(function (entry) {
        var faces = [];
        JOURNAL_WHO.forEach(function (who) {
          if (entry[who] !== undefined) faces.push(names[who] + " " + entry[who] + "/5");
        });
        out.push(entry.day + (faces.length ? " (" + faces.join(", ") + ")" : "") + ": " +
          shorten(entry.text, JOURNAL_AI_CHARS));
      });
    }
    if (notes.length) {
      out.push("");
      out.push("Standing notes the parents keep, which describe how things are set up " +
        "rather than how one day went:");
      notes.slice(0, JOURNAL_AI_NOTES).forEach(function (entry) {
        out.push(entry.title + ": " + shorten(entry.text, JOURNAL_AI_NOTE_CHARS));
      });
    }
    return out;
  }

  // Cut on a word rather than mid-syllable, and say that it was cut — a
  // model handed a sentence that simply stops will finish it itself.
  function shorten(text, limit) {
    var flat = String(text).replace(/\s+/g, " ").trim();
    if (flat.length <= limit) return flat;
    var cut = flat.slice(0, limit);
    var space = cut.lastIndexOf(" ");
    return (space > limit * 0.6 ? cut.slice(0, space) : cut) + "… (cut short)";
  }

  // ---------- the nudge when the wake window is up ----------

  // The one thing this app could never do: say something at a particular
  // minute, on a phone in a pocket. It can now, but only just, and the
  // qualifier is the whole design.
  //
  // A phone suspends a page's timers when the screen goes off — except while
  // that page is playing audio, which is why the white noise survives a
  // locked screen. Measured on a real phone: fifteen minutes of sound with
  // the screen off, and the minute marks came in fifteen times out of
  // fifteen. So the reminder rides on the same thing the sound does. No
  // audio, no timers, no reminder — which is what the silent remote is for,
  // and why logging a wake-up starts it.

  // The same face as the app icon, inline, because a notification asking a
  // phone to fetch a picture would be this app's first request of any kind.
  var NOTIFY_ICON = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<rect width="100" height="100" rx="20" fill="#0b0c10"/>' +
    '<text x="50" y="68" font-size="60" text-anchor="middle">\uD83D\uDC76</text></svg>');
  var REMIND_KEY = "baby-tracker-remind";
  var REMIND_LEADS = [0, 5, 10, 15];
  var REMIND_DEFAULTS = { on: false, lead: 5, done: 0 };
  // Past this, the moment has gone. Opening the app at teatime should not
  // fire a notification about a nap that was due at eleven.
  var REMIND_STALE_MS = 30 * 60 * 1000;

  function loadRemind() {
    try {
      var parsed = JSON.parse(localStorage.getItem(REMIND_KEY) || "null");
      if (!parsed || typeof parsed !== "object") return copyRemind(REMIND_DEFAULTS);
      return {
        on: parsed.on === true,
        lead: REMIND_LEADS.indexOf(parsed.lead) !== -1 ? parsed.lead : REMIND_DEFAULTS.lead,
        done: typeof parsed.done === "number" ? parsed.done : 0
      };
    } catch (e) {
      return copyRemind(REMIND_DEFAULTS);
    }
  }

  function copyRemind(prefs) {
    return { on: prefs.on, lead: prefs.lead, done: prefs.done };
  }

  function saveRemind() {
    try {
      localStorage.setItem(REMIND_KEY, JSON.stringify(copyRemind(remind)));
    } catch (e) {
      showError("Couldn't save that setting");
    }
  }

  var remind = loadRemind();

  // On an iPhone a web page may only show notifications once it has been
  // added to the Home Screen. Opened as a tab in Safari, the whole API is
  // missing — so the absence of it is the test, and the Home Screen is the
  // answer to give.
  function remindCanNotify() {
    return !!(window.Notification && navigator.serviceWorker);
  }

  function remindAllowed() {
    try {
      return remindCanNotify() && Notification.permission === "granted";
    } catch (e) {
      return false;
    }
  }

  function askToNotify(undo) {
    if (!remindCanNotify()) {
      showError(isStandalone()
        ? "This browser cannot show notifications."
        : "Add the app to your Home Screen first — a tab in Safari cannot show notifications.");
      return false;
    }
    try {
      var asked = Notification.requestPermission();
      if (asked && asked.then) {
        asked.then(function (answer) {
          if (answer !== "granted") {
            if (undo) {
              undo();
            } else {
              remind.on = false;
              saveRemind();
            }
            showError("Notifications are not allowed. You can turn them on in iOS Settings.");
          }
          renderRemind();
        });
      }
    } catch (e) {
      return false;
    }
    return true;
  }

  // Everything that has to be true for the nudge to arrive, said in the order
  // it would go wrong, so the screen never claims it is ready when it is not.
  function remindState() {
    if (!remind.on) return { ready: false, line: "" };
    if (!remindCanNotify()) {
      return { ready: false, line: isStandalone()
        ? "This browser cannot show notifications."
        : "Add the app to your Home Screen — a tab in Safari cannot show notifications." };
    }
    if (!remindAllowed()) {
      return { ready: false, line: "Notifications are not allowed yet. Turn them on for this app in iOS Settings." };
    }
    if (!routine.on) {
      return { ready: false, line: "Turn on Follow this routine above — the time to nudge you is worked out from it." };
    }
    if (!noiseOn) {
      return { ready: false, canStart: true,
        line: "Waiting. The app can only keep time while it is playing something. " +
          "Turn on Standby to be nudged with the screen off \u2014 it plays nothing you can hear, " +
          "and logging never turns it on by itself." };
    }
    var status = routineStatus(new Date());
    if (status.sleeping) return { ready: true, line: "Ready. Nothing to count while she is down." };
    if (!status.dueAt) return { ready: true, line: "Ready, but this routine has no sleep to count towards." };
    var at = new Date(remindDueAt(status) - remind.lead * 60000);
    return { ready: true, line: "Ready — you will be nudged at " + formatClockTime(at) + "." };
  }

  // When the nudge is actually for.
  //
  // Within half an hour either way the screen quotes the routine's own hour
  // rather than the stretch awake, so that a household hears the same times
  // every day. That is right for a line somebody reads: a quarter of an hour
  // is not a difference a baby notices, and it is not worth teaching people
  // an hour that moves.
  //
  // It is wrong for a nudge, and wrong in one direction only. Rounding the
  // hour down can fire the thing while the baby has been up barely half her
  // window — a phone announcing a nap to somebody watching a baby who is
  // plainly not ready, which is how an alert stops being believed. Rounding
  // it up cannot do harm of that kind: that is the routine pulling a day
  // that woke early back onto its hours, which is what a routine is for. So
  // the nudge takes the later of the two, and never arrives before the
  // window it is named after is up.
  function remindDueAt(status) {
    var at = +status.dueAt;
    return status.windowUpAt && +status.windowUpAt > at ? +status.windowUpAt : at;
  }

  // Checked wherever the screen is redrawn, which is every half minute while
  // anything is playing. No timer of its own: one more thing to arm and
  // cancel, for a check that costs nothing.
  function checkRemind() {
    if (!remind.on || !remindAllowed() || !routine.on) return;
    var now = new Date();
    var status = routineStatus(now);
    if (status.sleeping || !status.dueAt) return;
    var fireAt = remindDueAt(status) - remind.lead * 60000;
    if (+now < fireAt) return;
    // Never backwards. Once the routine's own hour goes by, the app stops
    // holding the day to it and measures from the stretch awake instead,
    // which moves this minute earlier than the one already nudged for — and
    // a second notification about the same nap, five minutes after the
    // first, is the app arguing with itself on somebody's lock screen.
    if (remind.done >= fireAt) return;
    remind.done = fireAt;
    saveRemind();
    // Long past is not a reminder, it is a surprise. Marked done above so it
    // is not reconsidered every half minute for the rest of the day.
    if (+now - fireAt > REMIND_STALE_MS) return;
    sendRemind(status, now);
  }

  function remindBody(status, now) {
    var parts = [];
    if (status.awakeSince) parts.push("Awake " + formatDuration(now - status.awakeSince));
    if (status.dueAt) {
      // The same minute the nudge was fired for, so a lock screen never names
      // an hour that has nothing to do with why it just went off.
      var due = new Date(remindDueAt(status));
      parts.push(+now < +due
        ? "due at " + formatClockTime(due)
        : "the routine asked for it at " + formatClockTime(due));
    }
    return parts.join(" · ");
  }

  // Through the service worker rather than the Notification constructor: iOS
  // does not support the constructor at all, and the worker is registered
  // here anyway. The name is deliberately left out — a notification lands on
  // a lock screen anyone can read.
  function sendRemind(status, now) {
    try {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification("Time for a nap", {
          body: remindBody(status, now),
          tag: "wake-window",
          renotify: true,
          icon: NOTIFY_ICON,
          badge: NOTIFY_ICON
        });
      }).catch(function () { /* nothing to be done about it from here */ });
    } catch (e) { /* the banner on the main screen still says it */ }
  }

  // ---------- crying, heard in the nursery ----------

  // The listening is not done here. A phone left in the nursery does it with
  // what it already has — Sound Recognition on an iPhone, Sound Notifications
  // on Android — which hears a baby crying better than anything a web page
  // could, and goes on hearing it with the screen off, which a web page
  // cannot do at all. All that phone does is drop a "cry" file into the voice
  // queue. This is the other end: every phone that syncs sees it, and says so.
  var CRY_KEY = "baby-tracker-cry";
  // A cry already this old when a phone first sees it is not news, and a
  // notification about it would only frighten somebody after the fact.
  var CRY_FRESH_MS = 10 * MS_MIN;
  // Quiet for this long and the next cry starts a new count. Also how long
  // the main screen goes on saying it.
  var CRY_EPISODE_MS = 15 * MS_MIN;
  // A baby crying sets the nursery phone off again and again. One buzz every
  // few minutes says "still crying" without making a lock screen of it.
  var CRY_RENOTIFY_MS = 3 * MS_MIN;
  // When a signal file is cleared out of the queue: long after every phone
  // polling for it has had its chance.
  var CRY_KEEP_MS = 30 * MS_MIN;
  // How long an id is remembered as heard, so a file that outlives its delete
  // is not heard twice.
  var CRY_SEEN_MS = 2 * 60 * MS_MIN;

  // Per phone, like the nudge: whether this phone wants telling is its own
  // business. Never synced, exported or shared.
  function loadCry() {
    var fresh = { on: false, seen: {}, firstAt: 0, lastAt: 0, count: 0, notifiedAt: 0, dismissedAt: 0 };
    try {
      var parsed = JSON.parse(localStorage.getItem(CRY_KEY) || "null");
      if (!parsed || typeof parsed !== "object") return fresh;
      var seen = {};
      if (parsed.seen && typeof parsed.seen === "object") {
        Object.keys(parsed.seen).forEach(function (id) {
          var at = +parsed.seen[id];
          if (/^[0-9A-Za-z-]{1,80}$/.test(id) && isFinite(at)) seen[id] = at;
        });
      }
      var num = function (v) { v = +v; return isFinite(v) && v > 0 ? v : 0; };
      return { on: parsed.on === true, seen: seen, firstAt: num(parsed.firstAt),
        lastAt: num(parsed.lastAt), count: num(parsed.count),
        notifiedAt: num(parsed.notifiedAt), dismissedAt: num(parsed.dismissedAt) };
    } catch (e) {
      return fresh;
    }
  }

  function saveCry() {
    try {
      localStorage.setItem(CRY_KEY, JSON.stringify(cry));
    } catch (e) { /* the next sync hears it again */ }
  }

  var cry = loadCry();

  function cryAt(parsed, fallback) {
    var at = parsed.time ? +new Date(parsed.time) : fallback;
    // A nursery phone whose clock runs ahead must not produce a cry from the
    // future, which would keep the banner up for as long as it was ahead.
    return Math.min(at, Date.now());
  }

  // Old enough to clear out. A file with no time in its name is timed by
  // when this phone first heard it, which is the best anybody here knows.
  function cryIsOld(parsed) {
    var at = cry.seen[parsed.id] || cryAt(parsed, Date.now());
    return Date.now() - at > CRY_KEEP_MS;
  }

  function hearCries(files) {
    var now = Date.now();
    var heard = [];
    var changed = false;
    (files || []).forEach(function (file) {
      var parsed = parseVoiceFilename(file && file.name);
      if (!parsed || !VOICE_SIGNAL_TYPES[parsed.type]) return;
      if (cry.seen[parsed.id]) return;
      var at = cryAt(parsed, now);
      cry.seen[parsed.id] = at;
      changed = true;
      if (now - at <= CRY_FRESH_MS) heard.push(at);
    });
    Object.keys(cry.seen).forEach(function (id) {
      if (now - cry.seen[id] > CRY_SEEN_MS) {
        delete cry.seen[id];
        changed = true;
      }
    });
    heard.sort(function (a, b) { return a - b; });
    heard.forEach(function (at) {
      if (!cry.lastAt || at - cry.lastAt > CRY_EPISODE_MS) {
        cry.firstAt = at;
        cry.count = 0;
      }
      cry.count++;
      if (at > cry.lastAt) cry.lastAt = at;
    });
    if (heard.length && cry.on && remindAllowed() && now - cry.notifiedAt >= CRY_RENOTIFY_MS) {
      cry.notifiedAt = now;
      sendCry();
    }
    if (changed) saveCry();
    if (heard.length) renderCryBanner();
  }

  function cryBody() {
    var last = formatClockTime(new Date(cry.lastAt));
    if (cry.count <= 1) return "Heard at " + last;
    return "Heard " + cry.count + " times since " + formatClockTime(new Date(cry.firstAt)) +
      ", last at " + last;
  }

  // No name, for the same reason as the nudge: a lock screen is not private.
  function sendCry() {
    try {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification("Crying in the nursery", {
          body: cryBody(),
          tag: "cry",
          renotify: true,
          icon: NOTIFY_ICON,
          badge: NOTIFY_ICON
        });
      }).catch(function () { /* the banner on the main screen still says it */ });
    } catch (e) { /* the banner on the main screen still says it */ }
  }

  // On every phone that has heard it, whether or not that phone asked to be
  // notified: somebody looking at the app should not be the last to know.
  function renderCryBanner() {
    var show = cry.lastAt && Date.now() - cry.lastAt < CRY_EPISODE_MS &&
      cry.lastAt > cry.dismissedAt;
    el.cryBanner.hidden = !show;
    if (!show) return;
    el.cryLine.textContent = "Crying heard at " + formatClockTime(new Date(cry.lastAt));
    el.crySub.textContent = cry.count > 1
      ? cry.count + " times since " + formatClockTime(new Date(cry.firstAt))
      : "From the phone in the nursery";
  }

  // Everything that has to be true for the notification to arrive, in the
  // order it would go wrong.
  function cryState() {
    if (!remindCanNotify()) {
      return { ready: false, line: isStandalone()
        ? "This browser cannot show notifications."
        : "Add the app to your Home Screen — a tab in Safari cannot show notifications." };
    }
    if (!remindAllowed()) {
      return { ready: false, line: "Notifications are not allowed yet. Turn them on for this app in the phone's settings." };
    }
    if (!syncConfig) {
      return { ready: false, line: "Connect sync under ⚙️ Settings, to the same private repository the nursery phone writes to." };
    }
    if (!noiseOn) {
      return { ready: false, line: "Ready while the screen is on. To hear it in your pocket, play something first — Standby will do." };
    }
    return { ready: true, line: "Ready. This phone checks every minute, so expect it a minute or two after the crying starts." };
  }

  function renderCry() {
    if (el.screenNoise.hidden) return;
    el.cryOn.checked = cry.on;
    el.cryState.hidden = !cry.on;
    if (!cry.on) return;
    var state = cryState();
    el.cryState.textContent = state.line;
    el.cryState.classList.toggle("rm-ready", state.ready);
  }

  // ---------- white noise ----------

  // Made here, sample by sample, rather than fetched: a noise file good enough
  // to sleep through is a megabyte the app would otherwise have to carry, and
  // downloading one would be the first request this app has ever made without
  // being asked.
  //
  // It plays through an <audio> element and not the Web Audio API, which is
  // the whole trick. iOS suspends an AudioContext the moment the screen locks;
  // a media element keeps playing, and hands the lock screen a pause button
  // while it is at it. So the noise is rendered once into a WAV, handed over
  // as a blob, and looped by the browser's own media pipeline.

  var NOISE_KEY = "baby-tracker-noise";
  var NOISE_SOUNDS = [
    { id: "brown", label: "Deep", note: "low rumble" },
    { id: "pink", label: "Soft", note: "steady rush" },
    { id: "white", label: "Bright", note: "full hiss" },
    { id: "standby", label: "Standby", note: "no sound" }
  ];
  // Four steps that sound evenly spaced, which is not four evenly spaced
  // numbers: loudness roughly doubles every time the amplitude does.
  var NOISE_LEVELS = [
    { id: 1, label: "Quiet", gain: 0.12 },
    { id: 2, label: "Low", gain: 0.25 },
    { id: 3, label: "Loud", gain: 0.5 },
    { id: 4, label: "Full", gain: 1 }
  ];
  var NOISE_TIMERS = [15, 30, 45, 60, 0];
  // A fourth choice that makes no sound. Its whole job is to exist: a phone
  // shows Now Playing, and hands its buttons to the watch, only while
  // something is playing. So this plays — at about -60dB, which is inaudible
  // but is not the digital silence a phone would be within its rights to
  // ignore — and the watch gets a remote control out of it.
  var NOISE_STANDBY = "standby";
  // Said as a level in the file rather than as a multiplier, because the
  // level is the thing that matters: about -70dBFS. Far below anything a
  // person will hear out of a phone, and far above the digital silence that
  // would leave nothing playing at all.
  var NOISE_SILENT_RMS = 0.0003;
  // What the two buttons either side of play/pause on the watch can be put
  // to. Sleep is one button rather than two because it is a toggle already:
  // it means "went down" or "woke up" depending on which is true now.
  var NOISE_BUTTONS = [
    { id: "", label: "Off" },
    { id: "feed", label: "Feed" },
    { id: "diaper", label: "Nappy" },
    { id: "sleep", label: "Sleep" }
  ];
  // How long the watch keeps saying what was just logged before going back to
  // saying how things stand.
  var NOISE_SAID_MS = 25000;
  var NOISE_AWAKE_MS = 60000;
  var NOISE_AWAKE_KEY = "baby-tracker-noise-awake";
  // How far behind its minute a check may fall and the answer still count as
  // on time. The window is looked at once a minute, so a minute of lateness
  // is built into the idea; two is still inside the quarter of an hour that
  // separates a baby who is ready for a nap from one who is overtired.
  var NOISE_LAG_OK = 2 * 60000;
  // How long a sound the phone paused by itself is given to come back before
  // the session is called over. A notification's chime or a message's sound
  // is over in seconds; a phone call is not, and is not worth fighting.
  var NOISE_RESUME_MS = 2 * 60000;
  // Who ended it, in the words the report uses.
  var NOISE_STOPPED_BY = {
    app: "Stopped in the app",
    lock: "Stopped from the lock screen or the watch",
    timer: "Stopped by its timer",
    sleep: "Stopped when a sleep was logged",
    wake: "Stopped when a wake-up was logged",
    phone: "Stopped by the phone, which would not let it start again"
  };
  var NOISE_DEFAULTS = { sound: "brown", level: 2, timer: 45,
    next: "feed", prev: "sleep" };
  // Generated at 44.1kHz, because the pink filter's coefficients are tuned
  // for that rate — run it at any other and its poles land in the wrong
  // places and what comes out is not pink. It is reduced afterwards by
  // averaging every fifth sample, which drops the rate and serves as the
  // anti-alias filter in the same pass.
  var NOISE_GEN_RATE = 44100;
  var NOISE_DECIMATE = 5;
  // 8820Hz keeps everything below 4.4kHz. Nothing in a sleep sound lives
  // above that, and the rate is what decides whether a whole session fits in
  // one file — which, below, is the difference between working and not.
  var NOISE_RATE = NOISE_GEN_RATE / NOISE_DECIMATE;
  // One block of noise, repeated to whatever length is wanted. Its end is
  // crossfaded into its own start, so a repeat joins the one before it with
  // nothing to hear.
  var NOISE_BLOCK_SECONDS = 30;
  var NOISE_SEAM_SECONDS = 0.5;
  // A timer with no end still has to be a file of some length. Fifteen
  // minutes is the one place left where the browser is asked to loop, and
  // asking it once a quarter of an hour is a different proposition from
  // asking it twice a minute.
  var NOISE_OPEN_MINUTES = 15;
  var NOISE_HOLD_MS = 500;
  // Keeping the level out of the WAV and off the element is not an option:
  // iOS ignores .volume on a media element entirely, so the only volume
  // control a web page really has is the numbers it writes into the file.
  var NOISE_TARGET_RMS = 0.14;
  var NOISE_PEAK = 0.95;

  var LITTLE_ENDIAN = (function () {
    return new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  })();

  // ---------- your own music ----------

  // A song is a file the parent already has, added from the phone. The app
  // carries no music of its own: the tune of a lullaby may be centuries out
  // of copyright, but every recording of it belongs to somebody, and the
  // only one this app can be sure of is the one its user chose.
  //
  // The list — names, lengths, sizes — is small and lives in localStorage,
  // so it is there the moment the app opens. The sound itself is megabytes
  // and goes in IndexedDB. Neither is synced, exported or shared: a song is
  // the one thing in here that is not the baby's data, and a copy of it
  // sent to a repository or a link would be the app distributing it.
  var MUSIC_KEY = "baby-tracker-music";
  var MUSIC_DB = "baby-tracker-music";
  var MUSIC_STORE = "tracks";
  var MUSIC_PREFIX = "track:";
  var MUSIC_MAX_BYTES = 60 * 1024 * 1024;
  var MUSIC_MAX_TRACKS = 12;
  // A timer runs out partway through a song, and the song is let finish
  // rather than cut off mid-phrase — unless it is a long one, and finishing
  // it would make the timer a fiction.
  var MUSIC_FINISH_MS = 10 * 60000;
  var MUSIC_PROBE_MS = 8000;

  function loadMusicList() {
    try {
      var parsed = JSON.parse(localStorage.getItem(MUSIC_KEY) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (t) {
        return t && typeof t.id === "string" && typeof t.name === "string";
      }).map(function (t) {
        return { id: t.id, name: t.name, bytes: +t.bytes || 0,
          seconds: +t.seconds || 0, type: typeof t.type === "string" ? t.type : "" };
      });
    } catch (e) {
      return [];
    }
  }

  function saveMusicList() {
    try {
      localStorage.setItem(MUSIC_KEY, JSON.stringify(musicTracks));
      return true;
    } catch (e) {
      showError("Couldn't save the list of songs");
      return false;
    }
  }

  var musicTracks = loadMusicList();

  function musicTrackFor(sound) {
    if (typeof sound !== "string" || sound.indexOf(MUSIC_PREFIX) !== 0) return null;
    var id = sound.slice(MUSIC_PREFIX.length);
    for (var i = 0; i < musicTracks.length; i++) {
      if (musicTracks[i].id === id) return musicTracks[i];
    }
    return null;
  }

  var musicDbOpening = null;

  function musicDb() {
    if (musicDbOpening) return musicDbOpening;
    musicDbOpening = new Promise(function (resolve, reject) {
      var req;
      try {
        req = window.indexedDB.open(MUSIC_DB, 1);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(MUSIC_STORE)) {
          req.result.createObjectStore(MUSIC_STORE);
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error("blocked")); };
    });
    musicDbOpening.catch(function () { musicDbOpening = null; });
    return musicDbOpening;
  }

  function musicTx(mode, work) {
    return musicDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(MUSIC_STORE, mode);
        var store = tx.objectStore(MUSIC_STORE);
        var result;
        var req = work(store);
        if (req) req.onsuccess = function () { result = req.result; };
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error("aborted")); };
      });
    });
  }

  // Kept as the bytes and their type rather than as a Blob: older Safari
  // could not put a Blob into IndexedDB at all, and an ArrayBuffer goes in
  // everywhere.
  function musicPut(id, buffer, type) {
    return musicTx("readwrite", function (store) {
      return store.put({ buffer: buffer, type: type }, id);
    });
  }

  function musicGet(id) {
    return musicTx("readonly", function (store) { return store.get(id); });
  }

  function musicDelete(id) {
    return musicTx("readwrite", function (store) { return store.delete(id); });
  }

  // Sound left behind by a song removed just before the app was closed,
  // while its undo was still on offer.
  function musicTidy() {
    if (!window.indexedDB) return;
    musicTx("readonly", function (store) {
      return store.getAllKeys ? store.getAllKeys() : null;
    }).then(function (keys) {
      (keys || []).forEach(function (key) {
        var kept = musicTracks.some(function (t) { return t.id === key; });
        if (!kept) musicDelete(key).catch(function () { /* next time */ });
      });
    }).catch(function () { /* nothing to tidy, or no way to */ });
  }

  function noisePrefs() {
    try {
      var raw = localStorage.getItem(NOISE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object") return copyOf(NOISE_DEFAULTS);
      // It was called "remote" until the notification became the point of
      // it. Carried across rather than dropped, so a phone that had chosen
      // it does not quietly come back making a noise instead.
      var want = parsed.sound === "remote" ? NOISE_STANDBY : parsed.sound;
      var sound = NOISE_SOUNDS.some(function (s) { return s.id === want; }) ||
        musicTrackFor(want) ? want : NOISE_DEFAULTS.sound;
      var level = NOISE_LEVELS.some(function (l) { return l.id === parsed.level; })
        ? parsed.level : NOISE_DEFAULTS.level;
      var timer = NOISE_TIMERS.indexOf(parsed.timer) !== -1
        ? parsed.timer : NOISE_DEFAULTS.timer;
      return { sound: sound, level: level, timer: timer,
        next: noiseButtonOr(parsed.next, NOISE_DEFAULTS.next),
        prev: noiseButtonOr(parsed.prev, NOISE_DEFAULTS.prev) };
    } catch (e) {
      return copyOf(NOISE_DEFAULTS);
    }
  }

  function noiseButtonOr(value, fallback) {
    return NOISE_BUTTONS.some(function (b) { return b.id === value; }) ? value : fallback;
  }

  function copyOf(prefs) {
    return { sound: prefs.sound, level: prefs.level, timer: prefs.timer,
      next: prefs.next, prev: prefs.prev };
  }

  function saveNoisePrefs(prefs) {
    try {
      localStorage.setItem(NOISE_KEY, JSON.stringify(copyOf(prefs)));
    } catch (e) {
      showError("Couldn't save that setting");
    }
  }

  var noise = noisePrefs();

  // ---------- making the sound ----------

  // White is random. Pink is white with the top rolled off at 3dB an octave,
  // by Paul Kellet's filter — six one-pole filters summed, which is the
  // cheapest thing that is actually pink rather than merely darker. Brown
  // falls twice as fast and is the one that sounds like the inside of a body.
  //
  // Levelling happens after the rate is reduced, not here: averaging five
  // samples together changes how loud the result is, and by a different
  // amount for each of the three.
  function rawNoise(kind, count) {
    var out = new Float32Array(count);
    var i;
    if (kind === "white") {
      for (i = 0; i < count; i++) out[i] = Math.random() * 2 - 1;
    } else if (kind === "pink") {
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (i = 0; i < count; i++) {
        var w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
      }
    } else {
      var last = 0;
      for (i = 0; i < count; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        out[i] = last;
      }
    }
    return out;
  }

  // Five samples averaged into one. A plain boxcar is a poor anti-alias
  // filter in general, but it has its nulls exactly where the folding happens
  // and what folds is noise onto noise, which is the one signal that does not
  // mind.
  function decimateNoise(samples) {
    var count = Math.floor(samples.length / NOISE_DECIMATE);
    var out = new Float32Array(count);
    for (var i = 0; i < count; i++) {
      var sum = 0;
      var base = i * NOISE_DECIMATE;
      for (var k = 0; k < NOISE_DECIMATE; k++) sum += samples[base + k];
      out[i] = sum / NOISE_DECIMATE;
    }
    return out;
  }

  // Levelled by RMS, not by peak, so the three sounds are about as loud as
  // each other — brown noise wanders far from zero and would come out half
  // the volume of white if the peaks were matched instead. Peak is then
  // checked anyway, because clipping is the one thing that would make this
  // unpleasant rather than merely wrong.
  function normaliseNoise(samples) {
    var sum = 0, peak = 0, i;
    for (i = 0; i < samples.length; i++) {
      sum += samples[i] * samples[i];
      var abs = samples[i] < 0 ? -samples[i] : samples[i];
      if (abs > peak) peak = abs;
    }
    var rms = Math.sqrt(sum / (samples.length || 1));
    if (!rms || !peak) return samples;
    var scale = NOISE_TARGET_RMS / rms;
    if (peak * scale > NOISE_PEAK) scale = NOISE_PEAK / peak;
    for (i = 0; i < samples.length; i++) samples[i] *= scale;
    return samples;
  }

  // One block, whose end runs into its own beginning. The extra half second
  // at the end is crossfaded across the first half second on a quarter-
  // cosine: two different stretches of noise are uncorrelated, so it is their
  // powers that add and sin² + cos² = 1 keeps the join at the same level. A
  // straight-line fade would dip 3dB in the middle of it, which on noise is
  // heard as a breath every time the block comes round.
  function noiseBlockSamples(kind) {
    var len = Math.round(NOISE_RATE * NOISE_BLOCK_SECONDS);
    var seam = Math.round(NOISE_RATE * NOISE_SEAM_SECONDS);
    var small = decimateNoise(rawNoise(kind, (len + seam) * NOISE_DECIMATE));
    var out = new Float32Array(len);
    var i;
    for (i = 0; i < len; i++) out[i] = small[i];
    for (i = 0; i < seam; i++) {
      var turn = Math.PI / 2 * (i / seam);
      out[i] = small[i] * Math.sin(turn) + small[len + i] * Math.cos(turn);
    }
    return normaliseNoise(out);
  }

  function encodeNoise(samples, gain, fadeOut) {
    var count = samples.length;
    var bytes = new Uint8Array(count * 2);
    var body = new Int16Array(bytes.buffer);
    for (var i = 0; i < count; i++) {
      var v = samples[i] * gain;
      if (fadeOut) v *= 0.5 * (1 + Math.cos(Math.PI * (i / count)));
      if (v > 1) v = 1; else if (v < -1) v = -1;
      body[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    // Every machine this runs on is little-endian, but a WAV that assumed so
    // silently would be white noise of a different and much worse kind.
    if (!LITTLE_ENDIAN) {
      for (var j = 0; j < bytes.length; j += 2) {
        var t = bytes[j]; bytes[j] = bytes[j + 1]; bytes[j + 1] = t;
      }
    }
    return bytes;
  }

  function wavHeader(dataLength) {
    var head = new ArrayBuffer(44);
    var view = new DataView(head);
    var pos = 0;
    function str(text) {
      for (var i = 0; i < text.length; i++) view.setUint8(pos++, text.charCodeAt(i));
    }
    function u32(value) { view.setUint32(pos, value, true); pos += 4; }
    function u16(value) { view.setUint16(pos, value, true); pos += 2; }
    str("RIFF"); u32(36 + dataLength); str("WAVE");
    str("fmt "); u32(16); u16(1); u16(1);
    u32(NOISE_RATE); u32(NOISE_RATE * 2); u16(2); u16(16);
    str("data"); u32(dataLength);
    return head;
  }

  // The file is the whole session. One block is made and then handed to the
  // Blob over and over — the bytes are copied into the blob's own storage, so
  // nothing here ever holds forty megabytes of JavaScript array, and only
  // thirty seconds of noise is ever actually computed.
  //
  // Everything about this is in aid of one thing: once play() is called,
  // nothing in this file has to run again. A phone stops running a page's
  // JavaScript when the screen goes off, which is exactly when this sound
  // matters most, so anything that needed a timer, an event or a second
  // element to keep going would stop a minute after it was needed.
  function buildNoiseFile(minutes) {
    var block = encodeNoise(noiseSamplesCached(), noiseGain(), false);
    var blocks = Math.ceil((minutes || NOISE_OPEN_MINUTES) * 60 / NOISE_BLOCK_SECONDS);
    var tail = minutes ? encodeNoise(noiseSamplesCached(), noiseGain(), true) : null;
    var length = block.length * blocks + (tail ? tail.length : 0);
    var parts = [wavHeader(length)];
    for (var i = 0; i < blocks; i++) parts.push(block);
    if (tail) parts.push(tail);
    return URL.createObjectURL(new Blob(parts, { type: "audio/wav" }));
  }

  // Either because Standby was chosen, or because something asked for the
  // app to be kept awake without a sound — the reminder does, when a wake-up
  // is logged. The second kind leaves the preferred sound alone.
  var noiseSilent = false;

  function noiseIsStandby() {
    return noiseSilent || noise.sound === NOISE_STANDBY;
  }

  function noiseGain() {
    if (noiseIsStandby()) return NOISE_SILENT_RMS / NOISE_TARGET_RMS;
    for (var i = 0; i < NOISE_LEVELS.length; i++) {
      if (NOISE_LEVELS[i].id === noise.level) return NOISE_LEVELS[i].gain;
    }
    return NOISE_LEVELS[1].gain;
  }

  // The remote makes no sound of its own, so there is nothing to generate for
  // it — it is the deep one with the volume taken off.
  function noiseSoundToMake() {
    return noiseIsStandby() || musicTrackFor(noise.sound) ? "brown" : noise.sound;
  }

  // The block itself does not depend on the volume or the timer, so it
  // survives a change to either and only a change of sound costs anything.
  var noiseBlockCache = { sound: null, samples: null };

  function noiseSamplesCached() {
    var wanted = noiseSoundToMake();
    if (noiseBlockCache.sound !== wanted) {
      noiseBlockCache.sound = wanted;
      noiseBlockCache.samples = noiseBlockSamples(wanted);
    }
    return noiseBlockCache.samples;
  }

  // One rendered file is held at a time. At up to sixty-four megabytes it is
  // not something to keep a spare of, and it is thrown away the moment the
  // element has stopped reading it.
  var noiseFileUrl = null;

  function releaseNoiseFile() {
    if (noiseFileUrl) URL.revokeObjectURL(noiseFileUrl);
    noiseFileUrl = null;
  }

  // ---------- playing it ----------

  var noiseOn = false;
  // The song playing, by its id, or null while it is noise or Standby.
  var noiseMusic = null;

  // A minute mark, written while the sound plays. It answers a question I
  // could not answer from here and would otherwise have to guess at: whether
  // a phone goes on running this page's timers once the screen is off. If it
  // does, the marks come in all night and a reminder is possible; if they
  // stop, the idea is dead and there is no point building on it.
  // Minutes the screen was off are counted apart from minutes in total,
  // because only the first kind answers anything: a run watched the whole way
  // through proves nothing about a phone in a pocket. Locking the screen
  // fires visibilitychange before anything is frozen, so the stretch itself
  // is measured off the wall clock and is right however dead the page went.
  //
  // Counting the marks says whether the app ran; the gaps between them say
  // what that is worth. Four minutes missing out of two hundred and fifty is
  // ordinary drift, and the same four minutes missing out of fifteen is a
  // phone that stops. So the worst gap is kept as well, because that is the
  // question in plain terms: how late would the reminder have been?
  var noiseAwake = { ticks: 0, dark: 0, darkMs: 0, since: 0, at: 0, lagMs: 0,
    startedAt: 0, timer: null, resumed: 0, pausedAt: 0 };

  function startCountingAwake() {
    stopCountingAwake();
    noiseAwake.ticks = 0;
    noiseAwake.dark = 0;
    noiseAwake.darkMs = 0;
    noiseAwake.lagMs = 0;
    noiseAwake.resumed = 0;
    noiseAwake.pausedAt = 0;
    noiseAwake.at = Date.now();
    noiseAwake.startedAt = noiseAwake.at;
    noiseAwake.since = document.hidden ? Date.now() : 0;
    noiseAwake.timer = setInterval(function () {
      noiseAwake.ticks++;
      if (!document.hidden) {
        noiseAwake.at = Date.now();
        return;
      }
      noiseAwake.dark++;
      noteLag(Date.now());
    }, NOISE_AWAKE_MS);
  }

  function noteLag(now) {
    var late = now - noiseAwake.at - NOISE_AWAKE_MS;
    if (late > noiseAwake.lagMs) noiseAwake.lagMs = late;
    noiseAwake.at = now;
  }

  function stopCountingAwake() {
    if (noiseAwake.timer) clearInterval(noiseAwake.timer);
    noiseAwake.timer = null;
    closeDarkStretch();
  }

  function closeDarkStretch() {
    if (!noiseAwake.since) return;
    noiseAwake.darkMs += Date.now() - noiseAwake.since;
    noiseAwake.since = 0;
  }

  document.addEventListener("visibilitychange", function () {
    if (!noiseOn) return;
    if (document.hidden) {
      // The marks are not reset here: a gap that straddles the lock is still
      // a gap, and clipping it to the lock would flatter the phone.
      noiseAwake.since = Date.now();
      return;
    }
    // The stretch between the last mark and the screen coming back was dark
    // too, and it is where the worst gap hides: a page a phone had frozen
    // wakes at the unlock, not at the minute it owed.
    if (noiseAwake.since) noteLag(Date.now());
    closeDarkStretch();
  });

  // How long the sound actually ran for. A timed file is the whole session,
  // so the element's own position answers it and goes on being right however
  // frozen the page was. A file with no limit is looped instead, and the
  // element starts it again from nought every quarter of an hour — read that
  // way a four-hour night reported twelve minutes. Nothing in the element
  // counts the passes, so there the clock does.
  function noiseSoundMs() {
    var player = el.noisePlayer;
    if (!noiseMusic && noise.timer && player && player.duration && !isNaN(player.duration)) {
      return (player.currentTime || 0) * 1000;
    }
    return noiseAwake.startedAt ? Date.now() - noiseAwake.startedAt : 0;
  }

  // Minutes of audio that really came out, against minutes this page was
  // awake for and the worst it fell behind by.
  function recordAwake(why) {
    var played = Math.floor(noiseSoundMs() / 60000);
    if (played < 2) return;
    closeDarkStretch();
    try {
      localStorage.setItem(NOISE_AWAKE_KEY, JSON.stringify({
        played: played,
        awake: noiseAwake.ticks,
        dark: Math.round(noiseAwake.darkMs / 60000),
        darkAwake: noiseAwake.dark,
        lag: Math.round(Math.max(0, noiseAwake.lagMs) / 1000),
        why: NOISE_STOPPED_BY[why] ? why : null,
        at: Date.now(),
        resumed: noiseAwake.resumed
      }));
    } catch (e) { /* a diagnostic is not worth an error message */ }
  }

  function lastAwake() {
    try {
      var parsed = JSON.parse(localStorage.getItem(NOISE_AWAKE_KEY) || "null");
      if (!parsed || typeof parsed.played !== "number") return null;
      return { played: parsed.played, awake: parsed.awake || 0,
        dark: parsed.dark || 0, darkAwake: parsed.darkAwake || 0,
        lag: typeof parsed.lag === "number" ? parsed.lag : null,
        why: NOISE_STOPPED_BY[parsed.why] ? parsed.why : null,
        at: typeof parsed.at === "number" ? parsed.at : null,
        resumed: parsed.resumed || 0 };
    } catch (e) {
      return null;
    }
  }

  function describeNoiseSound(id) {
    var track = musicTrackFor(id);
    if (track) return track.name;
    for (var i = 0; i < NOISE_SOUNDS.length; i++) {
      if (NOISE_SOUNDS[i].id === id) return NOISE_SOUNDS[i].label;
    }
    return id;
  }

  // Read off the element rather than off a clock. It is the element that
  // knows how far through it is, and it goes on knowing while the screen is
  // off and nothing else in here is running — so the count is right when the
  // app is opened again rather than frozen at whatever it last saw.
  function noiseMinutesLeft() {
    if (!noiseOn || !noise.timer) return null;
    if (noiseMusic) {
      var gone = noiseAwake.startedAt ? Date.now() - noiseAwake.startedAt : 0;
      return Math.max(0, Math.ceil((noise.timer * 60000 - gone) / 60000));
    }
    var player = el.noisePlayer;
    if (!player.duration || isNaN(player.duration)) return noise.timer;
    var left = player.duration - NOISE_BLOCK_SECONDS - player.currentTime;
    return Math.max(0, Math.ceil(left / 60));
  }

  function noiseIsFading() {
    if (!noiseOn || !noise.timer) return false;
    if (noiseMusic) return musicTimeUp();
    var player = el.noisePlayer;
    if (!player.duration || isNaN(player.duration)) return false;
    return player.currentTime > player.duration - NOISE_BLOCK_SECONDS;
  }

  // Borrowed only when there is something to give back. A phone whose chosen
  // sound is Standby was going to be silent anyway, so starting it here is
  // that phone playing what it always plays — and logging the sleep must not
  // stop it, or the lock screen and the watch would be gone for the night and
  // the next wake-up could not be logged from either.
  function noiseStartSilent() {
    noiseSilent = noise.sound !== NOISE_STANDBY;
    noiseStart();
  }

  function noiseStart() {
    var player = el.noisePlayer;
    if (!player) return;
    var track = noiseIsStandby() ? null : musicTrackFor(noise.sound);
    if (track) {
      musicStart(track);
      return;
    }
    var url;
    try {
      url = buildNoiseFile(noise.timer);
    } catch (e) {
      showError("Couldn't make the sound");
      return;
    }
    try {
      player.pause();
      // Looped only when there is no timer, and then on a quarter-hour file.
      // Safari leaves a hole most of a second wide wherever it loops, which
      // is why the timed files simply run to their end instead.
      player.loop = !noise.timer;
      player.volume = 1;
      player.src = url;
      var started = player.play();
      if (started && started.catch) {
        started.catch(function () {
          noiseStop();
          showError("Couldn't start the sound. On an iPhone, check the ring/silent switch.");
        });
      }
    } catch (e) {
      URL.revokeObjectURL(url);
      showError("Couldn't start the sound");
      return;
    }
    releaseNoiseFile();
    noiseFileUrl = url;
    noiseMusic = null;
    noiseOn = true;
    startCountingAwake();
    describeNoiseToSystem();
    renderNoise();
  }

  // Every way in says who asked, so that the next morning the screen can say
  // which of them it was rather than leaving it to be guessed.
  function noiseStop(why) {
    var player = el.noisePlayer;
    noiseSilent = false;
    if (noiseOn && player) recordAwake(typeof why === "string" ? why : null);
    stopCountingAwake();
    noiseOn = false;
    noiseMusic = null;
    if (player) {
      try {
        player.pause();
        player.removeAttribute("src");
        player.load();
      } catch (e) { /* the sound is over either way */ }
    }
    releaseNoiseFile();
    clearNoiseFromSystem();
    renderNoise();
  }

  function noiseToggle() {
    if (noiseOn) noiseStop("app"); else noiseStart();
  }

  // Logging never starts anything playing. Sound, and Standby with it, is
  // only ever started by a tap on the play button or on "Turn on Standby
  // now": an app that began playing because something was logged drained the
  // battery all night and surprised people with a noise they had not asked
  // for. A sleep logged does stop a Standby that was only borrowed for the
  // wake window, because the window is over; Standby chosen as the sound is
  // not borrowed, and stays.
  function afterSleepLogged(goingDown) {
    if (goingDown && noiseSilent) noiseStop("sleep");
    renderNoise();
  }

  // The file reaching its end is the timer going off. Nothing had to be
  // watching for it — but if the screen was off when it happened, nothing
  // here heard it either, so the state is reconciled whenever the app is
  // looked at again.
  //
  // A pause is another matter. Every pause this app means goes through
  // noiseStop, so one it finds without having asked came from the phone: a
  // notification's chime, a message, another app's sound. That used to be
  // taken for the end, and a night's Standby went off at the first message
  // anybody sent. Now it is started again, and only given up on when the
  // phone has gone on refusing for a couple of minutes.
  function reconcileNoise() {
    if (!noiseOn) return;
    var player = el.noisePlayer;
    if (!player) return;
    if (player.ended) { noiseStop("timer"); return; }
    if (checkMusicTimer()) return;
    if (player.paused && player.currentTime > 0) noiseResume();
  }

  function noiseResume() {
    var player = el.noisePlayer;
    if (!noiseOn || !player || !player.paused || player.ended) return;
    if (!noiseAwake.pausedAt) noiseAwake.pausedAt = Date.now();
    if (Date.now() - noiseAwake.pausedAt > NOISE_RESUME_MS) {
      noiseStop("phone");
      return;
    }
    var again;
    try {
      again = player.play();
    } catch (e) {
      return;
    }
    if (again && again.then) {
      again.then(noteResumed, function () { /* tried again on the next tick */ });
    } else {
      noteResumed();
    }
  }

  function noteResumed() {
    if (!noiseAwake.pausedAt) return;
    noiseAwake.pausedAt = 0;
    noiseAwake.resumed++;
    renderNoise();
  }

  // ---------- the watch ----------

  // A phone that is playing something puts it on the lock screen, in Control
  // Centre and on a paired watch, with the buttons either side of play. None
  // of that needed writing: it is the Media Session API, and all it asks for
  // is a title and a handler per button.
  //
  // So the two buttons that would skip a track are given something better to
  // do. It is the only remote control this app can have — a watch cannot run
  // a web page, and nothing else on it can reach one.

  var noiseSaid = "";
  var noiseSaidAt = 0;
  var noiseToldSystem = "";

  // What the watch says when nothing has just happened. It is read at a
  // glance on a wrist, in the dark, so it is short before it is complete —
  // the watch gives it about twenty-four characters before it cuts.
  function noiseStatusLine() {
    var now = Date.now();
    var parts = [];
    var feeds = sortedByTimeAsc(eventsOfKind("feed"));
    var last = feeds[feeds.length - 1];
    if (last) parts.push("Fed " + formatDuration(now - new Date(last.time)));
    var asleep = analyzeSleep();
    if (asleep.active) {
      parts.push("asleep " + formatDuration(now - new Date(asleep.active.time)));
    }
    return parts.join(" \u00b7 ") || "Baby Tracker";
  }

  function noiseNowPlaying() {
    if (noiseSaid && Date.now() - noiseSaidAt < NOISE_SAID_MS) return noiseSaid;
    return noiseStatusLine();
  }

  // Pressed on the wrist, with the phone in a pocket and the screen off. The
  // toast and the redraw are for whenever the phone is next looked at; the
  // answer that matters now goes back to the watch, as the title.
  function noiseButtonPressed(job) {
    if (!job) return;
    var wasSleeping = isSleepingNow();
    var type = job === "sleep" ? (wasSleeping ? "sleep_end" : "sleep_start") : job;
    var id = addEvent(type);
    if (!id) return;
    var saved = eventById(id);
    var at = new Date(saved ? saved.time : Date.now());
    var name = job === "feed" ? "Fed" : job === "diaper" ? "Nappy"
      : wasSleeping ? "Woke" : "Asleep";
    noiseSaid = name + " " + formatClockTime(at);
    noiseSaidAt = Date.now();
    if (job === "sleep") afterSleepLogged(!wasSleeping);
    tellTheWatch(true);
    renderAll();
    showToast("From the watch: " + noiseSaid, function () {
      if (!tombstoneEventQuiet(id)) return;
      saveEvents(events);
      renderAll();
    });
  }

  function tellTheWatch(force) {
    var line = noiseOn ? noiseNowPlaying() : "";
    if (!force && line === noiseToldSystem) return;
    noiseToldSystem = line;
    try {
      if (!navigator.mediaSession || !window.MediaMetadata || !noiseOn) return;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: line,
        artist: noiseIsStandby() ? "Baby Tracker \u00b7 standby"
          : "Baby Tracker \u00b7 " + describeNoiseSound(noise.sound)
      });
    } catch (e) { /* the sound plays without the watch knowing what it is */ }
  }

  function describeNoiseToSystem() {
    try {
      if (!navigator.mediaSession) return;
      noiseToldSystem = "";
      tellTheWatch(true);
      navigator.mediaSession.setActionHandler("pause", function () { noiseStop("lock"); });
      navigator.mediaSession.setActionHandler("stop", function () { noiseStop("lock"); });
      navigator.mediaSession.setActionHandler("play", function () {
        if (!noiseOn) noiseStart();
      });
      // Registering nothing leaves the button on the watch doing nothing,
      // which is what "Off" has to mean.
      navigator.mediaSession.setActionHandler("nexttrack", noise.next
        ? function () { noiseButtonPressed(noise.next); } : null);
      navigator.mediaSession.setActionHandler("previoustrack", noise.prev
        ? function () { noiseButtonPressed(noise.prev); } : null);
    } catch (e) { /* the sound plays without the lock screen knowing what it is */ }
  }

  function clearNoiseFromSystem() {
    try {
      if (navigator.mediaSession) navigator.mediaSession.metadata = null;
    } catch (e) { /* nothing to clear */ }
  }

  // ---------- drawn ----------

  function describeNoiseTimer(minutes) {
    return minutes ? minutes + " min" : "Until I stop it";
  }

  function renderNoiseFab() {
    var left = noiseMinutesLeft();
    el.noiseFab.classList.toggle("playing", noiseOn);
    el.noiseFab.classList.toggle("standby", noiseOn && noiseIsStandby());
    el.noiseFab.hidden = !noiseOn && currentScreen !== "main";
    // Three states worth telling apart at a glance: off, making a sound, and
    // running silently. The silent one is a speech balloon rather than a set
    // of knobs because of what it is mostly for now: the app is awake and
    // will say something when the wake window is up. The buttons it also
    // hands a watch are the smaller half of it, and only on a wrist that
    // has one.
    el.noiseFabIcon.textContent = !noiseOn ? "🔈"
      : noiseIsStandby() ? "💬" : noiseMusic ? "🎵" : "🔊";
    el.noiseFabLeft.hidden = !noiseOn || left === null;
    if (left !== null) el.noiseFabLeft.textContent = left + "m";
    var song = noiseIsStandby() ? null : musicTrackFor(noise.sound);
    el.noiseFab.setAttribute("aria-label", !noiseOn
      ? (song ? "Play " + song.name : "Play white noise")
      : noiseIsStandby() ? "Stop standby"
      : noiseMusic ? "Stop the music" : "Stop the white noise");
  }

  function renderNoiseScreen() {
    if (el.screenNoise.hidden) return;
    var left = noiseMinutesLeft();
    el.noisePlay.classList.toggle("playing", noiseOn);
    el.noisePlayIcon.textContent = noiseOn ? "⏹" : "▶";
    el.noisePlayLabel.textContent = noiseOn ? "Stop" : "Play";
    var what = noiseIsStandby() ? "Standby, no sound" : describeNoiseSound(noise.sound);
    var song = !noiseIsStandby() && musicTrackFor(noise.sound);
    el.noisePlayNote.textContent = noiseIsFading()
      ? (noiseMusic ? what + " · finishing this time round" : "Fading out")
      : noiseOn && left !== null ? what + " · " + left + " min left"
      : noiseOn ? what + (noiseMusic ? " · on a loop" : "") + " · until you stop it"
      : what + (song ? " · on a loop" : "") + " · " + describeNoiseTimer(noise.timer);

    chipStates(el.noiseSounds, noise.sound);
    chipStates(el.noiseLevels, noise.level);
    chipStates(el.noiseTimers, noise.timer);
    chipStates(el.noisePrev, noise.prev);
    chipStates(el.noiseNext, noise.next);
    // Nothing to set the volume of when there is no sound. A song's level is
    // the file's own, and an iPhone ignores any other a page asks for, so it
    // is left to the phone's buttons rather than offered and not kept.
    el.noiseLevels.hidden = noiseIsStandby() || !!song;
    el.noiseLevelLabel.hidden = el.noiseLevels.hidden;
    el.noiseMusicVolume.hidden = !song;
    renderMusicList();
    renderAwakeLine();
  }

  // Deliberately plain, and deliberately kept. It is a diagnostic first —
  // whether a reminder while the screen is off is possible at all turns on
  // it — but it goes on being worth knowing which phone stays awake. It says
  // what the numbers mean rather than leaving them to be remembered, because
  // the whole point is the answer and not the arithmetic.
  function renderRemind() {
    if (el.screenRoutine.hidden) return;
    el.remindOn.checked = remind.on;
    var state = remindState();
    el.remindState.hidden = !remind.on;
    el.remindState.textContent = state.line;
    el.remindState.classList.toggle("rm-ready", state.ready);
    // The one thing a second phone has to do for itself. The button in the
    // corner plays whatever sound this phone prefers, which may be an
    // audible one, so Standby is offered here instead — one tap, where the
    // waiting is being announced.
    el.remindStart.hidden = !state.canStart;
    el.remindLeads.hidden = !remind.on;
    el.remindLeadLabel.hidden = !remind.on;
    var chips = el.remindLeads.querySelectorAll(".nz-chip");
    for (var i = 0; i < chips.length; i++) {
      chips[i].classList.toggle("on", chips[i].dataset.value === String(remind.lead));
    }
  }

  function buildRemindChips() {
    REMIND_LEADS.forEach(function (minutes) {
      buildNoiseChip(el.remindLeads, minutes,
        minutes ? minutes + " min before" : "On the dot", null)
        .addEventListener("click", function () {
          if (remind.lead === minutes) return;
          remind.lead = minutes;
          remind.done = 0;
          saveRemind();
          renderRemind();
        });
    });
  }

  function renderAwakeLine() {
    var last = lastAwake();
    el.noiseAwake.hidden = !last;
    if (!last) return;
    el.noiseAwakeCount.textContent = last.played + " min of sound \u00b7 screen off for " +
      last.dark + " \u00b7 app running for " + last.darkAwake + " of those";
    el.noiseAwakeVerdict.textContent = readAwake(last);
    el.noiseAwakeWhy.textContent = describeAwakeEnd(last);
    el.noiseAwakeWhy.hidden = !el.noiseAwakeWhy.textContent;
  }

  // Which of the ways it can end this one was, and when. Asked for because
  // "it switches itself off" had four possible causes and no way to tell
  // them apart from the outside.
  function describeAwakeEnd(last) {
    var parts = [];
    if (last.why) {
      parts.push(NOISE_STOPPED_BY[last.why] +
        (last.at ? " at " + formatClockTime(new Date(last.at)) : "") + ".");
    }
    if (last.resumed) {
      parts.push("The phone paused it " + (last.resumed === 1 ? "once" : last.resumed + " times") +
        " along the way, and it carried on.");
    }
    return parts.join(" ");
  }

  // The tolerance is a share of the run, not a fixed minute: a minute short
  // of fifteen is a phone that missed nearly a sixteenth of them, and a
  // minute short of four hours is a phone that did the job. The first
  // version made that mistake and called a night it had kept almost perfectly
  // a night it had slowed down.
  function readAwake(last) {
    if (last.dark < 2) {
      return "The screen stayed on almost the whole time, so this says nothing " +
        "yet about a phone in a pocket. Try a run with it locked.";
    }
    if (last.darkAwake <= last.dark * 0.3) {
      return "This phone stops the app once the screen is off, so a reminder " +
        "while it is locked is not possible without a server.";
    }
    var behind = last.lag === null ? 0 : last.lag * 1000;
    if (behind <= NOISE_LAG_OK && last.darkAwake >= last.dark * 0.9) {
      return "This phone keeps the app running with the screen off, so a " +
        "reminder while it is locked would arrive on time.";
    }
    return "This phone slows the app down with the screen off, so a reminder " +
      (behind > NOISE_LAG_OK
        ? "would arrive up to " + formatDuration(behind) + " late."
        : "would arrive, but late.");
  }

  function chipStates(row, value) {
    var chips = row.querySelectorAll(".nz-chip");
    for (var i = 0; i < chips.length; i++) {
      chips[i].classList.toggle("on", chips[i].dataset.value === String(value));
    }
  }

  function renderNoise() {
    renderNoiseFab();
    renderNoiseScreen();
    renderCry();
    tellTheWatch(false);
  }

  function buildNoiseChip(row, value, label, note) {
    var chip = document.createElement("button");
    chip.type = "button";
    chip.className = "nz-chip";
    chip.dataset.value = String(value);
    var main = document.createElement("span");
    main.textContent = label;
    chip.appendChild(main);
    if (note) {
      var sub = document.createElement("span");
      sub.className = "nz-chip-note";
      sub.textContent = note;
      chip.appendChild(sub);
    }
    row.appendChild(chip);
    return chip;
  }

  function buildNoiseChips() {
    NOISE_SOUNDS.forEach(function (sound) {
      buildNoiseChip(el.noiseSounds, sound.id, sound.label, sound.note)
        .addEventListener("click", function () { pickNoise("sound", sound.id); });
    });
    NOISE_LEVELS.forEach(function (level) {
      buildNoiseChip(el.noiseLevels, level.id, level.label, null)
        .addEventListener("click", function () { pickNoise("level", level.id); });
    });
    NOISE_TIMERS.forEach(function (minutes) {
      buildNoiseChip(el.noiseTimers, minutes, minutes ? minutes + " min" : "No limit", null)
        .addEventListener("click", function () { pickNoise("timer", minutes); });
    });
    [["prev", el.noisePrev], ["next", el.noiseNext]].forEach(function (pair) {
      NOISE_BUTTONS.forEach(function (job) {
        buildNoiseChip(pair[1], job.id, job.label, null)
          .addEventListener("click", function () { pickNoise(pair[0], job.id); });
      });
    });
  }

  // Changing the sound or the volume while it is running means a different
  // file, so playback restarts. On noise that is inaudible, which is the one
  // place in this app where starting again from the top costs nothing.
  function pickNoise(field, value) {
    if (noise[field] === value) return;
    noise[field] = value;
    saveNoisePrefs(noise);
    // Which button does what is not in the file, so it is handed straight to
    // the phone. The other three are, so they mean a new file and starting
    // again — on noise that is inaudible, which is the one place in this app
    // where beginning again costs nothing.
    if (field === "next" || field === "prev") {
      if (noiseOn) describeNoiseToSystem();
    } else if (field === "timer" && noiseMusic) {
      // A song is not a file made to the timer's length, so a new timer is
      // simply a new time to stop — not a reason to start the song again.
      checkMusicTimer();
    } else if (noiseOn) {
      noiseStart();
    }
    if (field === "sound" && musicTrackFor(value)) prepareMusic(musicTrackFor(value).id);
    renderNoise();
  }

  // ---------- playing a song ----------

  // The sound is read out of IndexedDB ahead of the tap, so that play() is
  // called while the tap is still the reason for it: an iPhone refuses to
  // start sound a moment later, once the page has gone off to fetch it.
  var musicReady = { id: null, url: null, loading: null, loadingId: null };

  function prepareMusic(id) {
    if (musicReady.id === id && musicReady.url) return Promise.resolve(musicReady.url);
    if (musicReady.loading && musicReady.loadingId === id) return musicReady.loading;
    if (!window.indexedDB) return Promise.resolve(null);
    var loading = musicGet(id).then(function (rec) {
      if (musicReady.loadingId !== id) return null;
      musicReady.loading = null;
      musicReady.loadingId = null;
      if (!rec || !rec.buffer) return null;
      // The old one is let go only if nothing is still reading it.
      if (musicReady.url && noiseMusic !== musicReady.id) URL.revokeObjectURL(musicReady.url);
      musicReady.id = id;
      musicReady.url = URL.createObjectURL(new Blob([rec.buffer], { type: rec.type || "" }));
      return musicReady.url;
    }).catch(function () {
      if (musicReady.loadingId === id) {
        musicReady.loading = null;
        musicReady.loadingId = null;
      }
      return null;
    });
    musicReady.loading = loading;
    musicReady.loadingId = id;
    return loading;
  }

  function musicStart(track) {
    if (musicReady.id === track.id && musicReady.url) {
      musicPlay(track, musicReady.url);
      return;
    }
    // Not read yet — the first tap after the app opened, most likely. Worth
    // trying; if the phone has decided the tap is too long ago, it says so.
    prepareMusic(track.id).then(function (url) {
      if (!url) {
        showError("That song is no longer on this phone — add it again under Your music");
        return;
      }
      musicPlay(track, url);
    });
  }

  function musicPlay(track, url) {
    var player = el.noisePlayer;
    try {
      player.pause();
      // A lullaby is looped by the browser. The gap Safari leaves at the
      // join, which is why the noise never loops, is between the end of a
      // song and its beginning — where a gap belongs.
      player.loop = true;
      player.volume = 1;
      player.src = url;
      var started = player.play();
      if (started && started.catch) {
        started.catch(function () {
          if (noiseMusic !== track.id) return;
          noiseStop();
          showError("Couldn't start the song. Tap play again — and on an iPhone, check the ring/silent switch.");
        });
      }
    } catch (e) {
      showError("Couldn't start the song");
      return;
    }
    releaseNoiseFile();
    noiseMusic = track.id;
    noiseOn = true;
    startCountingAwake();
    describeNoiseToSystem();
    renderNoise();
  }

  function musicTimeUp() {
    return !!(noiseOn && noiseMusic && noise.timer && noiseAwake.startedAt &&
      Date.now() - noiseAwake.startedAt >= noise.timer * 60000);
  }

  // Once the time is up the loop is taken off, so the song ends where it
  // ends and the "ended" that follows is the timer going off. True when it
  // had to be stopped there and then.
  function checkMusicTimer() {
    if (!noiseOn || !noiseMusic) return false;
    var player = el.noisePlayer;
    var up = musicTimeUp();
    if (up && Date.now() - noiseAwake.startedAt >= noise.timer * 60000 + MUSIC_FINISH_MS) {
      noiseStop("timer");
      return true;
    }
    if (player.loop === up) player.loop = !up;
    return false;
  }

  // ---------- adding and removing songs ----------

  function musicNameFrom(fileName) {
    var name = String(fileName || "").replace(/\.[a-z0-9]{1,5}$/i, "")
      .replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
    if (name.length > 40) name = name.slice(0, 39).trim() + "…";
    return name || "Song";
  }

  function musicSizeLabel(bytes) {
    var mb = bytes / (1024 * 1024);
    return (mb >= 10 ? Math.round(mb) : mb.toFixed(1)) + " MB";
  }

  function musicLengthLabel(seconds) {
    if (!seconds || !isFinite(seconds)) return "";
    var whole = Math.round(seconds);
    var m = Math.floor(whole / 60);
    var sec = whole % 60;
    return m + ":" + (sec < 10 ? "0" : "") + sec;
  }

  function musicError(text) {
    el.musicError.textContent = text || "";
    el.musicError.hidden = !text;
  }

  // Whether this phone can play the file at all, found out by asking it to,
  // and how long the song is while it is at it. A file that will not load
  // is turned away here rather than kept and found silent at bedtime.
  function probeMusic(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var probe = document.createElement("audio");
      var done = false;
      function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(wait);
        probe.removeAttribute("src");
        try { probe.load(); } catch (e) { /* only tidying */ }
        URL.revokeObjectURL(url);
        resolve(result);
      }
      // Some phones are slow to read a long file; no answer is not a no.
      var wait = setTimeout(function () { finish({ ok: true, seconds: 0 }); }, MUSIC_PROBE_MS);
      probe.preload = "metadata";
      probe.addEventListener("loadedmetadata", function () {
        finish({ ok: true, seconds: isFinite(probe.duration) ? probe.duration : 0 });
      });
      probe.addEventListener("error", function () { finish({ ok: false }); });
      probe.src = url;
      try { probe.load(); } catch (e) { /* the timeout answers instead */ }
    });
  }

  function readFileBytes(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsArrayBuffer(file);
    });
  }

  var musicAdding = false;

  function addMusicFile(file) {
    musicError("");
    if (!file || musicAdding) return;
    if (!window.indexedDB) {
      musicError("This browser can't keep a song. Open the app from the Home Screen, or in Safari or Chrome.");
      return;
    }
    if (musicTracks.length >= MUSIC_MAX_TRACKS) {
      musicError("There's room for " + MUSIC_MAX_TRACKS + " songs. Remove one to add another.");
      return;
    }
    if (file.size > MUSIC_MAX_BYTES) {
      musicError("That file is " + musicSizeLabel(file.size) + ". A song of up to " +
        musicSizeLabel(MUSIC_MAX_BYTES) + " fits.");
      return;
    }
    if (file.type && file.type.indexOf("audio/") !== 0 && file.type.indexOf("video/") !== 0) {
      musicError("That isn't a sound file. An MP3 or M4A works on every phone.");
      return;
    }
    musicAdding = true;
    el.musicAdd.disabled = true;
    el.musicAdd.textContent = "Adding…";
    var id = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var track;
    probeMusic(file).then(function (probe) {
      if (!probe.ok) throw new Error("unplayable");
      track = { id: id, name: musicNameFrom(file.name), bytes: file.size,
        seconds: probe.seconds, type: file.type || "" };
      return readFileBytes(file);
    }).then(function (buffer) {
      return musicPut(id, buffer, file.type || "");
    }).then(function () {
      musicTracks.push(track);
      if (!saveMusicList()) {
        musicTracks.pop();
        musicDelete(id).catch(function () { /* tidied at the next start */ });
        return;
      }
      // Asked once there is something worth keeping: a phone short of room
      // may otherwise clear a site's storage without asking.
      try {
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      } catch (e) { /* kept either way, just less firmly */ }
      renderMusicChips();
      pickNoise("sound", MUSIC_PREFIX + id);
      showToast("Added: " + track.name);
    }).catch(function (e) {
      if (e && e.message === "unplayable") {
        musicError("This phone can't play that file. An MP3 or M4A works on every phone.");
      } else if (e && e.name === "QuotaExceededError") {
        musicError("There isn't room on this phone for that song.");
      } else {
        musicError("Couldn't add that song.");
      }
      musicDelete(id).catch(function () { /* nothing was kept */ });
    }).then(function () {
      musicAdding = false;
      el.musicAdd.disabled = false;
      el.musicAdd.textContent = "＋ Add a song from this phone";
      renderNoise();
    });
  }

  // Off the list at once, out of storage only once the undo has gone.
  function removeMusic(id) {
    var at = -1;
    for (var i = 0; i < musicTracks.length; i++) if (musicTracks[i].id === id) at = i;
    if (at < 0) return;
    var track = musicTracks[at];
    var wasChosen = noise.sound === MUSIC_PREFIX + id;
    if (noiseMusic === id) noiseStop("app");
    musicTracks.splice(at, 1);
    saveMusicList();
    if (wasChosen) {
      noise.sound = NOISE_DEFAULTS.sound;
      saveNoisePrefs(noise);
    }
    renderMusicChips();
    renderNoise();
    var restored = false;
    showToast("Removed: " + track.name, function () {
      restored = true;
      musicTracks.splice(Math.min(at, musicTracks.length), 0, track);
      saveMusicList();
      if (wasChosen) {
        noise.sound = MUSIC_PREFIX + id;
        saveNoisePrefs(noise);
      }
      renderMusicChips();
      renderNoise();
    });
    setTimeout(function () {
      if (restored) return;
      if (musicReady.id === id) {
        if (musicReady.url) URL.revokeObjectURL(musicReady.url);
        musicReady.id = null;
        musicReady.url = null;
      }
      musicDelete(id).catch(function () { /* tidied at the next start */ });
    }, UNDO_TIMEOUT + 1000);
  }

  // The songs sit in the Sound row with the noise, because choosing between
  // them is one choice: what plays when the corner button is tapped.
  function renderMusicChips() {
    var old = el.noiseSounds.querySelectorAll(".mu-chip");
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
    musicTracks.forEach(function (track) {
      var chip = buildNoiseChip(el.noiseSounds, MUSIC_PREFIX + track.id, track.name, "🎵 song");
      chip.classList.add("mu-chip");
      chip.addEventListener("click", function () { pickNoise("sound", MUSIC_PREFIX + track.id); });
    });
    chipStates(el.noiseSounds, noise.sound);
  }

  // Drawn again only when something in it has changed. The screen is redrawn
  // several times a second while a sound plays, and a button replaced under
  // a finger is a tap that never lands.
  var musicListDrawn = null;

  function renderMusicList() {
    var list = el.musicList;
    var key = JSON.stringify([musicTracks, noiseOn && noiseMusic]);
    if (key === musicListDrawn) return;
    musicListDrawn = key;
    list.innerHTML = "";
    if (!musicTracks.length) {
      var empty = document.createElement("p");
      empty.className = "mu-empty";
      empty.textContent = "No songs yet.";
      list.appendChild(empty);
      return;
    }
    musicTracks.forEach(function (track) {
      var playing = noiseOn && noiseMusic === track.id;
      var row = document.createElement("div");
      row.className = "mu-row" + (playing ? " playing" : "");
      row.dataset.id = track.id;
      var play = document.createElement("button");
      play.type = "button";
      play.className = "mu-play";
      play.textContent = playing ? "⏹" : "▶";
      play.setAttribute("aria-label", (playing ? "Stop " : "Play ") + track.name);
      play.addEventListener("click", function () {
        if (playing) {
          noiseStop("app");
          return;
        }
        if (noise.sound !== MUSIC_PREFIX + track.id) {
          noise.sound = MUSIC_PREFIX + track.id;
          saveNoisePrefs(noise);
        }
        noiseStart();
      });
      var body = document.createElement("div");
      body.className = "mu-body";
      var name = document.createElement("div");
      name.className = "mu-name";
      name.textContent = track.name;
      var meta = document.createElement("div");
      meta.className = "mu-meta";
      meta.textContent = [musicLengthLabel(track.seconds), musicSizeLabel(track.bytes)]
        .filter(Boolean).join(" · ");
      body.appendChild(name);
      body.appendChild(meta);
      var del = document.createElement("button");
      del.type = "button";
      del.className = "mu-del";
      del.textContent = "🗑";
      del.setAttribute("aria-label", "Remove " + track.name);
      del.addEventListener("click", function () { removeMusic(track.id); });
      row.appendChild(play);
      row.appendChild(body);
      row.appendChild(del);
      list.appendChild(row);
    });
  }

  el.musicAdd.addEventListener("click", function () {
    musicError("");
    el.musicFile.click();
  });

  el.musicFile.addEventListener("change", function () {
    var file = el.musicFile.files && el.musicFile.files[0];
    el.musicFile.value = "";
    addMusicFile(file);
  });

  buildNoiseChips();
  renderMusicChips();
  buildRemindChips();
  if (musicTrackFor(noise.sound)) prepareMusic(musicTrackFor(noise.sound).id);
  musicTidy();
  // Read in early, so the first sync rarely has to wait for it.
  if (syncConfig) loadArchiveIndex();

  el.remindStart.addEventListener("click", function () {
    if (!noiseOn) noiseStartSilent();
    renderRemind();
  });

  el.remindOn.addEventListener("change", function () {
    remind.on = el.remindOn.checked;
    remind.done = 0;
    saveRemind();
    // The ask has to ride on this tick of the checkbox: a phone will not open
    // that question for a page that was not asked to.
    if (remind.on && !remindAllowed()) askToNotify();
    renderRemind();
  });

  el.cryOn.addEventListener("change", function () {
    cry.on = el.cryOn.checked;
    saveCry();
    // The same rule as the nudge: the question has to ride on this tap.
    if (cry.on && !remindAllowed()) {
      askToNotify(function () {
        cry.on = false;
        saveCry();
        renderCry();
      });
    }
    renderCry();
  });

  el.cryBanner.addEventListener("click", function () {
    cry.dismissedAt = cry.lastAt;
    saveCry();
    renderCryBanner();
  });

  el.noiseOpenBtn.addEventListener("click", function () {
    showScreen("noise");
    renderNoise();
  });
  el.noiseBack.addEventListener("click", showMain);
  el.noisePlay.addEventListener("click", noiseToggle);

  // A tap toggles the sound; holding it opens the screen. The hold is a
  // shortcut and never the only way in — the same screen sits at the top of
  // the ⋯ menu, which is where it gets set up in daylight.
  var noiseHeld = null;
  var noiseWasHeld = false;

  function cancelNoiseHold() {
    if (noiseHeld) clearTimeout(noiseHeld);
    noiseHeld = null;
  }

  el.noiseFab.addEventListener("pointerdown", function () {
    noiseWasHeld = false;
    cancelNoiseHold();
    noiseHeld = setTimeout(function () {
      noiseWasHeld = true;
      noiseHeld = null;
      showScreen("noise");
      renderNoise();
    }, NOISE_HOLD_MS);
  });
  el.noiseFab.addEventListener("pointerup", cancelNoiseHold);
  el.noiseFab.addEventListener("pointercancel", cancelNoiseHold);
  el.noiseFab.addEventListener("pointerleave", cancelNoiseHold);
  el.noiseFab.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
  el.noiseFab.addEventListener("click", function () {
    if (noiseWasHeld) {
      noiseWasHeld = false;
      return;
    }
    noiseToggle();
  });

  // The only two things left to listen for. Neither is needed for the sound
  // to keep playing — that is the point of the file being the whole session —
  // and both are about keeping the screen honest about what is happening.
  el.noisePlayer.addEventListener("ended", function () { noiseStop("timer"); });
  // Heard the moment it happens, while the page is still awake to do
  // something about it: once the sound has stopped, a phone with its screen
  // off stops running the page soon after, and the next tick may be hours
  // away. A pause of our own has already turned noiseOn off, or has been
  // followed by play() before this is heard, so neither lands here.
  el.noisePlayer.addEventListener("pause", function () {
    if (!noiseOn || !el.noisePlayer.paused || el.noisePlayer.ended) return;
    noiseAwake.pausedAt = noiseAwake.pausedAt || Date.now();
    [1000, 4000, 15000].forEach(function (wait) { setTimeout(noiseResume, wait); });
  });
  el.noisePlayer.addEventListener("timeupdate", function () {
    if (checkMusicTimer()) return;
    renderNoise();
  });


  // ---------- ask an AI ----------

  // Counts for one calendar day, in the same shape the day headings already
  // use, so the summary agrees with what the parent can see in the log.
  function aiDayStats(dayStart, analysis) {
    var dayEnd = +daysOn(new Date(dayStart), 1);
    var out = { feeds: 0, fedMs: 0, fedCount: 0, fedMl: 0, mlCount: 0, bySource: {},
      nappies: 0, wet: 0, dirty: 0, sleepMs: 0 };
    liveEvents().forEach(function (e) {
      var t = +new Date(e.time);
      if (t < dayStart || t >= dayEnd) return;
      if (e.type === "feed") {
        out.feeds++;
        var mins = fedMinutesOf(e);
        if (mins !== null) {
          out.fedMs += mins * MS_MIN;
          out.fedCount++;
        }
        // A bottle answers in millilitres and the breast in minutes, so the two
        // are counted apart. Adding them would make a number that means nothing.
        var ml = fedMlOf(e);
        if (ml !== null) {
          out.fedMl += ml;
          out.mlCount++;
        }
        var source = fedWithOf(e);
        if (source) out.bySource[source] = (out.bySource[source] || 0) + 1;
      }
      if (e.type !== "diaper") return;
      out.nappies++;
      var kind = nappyOf(e);
      if (kind === "wet" || kind === "both") out.wet++;
      if (kind === "dirty" || kind === "both") out.dirty++;
    });
    out.sleepMs = sleepMsInRange(analysis, dayStart, dayEnd, Date.now());
    return out;
  }

  // The latest reading of each kind, with the one before it for direction.
  // Growth belongs on a centile chart, so this states the numbers and leaves
  // the reading of them alone.
  function aiMeasureLines() {
    var lines = [];
    MEASURE_ORDER.forEach(function (type) {
      if (MEASURES[type].freeform) return;
      var list = measurementsOf(type);
      if (!list.length) return;
      var last = list[list.length - 1];
      var line = MEASURES[type].label + ": " +
        formatMeasure(type, measureValueOf(last)) + " on " + formatDateHeader(new Date(last.time));
      if (list.length > 1) {
        var prev = list[list.length - 2];
        line += " (was " + formatMeasure(type, measureValueOf(prev)) +
          " on " + formatDateHeader(new Date(prev.time)) + ")";
      }
      lines.push(line);
    });
    // Freeform readings are unbounded — a parent could name fifty of them —
    // and a prompt is not the place to discover that.
    knownMeasureLabels().slice(0, AI_MAX_FREEFORM).forEach(function (known) {
      var list = measurementsOf("other", known.label);
      if (!list.length) return;
      var last = list[list.length - 1];
      lines.push(known.label + ": " + formatMeasure("other", measureValueOf(last), known.unit) +
        " on " + formatDateHeader(new Date(last.time)));
    });
    return lines;
  }

  // Gaps inside the chosen window only. The forecast's own figure is the median
  // of the last five across all of history, which answers a different question
  // — what to expect next — and would quietly contradict the days listed above
  // it. Anything under ten minutes is a double tap, not a feed.
  function aiGaps(kind, sinceMs) {
    var asc = sortedByTimeAsc(eventsOfKind(kind).filter(function (e) {
      return +new Date(e.time) >= sinceMs;
    }));
    var gaps = [];
    for (var i = 1; i < asc.length; i++) {
      var ms = +new Date(asc[i].time) - +new Date(asc[i - 1].time);
      if (ms >= MIN_VALID_INTERVAL) gaps.push({ ms: ms, startedAt: new Date(asc[i - 1].time) });
    }
    return gaps;
  }

  function aiGapLine(label, gaps) {
    if (!gaps.length) return "";
    var lengths = gaps.map(function (g) { return g.ms; });
    var shortest = Math.min.apply(null, lengths);
    var longest = Math.max.apply(null, lengths);
    var line = label + ": typically " + formatDuration(median(lengths));
    // One number is a summary; three are a picture, and the spread is what
    // tells a stranger whether the routine is settled or all over the place.
    if (longest > shortest) {
      line += " (shortest " + formatDuration(shortest) + ", longest " + formatDuration(longest) + ")";
    }
    return line;
  }

  // The number every parent actually wants: the longest stretch they got at
  // night. Defined by when the gap began so a 3am feed cannot be counted as
  // the start of a daytime one.
  function aiNightGap(gaps) {
    var best = 0;
    gaps.forEach(function (g) {
      var hour = g.startedAt.getHours();
      if (hour >= AI_NIGHT_FROM || hour < AI_NIGHT_TO) best = Math.max(best, g.ms);
    });
    return best;
  }

  function aiLongestSleep(analysis, sinceMs) {
    var best = 0;
    analysis.sessions.forEach(function (session) {
      if (session.endMs < sinceMs) return;
      best = Math.max(best, session.endMs - Math.max(session.startMs, sinceMs));
    });
    return best;
  }

  // Where the plan says the next few will fall, and what that would make of
  // today. Without this an assistant reads six feeds at teatime as a finished
  // day; with it, the same six plus three still to come is plainly a normal
  // day in progress. Clearly labelled as the plan rather than as data — it is
  // arithmetic on an interval the parent set, not a prediction of the baby.
  function aiExpectedLine(kind, label) {
    var forecast = computeForecast(kind);
    if (!forecast.hasData) return null;
    var gapMs = forecast.plannedMin * MS_MIN;
    if (gapMs <= 0) return null;

    var now = Date.now();
    var midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    var endOfDay = +daysOn(midnight, 1);

    // A plan left far behind — nothing logged since yesterday — would otherwise
    // print times in the past. Stepped forward by arithmetic rather than by a
    // loop: a 10-minute interval and a log a year stale is half a million
    // iterations on somebody's phone.
    var at = +forecast.nextTime;
    if (at < now) at += Math.ceil((now - at) / gapMs) * gapMs;

    var times = [];
    for (var i = 0; i < AI_EXPECTED_AHEAD; i++) {
      var cursor = at + i * gapMs;
      times.push(formatClockTime(new Date(cursor)) + (cursor >= endOfDay ? " tomorrow" : ""));
    }
    // Counted, not listed: three shown is enough to read the rhythm, but a
    // long evening holds more than three and the total has to say so.
    var beforeMidnight = at >= endOfDay ? 0 : Math.ceil((endOfDay - at) / gapMs);

    return { label: label, times: times, stillToCome: beforeMidnight, everyMs: gapMs };
  }

  // A digest, not the log itself: a fortnight of raw entries would neither fit
  // in a link nor read any better once it got there.
  function aiSummary(days) {
    var prefs = loadAiPrefs();
    var analysis = analyzeSleep();
    var typed = loadName().trim();
    var who = (prefs.name && typed) ? typed : "the baby";
    var out = [];

    out.push(who === "the baby" ? "Baby log" : who + " — log");
    var ageDays = ageDaysAt(Date.now());
    if (ageDays !== null) out.push("Age: " + formatAge(ageDays));
    out.push("");

    var feedingOn = feedingOption(loadFeeding());
    if (feedingOn && feedingOn.summary) out.push("Fed: " + feedingOn.summary);
    out.push("");

    var now = new Date();
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var elapsedMs = +now - +today;
    var since = +daysOn(today, -(days - 1));

    // The mistake this exists to prevent: an assistant reads "6 feeds" against
    // a 24-hour guide and tells a frightened parent their newborn is
    // underfed, when the day is half over. Said before the numbers, in the
    // plainest words available.
    out.push("It is now " + formatClockTime(now) + " on " + formatDateHeader(now) +
      " (" + describeZone() + "), so today " +
      "is " + formatDuration(elapsedMs) + " old out of 24h and today's line below is a part " +
      "day, not a whole one. Do not measure it against a whole-day figure and do not call it " +
      "low because the day has not finished — compare it with the same stretch of an earlier " +
      "day, or read the complete days instead.");
    out.push("");

    var counted = 0;
    // Two tallies, because they answer different questions. `totals` is only
    // ever complete days, since a rate per day computed over a part day is
    // simply wrong. `everything` is every day shown, for the figures that are
    // per feed or a proportion, which a part day does not distort.
    var totals = { feeds: 0, nappies: 0, wet: 0, dirty: 0, sleepMs: 0, fedMs: 0, fedMl: 0 };
    var everything = { feeds: 0, fedMs: 0, fedCount: 0, fedMl: 0, mlCount: 0, bySource: {} };
    var shown = 0;
    var todayStats = { feeds: 0, nappies: 0 };
    for (var i = 0; i < days; i++) {
      var dayStart = +daysOn(today, -i);
      var stats = aiDayStats(dayStart, analysis);
      if (!stats.feeds && !stats.nappies && !stats.sleepMs) continue;
      shown++;
      if (i === 0) todayStats = stats;
      everything.feeds += stats.feeds;
      everything.fedMs += stats.fedMs;
      everything.fedCount += stats.fedCount;
      everything.fedMl += stats.fedMl;
      everything.mlCount += stats.mlCount;
      FEED_SOURCES.forEach(function (source) {
        if (stats.bySource[source.id]) {
          everything.bySource[source.id] =
            (everything.bySource[source.id] || 0) + stats.bySource[source.id];
        }
      });
      // Today is reported but never averaged. A part day in the mean drags
      // every figure below what the parent is actually doing.
      if (i > 0) {
        counted++;
        totals.feeds += stats.feeds;
        totals.fedMs += stats.fedMs;
        totals.fedMl += stats.fedMl;
        totals.nappies += stats.nappies;
        totals.wet += stats.wet;
        totals.dirty += stats.dirty;
        totals.sleepMs += stats.sleepMs;
      }
      var feedPart = stats.feeds + (stats.feeds === 1 ? " feed" : " feeds");
      var feedDetail = [];
      if (stats.fedMs) feedDetail.push(formatDuration(stats.fedMs) + " feeding");
      if (stats.fedMl) feedDetail.push(stats.fedMl + " ml taken");
      if (feedDetail.length) feedPart += " (" + feedDetail.join(", ") + ")";
      var parts = [feedPart];
      var nappies = stats.nappies + (stats.nappies === 1 ? " nappy" : " nappies");
      if (stats.wet || stats.dirty) nappies += " (" + stats.wet + " wet, " + stats.dirty + " dirty)";
      parts.push(nappies);
      parts.push(formatDuration(stats.sleepMs) + " sleep");
      out.push((i === 0
        ? "PART DAY — today, " + formatDuration(elapsedMs) + " in of 24h"
        : formatDateHeader(new Date(dayStart)) + " (complete day)") +
        ": " + parts.join(", "));
    }
    if (!shown) {
      out.push("Nothing logged in this period.");
      return out.join("\n");
    }
    // Said straight after the day lines, where the part-day number is still in
    // view and the wrong conclusion is still available to draw.
    var expected = [];
    [["feed", "feeds", todayStats.feeds], ["diaper", "nappies", todayStats.nappies]]
      .forEach(function (pair) {
        var line = aiExpectedLine(pair[0], pair[1]);
        if (!line) return;
        var text = "Next " + pair[1] + " due on the plan (every " +
          formatDuration(line.everyMs) + "): " + line.times.join(", ") + ".";
        if (line.stillToCome) {
          text += " That is " + line.stillToCome + " more before midnight, which would make " +
            "about " + (pair[2] + line.stillToCome) + " " + pair[1] + " for the whole of today.";
        } else {
          text += " None before midnight.";
        }
        expected.push(text);
      });
    if (expected.length) {
      out.push("");
      expected.forEach(function (line) { out.push(line); });
    }

    out.push("");
    if (!counted) {
      out.push("No complete day to average yet — everything above is today, and today is not " +
        "over. Nothing here can be read as a daily rate.");
    } else {
      // Averaged over the complete days that have anything in them, not over
      // the period asked for: three days inside a fortnight is three days.
      out.push("Across the " + counted + " complete " + (counted === 1 ? "day" : "days") +
        " above, today excluded:");
      out.push("Feeds: " + totals.feeds + " in total, " + perDay(totals.feeds, counted) + " a day");
      out.push("Nappies: " + totals.nappies + " in total, " + perDay(totals.nappies, counted) +
        " a day — " + totals.wet + " wet, " + totals.dirty + " dirty");
      out.push("Sleep: " + formatDuration(Math.round(totals.sleepMs / counted)) + " a day on average");
    }

    var feedGaps = aiGaps("feed", since);
    var nappyGaps = aiGaps("diaper", since);
    var feedLine = aiGapLine("Gap between feeds", feedGaps);
    var nappyLine = aiGapLine("Gap between nappies", nappyGaps);
    if (feedLine) out.push(feedLine);
    if (nappyLine) out.push(nappyLine);

    var night = aiNightGap(feedGaps);
    if (night) {
      out.push("Longest gap between feeds overnight (one beginning between " +
        AI_NIGHT_FROM + ":00 and 0" + AI_NIGHT_TO + ":00): " + formatDuration(night));
    }
    var longestSleep = aiLongestSleep(analysis, since);
    if (longestSleep) out.push("Longest single sleep: " + formatDuration(longestSleep));
    aiGoingDownLines(since).forEach(function (line) { out.push(line); });

    // Only worth a line when the log actually distinguishes them: a purely
    // breastfed baby has already said so on the "Fed:" line above.
    var sourceParts = [];
    FEED_SOURCES.forEach(function (source) {
      if (everything.bySource[source.id]) {
        sourceParts.push(everything.bySource[source.id] + " " + source.label.toLowerCase());
      }
    });
    if (sourceParts.length > 1) out.push("Feeds by source: " + sourceParts.join(", "));

    out.push("");
    if (everything.fedCount) {
      var feedingLine = "Time feeding: " +
        formatDuration(Math.round(everything.fedMs / everything.fedCount)) + " a feed";
      if (counted) {
        feedingLine += ", " + formatDuration(Math.round(totals.fedMs / counted)) +
          " a day over the complete days";
      }
      if (everything.fedCount < everything.feeds) {
        feedingLine += " — recorded for " + everything.fedCount + " of the " +
          everything.feeds + " feeds";
      }
      out.push(feedingLine);
    } else {
      // Said plainly, because a model asked how long a feed lasts will
      // otherwise assume the log simply forgot to mention it.
      out.push("How long each feed took was not recorded.");
    }
    // This line used to say flatly that volume is never recorded. A bottle can
    // now be logged in millilitres, so saying so would be a lie about the log
    // in front of it — and a model told "never" will reason around the figures
    // it can see rather than from them.
    if (everything.mlCount) {
      var mlLine = "Taken by bottle: " + everything.fedMl + " ml";
      if (everything.mlCount < everything.feeds) {
        mlLine += ", measured on " + everything.mlCount + " of the " +
          everything.feeds + " feeds — the rest were at the breast, or the " +
          "amount was not written down";
      }
      if (counted && totals.fedMl) {
        mlLine += ". Over the complete days that is about " +
          Math.round(totals.fedMl / counted) + " ml a day";
      }
      out.push(mlLine + ".");
    } else {
      out.push("How much was taken is not recorded here: a bottle can be logged " +
        "in millilitres, but none of these were.");
    }

    var measures = aiMeasureLines();
    if (measures.length) {
      out.push("");
      measures.forEach(function (line) { out.push(line); });
    }

    var freezer = milkSummaryLines();
    if (freezer.length) {
      out.push("");
      freezer.forEach(function (line) { out.push(line); });
    }

    var diary = journalSummaryLines();
    if (diary.length) {
      out.push("");
      diary.forEach(function (line) { out.push(line); });
    }

    // What is coming, so "what should I ask on Thursday" has something to
    // work with. Only the near future: a jab due in eight months is not what
    // the question is about.
    var upcoming = [];
    var horizon = Date.now() + AI_PLAN_HORIZON;
    sortedPlans().forEach(function (plan) {
      var start = planStart(plan);
      if (start < Date.now() - MS_DAY || start > horizon) return;
      if (upcoming.length >= AI_MAX_PLANS) return;
      upcoming.push(planWhen(plan) + " — " + plan.title +
        (plan.place ? ", " + plan.place : "") +
        (plan.note ? " (" + plan.note + ")" : ""));
    });
    if (upcoming.length) {
      out.push("");
      out.push("Coming up:");
      upcoming.forEach(function (line) { out.push(line); });
    }

    return out.join("\n");
  }

  // How she was put down, counted over the days shown: only sleeps where
  // somebody said, and said as such, so a model does not read "rocked 2" as
  // two of every sleep.
  function aiGoingDownLines(since) {
    var out = [];
    var noted = 0;
    var how = {};
    var marks = {};
    liveEvents().forEach(function (e) {
      if (e.type !== "sleep_start" || +new Date(e.time) < since) return;
      var hs = howOf(e);
      var m = marksOf(e);
      if (!hs.length && !m.length) return;
      noted++;
      hs.forEach(function (id) { how[id] = (how[id] || 0) + 1; });
      m.forEach(function (id) { marks[id] = (marks[id] || 0) + 1; });
    });
    var goals = routineGoals();
    if (goals.length) {
      out.push("Our goals, most important first: " + goals.map(function (g, i) {
        var bits = [];
        if (g.status !== "active") bits.push(g.status);
        if (g.target) bits.push("aiming for: " + g.target);
        if (g.start) bits.push("since " + g.start + (g.review ? ", review " + g.review : ""));
        return (i + 1) + ". " + g.title + (bits.length ? " (" + bits.join("; ") + ")" : "");
      }).join("; "));
      goals.forEach(function (g) {
        if (g.status !== "active" || !g.plan.length) return;
        out.push("Plan for " + g.title + ": " + g.plan.map(function (st) {
          return (st.at ? st.at + " " : "") + st.text;
        }).join("; "));
      });
    }
    if (!noted) return out;
    var parts = [];
    SETTLE_HOW.forEach(function (h) { if (how[h.id]) parts.push(h.label.toLowerCase() + " " + how[h.id]); });
    SETTLE_MARKS.forEach(function (m) { if (marks[m.id]) parts.push(m.label.toLowerCase() + " " + marks[m.id]); });
    out.push("How she went down, on the " + noted + " sleeps where it was noted: " + parts.join(", "));
    return out;
  }

  // The question goes last so it is the freshest thing the model reads, and
  // the framing goes first so it knows what the numbers are before it sees
  // them. The line about not being a doctor is not decoration: this is a log
  // of a newborn, and the questions asked of it will be medical-shaped.
  function aiPrompt(days, question) {
    var asked = cleanText(question, AI_MAX_QUESTION) || AI_FALLBACK_QUESTION;
    return "I keep a log of my baby's feeds, nappies and sleep — here is a summary of it. " +
      "Answer briefly and in plain language. You cannot examine my baby and you are not my " +
      "doctor: if something here looks worth a professional's eye, say so and tell me to ring " +
      "a midwife, health visitor or doctor rather than guessing at it.\n\n" +
      "--- summary ---\n" + aiSummary(days) + "\n--- end of summary ---\n\n" +
      "My question: " + asked;
  }

  function aiDays() {
    var days = parseInt(el.aiRange.value, 10);
    return isFinite(days) && days > 0 ? days : AI_DEFAULT_DAYS;
  }

  function aiCurrentPrompt() {
    return aiPrompt(aiDays(), el.aiQuestion.value);
  }

  function aiUrlFor(target, text) {
    var joiner = target.url.indexOf("?") >= 0 ? "&" : "?";
    var full = target.url + joiner + target.param + "=" + encodeURIComponent(text);
    return full.length <= AI_URL_LIMIT ? full : target.url;
  }

  function aiFitsInLink(text) {
    for (var i = 0; i < AI_TARGETS.length; i++) {
      if (aiUrlFor(AI_TARGETS[i], text) === AI_TARGETS[i].url) return false;
    }
    return true;
  }

  function renderAiPreview() {
    var text = aiCurrentPrompt();
    el.aiPreview.value = text;
    el.aiSize.textContent = describeSize(text.length) + " · " + (aiFitsInLink(text)
      ? "copied when you tap, and short enough to ride in the link as well"
      : "copied when you tap — too long for the link, so paste it into the chat");
  }

  function renderAiChips() {
    el.aiChips.innerHTML = "";
    AI_SUGGESTIONS.forEach(function (question) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "ai-chip";
      chip.textContent = question;
      chip.addEventListener("click", function () {
        el.aiQuestion.value = question;
        renderAiPreview();
      });
      el.aiChips.appendChild(chip);
    });
  }

  // Copy first, open second, and copy every time.
  //
  // The link still carries the question where the service reads it off the
  // address, but that stopped being something to rely on. Tapped on a phone,
  // one of these links opens the company's own app rather than a browser tab,
  // and the app takes the address without the question on the end of it — so
  // the parent lands in an empty chat with an empty clipboard, having watched
  // the app promise it was sending something. Nothing here broke; the
  // assumption underneath it did. The clipboard is now the path that always
  // works and the parameter is the bonus on top of it.
  //
  // The copy goes first because it has to happen while this document still has
  // focus. Ask for the clipboard after a new window has taken focus and some
  // browsers refuse outright, and refuse the old selection fallback with it.
  // Both calls stay in the tap itself: a window asked for later is a pop-up as
  // far as Safari is concerned.
  function askAi(target) {
    var text = aiCurrentPrompt();
    var copying = copyText(text);
    var opened = window.open(aiUrlFor(target, text), "_blank", "noopener");
    copying.then(function (ok) {
      if (!opened) {
        showToast(ok
          ? "Copied — open " + target.label + " yourself and paste it"
          : "Your browser blocked the new tab — copy it from the box above");
      } else {
        showToast(ok
          ? "Copied as well — if " + target.label + " opens empty, just paste"
          : "If " + target.label + " opens empty, copy it from the box above");
      }
    });
  }

  function renderAiTargets() {
    el.aiTargets.innerHTML = "";
    AI_TARGETS.forEach(function (target) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "data-btn ai-target";
      btn.textContent = "Ask " + target.label + " →";
      btn.addEventListener("click", function () { askAi(target); });
      el.aiTargets.appendChild(btn);
    });
  }

  function renderAiPrefs() {
    var prefs = loadAiPrefs();
    el.aiEnabled.checked = prefs.on;
    el.aiUseName.checked = prefs.name;
    el.aiUseJournal.checked = prefs.journal;
    el.aiRow.hidden = !prefs.on;
  }

  function openAi() {
    // Nothing to summarise means nothing worth sending, and the same guard the
    // exports use says so without opening a screen full of blanks.
    if (guardEmpty()) return;
    renderAiChips();
    renderAiPreview();
    showScreen("ai");
  }

  el.aiEnabled.addEventListener("change", function () {
    var prefs = loadAiPrefs();
    prefs.on = el.aiEnabled.checked;
    saveAiPrefs(prefs);
    renderAiPrefs();
  });

  el.aiUseName.addEventListener("change", function () {
    var prefs = loadAiPrefs();
    prefs.name = el.aiUseName.checked;
    saveAiPrefs(prefs);
  });

  el.aiUseJournal.addEventListener("change", function () {
    var prefs = loadAiPrefs();
    prefs.journal = el.aiUseJournal.checked;
    saveAiPrefs(prefs);
    renderAiPreview();
  });

  el.aiOpen.addEventListener("click", openAi);
  el.aiBack.addEventListener("click", showMain);
  el.aiQuestion.addEventListener("input", renderAiPreview);
  el.aiRange.addEventListener("change", renderAiPreview);

  // The share menu is the one road into the assistants' own apps that keeps
  // the text. A page cannot type into another app, and a link that opens one
  // arrives with its question stripped off — but each of them takes text from
  // the share menu straight into a new message, waiting to be sent. Only
  // offered where the phone has that menu; everywhere else the links stay.
  var aiCanShare = typeof navigator.share === "function";
  el.aiShare.hidden = !aiCanShare;
  el.aiShareHint.hidden = !aiCanShare;
  el.aiShare.addEventListener("click", function () {
    var text = aiCurrentPrompt();
    var sharing;
    try {
      sharing = navigator.share({ text: text });
    } catch (e) {
      sharing = Promise.reject(e);
    }
    sharing.catch(function (err) {
      // Closing the menu is a choice, not a failure.
      if (err && err.name === "AbortError") return;
      copyText(text).then(function (ok) {
        showToast(ok ? "Couldn't open the share menu — copied instead, so paste it"
          : "Couldn't open the share menu — copy it from the box above");
      });
    });
  });

  el.aiCopy.addEventListener("click", function () {
    copyText(aiCurrentPrompt()).then(function (ok) {
      showToast(ok ? "Copied — paste it wherever you like" : "Couldn't copy — select it from the box above");
    });
  });

  // ---------- helper ----------

  // Questions about the app and the log, answered on the phone with nothing
  // generated: the answers about the app are written out below, and the ones
  // about the log are the handover screen's own sentences. It replaced a small
  // AI model that ran in the browser (versions 110 to 113), which on a 4 GB
  // iPhone either closed the page or made up numbers. A wrong answer here can
  // only be the wrong entry picked, and the entry it picked is named in it.
  //
  // `words` are matched against the question by their first letters, which
  // copes with Russian endings (кормление, кормления, кормил) and English
  // ones (feed, feeds, feeding) without a dictionary. `go` is where the Open
  // button takes you: a button to press, or something on the main screen or
  // in Settings to scroll to and light up.
  var HELPER_TOPICS = [
    { id: "feed", data: "feed",
      words: "feed feeds fed ate eat eaten bottle breast кормил кормлен корм покормила покормил покормили ел ела ели поел поела кушал кушала грудь бутылочк смесь" },
    { id: "nappy", data: "nappy",
      words: "nappy nappies diaper diapers wee poo poop wet dirty подгузник памперс какал какала писал писала пописал покакал стул" },
    { id: "sleep", data: "sleep",
      words: "sleep slept asleep nap naps awake woke спал спала сон спит уснул уснула заснул заснула проснулся проснулась бодрствует дрем" },
    { id: "next", data: "next",
      words: "next due upcoming soon следующ дальше скоро пора" },
    { id: "today", data: "today",
      words: "summary overview going status day итог сводк *дела день" },
    { id: "age", data: "age",
      words: "*old *age weeks months *возраст недель месяцев лет" },
    { id: "weight", data: "weight",
      words: "weight weigh weighs grams kilos вес весит взвешив грамм килограмм" },

    { id: "backdate", title: { en: "Logging something you forgot", ru: "Записать забытое или поменять время" }, go: { main: "manualToggle" },
      words: "*forgot *earlier later time *backdate past *missed *забыл *забыла *раньше позже время прошл *пропустил вчера",
      en: "Right after a tap, the card has a time wheel — wind it back. For anything older, or on another day, use Add or edit an entry on the main screen and set the date and time it really happened.",
      ru: "Сразу после нажатия в карточке есть колесо времени — прокрутите его назад. Для более старых записей или другого дня используйте «Add or edit an entry» на главном экране и укажите настоящие дату и время." },
    { id: "log-feed", title: { en: "Logging a feed", ru: "Записать кормление" }, go: { main: "btnFeed" },
      words: "feed feeding log record bottle breast side кормлен корм записать отметить грудь бутылочк сторон",
      en: "Tap Feed on the main screen the moment it starts — that one tap is the whole job. If the baby is set as breastfed, the button splits into L | R: tap the side. The card that opens lets you change the side, the length, or how many millilitres from a bottle.",
      ru: "Нажмите «Feed» на главном экране, когда кормление началось, — одного нажатия достаточно. Если в настройках указано грудное вскармливание, кнопка делится на L | R: нажмите нужную сторону. В открывшейся карточке можно поменять сторону, длительность или сколько миллилитров из бутылочки." },
    { id: "log-nappy", title: { en: "Logging a nappy", ru: "Записать подгузник" }, go: { main: "btnDiaper" },
      words: "nappy diaper change log wee poo подгузник памперс смена сменить записать отметить",
      en: "Tap Nappy on the main screen. The card that opens asks what was in it — wee, poo, both or dry. Answering is optional.",
      ru: "Нажмите «Nappy» на главном экране. В карточке можно отметить, что было в подгузнике: пописал, покакал, оба или сухой. Это необязательно." },
    { id: "log-sleep", title: { en: "Logging sleep", ru: "Записать сон" }, go: { main: "btnSleep" },
      words: "sleep nap asleep wake woke log сон уснул заснул проснулся записать отметить",
      en: "Sleep is a toggle: tap it when the baby goes down and it turns into Wake up; tap it again when they wake, and the app works out how long they slept.",
      ru: "«Sleep» работает как переключатель: нажмите, когда малыш уснул, — кнопка станет «Wake up». Нажмите ещё раз, когда проснётся, и приложение посчитает, сколько он спал." },
    { id: "combo", title: { en: "Woke, nappy and feed in one tap", ru: "Проснулся, подгузник и кормление одним нажатием" }, go: { main: "btnWakeChangeFeed" },
      words: "combo three once together sequence woke nappy feed tap три сразу одной вместе последовательн нажатием",
      en: "While the baby is asleep, Woke → nappy change → feeding sits below the three buttons and logs all three at once: a wake-up ten minutes ago, a nappy five minutes ago and a feed now. Undo removes all three. It is hidden while the baby is awake, so it cannot be hit just after logging a wake-up. It never turns on any sound.",
      ru: "Пока ребёнок спит, под тремя кнопками есть «Woke → nappy change → feeding»: одно нажатие записывает пробуждение 10 минут назад, подгузник 5 минут назад и кормление сейчас. «Undo» отменяет все три. Когда ребёнок не спит, кнопка скрыта, чтобы её нельзя было задеть сразу после отметки «проснулся». Звук при этом не включается." },
    { id: "edit", title: { en: "Fixing or deleting an entry", ru: "Исправить или удалить запись" }, go: { main: "logToggle" },
      words: "*edit *delete *remove *mistake undo wrong *fix change correct *удалить *удалит *исправить *ошибк *ошиблась *ошибся отменить отмена поменять изменить неправильн",
      en: "Open Show history on the main screen and tap the entry: you can change its type, time or details, or delete it. A delete gives you seven seconds to undo.",
      ru: "Откройте «Show history» на главном экране и нажмите на запись: можно поменять тип, время, детали или удалить. После удаления есть 7 секунд, чтобы отменить." },
    { id: "history", title: { en: "History", ru: "История записей" }, go: { main: "logToggle" },
      words: "history log list past entries yesterday история журнал список записи вчера прошлые",
      en: "Show history on the main screen lists every entry by day — today and yesterday open, older days a tap away. Each day's heading totals its feeds, nappies and sleep.",
      ru: "«Show history» на главном экране показывает все записи по дням: сегодня и вчера раскрыты, более старые — по нажатию. В заголовке дня — итоги кормлений, подгузников и сна." },
    { id: "measure", title: { en: "Weight, length, temperature", ru: "Вес, рост, температура" }, go: { main: "measureToggle" },
      words: "weight length height head *temperature measure measurement centile вес рост *температур голов окружност измерен замер",
      en: "Measurements, on the main screen, holds weight, length, head circumference and temperature, plus anything else with a number. Weight shows in kg and in pounds and ounces, with the change since last time.",
      ru: "Раздел «Measurements» на главном экране: вес, рост, окружность головы, температура и любые другие измерения. Вес показывается в кг и в фунтах, с изменением с прошлого раза." },
    { id: "note", title: { en: "Notes and photos", ru: "Заметки и фото" }, go: { main: "measureToggle" },
      words: "note notes photo picture rash album заметк фото фотограф сыпь альбом",
      en: "Measurements → Add note is for anything that isn't a number, such as a rash. A photo never lives in the app; paste a link to a shared album instead. The album's link can be saved in Settings.",
      ru: "Measurements → «Add note» — для всего, что не число, например сыпь. Фото в приложении не хранятся: вставьте ссылку на общий альбом. Ссылку на альбом можно сохранить в настройках." },
    { id: "noise", title: { en: "White noise", ru: "Белый шум" }, go: { click: "noiseOpen" },
      words: "white noise sound shush rain play белый шум звук шшш дождь",
      en: "White noise is 🔊 in the top bar. Pick a sound and press play; it keeps going with the screen off. Nothing in the app ever starts it by itself.",
      ru: "Белый шум — 🔊 вверху. Выберите звук и нажмите play; он играет и с выключенным экраном. Сам по себе он никогда не включается." },
    { id: "music", title: { en: "Your own music", ru: "Своя музыка" }, go: { click: "noiseOpen" },
      words: "*music *song *songs *lullaby brahms mp3 upload loop *музык песн колыбельн брамс загрузить трек мелоди",
      en: "🔊 in the top bar → Your music → Add a song: pick an MP3 or M4A on the phone. It joins the sounds under Sound and plays on a loop; once it is chosen, the 🔈 button on the main screen starts it with one tap. The song stays on this phone only — never synced, exported or shared.",
      ru: "🔊 вверху → «Your music» → «Add a song»: выберите MP3 или M4A на телефоне. Песня появится среди звуков в «Sound» и играет по кругу; если она выбрана, кнопка 🔈 на главном экране включает её одним нажатием. Песня хранится только на этом телефоне — не синхронизируется, не экспортируется и никуда не отправляется." },
    { id: "remind", title: { en: "The wake-window reminder", ru: "Напоминание о времени бодрствования" }, go: { click: "routineOpen" },
      words: "remind reminder alarm nudge standby notification wake window напомин будильник уведомлен standby",
      en: "The reminder lives on ⏰ Daily routine, behind ⋯. It needs Standby — silent playback that keeps the app awake — which only starts when you turn it on there.",
      ru: "Напоминание находится в ⏰ Daily routine (меню ⋯). Ему нужен Standby — беззвучное воспроизведение, которое не даёт приложению уснуть. Включается только вручную, там же." },
    { id: "routine", title: { en: "Daily routine", ru: "Режим дня" }, go: { click: "routineOpen" },
      words: "*routine schedule timetable day naps *режим *распорядок расписан дня",
      en: "Daily routine, behind ⋯ in the top bar, is the day by the clock: when each sleep starts and ends, and where the feeds fall. Switched on, the main screen says what comes next and how long the baby has been awake against it.",
      ru: "Daily routine в меню ⋯ вверху — режим дня по часам: когда начинается и заканчивается каждый сон и где кормления. Если включить, на главном экране будет видно, что дальше и сколько малыш уже бодрствует." },
    { id: "intervals", title: { en: "How often feeds are due", ru: "Как часто кормить по плану" }, go: { settings: "intervalFeed" },
      words: "*interval *intervals hours gap planned *often *due *интервал каждые часа промежуток *часто",
      en: "Settings → Planned intervals sets how far apart feeds, nappies and sleeps are expected — three hours by default. What's next on the main screen counts from those.",
      ru: "Settings → «Planned intervals» — через сколько ждать кормление, подгузник и сон (по умолчанию 3 часа). От них считается «What's next» на главном экране." },
    { id: "night", title: { en: "When the night starts", ru: "Когда начинается ночь" }, go: { settings: "nightStart" },
      words: "night evening morning starts ends ночь вечер утро начинается заканчивается",
      en: "Settings, beside the planned intervals, sets where the night starts and ends. The Nights chart and the routine's day-or-night split both follow it.",
      ru: "В настройках рядом с интервалами задаётся, когда начинается и заканчивается ночь. По ней считаются ночи в статистике и режим дня." },
    { id: "stats", title: { en: "Statistics", ru: "Статистика" }, go: { click: "statsOpen" },
      words: "*statistics *stats *chart *charts *graph average trend *pattern *статистик *график средн динамик карта сна",
      en: "📊 in the top bar: feeds, nappies, sleep and time awake per day over 7, 14 or 30 days, the nights, the feed-to-wake splits, a sleep pattern of every day since the first sleep, and charts of every measurement.",
      ru: "📊 вверху: кормления, подгузники, сон и бодрствование по дням за 7, 14 или 30 дней, ночи, промежутки «кормление → пробуждение», карта сна за все дни и графики всех измерений." },
    { id: "handover", title: { en: "Handing over to someone", ru: "Передать малыша другому" }, go: { click: "handoverOpen" },
      words: "*handover hand over nanny grandma grandparent carer babysitter *передать передача няня бабушк дедушк",
      en: "🤝 Handover, behind ⋯, says, in sentences, what whoever takes over will ask: the last feed, the nappies, the sleep, what's due next. It reads in English or Russian.",
      ru: "🤝 Handover в меню ⋯ словами рассказывает то, что спросит тот, кто принимает малыша: последнее кормление, подгузники, сон, что дальше. Можно читать по-английски или по-русски." },
    { id: "rota", title: { en: "Carer rota", ru: "График няни" }, go: { click: "rotaOpen" },
      words: "*rota *shifts hours working week carer nanny *график *смены часы работает неделя няни няня",
      en: "🤗 in the top bar is a week of shifts. Tap a day to step it: off, working, then clear. A working day gets a from and an until time, in half-hour steps, and its hours are worked out.",
      ru: "🤗 вверху — неделя смен. Нажмите на день: выходной, рабочий, сброс. Для рабочего дня указывается время «с» и «до» с шагом 30 минут, часы считаются сами." },
    { id: "plan", title: { en: "Appointments", ru: "Визиты и прививки" }, go: { click: "planOpen" },
      words: "appointment appointments gp midwife health visitor jab jabs vaccine vaccination doctor weigh визит приём прием врач педиатр прививк вакцин патронаж",
      en: "📅 in the top bar is the diary of what's coming up — midwife, health visitor, GP, jabs. The main screen shows a quiet line when one falls today or tomorrow.",
      ru: "📅 вверху — список предстоящего: акушерка, патронаж, врач, прививки. На главном экране появится строка, если что-то сегодня или завтра." },
    { id: "shop", title: { en: "Shopping list", ru: "Список покупок" }, go: { click: "shopOpen" },
      words: "shopping shop buy amazon list order покупк купить магазин список заказ",
      en: "The shopping list is behind ⋯ in the top bar. Type a name or paste an Amazon link; mark it ordered, arrived, then tick it off.",
      ru: "Список покупок — в меню ⋯ вверху. Впишите название или вставьте ссылку Amazon; отмечайте «заказано», «пришло», потом вычёркивайте." },
    { id: "diary", title: { en: "Diary", ru: "Дневник" }, go: { click: "journalOpen" },
      words: "diary journal mood feelings coping дневник настроение чувств",
      en: "The diary is behind ⋯ in the top bar: how the day went and how you are both coping, plus notes for a specialist.",
      ru: "Дневник — в меню ⋯ вверху: как прошёл день и как вы справляетесь, плюс заметки для специалиста." },
    { id: "dnotes", title: { en: "Notes through the day", ru: "Заметки в течение дня" }, go: { click: "journalOpen" },
      words: "*notes *note dictate dictation author signed calendar *заметк надиктов диктов автор подпис календар",
      en: "Diary → Notes: say or type a line as the day goes — the keyboard's 🎤 dictates. Each note is signed with the name under Settings → This phone and, with sync on, goes to your repository as its own file, where the other phone and your diary chat read it. A day runs from the morning wake to the next one. Notes are not in the backup or share links. The 📅 button opens the baby calendar set under This phone.",
      ru: "Дневник → Notes: надиктуйте или напишите строчку в течение дня — 🎤 на клавиатуре диктует. Заметка подписывается именем из Settings → This phone и при включённой синхронизации уходит в ваш репозиторий отдельным файлом — её видит второй телефон и ваш чат-дневник. День идёт от утреннего пробуждения до следующего. В резервную копию и ссылки заметки не попадают. Кнопка 📅 открывает календарь ребёнка, ссылка на него — там же, в This phone." },
    { id: "milk", title: { en: "Milk in the freezer", ru: "Запас молока" }, go: { click: "milkOpen" },
      words: "freezer frozen milk stash expressed pumped bags морозилк заморож молоко запас сцеж пакет",
      en: "Milk stash, behind ⋯, keeps count of bags and millilitres in the freezer: froze one, took one out, or counted what is really there.",
      ru: "«Milk stash» в меню ⋯ считает пакеты и миллилитры в морозилке: заморозили, достали или пересчитали." },
    { id: "leaps", title: { en: "Leaps", ru: "Скачки развития" }, go: { click: "leapOpen" },
      words: "leap leaps wonder weeks fussy development скачок скачки кризис развити",
      en: "Leaps, behind ⋯, shows the developmental leaps by age, worked out from the due date.",
      ru: "«Leaps» в меню ⋯ показывает скачки развития по возрасту." },
    { id: "share", title: { en: "Sharing with your partner", ru: "Поделиться с партнёром" }, go: { settings: "inviteCreate" },
      words: "*share *partner husband wife link invite send parent *поделиться *партнер муж мужу мужем жена жене ссылк пригласить отправить второй родитель",
      en: "Settings → Share with your partner. Invite your partner the first time; after that, make a link with recent entries — their app asks before merging. For automatic two-way sync, use Sync across phones.",
      ru: "Settings → «Share with your partner». В первый раз — «Invite your partner», дальше — ссылка с последними записями, приложение партнёра спросит перед объединением. Для автоматической синхронизации — «Sync across phones»." },
    { id: "sync", title: { en: "Keeping two phones in step", ru: "Синхронизация двух телефонов" }, go: { settings: "syncRepo" },
      words: "sync synchronise synchronize github repository token two phones automatic archive архив синхрон github репозитор токен два телефона автоматически",
      en: "Settings → Sync across phones keeps both phones in step through a private GitHub repository you own. Each phone needs the repository name and a fine-grained token limited to it. Entries over a week old move into one archive file per month there, so each sync sends only the last week; every phone keeps the whole history. All phones should run the same version.",
      ru: "Settings → «Sync across phones» синхронизирует телефоны через ваш приватный репозиторий GitHub. На каждом телефоне нужны имя репозитория и токен, ограниченный только им. Записи старше недели переносятся там в архив, по файлу на месяц, поэтому каждая синхронизация отправляет только последнюю неделю; на телефоне остаётся вся история. Версия приложения на всех телефонах должна быть одна." },
    { id: "backup", title: { en: "Backup and export", ru: "Резервная копия и экспорт" }, go: { settings: "exportJson" },
      words: "backup back up export import restore json csv file save new phone бэкап резерв копи экспорт импорт восстановить файл сохранить новый телефон",
      en: "Settings → Export & backup → Download JSON, every so often. Restoring merges rather than replaces. Clearing browser data or changing phone loses everything not backed up.",
      ru: "Settings → «Export & backup» → «Download JSON» — время от времени. Восстановление объединяет, а не заменяет. Если очистить данные браузера или сменить телефон без копии, всё пропадёт." },
    { id: "baby", title: { en: "Name, birthday and feeding", ru: "Имя, дата рождения и кормление" }, go: { settings: "babyName" },
      words: "*name *birthday born birth date dob breastfed formula mixed *имя рождения родился дата грудн смешан",
      en: "Settings → Baby: the name, the date of birth and how the baby is fed (breast, formula or mixed). Breastfed splits the Feed button into L | R.",
      ru: "Settings → «Baby»: имя, дата рождения и тип кормления (грудь, смесь или смешанное). При грудном кнопка Feed делится на L | R." },
    { id: "font", title: { en: "The name's style", ru: "Шрифт имени" }, go: { settings: "nameFontsToggle" },
      words: "*font *style lettering pretty name *шрифт *стиль надпись",
      en: "Settings → Baby has a choice of styles for the name at the top of the screen.",
      ru: "Settings → «Baby» — выбор шрифта для имени вверху экрана." },
    { id: "ai", title: { en: "Asking a bigger AI", ru: "Спросить большой AI" }, go: { settings: "aiEnabled" },
      words: "ai claude chatgpt gpt perplexity chat bot нейросет ии чат бот",
      en: "Settings → Ask an AI adds a button that hands a summary of the log to Claude, ChatGPT or Perplexity. You see the exact text first; that is the one part of the app that leaves the phone.",
      ru: "Settings → «Ask an AI» добавляет кнопку, которая передаёт сводку в Claude, ChatGPT или Perplexity. Сначала вы видите весь текст; это единственное, что уходит с телефона." },
    { id: "install", title: { en: "On the home screen, and offline", ru: "Иконка на экране и работа без сети" }, go: { click: "infoOpen" },
      words: "home screen install icon app offline signal internet установить иконк значок экран офлайн интернет сеть",
      en: "On iPhone: open it in Safari, tap Share, then Add to Home Screen. After the first opening it works with no signal at all.",
      ru: "На iPhone: откройте в Safari → «Поделиться» → «На экран Домой». После первого запуска работает без интернета." },
    { id: "update", title: { en: "Getting the latest version", ru: "Обновить приложение" }, go: { main: "appVersion" },
      words: "update version latest new refresh stuck old обнов верси новая последн старая завис",
      en: "Tap the version number at the foot of the main screen: it fetches the app afresh. Your entries are not touched.",
      ru: "Нажмите на номер версии внизу главного экрана — приложение загрузится заново. Записи не пострадают." },
    { id: "language", title: { en: "Russian", ru: "Русский язык" }, go: { click: "handoverOpen" },
      words: "russian language translate русский язык перевод",
      en: "The handover and shopping screens read in Russian too — the en | ru buttons on them. The rest of the app is in English. This helper understands both.",
      ru: "Экраны передачи (🤝) и покупок читаются и по-русски — кнопки en | ru на них. Остальное приложение на английском. Помощник понимает оба языка." },
    { id: "unpaired", title: { en: "Sleep entries with no pair", ru: "Сон без пары" }, go: { main: "logToggle" },
      words: "pair unpaired missing sleep total wrong пары непарн пропущен",
      en: "A fell-asleep with no woke-up (or the other way round) can't be measured and is left out of sleep totals. A panel above the history lists them — tap one to fix or delete it.",
      ru: "«Уснул» без «проснулся» (или наоборот) нельзя измерить, и он не входит в итоги сна. Над историей есть панель с такими записями — нажмите, чтобы исправить или удалить." },
    { id: "settle", title: { en: "How hard it was to settle", ru: "Как тяжело укладывался" }, go: { main: "logToggle" },
      words: "*settle *settling *rocking hard dummy cried crying self *укачив *укладыв долго засыпал пустышк плакал сама самостоятельн",
      en: "After Sleep, the card asks how she went down — any of Self, Rocked, Breast, Bottle and Held, then any of Dummy, White noise, Quiet time and Cried — and how long it took, on a strip of five segments. All optional; the history shows it under the sleep, and the edit form changes it later.",
      ru: "После «Sleep» карточка спрашивает, как уснула — Self, Rocked, Breast, Bottle, Held (можно несколько), потом Dummy, White noise, Quiet time, Cried — и сколько заняло, на полоске из пяти делений. Всё по желанию; в истории это видно под сном, исправить можно в форме редактирования." },
    { id: "goals", title: { en: "Goals", ru: "Цели" }, go: { click: "goalsOpen" },
      words: "*goal *goals target aim priority plan step tonight *цел приоритет задач план шаг",
      en: "🎯 in the top bar: what you are working towards, first one first. A new phone can start with the standard goals — Self-settling and Longer night stretch, with their steps. Each is a card — what success looks like, from when, when to review it, and the steps of the plan; tap a step to change it or give it a time. Steps with a time show on the main screen as Tonight's plan, and \u201cNudge me at each step with a time\u201d makes this phone tell you at that minute. Running late or early tonight? −30 −15 +15 +30 under Tonight's plan move every step for tonight only, on both phones; Reset puts them back. ↑ ↓ change the order, ⏸ pauses, ✓ marks done, ✎ edits. 📌 Goals are set from this phone makes them change only there; the other phone shows them locked, and Take over goals moves them.",
      ru: "🎯 вверху: к чему вы стремитесь, первая — главная. На новом телефоне можно начать со стандартных целей — Self-settling и Longer night stretch, с шагами. Каждая цель — карточка: целевой результат, с какого дня, когда проверка, и шаги плана; нажмите на шаг, чтобы изменить его или задать время. Шаги со временем видны на главном экране в «Tonight's plan», а «Nudge me at each step with a time» присылает уведомление в эту минуту. Сегодня всё идёт раньше или позже? Кнопки −30 −15 +15 +30 под «Tonight's plan» сдвигают все шаги только на этот вечер, на обоих телефонах; Reset возвращает как было. ↑ ↓ меняют порядок, ⏸ — пауза, ✓ — готово, ✎ — правка. «📌 Goals are set from this phone» — менять их можно только с этого телефона, на другом они закрыты; «Take over goals» передаёт их другому телефону." },
    { id: "help", title: { en: "The full guide", ru: "Полная инструкция" }, go: { click: "infoOpen" },
      words: "*help guide manual instructions explain помощь инструкц справк руководств объясни",
      en: "Info, behind ⋯ in the top bar, explains every part of the app, with a section for new parents.",
      ru: "«Info» в меню ⋯ объясняет каждую часть приложения, там же раздел для новых родителей." },
    { id: "health", title: { en: "A question about the baby", ru: "Вопрос о малыше" }, bigger: true,
      words: "*normal *normally *cry *cries *crying *cried *colic *why *should *advice *enough *worry " +
        "*нормально *нормальн *плачет *плач *колик *почему *стоит *совет *достаточно *хватает",
      en: "That's one for someone who can see the baby — a midwife, health visitor or GP. For a first opinion, a bigger AI can read the log's figures with your question.",
      ru: "На это лучше ответит тот, кто видит малыша: акушерка, патронажная сестра или врач. Для первого мнения можно спросить большой AI — он получит цифры из журнала вместе с вопросом." },
    { id: "urgent", title: { en: "If you are worried right now", ru: "Если вы волнуетесь прямо сейчас" }, go: { click: "infoOpen" }, urgent: true,
      words: "ambulance emergency breathing blue fever floppy worried sick ill unwell 999 111 скорая экстренн дыхан дышит синеет жар вялый волнуюсь болеет заболел",
      en: "If the baby is struggling to breathe, turning blue, floppy, or you think it's an emergency, call 999 now. For anything else you're worried about, call NHS 111 or your GP. Info → For new parents lists the signs.",
      ru: "Если малыш с трудом дышит, синеет, вялый или вы думаете, что это срочно, — звоните 999 прямо сейчас. Если просто беспокоит — NHS 111 или ваш врач. В Info → «For new parents» перечислены признаки." }
  ];

  // Words that say "tell me about the log" rather than "show me the button",
  // and the other way round. Each one tips the scales by a point.
  var HELPER_DATA_CUES = "when last latest ago many much long today yesterday tonight night week since often has did status " +
    "когда последн давно сколько долго сегодня вчера ночью неделю сейчас уже было часто";
  var HELPER_HOW_CUES = "how where find setting settings turn switch enable add change set log record button " +
    "как где найти настро включ выключ добав помен измен постав запис отмет кнопк";
  // Too common to tell anything apart.
  var HELPER_STOP = "the a an to is are do does i my me of in on it for can what this that with and or be " +
    "baby babies she he her his him our we you " +
    "и в на по с у а ли мне мой моя что это не же бы малыш малыша малышу ребенок ребенка она он её его наш";
  // Always in English: Russian is understood, but not offered.
  var HELPER_STARTERS = ["When was the last feed?", "How much sleep last night?", "What's next?",
    "How do I turn on white noise?", "How do I share with my partner?"];

  var helperLang = uiLang;
  var helperIndex = null;

  function helperLangOf(text) {
    return /[а-яё]/i.test(text) ? "ru" : "en";
  }

  // The front of a word, long enough to tell words apart and short enough
  // that the endings fall away: кормлен/кормления, feed/feeding.
  function helperStem(word) {
    var w = word.toLowerCase().replace(/ё/g, "е");
    if (/[а-я]/.test(w)) return w.length > 5 ? w.slice(0, 5) : w;
    w = w.replace(/(ing|ed|es|s)$/, "");
    return w.length > 5 ? w.slice(0, 5) : w;
  }

  // "How many", "how much", "how long" and "how is" ask about the log, not
  // about a button, so the "how" is dropped before it can say otherwise.
  function helperWords(text) {
    var stop = helperIndex.stop;
    return String(text).toLowerCase().replace(/ё/g, "е")
      .replace(/\bhow(?= (many|much|long|old|often|is|are|was|did|has)\b)/g, " ")
      .replace(/\bhow's\b/g, " is ")
      .split(/[^a-zа-я0-9]+/)
      .filter(function (w) { return w; })
      .map(helperStem)
      .filter(function (w) { return !stop[w]; });
  }

  // A word marked * counts twice: the one that settles which topic it is
  // ("forgot", "delete") rather than one several topics share ("feed").
  function helperSet(text) {
    var out = {};
    String(text).toLowerCase().replace(/ё/g, "е").split(/\s+/).forEach(function (w) {
      var weight = w.charAt(0) === "*" ? 2 : 1;
      w = w.replace(/^\*/, "");
      if (w) out[helperStem(w)] = Math.max(out[helperStem(w)] || 0, weight);
    });
    return out;
  }

  function helperBuildIndex() {
    if (helperIndex) return helperIndex;
    var stop = {};
    HELPER_STOP.split(/\s+/).forEach(function (w) { stop[helperStem(w)] = true; });
    helperIndex = {
      stop: stop,
      data: helperSet(HELPER_DATA_CUES),
      how: helperSet(HELPER_HOW_CUES),
      topics: HELPER_TOPICS.map(function (topic) {
        return { topic: topic, words: helperSet(topic.words) };
      })
    };
    return helperIndex;
  }

  // Two stems match when they are the same, or when the shorter, at four
  // letters or more, starts the longer: "spa" must not find "space".
  // The weight of the match, nought for none.
  function helperHit(stem, words) {
    if (words[stem]) return words[stem];
    if (stem.length < 4) return 0;
    for (var w in words) {
      if (w.length >= 4 && (w.indexOf(stem) === 0 || stem.indexOf(w) === 0)) return words[w];
    }
    return 0;
  }

  // Every topic scored: a point for each of its words in the question, and
  // one more when the question is the kind that topic answers.
  function helperRank(question) {
    var index = helperBuildIndex();
    var words = helperWords(question);
    var asksData = words.some(function (w) { return helperHit(w, index.data); });
    var asksHow = words.some(function (w) { return helperHit(w, index.how); });
    return index.topics.map(function (entry) {
      var score = 0;
      var seen = {};
      words.forEach(function (w) {
        var hit = seen[w] ? 0 : helperHit(w, entry.words);
        if (!hit) return;
        seen[w] = true;
        score += hit;
      });
      if (score && entry.topic.data && asksData && !asksHow) score++;
      if (score && !entry.topic.data && asksHow) score++;
      // Worry is said once and wins: nobody frightened should be handed a
      // chart because they also used the word "sleep".
      if (score && entry.topic.urgent) score += 3;
      return { topic: entry.topic, score: score };
    }).filter(function (r) { return r.score > 0; })
      .sort(function (a, b) { return b.score - a.score; });
  }

  // The handover screen's sentences, in the language the question was asked
  // in, whichever one that screen is set to.
  function helperInLang(lang, fn) {
    var was = uiLang;
    uiLang = lang;
    try { return fn(); } finally { uiLang = was; }
  }

  // Which stretch a question is about, when it says. Unsaid, it is the last
  // day round, which still holds the night just gone.
  function helperWindowKey(question) {
    var q = String(question).toLowerCase().replace(/ё/g, "е");
    if (/yesterday|вчера/.test(q)) return "yesterday";
    if (/week|7 days|недел|7 дней|семь дней/.test(q)) return "week";
    if (/night|tonight|ночь|ночью|ночн/.test(q)) return "night";
    if (/today|сегодн/.test(q)) return "today";
    return null;
  }

  function helperWindow(key) {
    var now = Date.now();
    var midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    if (key === "today") return { key: key, fromMs: +midnight, toMs: now, endsNow: true };
    if (key === "yesterday") return { key: key, fromMs: +daysOn(midnight, -1), toMs: +midnight, endsNow: false };
    if (key === "week") return { key: key, fromMs: +daysOn(midnight, -6), toMs: now, endsNow: true };
    if (key === "night") {
      // The night under way, or the one just gone: where it starts and ends
      // is the household's own, set beside the planned intervals.
      var night = currentNightRange(new Date(now));
      return { key: key, fromMs: night.from, toMs: Math.min(night.to, now), endsNow: night.to > now };
    }
    return { key: "day", fromMs: now - MS_DAY, toMs: now, endsNow: true };
  }

  function helperWindowName(w, lang) {
    var ru = lang === "ru";
    if (w.key === "today") return ru ? "С полуночи" : "Since midnight";
    if (w.key === "yesterday") return ru ? "Вчера" : "Yesterday";
    if (w.key === "week") return ru ? "За 7 дней" : "The last 7 days";
    if (w.key === "night") {
      var span = " (" + formatClockTime(new Date(w.fromMs)) + "–" + formatClockTime(new Date(w.toMs)) + ")";
      return (w.endsNow ? (ru ? "Эта ночь" : "Tonight so far") : (ru ? "Прошлая ночь" : "Last night")) + span;
    }
    return ru ? "За последние 24 часа" : "In the last 24 hours";
  }

  // How many feeds or nappies, or how much sleep, in a stretch.
  function helperAmount(kind, fromMs, toMs, live, analysis) {
    if (kind === "sleep") return sleepMsInRange(analysis, fromMs, toMs, Date.now());
    var type = kind === "feed" ? "feed" : "diaper";
    return live.filter(function (e) {
      var t = +new Date(e.time);
      return e.type === type && t >= fromMs && t < toMs;
    }).length;
  }

  // The same stretch on each of the seven days before, averaged: "by this
  // time" for today, the whole day for yesterday, the night for a night. A
  // day with nothing logged at all is a day the app was not in use, and is
  // left out rather than counted as a day with no feeds.
  function helperUsual(kind, w, live, analysis) {
    if (w.key === "week") return null;
    var total = 0;
    var days = 0;
    for (var d = 1; d <= 7; d++) {
      var fromMs = +daysOn(new Date(w.fromMs), -d);
      var toMs = +daysOn(new Date(w.toMs), -d);
      var used = live.some(function (e) {
        var t = +new Date(e.time);
        return t >= fromMs && t < toMs;
      });
      if (!used) continue;
      total += helperAmount(kind, fromMs, toMs, live, analysis);
      days++;
    }
    return days >= 3 ? { value: total / days, days: days } : null;
  }

  function helperUsualRow(kind, w, live, analysis, lang) {
    var ru = lang === "ru";
    var shown = function (value) {
      return kind === "sleep" ? (ru ? durationRu(value) : formatDuration(value)) : String(Math.round(value));
    };
    if (w.key === "week") {
      var spanDays = (w.toMs - w.fromMs) / MS_DAY;
      var perDay = helperAmount(kind, w.fromMs, w.toMs, live, analysis) / spanDays;
      return { icon: "📊", title: ru ? "В среднем " + shown(perDay) + " в день" : "About " + shown(perDay) + " a day", details: [] };
    }
    var usual = helperUsual(kind, w, live, analysis);
    if (!usual) return null;
    var when = {
      today: ru ? "Обычно к этому времени" : "By this time of day it's usually",
      yesterday: ru ? "В обычный день" : "On a usual day",
      night: ru ? "Обычно за ночь" : "On a usual night",
      day: ru ? "Обычно за сутки" : "In a usual 24 hours"
    }[w.key];
    var about = ru ? "около " : "about ";
    var line = w.key === "today" && !ru ? when + " " + about + shown(usual.value) : when + " — " + about + shown(usual.value);
    return { icon: "📊", title: line + ".", details: [ru
      ? "Среднее за " + usual.days + " " + pluralRu(usual.days, "день", "дня", "дней") + " до этого."
      : "The average of the " + usual.days + " days before."] };
  }

  function helperAgeLine(lang) {
    var days = ageDaysAt(Date.now());
    if (days === null) {
      return lang === "ru" ? "Дата рождения не указана — её можно добавить в Settings → Baby."
        : "There's no date of birth yet — add it under Settings → Baby.";
    }
    if (lang !== "ru") return formatAge(days) + " old.";
    var weeks = Math.floor(days / 7);
    var rest = days % 7;
    var line = weeks ? weeks + " " + pluralRu(weeks, "неделя", "недели", "недель") : "";
    if (rest || !weeks) line += (line ? " и " : "") + rest + " " + pluralRu(rest, "день", "дня", "дней");
    return "Возраст: " + line + ".";
  }

  function helperWeightRows(lang) {
    var weights = sortedByTimeDesc(liveEvents().filter(function (e) {
      return e.type === "weight" && measureValueOf(e) !== null;
    }));
    if (!weights.length) {
      return [{ icon: "⚖️", title: lang === "ru" ? "Вес ещё не записан" : "No weight logged yet",
        details: [lang === "ru" ? "Добавьте его в Measurements на главном экране."
          : "Add one under Measurements on the main screen."] }];
    }
    var last = weights[0];
    var row = { icon: "⚖️", title: formatMeasure("weight", measureValueOf(last), ""), details: [] };
    row.details.push(helperInLang(lang, function () { return handoverAgo(new Date(last.time)); }));
    if (weights[1]) {
      var diff = measureValueOf(last) - measureValueOf(weights[1]);
      row.details.push((lang === "ru" ? "С прошлого взвешивания: " : "Since the weighing before: ") +
        (diff >= 0 ? "+" : "−") + Math.abs(Math.round(diff)) + " g");
    }
    return [row];
  }

  function helperDataRows(kind, key, lang) {
    if (!liveEvents().length) {
      return [{ icon: "📝", title: lang === "ru" ? "Пока ничего не записано" : "Nothing's logged yet",
        details: [lang === "ru" ? "Нажмите Feed, Nappy или Sleep на главном экране и спросите ещё раз."
          : "Tap Feed, Nappy or Sleep on the main screen, then ask again."] }];
    }
    if (kind === "age") return [{ icon: "👶", title: helperAgeLine(lang), details: [] }];
    if (kind === "weight") return helperWeightRows(lang);
    var w = helperWindow(key);
    return helperInLang(lang, function () {
      var live = liveEvents();
      var analysis = analyzeSleep();
      // What is due, and whether the baby is asleep, belong to now: a
      // question about yesterday or last night gets neither.
      var due = function (kinds) { return w.endsNow ? handoverDueRow(analysis, kinds) : null; };
      var rows = [];
      if (kind === "feed") {
        rows = [handoverFeedRow(w, live), helperUsualRow("feed", w, live, analysis, lang), due(["feed"])];
      } else if (kind === "nappy") {
        rows = [handoverNappyRow(w, live), helperUsualRow("nappy", w, live, analysis, lang), due(["diaper"])];
      } else if (kind === "sleep") {
        rows = [w.endsNow ? handoverStateRow(analysis) : null, handoverSleepRow(w, analysis),
          helperUsualRow("sleep", w, live, analysis, lang), due(["sleep"])];
      } else if (kind === "next") {
        rows = [handoverDueRow(analysis)];
      } else {
        rows = [w.endsNow ? handoverStateRow(analysis) : null, handoverFeedRow(w, live),
          handoverNappyRow(w, live), handoverSleepRow(w, analysis), due()];
      }
      rows = rows.filter(function (row) { return !!row; });
      if (kind !== "next") rows.unshift({ icon: "🕐", title: helperWindowName(w, lang), details: [], quiet: true });
      return rows;
    });
  }

  // ---- the conversation ----

  // The log reads newest first, under the box. A question and its answer are
  // one turn and stay in the order they happened; anything said on its own —
  // the hello, the hints, a reply to a button — is a turn of its own.
  var helperTurn = null;

  function helperStartTurn() {
    helperTurn = document.createElement("div");
    helperTurn.className = "helper-turn";
    el.helperLog.insertBefore(helperTurn, el.helperLog.firstChild);
    return helperTurn;
  }

  function helperBubble(who) {
    var open = helperTurn;
    var turn = open || helperStartTurn();
    var bubble = document.createElement("div");
    bubble.className = "helper-msg helper-" + who;
    turn.appendChild(bubble);
    if (!open) helperTurn = null;
    return bubble;
  }

  function helperText(parent, cls, text) {
    var p = document.createElement("div");
    p.className = cls;
    p.textContent = text;
    parent.appendChild(p);
    return p;
  }

  function helperButton(parent, label, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "helper-action";
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    parent.appendChild(btn);
    return btn;
  }

  // Lit up for a moment where it was found, so "it's under Settings" ends
  // with the thing itself in front of you rather than a hunt for it.
  //
  // Never something hidden: a lit button nobody can see is the same as no
  // answer at all. Breastfed or mixed, Feed is split into L | R and the
  // plain button is hidden, so the split is lit instead; the one-tap
  // woke/nappy/feed shows only while the baby is asleep, so awake it is the
  // row of buttons it appears under. Anything else hidden falls back to the
  // nearest part of the screen around it that can be seen.
  var HELPER_SPOT_STANDINS = { btnFeed: "feedSplit", btnWakeChangeFeed: "actions" };

  function helperSeen(node) {
    return !!(node && node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
  }

  function helperSpotTarget(id) {
    var target = document.getElementById(id);
    if (!target || helperSeen(target)) return target;
    var standin = document.getElementById(HELPER_SPOT_STANDINS[id] || "");
    if (helperSeen(standin)) return standin;
    var up = target.parentElement;
    while (up && up !== document.body && !helperSeen(up)) up = up.parentElement;
    return up && up !== document.body ? up : target;
  }

  function helperSpotlight(id) {
    var target = helperSpotTarget(id);
    if (!target) return;
    var spot = target.closest("label") || target;
    [].forEach.call(document.querySelectorAll(".helper-spot"), function (lit) {
      lit.classList.remove("helper-spot");
    });
    // One light at a time, on one clock: the same button lit twice in a row
    // must not be put out early by the first time's timer.
    clearTimeout(helperSpotTimer);
    helperSpotTimer = setTimeout(function () {
      if (spot.scrollIntoView) spot.scrollIntoView({ block: "center" });
      spot.classList.add("helper-spot");
      helperSpotTimer = setTimeout(function () { spot.classList.remove("helper-spot"); }, 2600);
    }, 60);
  }

  var helperSpotTimer = null;

  function helperGo(go) {
    if (go.click) {
      var btn = document.getElementById(go.click);
      if (btn) btn.click();
    } else if (go.settings) {
      showSettings();
      helperSpotlight(go.settings);
    } else if (go.main) {
      showMain();
      helperSpotlight(go.main);
    }
  }

  // Anything it cannot answer goes on to the assistant somebody already uses,
  // with the question carried across — if they have said they want that.
  function helperBigger(parent, question, lang) {
    var on = loadAiPrefs().on;
    helperButton(parent, on
      ? (lang === "ru" ? "Спросить большой AI →" : "Ask a bigger AI →")
      : (lang === "ru" ? "Включить «Ask an AI» в настройках →" : "Turn on Ask an AI in Settings →"),
    function () {
      if (!on) {
        helperGo({ settings: "aiEnabled" });
        return;
      }
      el.aiQuestion.value = question;
      openAi();
    });
  }

  // ---- logging by saying so ----

  // "Fed on the left for 15 minutes, 10 minutes ago", "поменяла подгузник,
  // покакал", "уснул в 14:30". Said, not asked: a question, or anything about
  // a button, is left to the topics. What it understood is shown back before
  // anything is written, and a tap writes it — the same entry the buttons
  // make — with an undo right there.
  var HELPER_QUESTION_START = /^(is|are|did|does|do|was|were|when|how|what|where|why|which|can|could|has|have|should|will)\b/;
  var HELPER_QUESTION_WORD = /(^|[^а-я])(когда|сколько|как|где|почему|зачем|ли|что|какой|какая|какие)([^а-я]|$)/;
  var HELPER_NOT_A_LOG = /button|setting|how|help|one tap|in one go|кнопк|настро|помощ|забыл|forgot|одним нажатием/;

  // Every way of saying each thing, with whether it is enough on its own
  // ("покормила") or only with something more alongside it ("кормление
  // 15 минут"). A bare noun is more often the start of a question.
  var HELPER_SAYS = [
    { type: "sleep_end", strong: /проснул|\bwoke\b|\bwoken\b|\bawake\b|wakes up/ },
    { type: "diaper", strong: /покакал|пописал|какал|писал|\bpooed\b|\bweed\b|(помен|смен)[а-я]* подгуз|changed (the |a |her |his )?(nappy|diaper)/,
      weak: /подгуз|памперс|\bnappy\b|\bnappies\b|\bdiaper\b/ },
    { type: "feed", strong: /покорм|кормил|поел|съел|выпил|\bfed\b|\bate\b|breastfed|gave (her |him )?(a )?bottle|дала бутыл|дал бутыл/,
      weak: /кормлен|\bfeed\b|\bfeeding\b|\bbottle\b|бутылочк/ },
    { type: "sleep_start", strong: /уснул|заснул|уложил|fell asleep|went down|\basleep\b|\bnap started\b/ }
  ];

  function helperNorm(text) {
    return String(text).toLowerCase().replace(/ё/g, "е");
  }

  // When it happened, and the text with that part taken out so "15 минут
  // назад" is not read again as a 15-minute feed.
  function helperWhen(text, now) {
    var at = null;
    var rest = text;
    var ago = /(?:(\d+(?:[.,]\d+)?)\s*(?:часа|часов|час|ч|hours|hour|hrs|hr|h)\.?\s*)?(?:(\d+)\s*(?:минуты|минут|минуту|мин|minutes|minute|mins|min|m)\.?\s*)?(назад|ago)/;
    var m = ago.exec(rest);
    if (m && (m[1] || m[2])) {
      var mins = (m[1] ? parseFloat(m[1].replace(",", ".")) * 60 : 0) + (m[2] ? parseInt(m[2], 10) : 0);
      at = new Date(now - mins * MS_MIN);
      rest = rest.replace(m[0], " ");
    } else if (/полчаса назад|half an hour ago/.test(rest)) {
      at = new Date(now - 30 * MS_MIN);
      rest = rest.replace(/полчаса назад|half an hour ago/, " ");
    } else if (/(^|\s)час назад|an hour ago/.test(rest)) {
      at = new Date(now - 60 * MS_MIN);
      rest = rest.replace(/час назад|an hour ago/, " ");
    }
    if (!at) {
      var hh = null;
      var mm = 0;
      var clock = /(?:^|\s)(?:в|at)?\s*(\d{1,2})[:.](\d{2})(?!\d)\s*(am|pm)?/.exec(rest);
      var ampm = /(?:^|\s)(?:at\s*)?(\d{1,2})\s*(am|pm)\b/.exec(rest);
      var part = /(?:^|\s)в\s*(\d{1,2})\s*(ночи|утра|дня|вечера)/.exec(rest);
      if (clock) {
        hh = parseInt(clock[1], 10);
        mm = parseInt(clock[2], 10);
        if (clock[3] === "pm" && hh < 12) hh += 12;
        if (clock[3] === "am" && hh === 12) hh = 0;
        rest = rest.replace(clock[0], " ");
      } else if (ampm) {
        hh = parseInt(ampm[1], 10) % 12 + (ampm[2] === "pm" ? 12 : 0);
        rest = rest.replace(ampm[0], " ");
      } else if (part) {
        hh = parseInt(part[1], 10) % 12;
        if (part[2] === "дня" || part[2] === "вечера") hh += 12;
        rest = rest.replace(part[0], " ");
      }
      if (hh !== null && hh < 24 && mm < 60) {
        var day = new Date(now);
        day.setHours(hh, mm, 0, 0);
        // A clock time still to come today is last night's, not tonight's.
        if (+day > now + 2 * MS_MIN) day = daysOn(day, -1);
        at = day;
      }
    }
    return { at: at, rest: rest };
  }

  function helperParseLog(question) {
    var text = helperNorm(question);
    if (/\?/.test(text) || HELPER_QUESTION_START.test(text.trim()) || HELPER_QUESTION_WORD.test(text) ||
      HELPER_NOT_A_LOG.test(text)) return null;
    var now = Date.now();
    var when = helperWhen(text, now);
    var rest = when.rest;

    var minutes = null;
    var m = /(\d{1,3})\s*(минуты|минут|минуту|мин|minutes|minute|mins|min|m)(?![a-zа-я])/.exec(rest);
    if (m) minutes = parseInt(m[1], 10);
    else if (/полчаса|half an hour/.test(rest)) minutes = 30;
    var ml = null;
    var amount = /(\d{1,4})\s*(мл|ml|миллилитр)/.exec(rest);
    var ounces = /(\d+(?:[.,]\d+)?)\s*(oz|унц)/.exec(rest);
    if (amount) ml = parseInt(amount[1], 10);
    else if (ounces) ml = Math.round(parseFloat(ounces[1].replace(",", ".")) * 30);

    var side = null;
    if (/(^|\s)(обе|обеими|обоими)|both (sides|breasts)/.test(rest)) side = "LR";
    else if (/(^|\s)лев|\bleft\b/.test(rest)) side = "L";
    else if (/(^|\s)прав|\bright\b/.test(rest)) side = "R";
    var fedWith;
    if (side || /(^|\s)груд|\bbreast/.test(rest)) fedWith = "breast";
    else if (/(^|\s)смес|\bformula\b/.test(rest)) fedWith = "formula";
    else if (/сцеж|\bexpressed\b|\bpumped\b/.test(rest)) fedWith = "expressed";
    else if (/бутыл|\bbottle\b/.test(rest)) fedWith = defaultFedWith() === "breast" ? "" : undefined;

    var dirty = /покак|какал|какашк|грязн|(^|\s)кака|\bpoo|\bdirty\b/.test(rest);
    var wet = /пописал|писал|мокр|\bwee\b|\bweed\b|\bwet\b/.test(rest);
    var nappy = /(^|\s)сух|\bdry\b/.test(rest) ? "dry" : dirty && wet ? "both" : dirty ? "dirty" : wet ? "wet" : null;
    if (!nappy && /\bboth\b|и то и другое/.test(rest) && !side) nappy = "both";

    var detail = !!(when.at || minutes || ml || side || fedWith || nappy);
    var found = [];
    HELPER_SAYS.forEach(function (say) {
      var hit = say.strong.exec(rest) || (detail && say.weak ? say.weak.exec(rest) : null);
      // "Changed her nappy" says nappy; a poo or a wee said alone does too.
      if (!hit && say.type === "diaper" && (dirty || wet)) hit = { index: rest.search(/покак|какал|пописал|писал|poo|wee|wet|dirty|мокр|грязн/) };
      if (hit) found.push({ type: say.type, index: hit.index });
    });
    if (!found.length) return null;
    found.sort(function (a, b) { return a.index - b.index; });

    // Several said together are spaced five minutes apart, ending at the
    // time said — the way the Woke → nappy → feed button spaces its three.
    var at = when.at || new Date(now);
    return found.map(function (f, i) {
      var entry = { type: f.type, at: new Date(+at - (found.length - 1 - i) * 5 * MS_MIN) };
      if (f.type === "feed") {
        entry.fedWith = fedWith;
        entry.side = side;
        entry.fedMl = ml;
        // A side said with no length is what a tap on L or R records.
        entry.fedMin = minutes || (side && side !== "LR" && !ml ? FEED_SIDE_DEFAULT_MIN : null);
      }
      if (f.type === "diaper") entry.nappy = nappy;
      return entry;
    });
  }

  var HELPER_NAPPY_WORDS = {
    en: { wet: "wee", dirty: "poo", both: "wee & poo", dry: "dry" },
    ru: { wet: "пописал", dirty: "покакал", both: "пописал и покакал", dry: "сухой" }
  };
  var HELPER_SOURCE_WORDS = {
    en: { breast: "breast", formula: "formula", expressed: "expressed milk" },
    ru: { breast: "грудь", formula: "смесь", expressed: "сцеженное молоко" }
  };

  function helperEntryLine(entry, lang) {
    var ru = lang === "ru";
    var meta = KIND_META[entry.type === "diaper" ? "diaper" : entry.type === "feed" ? "feed" : "sleep"];
    var name = {
      feed: ru ? "Кормление" : "Feed",
      diaper: ru ? "Подгузник" : "Nappy",
      sleep_start: ru ? "Уснул(а)" : "Fell asleep",
      sleep_end: ru ? "Проснулся(-ась)" : "Woke up"
    }[entry.type];
    var bits = [];
    if (entry.type === "feed") {
      if (entry.side) bits.push(FEED_SIDES[entry.side][lang === "ru" ? "ru" : "en"]);
      else if (entry.fedWith) bits.push(HELPER_SOURCE_WORDS[ru ? "ru" : "en"][entry.fedWith]);
      if (entry.fedMin) bits.push(entry.fedMin + (ru ? " мин" : " min"));
      if (entry.fedMl) bits.push(entry.fedMl + (ru ? " мл" : " ml"));
    }
    if (entry.type === "diaper" && entry.nappy) bits.push(HELPER_NAPPY_WORDS[ru ? "ru" : "en"][entry.nappy]);
    var when = Date.now() - +entry.at < 90 * 1000 ? (ru ? "сейчас" : "now")
      : helperInLang(ru ? "ru" : "en", function () { return handoverAgo(entry.at); });
    return meta.icon + " " + name + (bits.length ? " — " + bits.join(", ") : "") + " · " + when;
  }

  // A sleep can only start when the baby is awake and end when asleep. Said
  // out of turn it is still written if asked — the log is the parent's — but
  // not without saying what it will look like.
  function helperLogWarning(entries, lang) {
    var ru = lang === "ru";
    var active = analyzeSleep().active;
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.type === "sleep_start" && active && +new Date(active.time) <= +e.at) {
        return ru ? "Сон уже идёт с " + formatClockTime(new Date(active.time)) + " — это будет второе «уснул» подряд."
          : "A sleep is already going since " + formatClockTime(new Date(active.time)) + " — this would be a second one in a row.";
      }
      if (e.type === "sleep_end" && !active && !entries.some(function (o) { return o.type === "sleep_start"; })) {
        return ru ? "Сейчас не отмечено, что малыш спит, — у этого пробуждения не будет пары."
          : "No sleep is going right now, so this wake-up will have nothing to pair with.";
      }
    }
    return "";
  }

  function helperOfferLog(entries, lang, said) {
    var ru = lang === "ru";
    var bubble = helperBubble("bot");
    bubble.setAttribute("data-topic", "log");
    helperText(bubble, "helper-title", ru ? "Записать?" : "Log this?");
    entries.forEach(function (entry) { helperText(bubble, "helper-line", helperEntryLine(entry, lang)); });
    var warning = helperLogWarning(entries, lang);
    if (warning) helperText(bubble, "helper-line helper-urgent", warning);
    var row = document.createElement("div");
    bubble.appendChild(row);
    var ids = [];
    var write = helperButton(row, ru ? "✓ Записать" : "✓ Log it", function () {
      entries.forEach(function (entry) {
        var id = addEvent(entry.type, entry.at.toISOString(), entry.nappy, undefined, undefined, undefined,
          entry.fedMin, entry.fedWith, undefined, undefined, entry.fedMl, undefined, entry.side);
        if (id) ids.push(id);
        if (id && (entry.type === "sleep_start" || entry.type === "sleep_end")) afterSleepLogged(entry.type === "sleep_start");
      });
      row.innerHTML = "";
      if (!ids.length) {
        helperText(row, "helper-line helper-urgent", ru ? "Не получилось сохранить." : "Couldn't save that.");
        return;
      }
      helperText(row, "helper-line", ru ? "✓ Записано." : "✓ Logged.");
      helperButton(row, ru ? "Отменить" : "Undo", function () {
        ids.forEach(function (id) { tombstoneEventQuiet(id); });
        saveEvents(events);
        renderAll();
        row.innerHTML = "";
        helperText(row, "helper-line helper-dim", ru ? "Отменено — ничего не записано." : "Undone — nothing logged.");
      });
    });
    write.classList.add("helper-action-main");
    helperButton(row, ru ? "Не то" : "Not that", function () {
      helperMissed(said);
      row.innerHTML = "";
      helperText(row, "helper-line helper-dim", ru
        ? "Хорошо, ничего не записано. Можно сказать иначе или нажать кнопку на главном экране."
        : "Fine — nothing logged. Say it another way, or use the buttons on the main screen.");
    });
    renderHelperChips();
  }

  // What the last answer about the log was about, so "а вчера?" or "and
  // nappies?" can be asked on its own.
  var helperContext = null;
  var HELPER_PERIOD_KINDS = { feed: true, nappy: true, sleep: true, today: true };

  function helperDataAnswer(bubble, kind, key, lang) {
    bubble.setAttribute("data-topic", kind === "today" ? "today" : kind);
    bubble.setAttribute("data-window", helperWindow(key).key);
    helperDataRows(kind, key, lang).forEach(function (row) {
      var block = document.createElement("div");
      block.className = "helper-row" + (row.quiet ? " helper-row-quiet" : "");
      helperText(block, "helper-title", (row.icon ? row.icon + " " : "") + row.title);
      row.details.forEach(function (line) { helperText(block, "helper-line", line); });
      bubble.appendChild(block);
    });
    if (HELPER_PERIOD_KINDS[kind]) helperContext = { kind: kind, key: key };
  }

  function helperAnswer(question) {
    var lang = helperLangOf(question);
    helperLang = lang;
    var logged = helperParseLog(question);
    if (logged) {
      helperOfferLog(logged, lang, question);
      return;
    }
    var ranked = helperRank(question);
    var best = ranked[0];
    var key = helperWindowKey(question);

    // A follow-up borrows what it leaves out from the answer before: "а
    // вчера?" keeps the subject, "and nappies?" keeps the stretch. Only one
    // that reads as a follow-up — opening with "а" or "and", or a single
    // word — so a whole new question starts afresh.
    var followUp = /^\s*(а|и|ну а|and|what about|how about)(\s|$)/i.test(question) ||
      helperWords(question).length <= 1;
    if (helperContext && followUp) {
      var named = best && HELPER_PERIOD_KINDS[best.topic.data] ? best.topic.data : null;
      if (key || named) {
        helperDataAnswer(helperBubble("bot"), named || helperContext.kind, key || helperContext.key, lang);
        renderHelperChips();
        return;
      }
    }

    var bubble = helperBubble("bot");
    if (!best) {
      helperMissed(question);
      bubble.setAttribute("data-topic", "none");
      helperText(bubble, "helper-line", lang === "ru"
        ? "Тут я не помогу: я знаю только кнопки этого приложения и то, что записано в журнале. На такой вопрос лучше ответит большой AI."
        : "I can't help with that one — I only know this app's buttons and what's in the log. A bigger AI is the place for it.");
      helperBigger(bubble, question, lang);
      renderHelperChips();
      return;
    }

    var topic = best.topic;
    if (topic.data) {
      helperDataAnswer(bubble, topic.data, key, lang);
    } else {
      bubble.setAttribute("data-topic", topic.id);
      helperText(bubble, "helper-title", topic.title[lang]);
      helperText(bubble, "helper-line", topic[lang]);
      if (topic.urgent) helperText(bubble, "helper-line helper-urgent", lang === "ru"
        ? "Это не медицинский совет: приложение не видит малыша."
        : "This isn't medical advice: the app can't see your baby.");
      if (topic.bigger) helperBigger(bubble, question, lang);
      else helperButton(bubble, lang === "ru" ? "Открыть →" : "Show me →", function () { helperGo(topic.go); });
    }

    // A near tie is said rather than settled silently, so a wrong guess costs
    // one more tap rather than a question asked again in other words.
    // After figures, the nearest how-to is offered too: "feed" asked about
    // the log is one tap from "feed" asked about the button.
    var others = ranked.slice(1).filter(function (r) {
      if (r.topic.data) return false;
      return topic.data ? r.score >= best.score - 1 : r.score === best.score;
    }).slice(0, topic.data ? 1 : 2);
    if (others.length) {
      var more = document.createElement("div");
      more.className = "helper-more";
      helperText(more, "helper-line helper-dim", lang === "ru" ? "Или вы про это?" : "Or did you mean:");
      others.forEach(function (r) {
        helperButton(more, r.topic.title[lang], function () { helperShowTopic(r.topic, lang); });
      });
      bubble.appendChild(more);
    }
    renderHelperChips();
  }

  function helperShowTopic(topic, lang) {
    var bubble = helperBubble("bot");
    bubble.setAttribute("data-topic", topic.id);
    helperText(bubble, "helper-title", topic.title[lang]);
    helperText(bubble, "helper-line", topic[lang]);
    helperButton(bubble, lang === "ru" ? "Открыть →" : "Show me →", function () { helperGo(topic.go); });
    helperScroll();
  }

  // Back to the top, where the box is and the newest turn sits under it.
  function helperScroll() {
    window.scrollTo(0, 0);
  }

  function helperAsk(question) {
    var text = cleanText(question, 200);
    if (!text) return;
    helperStartTurn();
    try {
      helperText(helperBubble("you"), "helper-line", text);
      helperAnswer(text);
    } finally {
      helperTurn = null;
    }
    el.helperInput.value = "";
    helperScroll();
  }

  function renderHelperChips() {
    el.helperChips.innerHTML = "";
    HELPER_STARTERS.forEach(function (question) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "ai-chip";
      chip.textContent = question;
      chip.addEventListener("click", function () { helperAsk(question); });
      el.helperChips.appendChild(chip);
    });
  }

  // ---- what is worth knowing, unasked ----

  // Said when the helper opens, at most a few lines, each only when it is
  // true now: a feed the plan says is due, no dirty nappy for two days, sleep
  // entries with no pair, no backup on this phone for a month. Nothing here
  // is alarming on its own and none of it is put as if it were.
  function helperDays(ms, ru) {
    var days = Math.floor(ms / MS_DAY);
    return ru ? days + " " + pluralRu(days, "день", "дня", "дней") : days + (days === 1 ? " day" : " days");
  }

  function helperHints(lang) {
    var ru = lang === "ru";
    var now = Date.now();
    var hints = [];
    var live = liveEvents();
    if (!live.length) return hints;

    var feeds = sortedByTimeDesc(live.filter(function (e) { return e.type === "feed"; }));
    var forecast = computeForecast("feed");
    if (feeds.length && forecast.hasData && now - +forecast.nextTime > 5 * MS_MIN) {
      var ago = now - +new Date(feeds[0].time);
      hints.push({ id: "feed", text: ru
        ? "Последнее кормление было " + durationRu(ago) + " назад — по плану уже пора."
        : "The last feed was " + formatDuration(ago) + " ago — by the plan, one is due.",
        go: { main: "actions" } });
    }

    var nappies = live.filter(function (e) { return e.type === "diaper"; });
    var oldest = nappies.reduce(function (min, e) { return Math.min(min, +new Date(e.time)); }, now);
    if (now - oldest >= 2 * MS_DAY) {
      var dirty = sortedByTimeDesc(nappies.filter(function (e) {
        var kind = nappyOf(e);
        return kind === "dirty" || kind === "both";
      }))[0];
      var since = dirty ? now - +new Date(dirty.time) : now - oldest;
      if (since >= 2 * MS_DAY) {
        hints.push({ id: "dirty", text: ru
          ? "Грязного подгузника не было " + helperDays(since, true) + "."
          : "No dirty nappy for " + helperDays(since, false) + "." });
      }
    }

    var unpaired = unpairedSleeps().length;
    if (unpaired) {
      hints.push({ id: "unpaired", text: ru
        ? unpaired + " " + pluralRu(unpaired, "запись", "записи", "записей") + " сна без пары — они не входят в итоги."
        : unpaired + (unpaired === 1 ? " sleep entry has" : " sleep entries have") + " no pair, so the totals leave them out.",
        go: { main: "fixUps" } });
    }

    // With sync on, another copy already lives in the repository.
    var first = live.reduce(function (min, e) { return Math.min(min, +new Date(e.time)); }, now);
    if (!loadSyncConfig() && now - first > 14 * MS_DAY) {
      var at = null;
      try { at = Date.parse(localStorage.getItem(BACKUP_AT_KEY) || ""); } catch (e) { /* none */ }
      if (!isFinite(at) || now - at > BACKUP_NUDGE_AFTER) {
        hints.push({ id: "backup", text: isFinite(at)
          ? (ru ? "Резервную копию на этом телефоне делали " + helperDays(now - at, true) + " назад."
            : "This phone's last backup was " + helperDays(now - at, false) + " ago.")
          : (ru ? "На этом телефоне ещё не делали резервную копию." : "This phone hasn't saved a backup yet."),
          go: { settings: "exportJson" } });
      }
    }
    return hints.slice(0, 3);
  }

  function helperShowHints() {
    var lang = helperLang === "ru" ? "ru" : "en";
    var hints = helperHints(lang);
    if (!hints.length) return;
    var key = lang + ":" + hints.map(function (h) { return h.id + "=" + h.text; }).join("|");
    // Not said twice in a row: reopening the screen a minute later should
    // not stack the same lines up.
    var newest = el.helperLog.firstElementChild;
    var last = newest && newest.lastElementChild;
    if (last && last.getAttribute("data-hints") === key) return;
    var bubble = helperBubble("bot");
    bubble.setAttribute("data-topic", "hints");
    bubble.setAttribute("data-hints", key);
    helperText(bubble, "helper-title", lang === "ru" ? "Стоит заметить" : "Worth knowing");
    hints.forEach(function (hint) {
      var line = helperText(bubble, "helper-line helper-hint", "• " + hint.text);
      line.setAttribute("data-hint", hint.id);
      if (hint.go) helperButton(bubble, lang === "ru" ? "Открыть →" : "Show me →", function () { helperGo(hint.go); });
    });
  }

  // ---- what it could not place ----

  function loadHelperMisses() {
    try {
      var list = JSON.parse(localStorage.getItem(HELPER_MISSES_KEY) || "[]");
      return Array.isArray(list) ? list.filter(function (m) {
        return m && typeof m.q === "string" && typeof m.at === "string";
      }) : [];
    } catch (e) {
      return [];
    }
  }

  function helperMissed(question) {
    var q = cleanText(question, 200);
    if (!q) return;
    var list = loadHelperMisses().filter(function (m) { return m.q.toLowerCase() !== q.toLowerCase(); });
    list.unshift({ q: q, at: new Date().toISOString() });
    try {
      localStorage.setItem(HELPER_MISSES_KEY, JSON.stringify(list.slice(0, HELPER_MISSES_MAX)));
    } catch (e) { /* a lost note of a miss is no loss */ }
  }

  function renderHelperMisses() {
    var n = loadHelperMisses().length;
    el.helperMissesState.textContent = n
      ? n + (n === 1 ? " question it didn't understand." : " questions it didn't understand.")
      : "Nothing it didn't understand yet.";
    el.helperMissesCopy.hidden = !n;
    el.helperMissesClear.hidden = !n;
  }

  el.helperMissesCopy.addEventListener("click", function () {
    var text = "Questions the Baby Tracker helper didn't understand:\n\n" + loadHelperMisses().map(function (m) {
      var at = new Date(m.at);
      return formatDateShort(at) + " " + formatClockTime(at) + " — " + m.q;
    }).join("\n");
    copyText(text).then(function (ok) {
      showToast(ok ? "Copied — paste it into a message" : "Couldn't copy it");
    });
  });

  el.helperMissesClear.addEventListener("click", function () {
    try { localStorage.removeItem(HELPER_MISSES_KEY); } catch (e) { /* nothing kept */ }
    renderHelperMisses();
    showToast("Cleared");
  });

  // ---- speaking instead of typing ----

  // The browser's own speech recogniser: Apple's on an iPhone — the same one
  // as the microphone on the keyboard — and Google's in Chrome. Either may
  // send the sound to its maker to be turned into text, which makes it a way
  // out of the phone like Ask an AI, so it is asked for once and can be
  // turned off. Only the text comes back, it goes into the box exactly as if
  // it had been typed, and nothing is logged without the same ✓.
  var HelperRecognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var helperRec = null;
  var helperRecTimer = null;

  function loadHelperVoice() {
    try {
      var v = JSON.parse(localStorage.getItem(HELPER_VOICE_KEY) || "null");
      if (v && typeof v === "object") {
        return { on: v.on === true, ru: v.ru === true };
      }
    } catch (e) { /* asked afresh */ }
    return { on: false, ru: false };
  }

  function saveHelperVoice(change) {
    var v = loadHelperVoice();
    Object.keys(change).forEach(function (k) { v[k] = change[k]; });
    try { localStorage.setItem(HELPER_VOICE_KEY, JSON.stringify(v)); } catch (e) { /* asked again next time */ }
  }

  // English unless RU at the top of the helper has been switched on. Kept as
  // "ru" rather than the "lang" of 118 and 119, which set itself from
  // whatever was last spoken: a phone that had once been spoken to in
  // Russian would otherwise go on listening in Russian with nobody having
  // asked it to.
  function helperVoiceLang() {
    return loadHelperVoice().ru ? "ru" : "en";
  }

  function renderHelperVoice() {
    el.helperMic.hidden = !HelperRecognition;
    el.helperRu.hidden = !HelperRecognition;
    el.helperRu.setAttribute("aria-pressed", helperVoiceLang() === "ru" ? "true" : "false");
    el.helperVoiceOn.checked = !!HelperRecognition && loadHelperVoice().on;
    el.helperVoiceOn.disabled = !HelperRecognition;
    if (!HelperRecognition) {
      el.helperVoiceHint.textContent = "This browser cannot turn speech into text for a web page. Tap the box instead and use the microphone on the keyboard — that works anywhere.";
    }
  }

  // 🎤, or 💬 held. Asked first if speech has not been allowed on this phone;
  // with no recogniser at all, the box gets the keyboard, whose own
  // microphone is the next best thing. Called straight from a touch: a phone
  // lets a page start the microphone, or bring up the keyboard, only then.
  function helperListen() {
    if (!HelperRecognition) {
      el.helperInput.focus();
      return;
    }
    if (!loadHelperVoice().on) {
      helperAskVoice();
      return;
    }
    helperVoiceStart(helperVoiceLang());
  }

  function helperAskVoice() {
    var bubble = helperBubble("bot");
    bubble.setAttribute("data-topic", "voice");
    helperText(bubble, "helper-title", "🎤 Speaking to it");
    helperText(bubble, "helper-line",
      "Speech is turned into text by the phone, not by this app: on an iPhone by Apple, as with the microphone on the keyboard; in Chrome by Google. The sound may go to their servers. Only the text comes back here, and nothing is logged until you tap ✓.");
    var yes = helperButton(bubble, "🎤 Turn on and speak", function () {
      saveHelperVoice({ on: true });
      helperVoiceStart(helperVoiceLang());
    });
    yes.classList.add("helper-action-main");
    helperButton(bubble, "No, I'll type", function () {
      el.helperInput.focus();
    });
    helperScroll();
  }

  function helperVoiceStart(lang) {
    helperVoiceStop();
    var rec;
    try {
      rec = new HelperRecognition();
      rec.lang = lang === "ru" ? "ru-RU" : "en-GB";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
    } catch (e) {
      helperVoiceFailed("start");
      return;
    }
    var said = "";
    var failed = null;
    rec.onresult = function (ev) {
      var text = "";
      for (var i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
      said = text;
      if (helperRec === rec) el.helperInput.value = text.trim();
    };
    rec.onerror = function (ev) { failed = (ev && ev.error) || "error"; };
    rec.onend = function () {
      if (helperRec !== rec) return;
      helperRec = null;
      clearTimeout(helperRecTimer);
      helperVoiceShow(null);
      if (said.trim()) {
        helperAsk(said);
      } else {
        el.helperInput.value = "";
        helperVoiceFailed(failed || "no-speech");
      }
    };
    helperRec = rec;
    try {
      rec.start();
    } catch (e) {
      helperRec = null;
      helperVoiceFailed("start");
      return;
    }
    // A recogniser that never hears the end of a sentence would otherwise
    // keep the microphone on until the screen is left.
    helperRecTimer = setTimeout(function () {
      if (helperRec === rec) { try { rec.stop(); } catch (e) { /* already over */ } }
    }, HELPER_LISTEN_MAX);
    helperVoiceShow(lang);
  }

  // Abandoned, not finished: whatever was half-heard is not asked.
  function helperVoiceStop() {
    var rec = helperRec;
    helperRec = null;
    clearTimeout(helperRecTimer);
    if (rec) { try { rec.abort(); } catch (e) { /* already over */ } }
    helperVoiceShow(null);
  }

  function helperVoiceShow(lang) {
    var on = !!lang;
    el.helperMic.classList.toggle("listening", on);
    el.helperMic.setAttribute("aria-label", on ? "Stop listening" : "Speak");
    el.helperVoice.hidden = !on;
    if (!on) {
      el.helperInput.placeholder = "Type a question…";
      return;
    }
    el.helperInput.value = "";
    el.helperInput.placeholder = "Listening…";
    el.helperVoiceState.textContent = lang === "ru" ? "🎤 Listening — in Russian" : "🎤 Listening — in English";
  }

  function helperVoiceFailed(code) {
    var text;
    if (code === "not-allowed" || code === "service-not-allowed") {
      text = "The microphone isn't allowed. Allow it when the phone asks (on an iPhone: Settings → Apps → Safari → Microphone). Meanwhile, tap the box and use 🎤 on the keyboard.";
    } else if (code === "network") {
      text = "Speech recognition isn't available right now — no connection. Type it, or use 🎤 on the keyboard.";
    } else if (code === "no-speech" || code === "aborted") {
      text = "Didn't catch anything — tap 🎤 and say it again.";
    } else {
      text = "Couldn't make out what was said. Type it, or use 🎤 on the keyboard.";
    }
    var bubble = helperBubble("bot");
    bubble.setAttribute("data-topic", "voice");
    helperText(bubble, "helper-line", text);
    helperScroll();
  }

  el.helperMic.addEventListener("click", function () {
    if (helperRec) {
      // Finished rather than abandoned: what has been said so far is asked.
      try { helperRec.stop(); } catch (e) { helperVoiceStop(); }
      return;
    }
    helperListen();
  });

  // Kept until tapped again. Tapped while it listens, it starts again in the
  // other language rather than finishing the sentence in the wrong one.
  el.helperRu.addEventListener("click", function () {
    var lang = helperVoiceLang() === "ru" ? "en" : "ru";
    saveHelperVoice({ ru: lang === "ru" });
    renderHelperVoice();
    if (helperRec) helperVoiceStart(lang);
  });

  el.helperVoiceOn.addEventListener("change", function () {
    saveHelperVoice({ on: el.helperVoiceOn.checked });
  });

  // Held, the 💬 opens the helper already listening. It starts on letting go
  // rather than at the half-second mark: the microphone can be started only
  // straight off a touch, and a timer is not one. Lit up once it has been held
  // long enough, so the moment to let go is plain.
  var helperHoldTimer = null;
  var helperWasHeld = false;
  var helperHeldAt = 0;

  function cancelHelperHold() {
    if (helperHoldTimer) clearTimeout(helperHoldTimer);
    helperHoldTimer = null;
    helperWasHeld = false;
    el.helperTopOpen.classList.remove("helper-held");
  }

  el.helperTopOpen.addEventListener("pointerdown", function () {
    cancelHelperHold();
    helperHoldTimer = setTimeout(function () {
      helperHoldTimer = null;
      helperWasHeld = true;
      el.helperTopOpen.classList.add("helper-held");
    }, HELPER_HOLD_MS);
  });
  el.helperTopOpen.addEventListener("pointerup", function () {
    var held = helperWasHeld;
    cancelHelperHold();
    if (!held) return;
    helperHeldAt = Date.now();
    openHelper();
    helperListen();
  });
  el.helperTopOpen.addEventListener("pointercancel", cancelHelperHold);
  el.helperTopOpen.addEventListener("pointerleave", cancelHelperHold);
  el.helperTopOpen.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });

  function openHelper() {
    if (!el.helperLog.children.length) {
      helperLang = "en";
      var hello = helperBubble("bot");
      helperText(hello, "helper-line",
        "Ask where something is in the app, or about the log — the last feed, yesterday's nappies, last night's sleep, what's next.");
      helperText(hello, "helper-line",
        "Or say what happened — \"fed on the left 15 min, 10 min ago\" — and it logs it once you've checked it.");
    }
    helperShowHints();
    renderHelperChips();
    renderHelperVoice();
    showScreen("helper");
  }

  el.helperOpen.addEventListener("click", openHelper);
  el.helperTopOpen.addEventListener("click", function () {
    // The tap a held button still produces on letting go is not a second
    // opening.
    if (Date.now() - helperHeldAt < 1000) return;
    openHelper();
  });
  el.helperBack.addEventListener("click", showMain);
  el.helperForm.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var typed = el.helperInput.value;
    helperVoiceStop();
    helperAsk(typed);
  });

  // ---------- version ----------

  function renderVersion() {
    el.appVersion.textContent = "v" + APP_VERSION;
    el.settingsVersion.textContent = APP_VERSION;
  }

  // A phone can sit on an old copy for days: the browser has the page cached
  // and nothing on screen says so. Asking for the document under a URL it has
  // never seen is the one thing that reliably defeats the cache. The query is
  // not read by anything, and localStorage is scoped to the origin, so the log
  // is untouched.
  // The way out of anything the offline copy has got wrong, and the reason it
  // is safe to keep one at all.
  //
  // The ?r= it asks for is the escape: the worker answers that one from the
  // network and never from what it holds, so getting a fresh copy does not
  // depend on any of the tidying below finishing, or even starting. The
  // tidying is the second belt — it clears the store and takes the worker off,
  // so the fresh page comes up on nothing at all — and it gets a moment to
  // happen before the reload goes ahead without it.
  //
  // Offline it does none of that. The kept copy is then the only copy there
  // is, and throwing it away because somebody tapped the version number would
  // leave them nothing to open until the signal came back, which is the
  // opposite of the favour being asked for.
  function reloadFresh() {
    var base = location.href.split("#")[0].split("?")[0];
    var done = false;
    var go = function () {
      if (done) return;
      done = true;
      location.replace(base + "?r=" + Date.now());
    };
    if (navigator.onLine === false) return go();
    var jobs = [];
    if (window.caches && caches.keys) {
      jobs.push(caches.keys().then(function (names) {
        return Promise.all(names.map(function (name) { return caches.delete(name); }));
      }));
    }
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
        return Promise.all(regs.map(function (reg) { return reg.unregister(); }));
      }));
    }
    if (!jobs.length) return go();
    Promise.all(jobs).then(go, go);
    // Deleting a store the worker still holds open can sit there for a second
    // or more, and a button that does nothing for a second gets tapped again.
    setTimeout(go, 400);
  }

  el.appVersion.addEventListener("click", reloadFresh);

  // Versions 110 to 113 could download an AI model of several hundred
  // megabytes into this browser. It was taken out in 114 — on a 4 GB iPhone it
  // closed the page or made up numbers — and whatever it left behind goes with
  // it. The offline copy's worker clears the same caches on its next update;
  // this is for a phone where the worker is not running.
  (function () {
    try { localStorage.removeItem("baby-tracker-local-ai"); } catch (e) { /* nothing to free */ }
    if (!window.caches || !caches.keys) return;
    caches.keys().then(function (names) {
      return Promise.all(names.filter(function (name) {
        return name.indexOf("webllm/") === 0;
      }).map(function (name) { return caches.delete(name); }));
    }).catch(function () {});
  })();

  // ---------- the offline copy ----------

  // Keeping the app's own three files where the browser can reach them without
  // a connection. Nothing about the log depends on this and never did: entries
  // have always been written straight to this browser's storage. What needed
  // the network was fetching the app itself, every single time — which is why
  // a phone that loses signal at 3am could find nothing to open.
  //
  // Only over http. A copy opened straight off the disk has no origin to
  // register against and does not need one; it is already as local as it gets.
  function keepAnOfflineCopy() {
    if (location.protocol === "file:") return;
    if (!navigator.serviceWorker || !navigator.serviceWorker.register) return;
    // The version goes in the URL so that a release replaces the worker rather
    // than leaving the old one in charge, and updateViaCache keeps the browser
    // from answering out of its own store — a fix to the caching must never be
    // the one thing the caching holds back.
    var start = function () {
      navigator.serviceWorker.register("sw.js?v=" + APP_VERSION, { updateViaCache: "none" })
        .catch(function () { /* an app that will not cache still runs */ });
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start);
  }

  keepAnOfflineCopy();

  // ---------- update check ----------

  // Waiting for someone to notice the number at the bottom of the screen is no
  // way to find out you are three versions behind. version.json is a couple of
  // dozen bytes and says what is deployed; the running copy says what it is.
  var lastVersionCheck = 0;
  var updateSeen = null;     // the version being offered, once one is found
  var updateDismissed = null; // ...and the one already waved away

  function renderUpdateBanner() {
    var show = !!updateSeen && updateSeen !== updateDismissed;
    if (show) el.updateVersion.textContent = "v" + updateSeen;
    el.updateBanner.hidden = !show;
  }

  function checkForUpdate() {
    // Nothing to fetch from disk — a file:// page cannot read its own folder,
    // and a copy opened that way is not one that updates.
    if (location.protocol === "file:") return;
    var now = Date.now();
    if (lastVersionCheck && now - lastVersionCheck < VERSION_CHECK_GAP) return;
    lastVersionCheck = now;
    // no-store asks the browser not to serve this from its cache; the query
    // defeats anything sitting in front of it. A cached answer to "is there a
    // newer version" is the one reply with no value at all.
    fetch(VERSION_URL + "?t=" + now, { cache: "no-store" })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data) return;
        var remote = parseInt(data.version, 10);
        var local = parseInt(APP_VERSION, 10);
        // Only ever offer to go forwards. A rollback, or a copy built from a
        // branch, leaves the running version ahead — not something to nag about.
        if (!isFinite(remote) || !isFinite(local) || remote <= local) return;
        updateSeen = String(remote);
        renderUpdateBanner();
      })
      .catch(function () {
        // Being offline is the ordinary case here, not a fault worth a banner.
      });
  }

  el.updateReload.addEventListener("click", reloadFresh);

  // Three in the morning is nobody's moment to update. It comes back on its
  // own if a later version turns up.
  el.updateDismiss.addEventListener("click", function () {
    updateDismissed = updateSeen;
    renderUpdateBanner();
  });

  // ---------- clock & render ----------

  // No clock of its own any more. Every phone that runs this already shows
  // one in its status bar, an inch above and in a bigger typeface — the two
  // sat in the same screenshot saying the same minute. The row it used to
  // share now carries the name instead, which had a whole line to itself.
  function renderClock() {
    var now = new Date();
    var days = ageDaysAt(now);
    el.topDate.textContent = formatDateShort(now) +
      (days !== null && days >= 0 ? " · " + formatAgeShort(days) : "");
  }

  function renderAll(opts) {
    var withLog = !opts || opts.log !== false;
    renderClock();
    renderClockBanner();
    renderName();
    renderSleepBanner();
    renderSleepButton();
    renderFeedSplit();
    renderForecast();
    renderGettingStarted();
    renderFixUps();
    renderTempBanner();
    renderMeasurements();
    renderPlanSoon();
    renderLeapBanner();
    renderShopBadge();
    renderRotaBanner();
    renderCryBanner();
    renderRoutineNow();
    renderRoutineStrip();
    renderTonightPlan();
    renderGoalsPlanBanner();
    renderRotaPlanOffer();
    recordGuesses(new Date());
    // Only while it is being looked at: it reads the whole log, and nobody is
    // served by rebuilding it behind a screen nobody is on.
    if (!el.screenHandover.hidden) renderHandover();
    if (!el.screenShop.hidden) renderShopping();
    // The calendar only, not the day editor above it — that one holds
    // focused selects and time inputs mid-edit, and a periodic rebuild
    // would drop whatever was half-chosen.
    if (!el.screenLeaps.hidden) renderLeapPanel();
    if (!el.screenRota.hidden) renderRotaWeek();
    // The progress panel only: the list below it holds time inputs somebody
    // may be part-way through setting, and a periodic rebuild would drop them.
    if (!el.screenRoutine.hidden) renderRoutineProgress();
    reconcileNoise();
    renderNoise();
    checkRemind();
    renderRemind();
    checkPlanNudge();
    renderCry();
    if (withLog) renderLog();
  }

  function tick() {
    // The log shows fixed clock times, so it only needs rebuilding when the
    // date rolls over or a running sleep keeps growing today's total.
    var needLog = logOpen && (dayKeyOf(new Date()) !== lastLogDayKey || isSleepingNow());
    renderAll({ log: needLog });
  }

  renderVersion();
  buildHandoverChips();
  applyHandoverChrome();
  buildLangChips(el.shopLangs);
  applyShopChrome();
  renderNameFonts();
  renderZone();
  toggleNameFonts(false);
  el.nameFontsToggle.addEventListener("click", function () { toggleNameFonts(!nameFontsOpen); });
  renderAiPrefs();
  renderAiTargets();
  renderPlanChips();
  renderPlans();
  checkForUpdate();
  pruneOnStartup();
  buildIntervalOptions();
  buildFeedingOptions();
  buildFedOptions(0);
  el.syncRepo.value = syncConfig ? syncConfig.repo : "";
  renderSyncState();
  startSyncPolling();
  if (syncConfig) syncNow("open");
  handleShareHash();
  syncManualFields();
  renderDobEcho();
  renderAll();
  setInterval(tick, 30 * 1000);

  // iOS freezes timers in the background, so refresh the moment the app
  // comes back instead of showing stale numbers for up to half a minute.
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) return;
    renderAll();
    if (syncConfig) syncNow("resume");
    checkForUpdate();
  });
  window.addEventListener("focus", function () { renderAll(); });
  window.addEventListener("pageshow", function () { renderAll(); });
})();
