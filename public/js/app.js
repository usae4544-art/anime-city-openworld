import * as THREE from '../vendor/three/build/three.module.js';
import {
  buildOpenWorldCity,
  buildVehicleVisual,
  buildWeaponMesh,
  createDynamicSkyDome,
} from './city-builder.js';
import {
  createRelayClient,
  formatPairingCode,
  generatePairingCode,
  normalizePairingCode,
} from './relay.js';
import {
  buildArticulatedNinjaRig,
  loadAutoRiggedHero,
  loadSophiaHeroRig,
  updateCharacterPose,
} from './skeleton-rig.js';
import { soundFx } from './sound.js';
import {
  HEROES,
  INITIAL_VEHICLES,
  LIGHTING_MODES,
  LIGHT_MODE_ORDER,
  MISSIONS,
  STORAGE_SAVE_KEY,
  VEHICLES_CONFIG,
  VENDING_SPOTS,
  WEAPONS,
  WEAPON_ORDER,
  WORLD_RADIUS,
} from './world-config.js';
import {
  advanceMissionProgress,
  buildOnlinePlayerPacket,
  computeBlastHits,
  getGroundHeightAt,
  resolveBuildingCollisions,
  segmentHitsCircleXZ,
} from './world-physics.js';

class AnimeOpenWorldApp {
  constructor() {
    this.save = this.loadSave();
    this.screen = 'lobby'; // 'lobby' | 'playing'
    this.lightingIdx = Math.max(0, LIGHT_MODE_ORDER.indexOf(this.save.lighting || 'day'));

    this.joyVec = { x: 0, y: 0 };
    this.joyPointerId = null;
    this.camOrbitId = null;
    this.camLastX = 0;
    this.camLastY = 0;
    this.camYaw = 0;
    this.camPitch = 0.28;
    this.keys = new Set();

    this.player = {
      heroId: this.save.heroId || HEROES[0].id,
      x: 0,
      y: 0,
      z: 6,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: Math.PI,
      speed: 0,
      hp: 120,
      maxHp: 120,
      inAir: false,
      weaponId: 'glock',
      fireCd: 0,
      firingHold: false,
      recoil: 0,
      runPhase: 0,
      vendingCd: 0,
    };
    this.drivingVehicleId = null;
    this.nearVehicle = null;
    this.mission = { index: 0, progress: 0 };

    // Dynamic world entities
    this.vehicles = [];
    this.bots = [];
    this.destructibles = [];
    this.projectiles = [];
    this.particles = [];
    this.remotePlayers = new Map();

    // Online Relay state
    this.onlineMode = 'offline'; // 'offline' | 'public' | 'room'
    this.onlineRelay = null;
    this.onlineRoomCode = '';
    this.onlinePeersMeta = new Map();
    this.chatLog = [];
    this.unreadChat = 0;
    this.seenChatIds = new Set();
    this.lastNetSentAt = 0;

    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.shakeTimer = 0;
    this.stepDustTimer = 0;
    this.flashTimer = 0;

    this.cacheDom();
    this.initScene();
    this.spawnWorldEntities();
    this.spawnPlayerRig(this.player.heroId);
    this.applyLightingMode(LIGHT_MODE_ORDER[this.lightingIdx]);
    this.bindUi();
    this.bindInput();
    this.renderLobby();
    this.checkUrlInvite();
    this.loop();
  }

  loadSave() {
    try {
      const r = localStorage.getItem(STORAGE_SAVE_KEY);
      if (r) return { coins: 150, heroId: 'mask_blue', name: 'Hero', lighting: 'day', ...JSON.parse(r) };
    } catch {}
    return { coins: 150, heroId: 'mask_blue', name: 'Hero', lighting: 'day' };
  }

  persistSave() {
    try {
      localStorage.setItem(STORAGE_SAVE_KEY, JSON.stringify(this.save));
    } catch {}
  }

  cacheDom() {
    this.canvas = document.getElementById('worldCanvas');
    this.lobbyOverlay = document.getElementById('lobbyOverlay');
    this.hud = document.getElementById('gameHud');
    this.heroGrid = document.getElementById('heroCardsGrid');
    this.playerNameInp = document.getElementById('inpPlayerName');
    this.lobbyCoins = document.getElementById('lobbyCoins');
    this.onlineStatusBadge = document.getElementById('lobbyOnlineBadge');
    this.loadPill = document.getElementById('modelLoadPill');

    this.hudHpFill = document.getElementById('hudHpFill');
    this.hudHpTxt = document.getElementById('hudHpTxt');
    this.hudCoins = document.getElementById('hudCoins');
    this.hudMission = document.getElementById('hudMissionTxt');
    this.hudVehSpeed = document.getElementById('hudVehSpeed');
    this.hudOnlineCount = document.getElementById('hudOnlineCount');
    this.toastEl = document.getElementById('worldToast');
    this.radarCanvas = document.getElementById('radarCanvas');
    this.radarCtx = this.radarCanvas.getContext('2d');

    this.btnLight = document.getElementById('btnCycleLight');
    this.btnMuteHud = document.getElementById('btnMuteHud');
    this.btnWeapon = document.getElementById('btnCycleWeapon');
    this.btnDrive = document.getElementById('btnDriveToggle');
    this.btnJump = document.getElementById('btnJumpAction');
    this.btnFire = document.getElementById('btnFireAction');
    this.btnChatOpen = document.getElementById('btnHudChat');
    this.btnInviteOpen = document.getElementById('btnHudInvite');

    this.joyZone = document.getElementById('joyZone');
    this.joyKnob = document.getElementById('joyKnob');

    this.modalRoom = document.getElementById('modalOnlineRoom');
    this.joinCodeInp = document.getElementById('inpJoinRoomCode');
    this.roomInviteBox = document.getElementById('roomInviteBox');
    this.roomCodeTxt = document.getElementById('roomCodeDisplay');
    this.roomUrlTxt = document.getElementById('roomInviteUrl');

    this.modalChat = document.getElementById('modalWorldChat');
    this.chatMessagesEl = document.getElementById('worldChatMessages');
    this.chatInputEl = document.getElementById('inpWorldChat');
  }

  initScene() {
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.FogExp2(0x7dd3fc, 0.0032);

    const skyDome = createDynamicSkyDome();
    scene.add(skyDome.mesh);

    const hemiLight = new THREE.HemisphereLight(0xfffbeb, 0x475569, 1.35);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, 2.15);
    sunLight.position.set(35, 65, 28);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 160;
    const d = 55;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);

    // Dynamic Car/Tank SpotLight + Muzzle/Explosion PointLight
    const headlightSpot = new THREE.SpotLight(0xfef9c3, 0, 48, Math.PI * 0.28, 0.45, 1.2);
    scene.add(headlightSpot);
    scene.add(headlightSpot.target);

    const flashLight = new THREE.PointLight(0xfb923c, 0, 22);
    scene.add(flashLight);

    const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.15, 340);
    const worldRoot = new THREE.Group();
    scene.add(worldRoot);

    this.cityVisualMeta = buildOpenWorldCity(worldRoot);

    this.three = { renderer, scene, camera, worldRoot, skyDome, hemiLight, sunLight, headlightSpot, flashLight };

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  applyLightingMode(modeId) {
    const mode = LIGHTING_MODES[modeId] || LIGHTING_MODES.day;
    this.save.lighting = mode.id;
    this.persistSave();

    const { scene, skyDome, hemiLight, sunLight, renderer, headlightSpot } = this.three;
    skyDome.setColors(mode.skyTop, mode.skyMid, mode.skyBot);
    scene.fog.color.setHex(mode.fogColor);
    scene.fog.density = mode.fogDensity;

    hemiLight.color.setHex(mode.hemiSky);
    hemiLight.groundColor.setHex(mode.hemiGround);
    hemiLight.intensity = mode.hemiIntensity;

    sunLight.color.setHex(mode.sunColor);
    sunLight.intensity = mode.sunIntensity;
    renderer.toneMappingExposure = mode.exposure;

    this.cityVisualMeta.lampMats.forEach((m) => { m.emissiveIntensity = mode.lampGlow; });
    this.cityVisualMeta.lampPoolMats.forEach((m) => {
      m.opacity = mode.id === 'day' ? 0.04 : mode.id === 'sunset' ? 0.22 : 0.42;
    });
    this.cityVisualMeta.windowMats.forEach((m) => { m.emissiveIntensity = mode.windowGlow; });
    this.vehicles.forEach((v) => {
      if (v.visual?.beamMat) {
        v.visual.beamMat.opacity = mode.id === 'day' ? 0.05 : mode.id === 'sunset' ? 0.16 : 0.30;
      }
    });
    headlightSpot.intensity = this.drivingVehicleId ? mode.headlightIntensity : 0;

    if (this.btnLight) this.btnLight.textContent = mode.label;
    document.querySelectorAll('[data-lmode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lmode === mode.id);
    });
  }

  async spawnPlayerRig(heroId) {
    const seq = (this._spawnSeq = (this._spawnSeq || 0) + 1);
    const heroDef = HEROES.find((h) => h.id === heroId) || HEROES[0];
    this.player.heroId = heroDef.id;
    this.player.maxHp = heroDef.maxHp;
    this.player.hp = heroDef.maxHp;

    const mountRig = (rig) => {
      if (this._spawnSeq !== seq) return;
      if (this.playerRig?.root) {
        this.three.worldRoot.remove(this.playerRig.root);
      }
      this.playerRig = rig;
      this.three.worldRoot.add(rig.root);
      this.equipWeaponVisual(this.player.weaponId);
    };

    mountRig(buildArticulatedNinjaRig(1.95));

    if (heroDef.fbxUrl) {
      this.loadPill.textContent = `⏳ Rigging ${heroDef.name}...`;
      this.loadPill.classList.remove('hidden');
      try {
        mountRig(await loadSophiaHeroRig());
      } catch {} finally {
        this.loadPill.classList.add('hidden');
      }
    } else if (heroDef.modelUrl) {
      this.loadPill.textContent = `⏳ Auto-Rigging ${heroDef.name}...`;
      this.loadPill.classList.remove('hidden');
      try {
        mountRig(await loadAutoRiggedHero(heroDef.modelUrl, 1.95));
      } catch (e) {
        console.warn('Auto-rig error', e);
      } finally {
        this.loadPill.classList.add('hidden');
      }
    }
  }

  equipWeaponVisual(weaponId) {
    this.player.weaponId = weaponId;
    if (!this.playerRig?.weaponMount) return;
    while (this.playerRig.weaponMount.children.length > 0) {
      this.playerRig.weaponMount.remove(this.playerRig.weaponMount.children[0]);
    }
    const wMesh = buildWeaponMesh(weaponId);
    this.playerRig.weaponMount.add(wMesh);

    const wDef = WEAPONS[weaponId];
    if (this.btnWeapon) this.btnWeapon.textContent = `${wDef.icon} ${wDef.name.split(' ')[0]}`;
  }

  spawnWorldEntities() {
    const { worldRoot } = this.three;

    // 1. Vehicles (Sedan GLB, Tank, Sports Car)
    this.vehicles = INITIAL_VEHICLES.map((cfg) => {
      const visual = buildVehicleVisual(cfg);
      visual.root.position.set(cfg.x, 0, cfg.z);
      visual.root.rotation.y = cfg.yaw;
      worldRoot.add(visual.root);
      return {
        ...cfg,
        vx: 0,
        vz: 0,
        vy: 0,
        y: 0,
        speed: 0,
        turretYaw: 0,
        cannonCd: 0,
        driverPeerId: null,
        visual,
      };
    });

    // 2. Rogue AI Enemy Bots roaming outer plaza & avenues
    const botSpots = [
      [-14, -36], [14, -36], [-34, -14], [34, 14],
      [-34, 34], [38, -36], [0, -56], [56, 0],
    ];
    const botGeoBody = new THREE.CapsuleGeometry(0.32, 0.85, 4, 8);
    const botMatRed = new THREE.MeshStandardMaterial({ color: 0xe11d2e, roughness: 0.4 });
    const botHeadMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xb45309, emissiveIntensity: 0.4 });
    this.bots = botSpots.map(([bx, bz], i) => {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(botGeoBody, botMatRed);
      body.position.y = 0.85;
      body.castShadow = true;
      grp.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), botHeadMat);
      head.position.y = 1.62;
      grp.add(head);
      grp.position.set(bx, 0, bz);
      worldRoot.add(grp);
      return {
        id: i,
        homeX: bx,
        homeZ: bz,
        x: bx,
        z: bz,
        yaw: i * 1.1,
        hp: 90,
        maxHp: 90,
        alive: true,
        respawn: 0,
        shootCd: 1.5,
        mesh: grp,
      };
    });

    // 3. Breakable Supply Crates & Explosive Fuel Barrels
    const crateGeo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    const crateMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 });
    const barrelGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.45, 12);
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x7f1d1d, emissiveIntensity: 0.35 });

    const propCoords = [
      { x: -12, z: -26, kind: 'crate' }, { x: 12, z: -26, kind: 'barrel' },
      { x: -26, z: -12, kind: 'crate' }, { x: 26, z: 12, kind: 'barrel' },
      { x: 34, z: 32, kind: 'crate' }, { x: 36, z: 30, kind: 'barrel' },
      { x: -34, z: 32, kind: 'crate' }, { x: -8, z: -50, kind: 'barrel' },
      { x: 8, z: -50, kind: 'crate' }, { x: 48, z: -12, kind: 'barrel' },
    ];
    this.destructibles = propCoords.map((p, idx) => {
      const mesh = new THREE.Mesh(p.kind === 'barrel' ? barrelGeo : crateGeo, p.kind === 'barrel' ? barrelMat : crateMat);
      mesh.position.set(p.x, 0.75, p.z);
      mesh.castShadow = true;
      worldRoot.add(mesh);
      return {
        id: idx,
        homeX: p.x,
        homeZ: p.z,
        x: p.x,
        z: p.z,
        kind: p.kind,
        hp: p.kind === 'barrel' ? 35 : 55,
        alive: true,
        respawn: 0,
        mesh,
      };
    });
  }

  bindUi() {
    this.playerNameInp.value = this.save.name || 'Hero';
    this.playerNameInp.addEventListener('input', () => {
      this.save.name = this.playerNameInp.value;
      this.persistSave();
    });

    document.querySelectorAll('[data-lmode]').forEach((b) => {
      b.addEventListener('click', () => {
        this.lightingIdx = Math.max(0, LIGHT_MODE_ORDER.indexOf(b.dataset.lmode));
        this.applyLightingMode(b.dataset.lmode);
      });
    });

    this.btnLight.addEventListener('click', () => {
      this.lightingIdx = (this.lightingIdx + 1) % LIGHT_MODE_ORDER.length;
      this.applyLightingMode(LIGHT_MODE_ORDER[this.lightingIdx]);
    });

    const toggleMute = () => {
      soundFx.muted = !soundFx.muted;
      this.btnMuteHud.textContent = soundFx.muted ? '🔇' : '🔊';
      document.getElementById('btnMuteLobby').textContent = soundFx.muted ? '🔇' : '🔊';
    };
    this.btnMuteHud.addEventListener('click', toggleMute);
    document.getElementById('btnMuteLobby').addEventListener('click', toggleMute);

    document.getElementById('btnStartSolo').addEventListener('click', () => {
      soundFx.ensureCtx();
      this.startPlaying('offline');
    });

    document.getElementById('btnStartPublic').addEventListener('click', () => {
      soundFx.ensureCtx();
      this.startPlaying('public', 'GLOBAL1');
    });

    document.getElementById('btnOpenRoomModal').addEventListener('click', () => {
      soundFx.ensureCtx();
      this.openOnlineModal();
    });

    document.getElementById('btnCloseOnlineRoom').addEventListener('click', () => {
      this.modalRoom.classList.add('hidden');
    });

    document.getElementById('btnCreatePrivateRoom').addEventListener('click', () => {
      const code = generatePairingCode();
      this.modalRoom.classList.add('hidden');
      this.startPlaying('room', code);
      this.openInviteToastAndModal(code);
    });

    document.getElementById('btnJoinPrivateRoom').addEventListener('click', () => {
      const code = normalizePairingCode(this.joinCodeInp.value);
      if (code.length !== 6) {
        this.showToast('6-digit Room Code daalein!');
        return;
      }
      this.modalRoom.classList.add('hidden');
      this.startPlaying('room', code);
    });

    document.getElementById('btnCopyRoomLink').addEventListener('click', () => this.copyInviteLink());
    document.getElementById('btnShareRoomLink').addEventListener('click', () => this.shareInviteLink());

    document.getElementById('btnHudHome').addEventListener('click', () => this.backToLobby());
    this.btnInviteOpen.addEventListener('click', () => this.openOnlineModal());

    // Chat
    this.btnChatOpen.addEventListener('click', () => {
      this.unreadChat = 0;
      this.renderChat();
      this.modalChat.classList.remove('hidden');
    });
    document.getElementById('btnCloseChat').addEventListener('click', () => {
      this.modalChat.classList.add('hidden');
    });
    document.getElementById('btnSendWorldChat').addEventListener('click', () => this.sendChat());
    this.chatInputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.sendChat(); });

    // Action Buttons
    this.btnWeapon.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const idx = (WEAPON_ORDER.indexOf(this.player.weaponId) + 1) % WEAPON_ORDER.length;
      this.equipWeaponVisual(WEAPON_ORDER[idx]);
      this.showToast(`Equipped: ${WEAPONS[this.player.weaponId].name}`);
    });

    this.btnDrive.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleVehicleDrive();
    });

    this.btnJump.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.drivingVehicleId) {
        soundFx.playHorn();
      } else {
        this.jumpPlayer();
      }
    });

    this.btnFire.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.player.firingHold = true;
      this.tryFireOrAttack();
    });
    window.addEventListener('pointerup', () => { this.player.firingHold = false; });
    window.addEventListener('pointercancel', () => { this.player.firingHold = false; });
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (this.screen !== 'playing') return;
      if (document.activeElement?.tagName === 'INPUT') return;
      if (k === ' ') this.jumpPlayer();
      if (k === 'e') this.toggleVehicleDrive();
      if (k === 'f') { this.player.firingHold = true; this.tryFireOrAttack(); }
      if (k === 'q') {
        const idx = (WEAPON_ORDER.indexOf(this.player.weaponId) + 1) % WEAPON_ORDER.length;
        this.equipWeaponVisual(WEAPON_ORDER[idx]);
      }
      if (k === 'l') {
        this.lightingIdx = (this.lightingIdx + 1) % LIGHT_MODE_ORDER.length;
        this.applyLightingMode(LIGHT_MODE_ORDER[this.lightingIdx]);
      }
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === 'f') this.player.firingHold = false;
    });

    const maxR = 46;
    const updJoy = (cx, cy) => {
      const r = this.joyZone.getBoundingClientRect();
      let dx = cx - (r.left + r.width / 2);
      let dy = cy - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
      this.joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.joyVec.x = dx / maxR;
      this.joyVec.y = dy / maxR;
    };
    const rstJoy = () => {
      this.joyPointerId = null;
      this.joyVec.x = 0;
      this.joyVec.y = 0;
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
    };

    this.joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.joyPointerId = e.pointerId;
      this.joyZone.setPointerCapture?.(e.pointerId);
      updJoy(e.clientX, e.clientY);
    });
    this.joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.joyPointerId) updJoy(e.clientX, e.clientY);
    });
    this.joyZone.addEventListener('pointerup', (e) => { if (e.pointerId === this.joyPointerId) rstJoy(); });
    this.joyZone.addEventListener('pointercancel', (e) => { if (e.pointerId === this.joyPointerId) rstJoy(); });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerId === this.joyPointerId) return;
      this.camOrbitId = e.pointerId;
      this.camLastX = e.clientX;
      this.camLastY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.camOrbitId) return;
      this.camYaw -= (e.clientX - this.camLastX) * 0.006;
      this.camPitch = Math.max(0.08, Math.min(0.85, this.camPitch + (e.clientY - this.camLastY) * 0.004));
      this.camLastX = e.clientX;
      this.camLastY = e.clientY;
    });
    window.addEventListener('pointerup', (e) => { if (e.pointerId === this.camOrbitId) this.camOrbitId = null; });
  }

  checkUrlInvite() {
    try {
      const code = normalizePairingCode(new URLSearchParams(window.location.search).get('room') || '');
      if (code.length === 6) {
        this.joinCodeInp.value = code;
        this.openOnlineModal();
        this.showToast(`Room ${code} link detected — Join tap karein!`);
      }
    } catch {}
  }

  getShareUrl() {
    const base = window.location.protocol.startsWith('http')
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://usae4544-art.github.io/anime-city-openworld/';
    return this.onlineMode === 'room' && this.onlineRoomCode
      ? `${base}?room=${this.onlineRoomCode}`
      : base;
  }

  openOnlineModal() {
    if (this.onlineMode === 'room' && this.onlineRoomCode) {
      this.roomInviteBox.classList.remove('hidden');
      this.roomCodeTxt.textContent = formatPairingCode(this.onlineRoomCode);
      this.roomUrlTxt.textContent = this.getShareUrl();
    } else {
      this.roomInviteBox.classList.add('hidden');
    }
    this.modalRoom.classList.remove('hidden');
  }

  openInviteToastAndModal(code) {
    this.showToast(`Online Room Ready: ${formatPairingCode(code)}`);
  }

  copyInviteLink() {
    const url = this.getShareUrl();
    if (window.AndroidBridge?.copyText) window.AndroidBridge.copyText(url);
    else navigator.clipboard?.writeText(url).catch(() => {});
    this.showToast('Room Invite Link Copied!');
  }

  shareInviteLink() {
    const url = this.getShareUrl();
    const txt = `Aao mere saath Anime Open World 3D City me khelo! 🚗🛡️🔫\nJoin Link: ${url}`;
    if (navigator.share) navigator.share({ title: 'Anime City Open World 3D', text: txt, url }).catch(() => this.copyInviteLink());
    else this.copyInviteLink();
  }

  connectRelay(mode, code) {
    this.disconnectRelay();
    this.onlineMode = mode;
    this.onlineRoomCode = code;
    if (mode === 'offline') return;

    this.onlineRelay = createRelayClient({
      role: 'mesh',
      code: `${mode}_${code}`,
      topicPrefix: 'anime-openworld-city-v1',
      onStatusChange: (st) => {
        if (this.onlineStatusBadge) {
          this.onlineStatusBadge.textContent = st.online ? '🟢 Online Relay Ready' : '🟡 Connecting Relay...';
        }
      },
      onMessage: (msg) => this.handleNetMessage(msg),
    });
  }

  disconnectRelay() {
    if (this.onlineRelay) {
      this.onlineRelay.close();
      this.onlineRelay = null;
    }
    for (const rp of this.remotePlayers.values()) {
      if (rp.rig?.root) this.three.worldRoot.remove(rp.rig.root);
      if (rp.vehVisual?.root) this.three.worldRoot.remove(rp.vehVisual.root);
    }
    this.remotePlayers.clear();
    this.onlinePeersMeta.clear();
  }

  sendChat() {
    const txt = this.chatInputEl.value.trim().slice(0, 100);
    if (!txt) return;
    this.chatInputEl.value = '';
    const msg = {
      type: 'WORLD_CHAT',
      chatId: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      peerId: this.onlineRelay?.selfId || 'local',
      name: (this.save.name || 'Hero').trim().slice(0, 14),
      text: txt,
    };
    this.handleNetMessage(msg);
    this.onlineRelay?.send(msg);
  }

  handleNetMessage(msg) {
    if (!msg) return;
    const myId = this.onlineRelay?.selfId;

    if (msg.type === 'WORLD_CHAT') {
      if (!msg.chatId || this.seenChatIds.has(msg.chatId)) return;
      this.seenChatIds.add(msg.chatId);
      this.chatLog.push({ name: msg.name || 'Player', text: msg.text });
      if (this.chatLog.length > 40) this.chatLog.shift();
      if (!this.modalChat.classList.contains('hidden')) {
        this.renderChat();
      } else {
        this.unreadChat += 1;
        this.showToast(`💬 ${msg.name}: ${msg.text}`);
      }
      return;
    }

    if (msg.peerId === myId) return;

    if (msg.type === 'WORLD_STATE') {
      this.onlinePeersMeta.set(msg.peerId, Date.now());
      let rp = this.remotePlayers.get(msg.peerId);
      if (!rp) {
        rp = {
          peerId: msg.peerId,
          heroId: msg.heroId || 'mask_blue',
          x: msg.x || 0,
          y: msg.y || 0,
          z: msg.z || 0,
          yaw: msg.yaw || 0,
          tx: msg.x || 0,
          ty: msg.y || 0,
          tz: msg.z || 0,
          tyaw: msg.yaw || 0,
          speed: 0,
          anim: 'idle',
          weaponId: msg.weaponId || 'glock',
          vehicleKind: msg.vehicleKind || null,
          turretYaw: msg.turretYaw || 0,
          runPhase: 0,
          rig: buildArticulatedNinjaRig(1.95),
          vehVisual: null,
        };
        this.three.worldRoot.add(rp.rig.root);
        this.remotePlayers.set(msg.peerId, rp);

        const hDef = HEROES.find((h) => h.id === rp.heroId);
        if (hDef?.modelUrl) {
          loadAutoRiggedHero(hDef.modelUrl, 1.95).then((realRig) => {
            if (!this.remotePlayers.has(rp.peerId)) return;
            this.three.worldRoot.remove(rp.rig.root);
            rp.rig = realRig;
            this.three.worldRoot.add(rp.rig.root);
          }).catch(() => {});
        }
      }

      rp.tx = Number(msg.x) || 0;
      rp.ty = Number(msg.y) || 0;
      rp.tz = Number(msg.z) || 0;
      rp.tyaw = Number(msg.yaw) || 0;
      rp.speed = Number(msg.speed) || 0;
      rp.anim = msg.anim || 'idle';
      rp.turretYaw = Number(msg.turretYaw) || 0;

      if (rp.vehicleKind !== (msg.vehicleKind || null)) {
        if (rp.vehVisual?.root) {
          this.three.worldRoot.remove(rp.vehVisual.root);
          rp.vehVisual = null;
        }
        rp.vehicleKind = msg.vehicleKind || null;
        if (rp.vehicleKind) {
          rp.vehVisual = buildVehicleVisual({ kind: rp.vehicleKind });
          this.three.worldRoot.add(rp.vehVisual.root);
        }
      }
      return;
    }

    if (msg.type === 'WORLD_SHOT') {
      this.spawnProjectileVisual(msg.x, msg.y, msg.z, msg.dx, msg.dz, msg.isTank, false);
      if (msg.isTank) soundFx.playTankCannon();
      else soundFx.playGlock();
    }
  }

  renderChat() {
    this.chatMessagesEl.innerHTML = this.chatLog.length === 0
      ? '<div class="chat-empty">Koi message nahi hai — Friends ko Hi likhein!</div>'
      : this.chatLog.map((c) => `<div class="chat-msg"><strong>${this.esc(c.name)}:</strong> ${this.esc(c.text)}</div>`).join('');
    this.chatMessagesEl.scrollTop = this.chatMessagesEl.scrollHeight;
  }

  esc(s) {
    return String(s).replace(/</g, '&lt;').replace(/"/g, '&quot;');
  }

  startPlaying(mode, code = '') {
    this.screen = 'playing';
    this.lobbyOverlay.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.connectRelay(mode, code);

    this.btnInviteOpen.classList.toggle('hidden', mode !== 'room');
    this.btnChatOpen.classList.toggle('hidden', mode === 'offline');
    if (mode === 'public') this.showToast('🌐 Connected to Public Open World City!');
    else if (mode === 'room') this.showToast(`🌐 Room ${formatPairingCode(code)} Active!`);
    else this.showToast('🏙️ Free Roam! Walk, Drive Sedan/Tank, or Fight!');
  }

  backToLobby() {
    this.screen = 'lobby';
    if (this.drivingVehicleId) this.exitVehicle();
    this.disconnectRelay();
    this.lobbyOverlay.classList.remove('hidden');
    this.hud.classList.add('hidden');
    this.renderLobby();
  }

  renderLobby() {
    this.lobbyCoins.textContent = String(this.save.coins || 0);
    this.heroGrid.innerHTML = HEROES.map((h) => `
      <button type="button" class="hero-card ${this.player.heroId === h.id ? 'active' : ''}" data-hid="${h.id}">
        <span class="hero-ico">${h.icon}</span>
        <span class="hero-name">${h.name}</span>
        <span class="hero-tag">${h.tag}</span>
      </button>
    `).join('');

    this.heroGrid.querySelectorAll('[data-hid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.save.heroId = btn.dataset.hid;
        this.persistSave();
        this.spawnPlayerRig(this.save.heroId);
        this.renderLobby();
      });
    });
  }

  showToast(msg) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this._tTimer);
    this._tTimer = setTimeout(() => this.toastEl.classList.remove('show'), 2200);
  }

  jumpPlayer() {
    if (this.drivingVehicleId || this.player.inAir) return;
    this.player.vy = 10.5;
    this.player.inAir = true;
    soundFx.playJump();
  }

  toggleVehicleDrive() {
    if (this.drivingVehicleId) {
      this.exitVehicle();
      return;
    }
    if (!this.nearVehicle) return;
    this.drivingVehicleId = this.nearVehicle.id;
    const v = this.nearVehicle;
    soundFx.playCarEnter();
    const light = LIGHTING_MODES[LIGHT_MODE_ORDER[this.lightingIdx]];
    this.three.headlightSpot.intensity = light.headlightIntensity;
    const isArmed = Boolean(VEHICLES_CONFIG[v.kind]?.cannonCooldown);
    this.showToast(isArmed
      ? `🛡️ Driving ${VEHICLES_CONFIG[v.kind].name}! Aim & FIRE!`
      : `🚗 Driving ${VEHICLES_CONFIG[v.kind].name}!`);
  }

  exitVehicle() {
    const v = this.vehicles.find((x) => x.id === this.drivingVehicleId);
    this.drivingVehicleId = null;
    this.three.headlightSpot.intensity = 0;
    if (v) {
      this.player.x = v.x - Math.cos(v.yaw) * 3.1;
      this.player.z = v.z + Math.sin(v.yaw) * 3.1;
      this.player.y = v.y;
      v.speed = 0;
    }
  }

  tryFireOrAttack() {
    const p = this.player;
    if (this.screen !== 'playing') return;

    if (this.drivingVehicleId) {
      const v = this.vehicles.find((x) => x.id === this.drivingVehicleId);
      if (!v) return;
      const vCfg = VEHICLES_CONFIG[v.kind];
      if (vCfg?.cannonCooldown) {
        if (v.cannonCd > 0) return;
        v.cannonCd = vCfg.cannonCooldown;
        const barrelYaw = v.kind === 'tank' ? v.turretYaw : v.yaw;
        const barrelLen = 4.5;
        const sx = v.x + Math.sin(barrelYaw) * barrelLen;
        const sz = v.z + Math.cos(barrelYaw) * barrelLen;
        const dx = Math.sin(barrelYaw);
        const dz = Math.cos(barrelYaw);
        this.spawnProjectileVisual(sx, v.y + 1.85, sz, dx, dz, true, true, vCfg.cannonDamage);
        soundFx.playTankCannon();
        this.shakeTimer = 0.28;
        this.flashLightAt(sx, v.y + 2, sz, 0xf97316, 8);
        this.onMissionEvent('tank_shot');
        this.onlineRelay?.send({ type: 'WORLD_SHOT', peerId: this.onlineRelay.selfId, x: sx, y: v.y + 1.85, z: sz, dx, dz, isTank: true });
      } else {
        soundFx.playHorn();
      }
      return;
    }

    const w = WEAPONS[p.weaponId];
    if (p.fireCd > 0) return;
    p.fireCd = w.fireRate;
    p.recoil = 1.0;

    if (!w.projectile) {
      soundFx.playPunch();
      const fx = p.x + Math.sin(p.yaw) * 1.4;
      const fz = p.z + Math.cos(p.yaw) * 1.4;
      this.spawnBurst(fx, 1.1, fz, 0x38bdf8, 8);
      this.applySplashDamage(fx, fz, w.range, w.damage);
      return;
    }

    if (w.id === 'glock') soundFx.playGlock();
    else soundFx.playAk47();

    const aimYaw = p.yaw + (Math.random() - 0.5) * w.spread;
    const dx = Math.sin(aimYaw);
    const dz = Math.cos(aimYaw);
    const mx = p.x + dx * 0.9;
    const mz = p.z + dz * 0.9;
    this.flashLightAt(mx, p.y + 1.35, mz, 0xfef08a, 5);
    this.spawnProjectileVisual(mx, p.y + 1.32, mz, dx, dz, false, true);
    this.onlineRelay?.send({ type: 'WORLD_SHOT', peerId: this.onlineRelay.selfId, x: mx, y: p.y + 1.32, z: mz, dx, dz, isTank: false });
  }

  flashLightAt(x, y, z, colHex, intensity) {
    this.three.flashLight.position.set(x, y, z);
    this.three.flashLight.color.setHex(colHex);
    this.three.flashLight.intensity = intensity;
    this.flashTimer = 0.08;
  }

  spawnProjectileVisual(x, y, z, dx, dz, isTank, isOwner, cannonDamageOverride = null) {
    const mesh = new THREE.Mesh(
      isTank ? new THREE.SphereGeometry(0.32, 8, 8) : new THREE.BoxGeometry(0.08, 0.08, 0.65),
      new THREE.MeshBasicMaterial({ color: isTank ? 0xf97316 : 0xfef08a })
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = Math.atan2(dx, dz);
    this.three.worldRoot.add(mesh);

    const spd = isTank ? 44 : 84;
    this.projectiles.push({
      mesh,
      x,
      y,
      z,
      vx: dx * spd,
      vy: isTank ? 3.2 : 0,
      vz: dz * spd,
      isTank,
      isOwner,
      damage: isTank
        ? cannonDamageOverride || VEHICLES_CONFIG.tank.cannonDamage
        : WEAPONS[this.player.weaponId]?.damage || 30,
      life: isTank ? 2.4 : 0.75,
    });
  }

  spawnBurst(x, y, z, colorHex, count = 12) {
    const geo = new THREE.SphereGeometry(0.16, 6, 6);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
    for (let i = 0; i < count; i += 1) {
      const m = new THREE.Mesh(geo, mat);
      const a = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.5;
      m.position.set(x, y, z);
      this.three.worldRoot.add(m);
      this.particles.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 2.5 + Math.random() * 5.0,
        vz: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
      });
    }
  }

  applySplashDamage(bx, bz, radius, dmg) {
    computeBlastHits(bx, bz, radius, this.bots).forEach(({ target, scale }) => {
      target.hp -= dmg * scale;
      if (target.hp <= 0 && target.alive) {
        this.koBot(target);
      }
    });
    computeBlastHits(bx, bz, radius, this.destructibles).forEach(({ target, scale }) => {
      target.hp -= dmg * scale;
      if (target.hp <= 0 && target.alive) {
        this.breakDestructible(target);
      }
    });
  }

  koBot(bot) {
    bot.alive = false;
    bot.respawn = 9.0;
    bot.mesh.visible = false;
    this.save.coins = (this.save.coins || 0) + 40;
    this.persistSave();
    soundFx.playPickup();
    this.spawnBurst(bot.x, 1.0, bot.z, 0xfacc15, 14);
    this.onMissionEvent('bot_ko');
  }

  breakDestructible(d) {
    d.alive = false;
    d.respawn = 14.0;
    d.mesh.visible = false;
    this.save.coins = (this.save.coins || 0) + 25;
    this.persistSave();
    this.onMissionEvent('crate_break');
    if (d.kind === 'barrel') {
      soundFx.playExplosion();
      this.shakeTimer = 0.25;
      this.flashLightAt(d.x, 1.5, d.z, 0xef4444, 9);
      this.spawnBurst(d.x, 1.0, d.z, 0xf97316, 22);
      this.applySplashDamage(d.x, d.z, 7.0, 95);
    } else {
      soundFx.playPickup();
      this.spawnBurst(d.x, 0.8, d.z, 0xfacc15, 12);
    }
  }

  onMissionEvent(kind) {
    const res = advanceMissionProgress(this.mission, kind, 1);
    if (res.completed) {
      this.save.coins = (this.save.coins || 0) + res.reward;
      this.persistSave();
      soundFx.playMissionWin();
      this.showToast(`🏆 Mission "${res.completedTitle}" Done! +${res.reward} 🪙`);
    }
  }

  getInputMove() {
    let x = this.joyVec.x;
    let y = this.joyVec.y;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y, mag: Math.min(1, len) };
  }

  stepWorld(dt) {
    const p = this.player;
    const hDef = HEROES.find((h) => h.id === p.heroId) || HEROES[0];

    if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - dt);
    if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - dt * 6);
    if (p.vendingCd > 0) p.vendingCd = Math.max(0, p.vendingCd - dt);
    if (p.firingHold && p.fireCd <= 0) this.tryFireOrAttack();

    const inp = this.getInputMove();

    if (this.drivingVehicleId) {
      const v = this.vehicles.find((x) => x.id === this.drivingVehicleId);
      if (v) {
        const cfg = VEHICLES_CONFIG[v.kind];
        if (v.cannonCd > 0) v.cannonCd = Math.max(0, v.cannonCd - dt);

        // Forward/Reverse drive + Steering
        const throttle = -inp.y;
        const steer = -inp.x;
        if (Math.abs(throttle) > 0.08) {
          v.speed += throttle * cfg.accel * dt;
        } else {
          v.speed *= Math.max(0, 1 - dt * 3.2);
        }
        v.speed = Math.max(-cfg.reverseSpeed, Math.min(cfg.maxSpeed, v.speed));

        if (Math.abs(v.speed) > 0.6 && Math.abs(steer) > 0.08) {
          const dirSign = v.speed >= 0 ? 1 : -1;
          v.yaw += steer * cfg.turnRate * dirSign * dt;
        }

        const nx = v.x + Math.sin(v.yaw) * v.speed * dt;
        const nz = v.z + Math.cos(v.yaw) * v.speed * dt;
        const res = resolveBuildingCollisions(nx, nz, cfg.radius);
        v.x = res.x;
        v.z = res.z;

        const targetFloor = getGroundHeightAt(v.x, v.z);
        if (v.y <= targetFloor + 0.05 && targetFloor > 0.15 && Math.abs(v.speed) > 10) {
          v.vy = Math.max(v.vy, Math.abs(v.speed) * 0.25);
        }
        v.vy -= 22 * dt;
        v.y += v.vy * dt;
        if (v.y <= targetFloor) {
          v.y = targetFloor;
          v.vy = 0;
        }

        // Tank turret aims cleanly toward camera view direction!
        if (v.kind === 'tank') {
          const targetTurret = this.camYaw + Math.PI;
          let diff = targetTurret - v.turretYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          v.turretYaw += diff * Math.min(1, dt * 6);
        }

        p.x = v.x;
        p.y = v.y;
        p.z = v.z;
        p.yaw = v.yaw;
        p.speed = Math.abs(v.speed);

        // Update Active Headlight SpotLight ahead of Car/Tank!
        const fwdYaw = v.kind === 'tank' ? v.turretYaw : v.yaw;
        this.three.headlightSpot.position.set(v.x + Math.sin(fwdYaw) * 2.2, v.y + 1.5, v.z + Math.cos(fwdYaw) * 2.2);
        this.three.headlightSpot.target.position.set(v.x + Math.sin(fwdYaw) * 18, v.y + 0.1, v.z + Math.cos(fwdYaw) * 18);
        this.three.headlightSpot.target.updateMatrixWorld();
      }
    } else {
      // On-Foot Auto-Rigged Character Locomotion
      const cos = Math.cos(this.camYaw);
      const sin = Math.sin(this.camYaw);
      const dx = inp.x * cos + inp.y * sin;
      const dz = -inp.x * sin + inp.y * cos;
      const maxSpd = hDef.speed;
      const tvx = inp.mag > 0.06 ? dx * maxSpd : 0;
      const tvz = inp.mag > 0.06 ? dz * maxSpd : 0;
      const acc = inp.mag > 0.06 ? 15 : 13;

      p.vx += (tvx - p.vx) * Math.min(1, dt * acc);
      p.vz += (tvz - p.vz) * Math.min(1, dt * acc);
      p.speed = Math.hypot(p.vx, p.vz);

      if (p.speed > 0.15) {
        const moved = resolveBuildingCollisions(p.x + p.vx * dt, p.z + p.vz * dt, 0.55);
        p.x = moved.x;
        p.z = moved.z;

        const targetYaw = Math.atan2(p.vx, p.vz);
        let diff = targetYaw - p.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        p.yaw += diff * Math.min(1, dt * 13);

        p.runPhase += dt * (6.5 + p.speed * 0.95);
        this.stepDustTimer -= dt;
        if (!p.inAir && this.stepDustTimer <= 0) {
          this.stepDustTimer = 0.22;
          this.spawnBurst(p.x, p.y + 0.06, p.z, 0xe2e8f0, 2);
        }
      }

      // Gravity & Ramps
      p.vy -= 26 * dt;
      p.y += p.vy * dt;
      const groundH = getGroundHeightAt(p.x, p.z);
      if (p.y <= groundH) {
        p.y = groundH;
        p.vy = 0;
        p.inAir = false;
      }

      // Vending Drink Machine Heal Check
      if (p.vendingCd <= 0 && p.hp < p.maxHp) {
        for (const vs of VENDING_SPOTS) {
          if (Math.hypot(p.x - vs.x, p.z - vs.z) < 2.6) {
            p.hp = Math.min(p.maxHp, p.hp + 45);
            p.vendingCd = 6.0;
            soundFx.playPickup();
            this.spawnBurst(p.x, p.y + 1.2, p.z, 0x34d399, 12);
            this.showToast('🥤 Energy Drink +45 HP!');
            break;
          }
        }
      }
    }

    // Nearest Vehicle detection
    this.nearVehicle = null;
    if (!this.drivingVehicleId) {
      let bestD = 4.6;
      for (const v of this.vehicles) {
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d < bestD) { bestD = d; this.nearVehicle = v; }
      }
    }

    // Update Projectiles (Bullets + Tank Shells)
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      const ox = pr.x;
      const oz = pr.z;
      pr.x += pr.vx * dt;
      if (pr.isTank) pr.vy -= 14 * dt;
      pr.y += pr.vy * dt;
      pr.z += pr.vz * dt;
      pr.mesh.position.set(pr.x, pr.y, pr.z);

      let impacted = pr.life <= 0 || pr.y <= 0.1;

      if (!impacted && pr.isOwner) {
        for (const b of this.bots) {
          if (b.alive && segmentHitsCircleXZ(ox, oz, pr.x, pr.z, b.x, b.z, 0.85)) {
            impacted = true;
            if (!pr.isTank) {
              b.hp -= pr.damage;
              this.spawnBurst(pr.x, pr.y, pr.z, 0xef4444, 6);
              if (b.hp <= 0) this.koBot(b);
            }
            break;
          }
        }
      }
      if (!impacted && pr.isOwner) {
        for (const d of this.destructibles) {
          if (d.alive && segmentHitsCircleXZ(ox, oz, pr.x, pr.z, d.x, d.z, 1.0)) {
            impacted = true;
            if (!pr.isTank) {
              d.hp -= pr.damage;
              this.spawnBurst(pr.x, pr.y, pr.z, 0xfacc15, 6);
              if (d.hp <= 0) this.breakDestructible(d);
            }
            break;
          }
        }
      }

      if (impacted) {
        if (pr.isTank) {
          soundFx.playExplosion();
          this.shakeTimer = 0.34;
          this.flashLightAt(pr.x, Math.max(1.2, pr.y), pr.z, 0xf97316, 12);
          this.spawnBurst(pr.x, Math.max(0.6, pr.y), pr.z, 0xf97316, 28);
          if (pr.isOwner) this.applySplashDamage(pr.x, pr.z, VEHICLES_CONFIG.tank.cannonBlastRadius, pr.damage);
        }
        this.three.worldRoot.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Update Rogue Bots & Destructible Respawns
    for (const b of this.bots) {
      if (!b.alive) {
        b.respawn -= dt;
        if (b.respawn <= 0) {
          b.alive = true;
          b.hp = b.maxHp;
          b.x = b.homeX;
          b.z = b.homeZ;
          b.mesh.visible = true;
        }
        continue;
      }
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 24 && dist > 3.2) {
        const move = resolveBuildingCollisions(b.x + (dx / dist) * 3.6 * dt, b.z + (dz / dist) * 3.6 * dt, 0.55);
        b.x = move.x;
        b.z = move.z;
        b.yaw = Math.atan2(dx, dz);
      } else {
        b.yaw += dt * 0.8;
      }
      if (dist < 2.2) {
        b.shootCd -= dt;
        if (b.shootCd <= 0) {
          b.shootCd = 1.4;
          if (!this.drivingVehicleId) {
            p.hp = Math.max(0, p.hp - 12);
            this.spawnBurst(p.x, p.y + 1.0, p.z, 0xef4444, 6);
            if (p.hp <= 0) {
              p.hp = p.maxHp;
              p.x = 0; p.z = 8; p.y = 0;
              this.showToast('💫 Respawned in Downtown Plaza!');
            }
          }
        }
      }
      b.mesh.position.set(b.x, Math.abs(Math.sin(this.elapsed * 6 + b.id)) * 0.08, b.z);
      b.mesh.rotation.y = b.yaw;
    }

    for (const d of this.destructibles) {
      if (!d.alive) {
        d.respawn -= dt;
        if (d.respawn <= 0) {
          d.alive = true;
          d.hp = d.kind === 'barrel' ? 35 : 55;
          d.x = d.homeX;
          d.z = d.homeZ;
          d.mesh.visible = true;
        }
      }
    }

    // Broadcast Online Player State (~12 Hz)
    if (this.onlineRelay && Date.now() - this.lastNetSentAt > 85) {
      this.lastNetSentAt = Date.now();
      const drv = this.vehicles.find((v) => v.id === this.drivingVehicleId) || null;
      const anim = this.drivingVehicleId ? 'drive' : p.inAir ? 'jump' : p.speed > 0.5 ? 'run' : 'idle';
      this.onlineRelay.send(
        buildOnlinePlayerPacket(this.onlineRelay.selfId, this.save.name, p, drv, p.weaponId, anim)
      );
    }
  }

  updateVisuals(dt) {
    this.elapsed += dt;
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.three.flashLight.intensity = 0;
    }

    // Drifting Sky Clouds
    this.cityVisualMeta.cloudMeshes.forEach((c) => {
      c.angle += c.speed * dt;
      c.mesh.position.x = Math.cos(c.angle) * c.rad;
      c.mesh.position.z = Math.sin(c.angle) * c.rad;
    });

    // Vehicles Visual Sync
    this.vehicles.forEach((v) => {
      v.visual.root.position.set(v.x, v.y, v.z);
      v.visual.root.rotation.y = v.yaw;
      if (v.visual.turretGrp) {
        v.visual.turretGrp.rotation.y = v.turretYaw - v.yaw;
      }
    });

    // Local Player Rig Sync (Auto-Rigged Bones Animation!)
    const p = this.player;
    const hDef = HEROES.find((h) => h.id === p.heroId) || HEROES[0];
    const drvVeh = this.vehicles.find((v) => v.id === this.drivingVehicleId);

    if (this.playerRig) {
      if (drvVeh && drvVeh.visual?.seatMount) {
        const seatWorld = new THREE.Vector3();
        drvVeh.visual.seatMount.getWorldPosition(seatWorld);
        this.playerRig.root.position.copy(seatWorld);
        this.playerRig.root.rotation.y = drvVeh.kind === 'tank' ? drvVeh.turretYaw : drvVeh.yaw;
        this.playerRig.root.scale.setScalar(VEHICLES_CONFIG[drvVeh.kind]?.cannonCooldown ? 0.92 : 0.001);
      } else {
        this.playerRig.root.position.set(p.x, p.y, p.z);
        this.playerRig.root.rotation.y = p.yaw;
        this.playerRig.root.scale.setScalar(1);
      }

      updateCharacterPose(
        this.playerRig,
        {
          time: this.elapsed,
          runPhase: p.runPhase,
          speedRatio: this.screen === 'playing' ? p.speed / Math.max(hDef.speed, 1) : 0,
          inAir: p.inAir,
          driving: Boolean(drvVeh),
          aiming: !drvVeh && p.weaponId !== 'fist',
          recoil: p.recoil,
        },
        dt
      );
    }

    // Remote Online Players Smooth Interpolation & Bones Pose
    const now = Date.now();
    for (const [pid, rp] of this.remotePlayers.entries()) {
      const seen = this.onlinePeersMeta.get(pid) || 0;
      if (now - seen > 18000) {
        if (rp.rig?.root) this.three.worldRoot.remove(rp.rig.root);
        if (rp.vehVisual?.root) this.three.worldRoot.remove(rp.vehVisual.root);
        this.remotePlayers.delete(pid);
        continue;
      }

      rp.x += (rp.tx - rp.x) * Math.min(1, dt * 10);
      rp.y += (rp.ty - rp.y) * Math.min(1, dt * 10);
      rp.z += (rp.tz - rp.z) * Math.min(1, dt * 10);
      rp.yaw += (rp.tyaw - rp.yaw) * Math.min(1, dt * 10);
      if (rp.speed > 0.3) rp.runPhase += dt * (6 + rp.speed * 0.9);

      if (rp.vehVisual) {
        rp.vehVisual.root.position.set(rp.x, rp.y, rp.z);
        rp.vehVisual.root.rotation.y = rp.yaw;
        if (rp.vehVisual.turretGrp) rp.vehVisual.turretGrp.rotation.y = rp.turretYaw - rp.yaw;
        rp.rig.root.position.set(rp.x, rp.y + 1.8, rp.z);
        rp.rig.root.scale.setScalar(VEHICLES_CONFIG[rp.vehicleKind]?.cannonCooldown ? 0.9 : 0.001);
      } else {
        rp.rig.root.position.set(rp.x, rp.y, rp.z);
        rp.rig.root.scale.setScalar(1);
      }
      rp.rig.root.rotation.y = rp.yaw;

      updateCharacterPose(
        rp.rig,
        {
          time: this.elapsed,
          runPhase: rp.runPhase,
          speedRatio: Math.min(1.2, rp.speed / 9.2),
          inAir: rp.anim === 'jump',
          driving: Boolean(rp.vehicleKind),
          aiming: !rp.vehicleKind && rp.weaponId !== 'fist',
          recoil: 0,
        },
        dt
      );
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.three.worldRoot.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= 14 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.06, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.material.opacity = pt.life / pt.maxLife;
    }

    // Camera Follow vs Lobby Turntable
    const cam = this.three.camera;
    if (this.screen === 'playing') {
      const dist = this.drivingVehicleId ? 13.5 : 7.8;
      const sx = this.shakeTimer > 0 ? (Math.random() - 0.5) * 0.45 : 0;
      const sy = this.shakeTimer > 0 ? (Math.random() - 0.5) * 0.35 : 0;
      const desiredX = p.x + Math.sin(this.camYaw) * dist * Math.cos(this.camPitch) + sx;
      const desiredY = p.y + 2.3 + Math.sin(this.camPitch) * dist + sy;
      const desiredZ = p.z + Math.cos(this.camYaw) * dist * Math.cos(this.camPitch);
      cam.position.x += (desiredX - cam.position.x) * Math.min(1, dt * 8);
      cam.position.y += (desiredY - cam.position.y) * Math.min(1, dt * 8);
      cam.position.z += (desiredZ - cam.position.z) * Math.min(1, dt * 8);
      cam.lookAt(p.x, p.y + 1.35, p.z);
      this.syncHud();
    } else {
      const ang = this.elapsed * 0.42;
      cam.position.set(p.x + Math.sin(ang) * 4.5, 2.25, p.z + Math.cos(ang) * 4.5);
      cam.lookAt(p.x, 1.12, p.z);
    }
  }

  syncHud() {
    const p = this.player;
    this.hudHpFill.style.width = `${Math.round((p.hp / p.maxHp) * 100)}%`;
    this.hudHpTxt.textContent = `❤️ ${Math.round(p.hp)}`;
    this.hudCoins.textContent = `🪙 ${this.save.coins || 0}`;

    const curM = MISSIONS[this.mission.index % MISSIONS.length];
    this.hudMission.textContent = `🎯 ${curM.title}: ${this.mission.progress}/${curM.target}`;

    const onlineCnt = this.onlineMode === 'offline' ? 1 : (1 + this.remotePlayers.size);
    this.hudOnlineCount.textContent = this.onlineMode === 'offline'
      ? '👤 Solo'
      : `🌐 ${onlineCnt} Live${this.unreadChat > 0 ? ` • 💬${this.unreadChat}` : ''}`;

    const drv = this.vehicles.find((v) => v.id === this.drivingVehicleId);
    if (drv) {
      this.hudVehSpeed.classList.remove('hidden');
      this.hudVehSpeed.textContent = `${VEHICLES_CONFIG[drv.kind].icon} ${Math.abs(Math.round(drv.speed * 3.5))} km/h`;
      this.btnDrive.classList.remove('hidden');
      this.btnDrive.textContent = '🚶 EXIT';
      this.btnJump.textContent = '📣 HORN';
      this.btnFire.textContent = VEHICLES_CONFIG[drv.kind]?.cannonCooldown ? '💥 FIRE' : '📣 HORN';
    } else {
      this.hudVehSpeed.classList.add('hidden');
      this.btnJump.textContent = '🦘 JUMP';
      this.btnFire.textContent = WEAPONS[p.weaponId].projectile ? '🔥 SHOOT' : '👊 HIT';
      if (this.nearVehicle) {
        this.btnDrive.classList.remove('hidden');
        this.btnDrive.textContent = `🚗 DRIVE`;
      } else {
        this.btnDrive.classList.add('hidden');
      }
    }

    // Mini-Radar
    const ctx = this.radarCtx;
    const w = this.radarCanvas.width;
    const r = w / 2;
    const sc = (r - 4) / WORLD_RADIUS;
    ctx.clearRect(0, 0, w, w);
    ctx.fillStyle = 'rgba(6, 14, 39, 0.88)';
    ctx.beginPath();
    ctx.arc(r, r, r - 2, 0, Math.PI * 2);
    ctx.fill();

    // Roads cross
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(r, 4); ctx.lineTo(r, w - 4);
    ctx.moveTo(4, r); ctx.lineTo(w - 4, r);
    ctx.stroke();

    // Vehicles
    for (const v of this.vehicles) {
      ctx.fillStyle = VEHICLES_CONFIG[v.kind]?.cannonCooldown ? '#4ade80' : '#38bdf8';
      ctx.fillRect(r + v.x * sc - 2.5, r + v.z * sc - 2.5, 5, 5);
    }
    // Bots
    for (const b of this.bots) {
      if (!b.alive) continue;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(r + b.x * sc, r + b.z * sc, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Remote friends
    for (const rp of this.remotePlayers.values()) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(r + rp.x * sc, r + rp.z * sc, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Self
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(r + p.x * sc, r + p.z * sc, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  loop() {
    requestAnimationFrame(() => this.loop());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.screen === 'playing') {
      this.stepWorld(dt);
    }
    this.updateVisuals(dt);
    this.three.renderer.render(this.three.scene, this.three.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__animeOpenWorldApp = new AnimeOpenWorldApp();
});
