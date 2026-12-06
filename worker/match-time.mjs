// All times are server-side Unix milliseconds. A seat keeps its own grace deadline.
export const ROLES = ["host", "guest"];
export const RESULT_MS = 15 * 60_000;
const RECONNECT_MS = 60_000;
const TURN_MS = 20_000;

export function startTurn(room, now) {
  room.turnDue = now + TURN_MS;
  room.turnLeft = null;
}

function finish(room, reason, winner, now) {
  room.phase = "finished";
  room.reason = reason;
  room.winner = winner;
  room.expires = now + RESULT_MS;
  return true;
}

function settleDisconnect(room, now) {
  const overdue = ROLES.filter(role => room.missing?.[role] <= now);
  if (!overdue.length) return false;
  const remaining = ROLES.find(role => !room.missing[role]);
  if (remaining) return finish(room, "disconnect", remaining === "host" ? room.hostColor : 1 - room.hostColor, now);
  if (overdue.length === 2) return finish(room, "abandoned", null, now);
  return false;
}

// contactUntil is the time each connection becomes stale, or Infinity for an older active client.
export function advance(room, contactUntil, now) {
  if (room.phase !== "playing") return false;
  room.missing ??= {};
  let changed = false;
  if (room.turnDue == null && room.turnLeft == null) {
    startTurn(room, now); // A game saved by a previous version.
    changed = true;
  }
  const newlyMissing = ROLES.filter(role => !room.missing[role] && contactUntil[role] <= now);
  const firstLoss = Math.min(...newlyMissing.map(role => contactUntil[role]));
  // A delayed alarm can observe both events. Resolve them in chronological order.
  if (room.turnDue != null && room.turnDue <= now && room.turnDue <= firstLoss)
    return finish(room, "clock", 1 - room.board.turn, now);
  if (newlyMissing.length) {
    if (room.turnDue != null) {
      room.turnLeft = room.turnDue - firstLoss;
      room.turnDue = null;
    }
    for (const role of newlyMissing) room.missing[role] = now + RECONNECT_MS;
    room.expires = Math.max(room.expires, now + RECONNECT_MS + 1);
    changed = true;
  }
  return settleDisconnect(room, now) || changed;
}

export function resumeSeat(room, role, now) {
  if (room.phase !== "playing") return false;
  const wasMissing = room.missing?.[role] > now;
  if (wasMissing) delete room.missing[role];
  if (settleDisconnect(room, now)) return true;
  if (room.turnLeft != null && !Object.keys(room.missing).length) {
    room.turnDue = now + room.turnLeft;
    room.turnLeft = null;
    return true;
  }
  return wasMissing;
}
