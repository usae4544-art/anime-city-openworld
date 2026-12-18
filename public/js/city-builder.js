import * as THREE from '../vendor/three/build/three.module.js';
import { FBXLoader } from '../vendor/three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from '../vendor/three/examples/jsm/loaders/OBJLoader.js';
import {
  BLENDER_ENV_ASSETS,
  CITY_BUILDINGS,
  STREET_LAMP_POSITIONS,
  STUNT_RAMPS,
  VEHICLES_CONFIG,
  VENDING_SPOTS,
  WEAPONS,
  WORLD_RADIUS,
} from './world-config.js';

const cachedAssets = new Map();

function loadGlbNormalized(url, targetLen, scaleMode = 'xz') {
  const key = `glb:${url}:${targetLen}:${scaleMode}`;
  if (!cachedAssets.has(key)) {
    const p = new Promise((res, rej) => {
      new GLTFLoader().load(
        url,
        (gltf) => {
          const m = gltf.scene;
          const b = new THREE.Box3().setFromObject(m);
          const sz = b.getSize(new THREE.Vector3());
          let denom = Math.max(sz.x, sz.z, 0.01);
          if (scaleMode === 'height') denom = Math.max(sz.y, 0.01);
          else if (scaleMode === 'max') denom = Math.max(sz.x, sz.y, sz.z, 0.01);
          const s = targetLen / denom;
          m.scale.setScalar(s);
          const sb = new THREE.Box3().setFromObject(m);
          const c = sb.getCenter(new THREE.Vector3());
          m.position.set(-c.x, scaleMode === 'max' ? -c.y : -sb.min.y, -c.z);
          res(m);
        },
        undefined,
        rej
      );
    });
    cachedAssets.set(key, p);
  }
  return cachedAssets.get(key).then((tpl) => {
    const clone = tpl.clone(true);
    clone.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });
    return clone;
  });
}

function makeBuildingWindowTexture(accentColor) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 16; y < 496; y += 34) {
    for (let x = 14; x < 242; x += 38) {
      const lit = ((x * 7 + y * 13) % 5) !== 0;
      ctx.fillStyle = lit ? accentColor : '#0f172a';
      ctx.fillRect(x, y, 26, 20);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 256);

  // Asphalt grain
  for (let i = 0; i < 600; i += 1) {
    ctx.fillStyle = i % 2 ? '#334155' : '#0f172a';
    ctx.fillRect((i * 73) % 256, (i * 137) % 256, 2, 2);
  }
  // Center dashed yellow highway markings
  ctx.fillStyle = '#facc15';
  ctx.fillRect(124, 14, 8, 86);
  ctx.fillRect(124, 142, 8, 86);

  // Crisp white side lane edges
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(10, 0, 5, 256);
  ctx.fillRect(241, 0, 5, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeParkGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#256038';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 550; i += 1) {
    ctx.fillStyle = i % 3 === 0 ? '#4ade80' : '#166534';
    ctx.globalAlpha = 0.28;
    ctx.fillRect((i * 53) % 256, (i * 97) % 256, 4, 8);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDynamicSkyDome() {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(240, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, fog: false })
  );

  function setColors(topHex, midHex, botHex) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, topHex);
    grad.addColorStop(0.45, midHex);
    grad.addColorStop(0.85, botHex);
    grad.addColorStop(1.0, botHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 256);
    tex.needsUpdate = true;
  }

  return { mesh, setColors };
}

export function buildOpenWorldCity(worldRoot) {
  const lampMats = [];
  const lampPoolMats = [];
  const windowMats = [];
  const cloudMeshes = [];

  // 1. Vibrant Base Ground (Grass + Concrete Plaza + Ocean Perimeter)
  const grassTex = makeParkGrassTexture();
  const baseFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_RADIUS * 2.1, WORLD_RADIUS * 2.1),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.88 })
  );
  baseFloor.rotation.x = -Math.PI / 2;
  baseFloor.receiveShadow = true;
  worldRoot.add(baseFloor);

  // Surrounding Ocean Water Ring
  const water = new THREE.Mesh(
    new THREE.RingGeometry(WORLD_RADIUS * 1.03, WORLD_RADIUS * 2.4, 48),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.2, metalness: 0.35 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.25;
  worldRoot.add(water);

  // Downtown Concrete Plaza Deck
  const plaza = new THREE.Mesh(
    new THREE.PlaneGeometry(132, 132),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.82 })
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.01;
  plaza.receiveShadow = true;
  worldRoot.add(plaza);

  // 2. Main Cross Highways + Outer Ring Boulevard
  const roadTexV = makeRoadTexture();
  roadTexV.repeat.set(1, 14);
  const roadTexH = makeRoadTexture();
  roadTexH.repeat.set(1, 14);

  const roadNS = new THREE.Mesh(
    new THREE.PlaneGeometry(14, WORLD_RADIUS * 1.92),
    new THREE.MeshStandardMaterial({ map: roadTexV, roughness: 0.72 })
  );
  roadNS.rotation.x = -Math.PI / 2;
  roadNS.position.y = 0.02;
  roadNS.receiveShadow = true;
  worldRoot.add(roadNS);

  const roadEW = new THREE.Mesh(
    new THREE.PlaneGeometry(14, WORLD_RADIUS * 1.92),
    new THREE.MeshStandardMaterial({ map: roadTexH, roughness: 0.72 })
  );
  roadEW.rotation.x = -Math.PI / 2;
  roadEW.rotation.z = Math.PI / 2;
  roadEW.position.y = 0.025;
  roadEW.receiveShadow = true;
  worldRoot.add(roadEW);

  // Outer Perimeter Ring Road
  const ringRoad = new THREE.Mesh(
    new THREE.RingGeometry(74, 86, 48),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.76 })
  );
  ringRoad.rotation.x = -Math.PI / 2;
  ringRoad.position.y = 0.018;
  ringRoad.receiveShadow = true;
  worldRoot.add(ringRoad);

  // Central Plaza Neon Circle
  const centerCircle = new THREE.Mesh(
    new THREE.CircleGeometry(10.5, 32),
    new THREE.MeshStandardMaterial({ color: 0x1e3a8a, emissive: 0x0284c7, emissiveIntensity: 0.25, roughness: 0.5 })
  );
  centerCircle.rotation.x = -Math.PI / 2;
  centerCircle.position.y = 0.03;
  worldRoot.add(centerCircle);

  // 3. Skyscrapers with Lit Night Windows & Neon Rooftop Trims
  const paletteColors = {
    cyan: '#38bdf8',
    pink: '#f472b6',
    gold: '#fde047',
    military: '#4ade80',
  };
  const paletteHex = {
    cyan: 0x38bdf8,
    pink: 0xf472b6,
    gold: 0xfacc15,
    military: 0x22c55e,
  };

  CITY_BUILDINGS.forEach((b) => {
    const winTex = makeBuildingWindowTexture(paletteColors[b.palette] || '#38bdf8');
    const wallMat = new THREE.MeshStandardMaterial({
      map: winTex,
      emissiveMap: winTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.2,
      roughness: 0.45,
    });
    windowMats.push(wallMat);

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), wallMat);
    mesh.position.set(b.x, b.h * 0.5, b.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    worldRoot.add(mesh);

    const roofTrim = new THREE.Mesh(
      new THREE.BoxGeometry(b.w + 0.5, 0.7, b.d + 0.5),
      new THREE.MeshStandardMaterial({
        color: paletteHex[b.palette] || 0x38bdf8,
        emissive: paletteHex[b.palette] || 0x38bdf8,
        emissiveIntensity: 0.7,
      })
    );
    roofTrim.position.set(b.x, b.h + 0.35, b.z);
    worldRoot.add(roofTrim);
  });

  // 4. Anime Billboards Using User Portraits (Candy Girl + Headphone Girl!)
  const texLoader = new THREE.TextureLoader();
  const billboardSpecs = [
    { x: -16.5, z: -18, ry: Math.PI * 0.2, img: './assets/images/anime-hero-banner.jpg' },
    { x: 16.5, z: -18, ry: -Math.PI * 0.2, img: './assets/images/candy-girl.jpg' },
  ];
  billboardSpecs.forEach((bb) => {
    const t = texLoader.load(bb.img);
    t.colorSpace = THREE.SRGBColorSpace;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 6, 8), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    pole.position.set(bb.x, 3, bb.z);
    worldRoot.add(pole);

    const board = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 4.0, 0.3),
      new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.35 })
    );
    board.position.set(bb.x, 6.2, bb.z);
    board.rotation.y = bb.ry;
    worldRoot.add(board);
    windowMats.push(board.material);
  });

  // 5. Glowing City Street Lamps along Roads ("and sab ligh")
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 });
  STREET_LAMP_POSITIONS.forEach(([lx, lz]) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 6.2, 8), poleMat);
    pole.position.set(lx, 3.1, lz);
    pole.castShadow = true;
    worldRoot.add(pole);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 0.4,
    });
    lampMats.push(bulbMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), bulbMat);
    bulb.position.set(lx, 6.35, lz);
    worldRoot.add(bulb);

    // Warm light pool decal projected on street below lamp (ultra-fast GPU fake GI!)
    const poolMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
    });
    lampPoolMats.push(poolMat);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(4.4, 18), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(lx, 0.035, lz);
    worldRoot.add(pool);
  });

  // 6. Stunt Jump Ramps
  const rampMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.25,
    roughness: 0.4,
  });
  STUNT_RAMPS.forEach((r) => {
    const rampGeo = new THREE.BoxGeometry(r.w, 0.4, r.l);
    const ramp = new THREE.Mesh(rampGeo, rampMat);
    const slopeAng = Math.atan2(r.h, r.l);
    ramp.position.set(r.x, r.h * 0.42, r.z);
    if (r.dir === 'north') ramp.rotation.x = slopeAng;
    else if (r.dir === 'west') {
      ramp.rotation.y = Math.PI / 2;
      ramp.rotation.x = slopeAng;
    } else if (r.dir === 'east') {
      ramp.rotation.y = -Math.PI / 2;
      ramp.rotation.x = slopeAng;
    }
    ramp.receiveShadow = true;
    worldRoot.add(ramp);
  });

  // 7. Outer Evergreen Pine Park + Mountains + Drifting Clouds
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.78 });
  for (let i = 0; i < 48; i += 1) {
    const ang = (i / 48) * Math.PI * 2;
    const rad = 89 + (i % 4) * 5;
    const tx = Math.cos(ang) * rad;
    const tz = Math.sin(ang) * rad;
    if (Math.abs(tx) < 10 || Math.abs(tz) < 10) continue; // keep highway clear
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 2.4, 6), trunkMat);
    trunk.position.set(tx, 1.2, tz);
    worldRoot.add(trunk);

    const cone1 = new THREE.Mesh(new THREE.ConeGeometry(2.3, 4.6, 7), leafMat);
    cone1.position.set(tx, 4.1, tz);
    cone1.castShadow = true;
    worldRoot.add(cone1);
    const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.8, 7), leafMat);
    cone2.position.set(tx, 6.2, tz);
    worldRoot.add(cone2);
  }

  // Mountains beyond ocean ring
  const mtnMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 });
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * Math.PI * 2;
    const dist = WORLD_RADIUS + 42 + (i % 3) * 14;
    const h = 24 + (i % 4) * 10;
    const m = new THREE.Mesh(new THREE.ConeGeometry(14 + (i % 3) * 4, h, 6), mtnMat);
    m.position.set(Math.cos(a) * dist, h * 0.45, Math.sin(a) * dist);
    worldRoot.add(m);
  }

  // Drifting Fluffy Clouds
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, fog: false });
  for (let i = 0; i < 12; i += 1) {
    const cg = new THREE.Group();
    const ang = (i / 12) * Math.PI * 2;
    const rad = 75 + (i % 4) * 18;
    cg.position.set(Math.cos(ang) * rad, 36 + (i % 3) * 6, Math.sin(ang) * rad);
    for (let k = 0; k < 3; k += 1) {
      const p = new THREE.Mesh(new THREE.DodecahedronGeometry(4.2 - k * 0.7, 1), cloudMat);
      p.position.set((k - 1) * 3.5, (k % 2) * 1.1, 0);
      p.scale.set(1.5, 0.7, 1.0);
      cg.add(p);
    }
    worldRoot.add(cg);
    cloudMeshes.push({ mesh: cg, angle: ang, rad, speed: 0.014 + (i % 3) * 0.005 });
  }

  // 8. Real Uploaded Drink Vending Machines (.OBJ) in Downtown Plaza!
  new OBJLoader().load(
    './assets/props/drink_machine.obj',
    (obj) => {
      const b = new THREE.Box3().setFromObject(obj);
      const sz = b.getSize(new THREE.Vector3());
      const sc = 2.15 / Math.max(sz.y, 0.01);
      obj.scale.setScalar(sc);
      const sb = new THREE.Box3().setFromObject(obj);
      const c = sb.getCenter(new THREE.Vector3());
      obj.position.set(-c.x, -sb.min.y, -c.z);
      const vendMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.45,
        roughness: 0.35,
      });
      obj.traverse((ch) => {
        if (ch.isMesh) {
          ch.castShadow = true;
          ch.material = vendMat;
        }
      });
      VENDING_SPOTS.forEach((sp) => {
        const wrap = new THREE.Group();
        wrap.add(obj.clone(true));
        wrap.position.set(sp.x, 0.02, sp.z);
        wrap.rotation.y = sp.rotY;
        worldRoot.add(wrap);
      });
    },
    undefined,
    () => {}
  );

  // 9. Real Blender 5.0.1 Open-World Environment Integration (Fir Trees, Grass, LightPack, Laptop, Headphones, SF Skyline)
  loadGlbNormalized(BLENDER_ENV_ASSETS.firTree, 8.6, 'height')
    .then((treeTpl) => {
      for (let i = 0; i < 24; i += 1) {
        const ang = (i / 24) * Math.PI * 2 + 0.13;
        const rad = 92 + (i % 3) * 4.5;
        const tx = Math.cos(ang) * rad;
        const tz = Math.sin(ang) * rad;
        if (Math.abs(tx) < 11 || Math.abs(tz) < 11) continue;
        const tClone = treeTpl.clone(true);
        tClone.position.set(tx, 0, tz);
        tClone.rotation.y = i * 1.1;
        worldRoot.add(tClone);
      }
    })
    .catch(() => {});

  loadGlbNormalized(BLENDER_ENV_ASSETS.grass, 0.72, 'height')
    .then((grassTpl) => {
      for (let i = 0; i < 28; i += 1) {
        const ang = (i / 28) * Math.PI * 2;
        const rad = 84 + (i % 4) * 3.8;
        const gx = Math.cos(ang) * rad;
        const gz = Math.sin(ang) * rad;
        if (Math.abs(gx) < 11 || Math.abs(gz) < 11) continue;
        const gClone = grassTpl.clone(true);
        gClone.position.set(gx, 0, gz);
        gClone.rotation.y = i * 0.7;
        worldRoot.add(gClone);
      }
    })
    .catch(() => {});

  loadGlbNormalized(BLENDER_ENV_ASSETS.lightPack, 5.2, 'height')
    .then((lampTpl) => {
      [[-11.5, -18.5], [11.5, -18.5], [-11.5, 18.5], [11.5, 18.5]].forEach(([lx, lz], idx) => {
        const lp = lampTpl.clone(true);
        lp.position.set(lx, 0, lz);
        lp.rotation.y = idx % 2 === 0 ? 0 : Math.PI;
        worldRoot.add(lp);
      });
    })
    .catch(() => {});

  // Cyber Plaza Lounge Pedestals showcasing Real Blender Dell Laptop & Headphones
  const pedestalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.35 });
  const deskLeft = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.92, 1.0), pedestalMat);
  deskLeft.position.set(-13.5, 0.46, -16.8);
  worldRoot.add(deskLeft);
  const deskRight = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.92, 1.0), pedestalMat);
  deskRight.position.set(13.5, 0.46, -16.8);
  worldRoot.add(deskRight);

  loadGlbNormalized(BLENDER_ENV_ASSETS.laptop, 0.68, 'max')
    .then((laptop) => {
      laptop.position.set(-13.5, 1.08, -16.8);
      laptop.rotation.y = Math.PI * 0.18;
      worldRoot.add(laptop);
    })
    .catch(() => {});

  loadGlbNormalized(BLENDER_ENV_ASSETS.phone, 0.72, 'height')
    .then((headphones) => {
      headphones.position.set(13.5, 0.96, -16.8);
      headphones.rotation.y = -Math.PI * 0.25;
      worldRoot.add(headphones);
    })
    .catch(() => {});

  // Scenic San Francisco Coastal Skyline across Northern Harbor Horizon
  loadGlbNormalized(BLENDER_ENV_ASSETS.citySf, 175, 'xz')
    .then((sfCity) => {
      sfCity.position.set(0, -0.4, -155);
      sfCity.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = false;
          c.receiveShadow = true;
        }
      });
      worldRoot.add(sfCity);
    })
    .catch(() => {});

  return { lampMats, lampPoolMats, windowMats, cloudMeshes };
}

export function buildWeaponMesh(weaponId) {
  const holder = new THREE.Group();
  if (weaponId === 'fist') return holder;

  if (weaponId === 'glock') {
    const key = 'fbx:glock17';
    if (!cachedAssets.has(key)) {
      const p = new Promise((res, rej) => {
        new FBXLoader().load(
          './assets/weapons/glock17.fbx',
          (fbx) => {
            const b = new THREE.Box3().setFromObject(fbx);
            const sz = b.getSize(new THREE.Vector3());
            const s = 0.34 / Math.max(sz.x, sz.y, sz.z, 0.01);
            fbx.scale.setScalar(s);
            const sb = new THREE.Box3().setFromObject(fbx);
            const c = sb.getCenter(new THREE.Vector3());
            fbx.position.set(-c.x, -c.y, -c.z);
            const gunMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.32 });
            fbx.traverse((ch) => {
              if (ch.isMesh) ch.material = gunMat;
            });
            res(fbx);
          },
          undefined,
          rej
        );
      });
      cachedAssets.set(key, p);
    }
    cachedAssets.get(key).then((g) => {
      const clone = g.clone(true);
      clone.rotation.x = Math.PI * 0.5;
      holder.add(clone);
    }).catch(() => {});
    return holder;
  }

  if (weaponId === 'ak47' || weaponId === 'mp40') {
    const wCfg = WEAPONS[weaponId];
    const targetLen = weaponId === 'mp40' ? 0.64 : 0.80;
    const tempBlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.14, targetLen * 0.7),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.35 })
    );
    holder.add(tempBlock);
    if (wCfg?.glbUrl) {
      loadGlbNormalized(wCfg.glbUrl, targetLen, 'max')
        .then((gun) => {
          holder.remove(tempBlock);
          holder.add(gun);
        })
        .catch(() => {});
    }
    holder.rotation.x = Math.PI * 0.5;
    return holder;
  }

  return holder;
}

export function buildVehicleVisual(veh) {
  const root = new THREE.Group();
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Glowing Front Headlight Beams (scale intensity cleanly in Night Mode!)
  const makeBeams = (zOffset = 2.4) => {
    const beamGrp = new THREE.Group();
    [-0.7, 0.7].forEach((bx) => {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), headlightMat);
      bulb.position.set(bx, 0.68, zOffset);
      beamGrp.add(bulb);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 13, 14, 1, true), beamMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(bx, 0.58, zOffset + 6.5);
      beamGrp.add(cone);
    });
    return beamGrp;
  };

  let turretGrp = null;
  let seatMount = new THREE.Group();
  seatMount.position.set(0, 0.72, 0.1);

  if (veh.kind === 'sedan' || veh.kind === 'corvette' || veh.kind === 'sport') {
    const cfg = VEHICLES_CONFIG[veh.kind];
    const bodyColors = {
      sedan: 0x1e3a8a,
      corvette: 0x1d4ed8,
      sport: 0xb91c1c,
    };
    const neonColors = {
      sedan: 0x38bdf8,
      corvette: 0x60a5fa,
      sport: 0xf87171,
    };
    // Instant temporary silhouette while GLB resolves cleanly
    const tempBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 1.0, 4.5),
      new THREE.MeshStandardMaterial({ color: bodyColors[veh.kind] || 0x1e3a8a, metalness: 0.7, roughness: 0.25 })
    );
    tempBox.position.y = 0.62;
    root.add(tempBox);

    loadGlbNormalized(cfg.glbUrl, cfg.targetLength)
      .then((carMesh) => {
        root.remove(tempBox);
        root.add(carMesh);
      })
      .catch(() => {});

    const neonPad = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 5.0),
      new THREE.MeshBasicMaterial({
        color: neonColors[veh.kind] || 0x38bdf8,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    neonPad.rotation.x = -Math.PI / 2;
    neonPad.position.y = 0.04;
    root.add(neonPad);
    root.add(makeBeams(2.35));
    seatMount.position.set(0, 0.58, 0.0);
  } else if (veh.kind === 'cascavel') {
    const cfg = VEHICLES_CONFIG.cascavel;
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x3f4d28, roughness: 0.55, metalness: 0.35 });
    const tempHull = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 5.0), armorMat);
    tempHull.position.y = 0.9;
    root.add(tempHull);

    loadGlbNormalized(cfg.glbUrl, cfg.targetLength)
      .then((tankMesh) => {
        root.remove(tempHull);
        root.add(tankMesh);
      })
      .catch(() => {});

    root.add(makeBeams(2.55));
    seatMount.position.set(0, 2.05, -0.1);
  } else if (veh.kind === 'tank') {
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.55, metalness: 0.42 });
    const darkArmor = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.5 });

    // Heavy Armored Hull
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.15, 5.2), armorMat);
    hull.position.y = 0.85;
    hull.castShadow = true;
    hull.receiveShadow = true;
    root.add(hull);

    // Dual Caterpillar Tracks
    [-1.65, 1.65].forEach((tx) => {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.95, 5.5), darkArmor);
      track.position.set(tx, 0.48, 0);
      track.castShadow = true;
      root.add(track);
    });

    // Independent 360° Rotating Turret + Long Heavy Cannon Barrel!
    turretGrp = new THREE.Group();
    turretGrp.position.set(0, 1.72, -0.1);
    const turretHead = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.82, 2.5), armorMat);
    turretHead.castShadow = true;
    turretGrp.add(turretHead);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 3.8, 12), darkArmor);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.05, 2.4);
    barrel.castShadow = true;
    turretGrp.add(barrel);

    // Muzzle ring
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.35, 12), armorMat);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 0.05, 4.2);
    turretGrp.add(muzzle);

    // Commander sits visibly at top open hatch!
    seatMount.position.set(0, 0.48, -0.2);
    turretGrp.add(seatMount);

    root.add(turretGrp);
    root.add(makeBeams(2.65));
  } else {
    // Sleek Crimson R8 Sports Coupe
    const paintMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.72, roughness: 0.22 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.1 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.68, 4.5), paintMat);
    body.position.y = 0.56;
    body.castShadow = true;
    root.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.55, 2.0), glassMat);
    cabin.position.set(0, 1.05, -0.15);
    root.add(cabin);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.45), wheelMat);
    wing.position.set(0, 1.08, -2.05);
    root.add(wing);

    [[-1.08, 1.4], [1.08, 1.4], [-1.08, -1.4], [1.08, -1.4]].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 14), wheelMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, 0.4, wz);
      root.add(w);
    });

    root.add(makeBeams(2.28));
    seatMount.position.set(0, 0.55, 0.0);
  }

  if (veh.kind !== 'tank') {
    root.add(seatMount);
  }

  return { root, turretGrp, seatMount, beamMat };
}
