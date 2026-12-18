/**
 * app.js
 * Stage 1 entry point: connects the state store, data-service, and pure filter
 * functions to the page. Keeps the rendering simple so we can verify data,
 * states (Normal / Empty / Overloaded), and filters before Stage 2 redesign.
 */

import { loadWorkspaceData, getDatasetItems } from "./js/data-service.js";
import {
  DEFAULT_FILTERS,
  hasActiveFilters,
  filterItems,
  sortByAttention,
  computeSummary,
} from "./js/filters.js";

const STATUS_LABELS = {
  todo: "To do",
  in_progress: "In progress",
  client_review: "Client review",
  blocked: "Blocked",
  done: "Done",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const state = {
  rawData: null,
  mode: "normal", // "normal" | "empty" | "overloaded"
  filters: { ...DEFAULT_FILTERS },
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

function renderBlockerHint(item) {
  const blocker = item.derived.blocker;
  if (!blocker) return "";

  const isClient = blocker.kind === "client" && item.status === "client_review";
  const sourceLabel = blocker.source === "supplementary" ? "note" : "from status";
  return `<span class="blocker-note ${isClient ? "is-client" : ""}">Waiting on: ${escapeHtml(blocker.waitingOn)} (${sourceLabel})</span>`;
}

function renderRow(item) {
  const { isDone, isOverdue, daysOverdue, ownerDetails, dataOrigin } = item.derived;
  const ownerNames = ownerDetails.map((p) => `${p.name} (${p.role})`).join(", ");
  const dueText = isOverdue ? `${formatDue(item.due)} (${daysOverdue}d late)` : formatDue(item.due);
  const syntheticTag = dataOrigin === "synthetic_overload"
    ? `<span class="synthetic-tag">[5x]</span>`
    : "";

  return `
    <tr class="${isDone ? "is-done" : ""}">
      <td class="id">${escapeHtml(item.id)}${syntheticTag}</td>
      <td class="title">${escapeHtml(item.title)}${renderBlockerHint(item)}</td>
      <td class="client">${escapeHtml(item.client)}</td>
      <td class="brand-cell">${escapeHtml(item.brand)}</td>
      <td class="type">${escapeHtml(item.type)}</td>
      <td><span class="status ${item.status === "todo" ? "todo" : isDone ? "done" : ""}">${STATUS_LABELS[item.status]}</span></td>
      <td><span class="priority ${item.priority}">${escapeHtml(item.priority)}</span></td>
      <td class="owners" title="${escapeHtml(ownerNames)}">${item.owners.map(escapeHtml).join(" · ")}</td>
      <td class="due ${isOverdue ? "is-overdue" : ""}">${dueText}</td>
    </tr>`;
}

function populateOwnerFilter(people) {
  const select = document.getElementById("filter-owner");
  select.innerHTML = `<option value="all">All owners</option>` + people
    .map((p) => `<option value="${escapeHtml(p.initials)}">${escapeHtml(p.name)} (${escapeHtml(p.initials)})</option>`)
    .join("");
}

function renderClientNav(clients) {
  const container = document.getElementById("client-links");
  container.innerHTML = clients
    .map((client) => {
      const active = state.filters.client === client.name ? "is-active" : "";
      return `<a class="nav-link ${active}" href="#" data-client="${escapeHtml(client.name)}">${escapeHtml(client.name)}</a>`;
    })
    .join("");
}

function render() {
  const allItems = getDatasetItems(state.mode, state.rawData);
  const summary = computeSummary(allItems);
  const filtered = sortByAttention(filterItems(allItems, state.filters));
  const filtersActive = hasActiveFilters(state.filters);

  // Subtitle
  const modeLabel = state.mode === "normal"
    ? "Normal"
    : state.mode === "empty"
      ? "Empty"
      : "Overloaded (5x)";
  document.getElementById("subtitle").textContent =
    `${modeLabel} · Showing ${filtered.length} of ${allItems.length} jobs · Today: ${state.rawData.today}`;

  // Summary strip
  const topText = summary.topItem
    ? `First up: ${escapeHtml(summary.topItem.id)} (${escapeHtml(summary.topItem.title)})`
    : "First up: Nothing pending";
  document.getElementById("summary-bar").innerHTML = `
    <span><strong>Late:</strong> ${summary.late}</span>
    <span><strong>Blocked:</strong> ${summary.blocked}</span>
    <span><strong>Client review:</strong> ${summary.waitingClient}</span>
    <span><strong>Due today:</strong> ${summary.dueToday}</span>
    <span><strong>Done:</strong> ${summary.done}</span>
    <span><strong>${topText}</strong></span>
  `;

  // Table & Empty state
  const tableEl = document.querySelector(".work-table");
  const rowsEl = document.getElementById("rows");
  const emptyEl = document.getElementById("empty-state");

  if (allItems.length === 0) {
    tableEl.hidden = true;
    emptyEl.hidden = false;
    emptyEl.innerHTML = "<strong>No jobs in workspace.</strong> Switch to Normal (50) or Overloaded (250) to inspect real data.";
  } else if (filtered.length === 0) {
    tableEl.hidden = true;
    emptyEl.hidden = false;
    emptyEl.innerHTML = "<strong>No jobs match your current filters.</strong> Try clearing filters or changing your search.";
  } else {
    tableEl.hidden = false;
    emptyEl.hidden = true;
    rowsEl.innerHTML = filtered.map(renderRow).join("");
  }

  // Update active button states
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.mode === state.mode);
  });
  document.querySelectorAll("[data-nav-view]").forEach((link) => {
    const view = link.dataset.navView;
    const isActive = state.filters.client === "all" && state.filters.quickView === view;
    link.classList.toggle("is-active", isActive);
  });
  renderClientNav(state.rawData.clients);
  document.getElementById("clear-filters").disabled = !filtersActive;
}

function bindEvents() {
  // Dataset mode switcher
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.mode = btn.dataset.mode;
      render();
    });
  });

  // Production quick views
  document.querySelectorAll("[data-nav-view]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      state.filters.quickView = link.dataset.navView;
      state.filters.client = "all";
      render();
    });
  });

  // Client sidebar links (event delegation)
  document.getElementById("client-links").addEventListener("click", (event) => {
    const link = event.target.closest("[data-client]");
    if (!link) return;
    event.preventDefault();
    const selected = link.dataset.client;
    state.filters.client = state.filters.client === selected ? "all" : selected;
    render();
  });

  // Search & dropdowns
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

  // Clear filters
  document.getElementById("clear-filters").addEventListener("click", () => {
    state.filters = { ...DEFAULT_FILTERS };
    document.getElementById("filter-search").value = "";
    document.getElementById("filter-status").value = "all";
    document.getElementById("filter-priority").value = "all";
    document.getElementById("filter-owner").value = "all";
    render();
  });
}

async function main() {
  try {
    state.rawData = await loadWorkspaceData();
    populateOwnerFilter(state.rawData.people);
    bindEvents();
    render();
  } catch (error) {
    document.getElementById("subtitle").textContent = "Could not load workspace data.";
    document.getElementById("summary-bar").textContent = error.message;
    console.error(error);
  }
}

main();
