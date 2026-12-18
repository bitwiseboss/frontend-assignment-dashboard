/**
 * filters.js
 * Pure, reusable functions for filtering, searching, sorting, grouping,
 * and summarizing enriched work items. Works identically for 0, 50, or 250 items.
 */

export const DEFAULT_FILTERS = {
  search: "",
  client: "all",
  status: "all",
  priority: "all",
  owner: "all",
  quickView: "all", // "all" | "late" | "blocked" | "client_review" | "due_today"
};

/**
 * Returns true if any filter is currently active.
 */
export function hasActiveFilters(filters) {
  return (
    filters.search.trim() !== "" ||
    filters.client !== "all" ||
    filters.status !== "all" ||
    filters.priority !== "all" ||
    filters.owner !== "all" ||
    filters.quickView !== "all"
  );
}

/**
 * Filters enriched work items using the active filter state.
 */
export function filterItems(items, filters) {
  const query = filters.search.trim().toLowerCase();

  return items.filter((item) => {
    if (filters.client !== "all" && item.client !== filters.client) {
      return false;
    }

    if (filters.status !== "all" && item.status !== filters.status) {
      return false;
    }

    if (filters.priority !== "all" && item.priority !== filters.priority) {
      return false;
    }

    if (filters.owner !== "all" && !item.owners.includes(filters.owner)) {
      return false;
    }

    if (filters.quickView === "late" && !item.derived.isOverdue) {
      return false;
    }
    if (filters.quickView === "blocked" && item.status !== "blocked") {
      return false;
    }
    if (filters.quickView === "client_review" && item.status !== "client_review") {
      return false;
    }
    if (filters.quickView === "due_today" && !item.derived.isDueToday) {
      return false;
    }

    if (query) {
      const ownerNames = item.derived.ownerDetails.map((p) => `${p.initials} ${p.name}`).join(" ");
      const blockerText = item.derived.blocker
        ? `${item.derived.blocker.waitingOn} ${item.derived.blocker.reason}`
        : "";
      const haystack = `${item.id} ${item.title} ${item.client} ${item.brand} ${item.type} ${ownerNames} ${blockerText}`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Sorts items so the most urgent, overdue, or blocked work always appears first.
 * Ties break by earliest due date, then ID.
 */
export function sortByAttention(items) {
  return [...items].sort((a, b) => {
    const scoreDiff = b.derived.attentionScore - a.derived.attentionScore;
    if (scoreDiff !== 0) return scoreDiff;

    const dueDiff = a.due.localeCompare(b.due);
    if (dueDiff !== 0) return dueDiff;

    return a.id.localeCompare(b.id);
  });
}

/**
 * Groups items into the 5 manager triage buckets, each sorted by attention score.
 */
export function groupItems(items) {
  const groups = {
    action_now: [],
    due_today: [],
    waiting_client: [],
    upcoming: [],
    done: [],
  };

  for (const item of sortByAttention(items)) {
    const key = item.derived.group;
    if (groups[key]) {
      groups[key].push(item);
    } else {
      groups.upcoming.push(item);
    }
  }

  return groups;
}

/**
 * Computes summary counts for the KPI strip and top-priority spotlight.
 * Calculated on the full current dataset (so KPI numbers remain accurate
 * even while viewing a filtered subset).
 */
export function computeSummary(items) {
  const activeItems = items.filter((i) => !i.derived.isDone);
  const late = activeItems.filter((i) => i.derived.isOverdue).length;
  const blocked = activeItems.filter((i) => i.status === "blocked").length;
  const waitingClient = activeItems.filter((i) => i.status === "client_review").length;
  const dueToday = activeItems.filter((i) => i.derived.isDueToday).length;
  const done = items.length - activeItems.length;

  const rankedActive = sortByAttention(activeItems);
  const topItem = rankedActive[0] || null;

  return {
    total: items.length,
    active: activeItems.length,
    late,
    blocked,
    waitingClient,
    dueToday,
    done,
    topItem,
  };
}
