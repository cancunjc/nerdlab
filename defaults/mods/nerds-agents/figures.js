// What an agent looks like in each state: always its animated cast character (or the duck for programs without one).

import { duckMood, BLOCKED_SCOWL, IDLE_SNOOZE, IDLE_URGE } from "./duck.js";

const MOODS = { working: "stab", blocked: "angry", waiting: "scowl", done: "happy", idle: "content", snooze: "snooze", urge: "urge" };

export function slotOf(status, waited = 0) {
  if (status === "working") return "working";
  if (status === "blocked") return waited < BLOCKED_SCOWL ? "blocked" : "waiting";
  if (status === "done") return "done";
  if (status === "idle") {
    if (waited >= IDLE_URGE) return "urge";
    if (waited >= IDLE_SNOOZE) return "snooze";
  }
  return "idle";
}

// What an agent in this state looks like, `height` px tall. The space no longer matters: every floor moves the same.
// `key` names the spot on screen: its changes of state are then animated.
export function figureFor(_spaceName, status, height, waited = 0, species = "crab", pace = 1, key) {
  return duckMood(MOODS[slotOf(status, waited)], height, { species, pace, key });
}
