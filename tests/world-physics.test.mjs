import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CITY_BUILDINGS,
  HEROES,
  LIGHTING_MODES,
  MISSIONS,
  STUNT_RAMPS,
  VEHICLES_CONFIG,
  WEAPONS,
} from '../public/js/world-config.js';
import {
  advanceMissionProgress,
  buildOnlinePlayerPacket,
  computeBlastHits,
  getGroundHeightAt,
  resolveBuildingCollisions,
  segmentHitsCircleXZ,
} from '../public/js/world-physics.js';

test('all 13 heroes, Glock17 FBX, Anime Sedan GLB, and 3 lighting presets exist cleanly', () => {
  assert.equal(HEROES.length, 13);
  for (const h of HEROES) {
    const asset = h.modelUrl || h.fbxUrl;
    if (asset) {
      assert.ok(fs.existsSync(path.resolve('public', asset)), `Missing hero file ${asset}`);
    }
  }
  assert.ok(fs.existsSync(path.resolve('public', VEHICLES_CONFIG.sedan.glbUrl)));
  assert.ok(fs.existsSync(path.resolve('public', WEAPONS.glock.fbxUrl)));
  assert.ok(fs.existsSync(path.resolve('public/assets/props/drink_machine.obj')));
  assert.ok(LIGHTING_MODES.day && LIGHTING_MODES.sunset && LIGHTING_MODES.night);
});

test('building collisions keep player outside skyscrapers and stunt ramps compute height slope', () => {
  const b = CITY_BUILDINGS[0];
  const pushed = resolveBuildingCollisions(b.x, b.z, 0.55);
  assert.ok(Math.abs(pushed.x - b.x) >= b.w * 0.5 || Math.abs(pushed.z - b.z) >= b.d * 0.5);

  const ramp = STUNT_RAMPS[0];
  assert.equal(getGroundHeightAt(0, 0), 0);
  assert.ok(getGroundHeightAt(ramp.x, ramp.z) > 1.0);
});

test('tank cannon blast falloff and bullet segment hit detection work accurately', () => {
  const targets = [
    { id: 1, x: 10, z: 10, alive: true },
    { id: 2, x: 14, z: 10, alive: true },
    { id: 3, x: 50, z: 50, alive: true },
  ];
  const hits = computeBlastHits(10, 10, 8, targets);
  assert.equal(hits.length, 2);
  assert.ok(hits[0].scale > hits[1].scale);
  assert.equal(segmentHitsCircleXZ(0, 0, 12, 0, 6, 0.4, 0.8), true);
  assert.equal(segmentHitsCircleXZ(0, 0, 12, 0, 6, 3.0, 0.8), false);
});

test('mission progress awards reward coins and multiplayer sync packet preserves state', () => {
  const m = { index: 0, progress: 0 };
  for (let i = 0; i < MISSIONS[0].target - 1; i += 1) {
    assert.equal(advanceMissionProgress(m, 'bot_ko', 1).completed, false);
  }
  const fin = advanceMissionProgress(m, 'bot_ko', 1);
  assert.equal(fin.completed, true);
  assert.equal(fin.reward, MISSIONS[0].rewardCoins);

  const pkt = buildOnlinePlayerPacket(
    'peer1',
    'Aarav',
    { heroId: 'mask_blue', x: 5, y: 0, z: -4, yaw: 1.2, speed: 9.2 },
    { kind: 'tank', yaw: 1.0, turretYaw: 2.3 },
    'ak47',
    'drive'
  );
  assert.equal(pkt.type, 'WORLD_STATE');
  assert.equal(pkt.vehicleKind, 'tank');
  assert.equal(pkt.turretYaw, 2.3);
});
