import {
  concatBytes,
  encodeConnect,
  encodeDisconnect,
  encodePingReq,
  encodePublish,
  encodeSubscribe,
  parseMqttBuffer,
} from './mqtt-codec.js';

export const DEFAULT_MQTT_BROKERS = [
  { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },
];

export function generatePairingCode() {
  const blocked = new Set(['123456', '654321', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999', '000000']);
  for (let i = 0; i < 20; i += 1) {
    let n = 0;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      n = 100000 + (arr[0] % 900000);
    } else {
      n = 100000 + Math.floor(Math.random() * 900000);
    }
    const code = String(n);
    if (!blocked.has(code)) return code;
  }
  return '492817';
}

export function normalizePairingCode(input) {
  return String(input || '').replace(/\D+/g, '').slice(0, 6);
}

export function formatPairingCode(code) {
  const clean = normalizePairingCode(code);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3)}`;
}

function makeSenderId() {
  const rnd = Math.random().toString(36).slice(2, 9);
  return `w_${Date.now().toString(36).slice(-4)}_${rnd}`;
}

function getLocalWsUrl() {
  if (typeof window === 'undefined' || !window.location) return null;
  const { protocol, host, hostname } = window.location;
  if (!host || !hostname) return null;
  if (hostname === 'appassets.androidplatform.net' || hostname === 'null') return null;
  if (hostname.endsWith('.github.io')) return null;
  if (protocol !== 'http:' && protocol !== 'https:') return null;
  const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${host}/ws`;
}

/**
 * Creates a cross-platform relay client over MQTT-over-WSS, local /ws, and BroadcastChannel.
 */
export function createRelayClient(options) {
  const {
    role, // 'host' | 'remote'
    code,
    topicPrefix = 'ludoking-antigem-v1',
    brokers = DEFAULT_MQTT_BROKERS,
    enableLocalWs = true,
    enableBroadcast = true,
    onMessage = () => {},
    onStatusChange = () => {},
  } = options;

  const isMesh = role === 'mesh' || role === 'online';
  const cleanCode = isMesh
    ? (String(code || 'GLOBAL1').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'GLOBAL1')
    : normalizePairingCode(code);
  const selfId = makeSenderId();
  const subTopic = isMesh
    ? `${topicPrefix}/mesh/${cleanCode}`
    : (role === 'host'
      ? `${topicPrefix}/${cleanCode}/cmd`
      : `${topicPrefix}/${cleanCode}/state`);
  const pubTopic = isMesh
    ? `${topicPrefix}/mesh/${cleanCode}`
    : (role === 'host'
      ? `${topicPrefix}/${cleanCode}/state`
      : `${topicPrefix}/${cleanCode}/cmd`);

  let closed = false;
  const seenMsgIds = new Set();
  const seenQueue = [];
  const mqttConns = [];
  let localWs = null;
  let localWsReady = false;
  let bc = null;
  let seq = 0;

  function markSeen(msgId) {
    if (!msgId) return false;
    if (seenMsgIds.has(msgId)) return true;
    seenMsgIds.add(msgId);
    seenQueue.push(msgId);
    if (seenQueue.length > 300) {
      const oldest = seenQueue.shift();
      seenMsgIds.delete(oldest);
    }
    return false;
  }

  function handleIncomingPayload(rawStr, transportLabel) {
    if (closed) return;
    try {
      const msg = JSON.parse(rawStr);
      if (!msg || typeof msg !== 'object') return;
      if (msg.senderId && msg.senderId === selfId) return;
      if (!msg.senderId && msg.from === role) return;
      if (msg._code && msg._code !== cleanCode) return;
      if (markSeen(msg.msgId)) return;
      onMessage(msg, transportLabel);
    } catch {
      // Ignore malformed frames
    }
  }

  function reportStatus() {
    if (closed) return;
    const activeMqtt = mqttConns.filter((c) => c.ready).map((c) => c.name);
    const transports = [];
    if (activeMqtt.length > 0) transports.push(...activeMqtt);
    if (localWsReady) transports.push('LocalWS');
    if (bc) transports.push('TabSync');
    onStatusChange({
      online: activeMqtt.length > 0 || localWsReady,
      transports,
    });
  }

  function startMqttConnection(broker, index) {
    const conn = {
      name: broker.name,
      url: broker.url,
      ws: null,
      ready: false,
      buf: new Uint8Array(0),
      pingTimer: null,
      retryTimer: null,
      packetId: 10 + index,
      failCount: 0,
    };
    mqttConns.push(conn);

    const connect = () => {
      if (closed || typeof WebSocket === 'undefined') return;
      try {
        const ws = new WebSocket(broker.url, ['mqtt']);
        ws.binaryType = 'arraybuffer';
        conn.ws = ws;
        conn.buf = new Uint8Array(0);
        conn.ready = false;

        const handshakeTimeout = setTimeout(() => {
          if (!conn.ready && ws.readyState !== 3) {
            try { ws.close(); } catch {}
          }
        }, 7000);

        ws.onopen = () => {
          if (closed) {
            ws.close();
            return;
          }
          ws.send(encodeConnect(`lk_${selfId.slice(-6)}_${Math.floor(Math.random() * 900 + 100)}`, 20));
        };

        ws.onmessage = (ev) => {
          if (closed) return;
          const chunk = ev.data instanceof ArrayBuffer
            ? new Uint8Array(ev.data)
            : new Uint8Array(ev.data);
          conn.buf = concatBytes(conn.buf, chunk);

          let parsed;
          try {
            parsed = parseMqttBuffer(conn.buf);
          } catch {
            ws.close();
            return;
          }
          conn.buf = parsed.rest;

          for (const pkt of parsed.packets) {
            if (pkt.type === 'CONNACK') {
              clearTimeout(handshakeTimeout);
              if (pkt.returnCode === 0) {
                conn.failCount = 0;
                conn.packetId = (conn.packetId % 60000) + 1;
                ws.send(encodeSubscribe(conn.packetId, subTopic));
                conn.ready = true;
                reportStatus();
                clearInterval(conn.pingTimer);
                conn.pingTimer = setInterval(() => {
                  if (ws.readyState === 1) ws.send(encodePingReq());
                }, 12000);
              } else {
                ws.close();
              }
            } else if (pkt.type === 'PUBLISH') {
              handleIncomingPayload(pkt.payload, broker.name);
            }
          }
        };

        ws.onerror = () => {};

        ws.onclose = () => {
          clearTimeout(handshakeTimeout);
          clearInterval(conn.pingTimer);
          conn.ready = false;
          reportStatus();
          if (!closed) {
            conn.failCount = Math.min(4, conn.failCount + 1);
            clearTimeout(conn.retryTimer);
            conn.retryTimer = setTimeout(connect, Math.min(12000, 2500 * conn.failCount));
          }
        };
      } catch {
        if (!closed) {
          conn.retryTimer = setTimeout(connect, 3500);
        }
      }
    };

    connect();
  }

  function startLocalWs() {
    if (!enableLocalWs || typeof WebSocket === 'undefined') return;
    const url = getLocalWsUrl();
    if (!url) return;

    const connect = () => {
      if (closed) return;
      try {
        const ws = new WebSocket(url);
        localWs = ws;
        ws.onopen = () => {
          if (closed) {
            ws.close();
            return;
          }
          ws.send(JSON.stringify({ kind: 'JOIN', room: `${topicPrefix}_${cleanCode}`, role }));
          localWsReady = true;
          reportStatus();
        };
        ws.onmessage = (ev) => {
          handleIncomingPayload(String(ev.data || ''), 'LocalWS');
        };
        ws.onerror = () => {};
        ws.onclose = () => {
          localWsReady = false;
          reportStatus();
          if (!closed) setTimeout(connect, 3000);
        };
      } catch {
        // Ignore
      }
    };

    connect();
  }

  if (enableBroadcast && typeof BroadcastChannel !== 'undefined') {
    bc = new BroadcastChannel(`${topicPrefix}-${cleanCode}`);
    bc.onmessage = (ev) => {
      handleIncomingPayload(typeof ev.data === 'string' ? ev.data : JSON.stringify(ev.data), 'TabSync');
    };
  }

  startLocalWs();
  brokers.forEach((b, idx) => startMqttConnection(b, idx));
  reportStatus();

  return {
    code: cleanCode,
    selfId,
    send(payloadObj) {
      if (closed) return false;
      seq += 1;
      const envelope = {
        ...payloadObj,
        from: role,
        senderId: selfId,
        _code: cleanCode,
        msgId: `${selfId}_${Date.now().toString(36)}_${seq}`,
        ts: Date.now(),
      };
      const raw = JSON.stringify(envelope);

      let sentAny = false;
      for (const conn of mqttConns) {
        if (conn.ready && conn.ws && conn.ws.readyState === 1) {
          conn.ws.send(encodePublish(pubTopic, raw, false));
          sentAny = true;
        }
      }
      if (localWsReady && localWs && localWs.readyState === 1) {
        localWs.send(JSON.stringify({ kind: 'RELAY', room: `${topicPrefix}_${cleanCode}`, payload: raw }));
        sentAny = true;
      }
      if (bc) {
        try {
          bc.postMessage(raw);
          sentAny = true;
        } catch {}
      }
      return sentAny;
    },
    isOnline() {
      return mqttConns.some((c) => c.ready) || localWsReady;
    },
    close() {
      closed = true;
      for (const conn of mqttConns) {
        clearInterval(conn.pingTimer);
        clearTimeout(conn.retryTimer);
        if (conn.ws) {
          try {
            if (conn.ready && conn.ws.readyState === 1) {
              conn.ws.send(encodeDisconnect());
            }
            conn.ws.close();
          } catch {}
        }
      }
      if (localWs) {
        try { localWs.close(); } catch {}
      }
      if (bc) {
        try { bc.close(); } catch {}
      }
    },
  };
}
