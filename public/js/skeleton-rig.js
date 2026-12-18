import * as THREE from '../vendor/three/build/three.module.js';
import { FBXLoader } from '../vendor/three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';

const cachedRawGlbs = new Map();
let cachedSophiaFbx = null;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createHumanoidBones(H = 1.95) {
  const hips = new THREE.Bone();
  hips.name = 'hips';
  hips.position.set(0, 0.482 * H, 0);

  const spine = new THREE.Bone();
  spine.name = 'spine';
  spine.position.set(0, 0.155 * H, 0);
  hips.add(spine);

  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 0.145 * H, 0);
  spine.add(head);

  const thighL = new THREE.Bone();
  thighL.name = 'thighL';
  thighL.position.set(-0.056 * H, -0.01 * H, 0);
  hips.add(thighL);

  const shinL = new THREE.Bone();
  shinL.name = 'shinL';
  shinL.position.set(0, -0.225 * H, 0);
  thighL.add(shinL);

  const thighR = new THREE.Bone();
  thighR.name = 'thighR';
  thighR.position.set(0.056 * H, -0.01 * H, 0);
  hips.add(thighR);

  const shinR = new THREE.Bone();
  shinR.name = 'shinR';
  shinR.position.set(0, -0.225 * H, 0);
  thighR.add(shinR);

  const armL = new THREE.Bone();
  armL.name = 'armL';
  armL.position.set(-0.115 * H, 0.105 * H, 0);
  spine.add(armL);

  const forearmL = new THREE.Bone();
  forearmL.name = 'forearmL';
  forearmL.position.set(-0.02 * H, -0.135 * H, 0);
  armL.add(forearmL);

  const armR = new THREE.Bone();
  armR.name = 'armR';
  armR.position.set(0.115 * H, 0.105 * H, 0);
  spine.add(armR);

  const forearmR = new THREE.Bone();
  forearmR.name = 'forearmR';
  forearmR.position.set(0.02 * H, -0.135 * H, 0);
  armR.add(forearmR);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.13 * H, 0.03 * H);
  forearmR.add(weaponMount);

  const list = [hips, spine, head, thighL, shinL, thighR, shinR, armL, forearmL, armR, forearmR];
  const bones = {
    hips,
    spine,
    head,
    thighL,
    shinL,
    thighR,
    shinR,
    armL,
    forearmL,
    armR,
    forearmR,
  };
  return { list, bones, weaponMount };
}

function attachSkinAttributes(geometry, H = 1.95) {
  const posAttr = geometry.attributes.position;
  const count = posAttr.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  for (let i = 0; i < count; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const ny = Math.max(0, Math.min(1, y / H));
    const absX = Math.abs(x);

    // 4 slots initialized to root hips
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let w0 = 0;
    let w1 = 0;
    let w2 = 0;
    let w3 = 0;

    if (ny < 0.49) {
      // Lower body: Hips + Left/Right Thigh & Shin with smooth center seam & knee blend
      const seamFactor = smoothstep(0.015 * H, 0.045 * H, absX);
      const waistToHip = smoothstep(0.39, 0.49, ny);
      const kneeFactor = 1.0 - smoothstep(0.18, 0.30, ny);
      const thighIdx = x < 0 ? 3 : 5;
      const shinIdx = x < 0 ? 4 : 6;

      const hipW = Math.max(1 - seamFactor, waistToHip * 0.65);
      const legRem = Math.max(0, 1 - hipW);
      b0 = 0;
      w0 = hipW;
      b1 = thighIdx;
      w1 = legRem * (1 - kneeFactor);
      b2 = shinIdx;
      w2 = legRem * kneeFactor;
    } else if (ny >= 0.77) {
      // Upper Neck / Head + Shoulder ends
      const armSide = absX > 0.16 * H ? smoothstep(0.16 * H, 0.22 * H, absX) : 0;
      const headBlend = smoothstep(0.77, 0.85, ny) * (1 - armSide);
      b0 = 1;
      w0 = Math.max(0, 1 - headBlend - armSide);
      b1 = 2;
      w1 = headBlend;
      b2 = x < 0 ? 7 : 9;
      w2 = armSide;
    } else {
      // Torso (ny 0.49..0.77) + Arms outside shoulder width (handles both A-pose and wide T-pose)
      const armFactor = smoothstep(0.105 * H, 0.165 * H, absX) * (1 - smoothstep(0.74, 0.81, ny));
      const hipToSpine = smoothstep(0.49, 0.60, ny);
      const wideArm = smoothstep(0.21 * H, 0.29 * H, absX);
      const elbowBlend = Math.max(1.0 - smoothstep(0.56, 0.65, ny), wideArm);
      const armIdx = x < 0 ? 7 : 9;
      const forearmIdx = x < 0 ? 8 : 10;

      const torsoWeight = 1 - armFactor;
      b0 = 0;
      w0 = torsoWeight * (1 - hipToSpine);
      b1 = 1;
      w1 = torsoWeight * hipToSpine;
      b2 = armIdx;
      w2 = armFactor * (1 - elbowBlend);
      b3 = forearmIdx;
      w3 = armFactor * elbowBlend;
    }

    const sum = w0 + w1 + w2 + w3 || 1;
    const o = i * 4;
    skinIndices[o] = b0;
    skinIndices[o + 1] = b1;
    skinIndices[o + 2] = b2;
    skinIndices[o + 3] = b3;
    skinWeights[o] = w0 / sum;
    skinWeights[o + 1] = w1 / sum;
    skinWeights[o + 2] = w2 / sum;
    skinWeights[o + 3] = w3 / sum;
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

export function loadAutoRiggedHero(url, targetHeight = 1.95) {
  if (!cachedRawGlbs.has(url)) {
    const loader = new GLTFLoader();
    const prom = new Promise((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          let rawBox = new THREE.Box3().setFromObject(gltf.scene);
          let size = rawBox.getSize(new THREE.Vector3());
          // Auto-align models exported sideways (+X facing) so they face +Z
          if (size.z > size.x * 1.35) {
            gltf.scene.rotation.y = -Math.PI * 0.5;
            gltf.scene.updateMatrixWorld(true);
            rawBox = new THREE.Box3().setFromObject(gltf.scene);
            size = rawBox.getSize(new THREE.Vector3());
          }
          const scale = targetHeight / Math.max(size.y, 0.01);
          const isTPose = size.x / Math.max(size.y, 0.01) > 0.54;
          const center = rawBox.getCenter(new THREE.Vector3());

          const normMat = new THREE.Matrix4()
            .makeScale(scale, scale, scale)
            .multiply(new THREE.Matrix4().makeTranslation(-center.x, -rawBox.min.y, -center.z));

          const parts = [];
          gltf.scene.traverse((child) => {
            if (child.isMesh && child.geometry) {
              const geo = child.geometry.clone();
              const bake = normMat.clone().multiply(child.matrixWorld);
              geo.applyMatrix4(bake);
              attachSkinAttributes(geo, targetHeight);
              parts.push({ geometry: geo, material: child.material });
            }
          });
          resolve({ parts, isTPose });
        },
        undefined,
        (err) => {
          cachedRawGlbs.delete(url);
          reject(err);
        }
      );
    });
    cachedRawGlbs.set(url, prom);
  }

  return cachedRawGlbs.get(url).then(({ parts, isTPose }) => {
    const root = new THREE.Group();
    const { list, bones, weaponMount } = createHumanoidBones(targetHeight);
    if (isTPose) {
      weaponMount.position.set(0.21 * targetHeight, 0.08 * targetHeight, 0.03 * targetHeight);
      weaponMount.rotation.z = 1.02;
    }
    root.add(bones.hips);
    const skeleton = new THREE.Skeleton(list);

    for (const p of parts) {
      const hasVCol = Boolean(p.geometry.attributes.color);
      const cloneMat = (m) => {
        const cm = m.clone();
        if (hasVCol) cm.vertexColors = true;
        return cm;
      };
      const mat = Array.isArray(p.material) ? p.material.map(cloneMat) : cloneMat(p.material);
      const sMesh = new THREE.SkinnedMesh(p.geometry, mat);
      sMesh.castShadow = true;
      sMesh.receiveShadow = true;
      sMesh.frustumCulled = false;
      sMesh.bind(skeleton);
      root.add(sMesh);
    }

    root.updateMatrixWorld(true);
    return { root, bones, skeleton, weaponMount, isRigged: true, isTPose, height: targetHeight };
  });
}

export function buildArticulatedNinjaRig(targetHeight = 1.95) {
  const root = new THREE.Group();
  const { list, bones, weaponMount } = createHumanoidBones(targetHeight);
  root.add(bones.hips);
  const skeleton = new THREE.Skeleton(list);

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.48, metalness: 0.25 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  const visorMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.24), darkMat);
  bones.hips.add(pelvis);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.26), darkMat);
  chest.position.y = 0.08;
  chest.castShadow = true;
  bones.spine.add(chest);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.07, 0.28), trimMat);
  belt.position.y = -0.08;
  bones.spine.add(belt);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.20, 14, 14), darkMat);
  headMesh.position.y = 0.18;
  headMesh.castShadow = true;
  bones.head.add(headMesh);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.1), visorMat);
  visor.position.set(0, 0.20, 0.16);
  bones.head.add(visor);

  const thighGeo = new THREE.CapsuleGeometry(0.085, 0.28, 4, 8);
  const shinGeo = new THREE.CapsuleGeometry(0.075, 0.28, 4, 8);
  [bones.thighL, bones.thighR].forEach((th, idx) => {
    const m = new THREE.Mesh(thighGeo, darkMat);
    m.position.y = -0.22;
    m.castShadow = true;
    th.add(m);
    const sh = idx === 0 ? bones.shinL : bones.shinR;
    const sm = new THREE.Mesh(shinGeo, idx === 0 ? darkMat : darkMat);
    sm.position.y = -0.22;
    sm.castShadow = true;
    sh.add(sm);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.24), trimMat);
    boot.position.set(0, -0.41, 0.05);
    sh.add(boot);
  });

  const armGeo = new THREE.CapsuleGeometry(0.065, 0.2, 4, 8);
  [bones.armL, bones.armR].forEach((ar, idx) => {
    const m = new THREE.Mesh(armGeo, darkMat);
    m.position.y = -0.14;
    ar.add(m);
    const fa = idx === 0 ? bones.forearmL : bones.forearmR;
    const fm = new THREE.Mesh(armGeo, trimMat);
    fm.position.y = -0.14;
    fa.add(fm);
  });

  return { root, bones, skeleton, weaponMount, isRigged: true, height: targetHeight };
}

export function loadSophiaHeroRig() {
  if (!cachedSophiaFbx) {
    cachedSophiaFbx = new Promise((resolve, reject) => {
      const manager = new THREE.LoadingManager();
      manager.setURLModifier((url) => {
        const cl = String(url).replace(/\\/g, '/').toLowerCase();
        if (cl.includes('dif')) return './assets/sophia/dif.jpg';
        if (cl.includes('norm')) return './assets/sophia/norm.jpg';
        return url;
      });
      const tl = new THREE.TextureLoader(manager);
      const dif = tl.load('./assets/sophia/dif.jpg');
      dif.colorSpace = THREE.SRGBColorSpace;
      const norm = tl.load('./assets/sophia/norm.jpg');

      new FBXLoader(manager).load(
        './assets/sophia/sophia.fbx',
        (fbx) => {
          const box = new THREE.Box3().setFromObject(fbx);
          const sz = box.getSize(new THREE.Vector3());
          const s = 1.92 / Math.max(sz.y, 0.01);
          fbx.scale.setScalar(s);
          const sb = new THREE.Box3().setFromObject(fbx);
          const c = sb.getCenter(new THREE.Vector3());
          fbx.position.set(-c.x, -sb.min.y, -c.z);
          fbx.traverse((ch) => {
            if (ch.isMesh) {
              ch.castShadow = true;
              ch.receiveShadow = true;
              ch.material = new THREE.MeshStandardMaterial({
                map: dif,
                normalMap: norm,
                roughness: 0.6,
              });
            }
          });
          resolve(fbx);
        },
        undefined,
        (err) => {
          cachedSophiaFbx = null;
          reject(err);
        }
      );
    });
  }

  return cachedSophiaFbx.then((fbx) => {
    const root = new THREE.Group();
    const wrap = new THREE.Group();
    wrap.add(fbx);
    root.add(wrap);
    const weaponMount = new THREE.Group();
    weaponMount.position.set(0.32, 1.08, 0.25);
    root.add(weaponMount);

    let mixer = null;
    if (fbx.animations && fbx.animations.length > 0) {
      mixer = new THREE.AnimationMixer(fbx);
      mixer.clipAction(fbx.animations[0]).play();
    }
    return { root, wrap, mixer, weaponMount, isSophia: true, height: 1.92 };
  });
}

/**
 * Updates full-body skeletal pose: IDLE, WALK/RUN (with realistic knee bends), JUMP, DRIVE (sitting), & AIM!
 */
export function updateCharacterPose(rigCtrl, state, dt) {
  if (!rigCtrl) return;
  const { time = 0, runPhase = 0, speedRatio = 0, inAir = false, driving = false, aiming = false, recoil = 0 } = state;

  if (rigCtrl.isSophia) {
    if (rigCtrl.mixer) rigCtrl.mixer.update(dt);
    const moving = !driving && !inAir && speedRatio > 0.08;
    rigCtrl.wrap.visible = !driving;
    rigCtrl.wrap.position.y = moving ? Math.abs(Math.sin(runPhase)) * 0.14 : (inAir ? 0.18 : 0);
    rigCtrl.wrap.rotation.x = moving ? 0.12 * speedRatio : 0;
    return;
  }

  const b = rigCtrl.bones;
  if (!b) return;
  const lerpK = Math.min(1, dt * 16);

  let targetHipsY = 0.482 * rigCtrl.height;
  let targetSpineX = 0;
  let targetSpineY = 0;
  let tThighL = 0;
  let tShinL = 0;
  let tThighR = 0;
  let tShinR = 0;
  let tArmL = 0;
  let tForeL = -0.15;
  let tArmR = 0;
  let tForeR = -0.15;

  if (driving) {
    // Natural Seated Driving Pose with knees at 90 deg and hands holding steering wheel
    tThighL = -1.42;
    tShinL = 1.42;
    tThighR = -1.42;
    tShinR = 1.42;
    tArmL = -0.95;
    tForeL = -0.45;
    tArmR = -0.95;
    tForeR = -0.45;
    targetSpineX = 0.08;
  } else if (inAir) {
    // Jump Pose (tucked knees & flared arms)
    tThighL = -0.78;
    tShinL = 1.15;
    tThighR = -0.35;
    tShinR = 0.65;
    tArmL = -1.15;
    tArmR = -0.95;
    tForeL = -0.55;
    tForeR = -0.55;
    targetSpineX = 0.12;
  } else if (speedRatio > 0.06) {
    // Full Articulated Walk / Sprint with real thigh swing + knee bend + stride bob!
    const amp = Math.min(1.15, 0.45 + speedRatio * 0.72);
    const s = Math.sin(runPhase);
    const c = Math.cos(runPhase);
    tThighL = s * 0.78 * amp;
    tThighR = -s * 0.78 * amp;
    // Knee bends backward cleanly during forward leg lift
    tShinL = (s < 0 ? -s : Math.max(0, c * 0.4)) * 1.05 * amp;
    tShinR = (s > 0 ? s : Math.max(0, -c * 0.4)) * 1.05 * amp;

    tArmL = -s * 0.65 * amp;
    tArmR = s * 0.65 * amp;
    tForeL = -0.38 - Math.abs(s) * 0.42;
    tForeR = -0.38 - Math.abs(s) * 0.42;

    targetSpineX = 0.14 * speedRatio;
    targetSpineY = s * 0.09 * amp;
    targetHipsY += Math.abs(Math.cos(runPhase)) * 0.08 * speedRatio;
  } else {
    // Idle breathing + relaxed posture
    const breath = Math.sin(time * 2.4);
    targetSpineX = breath * 0.025;
    tArmL = 0.03 * breath;
    tArmR = -0.03 * breath;
    tForeL = -0.18;
    tForeR = -0.18;
  }

  // Weapon Aim / Shooting Upper-Body Override (works seamlessly while standing, running OR jumping!)
  if (aiming && !driving) {
    tArmR = -1.48 - recoil * 0.45;
    tForeR = -0.08 - recoil * 0.25;
    tArmL = -0.65;
    tForeL = -0.65;
  }

  b.hips.position.y += (targetHipsY - b.hips.position.y) * lerpK;
  b.spine.rotation.x += (targetSpineX - b.spine.rotation.x) * lerpK;
  b.spine.rotation.y += (targetSpineY - b.spine.rotation.y) * lerpK;

  b.thighL.rotation.x += (tThighL - b.thighL.rotation.x) * lerpK;
  b.shinL.rotation.x += (tShinL - b.shinL.rotation.x) * lerpK;
  b.thighR.rotation.x += (tThighR - b.thighR.rotation.x) * lerpK;
  b.shinR.rotation.x += (tShinR - b.shinR.rotation.x) * lerpK;

  const armLZTarget = rigCtrl.isTPose ? 1.02 : -0.12;
  const armRZTarget = rigCtrl.isTPose ? -1.02 : 0.12;
  b.armL.rotation.x += (tArmL - b.armL.rotation.x) * lerpK;
  b.armL.rotation.z += (armLZTarget - b.armL.rotation.z) * lerpK;
  b.forearmL.rotation.x += (tForeL - b.forearmL.rotation.x) * lerpK;

  b.armR.rotation.x += (tArmR - b.armR.rotation.x) * lerpK;
  b.armR.rotation.z += (armRZTarget - b.armR.rotation.z) * lerpK;
  b.forearmR.rotation.x += (tForeR - b.forearmR.rotation.x) * lerpK;
}
