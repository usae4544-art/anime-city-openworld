const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeUtf8String(str) {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function encodeRemainingLength(len) {
  const bytes = [];
  let x = len;
  do {
    let encodedByte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encodedByte |= 0x80;
    bytes.push(encodedByte);
  } while (x > 0);
  return new Uint8Array(bytes);
}

function buildPacket(headerByte, bodyParts) {
  let bodyLen = 0;
  for (const part of bodyParts) bodyLen += part.length;
  const remLenBytes = encodeRemainingLength(bodyLen);
  const packet = new Uint8Array(1 + remLenBytes.length + bodyLen);
  packet[0] = headerByte;
  packet.set(remLenBytes, 1);
  let offset = 1 + remLenBytes.length;
  for (const part of bodyParts) {
    packet.set(part, offset);
    offset += part.length;
  }
  return packet;
}

export function encodeConnect(clientId, keepAliveSec = 20) {
  const protocolName = encodeUtf8String('MQTT');
  const flags = new Uint8Array([
    0x04, // Protocol level 4 (MQTT 3.1.1)
    0x02, // Clean session
    (keepAliveSec >> 8) & 0xff,
    keepAliveSec & 0xff,
  ]);
  const clientBytes = encodeUtf8String(clientId);
  return buildPacket(0x10, [protocolName, flags, clientBytes]);
}

export function encodeSubscribe(packetId, topic) {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topicBytes = encodeUtf8String(topic);
  const qosByte = new Uint8Array([0x00]); // QoS 0
  return buildPacket(0x82, [idBytes, topicBytes, qosByte]);
}

export function encodePublish(topic, payloadStr, retain = false) {
  const topicBytes = encodeUtf8String(topic);
  const payloadBytes = textEncoder.encode(payloadStr);
  const header = retain ? 0x31 : 0x30;
  return buildPacket(header, [topicBytes, payloadBytes]);
}

export function encodePingReq() {
  return new Uint8Array([0xc0, 0x00]);
}

export function encodeDisconnect() {
  return new Uint8Array([0xe0, 0x00]);
}

/**
 * Parses as many complete MQTT 3.1.1 packets as possible from `buffer`.
 * Returns `{ packets: [...], rest: Uint8Array }`.
 */
export function parseMqttBuffer(buffer) {
  const packets = [];
  let offset = 0;

  while (offset < buffer.length) {
    if (offset + 2 > buffer.length) break;

    const firstByte = buffer[offset];
    const packetType = (firstByte >> 4) & 0x0f;
    const qos = (firstByte >> 1) & 0x03;

    let multiplier = 1;
    let remLen = 0;
    let idx = offset + 1;
    let hasAllLenBytes = false;

    while (idx < buffer.length) {
      const b = buffer[idx];
      idx += 1;
      remLen += (b & 0x7f) * multiplier;
      if ((b & 0x80) === 0) {
        hasAllLenBytes = true;
        break;
      }
      multiplier *= 128;
      if (multiplier > 128 * 128 * 128) {
        throw new Error('Malformed MQTT remaining length');
      }
    }

    if (!hasAllLenBytes) break;
    const totalLen = (idx - offset) + remLen;
    if (offset + totalLen > buffer.length) break;

    const bodyStart = idx;
    const bodyEnd = idx + remLen;

    if (packetType === 2 && remLen >= 2) {
      packets.push({
        type: 'CONNACK',
        sessionPresent: (buffer[bodyStart] & 0x01) === 1,
        returnCode: buffer[bodyStart + 1],
      });
    } else if (packetType === 3) {
      const topicLen = (buffer[bodyStart] << 8) | buffer[bodyStart + 1];
      const topicStart = bodyStart + 2;
      const topicEnd = topicStart + topicLen;
      let payloadStart = topicEnd;
      if (qos > 0) payloadStart += 2;
      const topic = textDecoder.decode(buffer.subarray(topicStart, topicEnd));
      const payload = textDecoder.decode(buffer.subarray(payloadStart, bodyEnd));
      packets.push({ type: 'PUBLISH', topic, payload });
    } else if (packetType === 9) {
      packets.push({ type: 'SUBACK' });
    } else if (packetType === 13) {
      packets.push({ type: 'PINGRESP' });
    } else {
      packets.push({ type: `TYPE_${packetType}` });
    }

    offset += totalLen;
  }

  return {
    packets,
    rest: buffer.subarray(offset),
  };
}

export function concatBytes(a, b) {
  if (!a || a.length === 0) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
