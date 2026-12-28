/* Scottsdale Flying Club — hCaptcha submit guard
   =================================================================
   Web3Forms renders the hCaptcha widget itself, from the
   <div class="h-captcha" data-captcha="true"> in the form plus their
   client script. What it does NOT do is stop a submission with an
   unsolved captcha: their docs tell you to add that check yourself.

   Without this file, someone who ignores the checkbox gets their
   submission rejected by Web3Forms and lands on an error page with
   their message gone. This stops it in the page instead and says why.

   Deliberate properties:
     - Does nothing at all on a form with no captcha widget, so it is
       safe to load on any page.
     - If this file never loads, the form still works exactly as it
       does today. The captcha is then enforced server-side only,
       which is uglier but not broken.
     - It never clears or resubmits the form.
   ================================================================= */
(function () {
  "use strict";

  var MESSAGE = "Please tick the \u201cI am human\u201d box above before sending.";

  function token(form) {
    var el = form.querySelector('[name="h-captcha-response"]');
    return el ? String(el.value || "").trim() : "";
  }

  /* Exposed so waitlist.js can make the same check before it writes a
     row to the club's sheet. A row written for a submission Web3Forms
     is about to reject would be a waiting-list entry with no email. */
  window.sfcCaptchaUnsolved = function (form) {
    return !!form.querySelector(".h-captcha") && token(form) === "";
  };

  function warn(form) {
    var box = form.querySelector(".captcha-warning");
    if (!box) {
      box = document.createElement("p");
      box.className = "captcha-warning";
      box.setAttribute("role", "alert");
      var widget = form.querySelector(".h-captcha");
      if (widget && widget.parentNode) {
        widget.parentNode.insertBefore(box, widget.nextSibling);
      } else {
        form.appendChild(box);
      }
    }
    box.textContent = MESSAGE;
  }

  function clear(form) {
    var box = form.querySelector(".captcha-warning");
    if (box && box.parentNode) box.parentNode.removeChild(box);
  }

  Array.prototype.forEach.call(document.querySelectorAll("form"), function (form) {
    if (!form.querySelector(".h-captcha")) return;

    form.addEventListener("submit", function (ev) {
      if (window.sfcCaptchaUnsolved(form)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();   /* keep waitlist.js off a doomed submit */
        warn(form);
        var widget = form.querySelector(".h-captcha");
        if (widget && widget.scrollIntoView) {
          widget.scrollIntoView({ block: "center" });
        }
      } else {
        clear(form);
      }
    });
  });
})();
