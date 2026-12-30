/* ==========================================================================
   VADA RADAR — app logic
   Curated data from data.js. Community pins come from /api/pins when the
   live server is running, with localStorage as the offline fallback.
   ========================================================================== */
(function () {
  "use strict";

  var DATA = window.VADA_DATA;
  if (!DATA || !Array.isArray(DATA.stalls) || !window.L) return;

  var L = window.L;
  var BOUNDS = DATA.bounds;
  var STORAGE_KEY = "vadaRadar.community.v1";
  var TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  var TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  var MAX_NAME = 48;
  var MAX_AREA = 64;
  var MAX_NOTE_FORM = 140;
  var MAX_NOTE = 180;
  var MAX_BY = 24;
  var MAX_REPORT_DETAILS = 200;
  var PIN_PICK_MIN = 3;
  var MAP_FIT_PADDING = 46;

  var PIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.4" fill="currentColor"/></svg>';
  var CHEVRON_SVG = '<svg class="hit-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ------------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------------ */
  function $(id) {
    return document.getElementById(id);
  }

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

  function cleanText(value, max) {
    return String(value == null ? "" : value)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  }

  function isFiniteNumber(value) {
    return typeof value === "number" && isFinite(value);
  }

  function inBounds(lat, lng) {
    return (
      isFiniteNumber(lat) &&
      isFiniteNumber(lng) &&
      lat >= BOUNDS.south &&
      lat <= BOUNDS.north &&
      lng >= BOUNDS.west &&
      lng <= BOUNDS.east
    );
  }

  function roundCoord(value) {
    return Math.round(value * 1e5) / 1e5;
  }

  function makeId() {
    return "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function distanceKm(a, b) {
    var R = 6371;
    var dLat = toRad(b.lat - a.lat);
    var dLng = toRad(b.lng - a.lng);
    var s =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  function formatDistance(km) {
    if (km < 1) {
      var m = Math.max(10, Math.round(km * 100) * 10);
      if (m >= 1000) return "1.0 km";
      return m + " m";
    }
    if (km < 10) return km.toFixed(1) + " km";
    return Math.round(km) + " km";
  }

  var motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  var motionOK = !(motionQuery && motionQuery.matches);
  if (motionQuery) {
    var onMotionChange = function (event) {
      motionOK = !event.matches;
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener("change", onMotionChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
  }

  function isMobile() {
    return window.matchMedia ? window.matchMedia("(max-width: 980px)").matches : window.innerWidth <= 980;
  }

  function scrollToEl(el) {
    if (!el) return;
    var header = document.querySelector(".site-header");
    var offset = (header ? header.offsetHeight : 72) + 14;
    var top = el.getBoundingClientRect().top + window.pageYOffset - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: motionOK ? "smooth" : "instant" });
  }

  /* ------------------------------------------------------------------------
     DOM references
     ------------------------------------------------------------------------ */
  var tickerTrack = $("tickerTrack");
  var header = document.querySelector(".site-header");
  var mapWrap = $("mapWrap");
  var mapMeta = $("mapMeta");
  var resultCard = $("resultCard");
  var resultEmpty = $("resultEmpty");
  var resultBody = $("resultBody");
  var statusEl = $("status");
  var landmarkRow = $("landmarkRow");
  var landmarkSelect = $("landmarkSelect");
  var listHeading = $("listHeading");
  var listCount = $("listCount");
  var searchInput = $("searchInput");
  var clearSearchBtn = $("clearSearch");
  var surpriseBtn = $("surpriseBtn");
  var hitScroll = $("hitScroll");
  var hitList = $("hitList");
  var toast = $("toast");
  var dialog = $("spotDialog");
  var closeDialogBtn = $("closeDialog");
  var cancelDialogBtn = $("cancelDialog");
  var spotForm = $("spotForm");
  var spotName = $("spotName");
  var spotArea = $("spotArea");
  var spotNote = $("spotNote");
  var spotAddedBy = $("spotAddedBy");
  var fieldName = $("fieldName");
  var fieldArea = $("fieldArea");
  var fieldNote = $("fieldNote");
  var fieldAddedBy = $("fieldAddedBy");
  var errName = $("errName");
  var errArea = $("errArea");
  var errNote = $("errNote");
  var errAddedBy = $("errAddedBy");
  var submitSpotBtn = $("submitSpot");
  var errSpotForm = $("errSpotForm");
  var footerPinNote = $("footerPinNote");
  var spotPrivacy = $("spotPrivacy");
  var reportDialog = $("reportDialog");
  var reportForm = $("reportForm");
  var reportStall = $("reportStall");
  var closeReportDialogBtn = $("closeReportDialog");
  var cancelReportBtn = $("cancelReport");
  var submitReportBtn = $("submitReport");
  var fieldReason = $("fieldReason");
  var errReportReason = $("errReportReason");
  var fieldReportDetails = $("fieldReportDetails");
  var reportDetails = $("reportDetails");
  var errReportDetails = $("errReportDetails");
  var errReportForm = $("errReportForm");
  var pickerShell = $("pickerShell");
  var pickerStatus = $("pickerStatus");
  var pickerLocateBtn = $("pickerLocate");
  var pickerZoomInBtn = $("pickerZoomIn");
  var pickerZoomOutBtn = $("pickerZoomOut");
  var pickerResetBtn = $("pickerResetView");
  var findButtons = Array.prototype.slice.call(document.querySelectorAll(".js-find"));
  var reportStallId = null;
  var reportBusy = false;
  var pinVoteBusyId = null;
  var pinRemoveBusyId = null;
  var spotBusy = false;

  /* ------------------------------------------------------------------------
     Data
     ------------------------------------------------------------------------ */
  var curated = DATA.stalls.map(function (spot) {
    var copy = {};
    Object.keys(spot).forEach(function (key) {
      copy[key] = spot[key];
    });
    copy.community = false;
    return copy;
  });

  var state = {
    origin: null,
    nearestId: null,
    selectedId: null,
    query: "",
    locating: false,
    pinsOnline: false,
    community: []
  };

  function allSpots() {
    return curated.concat(state.community);
  }

  function getSpot(id) {
    var i;
    for (i = 0; i < curated.length; i++) {
      if (curated[i].id === id) return curated[i];
    }
    for (i = 0; i < state.community.length; i++) {
      if (state.community[i].id === id) return state.community[i];
    }
    return null;
  }

  function normalizeCommunitySpot(raw) {
    if (!raw || typeof raw !== "object") return null;
    var lat = Number(raw.lat);
    var lng = Number(raw.lng);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    lat = roundCoord(lat);
    lng = roundCoord(lng);
    if (!inBounds(lat, lng)) return null;
    var name = cleanText(raw.name, MAX_NAME);
    var area = cleanText(raw.area, MAX_AREA);
    if (!name || !area) return null;
    var id = typeof raw.id === "string" && /^c_[a-z0-9]{4,30}$/.test(raw.id) ? raw.id : makeId();
    return {
      id: id,
      name: name,
      area: area,
      lat: lat,
      lng: lng,
      note: cleanText(raw.note, MAX_NOTE),
      addedBy: cleanText(raw.addedBy, MAX_BY),
      community: true,
      shared: false,
      votes: 0,
      isPick: false,
      youVoted: false
    };
  }

  function loadCommunitySpots() {
    var out = [];
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return out;
      var parsed = JSON.parse(raw);
      var arr = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.spots) ? parsed.spots : [];
      var seen = {};
      arr.slice(0, 500).forEach(function (item) {
        var spot = normalizeCommunitySpot(item);
        if (!spot) return;
        if (seen[spot.id]) spot.id = makeId();
        seen[spot.id] = true;
        var addedAt = item && Number(item.addedAt);
        spot.addedAt = isFinite(addedAt) && addedAt > 0 ? addedAt : Date.now();
        out.push(spot);
      });
      out.sort(function (a, b) {
        return a.addedAt - b.addedAt;
      });
    } catch (err) {
      out = [];
    }
    return out;
  }

  function saveCommunitySpots() {
    try {
      var payload = state.community
        .filter(function (spot) {
          return !spot.shared;
        })
        .map(function (spot) {
        return {
          id: spot.id,
          name: spot.name,
          area: spot.area,
          note: spot.note || "",
          addedBy: spot.addedBy || "",
          lat: spot.lat,
          lng: spot.lng,
          addedAt: spot.addedAt || Date.now()
        };
      });
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (err) {
      return false;
    }
  }

  function normalizeSharedPin(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.id !== "string" || !/^c_[a-z0-9]{4,30}$/.test(raw.id)) return null;
    var lat = Number(raw.lat);
    var lng = Number(raw.lng);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    lat = roundCoord(lat);
    lng = roundCoord(lng);
    if (!inBounds(lat, lng)) return null;
    var name = cleanText(raw.name, MAX_NAME);
    var area = cleanText(raw.area, MAX_AREA);
    if (!name || !area) return null;
    var votes = Math.max(0, Math.floor(Number(raw.votes) || 0));
    return {
      id: raw.id,
      name: name,
      area: area,
      lat: lat,
      lng: lng,
      note: cleanText(raw.note, MAX_NOTE),
      addedBy: cleanText(raw.addedBy, MAX_BY),
      community: true,
      shared: true,
      addedAt: Number(raw.addedAt) || 0,
      votes: votes,
      isPick: votes >= PIN_PICK_MIN,
      isYours: !!raw.isYours,
      youVoted: !!raw.youVoted
    };
  }

  function applyPinsSnapshot(data) {
    var pins = [];
    if (data && Array.isArray(data.pins)) {
      data.pins.forEach(function (raw) {
        var spot = normalizeSharedPin(raw);
        if (spot) pins.push(spot);
      });
    }
    pins.sort(function (a, b) {
      return (a.addedAt || 0) - (b.addedAt || 0) || a.name.localeCompare(b.name);
    });
    return pins;
  }

  function setCommunitySpots(nextSpots) {
    var old = state.community || [];
    old.forEach(function (spot) {
      removeStallMarker(spot.id);
    });
    var localPins = old.filter(function (spot) {
      return !spot.shared;
    });
    state.community = (nextSpots || []).concat(localPins);
    state.community.forEach(function (spot) {
      addStallMarker(spot);
    });
    if (state.selectedId && !getSpot(state.selectedId)) state.selectedId = null;
    applyMarkerStates();
    updateHeroStats();
    renderMeta();
    updateNearest();
    renderRoute();
    renderResult();
    renderList({ scrollActive: false });
  }

  function updatePinCopy() {
    if (footerPinNote) {
      footerPinNote.textContent = state.pinsOnline
        ? "Community pins are shared on the map for everyone. Use \u201cInvite a friend\u201d to send one. Your location is never sent to us."
        : "Shared pins are offline right now. Pins you add stay in this browser. Use \u201cInvite a friend\u201d to send one. Your location is never sent to us.";
    }
    if (spotPrivacy) {
      spotPrivacy.textContent = state.pinsOnline
        ? "Pins are shared on the map for everyone. Use \u201cInvite a friend\u201d to send one."
        : "Shared pins are offline. Pins you add are saved in this browser only.";
    }
  }

  function loadSharedPins(opts) {
    opts = opts || {};
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = null;
    if (controller) {
      timer = window.setTimeout(function () {
        controller.abort();
      }, 8000);
    }
    return apiSend(
      "GET",
      "api/pins",
      null,
      "Shared pins are offline right now.",
      controller ? controller.signal : undefined
    )
      .then(function (data) {
        if (timer) window.clearTimeout(timer);
        var hadLocal = (state.community || []).some(function (spot) {
          return !spot.shared;
        });
        state.pinsOnline = true;
        setCommunitySpots(applyPinsSnapshot(data));
        updatePinCopy();
        if (!opts.silent && !opts.noLocalNotice && hadLocal) {
          showToast("Shared pins are live. Pins saved earlier in this browser stay local-only.", 4800);
        }
        return true;
      })
      .catch(function () {
        if (timer) window.clearTimeout(timer);
        state.pinsOnline = false;
        updatePinCopy();
        return false;
      });
  }

  function nearestTo(origin) {
    var best = null;
    var bestKm = Infinity;
    allSpots().forEach(function (spot) {
      var km = distanceKm(origin, spot);
      if (km < bestKm - 1e-12) {
        bestKm = km;
        best = spot;
      }
    });
    return best ? { spot: best, km: bestKm } : null;
  }

  function updateNearest() {
    if (!state.origin) {
      state.nearestId = null;
      return;
    }
    var n = nearestTo(state.origin);
    state.nearestId = n ? n.spot.id : null;
  }

  /* ------------------------------------------------------------------------
     Ticker + static copy
     ------------------------------------------------------------------------ */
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

  function updateHeroStats() {
    var spots = allSpots();
    var areas = {};
    curated.forEach(function (spot) {
      areas[spot.area] = true;
    });
    var areaCount = Object.keys(areas).length;
    Array.prototype.forEach.call(document.querySelectorAll('[data-count="stalls"]'), function (el) {
      el.textContent = String(spots.length);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-count="areas"]'), function (el) {
      el.textContent = String(areaCount);
    });
  }

  function renderMeta() {
    if (!mapMeta) return;
    mapMeta.textContent = curated.length + " CURATED + " + state.community.length + " COMMUNITY";
  }

  function setStatus(message, tone) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.setAttribute("data-tone", tone || "idle");
  }

  function nudgeLandmark(shouldFocus) {
    if (!landmarkRow || !landmarkSelect) return;
    landmarkRow.classList.remove("nudge");
    void landmarkRow.offsetWidth;
    landmarkRow.classList.add("nudge");
    window.setTimeout(function () {
      landmarkRow.classList.remove("nudge");
    }, 1500);
    if (shouldFocus !== false) {
      try {
        landmarkSelect.focus({ preventScroll: true });
      } catch (err) {
        landmarkSelect.focus();
      }
    }
  }

  var toastTimer = null;
  function showToast(message, duration) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, duration || 3400);
  }

  /* ------------------------------------------------------------------------
     Map
     ------------------------------------------------------------------------ */
  var map = null;
  var stallLayer = null;
  var markers = {};
  var userMarker = null;
  var routeLine = null;
  var pickerMap = null;
  var pickerMarker = null;

  var areaBounds = L.latLngBounds([BOUNDS.south, BOUNDS.west], [BOUNDS.north, BOUNDS.east]);
  var mapMaxBounds = areaBounds.pad(0.15);

  function tileLayer() {
    return L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: TILE_ATTR
    });
  }

  function initMap() {
    var mapEl = $("map");
    if (!mapEl) return;
    map = L.map(mapEl, {
      zoomControl: false,
      minZoom: 8,
      maxZoom: 18,
      zoomSnap: 0.25,
      scrollWheelZoom: false,
      maxBounds: mapMaxBounds,
      maxBoundsViscosity: 0.8
    });
    if (map.attributionControl) map.attributionControl.setPrefix(false);
    tileLayer().addTo(map);
    stallLayer = L.layerGroup().addTo(map);

    allSpots().forEach(addStallMarker);

    var bounds = L.latLngBounds(curated.map(function (spot) {
      return [spot.lat, spot.lng];
    }));
    /* Quarter zoom steps and extra fit padding start the map closer to the
       stalls while keeping the pin bubbles at the edges of the MMR in frame. */
    map.fitBounds(bounds, {
      padding: [MAP_FIT_PADDING, MAP_FIT_PADDING],
      maxZoom: 12,
      animate: false
    });

    window.addEventListener("resize", function () {
      if (map) map.invalidateSize();
    });
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(function () {
        if (map) map.invalidateSize();
      });
    }
  }

  function stallIcon(spot, extraClass) {
    var community = !!spot.community;
    var glyph = '<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#vada-glyph" width="64" height="64"></use></svg>';
    var className =
      "stall-marker" +
      (community ? " is-community" : "") +
      (spot.isPick ? " is-pick" : "") +
      (extraClass ? " " + extraClass : "");
    return L.divIcon({
      className: className,
      html: '<div class="pin-wrap"><span class="pin-bubble">' + glyph + '</span><span class="pin-tail"></span></div>',
      iconSize: [42, 48],
      iconAnchor: [21, 43],
      tooltipAnchor: [0, -46]
    });
  }

  function addStallMarker(spot) {
    if (!map || !stallLayer || markers[spot.id]) return;
    var marker = L.marker([spot.lat, spot.lng], {
      icon: stallIcon(spot),
      keyboard: true,
      riseOnHover: true,
      title: spot.name + " — " + spot.area,
      alt: spot.name + ", " + spot.area
    });
    marker._vadaBaseZ = spot.community ? 0 : 100;
    marker.setZIndexOffset(marker._vadaBaseZ);
    marker.bindTooltip(
      "<strong>" + escapeHtml(spot.name) + "</strong><span>" + escapeHtml(spot.area) + "</span>",
      { className: "vada-tooltip", direction: "top", offset: [0, -4], opacity: 1 }
    );
    marker.on("click", function () {
      selectSpot(spot.id, { pan: "none", scrollActive: true, fromMap: true });
    });
    marker.addTo(stallLayer);
    markers[spot.id] = marker;
  }

  function removeStallMarker(id) {
    var marker = markers[id];
    if (marker && map) {
      map.removeLayer(marker);
    }
    delete markers[id];
  }

  function applyMarkerStates() {
    Object.keys(markers).forEach(function (id) {
      var marker = markers[id];
      var el = marker.getElement ? marker.getElement() : null;
      var selected = id === state.selectedId;
      if (el) el.classList.toggle("is-selected", selected);
      marker.setZIndexOffset(selected ? 1200 : marker._vadaBaseZ || 100);
    });
  }

  function renderOriginMarker() {
    if (!map) return;
    if (!state.origin) {
      if (userMarker) {
        map.removeLayer(userMarker);
        userMarker = null;
      }
      return;
    }
    if (!userMarker) {
      var icon = L.divIcon({
        className: "you-marker",
        html: '<div class="you-pin"><span class="you-label">YOU</span><span class="you-dot"></span></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      });
      userMarker = L.marker([state.origin.lat, state.origin.lng], {
        icon: icon,
        interactive: false,
        keyboard: false,
        zIndexOffset: 1500
      }).addTo(map);
    } else {
      userMarker.setLatLng([state.origin.lat, state.origin.lng]);
    }
  }

  function renderRoute() {
    if (!map) return;
    if (routeLine) {
      map.removeLayer(routeLine);
      routeLine = null;
    }
    if (!state.origin || !state.selectedId) return;
    var spot = getSpot(state.selectedId);
    if (!spot) return;
    routeLine = L.polyline(
      [
        [state.origin.lat, state.origin.lng],
        [spot.lat, spot.lng]
      ],
      {
        color: "#1b1712",
        weight: 3,
        opacity: 0.82,
        dashArray: "2 9",
        lineCap: "round",
        interactive: false
      }
    ).addTo(map);
  }

  function focusSpot(spot) {
    if (!map || !spot) return;
    var zoom = Math.max(map.getZoom(), 14);
    map.flyTo([spot.lat, spot.lng], zoom, { animate: motionOK, duration: motionOK ? 0.65 : 0 });
  }

  function fitOriginAndSpot(spot) {
    if (!map || !state.origin || !spot) return;
    var bounds = L.latLngBounds([
      [state.origin.lat, state.origin.lng],
      [spot.lat, spot.lng]
    ]);
    var opts;
    if (isMobile()) {
      opts = { paddingTopLeft: [36, 44], paddingBottomRight: [36, 44], maxZoom: 15, animate: motionOK, duration: 0.6 };
    } else {
      opts = { paddingTopLeft: [44, 56], paddingBottomRight: [44, 366], maxZoom: 15, animate: motionOK, duration: 0.6 };
    }
    map.fitBounds(bounds, opts);
  }

  function fitAllSpots() {
    if (!map) return;
    var spots = allSpots();
    if (!spots.length) return;
    var bounds = L.latLngBounds(spots.map(function (spot) {
      return [spot.lat, spot.lng];
    }));
    map.fitBounds(bounds, {
      padding: [MAP_FIT_PADDING, MAP_FIT_PADDING],
      maxZoom: 13,
      animate: motionOK,
      duration: 0.5
    });
  }

  function zoomBy(delta) {
    if (!map) return;
    var z = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + delta));
    map.setZoom(z, { animate: motionOK });
  }

  /* ------------------------------------------------------------------------
     Result ticket
     ------------------------------------------------------------------------ */
  function renderResult() {
    if (!resultCard || !resultBody || !resultEmpty) return;
    var spot = state.selectedId ? getSpot(state.selectedId) : null;
    if (!spot) {
      resultCard.classList.remove("has-result");
      resultCard.setAttribute("aria-label", "Selected vada pav stall");
      resultEmpty.hidden = false;
      resultBody.hidden = true;
      resultBody.innerHTML = "";
      return;
    }

    var km = state.origin ? distanceKm(state.origin, spot) : null;
    var badge = "SPOTLIGHT";
    if (state.origin && state.nearestId === spot.id) badge = "NEAREST VADA";
    else if (spot.community) badge = spot.isPick ? "COMMUNITY PICK" : "COMMUNITY PIN";

    var all = allSpots();
    var index = -1;
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === spot.id) {
        index = i;
        break;
      }
    }
    var token = "NO. " + String(index + 1).padStart(2, "0");

    var sub = escapeHtml(spot.area);
    if (spot.community) {
      sub += " \u2022 " + (spot.addedBy ? "Pinned by " + escapeHtml(spot.addedBy) : "Pinned by a vada fan");
    } else if (spot.since) {
      sub += " \u2022 Est. " + escapeHtml(spot.since);
    }

    var address = spot.community
      ? "Community pin at " + spot.lat.toFixed(5) + ", " + spot.lng.toFixed(5) + ". Check the exact spot before you go."
      : spot.address;

    var dirUrl =
      "https://www.google.com/maps/dir/?api=1&destination=" +
      spot.lat.toFixed(6) +
      "," +
      spot.lng.toFixed(6);
    if (state.origin) {
      dirUrl += "&origin=" + state.origin.lat.toFixed(6) + "," + state.origin.lng.toFixed(6);
    }

    var showNearestBtn = !!(state.origin && state.nearestId && state.nearestId !== spot.id);

    var html = "";
    html += '<div class="result-top">';
    var badgeClass =
      badge === "COMMUNITY PICK" ? " community pick" : badge === "COMMUNITY PIN" ? " community" : "";
    html += '<span class="ticket-label' + badgeClass + '">' + badge + "</span>";
    html += '<span class="ticket-meta">';
    html += '<span class="ticket-token">' + token + "</span>";
    html += '<button type="button" class="result-close" data-action="close-result" aria-label="Close spotlight and show the whole map" title="Close and show the whole map">';
    html += '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>';
    html += "</button></span>";
    html += "</div>";

    html += '<div class="result-head">';
    html += "<div>";
    html += '<h3 class="result-name">' + escapeHtml(spot.name) + "</h3>";
    html += '<p class="result-sub">' + sub + "</p>";
    html += "</div>";
    if (km != null) {
      html += '<div class="result-dist" title="Straight-line distance"><strong>' + formatDistance(km) + "</strong><span>away*</span></div>";
    }
    html += "</div>";

    html += '<p class="result-address">' + escapeHtml(address) + "</p>";

    if (spot.mustTry) {
      html += '<div class="result-tags"><span class="try-tag">MUST TRY</span><strong>' + escapeHtml(spot.mustTry) + "</strong></div>";
    }
    if (spot.note) {
      html += '<p class="result-note">' + escapeHtml(spot.note) + "</p>";
    }

    html += '<div class="result-actions">';
    html +=
      '<a class="btn btn-dir" href="' +
      escapeHtml(dirUrl) +
      '" target="_blank" rel="noopener noreferrer" aria-label="Get directions to ' +
      escapeHtml(spot.name) +
      ' on Google Maps">' +
      PIN_SVG +
      "GET DIRECTIONS</a>";
    html +=
      '<button type="button" class="btn-small-ghost" data-action="share" aria-label="Invite a friend to ' +
      escapeHtml(spot.name) +
      ", " +
      escapeHtml(spot.area) +
      '" title="Invite a friend to meet you here">INVITE A FRIEND</button>';
    if (showNearestBtn) {
      html += '<button type="button" class="btn-small-ghost" data-action="nearest" title="Jump back to your nearest stall">NEAREST \u21ba</button>';
    }
    html += "</div>";

    if (spot.community && spot.shared) {
      var goodCount = spot.votes || 0;
      var goodVoted = !!spot.youVoted;
      var goodCountText =
        goodCount === 0
          ? "Be the first to say good spot"
          : goodCount === 1
            ? "1 person says good spot"
            : goodCount + " people say good spot";
      html +=
        '<div class="goodspot-row">' +
        '<button type="button" class="goodspot-btn' +
        (goodVoted ? " is-voted" : "") +
        '" data-action="good-spot" aria-pressed="' +
        (goodVoted ? "true" : "false") +
        '" aria-label="' +
        (goodVoted ? "Remove your good spot vote from " : "Say good spot for ") +
        escapeHtml(spot.name) +
        '">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M7.5 12.2 10.6 15.2 16.5 8.8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        (goodVoted ? "GOOD SPOT \u00b7 VOTED" : "GOOD SPOT") +
        "</button>" +
        '<span class="goodspot-count" role="status">' +
        goodCountText +
        "</span>" +
        "</div>";
    }

    if (!spot.community) {
      html +=
        '<div class="result-links">' +
        '<a class="mini-action" href="rankings.html?stall=' +
        encodeURIComponent(spot.id) +
        '" aria-label="Read reviews and vouches for ' +
        escapeHtml(spot.name) +
        ' on the People\'s Ranking">REVIEWS &amp; VOUCHES &rarr;</a>' +
        '<button type="button" class="mini-action" data-action="report" aria-label="Report a problem with ' +
        escapeHtml(spot.name) +
        '">REPORT A PROBLEM</button></div>';
    } else {
      html += '<div class="result-links">';
      if (spot.shared && !spot.isYours) {
        html +=
          '<button type="button" class="mini-action" data-action="report" aria-label="Report this community pin: ' +
          escapeHtml(spot.name) +
          '">REPORT PIN</button>';
      }
      if (!spot.shared || spot.isYours) {
        html +=
          '<button type="button" class="link-danger" data-action="remove" aria-label="Remove ' +
          escapeHtml(spot.name) +
          ' from the map">REMOVE PIN</button>';
      }
      html += "</div>";
    }

    var foot = "";
    if (km != null) foot += "*Straight-line distance from your pin.";
    if (spot.community) {
      foot += (foot ? " " : "") + (spot.shared ? "Community pin, shared on the map." : "Community pin, saved on this device.");
    } else if (!foot) {
      foot = "Hand-picked and unpaid. Always.";
    }
    html += '<p class="result-foot">' + foot + "</p>";

    resultEmpty.hidden = true;
    resultBody.hidden = false;
    resultBody.innerHTML = html;
    resultCard.classList.add("has-result");
    resultCard.setAttribute("aria-label", "Selected vada pav stall: " + spot.name + ", " + spot.area);
  }

  /* ------------------------------------------------------------------------
     Stall reports
     ------------------------------------------------------------------------ */
  function apiSend(method, url, payload, offlineMessage, signal) {
    var opts = {
      method: method,
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    };
    if (signal) opts.signal = signal;
    if (payload != null) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(payload);
    }
    return fetch(url, opts)
      .catch(function () {
        var error = new Error(offlineMessage || "Something went wrong. Try again.");
        error.status = 0;
        throw error;
      })
      .then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (err) {
          data = null;
        }
        if (!res.ok || !data || data.ok !== true) {
          var error = new Error(
            data && data.error ? data.error : offlineMessage || "Something went wrong. Try again."
          );
          error.status = res.status;
          throw error;
        }
        return data;
      });
    });
  }

  function apiPost(url, payload) {
    return apiSend("POST", url, payload, "Reports are offline right now. Please try again later.");
  }

  function selectedReportReason() {
    if (!reportForm) return "";
    var checked = reportForm.querySelector('input[name="reason"]:checked');
    return checked ? checked.value : "";
  }

  function setReasonError(message) {
    if (!fieldReason) return;
    fieldReason.classList.toggle("has-error", !!message);
    if (errReportReason) errReportReason.textContent = message || "";
    if (reportForm) {
      Array.prototype.forEach.call(reportForm.querySelectorAll('input[name="reason"]'), function (radio) {
        if (message) radio.setAttribute("aria-invalid", "true");
        else radio.removeAttribute("aria-invalid");
      });
    }
  }

  function resetReportState() {
    if (reportForm) reportForm.reset();
    setReasonError("");
    if (fieldReportDetails) setFieldError(fieldReportDetails, errReportDetails, reportDetails, "");
    if (errReportForm) errReportForm.textContent = "";
    reportBusy = false;
    if (submitReportBtn) {
      submitReportBtn.disabled = false;
      submitReportBtn.textContent = "SEND REPORT";
    }
  }

  function openReportDialog(spot) {
    if (!reportDialog || !spot) return;
    if (spot.community && !spot.shared) return;
    if (reportDialog.open) return;
    reportStallId = spot.id;
    resetReportState();
    if (reportStall) {
      reportStall.textContent = spot.name + " \u00b7 " + spot.area + ". Tell us what is wrong and we will check it.";
    }
    if (typeof reportDialog.showModal === "function") reportDialog.showModal();
    else reportDialog.setAttribute("open", "");
    document.body.classList.add("modal-open");
    var firstRadio = reportForm ? reportForm.querySelector('input[name="reason"]') : null;
    if (firstRadio) {
      try {
        firstRadio.focus({ preventScroll: true });
      } catch (err) {
        firstRadio.focus();
      }
    }
  }

  function closeReportDialog() {
    if (!reportDialog) return;
    if (reportDialog.open) {
      if (typeof reportDialog.close === "function") reportDialog.close();
      else reportDialog.removeAttribute("open");
    }
    document.body.classList.remove("modal-open");
    resetReportState();
    reportStallId = null;
  }

  function onSubmitReport(event) {
    if (event) event.preventDefault();
    if (reportBusy) return;
    var reason = selectedReportReason();
    if (!reason) setReasonError("Pick what is wrong with this stall.");
    else setReasonError("");

    var rawDetails = reportDetails ? reportDetails.value.trim() : "";
    var msg = "";
    if (rawDetails.length > MAX_REPORT_DETAILS) {
      msg = "Keep the note to " + MAX_REPORT_DETAILS + " characters or less.";
    } else if (/(https?:\/\/|www\.)/i.test(rawDetails)) {
      msg = "Links are not allowed in reports.";
    }
    if (fieldReportDetails) setFieldError(fieldReportDetails, errReportDetails, reportDetails, msg);
    if (errReportForm) errReportForm.textContent = "";
    if (!reason || msg) {
      if (!reason && reportForm) {
        var firstRadio = reportForm.querySelector('input[name="reason"]');
        if (firstRadio) firstRadio.focus();
      } else if (reportDetails) {
        reportDetails.focus();
      }
      return;
    }

    var spot = reportStallId ? getSpot(reportStallId) : null;
    if (!spot || (spot.community && !spot.shared)) return;

    reportBusy = true;
    if (submitReportBtn) {
      submitReportBtn.disabled = true;
      submitReportBtn.textContent = "SENDING\u2026";
    }

    var request = spot.community
      ? apiPost("api/pin-report", { pinId: spot.id, reason: reason, details: rawDetails })
      : apiPost("api/stall-report", { stallId: spot.id, reason: reason, details: rawDetails });
    request
      .then(function (data) {
        var already = !!(data && data.already);
        var name = spot.name;
        reportBusy = false;
        closeReportDialog();
        if (already) showToast("Thanks. We already have your report for " + name + ".");
        else showToast("Thanks. We will check " + name + ".");
      })
      .catch(function (err) {
        reportBusy = false;
        if (submitReportBtn) {
          submitReportBtn.disabled = false;
          submitReportBtn.textContent = "SEND REPORT";
        }
        if (errReportForm) {
          errReportForm.textContent = err && err.message ? err.message : "Could not send the report. Try again.";
        }
      });
  }

  /* ------------------------------------------------------------------------
     Hit list
     ------------------------------------------------------------------------ */
  function getFilteredRows() {
    var query = state.query.trim().toLowerCase();
    var spots;
    if (state.origin) {
      spots = allSpots();
      if (query) spots = spots.filter(matchesQuery(query));
      return spots
        .map(function (spot) {
          return { spot: spot, km: distanceKm(state.origin, spot) };
        })
        .sort(function (a, b) {
          return a.km - b.km || a.spot.name.localeCompare(b.spot.name);
        });
    }
    var communityNewestFirst = state.community.slice().sort(function (a, b) {
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
    spots = curated.concat(communityNewestFirst);
    if (query) spots = spots.filter(matchesQuery(query));
    return spots.map(function (spot) {
      return { spot: spot, km: null };
    });
  }

  function matchesQuery(query) {
    return function (spot) {
      var haystack = [spot.name, spot.area, spot.address, spot.mustTry, spot.note, spot.addedBy];
      for (var i = 0; i < haystack.length; i++) {
        if (haystack[i] && String(haystack[i]).toLowerCase().indexOf(query) !== -1) return true;
      }
      return false;
    };
  }

  function renderList(opts) {
    if (!hitList) return;
    opts = opts || {};
    var rows = getFilteredRows();
    var total = allSpots().length;

    if (listHeading) listHeading.textContent = state.origin ? "Nearest first" : "Pick your next vada";
    if (listCount) listCount.textContent = state.query.trim() ? rows.length + " of " + total : total + " spots";
    if (clearSearchBtn) clearSearchBtn.hidden = !state.query;

    var html = "";
    if (!rows.length) {
      html +=
        '<div class="empty-list">' +
        '<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#vada-glyph" width="64" height="64"></use></svg>' +
        "<strong>No vada pav matches that.</strong>" +
        "<p>Try another stall, area or must-try. Or clear the search to see all " +
        total +
        " spots.</p>" +
        '<button type="button" class="btn btn-ghost" data-clear-search>CLEAR SEARCH</button>' +
        "</div>";
      hitList.innerHTML = html;
    } else {
      rows.forEach(function (row, i) {
        var spot = row.spot;
        var active = spot.id === state.selectedId;
        var meta = '<span class="hit-area">' + escapeHtml(spot.area) + "</span>";
        if (spot.mustTry) {
          meta += '<span class="hit-dot" aria-hidden="true">•</span><em class="hit-try">' + escapeHtml(spot.mustTry) + "</em>";
        } else if (spot.addedBy) {
          meta += '<span class="hit-dot" aria-hidden="true">•</span><em class="hit-try">by ' + escapeHtml(spot.addedBy) + "</em>";
        } else if (spot.community) {
          meta += '<span class="hit-dot" aria-hidden="true">•</span><em class="hit-try">Pinned by a vada fan</em>';
        }
        if (spot.community && spot.shared && spot.votes > 0) {
          meta +=
            '<span class="hit-dot" aria-hidden="true">•</span><em class="hit-try hit-goodspots">★ ' +
            spot.votes +
            (spot.votes === 1 ? " good spot" : " good spots") +
            "</em>";
        }

        html +=
          '<button type="button" class="hit-item' +
          (active ? " is-active" : "") +
          '" data-id="' +
          escapeHtml(spot.id) +
          '"' +
          (active ? ' aria-current="true"' : "") +
          ">" +
          '<span class="hit-rank">' +
          String(i + 1).padStart(2, "0") +
          "</span>" +
          '<span class="hit-main">' +
          '<span class="hit-name"><span class="hit-name-text">' +
          escapeHtml(spot.name) +
          "</span>" +
          (spot.community
            ? '<span class="pin-badge' +
              (spot.isPick ? " is-pick" : "") +
              '">' +
              (spot.isPick ? "COMMUNITY PICK" : "COMMUNITY") +
              "</span>"
            : "") +
          "</span>" +
          '<span class="hit-meta">' +
          meta +
          "</span>" +
          "</span>" +
          '<span class="hit-side">' +
          (row.km != null ? '<span class="hit-dist">' + formatDistance(row.km) + "</span>" : "") +
          CHEVRON_SVG +
          "</span>" +
          "</button>";
      });
      hitList.innerHTML = html;
    }

    if (opts.resetScroll && hitScroll) hitScroll.scrollTop = 0;
    if (opts.scrollActive) scrollActiveHitIntoView();

    if (opts.refocus) {
      var activeBtn = hitList.querySelector(".hit-item.is-active");
      if (activeBtn) {
        try {
          activeBtn.focus({ preventScroll: true });
        } catch (err) {
          activeBtn.focus();
        }
      }
    }
  }

  function scrollActiveHitIntoView() {
    if (!hitScroll) return;
    var el = hitScroll.querySelector(".hit-item.is-active");
    if (!el) return;
    var top = el.offsetTop;
    var bottom = top + el.offsetHeight;
    var viewTop = hitScroll.scrollTop;
    var viewH = hitScroll.clientHeight;
    var behavior = motionOK ? "smooth" : "instant";
    if (top < viewTop + 6) {
      hitScroll.scrollTo({ top: Math.max(0, top - 6), behavior: behavior });
    } else if (bottom > viewTop + viewH - 6) {
      hitScroll.scrollTo({ top: bottom - viewH + 6, behavior: behavior });
    }
  }

  /* ------------------------------------------------------------------------
     Selection + origin
     ------------------------------------------------------------------------ */
  function selectSpot(id, opts) {
    opts = opts || {};
    var spot = getSpot(id);
    if (!spot) return;
    var pan = opts.pan || "none";
    var hadListFocus = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest("#hitList"));
    var hadResultFocus = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest("#resultBody"));

    state.selectedId = id;
    applyMarkerStates();
    renderRoute();
    renderResult();
    if (hadResultFocus) focusResultCard();
    renderList({ scrollActive: !!opts.scrollActive, refocus: hadListFocus });

    if (pan === "nearest" && state.origin) {
      fitOriginAndSpot(spot);
    } else if (pan === "fly") {
      focusSpot(spot);
    }
    if (opts.fromMap) ensureResultInView();
    if (opts.fromList && isMobile()) scrollToEl(mapWrap);
  }

  function focusResultCard() {
    if (!resultCard || !resultCard.classList.contains("has-result")) return;
    try {
      resultCard.focus({ preventScroll: true });
    } catch (err) {
      resultCard.focus();
    }
  }

  function focusMapOrFirstHit() {
    var firstHit = hitList ? hitList.querySelector(".hit-item") : null;
    /* On mobile the map is scrolled into view, so focus the map itself
       instead of a list item that sits off-screen. */
    var target = isMobile() ? $("map") : firstHit || $("map");
    if (!target) return;
    try {
      target.focus({ preventScroll: true });
    } catch (err) {
      target.focus();
    }
  }

  function showWholeMap() {
    if (!map) return;
    var points = [];
    allSpots().forEach(function (spot) {
      points.push([spot.lat, spot.lng]);
    });
    if (state.origin) points.push([state.origin.lat, state.origin.lng]);
    if (!points.length) return;
    map.fitBounds(L.latLngBounds(points), {
      padding: [MAP_FIT_PADDING, MAP_FIT_PADDING],
      maxZoom: 12,
      animate: motionOK,
      duration: 0.5
    });
  }

  function closeSpotlight() {
    if (!state.selectedId) return;
    state.selectedId = null;
    applyMarkerStates();
    renderRoute();
    renderResult();
    renderList({ scrollActive: false });
    showWholeMap();
    if (isMobile()) scrollToEl(mapWrap);
    focusMapOrFirstHit();
  }

  function ensureResultInView() {
    if (!resultCard || !resultCard.classList.contains("has-result")) return;
    if (isMobile()) {
      scrollToEl(mapWrap);
      return;
    }
    var rect = resultCard.getBoundingClientRect();
    var topLimit = (header ? header.offsetHeight : 72) + 10;
    var bottomLimit = window.innerHeight - 10;
    if (rect.top < topLimit || rect.bottom > bottomLimit) {
      scrollToEl(mapWrap);
    }
  }

  function applyOrigin(origin, options) {
    options = options || {};
    state.origin = origin;
    updateNearest();
    var nearest = state.nearestId ? getSpot(state.nearestId) : null;
    state.selectedId = nearest ? nearest.id : null;

    renderOriginMarker();
    applyMarkerStates();
    renderRoute();
    renderResult();
    renderList({ scrollActive: !!nearest });

    if (!nearest) {
      setStatus("No vada pav spots on the map yet. Mark the first one!", "error");
      return null;
    }
    fitOriginAndSpot(nearest);
    var km = distanceKm(origin, nearest);
    setStatus("Nearest: " + nearest.name + ", " + nearest.area + " \u2014 " + formatDistance(km) + " away*.", "ok");
    if (options.reveal !== false) ensureResultInView();
    return nearest;
  }

  /* ------------------------------------------------------------------------
     Geolocation ("Find me vada pav")
     ------------------------------------------------------------------------ */
  var geoRequest = 0;

  function setLocating(on) {
    state.locating = !!on;
    findButtons.forEach(function (btn) {
      btn.disabled = !!on;
      btn.classList.toggle("is-loading", !!on);
      if (on) btn.setAttribute("aria-busy", "true");
      else btn.removeAttribute("aria-busy");
    });
  }

  function onFindClick(event) {
    var btn = event.currentTarget;
    if (btn.dataset.fromHero === "true") {
      scrollToEl($("vada-map"));
    }
    if (state.locating) return;

    if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== "function") {
      setStatus("Your browser can\u2019t share location. Pick a landmark below and we\u2019ll scan from there.", "error");
      nudgeLandmark(true);
      return;
    }

    setLocating(true);
    setStatus("Scanning Mumbai & MMR for your nearest vada pav\u2026", "loading");
    var reqId = ++geoRequest;
    navigator.geolocation.getCurrentPosition(
      function (position) {
        onGeoSuccess(position, reqId);
      },
      function (error) {
        onGeoError(error, reqId);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }

  function onGeoSuccess(position, reqId) {
    if (reqId !== geoRequest) return;
    setLocating(false);

    var coords = position && position.coords ? position.coords : null;
    var lat = coords ? Number(coords.latitude) : NaN;
    var lng = coords ? Number(coords.longitude) : NaN;

    if (!inBounds(lat, lng)) {
      landmarkSelect.value = "";
      setStatus("You seem to be outside Mumbai & MMR. Pick a landmark below and we\u2019ll scan from there.", "error");
      nudgeLandmark(true);
      return;
    }

    landmarkSelect.value = "";
    var origin = { lat: lat, lng: lng, label: "Your location", source: "gps" };
    applyOrigin(origin);
  }

  function onGeoError(error, reqId) {
    if (reqId !== geoRequest) return;
    setLocating(false);
    var code = error && error.code;
    var message;
    if (code === 1) {
      message = "Location is off or blocked. No stress \u2014 pick a landmark below and we\u2019ll find your nearest vada pav.";
    } else if (code === 2) {
      message = "We couldn\u2019t get a location fix. Pick a landmark below instead.";
    } else if (code === 3) {
      message = "Location took too long to answer. Pick a landmark below, or try the button again.";
    } else {
      message = "We couldn\u2019t read your location. Pick a landmark below instead.";
    }
    setStatus(message, "error");
    nudgeLandmark(true);
  }

  function onLandmarkChange() {
    var value = landmarkSelect.value;
    if (!value) {
      syncLandmarkSelect();
      return;
    }
    var landmark = null;
    for (var i = 0; i < DATA.landmarks.length; i++) {
      if (DATA.landmarks[i].id === value) {
        landmark = DATA.landmarks[i];
        break;
      }
    }
    if (!landmark) return;

    geoRequest++;
    if (state.locating) setLocating(false);
    applyOrigin({
      lat: landmark.lat,
      lng: landmark.lng,
      label: landmark.name,
      source: "landmark",
      landmarkId: landmark.id
    });
  }

  function syncLandmarkSelect() {
    if (state.origin && state.origin.source === "landmark" && state.origin.landmarkId) {
      landmarkSelect.value = state.origin.landmarkId;
    } else {
      landmarkSelect.value = "";
    }
  }

  function populateLandmarks() {
    if (!landmarkSelect || !Array.isArray(DATA.landmarks)) return;
    var groups = {};
    var order = [];
    DATA.landmarks.forEach(function (lm) {
      var region = lm.region || "Mumbai";
      if (!groups[region]) {
        groups[region] = [];
        order.push(region);
      }
      groups[region].push(lm);
    });
    var frag = document.createDocumentFragment();
    order.forEach(function (region) {
      var og = document.createElement("optgroup");
      og.label = region;
      groups[region].forEach(function (lm) {
        var option = document.createElement("option");
        option.value = lm.id;
        option.textContent = lm.name;
        og.appendChild(option);
      });
      frag.appendChild(og);
    });
    landmarkSelect.appendChild(frag);
  }

  /* ------------------------------------------------------------------------
     Mark-a-spot dialog
     ------------------------------------------------------------------------ */
  var pickerTouched = false;
  var pickerLatLng = null;
  var pickerLocating = false;
  var pickerGeoToken = 0;

  function setPickerStatus(message, tone) {
    if (!pickerStatus) return;
    pickerStatus.textContent = message;
    pickerStatus.setAttribute("data-tone", tone || "idle");
  }

  function setFieldError(field, errEl, input, message) {
    if (message) {
      field.classList.add("has-error");
      errEl.textContent = message;
      input.setAttribute("aria-invalid", "true");
    } else {
      field.classList.remove("has-error");
      errEl.textContent = "";
      input.removeAttribute("aria-invalid");
    }
  }

  function resetPickerView() {
    if (!pickerMap) return;
    pickerMap.fitBounds(areaBounds, { padding: [14, 14], animate: false });
  }

  function initPickerMap() {
    if (pickerMap) return;
    var el = $("pickerMap");
    if (!el || !window.L) return;
    pickerMap = L.map(el, {
      zoomControl: false,
      minZoom: 8,
      maxZoom: 19,
      scrollWheelZoom: true,
      maxBounds: mapMaxBounds,
      maxBoundsViscosity: 0.8
    });
    if (pickerMap.attributionControl) pickerMap.attributionControl.setPrefix(false);
    tileLayer().addTo(pickerMap);
    resetPickerView();
    pickerMap.on("click", function (event) {
      setPickerPin(event.latlng.lat, event.latlng.lng, { fromLocate: false });
    });
    if (el.setAttribute) el.setAttribute("aria-describedby", "pickerStatus");

    function syncPickerZoomButtons() {
      if (!pickerMap) return;
      var zoom = pickerMap.getZoom();
      if (pickerZoomInBtn) pickerZoomInBtn.disabled = zoom >= pickerMap.getMaxZoom();
      if (pickerZoomOutBtn) pickerZoomOutBtn.disabled = zoom <= pickerMap.getMinZoom();
    }
    if (pickerZoomInBtn) {
      pickerZoomInBtn.addEventListener("click", function () {
        if (pickerMap) pickerMap.zoomIn(1, { animate: motionOK });
      });
    }
    if (pickerZoomOutBtn) {
      pickerZoomOutBtn.addEventListener("click", function () {
        if (pickerMap) pickerMap.zoomOut(1, { animate: motionOK });
      });
    }
    if (pickerResetBtn) {
      pickerResetBtn.addEventListener("click", function () {
        resetPickerView();
      });
    }
    pickerMap.on("zoomend", syncPickerZoomButtons);
    syncPickerZoomButtons();

    // Keyboard pin placement: arrow keys pan the mini map, Enter/Space drops the pin at its centre.
    el.addEventListener("keydown", function (event) {
      if (event.target !== el) return;
      if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        var center = pickerMap.getCenter();
        setPickerPin(center.lat, center.lng, { fromLocate: false });
      }
    });
    el.addEventListener("focus", function () {
      if (!pickerTouched) {
        setPickerStatus("Arrow keys pan the map. Press + or \u2212 to zoom. Press Enter to drop the pin at the centre.", "idle");
      }
    });
  }

  function pickerInvalidFeedback(message) {
    if (pickerMarker && pickerLatLng) {
      pickerMarker.setLatLng([pickerLatLng.lat, pickerLatLng.lng]);
    }
    pickerShell.classList.remove("has-error");
    void pickerShell.offsetWidth;
    pickerShell.classList.add("has-error");
    setPickerStatus(message, "error");
  }

  function setPickerPin(lat, lng, opts) {
    opts = opts || {};
    if (!pickerMap || !isFiniteNumber(lat) || !isFiniteNumber(lng)) return false;
    var hadPin = !!pickerLatLng;

    if (!inBounds(lat, lng)) {
      if (hadPin) {
        pickerInvalidFeedback("That spot is outside Mumbai & MMR \u2014 pin moved back inside the map area.");
      } else {
        pickerInvalidFeedback("That spot is outside Mumbai & MMR. Drop the pin inside the map area.");
      }
      return false;
    }

    var roundedLat = roundCoord(lat);
    var roundedLng = roundCoord(lng);
    if (!inBounds(roundedLat, roundedLng)) {
      pickerInvalidFeedback("That spot is just outside Mumbai & MMR. Drop the pin a little further inside the map area.");
      return false;
    }

    pickerTouched = true;
    pickerLatLng = { lat: roundedLat, lng: roundedLng };

    if (!pickerMarker) {
      pickerMarker = L.marker([roundedLat, roundedLng], {
        icon: stallIcon({ community: true }, "is-picker"),
        draggable: true,
        keyboard: false,
        zIndexOffset: 1200,
        title: "Stall location pin"
      }).addTo(pickerMap);
      pickerMarker.on("dragend", function () {
        if (!pickerMarker) return;
        var ll = pickerMarker.getLatLng();
        setPickerPin(ll.lat, ll.lng, { fromLocate: false });
      });
    } else {
      pickerMarker.setLatLng([roundedLat, roundedLng]);
    }

    pickerShell.classList.remove("has-error");
    var prefix = opts.fromLocate ? "Pin placed at your location: " : "Pin dropped at ";
    setPickerStatus(prefix + roundedLat.toFixed(5) + ", " + roundedLng.toFixed(5) + ". Drag it to fine-tune, or zoom in for the exact spot.", "ok");
    return true;
  }

  function resetDialogState() {
    if (!spotForm) return;
    spotForm.reset();
    if (errSpotForm) errSpotForm.textContent = "";
    if (!spotBusy && submitSpotBtn) {
      submitSpotBtn.disabled = false;
      submitSpotBtn.textContent = "PIN IT TO THE MAP";
    }
    setFieldError(fieldName, errName, spotName, "");
    setFieldError(fieldArea, errArea, spotArea, "");
    setFieldError(fieldNote, errNote, spotNote, "");
    setFieldError(fieldAddedBy, errAddedBy, spotAddedBy, "");
    pickerShell.classList.remove("has-error");
    pickerTouched = false;
    pickerLatLng = null;
    pickerGeoToken++;
    pickerLocating = false;
    if (pickerLocateBtn) pickerLocateBtn.disabled = false;
    if (pickerMarker && pickerMap) {
      pickerMap.removeLayer(pickerMarker);
    }
    pickerMarker = null;
    setPickerStatus("Tap the map to drop a pin. Use + / \u2212, scroll or pinch to zoom in close.", "idle");
  }

  function openDialog() {
    if (!dialog) return;
    if (dialog.open) return;
    resetDialogState();
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    document.body.classList.add("modal-open");
    initPickerMap();
    if (pickerMap) {
      pickerMap.invalidateSize();
      resetPickerView();
    }
    try {
      spotName.focus({ preventScroll: true });
    } catch (err) {
      spotName.focus();
    }
    window.setTimeout(function () {
      if (dialog.open && pickerMap) pickerMap.invalidateSize();
    }, 80);
  }

  function closeDialog() {
    if (!dialog) return;
    if (dialog.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
    document.body.classList.remove("modal-open");
    resetDialogState();
  }

  function onPickerLocate() {
    if (pickerLocating) return;
    if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== "function") {
      setPickerStatus("Your browser can\u2019t share location. Tap the map to drop the pin instead.", "error");
      return;
    }
    pickerLocating = true;
    pickerLocateBtn.disabled = true;
    setPickerStatus("Finding your location\u2026", "idle");
    var token = ++pickerGeoToken;
    navigator.geolocation.getCurrentPosition(
      function (position) {
        if (token !== pickerGeoToken || !dialog.open) return;
        pickerLocating = false;
        pickerLocateBtn.disabled = false;
        var coords = position && position.coords ? position.coords : null;
        var lat = coords ? Number(coords.latitude) : NaN;
        var lng = coords ? Number(coords.longitude) : NaN;
        if (!inBounds(lat, lng)) {
          pickerInvalidFeedback("You seem to be outside Mumbai & MMR. Tap the map to place the pin inside the map area.");
          return;
        }
        if (pickerMap) pickerMap.setView([lat, lng], 15, { animate: motionOK });
        setPickerPin(lat, lng, { fromLocate: true });
      },
      function (error) {
        if (token !== pickerGeoToken || !dialog.open) return;
        pickerLocating = false;
        pickerLocateBtn.disabled = false;
        var code = error && error.code;
        var msg;
        if (code === 1) msg = "Location access is off. Tap the map to drop the pin instead.";
        else if (code === 3) msg = "Location took too long. Tap the map to drop the pin instead.";
        else msg = "We couldn\u2019t get your location. Tap the map to drop the pin instead.";
        setPickerStatus(msg, "error");
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  function validateForm() {
    var firstInvalid = null;
    var nameRaw = spotName.value.trim();
    var areaRaw = spotArea.value.trim();
    var noteRaw = spotNote.value.trim();
    var byRaw = spotAddedBy.value.trim();
    var msg;

    msg = "";
    if (!nameRaw) msg = "Give this stall a name.";
    else if (nameRaw.length > MAX_NAME) msg = "Keep the name to " + MAX_NAME + " characters or less.";
    setFieldError(fieldName, errName, spotName, msg);
    if (msg && !firstInvalid) firstInvalid = spotName;

    msg = "";
    if (!areaRaw) msg = "Add the area or nearest landmark.";
    else if (areaRaw.length > MAX_AREA) msg = "Keep the area to " + MAX_AREA + " characters or less.";
    setFieldError(fieldArea, errArea, spotArea, msg);
    if (msg && !firstInvalid) firstInvalid = spotArea;

    msg = "";
    if (noteRaw.length > MAX_NOTE_FORM) msg = "Keep it short: " + MAX_NOTE_FORM + " characters or less.";
    setFieldError(fieldNote, errNote, spotNote, msg);
    if (msg && !firstInvalid) firstInvalid = spotNote;

    msg = "";
    if (byRaw.length > MAX_BY) msg = "Keep your name to " + MAX_BY + " characters or less.";
    setFieldError(fieldAddedBy, errAddedBy, spotAddedBy, msg);
    if (msg && !firstInvalid) firstInvalid = spotAddedBy;

    var pinOK = !!(pickerTouched && pickerLatLng && inBounds(pickerLatLng.lat, pickerLatLng.lng));
    if (!pinOK) {
      pickerShell.classList.remove("has-error");
      void pickerShell.offsetWidth;
      pickerShell.classList.add("has-error");
      setPickerStatus("Drop a pin on the map (or use your location) so people can find this stall.", "error");
    }

    if (firstInvalid) {
      try {
        firstInvalid.focus({ preventScroll: true });
      } catch (err) {
        firstInvalid.focus();
      }
      return null;
    }
    if (!pinOK) {
      try {
        pickerShell.scrollIntoView({ block: "center", behavior: motionOK ? "smooth" : "instant" });
      } catch (err) {
        /* older browsers: skip smooth scroll */
      }
      return null;
    }

    return {
      name: cleanText(nameRaw, MAX_NAME),
      area: cleanText(areaRaw, MAX_AREA),
      note: cleanText(noteRaw, MAX_NOTE),
      addedBy: cleanText(byRaw, MAX_BY),
      lat: pickerLatLng.lat,
      lng: pickerLatLng.lng
    };
  }

  function finishLocalPin(values) {
    var spot = {
      id: makeId(),
      name: values.name,
      area: values.area,
      lat: values.lat,
      lng: values.lng,
      note: values.note,
      addedBy: values.addedBy,
      community: true,
      shared: false,
      votes: 0,
      isPick: false,
      youVoted: false,
      addedAt: Date.now()
    };

    state.community.push(spot);
    var saved = saveCommunitySpots();
    addStallMarker(spot);
    updateHeroStats();
    renderMeta();
    updateNearest();

    state.selectedId = spot.id;
    applyMarkerStates();
    renderRoute();
    renderResult();
    renderList({ scrollActive: true });

    if (state.origin) fitOriginAndSpot(spot);
    else focusSpot(spot);

    closeDialog();

    if (isMobile()) scrollToEl(mapWrap);
    else scrollToEl($("explorer"));
    focusResultCard();

    if (saved) {
      showToast(spot.name + " is on the radar! Saved in this browser only.", 4200);
    } else {
      showToast(spot.name + " is on the radar for this visit only. This browser blocked local storage.", 5200);
    }
  }

  function createSharedPin(values, onCreated) {
    spotBusy = true;
    if (submitSpotBtn) {
      submitSpotBtn.disabled = true;
      submitSpotBtn.textContent = "PINNING\u2026";
    }
    apiSend(
      "POST",
      "api/pins",
      {
        name: values.name,
        area: values.area,
        note: values.note,
        addedBy: values.addedBy,
        lat: values.lat,
        lng: values.lng
      },
      "Shared pins are offline right now. Please try again later."
    )
      .then(function (data) {
        spotBusy = false;
        if (submitSpotBtn) {
          submitSpotBtn.disabled = false;
          submitSpotBtn.textContent = "PIN IT TO THE MAP";
        }
        var createdId = data && typeof data.created === "string" ? data.created : "";
        setCommunitySpots(applyPinsSnapshot(data));
        var spot = createdId ? getSpot(createdId) : null;
        if (!spot) {
          if (typeof onCreated === "function") onCreated(null);
          else showToast("Pin saved!");
          return;
        }
        if (typeof onCreated === "function") {
          onCreated(spot);
          return;
        }
        state.selectedId = spot.id;
        applyMarkerStates();
        renderRoute();
        renderResult();
        renderList({ scrollActive: true });
        if (state.origin) fitOriginAndSpot(spot);
        else focusSpot(spot);
        closeDialog();
        if (isMobile()) scrollToEl(mapWrap);
        else scrollToEl($("explorer"));
        focusResultCard();
        showToast(spot.name + " is on the radar!");
      })
      .catch(function (err) {
        spotBusy = false;
        if (submitSpotBtn) {
          submitSpotBtn.disabled = false;
          submitSpotBtn.textContent = "PIN IT TO THE MAP";
        }
        if (typeof onCreated === "function") {
          showToast(err && err.message ? err.message : "Could not add that shared pin. Try again.", 4600);
        } else if (errSpotForm) {
          errSpotForm.textContent = err && err.message ? err.message : "Could not save the pin. Try again.";
        }
      });
  }

  function onSubmit(event) {
    if (event) event.preventDefault();
    if (spotBusy) return;
    var values = validateForm();
    if (!values) return;
    if (errSpotForm) errSpotForm.textContent = "";
    if (state.pinsOnline) {
      createSharedPin(values);
    } else {
      finishLocalPin(values);
    }
  }

  /* ------------------------------------------------------------------------
     Share / import / remove community pins
     ------------------------------------------------------------------------ */
  function encodePin(spot) {
    try {
      var payload = {
        v: 1,
        n: spot.name,
        a: spot.area,
        t: spot.note || "",
        b: spot.addedBy || "",
        y: roundCoord(spot.lat),
        x: roundCoord(spot.lng)
      };
      var bytes = new TextEncoder().encode(JSON.stringify(payload));
      var bin = "";
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return window.btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    } catch (err) {
      return "";
    }
  }

  function decodePin(code) {
    try {
      if (!code || code.length > 1200) return null;
      var b64 = code.replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var bin = window.atob(b64);
      if (bin.length > 3000) return null;
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var raw = JSON.parse(new TextDecoder().decode(bytes));
      if (!raw || typeof raw !== "object" || raw.v !== 1) return null;
      var lat = Number(raw.y);
      var lng = Number(raw.x);
      if (!isFinite(lat) || !isFinite(lng)) return null;
      lat = roundCoord(lat);
      lng = roundCoord(lng);
      if (!inBounds(lat, lng)) return null;
      var name = cleanText(raw.n, MAX_NAME);
      var area = cleanText(raw.a, MAX_AREA);
      if (!name || !area) return null;
      return {
        name: name,
        area: area,
        note: cleanText(raw.t, MAX_NOTE),
        addedBy: cleanText(raw.b, MAX_BY),
        lat: lat,
        lng: lng
      };
    } catch (err) {
      return null;
    }
  }

  function spotSignature(spot) {
    return (spot.name || "").trim().toLowerCase() + "|" + Number(spot.lat).toFixed(4) + "|" + Number(spot.lng).toFixed(4);
  }

  function clearUrlParam(name) {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete(name);
      var search = url.searchParams.toString();
      window.history.replaceState(null, "", url.pathname + (search ? "?" + search : "") + url.hash);
    } catch (err) {
      /* history.replaceState can fail on some file:// setups; ignore */
    }
  }

  /* Show a spot that arrived from a link: select it, aim the map and bring
     the result card into view. */
  function showLoadedSpot(spot, opts) {
    opts = opts || {};
    state.selectedId = spot.id;
    applyMarkerStates();
    renderRoute();
    renderResult();
    renderList({ scrollActive: true });
    if (state.origin) fitOriginAndSpot(spot);
    else if (opts.fly) focusSpot(spot);
    else if (map) map.setView([spot.lat, spot.lng], Math.max(map.getZoom(), 14), { animate: false });
    ensureResultInView();
  }

  function importSharedStallFromUrl() {
    var id = null;
    try {
      id = new URLSearchParams(window.location.search).get("stall");
    } catch (err) {
      id = null;
    }
    if (!id) return;
    clearUrlParam("stall");

    var spot = null;
    for (var i = 0; i < curated.length; i++) {
      if (curated[i].id === id) {
        spot = curated[i];
        break;
      }
    }
    if (!spot) {
      showToast("That stall link doesn\u2019t match our list. Try a search instead.", 4200);
      return;
    }

    showLoadedSpot(spot);
    showToast("Showing " + spot.name + " in " + spot.area + ".", 4200);
  }

  function importSharedPinFromUrl() {
    var code = null;
    try {
      code = new URLSearchParams(window.location.search).get("pin");
    } catch (err) {
      code = null;
    }
    if (!code) return;
    clearUrlParam("pin");
    clearUrlParam("stall");

    if (/^c_[a-z0-9]{4,30}$/.test(code)) {
      var shared = getSpot(code);
      if (shared && shared.community && shared.shared) {
        showLoadedSpot(shared, { fly: true });
        showToast("Showing " + shared.name + " on the map.", 4200);
      } else if (state.pinsOnline) {
        showToast("That shared pin is not on the map anymore.", 4200);
      } else {
        showToast("Shared pins need the live server. Try again soon.", 4200);
      }
      return;
    }

    var data = decodePin(code);
    if (!data) {
      showToast("That shared pin link looks broken, so nothing was added.", 4200);
      return;
    }

    var sig = spotSignature(data);
    var existing = null;
    allSpots().forEach(function (spot) {
      if (!existing && spotSignature(spot) === sig) existing = spot;
    });

    if (existing) {
      showLoadedSpot(existing);
      showToast("That pin is already on the radar \u2014 showing it now.", 4200);
      return;
    }

    if (state.pinsOnline) {
      createSharedPin(data, function (spot) {
        if (!spot) {
          showToast("Could not add that shared pin. Try again.", 4600);
          return;
        }
        showLoadedSpot(spot, { fly: true });
        showToast("Shared pin added: " + spot.name + ".", 4200);
      });
      return;
    }

    var spot = {
      id: makeId(),
      name: data.name,
      area: data.area,
      lat: data.lat,
      lng: data.lng,
      note: data.note,
      addedBy: data.addedBy,
      community: true,
      shared: false,
      votes: 0,
      isPick: false,
      youVoted: false,
      addedAt: Date.now()
    };

    state.community.push(spot);
    var saved = saveCommunitySpots();
    addStallMarker(spot);
    updateHeroStats();
    renderMeta();
    updateNearest();

    showLoadedSpot(spot, { fly: true });

    var msg = "Shared pin added: " + spot.name + ".";
    if (!saved) msg += " This visit only \u2014 storage is blocked.";
    showToast(msg, 4600);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy(text);
        }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var ta = null;
    try {
      ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.left = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return !!ok;
    } catch (err) {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
      return false;
    }
  }

  function spotShareUrl(spot) {
    var base = window.location.href.split("#")[0].split("?")[0];
    if (spot.community) {
      if (spot.shared) return base + "?pin=" + encodeURIComponent(spot.id) + "#vada-map";
      var code = encodePin(spot);
      if (!code) return "";
      return base + "?pin=" + encodeURIComponent(code) + "#vada-map";
    }
    return base + "?stall=" + encodeURIComponent(spot.id) + "#vada-map";
  }

  function copyShareInvite(message, url) {
    var text = message + "\n" + url;
    copyText(text).then(function (ok) {
      if (ok) {
        showToast("Invite copied! Paste it in your chat.");
        return;
      }
      var shown = null;
      try {
        shown = window.prompt("Copy this invite to share it:", text);
      } catch (err) {
        shown = null;
      }
      if (shown !== null) showToast("Invite is in the box \u2014 copy it from there.");
      else showToast("Couldn\u2019t copy automatically. Copy the link from the address bar.");
    });
  }

  function shareSpot(id) {
    var spot = getSpot(id);
    if (!spot) return;
    var url = spotShareUrl(spot);
    if (!url) {
      showToast("Couldn\u2019t build a share link for this stall.");
      return;
    }
    var place = spot.name + (spot.area ? ", " + spot.area : "");
    var message = "Vada pav plan? Meet me at " + place + ".";
    if (navigator.share) {
      try {
        navigator.share({ title: "Vada Radar", text: message, url: url }).catch(function (err) {
          if (err && err.name === "AbortError") return;
          copyShareInvite(message, url);
        });
        return;
      } catch (err) {
        /* Some browsers expose navigator.share but block it; copy instead. */
      }
    }
    copyShareInvite(message, url);
  }

  function toggleGoodSpot(id, actionEl) {
    var spot = getSpot(id);
    if (!spot || !spot.community || !spot.shared) return;
    if (pinVoteBusyId) return;
    if (!state.pinsOnline) {
      showToast("Shared pins are offline right now. Try again soon.");
      return;
    }
    var hadFocus = !!(actionEl && document.activeElement === actionEl);
    pinVoteBusyId = id;
    if (actionEl) {
      actionEl.setAttribute("aria-busy", "true");
      actionEl.classList.add("is-busy");
    }
    var request = spot.youVoted
      ? apiSend(
          "DELETE",
          "api/pins/vote?pinId=" + encodeURIComponent(id),
          null,
          "Shared pins are offline right now. Please try again later."
        )
      : apiSend(
          "POST",
          "api/pins/vote",
          { pinId: id },
          "Shared pins are offline right now. Please try again later."
        );
    request
      .then(function (data) {
        pinVoteBusyId = null;
        setCommunitySpots(applyPinsSnapshot(data));
        var updated = getSpot(id);
        if (updated) {
          showToast(updated.youVoted ? "Good spot! Counted for " + updated.name + "." : "Good spot vote removed.");
        }
        if (hadFocus && resultBody) {
          var next = resultBody.querySelector('[data-action="good-spot"]');
          if (next) {
            try {
              next.focus({ preventScroll: true });
            } catch (err) {
              next.focus();
            }
          }
        }
      })
      .catch(function (err) {
        pinVoteBusyId = null;
        if (actionEl) {
          actionEl.removeAttribute("aria-busy");
          actionEl.classList.remove("is-busy");
        }
        showToast(err && err.message ? err.message : "Could not save your good spot vote. Try again.", 4200);
      });
  }

  function removeSpot(id) {
    var spot = getSpot(id);
    if (!spot || !spot.community) return;
    if (spot.shared) {
      if (pinRemoveBusyId) return;
      var sharedOk = window.confirm('Remove "' + spot.name + '" from the map?\n\nThis removes the pin for everyone.');
      if (!sharedOk) return;
      pinRemoveBusyId = id;
      apiSend(
        "DELETE",
        "api/pins?pinId=" + encodeURIComponent(id),
        null,
        "Shared pins are offline right now. Please try again later."
      )
        .then(function (data) {
          pinRemoveBusyId = null;
          if (state.selectedId === id) state.selectedId = null;
          setCommunitySpots(applyPinsSnapshot(data));
          focusMapOrFirstHit();
          showToast("Pin removed from the map.");
        })
        .catch(function (err) {
          pinRemoveBusyId = null;
          showToast(err && err.message ? err.message : "Could not remove the pin. Try again.", 4200);
        });
      return;
    }
    var ok = window.confirm('Remove "' + spot.name + '" from your community pins?\n\nThis only affects this browser.');
    if (!ok) return;
    var hadResultFocus = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest("#resultBody"));

    state.community = state.community.filter(function (item) {
      return item.id !== id;
    });
    var saved = saveCommunitySpots();
    removeStallMarker(id);
    updateHeroStats();
    renderMeta();

    if (state.selectedId === id) state.selectedId = null;

    if (state.origin) {
      applyOrigin(state.origin, { reveal: false });
    } else {
      state.selectedId = null;
      applyMarkerStates();
      renderRoute();
      renderResult();
      renderList({ scrollActive: false });
    }

    if (hadResultFocus) {
      if (resultCard && resultCard.classList.contains("has-result")) focusResultCard();
      else focusMapOrFirstHit();
    }
    if (saved) showToast("Pin removed. The map is yours again.");
    else showToast("Pin removed for this visit, but this browser blocked local storage.", 4600);
  }

  /* ------------------------------------------------------------------------
     Events
     ------------------------------------------------------------------------ */
  function clearSearch() {
    state.query = "";
    searchInput.value = "";
    renderList({ scrollActive: false, resetScroll: true });
    try {
      searchInput.focus({ preventScroll: true });
    } catch (err) {
      searchInput.focus();
    }
  }

  function bindEvents() {
    findButtons.forEach(function (btn) {
      btn.addEventListener("click", onFindClick);
    });

    window.addEventListener("online", function () {
      loadSharedPins({ silent: state.pinsOnline }).then(function (ok) {
        if (ok) importSharedPinFromUrl();
      });
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      if ((dialog && dialog.open) || (reportDialog && reportDialog.open)) return;
      if (spotBusy || reportBusy || pinVoteBusyId || pinRemoveBusyId) return;
      loadSharedPins({ silent: true });
    });

    if (landmarkSelect) landmarkSelect.addEventListener("change", onLandmarkChange);

    var zoomInBtn = $("zoomIn");
    var zoomOutBtn = $("zoomOut");
    var fitAllBtn = $("fitAll");
    if (zoomInBtn) zoomInBtn.addEventListener("click", function () { zoomBy(1); });
    if (zoomOutBtn) zoomOutBtn.addEventListener("click", function () { zoomBy(-1); });
    if (fitAllBtn) fitAllBtn.addEventListener("click", fitAllSpots);

    if (resultBody) {
      resultBody.addEventListener("click", function (event) {
        var actionEl = event.target.closest ? event.target.closest("[data-action]") : null;
        if (!actionEl) return;
        var action = actionEl.getAttribute("data-action");
        if (action === "close-result") {
          closeSpotlight();
        } else if (action === "nearest") {
          if (state.origin && state.nearestId) {
            selectSpot(state.nearestId, { pan: "nearest", scrollActive: true });
          }
        } else if (action === "share") {
          if (state.selectedId) shareSpot(state.selectedId);
        } else if (action === "remove") {
          if (state.selectedId) removeSpot(state.selectedId);
        } else if (action === "good-spot") {
          if (state.selectedId) toggleGoodSpot(state.selectedId, actionEl);
        } else if (action === "report") {
          if (state.selectedId) openReportDialog(getSpot(state.selectedId));
        }
      });
    }

    if (hitList) {
      hitList.addEventListener("click", function (event) {
        var clearEl = event.target.closest ? event.target.closest("[data-clear-search]") : null;
        if (clearEl) {
          clearSearch();
          return;
        }
        var item = event.target.closest ? event.target.closest(".hit-item") : null;
        if (!item) return;
        var id = item.getAttribute("data-id");
        if (id) selectSpot(id, { pan: "fly", fromList: true, scrollActive: false });
      });
    }

    if (searchInput) {
      searchInput.addEventListener("input", function () {
        state.query = searchInput.value;
        renderList({ scrollActive: false, resetScroll: true });
      });
      searchInput.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && searchInput.value) {
          event.preventDefault();
          clearSearch();
        }
      });
    }
    if (clearSearchBtn) clearSearchBtn.addEventListener("click", clearSearch);

    if (surpriseBtn) {
      surpriseBtn.addEventListener("click", function () {
        var rows = getFilteredRows();
        if (!rows.length) {
          showToast("Nothing to pick from yet \u2014 clear the search or try another word.");
          return;
        }
        var pool = rows.length > 1
          ? rows.filter(function (row) { return row.spot.id !== state.selectedId; })
          : rows;
        if (!pool.length) pool = rows;
        var pick = pool[Math.floor(Math.random() * pool.length)];
        surpriseBtn.classList.remove("is-spinning");
        void surpriseBtn.offsetWidth;
        surpriseBtn.classList.add("is-spinning");
        selectSpot(pick.spot.id, { pan: "fly", fromList: true, scrollActive: true });
        showToast("Feeling lucky? Try " + pick.spot.name + " in " + pick.spot.area + ".");
      });
      surpriseBtn.addEventListener("animationend", function () {
        surpriseBtn.classList.remove("is-spinning");
      });
    }

    Array.prototype.forEach.call(document.querySelectorAll(".js-open-mark"), function (btn) {
      btn.addEventListener("click", openDialog);
    });

    if (dialog) {
      if (closeDialogBtn) closeDialogBtn.addEventListener("click", closeDialog);
      if (cancelDialogBtn) cancelDialogBtn.addEventListener("click", closeDialog);
      dialog.addEventListener("click", function (event) {
        if (event.target === dialog) closeDialog();
      });
      dialog.addEventListener("close", function () {
        document.body.classList.remove("modal-open");
        resetDialogState();
      });
      dialog.addEventListener("cancel", function () {
        document.body.classList.remove("modal-open");
        resetDialogState();
      });
    }

    if (reportDialog) {
      if (closeReportDialogBtn) closeReportDialogBtn.addEventListener("click", closeReportDialog);
      if (cancelReportBtn) cancelReportBtn.addEventListener("click", closeReportDialog);
      reportDialog.addEventListener("click", function (event) {
        if (event.target === reportDialog) closeReportDialog();
      });
      reportDialog.addEventListener("close", function () {
        document.body.classList.remove("modal-open");
        resetReportState();
        reportStallId = null;
      });
      reportDialog.addEventListener("cancel", function () {
        document.body.classList.remove("modal-open");
        resetReportState();
        reportStallId = null;
      });
    }
    if (reportForm) {
      reportForm.addEventListener("submit", onSubmitReport);
      reportForm.addEventListener("change", function (event) {
        if (event.target && event.target.name === "reason") setReasonError("");
      });
    }
    if (reportDetails) {
      reportDetails.addEventListener("input", function () {
        if (fieldReportDetails && fieldReportDetails.classList.contains("has-error")) {
          setFieldError(fieldReportDetails, errReportDetails, reportDetails, "");
        }
      });
    }

    if (spotForm) spotForm.addEventListener("submit", onSubmit);
    if (pickerLocateBtn) pickerLocateBtn.addEventListener("click", onPickerLocate);

    [
      [spotName, fieldName, errName],
      [spotArea, fieldArea, errArea],
      [spotNote, fieldNote, errNote],
      [spotAddedBy, fieldAddedBy, errAddedBy]
    ].forEach(function (trio) {
      var input = trio[0];
      var field = trio[1];
      var errEl = trio[2];
      if (!input) return;
      input.addEventListener("input", function () {
        if (field.classList.contains("has-error")) {
          setFieldError(field, errEl, input, "");
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     Init
     ------------------------------------------------------------------------ */
  function init() {
    state.community = loadCommunitySpots();
    populateLandmarks();
    startTicker();
    initMap();
    updateHeroStats();
    renderMeta();
    updateNearest();
    renderResult();
    renderList({ scrollActive: false });
    bindEvents();
    updatePinCopy();
    var openedFromLink = /[?&](stall|pin)=/.test(window.location.search);
    importSharedStallFromUrl();
    loadSharedPins({ noLocalNotice: openedFromLink }).then(function () {
      importSharedPinFromUrl();
    });
  }

  init();
})();
