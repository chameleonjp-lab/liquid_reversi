// Pass connection setup only between the two negotiated, current room sockets.
export function forwardSignal(ws, other, link, msg) {
  if (!link || msg.link !== link || !other) return;
  const seat = ws.deserializeAttachment();
  const count = seat.signalLink === link ? seat.signals : 0;
  if (count >= 80) return;
  let signal;
  if (msg.kind === (seat.role === "host" ? "offer" : "answer") &&
      typeof msg.sdp === "string" && msg.sdp.length <= 12000) {
    signal = {kind:msg.kind, sdp:msg.sdp};
  } else if (msg.kind === "ice" && typeof msg.candidate === "string" &&
      msg.candidate.length <= 1600 && typeof msg.mid === "string" && msg.mid.length <= 32) {
    signal = {kind:"ice", candidate:msg.candidate, mid:msg.mid};
  } else return;
  ws.serializeAttachment({...seat, signalLink:link, signals:count + 1});
  try { other.send(JSON.stringify({type:"signal", link, ...signal})); } catch { /* relay remains available */ }
}
