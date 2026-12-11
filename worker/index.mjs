import { DurableObject } from "cloudflare:workers";
import {newRoomLog, compact, moveLimit, appendMove, restoreBoard} from "./move-log.mjs";
import {forwardSignal} from "./peer-signals.mjs";
import { advance, resumeSeat, startTurn, ROLES, RESULT_MS } from "./match-time.mjs";

const WAIT_MS = 15 * 60_000;
const MATCH_MS = 2 * 60 * 60_000;
const SILENT_MS = 18_000;
const UTC_DAY_MS = 24 * 60 * 60_000;
const WRITE_RECHECK_MS = 60_000;
const protocol = "liquid-v1";
const lobby = env => env.LOBBY.getByName("waiting");
const readySockets = (ctx, tag) => ctx.getWebSockets(tag).filter(ws => ws.readyState === 1);
const storedTables = sql => new Set(sql.exec("SELECT name FROM sqlite_schema WHERE type = 'table'").toArray().map(row => row.name));

async function reportWriteLimit(env, error, startedAt) {
  if (!error?.message?.includes("Exceeded allowed rows written in Durable Objects free tier")) throw error;
  const resetAt = (Math.floor(startedAt / UTC_DAY_MS) + 1) * UTC_DAY_MS;
  // A slow failure from before midnight must not block the next day's allowance.
  if (resetAt > Date.now()) {
    try { await lobby(env).noteWriteLimit(resetAt); } catch {}
  }
  return resetAt;
}

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    const tables = storedTables(this.sql);
    if (!tables.has("waiting"))
      this.sql.exec("CREATE TABLE waiting (code TEXT PRIMARY KEY, game TEXT, expires INTEGER)");
    if (!tables.has("fair_waiting"))
      this.sql.exec("CREATE TABLE fair_waiting (code TEXT PRIMARY KEY, game TEXT, expires INTEGER)");
    this.nextCleanup = 0;
    this.writeLimitUntil = 0;
    this.nextWriteCheck = 0;
  }
  noteWriteLimit(resetAt) {
    if (this.writeLimitUntil <= Date.now()) this.nextWriteCheck = Date.now() + WRITE_RECHECK_MS;
    this.writeLimitUntil = Math.max(this.writeLimitUntil, resetAt);
  }
  open(code, game, expires, ruleMode) {
    const now = Date.now();
    if (now >= this.nextCleanup) {
      this.sql.exec("DELETE FROM waiting WHERE expires <= ?", now);
      this.sql.exec("DELETE FROM fair_waiting WHERE expires <= ?", now);
      this.nextCleanup = now + WAIT_MS;
    }
    const table = ruleMode === "fair" ? "fair_waiting" : "waiting";
    this.sql.exec(`
      INSERT INTO ${table} VALUES(?, ?, ?) ON CONFLICT(code) DO UPDATE SET
        game = excluded.game, expires = excluded.expires
      WHERE game <> excluded.game OR expires <> excluded.expires
    `, code, game, expires);
    this.writeLimitUntil = 0;
  }
  close(code, game) {
    this.sql.exec("DELETE FROM waiting WHERE code = ? AND game = ?", code, game);
    this.sql.exec("DELETE FROM fair_waiting WHERE code = ? AND game = ?", code, game);
  }
  async list(supportsFair) {
    const now = Date.now();
    if (this.writeLimitUntil > now) {
      if (now < this.nextWriteCheck) return {resetAt:this.writeLimitUntil};
      // A plan change can restore writes before the original daily reset.
      // Probe one fixed key on demand, at most once a minute for the entire lobby.
      this.nextWriteCheck = now + WRITE_RECHECK_MS;
      await this.ctx.storage.put("last-write-check", now);
      this.writeLimitUntil = 0;
    }
    if (!supportsFair) {
      const rooms = this.sql.exec("SELECT code FROM waiting WHERE expires > ? ORDER BY random() LIMIT 6", now)
        .toArray().map(row => row.code);
      return {rooms};
    }
    const rooms = this.sql.exec(`
      SELECT code, ruleMode FROM (
        SELECT code, 'standard' AS ruleMode FROM waiting WHERE expires > ?
        UNION ALL SELECT code, 'fair' AS ruleMode FROM fair_waiting WHERE expires > ?
      ) ORDER BY random() LIMIT 6
    `, now, now).toArray();
    return {rooms};
  }
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.tables = storedTables(this.sql);
  }
  read() {
    if (!this.tables.has("current")) return null;
    const row = this.sql.exec("SELECT data FROM current WHERE id = 1").toArray()[0];
    if (!row) return null;
    const room = JSON.parse(row.data);
    room.board = compact(room.board);
    return room;
  }
  async save(room) {
    if (!this.tables.has("current")) {
      this.sql.exec("CREATE TABLE current (id INTEGER PRIMARY KEY, data TEXT NOT NULL)");
      this.tables.add("current");
    }
    this.sql.exec("INSERT OR REPLACE INTO current VALUES(1, ?)", JSON.stringify(room));
    await this.schedule(room);
  }
  connection(role, game, excluding) {
    return readySockets(this.ctx, role).find(ws => ws !== excluding && ws.deserializeAttachment().game === game);
  }
  contactUntil(ws, now) {
    if (!ws) return now;
    const {monitoredFrom} = ws.deserializeAttachment();
    if (!monitoredFrom) return Infinity;
    const last = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? monitoredFrom;
    return last + SILENT_MS;
  }
  async schedule(room) {
    const now = Date.now();
    let next = room.expires;
    if (room.phase === "playing") {
      if (room.turnDue) next = Math.min(next, room.turnDue);
      for (const role of ROLES) {
        const until = room.missing?.[role];
        if (until > now) next = Math.min(next, until);
        if (!until) next = Math.min(next, this.contactUntil(this.connection(role, room.game), now));
      }
    }
    // An earlier alarm can recheck the room without delaying any deadline.
    const scheduled = await this.ctx.storage.getAlarm();
    if (scheduled === null || next < scheduled) await this.ctx.storage.setAlarm(next);
  }
  checkPresence(room, excluding = null) {
    if (room?.phase !== "playing") return false;
    const now = Date.now();
    const until = {};
    for (const role of ROLES) {
      const ws = this.connection(role, room.game, excluding);
      until[role] = this.contactUntil(ws, now);
      if (ws && !room.missing?.[role] && until[role] <= now) ws.close(4001, "reconnect");
    }
    return advance(room, until, now);
  }
  peerLink(room) {
    if (room.phase !== "playing" || Object.keys(room.missing ?? {}).length) return null;
    const seats = ROLES.map(role => this.connection(role, room.game)?.deserializeAttachment());
    if (seats.some(seat => !seat?.peerId)) return null;
    const link = seats.map(seat => seat.peerId).join(".");
    return seats.some(seat => seat.failedLink === link) ? null : link;
  }
  publish(room, sockets = readySockets(this.ctx), receipt = false) {
    const link = this.peerLink(room);
    let snapshot;
    for (const ws of sockets) {
      const { game, role } = ws.deserializeAttachment();
      if (game !== room.game) continue;
      const other = role === "host" ? "guest" : "host";
      const until = room.phase === "playing" ? room.missing?.[other] || room.missing?.[role] : null;
      const state = { code: room.code, role, round:room.game, color: role === "host" ? room.hostColor : 1 - room.hostColor,
        phase: until ? "reconnecting" : room.phase, remainingMs: until ? Math.max(0, until - Date.now()) : 0,
        turnMs: room.phase === "playing" ? room.turnLeft ?? Math.max(0, room.turnDue - Date.now()) : null,
        winner: room.winner, reason: room.reason ?? null };
      if (ws.deserializeAttachment().peerId) {
        state.link = link;
        state.offerer = role === "host";
        state.tag = room.board.tag;
      }
      if (receipt) {
        state.type = "receipt";
        state.index = room.board.moveIndex;
      } else {
        if (!snapshot) {
          snapshot = restoreBoard(room.board, this.snapshotGame === room.game ? this.lastSnapshot : null);
          this.snapshotGame = room.game;
          this.lastSnapshot = snapshot;
        }
        state.board = snapshot;
      }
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
      await this.save(room);
      this.publish(room);
    }
    // A returning guest can still read their result after the host reopens the room.
    let archived = false;
    if (action === "resume" && key !== room?.host && key !== room?.guest && this.tables.has("guest_results")) {
      const row = this.sql.exec("SELECT data FROM guest_results WHERE seat = ? AND expires > ?", key, Date.now()).toArray()[0];
      if (row) {
        room = JSON.parse(row.data);
        archived = true;
      }
    }
    const expectedRule = url.searchParams.get("expectRule");
    let role;
    let changed = false;
    if (action === "create") {
      if (room) return new Response(null, {status: 409});
      room = { code, game: crypto.randomUUID(), host: key, guest: null,
        hostColor: Number(url.searchParams.get("color")),
        board: newRoomLog(Number(url.searchParams.get("size")), url.searchParams.get("rule")),
        winner: null, phase: "waiting", expires: Date.now() + WAIT_MS };
      role = "host";
      changed = true;
    } else if (room?.board.ruleMode === "fair" && url.searchParams.get("rules") !== "1") {
      return new Response(null, {status: 404});
    } else if (room && key === room.host) {
      role = "host";
      if (action === "resume" && room.phase === "finished" && url.searchParams.get("again") === room.game) {
        this.publish(room); // Send the final full board before retiring the old guest connection.
        if (!this.tables.has("guest_results")) {
          this.sql.exec("CREATE TABLE guest_results (seat TEXT PRIMARY KEY, expires INTEGER, data TEXT NOT NULL)");
          this.tables.add("guest_results");
        }
        this.sql.exec("INSERT OR REPLACE INTO guest_results VALUES (?, ?, ?)", room.guest, room.expires, JSON.stringify(room));
        this.sql.exec("DELETE FROM guest_results WHERE expires <= ?", Date.now());
        room = {code, host:key, hostColor:room.hostColor, game:crypto.randomUUID(), guest:null,
          board:newRoomLog(room.board.boardSize, room.board.ruleMode), winner:null, phase:"waiting", expires:Date.now() + WAIT_MS};
        changed = true;
      }
    } else if (room && key === room.guest) {
      role = "guest";
    } else if (action === "join" && room?.phase === "waiting" &&
               (!expectedRule || expectedRule === (room.board.ruleMode ?? "standard")) && this.connection("host", room.game)) {
      role = "guest";
      room.guest = key;
      room.phase = "playing";
      startTurn(room, Date.now());
      room.expires = Date.now() + MATCH_MS;
      changed = true;
    } else {
      return new Response(null, {status: 404});
    }

    const pair = new WebSocketPair();
    const ws = pair[1];
    if (!archived) {
      for (const old of readySockets(this.ctx, role)) old.close(4002, "replaced");
    }
    this.ctx.acceptWebSocket(ws, [role]);
    ws.serializeAttachment({ role, game: room.game, peerId:url.searchParams.get("peer") === "1" ? crypto.randomUUID() : null,
      monitoredFrom: url.searchParams.get("presence") === "1" ? Date.now() : null });
    if (archived) {
      this.publish(room, [ws]);
      ws.close(1000, "finished");
      return new Response(null, {status:101, webSocket:pair[0], headers:{"Sec-WebSocket-Protocol":protocol}});
    }
    try {
      if (resumeSeat(room, role, Date.now()) || changed) await this.save(room);
      else await this.schedule(room);
      this.publish(room);
      if (room.phase === "waiting") await lobby(this.env).open(code, room.game, room.expires, room.board.ruleMode ?? "standard");
      else if (action === "join") await lobby(this.env).close(code, room.game);
    } catch (error) {
      ws.close(1011, "connection lost");
      throw error;
    }
    return new Response(null, {status: 101, webSocket: pair[0], headers: {"Sec-WebSocket-Protocol":protocol}});
  }
  async webSocketMessage(ws, raw) {
    const startedAt = Date.now();
    try {
      await this.receive(ws, raw);
    } catch (error) {
      const resetAt = await reportWriteLimit(this.env, error, startedAt);
      for (const socket of readySockets(this.ctx)) closeForWriteLimit(socket, resetAt);
    }
  }
  async receive(ws, raw) {
    if (typeof raw !== "string" || raw.length > 16000) { ws.close(1008, "invalid"); return; }
    let msg;
    try { msg = JSON.parse(raw); } catch { ws.close(1008, "invalid"); return; }
    if (msg?.type !== "signal" && raw.length > 256) { ws.close(1008, "invalid"); return; }
    const room = this.read();
    const {role, game} = ws.deserializeAttachment();
    if (!room || game !== room.game || room.expires <= Date.now()) { ws.close(4004, "expired"); return; }
    if (this.connection(role, game) !== ws) return;
    if (this.checkPresence(room)) {
      await this.save(room);
      this.publish(room);
    }
    if (msg?.type === "signal") {
      const other = this.connection(role === "host" ? "guest" : "host", game);
      forwardSignal(ws, other, this.peerLink(room), msg);
      return;
    }
    if (msg?.type === "sync") {
      if (msg.link && msg.link === this.peerLink(room)) {
        // A channel may still report "open" while moves never reach its peer.
        ws.serializeAttachment({...ws.deserializeAttachment(), failedLink:msg.link});
        this.publish(room);
      } else this.publish(room, [ws]);
      return;
    }
    if (room.missing?.[role] || ws.readyState !== 1) return;
    if (msg?.type === "leave" && role === "host" && room.phase === "waiting") return this.expire(room);
    const color = role === "host" ? room.hostColor : 1 - room.hostColor;
    if (room.phase !== "playing") return;
    let receipt = false;
    // A guest may claim the room before the host receives the start notification.
    if (msg?.type === "resign" || (msg?.type === "leave" && role === "host")) {
      room.phase = "finished";
      room.winner = 1 - color;
    } else if (!Object.keys(room.missing ?? {}).length && msg?.type === "move" &&
               msg.index === room.board.moveIndex && appendMove(room.board, msg.r, msg.c, color)) {
      receipt = Boolean(msg.link && msg.link === this.peerLink(room));
      if (room.board.moveIndex === moveLimit(room.board)) room.phase = "finished";
      else startTurn(room, Date.now());
    } else {
      this.publish(room, [ws]);
      return;
    }
    room.expires = Date.now() + (room.phase === "finished" ? RESULT_MS : MATCH_MS);
    await this.save(room);
    this.publish(room, readySockets(this.ctx), receipt);
  }
  async webSocketClose(ws, code, reason) {
    const {role, game} = ws.deserializeAttachment();
    // Browsers can close without a close code (1005). Reserved codes cannot be echoed.
    ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    const room = this.read();
    if (room?.game === game && this.checkPresence(room, ws)) {
      await this.save(room);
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
    if (this.tables.has("guest_results"))
      this.sql.exec("DELETE FROM guest_results WHERE expires <= ?", Date.now());
    for (const ws of readySockets(this.ctx)) ws.close(4004, "expired");
    await lobby(this.env).close(room.code, room.game);
  }
  async alarm() {
    const startedAt = Date.now();
    try {
      const room = this.read();
      if (room && room.expires <= Date.now()) await this.expire(room);
      else if (this.checkPresence(room)) {
        await this.save(room);
        this.publish(room);
      } else if (room) await this.schedule(room);
    } catch (error) {
      const resetAt = await reportWriteLimit(this.env, error, startedAt);
      for (const socket of readySockets(this.ctx)) closeForWriteLimit(socket, resetAt);
      throw error;
    }
  }
}

function closeForWriteLimit(socket, resetAt) {
  if (socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify({type:"daily-limit", resetAt}));
    socket.close(4006, String(resetAt));
  } catch {}
}

function rejected(resetAt) {
  const pair = new WebSocketPair();
  pair[1].accept();
  if (resetAt) closeForWriteLimit(pair[1], resetAt);
  else pair[1].close(4004, "unavailable");
  return new Response(null, {status: 101, webSocket: pair[0], headers: {"Sec-WebSocket-Protocol":protocol}});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "GET") return new Response(null, {status: 405});
    const origin = request.headers.get("Origin");
    const sites = (env.ALLOWED_ORIGIN ?? '').split(',').map(site => site.trim()).filter(Boolean);
    // Support the previous single-site production binding during the migration.
    if (sites.length === 1 && sites[0] === 'https://chameleonjp-lab.github.io') sites.push('https://chameleonjp.com');
    if (!origin || !sites.includes(origin)) return new Response(null, {status: 403});
    if (url.pathname === "/rooms") {
      const startedAt = Date.now();
      const headers = {
        "Access-Control-Allow-Origin":origin, "Cache-Control":"no-store", "Vary":"Origin"
      };
      let listing;
      try {
        listing = await lobby(env).list(url.searchParams.get("rules") === "1");
      } catch (error) {
        listing = {resetAt:await reportWriteLimit(env, error, startedAt)};
      }
      if (listing.resetAt) {
        return Response.json({resetAt:listing.resetAt}, {status:503, headers:{
          ...headers, "Retry-After":new Date(listing.resetAt).toUTCString()
        }});
      }
      return Response.json(listing.rooms, {headers});
    }
    // A separate create URL prevents older Workers from opening a standard room for a fair request.
    const fair = url.pathname === "/fair/create";
    const path = /^\/(create|join|resume)(?:\/([0-9]{4}))?$/.exec(fair ? "/create" : url.pathname);
    if (!path || request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response(null, {status: 404});
    const protocols = (request.headers.get("Sec-WebSocket-Protocol") || "").split(/,\s*/);
    const key = protocols[1];
    if (protocols[0] !== protocol || !/^seat-[a-f0-9]{32}$/.test(key || "")) return new Response(null, {status: 400});
    if (fair && url.searchParams.get("rules") !== "1") return rejected();
    const create = path[1] === "create";
    if (create ? path[2] || !["6","8","10"].includes(url.searchParams.get("size")) || !["0","1"].includes(url.searchParams.get("color")) : !path[2])
      return new Response(null, {status: 400});
    for (let i = 0; i < (create ? 12 : 1); i++) {
      const code = create ? String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4,"0") : path[2];
      const internal = new URL(url);
      internal.pathname = "/" + path[1] + "/" + code;
      if (fair) internal.searchParams.set("rule", "fair");
      else internal.searchParams.delete("rule");
      const startedAt = Date.now();
      let res;
      try {
        res = await env.ROOMS.getByName(code).fetch(internal, {headers: {Upgrade:"websocket", "X-Seat":key}});
      } catch (error) {
        return rejected(await reportWriteLimit(env, error, startedAt));
      }
      if (res.status === 101) return res;
      if (!create || res.status !== 409) break;
    }
    return rejected();
  }
};
