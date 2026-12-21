/*
 * galaxy-base.js - tiny vanilla helper for static Galaxy prototypes. No dependencies, no network, works from file://.
 * Behaviours are opt-in via data-attributes (see references/component-catalog.md). Demo only: nothing is sent anywhere.
 *
 *   data-g-open="#id" / data-g-close   modal + drawer (focus trap, Esc, restore focus, optional data-mask-closable="false")
 *   .g-tabs [role=tab][aria-controls]  tabs with arrow keys
 *   data-g-dropdown (on trigger)       dropdown menu sibling .g-dropdown__menu
 *   table[data-g-select]               row selection: [data-g-select-all], [data-g-select-row], [data-g-selected-count], [data-g-needs-selection]
 *   form[data-g-validate]              required-field demo validation (local only)
 *   form[data-g-filter-form][data-g-table="#id"]  client-side filter of rows by data-<name>; [data-g-count], [data-g-empty]
 *   tr[data-g-row-open="#drawer"]      open drawer and fill [data-g-fill="key"] from the row's data-key
 *                                      (a button with data-g-row-trigger inside the row does the same for keyboard/AT users)
 *   data-g-toggle="#id"                show/hide panel (filter panel); remembers state when data-g-remember="key"
 *   data-g-sider-toggle                collapse/expand the sider (.g-shell)
 *   .g-collapse__header[aria-controls] collapsible section
 *   [data-g-states] + input[data-g-state-set="name"]  in-page state switcher showing [data-g-state-panel="name"]
 *   data-g-toast="message" [data-g-toast-type]       toast button;  Galaxy.toast(msg, type)
 */
(function () {
  "use strict";
  var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  var stack = [];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function visible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }

  function getStore(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function setStore(key, v) { try { window.localStorage.setItem(key, v); } catch (e) { /* storage blocked: ignore */ } }

  /* ---- overlays ---- */
  function openOverlay(overlay, opener) {
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    var dialog = $('[role="dialog"]', overlay);
    stack.push({ overlay: overlay, opener: opener || document.activeElement });
    var target = $("[autofocus]", overlay) || $$(FOCUSABLE, dialog).filter(visible)[0] || dialog;
    if (dialog && !dialog.hasAttribute("tabindex")) dialog.setAttribute("tabindex", "-1");
    target.focus();
  }
  function closeOverlay(overlay) {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    var i = stack.map(function (s) { return s.overlay; }).indexOf(overlay);
    var entry = i > -1 ? stack.splice(i, 1)[0] : null;
    if (!stack.length) document.body.style.overflow = "";
    if (entry && entry.opener && document.contains(entry.opener)) entry.opener.focus();
  }

  document.addEventListener("click", function (e) {
    var opener = e.target.closest("[data-g-open]");
    if (opener) {
      e.preventDefault();
      openOverlay($(opener.getAttribute("data-g-open")), opener);
      return;
    }
    var closer = e.target.closest("[data-g-close]");
    if (closer) { closeOverlay(closer.closest(".g-overlay")); return; }
    var mask = e.target.classList && e.target.classList.contains("g-overlay") ? e.target : null;
    if (mask && mask.getAttribute("data-mask-closable") !== "false") closeOverlay(mask);
  });

  document.addEventListener("keydown", function (e) {
    var top = stack[stack.length - 1];
    if (e.key === "Escape") {
      var openMenu = $$(".g-dropdown__menu").filter(function (m) { return !m.hidden; })[0];
      if (openMenu) { closeMenu(openMenu, true); return; }
      if (top) closeOverlay(top.overlay);
      return;
    }
    if (e.key === "Tab" && top) {
      var items = $$(FOCUSABLE, top.overlay).filter(visible);
      if (!items.length) { e.preventDefault(); return; }
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === $('[role="dialog"]', top.overlay))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  /* ---- toast ---- */
  function toast(message, type) {
    var region = $(".g-toasts");
    if (!region) {
      region = document.createElement("div");
      region.className = "g-toasts";
      region.setAttribute("role", "status");
      region.setAttribute("aria-live", "polite");
      document.body.appendChild(region);
    }
    var t = type || "info";
    var el = document.createElement("div");
    el.className = "g-toast g-toast--" + t;
    var icon = document.createElement("span");
    icon.className = "g-icon g-icon--" + (t === "success" ? "check" : t === "error" ? "warn" : "info");
    icon.setAttribute("aria-hidden", "true");
    var text = document.createElement("div");
    text.textContent = message;
    el.appendChild(icon);
    el.appendChild(text);
    region.appendChild(el);
    window.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4000);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-g-toast]");
    if (b) toast(b.getAttribute("data-g-toast"), b.getAttribute("data-g-toast-type") || "info");
  });

  /* ---- tabs ---- */
  function selectTab(tab) {
    var list = tab.closest('[role="tablist"]');
    $$('[role="tab"]', list).forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      var p = document.getElementById(t.getAttribute("aria-controls"));
      if (p) p.hidden = !on;
    });
  }
  document.addEventListener("click", function (e) {
    var tab = e.target.closest('.g-tabs [role="tab"]');
    if (tab) selectTab(tab);
  });
  document.addEventListener("keydown", function (e) {
    var tab = e.target.closest && e.target.closest('.g-tabs [role="tab"]');
    if (!tab) return;
    var tabs = $$('[role="tab"]', tab.closest('[role="tablist"]'));
    var i = tabs.indexOf(tab), n = null;
    if (e.key === "ArrowRight") n = tabs[(i + 1) % tabs.length];
    else if (e.key === "ArrowLeft") n = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (e.key === "Home") n = tabs[0];
    else if (e.key === "End") n = tabs[tabs.length - 1];
    if (n) { e.preventDefault(); n.focus(); selectTab(n); }
  });

  /* ---- dropdown ---- */
  function closeMenu(menu, restore) {
    menu.hidden = true;
    var trig = $("[data-g-dropdown]", menu.parentNode);
    if (trig) { trig.setAttribute("aria-expanded", "false"); if (restore) trig.focus(); }
  }
  document.addEventListener("click", function (e) {
    var trig = e.target.closest("[data-g-dropdown]");
    $$(".g-dropdown__menu").forEach(function (m) { if (!trig || m.parentNode !== trig.parentNode) { if (!m.hidden) closeMenu(m, false); } });
    if (!trig) return;
    var menu = $(".g-dropdown__menu", trig.parentNode);
    var open = menu.hidden;
    menu.hidden = !open;
    trig.setAttribute("aria-expanded", String(open));
    if (open) { var first = $(".g-menu-item:not([disabled])", menu); if (first && e.detail === 0) first.focus(); }
  });
  document.addEventListener("keydown", function (e) {
    var item = e.target.closest && e.target.closest(".g-dropdown__menu .g-menu-item");
    if (!item || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    var items = $$(".g-menu-item:not([disabled])", item.closest(".g-dropdown__menu"));
    var i = items.indexOf(item);
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
  });

  /* ---- row selection ---- */
  function syncSelection(table) {
    var rows = $$("[data-g-select-row]", table);
    var checked = rows.filter(function (r) { return r.checked; });
    rows.forEach(function (r) { r.closest("tr").classList.toggle("is-selected", r.checked); });
    var all = $("[data-g-select-all]", table);
    if (all) { all.checked = rows.length > 0 && checked.length === rows.length; all.indeterminate = checked.length > 0 && checked.length < rows.length; }
    $$("[data-g-selected-count]").forEach(function (c) { c.textContent = checked.length; });
    $$("[data-g-needs-selection]").forEach(function (b) { b.disabled = checked.length === 0; });
  }
  document.addEventListener("change", function (e) {
    var table = e.target.closest && e.target.closest("table[data-g-select]");
    if (!table) return;
    if (e.target.hasAttribute("data-g-select-all")) {
      $$("[data-g-select-row]", table).forEach(function (r) { if (visible(r)) r.checked = e.target.checked; });
    }
    syncSelection(table);
  });
  $$("table[data-g-select]").forEach(syncSelection);

  /* ---- collapse sections ---- */
  document.addEventListener("click", function (e) {
    var h = e.target.closest(".g-collapse__header");
    if (!h) return;
    var open = h.getAttribute("aria-expanded") !== "true";
    h.setAttribute("aria-expanded", String(open));
    var panel = document.getElementById(h.getAttribute("aria-controls"));
    if (panel) panel.hidden = !open;
  });

  /* ---- panel toggle (filter) and sider ---- */
  function setPanel(btn, panel, show) {
    panel.hidden = !show;
    btn.setAttribute("aria-expanded", String(show));
    var key = btn.getAttribute("data-g-remember");
    if (key) setStore(key, show ? "1" : "0");
  }
  $$("[data-g-toggle]").forEach(function (btn) {
    var panel = $(btn.getAttribute("data-g-toggle"));
    var key = btn.getAttribute("data-g-remember");
    if (panel && key && getStore(key) !== null) setPanel(btn, panel, getStore(key) === "1");
    else if (panel) btn.setAttribute("aria-expanded", String(!panel.hidden));
  });
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-g-toggle]");
    if (!btn) return;
    var panel = $(btn.getAttribute("data-g-toggle"));
    if (panel) setPanel(btn, panel, panel.hidden);
  });
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-g-sider-toggle]");
    if (!btn) return;
    var shell = btn.closest(".g-shell");
    var narrow = window.matchMedia("(max-width: 991px)").matches;
    var open = narrow ? shell.classList.toggle("is-expanded") : !shell.classList.toggle("is-collapsed");
    btn.setAttribute("aria-expanded", String(open));
  });

  /* ---- state switcher ---- */
  function applyState(root, name) {
    root.setAttribute("data-g-states", name);
    $$("[data-g-state-panel]", root).forEach(function (p) { p.hidden = p.getAttribute("data-g-state-panel") !== name; });
  }
  document.addEventListener("change", function (e) {
    var set = e.target.closest && e.target.closest("[data-g-state-set]");
    if (!set) return;
    var root = set.closest("[data-g-states]");
    if (root) applyState(root, set.getAttribute("data-g-state-set"));
  });

  /* ---- form validation (local demo) ---- */
  function fieldOf(ctrl) { return ctrl.closest(".g-field") || ctrl.parentNode; }
  function clearError(ctrl) {
    var f = fieldOf(ctrl);
    f.classList.remove("is-error");
    ctrl.removeAttribute("aria-invalid");
    var msg = f.querySelector(".g-field__error[data-auto]");
    if (msg) msg.parentNode.removeChild(msg);
    ctrl.removeAttribute("aria-describedby");
  }
  function setError(ctrl, text) {
    clearError(ctrl);
    var f = fieldOf(ctrl);
    f.classList.add("is-error");
    ctrl.setAttribute("aria-invalid", "true");
    var msg = document.createElement("div");
    msg.className = "g-field__error";
    msg.setAttribute("data-auto", "");
    msg.id = (ctrl.id || ctrl.name || "f") + "-err";
    msg.textContent = text;
    f.appendChild(msg);
    ctrl.setAttribute("aria-describedby", msg.id);
  }
  // custom messages replace the browser bubbles; required still drives validation
  $$("form[data-g-validate]").forEach(function (f) { f.noValidate = true; });
  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form.hasAttribute("data-g-validate")) return;
    e.preventDefault();
    var bad = [];
    $$("[required]", form).forEach(function (c) {
      var empty = (c.type === "checkbox" || c.type === "radio") ? !$$('[name="' + c.name + '"]', form).some(function (x) { return x.checked; }) : !String(c.value).trim();
      if (empty) { setError(c, c.getAttribute("data-error") || "[Required message from backend dictionary]"); bad.push(c); } else clearError(c);
    });
    if (bad.length) { bad[0].focus(); return; }
    var ov = form.closest(".g-overlay");
    toast(form.getAttribute("data-g-success") || "Validated locally. Nothing was submitted (prototype).", "success");
    if (ov && form.getAttribute("data-g-close-on-success") !== "false") closeOverlay(ov);
    form.dispatchEvent(new CustomEvent("g:valid", { bubbles: true }));
  });
  document.addEventListener("input", function (e) {
    if (e.target.matches && e.target.matches("[required][aria-invalid]")) clearError(e.target);
  });
  document.addEventListener("change", function (e) {
    if (e.target.matches && e.target.matches("[required][aria-invalid]")) clearError(e.target);
  });

  /* ---- client-side table filter (list-page demo) ---- */
  function runFilter(form) {
    var table = $(form.getAttribute("data-g-table"));
    if (!table) return;
    var vals = {};
    $$("[name]", form).forEach(function (c) { if (c.value && c.type !== "button" && c.type !== "submit") vals[c.name] = c.value.toLowerCase(); });
    var wrap = table.closest(".g-table-wrap");
    var loader = wrap && $(".g-table-loading", wrap);
    if (loader) loader.hidden = false;
    window.setTimeout(function () {
      var shown = 0;
      $$("tbody tr", table).forEach(function (tr) {
        var ok = Object.keys(vals).every(function (k) {
          var v = (tr.dataset[k] || "").toLowerCase();
          return form.elements[k] && form.elements[k].tagName === "SELECT" ? v === vals[k] : v.indexOf(vals[k]) > -1;
        });
        tr.hidden = !ok;
        if (ok) shown++;
      });
      $$("[data-g-count]").forEach(function (c) { c.textContent = shown; });
      var empty = $("[data-g-empty]");
      if (empty) empty.hidden = shown !== 0;
      if (loader) loader.hidden = true;
      var live = $("[data-g-live]");
      if (live) live.textContent = shown + " result" + (shown === 1 ? "" : "s");
    }, 350);
  }
  document.addEventListener("submit", function (e) {
    if (e.target.hasAttribute("data-g-filter-form")) { e.preventDefault(); runFilter(e.target); }
  });
  document.addEventListener("reset", function (e) {
    if (e.target.hasAttribute("data-g-filter-form")) window.setTimeout(function () { runFilter(e.target); }, 0);
  });

  /* ---- row -> drawer ---- */
  function openRow(tr) {
    var drawer = $(tr.getAttribute("data-g-row-open"));
    if (!drawer) return;
    $$("[data-g-fill]", drawer).forEach(function (el) { el.textContent = tr.dataset[el.getAttribute("data-g-fill")] || "-"; });
    openOverlay(drawer, tr);
  }
  document.addEventListener("click", function (e) {
    var trigger = e.target.closest("[data-g-row-trigger]");
    if (trigger) { openRow(trigger.closest("tr")); return; }
    if (e.target.closest("input,button,a,label,select")) return;
    var tr = e.target.closest("tr[data-g-row-open]");
    if (tr) openRow(tr);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || e.target.tagName !== "TR") return;
    if (e.target.hasAttribute("data-g-row-open")) { e.preventDefault(); openRow(e.target); }
  });

  window.Galaxy = { openOverlay: openOverlay, closeOverlay: closeOverlay, toast: toast };
})();
