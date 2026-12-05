"use strict";

// One ordered data channel for a pair of live seats. The room socket stays open.
function createPeerLink(sendSignal, receiveMove) {
  let current, id = null;
  function close() {
    const old = current;
    current = null;
    if (old) old.pc.close();
  }
  function setRoom(link, offerer) {
    if (id === link) return;
    close();
    id = link;
    if (!id || !window.RTCPeerConnection) return;
    try {
      const pc = new RTCPeerConnection({iceServers:[{urls:"stun:stun.cloudflare.com:3478"}]});
      const conn = current = {pc, channel:null, queue:[], chain:Promise.resolve()};
      const signal = data => {
        if (current === conn) sendSignal({type:"signal", link, ...data});
      };
      function attach(channel) {
        if (current !== conn || conn.channel || channel.label !== "liquid-moves") {
          channel.close();
          return;
        }
        conn.channel = channel;
        channel.onmessage = event => {
          if (current !== conn || typeof event.data !== "string" || event.data.length > 128) return;
          try { receiveMove(JSON.parse(event.data)); } catch { /* ignore malformed peer data */ }
        };
        channel.onclose = () => { if (current === conn) close(); };
      }
      pc.onicecandidate = ({candidate}) => {
        if (candidate?.sdpMid != null)
          signal({kind:"ice", candidate:candidate.candidate, mid:candidate.sdpMid});
      };
      pc.onconnectionstatechange = () => {
        if (current === conn && pc.connectionState === "failed") close();
      };
      pc.ondatachannel = e => attach(e.channel);
      if (offerer) {
        attach(pc.createDataChannel("liquid-moves"));
        conn.chain = pc.createOffer().then(offer => pc.setLocalDescription(offer))
          .then(() => signal({kind:"offer", sdp:pc.localDescription.sdp}))
          .catch(() => { if (current === conn) close(); });
      }
    } catch { close(); }
  }
  function signal(msg) {
    const conn = current;
    if (!conn || msg.link !== id) return;
    const pc = conn.pc;
    conn.chain = conn.chain.then(async () => {
      if (conn !== current) return;
      if (msg.kind === "ice") {
        const ice = {candidate:msg.candidate, sdpMid:msg.mid};
        if (pc.remoteDescription) await pc.addIceCandidate(ice);
        else if (conn.queue.length < 80) conn.queue.push(ice);
        return;
      }
      await pc.setRemoteDescription({type:msg.kind, sdp:msg.sdp});
      if (msg.kind === "offer") {
        await pc.setLocalDescription(await pc.createAnswer());
        if (conn === current) sendSignal({type:"signal", link:id, kind:"answer", sdp:pc.localDescription.sdp});
      }
      for (const ice of conn.queue.splice(0)) await pc.addIceCandidate(ice);
    }).catch(() => { if (current === conn) close(); });
  }
  function send(move) {
    const channel = current?.channel;
    if (channel?.readyState !== "open") return null;
    try { channel.send(JSON.stringify(move)); return id; }
    catch { close(); return null; }
  }
  return {setRoom, signal, send};
}
