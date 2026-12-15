const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_PEERS_PER_ROOM = Math.max(2, Number(process.env.MAX_PEERS_PER_ROOM || 12));
const ROOM_TTL_MS = Math.max(5 * 60_000, Number(process.env.ROOM_TTL_MS || 6 * 60 * 60_000));
const HEARTBEAT_MS = 25_000;
const CHAT_MAX_LEN = 500;
const CHAT_HISTORY = 50;

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/signal', maxPayload: 256 * 1024 });
const rooms = new Map(); // room -> { peers: Map<id,{ws,name,sharing,media}>, chat: [], lastActivity }

app.disable('x-powered-by');
app.set('trust proxy', true);

// Service worker and manifest must never be cached aggressively, or updates won't reach installed apps.
app.use((req, res, next) => {
  if (req.path === '/sw.js' || req.path === '/manifest.webmanifest') {
    res.setHeader('Cache-Control', 'no-cache');
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], index: 'index.html' }));

// Explicit homepage route: guarantees Render serves the client entry point.
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, time: new Date().toISOString() });
});

// ICE servers for WebRTC. Add a TURN server through environment variables on Render
// (TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL) to make connections work on hard networks (4G/CGNAT).
app.get('/config', (_req, res) => {
  const iceServers = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ];
  if (process.env.TURN_URLS) {
    iceServers.push({
      urls: process.env.TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME || undefined,
      credential: process.env.TURN_CREDENTIAL || undefined
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ iceServers, maxPeers: MAX_PEERS_PER_ROOM });
});

// Digital Asset Links, needed only if you package the app as an Android APK (TWA) with PWABuilder.
app.get('/.well-known/assetlinks.json', (_req, res) => {
  if (process.env.ASSETLINKS_JSON) {
    res.type('application/json').send(process.env.ASSETLINKS_JSON);
    return;
  }
  const file = path.join(__dirname, 'assetlinks.json');
  if (fs.existsSync(file)) return res.sendFile(file);
  res.json([]);
});

function normalizeRoom(value) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
}

function sanitizeName(value) {
  return String(value || 'Convidado').trim().replace(/\s+/g, ' ').slice(0, 24) || 'Convidado';
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function getRoom(room) {
  return rooms.get(room);
}

function roomUsers(room) {
  const r = getRoom(room);
  return r ? [...r.peers.entries()].map(([id, p]) => ({ id, name: p.name, sharing: p.sharing, media: p.media })) : [];
}

function broadcast(room, exceptId, msg) {
  const r = getRoom(room);
  if (!r) return;
  for (const [id, p] of r.peers) {
    if (id !== exceptId) send(p.ws, msg);
  }
}

function touchRoom(room) {
  const r = getRoom(room);
  if (r) r.lastActivity = Date.now();
}

function removePeer(ws) {
  const room = ws._room;
  const id = ws._id;
  if (!room || !id) return;
  ws._room = null;
  const r = getRoom(room);
  if (!r || !r.peers.has(id)) return;
  r.peers.delete(id);
  touchRoom(room);
  broadcast(room, id, { type: 'peer-left', id });
  if (r.peers.size === 0) rooms.delete(room);
}

wss.on('connection', (ws) => {
  ws._id = crypto.randomUUID();
  ws._alive = true;
  ws._chatTimes = [];
  ws.on('pong', () => { ws._alive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'ping') return send(ws, { type: 'pong' });

    if (msg.type === 'join') {
      if (ws._room) removePeer(ws);
      const room = normalizeRoom(msg.room);
      const name = sanitizeName(msg.name);
      if (!room) return send(ws, { type: 'error', code: 'INVALID_ROOM', message: 'Código de sala inválido.' });

      if (!rooms.has(room)) rooms.set(room, { peers: new Map(), chat: [], lastActivity: Date.now() });
      const r = getRoom(room);

      if (r.peers.size >= MAX_PEERS_PER_ROOM) {
        return send(ws, { type: 'error', code: 'ROOM_FULL', message: 'Essa sala atingiu o limite de participantes.' });
      }

      ws._room = room;
      ws._name = name;
      r.peers.set(ws._id, { ws, name, sharing: false, media: null });
      touchRoom(room);

      send(ws, { type: 'joined', id: ws._id, room, maxPeers: MAX_PEERS_PER_ROOM, peers: roomUsers(room), chat: r.chat });
      broadcast(room, ws._id, { type: 'peer-joined', peer: { id: ws._id, name, sharing: false, media: null } });
      return;
    }

    if (!ws._room) return;
    const r = getRoom(ws._room);
    if (!r) return;
    touchRoom(ws._room);

    if (msg.type === 'leave') {
      removePeer(ws);
      return;
    }

    if (msg.type === 'share-state') {
      const peer = r.peers.get(ws._id);
      if (!peer) return;
      peer.sharing = !!msg.sharing;
      peer.media = peer.sharing ? (msg.media === 'camera' ? 'camera' : 'screen') : null;
      broadcast(ws._room, ws._id, { type: 'share-state', id: ws._id, sharing: peer.sharing, media: peer.media });
      return;
    }

    if (msg.type === 'chat') {
      const text = String(msg.text || '').replace(/\s+$/g, '').slice(0, CHAT_MAX_LEN);
      if (!text.trim()) return;
      // Simple flood protection: max 8 messages every 10 seconds per connection.
      const now = Date.now();
      ws._chatTimes = ws._chatTimes.filter((t) => now - t < 10_000);
      if (ws._chatTimes.length >= 8) return send(ws, { type: 'error', code: 'SLOW_DOWN', message: 'Calma! Muitas mensagens seguidas.' });
      ws._chatTimes.push(now);
      const entry = { id: crypto.randomUUID(), from: ws._id, name: ws._name, text, time: now };
      r.chat.push(entry);
      if (r.chat.length > CHAT_HISTORY) r.chat.shift();
      broadcast(ws._room, null, { type: 'chat', message: entry });
      return;
    }

    if (msg.type === 'reaction') {
      const emoji = String(msg.emoji || '').slice(0, 8);
      if (!emoji) return;
      broadcast(ws._room, null, { type: 'reaction', from: ws._id, emoji });
      return;
    }

    // WebRTC signalling. `pc` says which side of the pair the message is for:
    // 'send' = the transmitter's connection, 'recv' = the viewer's connection.
    if (['offer', 'answer', 'ice'].includes(msg.type) && msg.to) {
      const target = r.peers.get(String(msg.to));
      if (!target) return;
      const out = { type: msg.type, from: ws._id, pc: msg.pc === 'recv' ? 'recv' : 'send' };
      if (msg.offer) out.offer = msg.offer;
      if (msg.answer) out.answer = msg.answer;
      if (msg.candidate) out.candidate = msg.candidate;
      send(target.ws, out);
    }
  });

  ws.on('close', () => removePeer(ws));
  ws.on('error', () => removePeer(ws));
});

// Heartbeat: drops dead sockets and keeps connections alive behind proxies such as Render's.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws._alive) { try { ws.terminate(); } catch {} removePeer(ws); continue; }
    ws._alive = false;
    try { ws.ping(); } catch {}
  }
}, HEARTBEAT_MS).unref();

setInterval(() => {
  const now = Date.now();
  for (const [room, r] of rooms) {
    if (r.peers.size === 0 || now - (r.lastActivity || now) > ROOM_TTL_MS) {
      for (const [, peer] of r.peers) {
        try { peer.ws.close(1000, 'Room expired'); } catch {}
      }
      rooms.delete(room);
    }
  }
}, 60_000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Screen Room listening on ${HOST}:${PORT}`);
});
