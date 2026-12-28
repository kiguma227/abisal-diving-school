(function () {
  "use strict";

  var Abisal = window.Abisal || {};
  var SEND_TIMEOUT = 20000;
  var card, title, text, facts, action, live;
  var state = "loading";
  var booking = null;
  var confirming = false;
  var sending = false;
  var request = 0;

  function t(key) {
    return Abisal.i18n.t(key);
  }

  function setText(el, key) {
    el.setAttribute("data-i18n", key);
    Abisal.i18n.renderText(el);
  }

  function addFact(label, value) {
    var row = document.createElement("div");
    row.className = "facts__row";
    var dt = document.createElement("dt");
    dt.textContent = label;
    var dd = document.createElement("dd");
    dd.textContent = value;
    row.appendChild(dt);
    row.appendChild(dd);
    facts.appendChild(row);
  }

  function sessionDate(startsAt) {
    var value = Abisal.i18n.fmt.date(new Date(startsAt), {
      timeZone: "Europe/Madrid",
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
    return value.charAt(0).toLocaleUpperCase(Abisal.i18n.locale()) + value.slice(1);
  }

  function render() {
    setText(title, "cancel." + state + "Title");
    setText(text, "cancel." + state + "Text");
    facts.textContent = "";
    facts.hidden = !booking;
    if (booking) {
      addFact(t("cancel.session"), sessionDate(booking.startsAt));
      addFact(t("cancel.people"), Abisal.i18n.fmt.number(booking.people));
    }
    action.hidden = state !== "active" && state !== "failed";
    setText(action.querySelector(".btn__label"), sending ? "cancel.sending" : state === "failed" ? "cancel.retry" : "cancel.confirm");
    if (sending) action.setAttribute("aria-disabled", "true");
    else action.removeAttribute("aria-disabled");
  }

  function show(next, details) {
    state = next;
    booking = details;
    render();
    title.focus({ preventScroll: true });
  }

  function send(confirm) {
    var current = (request += 1);
    var controller = new AbortController();
    var timer = window.setTimeout(function () {
      controller.abort();
    }, SEND_TIMEOUT);
    confirming = confirm;
    sending = true;
    render();
    live.textContent = confirm ? t("cancel.sending") : "";
    window.fetch(card.getAttribute("data-endpoint"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: window.location.hash.slice(1), confirm: confirm }),
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal
    }).then(function (response) {
      return response.json();
    }).then(function (result) {
      if (["active", "cancelled", "closed", "gone"].indexOf(result.state) === -1) throw new Error("unexpected");
      return result;
    }).then(function (result) {
      if (current !== request) return;
      sending = false;
      live.textContent = "";
      show(confirm && result.state === "cancelled" ? "done" : result.state, result.startsAt ? result : null);
    }, function () {
      if (current !== request) return;
      sending = false;
      live.textContent = "";
      show("failed", booking);
    }).finally(function () {
      window.clearTimeout(timer);
    });
  }

  function load() {
    state = "loading";
    booking = null;
    send(false);
  }

  function start() {
    card = document.getElementById("cancel-card");
    title = document.getElementById("cancel-title");
    text = document.getElementById("cancel-text");
    facts = document.getElementById("cancel-facts");
    action = document.getElementById("cancel-action");
    live = document.getElementById("cancel-live");
    Abisal.i18n.init();
    try {
      Abisal.glass.init();
    } catch (e) {
      if (window.console && console.warn) console.warn("Abisal: glass could not start", e);
    }
    action.addEventListener("click", function () {
      if (!sending) send(state === "failed" ? confirming : true);
    });
    document.addEventListener("abisal:lang", render);
    window.addEventListener("hashchange", load);
    load();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
