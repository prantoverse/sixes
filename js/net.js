// Online custom rooms over Supabase Realtime broadcast (no tables needed).
let sbPromise = null;
function client(cfg) {
  if (!sbPromise) sbPromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')
    .then(m => m.createClient(cfg.supabaseUrl, cfg.supabaseKey, { realtime: { params: { eventsPerSecond: 20 } } }));
  return sbPromise;
}
export function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = '';
  for (let i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
  return s;
}
// returns room handle: { send(type, payload), leave(), me, onMessage, onPeer, onLeave }
// same-browser rooms over BroadcastChannel (two tabs) — for testing with ?localroom
function localRoom(code, me) {
  const bc = new BroadcastChannel('sixes-local-' + code.toUpperCase());
  const room = { code: code.toUpperCase(), me, peer: null, handlers: {}, on(t, f) { this.handlers[t] = f; return this; } };
  const post = m => bc.postMessage(m);
  bc.onmessage = ({ data: m }) => {
    if (!m || m.from === me.id) return;
    if (m.kind === 'here') { if (!room.peer) { room.peer = { id: m.from, name: m.name }; post({ kind: 'here', from: me.id, name: me.name }); room.handlers.peer && room.handlers.peer(room.peer); } return; }
    if (m.kind === 'gone') { if (room.peer && m.from !== room.peer.id) return; room.peer = null; room.handlers.left && room.handlers.left(); return; }
    if (room.peer && m.from !== room.peer.id) return;   // locked to the two players
    const h = room.handlers[m.type]; if (h) h(m.data, m.from);
  };
  setTimeout(() => post({ kind: 'here', from: me.id, name: me.name }), 60);
  room.send = (type, data) => post({ kind: 'msg', type, data: JSON.parse(JSON.stringify(data)), from: me.id });
  room.leave = () => { post({ kind: 'gone', from: me.id }); bc.close(); };
  return room;
}
export async function joinRoom(cfg, code, me) {
  if (cfg.localRooms) return localRoom(code, me);
  const sb = await client(cfg);
  const ch = sb.channel('sixes-room-' + code.toUpperCase(), { config: { broadcast: { self: false, ack: false }, presence: { key: me.id } } });
  const room = { code: code.toUpperCase(), me, peer: null, handlers: {}, on(t, f) { this.handlers[t] = f; return this; } };
  ch.on('broadcast', { event: 'msg' }, ({ payload }) => {
    if (!payload || payload.from === me.id) return;
    if (room.peer && payload.from !== room.peer.id) return;   // locked: anyone else who joins the code is ignored
    const h = room.handlers[payload.type]; if (h) h(payload.data, payload.from);
  });
  ch.on('presence', { event: 'sync' }, () => {
    const st = ch.presenceState(), ids = Object.keys(st).filter(k => k !== me.id);
    if (ids.length && !room.peer) { room.peer = st[ids[0]][0]; room.handlers.peer && room.handlers.peer(room.peer); }
    if (room.peer && !ids.includes(room.peer.id)) { room.peer = null; room.handlers.left && room.handlers.left(); }
    room.count = Object.keys(st).length;
  });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('timeout')), 10000);
    ch.subscribe(async status => {
      if (status === 'SUBSCRIBED') { clearTimeout(to); await ch.track({ id: me.id, name: me.name, at: Date.now() }); res(); }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(to); rej(new Error(status)); }
    });
  });
  room.send = (type, data) => ch.send({ type: 'broadcast', event: 'msg', payload: { type, data, from: me.id } });
  room.leave = () => { try { ch.untrack(); sb.removeChannel(ch); } catch (e) {} };
  return room;
}
