/**
 * app.js
 * Renders the "All work" triage dashboard using real data from data/,
 * enriched by js/data-service.js and filtered/grouped by js/filters.js.
 */

import { loadWorkspaceData, getDatasetItems } from "./js/data-service.js";
import {
  DEFAULT_FILTERS,
  hasActiveFilters,
  filterItems,
  groupItems,
  computeSummary,
} from "./js/filters.js";

const STATUS_LABELS = {
  todo: "To do",
  in_progress: "In progress",
  client_review: "Client review",
  blocked: "Blocked",
  done: "Done",
};

const GROUP_CONFIG = [
  {
    key: "action_now",
    title: "Needs Action Now",
    desc: "Overdue or blocked — unblock these first",
    danger: true,
    defaultOpen: true,
  },
  {
    key: "due_today",
    title: "Due Today",
    desc: "Must ship or update before end of day",
    danger: false,
    defaultOpen: true,
  },
  {
    key: "waiting_client",
    title: "Waiting on Client",
    desc: "With client for review or feedback",
    danger: false,
    defaultOpen: true,
  },
  {
    key: "upcoming",
    title: "Coming Up",
    desc: "Active work scheduled for later dates",
    danger: false,
    defaultOpen: true,
  },
  {
    key: "done",
    title: "Completed",
    desc: "Collapsed by default to reduce noise",
    danger: false,
    defaultOpen: false,
  },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SECTION_PAGE_SIZE = 15;

const state = {
  rawData: null,
  mode: "normal", // "normal" | "empty" | "overloaded"
  filters: { ...DEFAULT_FILTERS },
  openGroups: Object.fromEntries(GROUP_CONFIG.map((g) => [g.key, g.defaultOpen])),
  expandedGroups: {}, // groups where user clicked "Show all"
  selectedItemId: null,
  currentItemsById: new Map(),
};

function formatDue(iso) {
  const [, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function formatDueDelta(item) {
  const { isDone, isOverdue, isDueToday, daysOverdue, daysFromToday } = item.derived;
  if (isDone) return "Completed";
  if (isOverdue) return `${daysOverdue}d late`;
  if (isDueToday) return "Today";
  if (daysFromToday === 1) return "Tomorrow";
  return `In ${daysFromToday}d`;
}

/* ==========================================================================
   Theme Management
   ========================================================================== */
function getCurrentTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem("workspace-theme", theme);
  } catch {
    // Ignore storage errors (e.g. restricted private browsing).
  }
  const nextLabel = theme === "dark" ? "Light mode" : "Dark mode";
  document.querySelectorAll(".theme-label").forEach((el) => {
    el.textContent = nextLabel;
  });
  const mobileToggle = document.getElementById("theme-toggle-mobile");
  if (mobileToggle) {
    mobileToggle.setAttribute("aria-label", `Switch to ${nextLabel.toLowerCase()}`);
  }
}

function toggleTheme() {
  applyTheme(getCurrentTheme() === "dark" ? "light" : "dark");
}

/* ==========================================================================
   Mobile Sidebar Drawer
   ========================================================================== */
function setMobileSidebarOpen(isOpen) {
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("mobile-backdrop");
  const toggleBtn = document.getElementById("open-sidebar");
  sidebar.classList.toggle("is-open", isOpen);
  backdrop.hidden = !isOpen;
  toggleBtn.setAttribute("aria-expanded", String(isOpen));
}

/* ==========================================================================
   Detail Drawer
   ========================================================================== */
function openDetailDrawer(itemId) {
  const item = state.currentItemsById.get(itemId);
  if (!item) return;

  state.selectedItemId = itemId;
  const { blocker, ownerDetails, attentionScore, attentionReasons, isOverdue, dataOrigin } = item.derived;

  document.getElementById("drawer-id").textContent = item.id;
  const originBadge = document.getElementById("drawer-origin-badge");
  originBadge.hidden = false;
  originBadge.textContent = dataOrigin === "synthetic_overload" ? "Synthetic 5x" : "Original data";

  const blockerPanel = blocker
    ? `
      <div class="drawer-panel ${item.status === "blocked" ? "is-danger" : "is-warn"}">
        <p class="drawer-panel-label">Who or what is blocking this</p>
        <p><strong>Waiting on ${escapeHtml(blocker.waitingOn)}.</strong> ${escapeHtml(blocker.reason)}</p>
        <p class="meta-note">
          Source: ${blocker.source === "supplementary" ? "Supplementary demo note (data/blocker-notes.json)" : "Derived from job status in data/work-items.json"}
          ${blocker.blockedSince ? ` · Blocked since ${formatDue(blocker.blockedSince)}` : ""}
        </p>
      </div>`
    : "";

  const ownersHtml = ownerDetails.map((p) => `
    <div class="owner-item">
      <span class="avatar" aria-hidden="true">${escapeHtml(p.initials)}</span>
      <div>
        <span class="owner-item-name">${escapeHtml(p.name)}</span>
        <span class="owner-item-role">${escapeHtml(p.role)} · ${escapeHtml(p.initials)}</span>
      </div>
    </div>`).join("");

  document.getElementById("drawer-body").innerHTML = `
    <div>
      <h2 class="drawer-title" id="drawer-title">${escapeHtml(item.title)}</h2>
      <div class="drawer-badges" style="margin-top: 10px;">
        <span class="status-badge ${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status])}</span>
        <span class="priority-dot ${escapeHtml(item.priority)}">${escapeHtml(item.priority)} priority</span>
      </div>
    </div>

    ${blockerPanel}

    <div class="drawer-panel">
      <p class="drawer-panel-label">Job details</p>
      <dl class="detail-grid">
        <div><dt>Client</dt><dd>${escapeHtml(item.client)}</dd></div>
        <div><dt>Brand</dt><dd>${escapeHtml(item.brand)}</dd></div>
        <div><dt>Type</dt><dd>${escapeHtml(item.type)}</dd></div>
        <div><dt>Due date</dt><dd class="${isOverdue ? "is-overdue" : ""}">${formatDue(item.due)} (${escapeHtml(formatDueDelta(item))})</dd></div>
      </dl>
    </div>

    <div class="drawer-panel">
      <p class="drawer-panel-label">Owners</p>
      <div class="owner-list">${ownersHtml}</div>
    </div>

    <div class="drawer-panel">
      <p class="drawer-panel-label">Attention score</p>
      <p><strong>${attentionScore}</strong> · ${escapeHtml(attentionReasons.join(" · "))}</p>
      <p class="meta-note">Computed transparently from blocked status, overdue days, due today, client review, and priority.</p>
    </div>
  `;

  document.getElementById("drawer-backdrop").hidden = false;
  document.getElementById("detail-drawer").hidden = false;
  document.getElementById("drawer-close").focus();
}

function closeDetailDrawer() {
  state.selectedItemId = null;
  document.getElementById("drawer-backdrop").hidden = true;
  document.getElementById("detail-drawer").hidden = true;
}

/* ==========================================================================
   Render Helpers
   ========================================================================== */
function renderSpotlight(summary) {
  const el = document.getElementById("spotlight-section");
  const top = summary.topItem;

  if (!top) {
    el.innerHTML = "";
    return;
  }

  const { blocker, ownerDetails, attentionReasons, isOverdue } = top.derived;
  const ownerSummary = ownerDetails.map((p) => p.name).join(", ");
  const isUrgent = isOverdue || top.status === "blocked" || top.priority === "urgent";

  const blockerLine = blocker
    ? `
      <div class="spotlight-blocker">
        <strong>Waiting on ${escapeHtml(blocker.waitingOn)}:</strong>
        ${escapeHtml(blocker.reason)}
      </div>`
    : "";

  el.innerHTML = `
    <article class="spotlight-card ${isUrgent ? "" : "is-calm"}">
      <div>
        <div class="spotlight-eyebrow">
          <span class="start-tag">${isUrgent ? "Start here first" : "Next up"}</span>
          <span class="spotlight-id">${escapeHtml(top.id)}</span>
          <span class="priority-dot ${escapeHtml(top.priority)}">${escapeHtml(top.priority)}</span>
        </div>
        <h2 class="spotlight-title">${escapeHtml(top.title)}</h2>
        <div class="spotlight-meta">
          <span><strong>Client:</strong> ${escapeHtml(top.client)} (${escapeHtml(top.brand)})</span>
          <span><strong>Owners:</strong> ${escapeHtml(ownerSummary)}</span>
          <span><strong>Due:</strong> ${formatDue(top.due)} (${escapeHtml(formatDueDelta(top))})</span>
          <span><strong>Why #1:</strong> ${escapeHtml(attentionReasons.join(" · "))}</span>
        </div>
        ${blockerLine}
      </div>
      <button type="button" class="spotlight-cta" data-open-item="${escapeHtml(top.id)}">
        Inspect job →
      </button>
    </article>
  `;
}

function renderKpiStrip(summary) {
  const cards = [
    { key: "late", label: "Late now", value: summary.late, hint: "Past due date, not done", tone: summary.late > 0 ? "is-danger" : "" },
    { key: "blocked", label: "Blocked", value: summary.blocked, hint: "Stopped waiting on someone", tone: summary.blocked > 0 ? "is-danger" : "" },
    { key: "client_review", label: "Client review", value: summary.waitingClient, hint: "Waiting on client feedback", tone: summary.waitingClient > 0 ? "is-warn" : "" },
    { key: "due_today", label: "Due today", value: summary.dueToday, hint: `Target: ${formatDue(state.rawData.today)}`, tone: "" },
  ];

  document.getElementById("kpi-strip").innerHTML = cards.map((card) => {
    const active = state.filters.quickView === card.key;
    return `
      <button
        type="button"
        class="kpi-card ${card.tone} ${active ? "is-active" : ""}"
        data-kpi="${card.key}"
        aria-pressed="${active}"
      >
        <span class="kpi-label">${card.label}</span>
        <span class="kpi-value">${card.value}</span>
        <span class="kpi-hint">${active ? "Filtered — click to clear" : card.hint}</span>
      </button>`;
  }).join("");
}

function renderRow(item) {
  const { isDone, isOverdue, isDueToday, blocker, ownerDetails, dataOrigin } = item.derived;
  const rowClasses = [
    "work-row",
    isOverdue ? "is-overdue" : "",
    item.status === "blocked" ? "is-blocked" : "",
    isDone ? "is-done" : "",
  ].filter(Boolean).join(" ");

  const blockerPill = blocker
    ? `<span class="blocker-pill ${item.status === "client_review" ? "is-client" : ""}">
         Waiting on ${escapeHtml(blocker.waitingOn)}
         <span class="blocker-source">(${blocker.source === "supplementary" ? "note" : "status"})</span>
       </span>`
    : "";

  const syntheticTag = dataOrigin === "synthetic_overload"
    ? `<span class="synthetic-tag">[5x]</span>`
    : "";

  const avatars = ownerDetails.map((p) => (
    `<span class="avatar" title="${escapeHtml(`${p.name} — ${p.role}`)}">${escapeHtml(p.initials)}</span>`
  )).join("");

  return `
    <button type="button" class="${rowClasses}" data-open-item="${escapeHtml(item.id)}">
      <div class="row-primary">
        <div class="row-title-line">
          <span class="row-id">${escapeHtml(item.id)}</span>
          ${syntheticTag}
          <span class="row-title">${escapeHtml(item.title)}</span>
        </div>
        <div class="row-subline">
          <span class="priority-dot ${escapeHtml(item.priority)}">${escapeHtml(item.priority)}</span>
          ${blockerPill}
        </div>
      </div>

      <div class="row-client">
        ${escapeHtml(item.client)}
        <span class="row-brand">${escapeHtml(item.brand)}</span>
      </div>

      <div class="row-owners" aria-label="Owners">${avatars}</div>

      <span class="status-badge ${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status])}</span>

      <div class="row-due ${isOverdue ? "is-overdue" : isDueToday ? "is-today" : ""}">
        ${formatDue(item.due)}
        <span class="row-due-delta">${escapeHtml(formatDueDelta(item))}</span>
      </div>
    </button>
  `;
}

function renderGroups(grouped, filtersActive) {
  const container = document.getElementById("groups-container");

  const html = GROUP_CONFIG.map((cfg) => {
    const items = grouped[cfg.key] || [];
    if (items.length === 0) return "";

    // When user actively searches or filters, auto-open matching groups including Completed.
    const isOpen = filtersActive ? true : Boolean(state.openGroups[cfg.key]);
    const isExpanded = Boolean(state.expandedGroups[cfg.key]);
    const visibleItems = isExpanded ? items : items.slice(0, SECTION_PAGE_SIZE);
    const remaining = items.length - visibleItems.length;

    const showMoreHtml = remaining > 0
      ? `<div class="show-more-wrap">
           <button type="button" class="show-more-btn" data-expand-group="${cfg.key}">
             Show all ${items.length} jobs (+${remaining} more)
           </button>
         </div>`
      : "";

    return `
      <section class="work-group ${cfg.danger ? "is-danger" : ""} ${isOpen ? "is-open" : ""}" data-group="${cfg.key}">
        <button
          type="button"
          class="group-header"
          data-toggle-group="${cfg.key}"
          aria-expanded="${isOpen}"
        >
          <span class="group-header-left">
            <span class="group-chevron" aria-hidden="true">▸</span>
            <h2 class="group-title">${cfg.title}</h2>
            <span class="group-desc">${cfg.desc}</span>
          </span>
          <span class="group-count">${items.length}</span>
        </button>
        <div class="group-body">
          ${visibleItems.map(renderRow).join("")}
          ${showMoreHtml}
        </div>
      </section>
    `;
  }).join("");

  container.innerHTML = html;
}

function renderClientNav(clients, allItems) {
  const countByClient = {};
  for (const item of allItems) {
    countByClient[item.client] = (countByClient[item.client] || 0) + 1;
  }

  document.getElementById("client-links").innerHTML = clients.map((client) => {
    const active = state.filters.client === client.name ? "is-active" : "";
    const count = countByClient[client.name] || 0;
    return `
      <a class="nav-link ${active}" href="#" data-client="${escapeHtml(client.name)}">
        <span>${escapeHtml(client.name)}</span>
        <span class="nav-count">${count}</span>
      </a>`;
  }).join("");
}

function populateOwnerFilter(people) {
  const select = document.getElementById("filter-owner");
  select.innerHTML = `<option value="all">All owners</option>` + people
    .map((p) => `<option value="${escapeHtml(p.initials)}">${escapeHtml(p.name)} (${escapeHtml(p.initials)})</option>`)
    .join("");
}

function clearAllFilters() {
  state.filters = { ...DEFAULT_FILTERS };
  document.getElementById("filter-search").value = "";
  document.getElementById("filter-status").value = "all";
  document.getElementById("filter-priority").value = "all";
  document.getElementById("filter-owner").value = "all";
  render();
}

function render() {
  const allItems = getDatasetItems(state.mode, state.rawData);
  state.currentItemsById = new Map(allItems.map((item) => [item.id, item]));

  const summary = computeSummary(allItems);
  const filtered = filterItems(allItems, state.filters);
  const grouped = groupItems(filtered);
  const filtersActive = hasActiveFilters(state.filters);

  // Header & banner
  const modeLabel = state.mode === "normal"
    ? `${allItems.length} jobs across ${state.rawData.clients.length} clients`
    : state.mode === "empty"
      ? "0 jobs in workspace"
      : `${allItems.length} jobs (5× stress test)`;
  const todayYear = state.rawData.today.split("-")[0];
  document.getElementById("subtitle").textContent = `${modeLabel} · Today is ${formatDue(state.rawData.today)}, ${todayYear} (sample data date)`;
  document.getElementById("overload-banner").hidden = state.mode !== "overloaded";

  // Sidebar live counts
  document.getElementById("nav-count-all").textContent = summary.total;
  document.getElementById("nav-count-late").textContent = summary.late;
  document.getElementById("nav-count-blocked").textContent = summary.blocked;
  document.getElementById("nav-count-client").textContent = summary.waitingClient;
  document.getElementById("nav-count-today").textContent = summary.dueToday;

  // Spotlight & KPI strip
  renderSpotlight(summary);
  renderKpiStrip(summary);

  // Meta line
  const resultsMeta = document.getElementById("results-meta");
  if (allItems.length === 0) {
    resultsMeta.textContent = "";
  } else if (filtersActive) {
    resultsMeta.textContent = `Showing ${filtered.length} of ${allItems.length} jobs matching your active filters.`;
  } else {
    resultsMeta.textContent = `Showing ${summary.active} active jobs grouped by urgency · ${summary.done} completed collapsed below. Click any job for full details.`;
  }

  // Main groups vs Empty states
  const groupsEl = document.getElementById("groups-container");
  const emptyEl = document.getElementById("empty-state");

  if (allItems.length === 0) {
    groupsEl.innerHTML = "";
    emptyEl.hidden = false;
    emptyEl.innerHTML = `
      <h2>All clear — nothing on the board</h2>
      <p>There are currently 0 jobs in this workspace state. Switch back to the Normal dataset to inspect the 50 studio jobs.</p>
      <button type="button" class="empty-action-btn" data-mode="normal">Load Normal (50 jobs)</button>
    `;
  } else if (filtered.length === 0) {
    groupsEl.innerHTML = "";
    emptyEl.hidden = false;
    emptyEl.innerHTML = `
      <h2>No jobs match these filters</h2>
      <p>Try broadening your search or clearing the active filters to see all ${allItems.length} jobs again.</p>
      <button type="button" class="empty-action-btn" id="empty-clear-btn">Clear all filters</button>
    `;
  } else {
    emptyEl.hidden = true;
    renderGroups(grouped, filtersActive);
  }

  // Active nav & mode buttons
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    const isActive = btn.dataset.mode === state.mode;
    btn.classList.toggle("is-active", isActive);
    if (btn.hasAttribute("aria-pressed")) {
      btn.setAttribute("aria-pressed", String(isActive));
    }
  });
  document.querySelectorAll("[data-nav-view]").forEach((link) => {
    const isActive = state.filters.client === "all" && state.filters.quickView === link.dataset.navView;
    link.classList.toggle("is-active", isActive);
  });
  renderClientNav(state.rawData.clients, allItems);
  document.getElementById("clear-filters").disabled = !filtersActive;
}

/* ==========================================================================
   Event Wiring
   ========================================================================== */
function bindEvents() {
  // Delegated clicks for dynamically rendered elements
  document.body.addEventListener("click", (event) => {
    const modeBtn = event.target.closest("[data-mode]");
    if (modeBtn) {
      state.mode = modeBtn.dataset.mode;
      state.expandedGroups = {};
      closeDetailDrawer();
      setMobileSidebarOpen(false);
      render();
      return;
    }

    const kpiBtn = event.target.closest("[data-kpi]");
    if (kpiBtn) {
      const key = kpiBtn.dataset.kpi;
      state.filters.quickView = state.filters.quickView === key ? "all" : key;
      render();
      return;
    }

    const openItemBtn = event.target.closest("[data-open-item]");
    if (openItemBtn) {
      openDetailDrawer(openItemBtn.dataset.openItem);
      return;
    }

    const toggleGroupBtn = event.target.closest("[data-toggle-group]");
    if (toggleGroupBtn) {
      const key = toggleGroupBtn.dataset.toggleGroup;
      state.openGroups[key] = !state.openGroups[key];
      const section = toggleGroupBtn.closest(".work-group");
      section.classList.toggle("is-open", state.openGroups[key]);
      toggleGroupBtn.setAttribute("aria-expanded", String(state.openGroups[key]));
      return;
    }

    const expandGroupBtn = event.target.closest("[data-expand-group]");
    if (expandGroupBtn) {
      state.expandedGroups[expandGroupBtn.dataset.expandGroup] = true;
      render();
      return;
    }

    if (event.target.closest("#empty-clear-btn")) {
      clearAllFilters();
    }
  });

  // Production quick views
  document.querySelectorAll("[data-nav-view]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      state.filters.quickView = link.dataset.navView;
      state.filters.client = "all";
      setMobileSidebarOpen(false);
      render();
    });
  });

  // Client sidebar links
  document.getElementById("client-links").addEventListener("click", (event) => {
    const link = event.target.closest("[data-client]");
    if (!link) return;
    event.preventDefault();
    const selected = link.dataset.client;
    state.filters.client = state.filters.client === selected ? "all" : selected;
    state.filters.quickView = "all";
    setMobileSidebarOpen(false);
    render();
  });

  // Filter controls
  document.getElementById("filter-search").addEventListener("input", (event) => {
    state.filters.search = event.target.value;
    render();
  });
  document.getElementById("filter-status").addEventListener("change", (event) => {
    state.filters.status = event.target.value;
    render();
  });
  document.getElementById("filter-priority").addEventListener("change", (event) => {
    state.filters.priority = event.target.value;
    render();
  });
  document.getElementById("filter-owner").addEventListener("change", (event) => {
    state.filters.owner = event.target.value;
    render();
  });
  document.getElementById("clear-filters").addEventListener("click", clearAllFilters);

  // Theme toggles
  ["theme-toggle-desktop", "theme-toggle-sidebar", "theme-toggle-mobile"].forEach((id) => {
    document.getElementById(id).addEventListener("click", toggleTheme);
  });

  // Detail drawer close
  document.getElementById("drawer-close").addEventListener("click", closeDetailDrawer);
  document.getElementById("drawer-backdrop").addEventListener("click", closeDetailDrawer);

  // Mobile sidebar controls
  document.getElementById("open-sidebar").addEventListener("click", () => setMobileSidebarOpen(true));
  document.getElementById("close-sidebar").addEventListener("click", () => setMobileSidebarOpen(false));
  document.getElementById("mobile-backdrop").addEventListener("click", () => setMobileSidebarOpen(false));

  // Escape closes drawers
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (state.selectedItemId) closeDetailDrawer();
      setMobileSidebarOpen(false);
    }
  });
}

async function main() {
  applyTheme(getCurrentTheme());
  try {
    state.rawData = await loadWorkspaceData();
    populateOwnerFilter(state.rawData.people);
    bindEvents();
    render();
  } catch (error) {
    document.getElementById("subtitle").textContent = "Could not load workspace data.";
    document.getElementById("empty-state").hidden = false;
    document.getElementById("empty-state").innerHTML = `<h2>Data failed to load</h2><p>${escapeHtml(error.message)}</p>`;
    console.error(error);
  }
}

main();
