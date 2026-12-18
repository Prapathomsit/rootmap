// "Online now" counter without a server of our own.
// Each open tab sends a small heartbeat over a free public MQTT broker (WebSocket);
// every tab counts the distinct heartbeats seen in the last 50 seconds.
// Total visits come from a free counter API (one hit per browser session).
const BROKER = 'wss://broker.emqx.io:8084/mqtt';
const TOPIC = 'rootmap-thai-learn-v1/presence';
const COUNTER = 'https://abacus.jasoncameron.dev';
const NS = 'rootmap-thai-learn';
const BEAT = 20000, TTL = 50000;

export function startPresence(box, nowEl, totalEl) {
  const me = 'rm' + Math.random().toString(36).slice(2, 10);
  const seen = new Map();
  const render = () => {
    const t = Date.now();
    for (const [id, at] of seen) if (t - at > TTL) seen.delete(id);
    nowEl.textContent = (seen.size + 1).toLocaleString('th-TH');
  };
  const offline = () => { box.classList.add('off'); nowEl.textContent = '–'; };

  visits(totalEl);

  if (!window.mqtt) { offline(); return; }
  let client;
  try {
    client = window.mqtt.connect(BROKER, {
      clientId: me, clean: true, keepalive: 45, reconnectPeriod: 8000, connectTimeout: 10000,
      will: { topic: TOPIC, payload: JSON.stringify({ id: me, t: 'bye' }), qos: 0, retain: false },
    });
  } catch { offline(); return; }
  const send = (t) => { if (client.connected) client.publish(TOPIC, JSON.stringify({ id: me, t })); };
  let lastReply = 0;
  client.on('connect', () => {
    box.classList.remove('off');
    client.subscribe(TOPIC, () => send('hello'));
    render();
  });
  client.on('message', (_topic, buf) => {
    let m;
    try { m = JSON.parse(buf.toString()); } catch { return; }
    if (!m || typeof m.id !== 'string' || m.id === me || m.id.length > 24) return;
    if (m.t === 'bye') seen.delete(m.id);
    else {
      seen.set(m.id, Date.now());
      if (m.t === 'hello' && Date.now() - lastReply > 3000) { lastReply = Date.now(); setTimeout(() => send('hb'), Math.random() * 1500); }
    }
    render();
  });
  client.on('offline', offline);
  client.on('error', () => {});
  setInterval(() => send('hb'), BEAT);
  setInterval(render, 5000);
  addEventListener('pagehide', () => { send('bye'); });
  setTimeout(() => { if (!client.connected) offline(); }, 12000);
}

async function visits(el) {
  try {
    const first = !sessionStorage.getItem('rm:visited');
    const res = await fetch(`${COUNTER}/${first ? 'hit' : 'get'}/${NS}/visits`);
    if (!res.ok) throw new Error();
    const d = await res.json();
    if (first) sessionStorage.setItem('rm:visited', '1');
    if (typeof d.value === 'number') el.textContent = 'เข้าชม ' + d.value.toLocaleString('th-TH');
  } catch {
    el.textContent = '';
  }
}
