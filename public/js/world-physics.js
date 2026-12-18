import { CITY_BUILDINGS, MISSIONS, STUNT_RAMPS, WORLD_RADIUS } from './world-config.js';

export function resolveBuildingCollisions(x, z, radius, buildings = CITY_BUILDINGS, maxRange = WORLD_RADIUS) {
  let nx = Math.max(-maxRange + radius, Math.min(maxRange - radius, x));
  let nz = Math.max(-maxRange + radius, Math.min(maxRange - radius, z));

  for (const b of buildings) {
    const halfW = b.w * 0.5 + radius;
    const halfD = b.d * 0.5 + radius;
    const dx = nx - b.x;
    const dz = nz - b.z;
    if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
      const penX = halfW - Math.abs(dx);
      const penZ = halfD - Math.abs(dz);
      if (penX < penZ) {
        nx += dx >= 0 ? penX : -penX;
      } else {
        nz += dz >= 0 ? penZ : -penZ;
      }
    }
  }
  return { x: nx, z: nz };
}

export function getGroundHeightAt(x, z, ramps = STUNT_RAMPS) {
  let h = 0;
  for (const r of ramps) {
    const rx = x - r.x;
    const rz = z - r.z;
    const hw = r.w * 0.5;
    const hl = r.l * 0.5;
    if (Math.abs(rx) <= hw && Math.abs(rz) <= hl) {
      let t = 0;
      if (r.dir === 'north') t = (hl - rz) / r.l;
      else if (r.dir === 'south') t = (hl + rz) / r.l;
      else if (r.dir === 'east') t = (hw + rx) / r.w;
      else if (r.dir === 'west') t = (hw - rx) / r.w;
      h = Math.max(h, Math.max(0, Math.min(1, t)) * r.h);
    }
  }
  return h;
}

export function computeBlastHits(bx, bz, blastRadius, targets) {
  const hits = [];
  for (const t of targets) {
    if (!t.alive) continue;
    const dist = Math.hypot(t.x - bx, t.z - bz);
    if (dist <= blastRadius) {
      const falloff = 1 - (dist / blastRadius) * 0.65;
      hits.push({ target: t, dist, scale: Math.max(0.25, falloff) });
    }
  }
  return hits;
}

export function segmentHitsCircleXZ(x1, z1, x2, z2, cx, cz, r) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(cx - x1, cz - z1) <= r;
  let t = ((cx - x1) * dx + (cz - z1) * dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const nx = x1 + t * dx;
  const nz = z1 + t * dz;
  return (nx - cx) * (nx - cx) + (nz - cz) * (nz - cz) <= r * r;
}

export function advanceMissionProgress(missionState, eventKind, amount = 1) {
  const cur = MISSIONS[missionState.index % MISSIONS.length];
  if (!cur) return { completed: false, reward: 0 };

  const matches =
    (cur.id === 'bots_5' && eventKind === 'bot_ko') ||
    (cur.id === 'crates_6' && eventKind === 'crate_break') ||
    (cur.id === 'tank_3' && eventKind === 'tank_shot');

  if (!matches) return { completed: false, reward: 0 };

  missionState.progress += amount;
  if (missionState.progress >= cur.target) {
    const reward = cur.rewardCoins;
    missionState.index += 1;
    missionState.progress = 0;
    return { completed: true, completedTitle: cur.title, reward };
  }
  return { completed: false, reward: 0 };
}

export function buildOnlinePlayerPacket(selfId, name, player, vehicle, weaponId, animName) {
  return {
    type: 'WORLD_STATE',
    peerId: selfId,
    name: String(name || 'Hero').slice(0, 14),
    heroId: player.heroId,
    x: Number(player.x.toFixed(2)),
    y: Number(player.y.toFixed(2)),
    z: Number(player.z.toFixed(2)),
    yaw: Number(player.yaw.toFixed(2)),
    speed: Number(player.speed.toFixed(1)),
    weaponId,
    anim: animName,
    vehicleKind: vehicle ? vehicle.kind : null,
    vehicleYaw: vehicle ? Number(vehicle.yaw.toFixed(2)) : 0,
    turretYaw: vehicle?.kind === 'tank' ? Number((vehicle.turretYaw || 0).toFixed(2)) : 0,
    ts: Date.now(),
  };
}
