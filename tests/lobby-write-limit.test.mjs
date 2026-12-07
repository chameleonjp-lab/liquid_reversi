import { strict as assert } from "node:assert";
import { register } from "node:module";
import test from "node:test";

// Exercise the deployed lobby and its public HTTP handler without consuming a real account quota.
const asModule = source => "data:text/javascript," + encodeURIComponent(source);
const runtime = asModule("export class DurableObject { constructor(ctx) { this.ctx = ctx; } }");
register(asModule(`export function resolve(specifier, context, next) {
  if (specifier === "cloudflare:workers") return {url: ${JSON.stringify(runtime)}, shortCircuit: true};
  return next(specifier, context);
}`));
const { Lobby, default: worker } = await import("../worker/index.mjs");

test("the lobby rechecks a daily write limit on demand and resumes before midnight", async t => {
  const start = Date.UTC(2026, 11, 7, 12);
  const resetAt = Date.UTC(2026, 11, 8);
  let now = start;
  t.mock.method(Date, "now", () => now);
  let restricted = true;
  const writes = [];
  const sql = {exec: () => ({toArray: () => []})};
  const storage = {sql, async put(key) {
    writes.push(key);
    if (restricted) throw new Error("Exceeded allowed rows written in Durable Objects free tier");
  }};
  const lobby = new Lobby({storage}, {});
  const origin = "https://example.test";
  const env = {ALLOWED_ORIGIN: origin, LOBBY: {getByName: () => lobby}};
  const list = () => worker.fetch(new Request("https://worker.test/rooms?rules=1", {
    headers: {Origin: origin}
  }), env);
  assert.equal((await list()).status, 200);
  lobby.noteWriteLimit(resetAt);
  now += 59_000;
  lobby.noteWriteLimit(resetAt);
  assert.deepEqual(await (await list()).json(), {resetAt});
  assert.equal(writes.length, 0);
  now += 1_000;
  assert.equal((await list()).status, 503);
  assert.equal(writes.length, 1);
  restricted = false;
  assert.equal((await list()).status, 503);
  now += 60_000;
  assert.deepEqual(await (await list()).json(), []);
  assert.equal((await list()).status, 200);
  assert.equal(writes.length, 2);
  assert.equal(writes[0], writes[1]);
});
