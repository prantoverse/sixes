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
export async function joinRoom(cfg, code, me) {
  const sb = await client(cfg);
  const ch = sb.channel('sixes-room-' + code.toUpperCase(), { config: { broadcast: { self: false, ack: false }, presence: { key: me.id } } });
  const room = { code: code.toUpperCase(), me, peer: null, handlers: {}, on(t, f) { this.handlers[t] = f; return this; } };
  ch.on('broadcast', { event: 'msg' }, ({ payload }) => {
    if (!payload || payload.from === me.id) return;
    const h = room.handlers[payload.type]; if (h) h(payload.data, payload.from);
  });
  ch.on('presence', { event: 'sync' }, () => {
    const st = ch.presenceState(), ids = Object.keys(st).filter(k => k !== me.id);
    if (ids.length && !room.peer) { room.peer = st[ids[0]][0]; room.handlers.peer && room.handlers.peer(room.peer); }
    if (!ids.length && room.peer) { room.peer = null; room.handlers.left && room.handlers.left(); }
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
