/* ==========================================================================
   VADA RADAR — The People's Ranking page logic
   Talks to the same-origin /api/rankings API. All counts come from the server.
   ========================================================================== */
(function () {
  "use strict";

  var DATA = window.VADA_DATA;
  if (!DATA || !Array.isArray(DATA.stalls)) return;

  var TAGS = Array.isArray(DATA.rankTags) ? DATA.rankTags : [];
  var TAG_LABEL = {};
  TAGS.forEach(function (tag) {
    TAG_LABEL[tag.id] = tag.label;
  });

  var STALLS = DATA.stalls;
  var STALL_BY_ID = {};
  var STALL_ORDER = {};
  STALLS.forEach(function (stall, index) {
    STALL_BY_ID[stall.id] = stall;
    STALL_ORDER[stall.id] = index;
  });

  var MIN_REVIEW = 4;
  var MAX_REVIEW = 280;
  var MAX_NAME = 24;
  var POLL_MS = 15000;

  var VOUCH_ICON =
    '<svg class="vouch-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3 4.9 13.6a4.6 4.6 0 0 1 0-6.7 4.4 4.4 0 0 1 6.4 0l.7.8.7-.8a4.4 4.4 0 0 1 6.4 0 4.6 4.6 0 0 1 0 6.7Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>';
  var REVIEW_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5h15v10.5H11l-4.5 4v-4H4.5Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M8 9.5h8M8 12.5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  /* ------------------------------------------------------------------------
     DOM references
     ------------------------------------------------------------------------ */
  function $(id) {
    return document.getElementById(id);
  }

  var tickerTrack = $("tickerTrack");
  var rankUpdated = $("rankUpdated");
  var rankTotalVotes = $("rankTotalVotes");
  var rankTotalReviews = $("rankTotalReviews");
  var liveNote = $("liveNote");
  var liveBadge = $("liveBadge");
  var liveBadgeText = $("liveBadgeText");
  var rankOfflineWrap = $("rankOfflineWrap");
  var podiumSection = $("podiumSection");
  var podium = $("podium");
  var boardSection = $("board");
  var leaderboard = $("leaderboard");
  var boardEmpty = $("boardEmpty");
  var boardCount = $("boardCount");
  var rankSearch = $("rankSearch");
  var rankAnnounce = $("rankAnnounce");
  var toast = $("toast");

  var vouchDialog = $("vouchDialog");
  var vouchForm = $("vouchForm");
  var vouchClose = $("vouchClose");
  var vouchCancel = $("vouchCancel");
  var vouchKicker = $("vouchKicker");
  var vouchTitle = $("vouchTitle");
  var vouchSub = $("vouchSub");
  var vouchTags = $("vouchTags");
  var vouchHint = $("vouchHint");
  var vouchError = $("vouchError");
  var vouchRemove = $("vouchRemove");
  var vouchSubmit = $("vouchSubmit");

  var reviewDialog = $("reviewDialog");
  var reviewForm = $("reviewForm");
  var reviewClose = $("reviewClose");
  var reviewCancel = $("reviewCancel");
  var reviewTitle = $("reviewTitle");
  var reviewSub = $("reviewSub");
  var reviewDirections = $("reviewDirections");
  var reviewCount = $("reviewCount");
  var reviewList = $("reviewList");
  var reviewFormTitle = $("reviewFormTitle");
  var reviewTags = $("reviewTags");
  var reviewTagHint = $("reviewTagHint");
  var reviewName = $("reviewName");
  var reviewText = $("reviewText");
  var reviewError = $("reviewError");
  var reviewRemove = $("reviewRemove");
  var reviewSubmit = $("reviewSubmit");

  if (!leaderboard || !vouchDialog || !reviewDialog) return;

  /* ------------------------------------------------------------------------
     State + helpers
     ------------------------------------------------------------------------ */
  var snapshot = null;
  var statsById = {};
  var appliedSeq = 0;
  var requestSeq = 0;
  var lastReceivedAt = 0;
  var pollPaused = false;
  var offline = false;
  var lastSignature = "";
  var toastTimer = null;
  var state = { query: "" };
  var deepLinkStallId = null;
  try {
    deepLinkStallId = new URLSearchParams(window.location.search).get("stall");
  } catch (err) {
    deepLinkStallId = null;
  }
  var deepLinkHandled = false;
  var targetStallId = null;

  var ctx = {
    vouch: { stallId: null, selected: [], wasVoted: false, busy: false, scope: "leaderboard" },
    review: { stallId: null, selected: [], mine: null, busy: false, scope: "leaderboard" }
  };

  function escapeMap(ch) {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&#39;";
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, escapeMap);
  }

  function cleanText(value) {
    return String(value == null ? "" : value)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tagLabel(id) {
    return TAG_LABEL[id] || id;
  }

  function plural(count, one, many) {
    return count + " " + (count === 1 ? one : many);
  }

  function truncate(text, max) {
    var str = String(text || "");
    return str.length > max ? str.slice(0, max - 1).trimEnd() + "…" : str;
  }

  function formatDate(ts) {
    var date = new Date(Number(ts) || Date.now());
    try {
      return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    } catch (err) {
      return date.toDateString();
    }
  }

  function showToast(message, duration) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, duration || 3600);
  }

  function announce(message) {
    if (!rankAnnounce) return;
    rankAnnounce.textContent = "";
    window.setTimeout(function () {
      rankAnnounce.textContent = message;
    }, 40);
  }

  function yourVotes() {
    return (snapshot && snapshot.you && snapshot.you.votes) || {};
  }

  function yourReviews() {
    return (snapshot && snapshot.you && snapshot.you.reviews) || {};
  }

  function isVoted(stallId) {
    return Object.prototype.hasOwnProperty.call(yourVotes(), stallId);
  }

  function yourReview(stallId) {
    var reviews = yourReviews();
    return Object.prototype.hasOwnProperty.call(reviews, stallId) ? reviews[stallId] : null;
  }

  function startTicker() {
    if (!tickerTrack) return;
    var group = tickerTrack.querySelector(".ticker-group");
    if (!group) return;
    for (var i = 0; i < 7; i++) {
      var clone = group.cloneNode(true);
      clone.setAttribute("aria-hidden", "true");
      tickerTrack.appendChild(clone);
    }
  }

  /* ------------------------------------------------------------------------
     API
     ------------------------------------------------------------------------ */
  function friendlyError(err, fallback) {
    return err && err.status && err.message ? err.message : fallback;
  }

  function apiRequest(method, url, body) {
    var opts = {
      method: method,
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    };
    if (body != null) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(url, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (err) {
          data = null;
        }
        if (!res.ok || !data || data.ok !== true) {
          var error = new Error(data && data.error ? data.error : "Something went wrong. Try again.");
          error.status = res.status;
          throw error;
        }
        return data;
      });
    });
  }

  function refresh(opts) {
    opts = opts || {};
    var id = ++requestSeq;
    return apiRequest("GET", "api/rankings")
      .then(function (data) {
        if (id < appliedSeq) return;
        appliedSeq = id;
        applySnapshot(data, { live: !!opts.live });
      })
      .catch(function (err) {
        if (id < appliedSeq) return;
        handleFetchFailure(err);
      });
  }

  function applyWriteSnapshot(data, id) {
    if (id >= appliedSeq) {
      appliedSeq = id;
      applySnapshot(data, { live: false });
    }
  }

  function setOfflineBadge(isOffline) {
    if (liveBadge) liveBadge.classList.toggle("is-offline", isOffline);
    if (liveBadgeText) liveBadgeText.textContent = isOffline ? "TALLY OFFLINE" : "LIVE TALLY";
  }

  function handleFetchFailure() {
    if (snapshot) {
      pollPaused = true;
      renderUpdatedLabel();
      if (liveNote) liveNote.textContent = "Live updates paused. Retrying in a few seconds…";
      return;
    }
    /* No server has answered yet (for example on a static host). Stop the
       15-second poll and wait for the online event or a page reload. */
    offline = true;
    setOfflineBadge(true);
    if (rankOfflineWrap) rankOfflineWrap.hidden = false;
    if (podiumSection) podiumSection.hidden = true;
    if (boardSection) boardSection.hidden = true;
    if (rankUpdated) rankUpdated.textContent = "Offline";
    if (liveNote) liveNote.textContent = "The live tally is offline right now.";
  }

  function snapshotSignature(data) {
    return JSON.stringify([data.totalVotes || 0, data.totalReviews || 0, data.stalls || [], data.you || null]);
  }

  function captureListFocus() {
    var active = document.activeElement;
    if (!active || !active.closest || !active.getAttribute) return null;
    if (!active.closest("#leaderboard") && !active.closest("#podium")) return null;
    var action = active.getAttribute("data-action");
    var stallId = active.getAttribute("data-stall-id");
    if (!action || !stallId) return null;
    return { action: action, stallId: stallId, rootId: active.closest("#podium") ? "podium" : "leaderboard" };
  }

  function restoreListFocus(info) {
    if (!info) return;
    var root = $(info.rootId);
    if (!root) return;
    var buttons = root.querySelectorAll('button[data-action="' + info.action + '"]');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].getAttribute("data-stall-id") === info.stallId) {
        try {
          buttons[i].focus({ preventScroll: true });
        } catch (err) {
          buttons[i].focus();
        }
        return;
      }
    }
  }

  function applySnapshot(data, opts) {
    var previous = snapshot;
    var sameAsLast = !!previous && lastSignature === snapshotSignature(data);
    snapshot = data;
    pollPaused = false;
    offline = false;
    lastReceivedAt = Date.now();
    setOfflineBadge(false);

    if (rankOfflineWrap) rankOfflineWrap.hidden = true;
    if (podiumSection) podiumSection.hidden = false;
    if (boardSection) boardSection.hidden = false;
    if (rankUpdated) rankUpdated.classList.remove("is-paused");
    if (liveNote) liveNote.textContent = "Counted on the server. No accounts, no emails, no ads.";
    if (rankTotalVotes) rankTotalVotes.textContent = String(data.totalVotes || 0);
    if (rankTotalReviews) rankTotalReviews.textContent = String(data.totalReviews || 0);
    renderUpdatedLabel();

    /* The 15-second poll must not rebuild the board and drop keyboard focus
       when nothing changed. Only re-render when the tally actually moved. */
    if (sameAsLast) return;

    lastSignature = snapshotSignature(data);
    statsById = {};
    (data.stalls || []).forEach(function (stat) {
      statsById[stat.id] = stat;
    });

    var focusInfo = captureListFocus();
    renderPodium();
    renderBoard();
    restoreListFocus(focusInfo);
    openDeepLinkedStall();

    if (
      opts &&
      opts.live &&
      previous &&
      (previous.totalVotes !== data.totalVotes || previous.totalReviews !== data.totalReviews)
    ) {
      announce(
        "Live tally updated. " +
          plural(data.totalVotes || 0, "vouch", "vouches") +
          " and " +
          plural(data.totalReviews || 0, "review", "reviews") +
          "."
      );
    }
  }

  function renderUpdatedLabel() {
    if (!rankUpdated || !snapshot) return;
    if (pollPaused) {
      rankUpdated.textContent = "Updates paused";
      rankUpdated.classList.add("is-paused");
      return;
    }
    rankUpdated.classList.remove("is-paused");
    var age = Math.max(0, Math.round((Date.now() - lastReceivedAt) / 1000));
    var text;
    if (age < 5) text = "Updated just now";
    else if (age < 60) text = "Updated " + age + "s ago";
    else if (age < 3600) text = "Updated " + Math.floor(age / 60) + "m ago";
    else text = "Updated " + formatDate(snapshot.updatedAt || Date.now());
    rankUpdated.textContent = text;
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */
  function sortedRows() {
    if (!snapshot) return [];
    return (snapshot.stalls || [])
      .filter(function (stat) {
        return !!STALL_BY_ID[stat.id];
      })
      .map(function (stat) {
        return { id: stat.id, stat: stat, stall: STALL_BY_ID[stat.id] };
      })
      .sort(function (a, b) {
        return b.stat.votes - a.stat.votes || STALL_ORDER[a.id] - STALL_ORDER[b.id];
      })
      .map(function (row, index) {
        row.rank = row.stat.votes > 0 ? index + 1 : 0;
        return row;
      });
  }

  function bestChipsHtml(tags, limit) {
    return (tags || [])
      .slice(0, limit)
      .map(function (tag) {
        return (
          '<span class="best-chip">' +
          escapeHtml(tagLabel(tag.id)) +
          ' <span class="best-count" aria-label="' +
          escapeHtml(plural(tag.count, "pick", "picks")) +
          '">×' +
          escapeHtml(String(tag.count)) +
          "</span></span>"
        );
      })
      .join("");
  }

  function vouchBtnHtml(row) {
    var stat = row.stat;
    var stall = row.stall;
    var voted = isVoted(row.id);
    var count = stat.votes || 0;
    var aria = (voted ? "Edit your vouch for " : "Vouch for ") + stall.name + ". " + plural(count, "vouch", "vouches") + ".";
    return (
      '<button type="button" class="vouch-btn' +
      (voted ? " is-voted" : "") +
      '" data-action="vouch" data-stall-id="' +
      escapeHtml(row.id) +
      '" aria-haspopup="dialog" aria-label="' +
      escapeHtml(aria) +
      '">' +
      VOUCH_ICON +
      '<span class="vouch-word">' +
      (voted ? "VOUCHED" : "VOUCH") +
      '</span><span class="vouch-count" aria-hidden="true">' +
      count +
      "</span></button>"
    );
  }

  function reviewBtnHtml(row) {
    var stall = row.stall;
    var count = row.stat.reviewCount || 0;
    var label = count > 0 ? "Reviews · " + count : "Add review";
    var aria =
      count > 0
        ? "Read or write reviews for " + stall.name + ". " + plural(count, "review", "reviews") + "."
        : "Write the first review for " + stall.name + ".";
    return (
      '<button type="button" class="review-btn" data-action="review" data-stall-id="' +
      escapeHtml(row.id) +
      '" aria-haspopup="dialog" aria-label="' +
      escapeHtml(aria) +
      '">' +
      REVIEW_ICON +
      "<span>" +
      escapeHtml(label) +
      "</span></button>"
    );
  }

  function renderPodium() {
    if (!podium) return;
    var votedRows = sortedRows()
      .filter(function (row) {
        return row.stat.votes > 0;
      })
      .slice(0, 3);
    var html = "";
    [1, 2, 3].forEach(function (place) {
      var row = votedRows[place - 1];
      if (!row) {
        html +=
          '<article class="podium-card is-empty place-' +
          place +
          '">' +
          '<div class="podium-top"><span class="podium-rank">NO. ' +
          place +
          "</span></div>" +
          '<h3 class="podium-empty-title">Up for grabs.</h3>' +
          '<p class="podium-empty-text">No vouches here yet. Be the first to put a stall on the podium.</p>' +
          "</article>";
        return;
      }
      var stat = row.stat;
      var stall = row.stall;
      var tags = bestChipsHtml(stat.tags, 2);
      html +=
        '<article class="podium-card place-' +
        place +
        '" data-stall-id="' +
        escapeHtml(row.id) +
        '">' +
        '<div class="podium-top"><span class="podium-rank">NO. ' +
        place +
        '</span><span class="podium-votes"><strong>' +
        stat.votes +
        "</strong>" +
        (stat.votes === 1 ? "vouch" : "vouches") +
        "</span></div>" +
        '<h3 class="podium-name">' +
        escapeHtml(stall.name) +
        "</h3>" +
        '<p class="podium-meta">' +
        escapeHtml(stall.area) +
        (stall.mustTry ? " · " + escapeHtml(stall.mustTry) : "") +
        "</p>" +
        (tags ? '<div class="podium-tags">' + tags + "</div>" : "") +
        '<div class="podium-actions">' +
        vouchBtnHtml(row) +
        reviewBtnHtml(row) +
        "</div></article>";
    });
    podium.innerHTML = html;
  }

  function rowHtml(row) {
    var stat = row.stat;
    var stall = row.stall;
    var tags = bestChipsHtml(stat.tags, 3);
    var latest = stat.reviews && stat.reviews.length ? stat.reviews[0] : null;
    var quote = "";
    if (latest) {
      var author = latest.isYours ? "You" : latest.name || "Anonymous vada lover";
      quote =
        '<p class="row-quote"><span class="row-quote-text">“' +
        escapeHtml(truncate(latest.body, 130)) +
        '”</span> <span class="row-quote-by">— ' +
        escapeHtml(author) +
        "</span></p>";
    }
    var rankText = row.rank ? String(row.rank).padStart(2, "0") : "—";
    var rankAria = row.rank ? "Rank " + row.rank : "Not ranked yet";
    return (
      '<li class="rank-row' +
      (row.rank && row.rank <= 3 ? " is-top" : "") +
      (row.id === targetStallId ? " is-target" : "") +
      '" data-stall-id="' +
      escapeHtml(row.id) +
      '">' +
      '<span class="rank-num" aria-label="' +
      escapeHtml(rankAria) +
      '">' +
      rankText +
      "</span>" +
      '<div class="rank-main">' +
      '<div class="rank-title-row"><h3 class="rank-name">' +
      escapeHtml(stall.name) +
      '</h3><span class="rank-area">' +
      escapeHtml(stall.area) +
      "</span></div>" +
      (stall.mustTry
        ? '<p class="rank-must"><span class="rank-must-tag">MUST TRY</span><span>' +
          escapeHtml(stall.mustTry) +
          "</span></p>"
        : "") +
      (tags ? '<div class="row-tags" aria-label="Best part picks from vouches and reviews">' + tags + "</div>" : "") +
      quote +
      "</div>" +
      '<div class="rank-side">' +
      vouchBtnHtml(row) +
      reviewBtnHtml(row) +
      "</div></li>"
    );
  }

  function filteredRows() {
    var rows = sortedRows();
    var q = state.query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(function (row) {
      var haystack = [row.stall.name, row.stall.area, row.stall.mustTry, row.stall.note];
      for (var i = 0; i < haystack.length; i++) {
        if (haystack[i] && String(haystack[i]).toLowerCase().indexOf(q) !== -1) return true;
      }
      return false;
    });
  }

  function renderBoard() {
    var rows = sortedRows();
    var visible = filteredRows();
    var q = state.query.trim();

    if (boardCount) {
      boardCount.textContent = q ? visible.length + " of " + rows.length + " stalls" : plural(rows.length, "stall", "stalls");
    }
    if (boardEmpty) boardEmpty.hidden = visible.length > 0;
    leaderboard.innerHTML = visible.map(rowHtml).join("");
  }

  /* ------------------------------------------------------------------------
     Focus helpers + dialog plumbing
     ------------------------------------------------------------------------ */
  function focusScopeFor(el) {
    return el && el.closest && el.closest("#podium") ? "podium" : "leaderboard";
  }

  function focusStallAction(stallId, action, scope) {
    var roots = scope === "podium" ? ["podium", "leaderboard"] : ["leaderboard", "podium"];
    for (var r = 0; r < roots.length; r++) {
      var root = $(roots[r]);
      if (!root) continue;
      var buttons = root.querySelectorAll('button[data-action="' + action + '"]');
      for (var i = 0; i < buttons.length; i++) {
        if (buttons[i].getAttribute("data-stall-id") === stallId) {
          try {
            buttons[i].focus({ preventScroll: true });
          } catch (err) {
            buttons[i].focus();
          }
          return;
        }
      }
    }
  }

  function setFormBusy(form, busy) {
    if (!form) return;
    form.classList.toggle("is-busy", busy);
    form.setAttribute("aria-busy", busy ? "true" : "false");
    Array.prototype.forEach.call(form.querySelectorAll("button"), function (btn) {
      btn.disabled = busy;
    });
  }

  function setError(el, message) {
    if (el) el.textContent = message || "";
  }

  function openRankDialog(dlg, focusTarget) {
    if (!dlg) return;
    if (!dlg.open) {
      document.body.classList.add("modal-open");
      dlg.showModal();
    }
    /* Reopening for another stall should start at the top, not wherever the
       previous stall's scroll position was. */
    dlg.scrollTop = 0;
    var scrollBox = dlg.querySelector(".rank-dialog-scroll");
    if (scrollBox) scrollBox.scrollTop = 0;
    if (focusTarget) {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch (err) {
        focusTarget.focus();
      }
    }
  }

  function closeRankDialog(dlg) {
    if (!dlg) return;
    var kind = dlg === vouchDialog ? "vouch" : "review";
    var c = ctx[kind];
    if (c.busy) return;
    if (dlg.open) dlg.close();
    document.body.classList.remove("modal-open");
    setError(kind === "vouch" ? vouchError : reviewError, "");
    var stallId = c.stallId;
    var scope = c.scope;
    c.stallId = null;
    if (stallId) focusStallAction(stallId, kind, scope);
  }

  function finishDialogAfterWrite(dlg, stallId) {
    if (dlg.open) dlg.close();
    document.body.classList.remove("modal-open");
    var isVouch = dlg === vouchDialog;
    var c = isVouch ? ctx.vouch : ctx.review;
    var scope = c.scope;
    c.busy = false;
    c.stallId = null;
    setFormBusy(isVouch ? vouchForm : reviewForm, false);
    focusStallAction(stallId, isVouch ? "vouch" : "review", scope);
  }

  /* ------------------------------------------------------------------------
     Tag chips
     ------------------------------------------------------------------------ */
  function buildChips(container) {
    if (!container) return;
    container.innerHTML = TAGS.map(function (tag) {
      return (
        '<button type="button" class="tag-chip" data-tag="' +
        escapeHtml(tag.id) +
        '" aria-pressed="false"><span class="tag-chip-check" aria-hidden="true">✓</span>' +
        escapeHtml(tag.label) +
        "</button>"
      );
    }).join("");
  }

  function syncChips(container, selected) {
    if (!container) return;
    Array.prototype.forEach.call(container.querySelectorAll(".tag-chip"), function (chip) {
      var on = selected.indexOf(chip.getAttribute("data-tag")) !== -1;
      chip.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function updateTagHint(hintEl, selected, kind) {
    if (!hintEl) return;
    if (!selected.length) {
      hintEl.textContent =
        kind === "review"
          ? "Pick any that apply. Optional."
          : "Pick any that apply. Optional — a vouch still counts without them.";
    } else {
      hintEl.textContent = plural(selected.length, "pick", "picks") + " selected. Tap a chip to change it.";
    }
  }

  function onChipClick(kind, tagId) {
    if (!tagId || !Object.prototype.hasOwnProperty.call(TAG_LABEL, tagId)) return;
    var c = ctx[kind];
    if (c.busy) return;
    var container = kind === "vouch" ? vouchTags : reviewTags;
    var hint = kind === "vouch" ? vouchHint : reviewTagHint;
    var index = c.selected.indexOf(tagId);
    if (index !== -1) c.selected.splice(index, 1);
    else c.selected.push(tagId);
    syncChips(container, c.selected);
    updateTagHint(hint, c.selected, kind);
  }

  /* ------------------------------------------------------------------------
     Vouch dialog
     ------------------------------------------------------------------------ */
  function openVouchDialog(stallId, opener) {
    if (!snapshot || ctx.vouch.busy) return;
    var stall = STALL_BY_ID[stallId];
    var stat = statsById[stallId];
    if (!stall || !stat) return;

    var c = ctx.vouch;
    var voted = isVoted(stallId);
    c.stallId = stallId;
    c.wasVoted = voted;
    c.selected = (yourVotes()[stallId] || []).slice();
    c.busy = false;
    c.scope = focusScopeFor(opener);

    vouchKicker.textContent = voted ? "YOUR VOUCH" : "VOUCH FOR THIS STALL";
    vouchTitle.textContent = stall.name;
    vouchSub.textContent =
      stall.area + " · " + plural(stat.votes || 0, "vouch", "vouches") + (voted ? " · you vouched" : "");
    vouchSubmit.textContent = voted ? "UPDATE MY VOUCH" : "ADD MY VOUCH";
    vouchRemove.hidden = !voted;
    setError(vouchError, "");
    syncChips(vouchTags, c.selected);
    updateTagHint(vouchHint, c.selected, "vouch");
    setFormBusy(vouchForm, false);

    var firstChip = vouchTags ? vouchTags.querySelector(".tag-chip") : null;
    openRankDialog(vouchDialog, firstChip || vouchSubmit);
  }

  function onVouchSubmit(event) {
    if (event) event.preventDefault();
    var c = ctx.vouch;
    if (!c.stallId || c.busy) return;
    var stallId = c.stallId;
    var stall = STALL_BY_ID[stallId];
    var wasVoted = c.wasVoted;
    var tags = c.selected.slice();

    c.busy = true;
    setError(vouchError, "");
    setFormBusy(vouchForm, true);

    var id = ++requestSeq;
    apiRequest("POST", "api/vote", { stallId: stallId, tags: tags })
      .then(function (data) {
        applyWriteSnapshot(data, id);
        c.busy = false;
        finishDialogAfterWrite(vouchDialog, stallId);
        showToast((wasVoted ? "Vouch updated for " : "Vouch counted for ") + stall.name + ".");
      })
      .catch(function (err) {
        c.busy = false;
        setFormBusy(vouchForm, false);
        setError(vouchError, friendlyError(err, "Could not save your vouch. Try again."));
      });
  }

  function onVouchRemove() {
    var c = ctx.vouch;
    if (!c.stallId || c.busy) return;
    var stallId = c.stallId;
    var stall = STALL_BY_ID[stallId];

    c.busy = true;
    setError(vouchError, "");
    setFormBusy(vouchForm, true);

    var id = ++requestSeq;
    apiRequest("DELETE", "api/vote?stallId=" + encodeURIComponent(stallId))
      .then(function (data) {
        applyWriteSnapshot(data, id);
        c.busy = false;
        finishDialogAfterWrite(vouchDialog, stallId);
        showToast("Vouch removed from " + stall.name + ".");
      })
      .catch(function (err) {
        c.busy = false;
        setFormBusy(vouchForm, false);
        setError(vouchError, friendlyError(err, "Could not remove your vouch. Try again."));
      });
  }

  /* ------------------------------------------------------------------------
     Review dialog
     ------------------------------------------------------------------------ */
  function renderReviewList(stat) {
    if (!reviewList) return;
    var reviews = (stat && stat.reviews) || [];
    if (reviewCount) reviewCount.textContent = plural(stat ? stat.reviewCount || 0 : 0, "review", "reviews");
    if (!reviews.length) {
      reviewList.innerHTML =
        '<div class="review-empty"><strong>No reviews yet.</strong><p>Be the first to say what makes this stall worth the stop.</p></div>';
      return;
    }
    reviewList.innerHTML = reviews
      .map(function (rev) {
        var on = (rev.tags || []).map(function (id) {
          return '<span class="best-chip">' + escapeHtml(tagLabel(id)) + "</span>";
        }).join("");
        var edited = rev.updatedAt && rev.createdAt && rev.updatedAt > rev.createdAt + 1000;
        return (
          '<article class="review-item' +
          (rev.isYours ? " is-yours" : "") +
          '">' +
          '<div class="review-item-head"><strong class="review-author">' +
          escapeHtml(rev.name || "Anonymous vada lover") +
          "</strong>" +
          (rev.isYours ? '<span class="review-you">YOU</span>' : "") +
          '<span class="review-date">' +
          escapeHtml(formatDate(rev.updatedAt || rev.createdAt)) +
          (edited ? " · edited" : "") +
          "</span></div>" +
          (on ? '<div class="review-tags">' + on + "</div>" : "") +
          '<p class="review-body">' +
          escapeHtml(rev.body) +
          "</p>" +
          (rev.isYours
            ? ""
            : '<div class="review-foot"><button type="button" class="review-report" data-action="report-review" data-review-id="' +
              escapeHtml(String(rev.id)) +
              '" aria-label="Report this review by ' +
              escapeHtml(rev.name || "Anonymous vada lover") +
              '">Report</button></div>') +
          "</article>"
        );
      })
      .join("");
    reviewList.scrollTop = 0;
  }

  function openReviewDialog(stallId, opener) {
    if (!snapshot || ctx.review.busy) return;
    var stall = STALL_BY_ID[stallId];
    var stat = statsById[stallId];
    if (!stall || !stat) return;

    var c = ctx.review;
    var mine = yourReview(stallId);
    c.stallId = stallId;
    c.mine = mine;
    c.selected = mine && Array.isArray(mine.tags) ? mine.tags.slice() : [];
    c.busy = false;
    c.scope = focusScopeFor(opener);

    reviewTitle.textContent = stall.name;
    reviewSub.textContent = stall.area + " · " + stall.address;
    if (reviewDirections) {
      reviewDirections.href =
        "https://www.google.com/maps/dir/?api=1&destination=" + stall.lat.toFixed(6) + "," + stall.lng.toFixed(6);
      reviewDirections.setAttribute("aria-label", "Get directions to " + stall.name + " on Google Maps");
    }
    reviewFormTitle.textContent = mine ? "Edit your review" : "Leave your take";
    reviewSubmit.textContent = mine ? "UPDATE REVIEW" : "POST REVIEW";
    reviewRemove.hidden = !mine;
    reviewName.value = mine ? mine.name || "" : "";
    reviewText.value = mine ? mine.body || "" : "";
    setError(reviewError, "");
    syncChips(reviewTags, c.selected);
    updateTagHint(reviewTagHint, c.selected, "review");
    setFormBusy(reviewForm, false);
    renderReviewList(stat);

    openRankDialog(reviewDialog, null);
  }

  function rowForStall(stallId) {
    if (!leaderboard) return null;
    var rows = leaderboard.querySelectorAll(".rank-row");
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute("data-stall-id") === stallId) return rows[i];
    }
    return null;
  }

  function openDeepLinkedStall() {
    if (!deepLinkStallId || deepLinkHandled || !snapshot) return;
    deepLinkHandled = true;
    if (
      !Object.prototype.hasOwnProperty.call(STALL_BY_ID, deepLinkStallId) ||
      !Object.prototype.hasOwnProperty.call(statsById, deepLinkStallId)
    ) {
      showToast("That stall is not on the board.");
      return;
    }

    targetStallId = deepLinkStallId;
    var row = rowForStall(deepLinkStallId);
    if (row) {
      row.classList.add("is-target");
      try {
        row.scrollIntoView({ block: "center" });
      } catch (err) {
        /* Older browsers: skip the scroll. */
      }
    }
    var opener = row ? row.querySelector('button[data-action="review"]') : null;
    openReviewDialog(deepLinkStallId, opener);
  }

  function onReviewSubmit(event) {
    if (event) event.preventDefault();
    var c = ctx.review;
    if (!c.stallId || c.busy) return;
    var stallId = c.stallId;
    var stall = STALL_BY_ID[stallId];
    var wasMine = !!c.mine;

    var name = cleanText(reviewName.value);
    var text = cleanText(reviewText.value);
    setError(reviewError, "");
    if (name.length > MAX_NAME) {
      setError(reviewError, "Keep your name to " + MAX_NAME + " characters or less.");
      reviewName.focus();
      return;
    }
    if (text.length < MIN_REVIEW) {
      setError(reviewError, "Write a few words about the stall, at least " + MIN_REVIEW + " characters.");
      reviewText.focus();
      return;
    }
    if (text.length > MAX_REVIEW) {
      setError(reviewError, "Keep reviews to " + MAX_REVIEW + " characters or less.");
      reviewText.focus();
      return;
    }
    if (/(https?:\/\/|www\.)/i.test(text) || /(https?:\/\/|www\.)/i.test(name)) {
      setError(reviewError, "Links are not allowed in reviews.");
      reviewText.focus();
      return;
    }

    c.busy = true;
    setFormBusy(reviewForm, true);

    var id = ++requestSeq;
    apiRequest("POST", "api/review", { stallId: stallId, name: name, text: text, tags: c.selected.slice() })
      .then(function (data) {
        applyWriteSnapshot(data, id);
        c.busy = false;
        finishDialogAfterWrite(reviewDialog, stallId);
        showToast((wasMine ? "Review updated for " : "Review posted for ") + stall.name + ".");
      })
      .catch(function (err) {
        c.busy = false;
        setFormBusy(reviewForm, false);
        setError(reviewError, friendlyError(err, "Could not post your review. Try again."));
      });
  }

  function onReviewRemove() {
    var c = ctx.review;
    if (!c.stallId || c.busy || !c.mine) return;
    var stallId = c.stallId;
    var stall = STALL_BY_ID[stallId];
    var ok = false;
    try {
      ok = window.confirm("Delete your review for " + stall.name + "?");
    } catch (err) {
      ok = false;
    }
    if (!ok) return;

    c.busy = true;
    setError(reviewError, "");
    setFormBusy(reviewForm, true);

    var id = ++requestSeq;
    apiRequest("DELETE", "api/review?stallId=" + encodeURIComponent(stallId))
      .then(function (data) {
        applyWriteSnapshot(data, id);
        c.busy = false;
        finishDialogAfterWrite(reviewDialog, stallId);
        showToast("Review deleted for " + stall.name + ".");
      })
      .catch(function (err) {
        c.busy = false;
        setFormBusy(reviewForm, false);
        setError(reviewError, friendlyError(err, "Could not delete your review. Try again."));
      });
  }

  function onReportReview(button) {
    if (!button || button.getAttribute("data-busy") === "1" || button.getAttribute("data-reported") === "1") {
      return;
    }
    var reviewId = Number(button.getAttribute("data-review-id"));
    if (!Number.isInteger(reviewId) || reviewId <= 0) return;
    var original = button.textContent;
    button.setAttribute("data-busy", "1");
    button.setAttribute("aria-disabled", "true");
    button.textContent = "SENDING…";
    var id = ++requestSeq;
    apiRequest("POST", "api/review/report", { reviewId: reviewId })
      .then(function (data) {
        button.removeAttribute("data-busy");
        button.setAttribute("data-reported", "1");
        button.setAttribute("aria-disabled", "true");
        button.setAttribute("aria-label", "Review reported. A moderator will take a look.");
        button.textContent = "REPORTED";
        if (data && typeof data === "object") applyWriteSnapshot(data, id);
        showToast("Thanks. A moderator will take a look.");
      })
      .catch(function (err) {
        button.removeAttribute("data-busy");
        button.removeAttribute("aria-disabled");
        button.textContent = original;
        showToast(friendlyError(err, "Could not send the report. Try again."));
      });
  }

  /* ------------------------------------------------------------------------
     Events
     ------------------------------------------------------------------------ */
  function clearSearch() {
    state.query = "";
    if (rankSearch) rankSearch.value = "";
    renderBoard();
    if (rankSearch) {
      try {
        rankSearch.focus({ preventScroll: true });
      } catch (err) {
        rankSearch.focus();
      }
    }
  }

  function bindEvents() {
    document.addEventListener("click", function (event) {
      var el = event.target.closest ? event.target.closest("[data-action]") : null;
      if (!el) return;
      var action = el.getAttribute("data-action");
      var stallId = el.getAttribute("data-stall-id");
      if (action === "vouch" && stallId) openVouchDialog(stallId, el);
      else if (action === "review" && stallId) openReviewDialog(stallId, el);
      else if (action === "report-review") onReportReview(el);
      else if (action === "clear-rank-search") clearSearch();
    });

    if (vouchTags) {
      vouchTags.addEventListener("click", function (event) {
        var chip = event.target.closest ? event.target.closest(".tag-chip") : null;
        if (chip) onChipClick("vouch", chip.getAttribute("data-tag"));
      });
    }
    if (reviewTags) {
      reviewTags.addEventListener("click", function (event) {
        var chip = event.target.closest ? event.target.closest(".tag-chip") : null;
        if (chip) onChipClick("review", chip.getAttribute("data-tag"));
      });
    }

    if (vouchForm) vouchForm.addEventListener("submit", onVouchSubmit);
    if (vouchRemove) vouchRemove.addEventListener("click", onVouchRemove);
    if (vouchClose) vouchClose.addEventListener("click", function () { closeRankDialog(vouchDialog); });
    if (vouchCancel) vouchCancel.addEventListener("click", function () { closeRankDialog(vouchDialog); });

    if (reviewForm) reviewForm.addEventListener("submit", onReviewSubmit);
    if (reviewRemove) reviewRemove.addEventListener("click", onReviewRemove);
    if (reviewClose) reviewClose.addEventListener("click", function () { closeRankDialog(reviewDialog); });
    if (reviewCancel) reviewCancel.addEventListener("click", function () { closeRankDialog(reviewDialog); });
    if (reviewText) {
      reviewText.addEventListener("input", function () {
        if (reviewError && reviewError.textContent) setError(reviewError, "");
      });
    }

    [vouchDialog, reviewDialog].forEach(function (dlg) {
      dlg.addEventListener("cancel", function (event) {
        event.preventDefault();
        closeRankDialog(dlg);
      });
      dlg.addEventListener("click", function (event) {
        if (event.target === dlg) closeRankDialog(dlg);
      });
      dlg.addEventListener("close", function () {
        document.body.classList.remove("modal-open");
      });
    });

    if (rankSearch) {
      rankSearch.addEventListener("input", function () {
        state.query = rankSearch.value;
        renderBoard();
      });
    }

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && !offline) refresh({ live: !!snapshot });
    });
    window.addEventListener("online", function () {
      refresh({ live: !!snapshot });
    });
  }

  /* ------------------------------------------------------------------------
     Init
     ------------------------------------------------------------------------ */
  function init() {
    startTicker();
    buildChips(vouchTags);
    buildChips(reviewTags);
    bindEvents();
    refresh({ live: false });
    window.setInterval(function () {
      if (!offline && document.visibilityState === "visible") refresh({ live: true });
    }, POLL_MS);
    window.setInterval(renderUpdatedLabel, 10000);
  }

  init();
})();
