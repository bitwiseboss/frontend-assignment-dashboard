/**
 * data-service.js
 * Loads the original workspace data without modifying it, attaches clearly
 * separated derived metadata (overdue status, attention score, owner names,
 * blocker info), and provides the 3 dataset modes: normal, empty, overloaded.
 */

const PRIORITY_POINTS = {
  urgent: 30,
  high: 15,
  normal: 5,
  low: 0,
};

/**
 * Computes whole-day difference between two YYYY-MM-DD strings (to - from).
 * Using UTC prevents Daylight Saving Time off-by-one bugs.
 */
export function daysBetween(fromIso, toIso) {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Shifts a YYYY-MM-DD date string by a given number of days.
 */
function shiftIsoDate(iso, deltaDays) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Resolves blocker metadata for an item.
 * - "supplementary": loaded from data/blocker-notes.json (separate from original data)
 * - "derived": inferred directly from item.status === "client_review"
 */
function resolveBlocker(item, blockerNotesMap) {
  if (item.status === "done") {
    return null;
  }

  const baseId = item.sourceId || item.id;
  const note = blockerNotesMap[baseId];

  if (item.status === "blocked") {
    if (note) {
      return {
        kind: note.kind,
        waitingOn: note.waitingOn,
        reason: note.reason,
        blockedSince: note.blockedSince || null,
        source: "supplementary",
      };
    }
    return {
      kind: "unspecified",
      waitingOn: "Blocker not recorded",
      reason: "Marked as blocked in source data with no detailed reason.",
      blockedSince: null,
      source: "derived",
    };
  }

  if (item.status === "client_review") {
    return {
      kind: "client",
      waitingOn: item.client,
      reason: `Waiting on ${item.client} to review and send feedback.`,
      blockedSince: null,
      source: "derived",
    };
  }

  return null;
}

/**
 * Calculates a transparent priority score so the dashboard can answer
 * "Which job needs my attention first?" consistently across all states.
 */
function calculateAttention(item, isOverdue, daysOverdue, isDueToday) {
  if (item.status === "done") {
    return { score: -1, reasons: ["Completed"] };
  }

  let score = 0;
  const reasons = [];

  if (item.status === "blocked") {
    score += 50;
    reasons.push("Blocked");
  }

  if (isOverdue) {
    score += 40 + daysOverdue * 5;
    reasons.push(`${daysOverdue}d overdue`);
  } else if (isDueToday) {
    score += 25;
    reasons.push("Due today");
  }

  if (item.status === "client_review") {
    score += 10;
    reasons.push("Waiting on client");
  }

  const priorityPts = PRIORITY_POINTS[item.priority] ?? 0;
  score += priorityPts;
  if (item.priority === "urgent" || item.priority === "high") {
    reasons.push(`${item.priority} priority`);
  }

  return { score, reasons };
}

/**
 * Assigns each item to one primary dashboard section.
 * Order matches a manager's 10 am triage order.
 */
function assignGroup(item, isOverdue, isDueToday) {
  if (item.status === "done") return "done";
  if (item.status === "blocked" || isOverdue) return "action_now";
  if (isDueToday) return "due_today";
  if (item.status === "client_review") return "waiting_client";
  return "upcoming";
}

/**
 * Enriches a single job without mutating the original object.
 * Original fields stay top-level; computed/supplementary fields live in `derived`.
 */
export function enrichWorkItem(item, { today, peopleByInitials, blockerNotesMap }) {
  const daysFromToday = daysBetween(today, item.due);
  const isDone = item.status === "done";
  const isOverdue = !isDone && daysFromToday < 0;
  const isDueToday = !isDone && daysFromToday === 0;
  const daysOverdue = isOverdue ? Math.abs(daysFromToday) : 0;

  const blocker = resolveBlocker(item, blockerNotesMap);
  const attention = calculateAttention(item, isOverdue, daysOverdue, isDueToday);
  const group = assignGroup(item, isOverdue, isDueToday);

  const ownerDetails = item.owners.map((initials) => {
    const person = peopleByInitials[initials];
    return person || { initials, name: initials, role: "Team member" };
  });

  return {
    ...item,
    derived: {
      isDone,
      isOverdue,
      isDueToday,
      daysFromToday,
      daysOverdue,
      blocker,
      attentionScore: attention.score,
      attentionReasons: attention.reasons,
      group,
      ownerDetails,
      dataOrigin: item.isSynthetic ? "synthetic_overload" : "original",
    },
  };
}

/**
 * Deterministically builds 250 items (5x the normal 50):
 * - First 50 are the untouched original items.
 * - Next 200 are labeled copies with shifted due dates/IDs so the
 *   overloaded state feels realistic and reproducible on every reload.
 */
export function buildOverloadedItems(originalItems) {
  const overloaded = [...originalItems];
  const dateShifts = [-3, -1, 1, 4];
  const statuses = ["todo", "in_progress", "client_review", "blocked", "done"];
  const priorities = ["normal", "high", "urgent", "low"];

  let nextNumber = 201;
  for (let wave = 1; wave <= 4; wave += 1) {
    for (let i = 0; i < originalItems.length; i += 1) {
      const base = originalItems[i];
      const shift = dateShifts[(wave + i) % dateShifts.length];
      // Deterministic status/priority variations so stress test stays varied
      const status = (i + wave) % 7 === 0 ? statuses[(i + wave) % statuses.length] : base.status;
      const priority = (i + wave) % 9 === 0 ? priorities[(i + wave) % priorities.length] : base.priority;

      overloaded.push({
        ...base,
        id: `WRD-${nextNumber}`,
        sourceId: base.id,
        status,
        priority,
        due: shiftIsoDate(base.due, shift),
        isSynthetic: true,
      });
      nextNumber += 1;
    }
  }

  return overloaded;
}

/**
 * Loads original JSON data plus optional supplementary blocker notes.
 */
export async function loadWorkspaceData() {
  const [workRes, directoryRes, notesRes] = await Promise.all([
    fetch("data/work-items.json"),
    fetch("data/people-and-clients.json"),
    fetch("data/blocker-notes.json").catch(() => null),
  ]);

  if (!workRes.ok) {
    throw new Error(`Failed to load data/work-items.json (${workRes.status})`);
  }
  if (!directoryRes.ok) {
    throw new Error(`Failed to load data/people-and-clients.json (${directoryRes.status})`);
  }

  const workData = await workRes.json();
  const directoryData = await directoryRes.json();
  const notesData = notesRes && notesRes.ok ? await notesRes.json() : { notesById: {} };

  const peopleByInitials = Object.fromEntries(
    directoryData.people.map((person) => [person.initials, person]),
  );

  return {
    today: workData.today,
    originalItems: workData.items,
    people: directoryData.people,
    peopleByInitials,
    clients: directoryData.clients,
    blockerNotesMap: notesData.notesById || {},
  };
}

/**
 * Returns the enriched array of items for the requested dataset mode.
 * @param {"normal" | "empty" | "overloaded"} mode
 */
export function getDatasetItems(mode, rawData) {
  let sourceItems;
  if (mode === "empty") {
    sourceItems = [];
  } else if (mode === "overloaded") {
    sourceItems = buildOverloadedItems(rawData.originalItems);
  } else {
    sourceItems = rawData.originalItems;
  }

  const context = {
    today: rawData.today,
    peopleByInitials: rawData.peopleByInitials,
    blockerNotesMap: rawData.blockerNotesMap,
  };

  return sourceItems.map((item) => enrichWorkItem(item, context));
}
