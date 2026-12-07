"use strict";

// Only the fragment travels between players. The page server never receives it.
const FriendSignal = (() => {
  const prefix = "#friend=";
  const lifetime = 15 * 60_000;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  function validSettings(s) {
    return s && [6, 8, 10].includes(s.size) && [0, 1].includes(s.color) &&
      ["standard", "fair"].includes(s.rule);
  }
  function validDescription(sdp) {
    if (typeof sdp !== "string" || sdp.length > 16_384 || !sdp.startsWith("v=0\r\n")) return false;
    const media = sdp.match(/^m=.+/gm) || [];
    const candidates = sdp.match(/^a=candidate:.+/gm) || [];
    return media.length === 1 && /^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel\s*$/i.test(media[0]) &&
      /^a=fingerprint:sha-256 ([0-9A-F]{2}:){31}[0-9A-F]{2}\s*$/im.test(sdp) &&
      candidates.length > 0 && candidates.length <= 64 && candidates.every(c => {
        const fields = c.trim().split(/\s+/);
        return fields[6] === "typ" && fields[7] === "host";
      });
  }
  function validate(data) {
    if (!data || data.v !== 1 || !["offer", "answer"].includes(data.type) || (typeof data.id !== "string" || !uuid.test(data.id)) ||
        !Number.isSafeInteger(data.exp) || data.exp > Date.now() + lifetime + 60_000 ||
        !validSettings(data.settings) || !validDescription(data.sdp)) throw Error("friendInvalid");
    if (data.exp <= Date.now()) throw Error("friendStale");
    return data;
  }
  function read() {
    if (!location.hash.startsWith(prefix)) return null;
    const encoded = location.hash.slice(prefix.length);
    history.replaceState(history.state, "", location.pathname + location.search);
    try {
      if (encoded.length > 24_000 || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw Error();
      return validate(JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/"))));
    } catch (e) {
      return {error:e.message === "friendStale" ? e.message : "friendInvalid"};
    }
  }
  function link(data) {
    validate(data);
    const url = new URL(location.pathname, location.origin);
    const theme = new URLSearchParams(location.search).get("theme");
    if (["ink", "cafe"].includes(theme)) url.searchParams.set("theme", theme);
    url.hash = prefix + btoa(JSON.stringify(data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return url.href;
  }
  async function gather(pc, signal) {
    await pc.setLocalDescription(await (pc.remoteDescription ? pc.createAnswer() : pc.createOffer()));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(fail, 10_000);
      function done() {
        clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", check);
        signal.removeEventListener("abort", fail);
      }
      function fail() { done(); reject(Error("friendFailed")); }
      function check() {
        if (signal.aborted) fail();
        else if (pc.iceGatheringState === "complete") { done(); resolve(); }
      }
      pc.addEventListener("icegatheringstatechange", check);
      signal.addEventListener("abort", fail);
      check();
    });
    const sdp = pc.localDescription.sdp;
    if (!validDescription(sdp)) throw Error("friendFailed");
    return sdp;
  }
  return {read, link, validate, gather, lifetime};
})();
