import { DurableObject } from "cloudflare:workers";
import rules from "../src/game/rules.js";

const WAIT_MS = 15 * 60_000;
const MATCH_MS = 2 * 60 * 60_000;
const RECONNECT_MS = 60_000;
const SILENT_MS = 18_000;
const turnBudget = size => ({6:20_000, 8:40_000, 10:60_000})[size];
const ROLES = ["host", "guest"];
const RESULT_MS = 15 * 60_000;
const protocol = "liquid-v1";
const lobby = env => env.LOBBY.getByName("waiting");
const readySockets = (ctx, tag) => ctx.getWebSockets(tag).filter(ws => ws.readyState === 1);

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS waiting (code TEXT PRIMARY KEY, game TEXT, expires INTEGER)");
  }
  open(code, game, expires) {
    this.sql.exec("INSERT OR REPLACE INTO waiting VALUES(?, ?, ?)", code, game, expires);
  }
  close(code, game) {
    this.sql.exec("DELETE FROM waiting WHERE code = ? AND game = ?", code, game);
  }
  list() {
    this.sql.exec("DELETE FROM waiting WHERE expires <= ?", Date.now());
    return this.sql.exec("SELECT code FROM waiting ORDER BY random() LIMIT 6").toArray().map(row => row.code);
  }
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.sql.exec("CREATE TABLE IF NOT EXISTS current (id INTEGER PRIMARY KEY, data TEXT NOT NULL)");
  }
  read() {
    const row = this.sql.exec("SELECT data FROM current WHERE id = 1").toArray()[0];
    return row ? JSON.parse(row.data) : null;
  }
  save(room) {
    this.sql.exec("INSERT OR REPLACE INTO current VALUES(1, ?)", JSON.stringify(room));
    this.schedule(room);
  }
  schedule(room) {
    const now = Date.now();
    let next = room.expires;
    if (room.phase === "playing") {
      if (room.turnDue) next = Math.min(next, room.turnDue);
      for (const role of ROLES) {
        const until = room.missing?.[role];
        if (until > now) next = Math.min(next, until);
        else if (!until) next = Math.min(next, now + SILENT_MS);
      }
    }
    this.ctx.waitUntil(this.ctx.storage.setAlarm(next));
  }
  // The deadline belongs to the seat. Reconnects by the other player never renew it.
  checkPresence(room, excluding = null) {
    if (room?.phase !== "playing") return false;
    const now = Date.now();
    room.missing ??= {};
    let changed = false;
    if (!room.turnDue && room.turnLeft == null) {
      room.turnDue = now + turnBudget(room.board.boardSize);
      changed = true;
    }
    if (room.turnDue && now >= room.turnDue) {
      room.phase = "finished";
      room.reason = "clock";
      room.winner = 1 - room.board.turn;
      room.expires = now + RESULT_MS;
      return true;
    }
    for (const role of ROLES) {
      if (room.missing[role]) continue;
      const ws = readySockets(this.ctx, role).find(ws => ws !== excluding && ws.deserializeAttachment().game === room.game);
      if (ws) {
        const { monitoredFrom } = ws.deserializeAttachment();
        if (!monitoredFrom) continue; // A client from before heartbeat support.
        const last = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? monitoredFrom;
        if (now < last + SILENT_MS) continue;
        ws.close(4001, "reconnect");
      }
      room.missing[role] = now + RECONNECT_MS;
      if (room.turnDue) {
        room.turnLeft = room.turnDue - now;
        room.turnDue = null;
      }
      room.expires = Math.max(room.expires, now + RECONNECT_MS + 1);
      changed = true;
    }
    return this.finishTimeout(room, now) || changed;
  }
  finishTimeout(room, now) {
    if (room.phase !== "playing") return false;
    const overdue = ROLES.filter(role => room.missing?.[role] <= now);
    if (!overdue.length) return false;
    const remaining = ROLES.find(role => !room.missing[role]);
    if (!remaining && overdue.length < 2) return false;
    room.phase = "finished";
    room.reason = remaining ? "disconnect" : "abandoned";
    room.winner = remaining === "host" ? room.hostColor : remaining === "guest" ? 1 - room.hostColor : null;
    room.expires = now + RESULT_MS;
    return true;
  }
  publish(room, sockets = readySockets(this.ctx)) {
    for (const ws of sockets) {
      const { game, role } = ws.deserializeAttachment();
      if (game !== room.game) continue;
      const other = role === "host" ? "guest" : "host";
      const until = room.phase === "playing" ? room.missing?.[other] || room.missing?.[role] : null;
      const state = { code: room.code, color: role === "host" ? room.hostColor : 1 - room.hostColor,
        phase: until ? "reconnecting" : room.phase, remainingMs: until ? Math.max(0, until - Date.now()) : 0,
        turnMs: room.phase === "playing" ? room.turnLeft ?? Math.max(0, room.turnDue - Date.now()) : null,
        board: room.board, winner: room.winner, reason: room.reason ?? null };
      try { ws.send(JSON.stringify(state)); } catch { ws.close(1011, "reconnect"); }
    }
  }
  async fetch(request) {
    const url = new URL(request.url);
    const [action, code] = url.pathname.slice(1).split("/");
    const key = request.headers.get("X-Seat");
    let room = this.read();
    if (room && room.expires <= Date.now()) {
      await this.expire(room);
      room = this.read();
    }
    if (this.checkPresence(room)) {
      this.save(room);
      this.publish(room);
    }
    let role;
    if (action === "create") {
      if (room) return new Response(null, {status: 409});
      room = { code, game: crypto.randomUUID(), host: key, guest: null,
        hostColor: Number(url.searchParams.get("color")), board: rules.createCanonicalState(Number(url.searchParams.get("size"))),
        winner: null, phase: "waiting", expires: Date.now() + WAIT_MS };
      role = "host";
    } else if (room && key === room.host) {
      role = "host";
    } else if (room && key === room.guest) {
      role = "guest";
    } else if (action === "join" && room?.phase === "waiting" && readySockets(this.ctx, "host").length) {
      role = "guest";
      room.guest = key;
      room.phase = "playing";
      room.turnDue = Date.now() + turnBudget(room.board.boardSize);
      room.expires = Date.now() + MATCH_MS;
    } else {
      return new Response(null, {status: 404});
    }

    const pair = new WebSocketPair();
    const ws = pair[1];
    for (const old of readySockets(this.ctx, role)) old.close(4002, "replaced");
    this.ctx.acceptWebSocket(ws, [role]);
    ws.serializeAttachment({ role, game: room.game,
      monitoredFrom: url.searchParams.get("presence") === "1" ? Date.now() : null });
    if (room.phase === "playing" && room.missing?.[role] > Date.now()) delete room.missing[role];
    this.finishTimeout(room, Date.now());
    if (room.phase === "playing" && room.turnLeft != null && !Object.keys(room.missing ?? {}).length) {
      room.turnDue = Date.now() + room.turnLeft;
      room.turnLeft = null;
    }
    this.save(room);
    this.publish(room);
    if (room.phase === "waiting") await lobby(this.env).open(code, room.game, room.expires);
    else if (action === "join") await lobby(this.env).close(code, room.game);
    return new Response(null, {status: 101, webSocket: pair[0], headers: {"Sec-WebSocket-Protocol":protocol}});
  }
  webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 256) { ws.close(1008, "invalid"); return; }
    let msg;
    try { msg = JSON.parse(raw); } catch { ws.close(1008, "invalid"); return; }
    const room = this.read();
    const {role, game} = ws.deserializeAttachment();
    if (!room || game !== room.game || room.expires <= Date.now()) { ws.close(4004, "expired"); return; }
    if (this.checkPresence(room)) {
      this.save(room);
      this.publish(room);
    }
    if (room.missing?.[role] || ws.readyState !== 1) return;
    if (msg?.type === "leave" && role === "host" && room.phase === "waiting") return this.expire(room);
    const color = role === "host" ? room.hostColor : 1 - room.hostColor;
    if (room.phase !== "playing") return;
    // A guest may claim the room before the host receives the start notification.
    if (msg?.type === "resign" || (msg?.type === "leave" && role === "host")) {
      room.phase = "finished";
      room.winner = 1 - color;
    } else if (!Object.keys(room.missing ?? {}).length && msg?.type === "move" && msg.index === room.board.moveIndex &&
               Number.isInteger(msg.r) && Number.isInteger(msg.c)) {
      const move = rules.applyCanonicalMove(room.board, msg.r, msg.c, color);
      if (!move.ok) { this.publish(room, [ws]); return; }
      room.board = move.nextState;
      if (room.board.moveIndex === room.board.cells.length - 4) room.phase = "finished";
      else room.turnDue = Date.now() + turnBudget(room.board.boardSize);
    } else {
      this.publish(room, [ws]);
      return;
    }
    room.expires = Date.now() + (room.phase === "finished" ? RESULT_MS : MATCH_MS);
    this.save(room);
    this.publish(room);
  }
  async webSocketClose(ws, code, reason) {
    const {role, game} = ws.deserializeAttachment();
    // Browsers can close without a close code (1005). Reserved codes cannot be echoed.
    ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    const room = this.read();
    if (room?.game === game && this.checkPresence(room, ws)) {
      this.save(room);
      this.publish(room);
    }
    if (role === "host" && room?.game === game && room.phase === "waiting" && !readySockets(this.ctx, "host").length)
      await lobby(this.env).close(room.code, game);
  }
  webSocketError(ws) {
    return this.webSocketClose(ws, 1011, "connection lost");
  }
  async expire(room) {
    this.sql.exec("DELETE FROM current");
    for (const ws of readySockets(this.ctx)) ws.close(4004, "expired");
    await lobby(this.env).close(room.code, room.game);
  }
  async alarm() {
    const room = this.read();
    if (room && room.expires <= Date.now()) await this.expire(room);
    else if (this.checkPresence(room)) {
      this.save(room);
      this.publish(room);
    } else if (room) this.schedule(room);
  }
}

function rejected() {
  const pair = new WebSocketPair();
  pair[1].accept();
  pair[1].close(4004, "unavailable");
  return new Response(null, {status: 101, webSocket: pair[0], headers: {"Sec-WebSocket-Protocol":protocol}});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "GET") return new Response(null, {status: 405});
    const origin = request.headers.get("Origin");
    if (origin !== env.ALLOWED_ORIGIN) return new Response(null, {status: 403});
    if (url.pathname === "/rooms") {
      return Response.json(await lobby(env).list(), {headers: {
        "Access-Control-Allow-Origin":origin, "Cache-Control":"no-store", "Vary":"Origin"
      }});
    }
    const path = /^\/(create|join|resume)(?:\/([0-9]{4}))?$/.exec(url.pathname);
    if (!path || request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response(null, {status: 404});
    const protocols = (request.headers.get("Sec-WebSocket-Protocol") || "").split(/,\s*/);
    const key = protocols[1];
    if (protocols[0] !== protocol || !/^seat-[a-f0-9]{32}$/.test(key || "")) return new Response(null, {status: 400});
    const create = path[1] === "create";
    if (create ? path[2] || !["6","8","10"].includes(url.searchParams.get("size")) || !["0","1"].includes(url.searchParams.get("color")) : !path[2])
      return new Response(null, {status: 400});
    for (let i = 0; i < (create ? 12 : 1); i++) {
      const code = create ? String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4,"0") : path[2];
      const internal = new URL(url);
      internal.pathname = "/" + path[1] + "/" + code;
      const res = await env.ROOMS.getByName(code).fetch(internal, {headers: {Upgrade:"websocket", "X-Seat":key}});
      if (res.status === 101) return res;
      if (!create || res.status !== 409) break;
    }
    return rejected();
  }
};
