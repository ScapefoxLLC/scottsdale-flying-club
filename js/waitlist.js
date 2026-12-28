/* Scottsdale Flying Club — waiting-list integration
   =================================================================
   The application form posts to Web3Forms the ordinary way, with no
   JavaScript involved: that email is the record of an application and
   must keep working whatever happens here.

   This file adds one extra step on top. On submit it sends the same
   answers as JSON to the club's Google Apps Script web app, which
   appends a row to the "Wait List" tab of the club's sheet. Then it
   lets the normal submit carry on to Web3Forms as usual.

   Deliberate properties:
     - Best effort. If the sheet write fails, times out, or this file
       never loads, the applicant still reaches applied.html and the
       club still gets the email. Nothing is said to the applicant,
       because nothing they did went wrong.
     - It never blocks for more than SHEET_TIMEOUT_MS.
     - Extra JSON keys are ignored by the current script, so every
       answer is sent now and the server can start storing more of
       them without this file changing.

   Content-Type must be text/plain;charset=utf-8. Apps Script does not
   answer CORS preflight, and application/json would trigger one.
   ================================================================= */
(function () {
  "use strict";

  var ENDPOINT = "https://script.google.com/macros/s/AKfycbxxJ1guC-P_OHSW8PouWi9LGUBMWLw_WaM32H1mHT5ZAbYBouLWbMrtz_Ge6vQVwg_ljA/exec";
  var SHEET_TIMEOUT_MS = 5000;

  var form = document.querySelector("form.form--application");
  if (!form || typeof window.fetch !== "function") return;

  /* Field name on the form -> key in the JSON payload. The first eight
     keys below are the ones the script stores today; the rest are sent
     and currently ignored. Rename a form field and you must rename it
     here too. */
  var EXTRA = {
    "First name": "firstName",
    "Last name": "lastName",
    "WhatsApp number": "whatsapp",
    "Highest certificate": "highestCertificate",
    "Certificate year": "certificateYear",
    "Medical date": "medicalDate",
    "Flight review date": "flightReviewDate",
    "Ratings and endorsements": "ratings",
    "Hours last 12 months": "hoursLast12Months",
    "Night time": "nightTime",
    "Cross country time": "crossCountryTime",
    "Instrument time": "instrumentTime",
    "Arrow time": "arrowTime",
    "Types flown": "typesFlown",
    "Mountain flying": "mountainFlying",
    "Checkride failures": "checkrideFailures",
    "Checkride failure detail": "checkrideFailureDetail",
    "Certificate action": "certificateAction",
    "Certificate action detail": "certificateActionDetail",
    "Accident or incident": "accidentOrIncident",
    "Accident or incident detail": "accidentOrIncidentDetail",
    "Previous clubs": "previousClubs",
    "Hours per month": "hoursPerMonth",
    "When flying": "whenFlying",
    "Overnight trips": "overnightTrips",
    "Mexico": "mexico",
    "Business use": "businessUse",
    "Business hours per month": "businessHoursPerMonth",
    "Helping out": "helpingOut",
    "Meeting attendance": "meetingAttendance",
    "Replacing the Arrow": "replacingTheArrow",
    "Address": "address",
    "Occupation": "occupation",
    "How you found us": "howYouFoundUs",
    "Comments": "comments"
  };

  function all(fd, name) {
    return fd.getAll(name).map(function (v) { return String(v).trim(); })
             .filter(function (v) { return v !== ""; });
  }
  function one(fd, name) { return all(fd, name).join(", "); }

  function cut(s, n) { return s.length > n ? s.slice(0, n - 1).trim() + "\u2026" : s; }

  /* The server wants a finite number >= 0 and rejects the row otherwise.
     The inputs are pattern-restricted, so this only catches oddities. */
  function num(v) {
    var n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.]/g, ""));
    return (isFinite(n) && n >= 0) ? n : 0;
  }

  function buildPayload() {
    var fd = new FormData(form);

    var certs = [one(fd, "Highest certificate")]
      .concat(all(fd, "Ratings and endorsements"))
      .filter(Boolean).join(", ");

    var about = one(fd, "How you found us");
    var comments = one(fd, "Comments");
    if (comments) about += "\n\nComments: " + comments;

    var payload = {
      /* stored today */
      name: cut((one(fd, "First name") + " " + one(fd, "Last name")).trim(), 200),
      email: cut(one(fd, "email"), 200),
      phone: cut(one(fd, "Phone"), 200),
      certifications: cut(certs || "Not given", 200),
      totalTime: num(one(fd, "Total time")),
      picTime: num(one(fd, "PIC time")),
      complexTime: num(one(fd, "Complex time")),
      about: cut(about, 5000),
      /* honeypot: the form's existing trap, in the key the script reads.
         A bot that ticks it gets {"ok":true} and no row, and Web3Forms
         rejects the same submission on its own side. */
      website: fd.get("botcheck") ? "bot" : "",
      source: "scottsdaleflyingclub.org/apply.html"
    };

    Object.keys(EXTRA).forEach(function (field) {
      payload[EXTRA[field]] = cut(one(fd, field), 5000);
    });

    /* Hours and counts want to be numbers in the sheet, not text: these are
       the columns the club sorts and filters on, and a text "888" will not
       sort against a numeric 900. A blank stays blank — an unanswered
       optional field is not a claim of zero hours. */
    ["hoursLast12Months", "nightTime", "crossCountryTime", "instrumentTime",
     "arrowTime", "hoursPerMonth", "businessHoursPerMonth"
    ].forEach(function (key) {
      if (payload[key] !== "") payload[key] = num(payload[key]);
    });

    return payload;
  }

  function sendToSheet() {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, SHEET_TIMEOUT_MS);

    var opts = {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(buildPayload())
    };
    if (ctrl) opts.signal = ctrl.signal;

    return fetch(ENDPOINT, opts)
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data || data.ok !== true) {
          console.warn("Wait-list row not written:", (data && data.error) || "unknown");
        }
      })
      .catch(function (err) { console.warn("Wait-list endpoint unreachable:", err); })
      .then(function () { clearTimeout(timer); });
  }

  var handedOff = false;

  form.addEventListener("submit", function (ev) {
    if (handedOff) return;                 // second pass: let Web3Forms have it
    if (!form.checkValidity()) return;     // the browser will stop it anyway

    /* captcha-guard.js normally stops an unsolved captcha before this
       listener ever runs. This repeats the check in case that file did
       not load: writing a row for a submission Web3Forms is about to
       reject would leave a waiting-list entry the club never hears
       about, which is worse than no row at all. */
    if (typeof window.sfcCaptchaUnsolved === "function" &&
        window.sfcCaptchaUnsolved(form)) {
      ev.preventDefault();
      return;
    }

    ev.preventDefault();

    var btn = form.querySelector('button[type="submit"]');
    var label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Sending\u2026"; }

    sendToSheet().then(function () {
      handedOff = true;
      if (btn) { btn.disabled = false; btn.textContent = label; }
      form.submit();                       // on to Web3Forms and applied.html
    });
  });
})();
