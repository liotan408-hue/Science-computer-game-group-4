import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BeakerState, SimulationSnapshot, ToolId } from '../types/chemistry';

interface ParticleItem {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
  color: THREE.Color;
  magnetic: boolean;
  dissolvedRatio: number;
  active: boolean;
  angle: number;
  radius: number;
  attractedToMagnet: boolean;
}

interface BubbleItem {
  x: number;
  y: number;
  z: number;
  speed: number;
  scale: number;
}

interface SteamItem {
  x: number;
  y: number;
  z: number;
  vy: number;
  life: number;
  maxLife: number;
  scale: number;
}

// Reusable math temporaries (zero GC in render loop)
const _dummy = new THREE.Object3D();
const _targetColor = new THREE.Color();
const _vec3 = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createBenchTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  // Warm butcher-block oak + subtle natural lab table polish
  ctx.fillStyle = '#cfa982';
  ctx.fillRect(0, 0, 512, 512);

  for (let plank = 0; plank < 8; plank++) {
    const py = plank * 64;
    ctx.fillStyle = plank % 2 === 0 ? 'rgba(182, 138, 96, 0.22)' : 'rgba(225, 194, 158, 0.22)';
    ctx.fillRect(0, py, 512, 64);
    ctx.fillStyle = 'rgba(110, 76, 46, 0.28)';
    ctx.fillRect(0, py, 512, 2);
  }

  for (let i = 0; i < 240; i++) {
    const y = Math.random() * 512;
    const h = 1 + Math.random() * 3;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(135, 95, 58, 0.14)' : 'rgba(248, 232, 210, 0.15)';
    ctx.fillRect(0, y, 512, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

function createLabTileWallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e7f0f8';
  ctx.fillRect(0, 0, 512, 512);

  const cols = 4;
  const rows = 8;
  const tw = 512 / cols;
  const th = 512 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : tw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const shade = 202 + Math.floor(Math.random() * 10);
      ctx.fillStyle = `rgb(${shade - 10}, ${shade - 2}, ${shade + 10})`;
      ctx.fillRect(c * tw + offset + 2, r * th + 2, tw - 4, th - 4);
    }
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 3;
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * th);
    ctx.lineTo(512, r * th);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 3);
  return tex;
}

function createWireGauzeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBeakerScaleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineWidth = 3;
  ctx.font = 'bold 21px monospace';
  ctx.textAlign = 'left';

  const marks = [
    { y: 425, label: '50 mL' },
    { y: 350, label: '100' },
    { y: 275, label: '150' },
    { y: 200, label: '200' },
    { y: 125, label: '250 mL' }
  ];

  marks.forEach((m) => {
    ctx.beginPath();
    ctx.moveTo(205, m.y);
    ctx.lineTo(255, m.y);
    ctx.stroke();
    ctx.fillText(m.label, 265, m.y + 7);
  });

  for (let y = 125; y <= 425; y += 25) {
    ctx.beginPath();
    ctx.moveTo(226, y);
    ctx.lineTo(252, y);
    ctx.stroke();
  }

  // Authentic borosilicate lab stamp
  ctx.font = 'bold 15px sans-serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.fillText('BORO 3.3', 204, 86);
  ctx.font = '12px monospace';
  ctx.fillText('APPROX ±5%', 204, 102);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBottleLabelTexture(formula: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, 22);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 124);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 42px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(formula, 128, 76);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBookCoverTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 256, 320);
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, 28, 320);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('SCIENCE', 48, 86);
  ctx.fillText('AHEAD 8', 48, 120);
  ctx.fillStyle = '#bae6fd';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('MIXTURES &', 48, 170);
  ctx.fillText('REACTIONS', 48, 194);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMagnetLabelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(128, 0, 128, 128);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 64, 66);
  ctx.fillStyle = '#1e293b';
  ctx.fillText('S', 192, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSteamPuffTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.5, 'rgba(241, 245, 249, 0.35)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.48)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.2)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LabSceneManager {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  // Hero groups
  private apparatusGroup = new THREE.Group();
  private beakerGroup = new THREE.Group();
  private faceGroup = new THREE.Group();
  private leftPupil!: THREE.Mesh;
  private rightPupil!: THREE.Mesh;
  private leftEyelid!: THREE.Mesh;
  private rightEyelid!: THREE.Mesh;
  private leftBrow!: THREE.Mesh;
  private rightBrow!: THREE.Mesh;
  private mouthMesh!: THREE.Mesh;

  // Liquid & Reaction layers (Density tower + Wave uniforms)
  private honeyLayerMesh!: THREE.Mesh;
  private glycerinLayerMesh!: THREE.Mesh;
  private liquidMesh!: THREE.Mesh;
  private liquidMat!: THREE.MeshPhysicalMaterial;
  private meniscusMesh!: THREE.Mesh;
  private meniscusMat!: THREE.MeshPhysicalMaterial;
  private meniscusRimMesh!: THREE.Mesh;
  private meniscusRimMat!: THREE.MeshBasicMaterial;
  private oilLayerMesh!: THREE.Mesh;
  private oilMat!: THREE.MeshPhysicalMaterial;
  private foamMesh!: THREE.Mesh;
  private foamMat!: THREE.MeshStandardMaterial;
  private precipitateMesh!: THREE.Mesh;
  private precipitateMat!: THREE.MeshStandardMaterial;
  private crystalGroup = new THREE.Group();
  private waveUniforms = {
    uTime: { value: 0 },
    uVortex: { value: 0 }
  };

  // Burner flame & gauze glow
  private flameOuter!: THREE.Mesh;
  private flameInner!: THREE.Mesh;
  private flameLight!: THREE.PointLight;
  private ceramicGlowMat!: THREE.MeshStandardMaterial;

  // Interactive 3D Tools
  private stirRodGroup = new THREE.Group();
  private magnetGroup = new THREE.Group();
  private filterRigGroup = new THREE.Group();
  private filterResidueMesh!: THREE.Mesh;
  private filterFiltrateMesh!: THREE.Mesh;
  private filterDropletMesh!: THREE.Mesh;
  private separatorRigGroup = new THREE.Group();
  private separatorDropletMesh!: THREE.Mesh;
  private dropRingMesh!: THREE.Mesh;

  // Instanced particle systems
  private solidInstanced!: THREE.InstancedMesh;
  private solidParticles: ParticleItem[] = [];
  private readonly MAX_SOLIDS = 180;

  private bubbleInstanced!: THREE.InstancedMesh;
  private bubbles: BubbleItem[] = [];
  private readonly MAX_BUBBLES = 90;

  private steamInstanced!: THREE.InstancedMesh;
  private steamPuffs: SteamItem[] = [];
  private readonly MAX_STEAM = 48;

  // Pouring stream
  private pourStreamMesh!: THREE.Mesh;
  private pourStreamMat!: THREE.MeshStandardMaterial;
  private pourTimer = 0;

  // Tool animation timers
  private magnetTimer = 0;
  private filterTimer = 0;
  private separatorTimer = 0;
  private beakerBounce = 0;
  private blinkTimer = 3.2;

  // Latest state synced from React
  private latestState: BeakerState | null = null;
  private latestSnapshot: SimulationSnapshot | null = null;
  private isDraggingOver = false;
  private pointerNdc = new THREE.Vector2(0, 0);

  // Disposables
  private disposableResources: Array<{ dispose: () => void }> = [];

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdbeafe);
    this.scene.fog = new THREE.FogExp2(0xdbeafe, 0.024);

    // Studio environment reflection on all devices
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();
    this.disposableResources.push(envTarget);

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 60);
    this.camera.position.set(0.4, 3.8, aspect < 0.85 ? 10.6 : 8.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.95, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 13;
    this.controls.minPolarAngle = 0.35;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.enablePan = false;
    this.controls.update();

    this.setupLighting();
    this.buildLabEnvironment();
    this.buildHeroApparatus();
    this.buildParticleSystems();
    this.buildInteractiveTools();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.tick();
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposableResources.push(res);
    return res;
  }

  private setupLighting() {
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.75);
    keyLight.position.set(4.5, 9.0, 5.5);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    const d = 5.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.85);
    rimLight.position.set(-5.5, 5.5, -4);
    this.scene.add(rimLight);
  }

  private buildLabEnvironment() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Lab bench oak countertop
    const benchTex = this.track(createBenchTexture());
    benchTex.anisotropy = maxAniso;
    const benchGeo = this.track(new THREE.BoxGeometry(18, 0.5, 8));
    const benchMat = this.track(
      new THREE.MeshStandardMaterial({
        map: benchTex,
        roughness: 0.44,
        metalness: 0.05
      })
    );
    const bench = new THREE.Mesh(benchGeo, benchMat);
    bench.position.set(0, -0.25, 0);
    bench.receiveShadow = true;
    this.scene.add(bench);

    // Slate front lip
    const trimGeo = this.track(new THREE.BoxGeometry(18, 0.16, 0.16));
    const trimMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.3 }));
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.set(0, -0.07, 4.02);
    this.scene.add(trim);

    // Ceramic tiled lab back wall
    const wallTex = this.track(createLabTileWallTexture());
    wallTex.anisotropy = maxAniso;
    const wallGeo = this.track(new THREE.PlaneGeometry(28, 14));
    const wallMat = this.track(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.45, metalness: 0.02 }));
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, 5.5, -4.4);
    wall.receiveShadow = true;
    this.scene.add(wall);

    // Backsplash ledge molding
    const molding = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(28, 0.28, 0.25)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.2 }))
    );
    molding.position.set(0, 0.14, -4.3);
    this.scene.add(molding);

    // Background wooden shelf
    const shelfGeo = this.track(new THREE.BoxGeometry(11.2, 0.18, 1.1));
    const shelfMat = this.track(new THREE.MeshStandardMaterial({ map: benchTex, roughness: 0.5 }));
    const shelf = new THREE.Mesh(shelfGeo, shelfMat);
    shelf.position.set(0, 4.55, -3.7);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    this.scene.add(shelf);

    // Shelf Brackets
    const bracketMat = this.track(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 }));
    [-4.2, 4.2].forEach((bx) => {
      const bracket = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.14, 0.45, 0.85)), bracketMat);
      bracket.position.set(bx, 4.24, -3.85);
      this.scene.add(bracket);
    });

    // Realistic labeled glass reagent bottles on shelf
    const shelfBottles = [
      { color: 0x0284c7, label: 'CuSO₄', accent: '#0284c7' },
      { color: 0xf59e0b, label: 'OIL', accent: '#d97706' },
      { color: 0x10b981, label: 'Ca(OH)₂', accent: '#059669' },
      { color: 0x8b5cf6, label: 'pH', accent: '#7c3aed' }
    ];
    shelfBottles.forEach((item, i) => {
      const bottleGroup = new THREE.Group();
      const glassBottleMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: 0.08,
          transparent: true,
          opacity: 0.42,
          clearcoat: 1.0
        })
      );
      const liqInsideMat = this.track(
        new THREE.MeshStandardMaterial({
          color: item.color,
          roughness: 0.15,
          transparent: true,
          opacity: 0.82
        })
      );
      const body = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.24, 0.25, 0.65, 18)), glassBottleMat);
      body.position.y = 0.325;
      const innerLiq = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.21, 0.21, 0.46, 16)), liqInsideMat);
      innerLiq.position.y = 0.24;
      const neck = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.09, 0.13, 0.22, 14)), glassBottleMat);
      neck.position.y = 0.74;
      const cap = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 14)),
        this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }))
      );
      cap.position.y = 0.88;

      const labelTex = this.track(createBottleLabelTexture(item.label, item.accent));
      const labelCyl = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.253, 0.253, 0.26, 18, 1, true, -0.9, 1.8)),
        this.track(new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.8 }))
      );
      labelCyl.position.y = 0.34;
      bottleGroup.add(innerLiq, body, neck, cap, labelCyl);
      bottleGroup.position.set(-3.6 + i * 0.78, 4.64, -3.6);
      this.scene.add(bottleGroup);
    });

    // Science Ahead Book 8 prop on right side of shelf
    const bookGroup = new THREE.Group();
    const bookTex = this.track(createBookCoverTexture());
    const bookGeo = this.track(new THREE.BoxGeometry(0.85, 1.05, 0.22));
    const bookCoverMat = this.track(new THREE.MeshStandardMaterial({ map: bookTex, roughness: 0.5 }));
    const bookPagesMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 }));
    const bookMesh = new THREE.Mesh(bookGeo, [
      bookPagesMat,
      bookCoverMat,
      bookPagesMat,
      bookPagesMat,
      bookCoverMat,
      bookCoverMat
    ]);
    bookMesh.position.y = 0.525;
    bookGroup.add(bookMesh);
    bookGroup.position.set(2.8, 4.64, -3.6);
    bookGroup.rotation.y = -0.28;
    this.scene.add(bookGroup);

    // Potted succulent on shelf
    const potGroup = new THREE.Group();
    const potGeo = this.track(new THREE.CylinderGeometry(0.28, 0.2, 0.36, 16));
    const potMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe07a5f, roughness: 0.7 }));
    const pot = new THREE.Mesh(potGeo, potMat);
    pot.position.y = 0.18;
    potGroup.add(pot);
    const leafMat = this.track(new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.5 }));
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const leaf = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.11, 0.36, 8)), leafMat);
      leaf.position.set(Math.cos(angle) * 0.12, 0.44, Math.sin(angle) * 0.12);
      leaf.rotation.z = -Math.cos(angle) * 0.45;
      leaf.rotation.x = Math.sin(angle) * 0.45;
      potGroup.add(leaf);
    }
    potGroup.position.set(3.9, 4.64, -3.6);
    this.scene.add(potGroup);

    // Benchtop Ceramic Mortar & Pestle prop (subtle left-rear background depth)
    const mortarGroup = new THREE.Group();
    const mortarMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35 }));
    const mortarPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.32, 0),
      new THREE.Vector2(0.45, 0.42),
      new THREE.Vector2(0.37, 0.42),
      new THREE.Vector2(0.26, 0.1),
      new THREE.Vector2(0, 0.1)
    ];
    const mortar = new THREE.Mesh(this.track(new THREE.LatheGeometry(mortarPts, 24)), mortarMat);
    const pestle = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(0.075, 0.48, 6, 12)), mortarMat);
    pestle.position.set(0.12, 0.36, 0);
    pestle.rotation.z = -0.55;
    mortarGroup.add(mortar, pestle);
    mortarGroup.position.set(-3.4, 0, -2.0);
    this.scene.add(mortarGroup);

    // Soft contact shadow under main apparatus
    const shadowTex = this.track(createContactShadowTexture());
    const shadowPlane = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(4.0, 4.0)),
      this.track(
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.78
        })
      )
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, 0.01, 0);
    this.scene.add(shadowPlane);
  }

  private buildHeroApparatus() {
    this.scene.add(this.apparatusGroup);
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // 1. Tripod Stand & Woven Wire Gauze
    const metalMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x64748b,
        metalness: 0.88,
        roughness: 0.22
      })
    );
    const ringGeo = this.track(new THREE.TorusGeometry(1.05, 0.055, 16, 40));
    const ring = new THREE.Mesh(ringGeo, metalMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.02;
    ring.castShadow = true;
    this.apparatusGroup.add(ring);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.35;
      const legGeo = this.track(new THREE.CylinderGeometry(0.042, 0.048, 1.15, 12));
      const leg = new THREE.Mesh(legGeo, metalMat);
      leg.position.set(Math.cos(a) * 1.12, 0.52, Math.sin(a) * 1.12);
      leg.rotation.z = Math.cos(a) * 0.22;
      leg.rotation.x = -Math.sin(a) * 0.22;
      leg.castShadow = true;
      this.apparatusGroup.add(leg);
    }

    const gauzeTex = this.track(createWireGauzeTexture());
    gauzeTex.anisotropy = maxAniso;
    const gauzeGeo = this.track(new THREE.CylinderGeometry(1.08, 1.08, 0.035, 32));
    const gauzeMat = this.track(
      new THREE.MeshStandardMaterial({
        map: gauzeTex,
        metalness: 0.72,
        roughness: 0.42
      })
    );
    const gauze = new THREE.Mesh(gauzeGeo, gauzeMat);
    gauze.position.y = 1.06;
    gauze.receiveShadow = true;
    this.apparatusGroup.add(gauze);

    // Ceramic center on gauze (glows gently warm orange when Bunsen burner heats it!)
    const ceramicGeo = this.track(new THREE.CylinderGeometry(0.64, 0.64, 0.042, 24));
    this.ceramicGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.88,
        emissive: 0xf97316,
        emissiveIntensity: 0
      })
    );
    const ceramic = new THREE.Mesh(ceramicGeo, this.ceramicGlowMat);
    ceramic.position.y = 1.062;
    this.apparatusGroup.add(ceramic);

    // 2. 3D Bunsen Burner
    const burnerGroup = new THREE.Group();
    const baseMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.45 }));
    const brassMat = this.track(new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.9, roughness: 0.2 }));
    const burnerBase = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.32, 0.44, 0.1, 24)), baseMat);
    burnerBase.position.y = 0.05;
    const collar = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.115, 0.115, 0.14, 18)), brassMat);
    collar.position.y = 0.17;
    const tube = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.075, 0.085, 0.44, 18)), metalMat);
    tube.position.y = 0.42;
    const nozzle = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.035, 0.035, 0.28, 12)), brassMat);
    nozzle.rotation.z = Math.PI / 2;
    nozzle.position.set(0.22, 0.14, 0);
    burnerGroup.add(burnerBase, collar, tube, nozzle);

    const outerFlameGeo = this.track(new THREE.ConeGeometry(0.15, 0.46, 18));
    outerFlameGeo.translate(0, 0.23, 0);
    const outerFlameMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.flameOuter = new THREE.Mesh(outerFlameGeo, outerFlameMat);
    this.flameOuter.position.y = 0.63;
    this.flameOuter.visible = false;

    const innerFlameGeo = this.track(new THREE.ConeGeometry(0.09, 0.3, 18));
    innerFlameGeo.translate(0, 0.15, 0);
    const innerFlameMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.flameInner = new THREE.Mesh(innerFlameGeo, innerFlameMat);
    this.flameInner.position.y = 0.63;
    this.flameInner.visible = false;

    this.flameLight = new THREE.PointLight(0xf97316, 0, 5.5);
    this.flameLight.position.set(0, 0.82, 0);

    burnerGroup.add(this.flameOuter, this.flameInner, this.flameLight);
    this.apparatusGroup.add(burnerGroup);

    // 3. Hero Borosilicate Glass Beaker (y = 1.08)
    this.beakerGroup.position.set(0, 1.08, 0);
    this.apparatusGroup.add(this.beakerGroup);

    const lathePoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.84, 0.0),
      new THREE.Vector2(0.95, 0.1),
      new THREE.Vector2(0.95, 2.28),
      new THREE.Vector2(1.06, 2.42),
      new THREE.Vector2(1.01, 2.45),
      new THREE.Vector2(0.9, 2.29),
      new THREE.Vector2(0.9, 0.12),
      new THREE.Vector2(0.82, 0.05),
      new THREE.Vector2(0.0, 0.05)
    ];
    const beakerGeo = this.track(new THREE.LatheGeometry(lathePoints, 48));
    const glassMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        metalness: 0.02,
        roughness: 0.05,
        transmission: this.isSoftwareGl ? 0 : 0.9,
        transparent: true,
        opacity: this.isSoftwareGl ? 0.16 : 1.0,
        ior: 1.5,
        thickness: 0.18,
        clearcoat: 0.9,
        envMapIntensity: 0.95,
        depthWrite: false
      })
    );
    const beakerMesh = new THREE.Mesh(beakerGeo, glassMat);
    beakerMesh.renderOrder = 10;
    beakerMesh.castShadow = !this.isSoftwareGl;
    this.beakerGroup.add(beakerMesh);

    const scaleTex = this.track(createBeakerScaleTexture());
    scaleTex.anisotropy = maxAniso;
    const scaleGeo = this.track(new THREE.CylinderGeometry(0.956, 0.956, 2.05, 40, 1, true, -0.8, 1.6));
    const scaleMat = this.track(
      new THREE.MeshBasicMaterial({
        map: scaleTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      })
    );
    const scaleMesh = new THREE.Mesh(scaleGeo, scaleMat);
    scaleMesh.position.y = 1.15;
    scaleMesh.rotation.y = 0.25;
    scaleMesh.renderOrder = 11;
    this.beakerGroup.add(scaleMesh);

    // 4. Expressive Lively Face
    this.buildBeakerFace();

    // 5. Multi-Layer Liquid Density Tower + Wave Shader!
    // Honey bottom layer (1.42 g/cm^3)
    const honeyGeo = this.track(new THREE.CylinderGeometry(0.87, 0.87, 1.0, 36));
    honeyGeo.translate(0, 0.5, 0);
    this.honeyLayerMesh = new THREE.Mesh(
      honeyGeo,
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: 0xb45309,
          roughness: 0.15,
          transparent: true,
          opacity: 0.96,
          clearcoat: 0.85,
          depthWrite: false
        })
      )
    );
    this.honeyLayerMesh.position.y = 0.06;
    this.honeyLayerMesh.visible = false;
    this.honeyLayerMesh.renderOrder = 1;
    this.beakerGroup.add(this.honeyLayerMesh);

    // Glycerin layer (1.26 g/cm^3) — distinct cool translucent periwinkle-silver
    const glyGeo = this.track(new THREE.CylinderGeometry(0.87, 0.87, 1.0, 36));
    glyGeo.translate(0, 0.5, 0);
    this.glycerinLayerMesh = new THREE.Mesh(
      glyGeo,
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: 0x94a3b8,
          roughness: 0.1,
          transparent: true,
          opacity: 0.84,
          clearcoat: 1.0,
          depthWrite: false
        })
      )
    );
    this.glycerinLayerMesh.visible = false;
    this.glycerinLayerMesh.renderOrder = 2;
    this.beakerGroup.add(this.glycerinLayerMesh);

    // Aqueous Liquid Cylinder (with custom wave/vortex vertex displacement via onBeforeCompile!)
    const liqGeo = this.track(new THREE.CylinderGeometry(0.87, 0.87, 1.0, 40, 12));
    liqGeo.translate(0, 0.5, 0);
    this.liquidMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        roughness: 0.12,
        metalness: 0.0,
        transparent: true,
        opacity: 0.78,
        clearcoat: 0.85,
        depthWrite: false
      })
    );
    this.liquidMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.waveUniforms.uTime;
      shader.uniforms.uVortex = this.waveUniforms.uVortex;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;
           uniform float uVortex;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float rDist = length(transformed.xz);
           float topMask = smoothstep(0.65, 1.0, transformed.y);
           float ripple = sin(rDist * 10.0 - uTime * 5.0) * 0.015 * (0.35 + uVortex * 1.4);
           float vortexDip = -uVortex * 0.16 * (1.0 - smoothstep(0.0, 0.85, rDist));
           transformed.y += topMask * (ripple + vortexDip);`
        );
    };
    this.liquidMesh = new THREE.Mesh(liqGeo, this.liquidMat);
    this.liquidMesh.position.y = 0.06;
    this.liquidMesh.scale.set(1, 0.001, 1);
    this.liquidMesh.visible = false;
    this.liquidMesh.renderOrder = 3;
    this.beakerGroup.add(this.liquidMesh);

    // Dynamic Meniscus Surface Disc + Crisp Rim Line
    const menGeo = this.track(new THREE.CircleGeometry(0.868, 40));
    this.meniscusMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        roughness: 0.08,
        transparent: true,
        opacity: 0.84,
        clearcoat: 1.0
      })
    );
    this.meniscusMesh = new THREE.Mesh(menGeo, this.meniscusMat);
    this.meniscusMesh.rotation.x = -Math.PI / 2;
    this.meniscusMesh.visible = false;
    this.meniscusMesh.renderOrder = 4;
    this.beakerGroup.add(this.meniscusMesh);

    const rimGeo = this.track(new THREE.TorusGeometry(0.865, 0.016, 10, 44));
    this.meniscusRimMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.72
      })
    );
    this.meniscusRimMesh = new THREE.Mesh(rimGeo, this.meniscusRimMat);
    this.meniscusRimMesh.rotation.x = Math.PI / 2;
    this.meniscusRimMesh.visible = false;
    this.meniscusRimMesh.renderOrder = 5;
    this.beakerGroup.add(this.meniscusRimMesh);

    // Floating Oil Layer (0.91 g/cm^3)
    const oilGeo = this.track(new THREE.CylinderGeometry(0.865, 0.865, 0.24, 36));
    oilGeo.translate(0, 0.12, 0);
    this.oilMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xf59e0b,
        roughness: 0.08,
        transparent: true,
        opacity: 0.94,
        clearcoat: 1.0,
        depthWrite: false
      })
    );
    this.oilLayerMesh = new THREE.Mesh(oilGeo, this.oilMat);
    this.oilLayerMesh.visible = false;
    this.oilLayerMesh.renderOrder = 5;
    this.beakerGroup.add(this.oilLayerMesh);

    // Effervescent Foam Cap
    const foamGeo = this.track(new THREE.CylinderGeometry(0.86, 0.86, 0.22, 28));
    foamGeo.translate(0, 0.11, 0);
    this.foamMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.88,
        transparent: true,
        opacity: 0.92
      })
    );
    this.foamMesh = new THREE.Mesh(foamGeo, this.foamMat);
    this.foamMesh.visible = false;
    this.foamMesh.renderOrder = 6;
    this.beakerGroup.add(this.foamMesh);

    // Settled Precipitate Mound
    const precGeo = this.track(new THREE.CylinderGeometry(0.84, 0.86, 0.18, 28));
    precGeo.translate(0, 0.09, 0);
    this.precipitateMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x2dd4bf,
        roughness: 0.9,
        transparent: true,
        opacity: 0.94
      })
    );
    this.precipitateMesh = new THREE.Mesh(precGeo, this.precipitateMat);
    this.precipitateMesh.position.y = 0.06;
    this.precipitateMesh.visible = false;
    this.precipitateMesh.renderOrder = 1;
    this.beakerGroup.add(this.precipitateMesh);

    // Crystallization Cluster on beaker floor
    const crystalGeo = this.track(new THREE.OctahedronGeometry(0.11, 0));
    const crystalMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.12,
        metalness: 0.12,
        clearcoat: 1.0
      })
    );
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = 0.15 + (i % 3) * 0.22;
      const cMesh = new THREE.Mesh(crystalGeo, crystalMat);
      cMesh.position.set(Math.cos(a) * r, 0.09, Math.sin(a) * r);
      cMesh.rotation.set(i * 0.7, i * 1.1, i * 0.4);
      const s = 0.7 + (i % 4) * 0.25;
      cMesh.scale.set(s, s * 1.35, s);
      this.crystalGroup.add(cMesh);
    }
    this.crystalGroup.visible = false;
    this.beakerGroup.add(this.crystalGroup);

    // Drag-and-drop glowing target ring
    const dropGeo = this.track(new THREE.RingGeometry(1.18, 1.34, 48));
    const dropMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.0
      })
    );
    this.dropRingMesh = new THREE.Mesh(dropGeo, dropMat);
    this.dropRingMesh.rotation.x = -Math.PI / 2;
    this.dropRingMesh.position.y = 1.12;
    this.apparatusGroup.add(this.dropRingMesh);
  }

  private buildBeakerFace() {
    this.faceGroup.position.set(0, 1.88, 0.96);
    this.beakerGroup.add(this.faceGroup);

    const scleraMat = this.track(
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.12, clearcoat: 1.0 })
    );
    const pupilMat = this.track(
      new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.05, metalness: 0.1, clearcoat: 1.0 })
    );
    const lidMat = this.track(new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.4 }));
    const browMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45 }));

    const eyeGeo = this.track(new THREE.SphereGeometry(0.14, 22, 18));
    const pupilGeo = this.track(new THREE.SphereGeometry(0.068, 18, 14));
    const lidGeo = this.track(new THREE.SphereGeometry(0.145, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2));
    const browGeo = this.track(new THREE.CapsuleGeometry(0.025, 0.14, 4, 8));

    const leftEye = new THREE.Mesh(eyeGeo, scleraMat);
    leftEye.position.set(-0.22, 0, 0);
    leftEye.scale.set(1, 1.08, 0.72);
    const rightEye = new THREE.Mesh(eyeGeo, scleraMat);
    rightEye.position.set(0.22, 0, 0);
    rightEye.scale.set(1, 1.08, 0.72);

    this.leftPupil = new THREE.Mesh(pupilGeo, pupilMat);
    this.leftPupil.position.set(-0.22, 0, 0.075);
    this.rightPupil = new THREE.Mesh(pupilGeo, pupilMat);
    this.rightPupil.position.set(0.22, 0, 0.075);

    this.leftEyelid = new THREE.Mesh(lidGeo, lidMat);
    this.leftEyelid.position.set(-0.22, 0.01, 0);
    this.leftEyelid.rotation.x = -Math.PI * 0.45;
    this.rightEyelid = new THREE.Mesh(lidGeo, lidMat);
    this.rightEyelid.position.set(0.22, 0.01, 0);
    this.rightEyelid.rotation.x = -Math.PI * 0.45;

    this.leftBrow = new THREE.Mesh(browGeo, browMat);
    this.leftBrow.rotation.z = Math.PI / 2 + 0.12;
    this.leftBrow.position.set(-0.23, 0.21, 0.04);

    this.rightBrow = new THREE.Mesh(browGeo, browMat);
    this.rightBrow.rotation.z = Math.PI / 2 - 0.12;
    this.rightBrow.position.set(0.23, 0.21, 0.04);

    const mouthGeo = this.track(new THREE.TorusGeometry(0.08, 0.02, 8, 16, Math.PI));
    this.mouthMesh = new THREE.Mesh(mouthGeo, browMat);
    this.mouthMesh.rotation.z = Math.PI;
    this.mouthMesh.position.set(0, -0.17, 0.05);

    this.faceGroup.add(
      leftEye,
      rightEye,
      this.leftPupil,
      this.rightPupil,
      this.leftEyelid,
      this.rightEyelid,
      this.leftBrow,
      this.rightBrow,
      this.mouthMesh
    );
  }

  private buildParticleSystems() {
    // 1. Solid particles InstancedMesh (bold, clearly visible grains & crystals)
    const solidGeo = this.track(new THREE.DodecahedronGeometry(0.062, 0));
    const solidMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.5,
        metalness: 0.22
      })
    );
    this.solidInstanced = new THREE.InstancedMesh(solidGeo, solidMat, this.MAX_SOLIDS);
    this.solidInstanced.frustumCulled = false;
    this.solidInstanced.renderOrder = 7;
    for (let i = 0; i < this.MAX_SOLIDS; i++) {
      this.solidParticles.push({
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 1,
        color: new THREE.Color(0xffffff),
        magnetic: false,
        dissolvedRatio: 0,
        active: false,
        angle: Math.random() * Math.PI * 2,
        radius: Math.random() * 0.72,
        attractedToMagnet: false
      });
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.solidInstanced.setMatrixAt(i, _dummy.matrix);
      this.solidInstanced.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.solidInstanced.instanceMatrix.needsUpdate = true;
    if (this.solidInstanced.instanceColor) this.solidInstanced.instanceColor.needsUpdate = true;
    this.beakerGroup.add(this.solidInstanced);

    // 2. Rising Bubbles InstancedMesh
    const bubbleGeo = this.track(new THREE.SphereGeometry(0.04, 12, 10));
    const bubbleMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.04,
        transparent: true,
        opacity: 0.68,
        clearcoat: 1.0
      })
    );
    this.bubbleInstanced = new THREE.InstancedMesh(bubbleGeo, bubbleMat, this.MAX_BUBBLES);
    this.bubbleInstanced.frustumCulled = false;
    this.bubbleInstanced.renderOrder = 8;
    for (let i = 0; i < this.MAX_BUBBLES; i++) {
      this.bubbles.push({
        x: (Math.random() - 0.5) * 1.3,
        y: 0.1 + Math.random() * 1.2,
        z: (Math.random() - 0.5) * 1.3,
        speed: 0.6 + Math.random() * 1.1,
        scale: 0.4 + Math.random() * 0.95
      });
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.bubbleInstanced.setMatrixAt(i, _dummy.matrix);
    }
    this.bubbleInstanced.instanceMatrix.needsUpdate = true;
    this.beakerGroup.add(this.bubbleInstanced);

    // 3. Soft Radial Steam Wisps (billboard planes with CanvasTexture!)
    const steamTex = this.track(createSteamPuffTexture());
    const steamGeo = this.track(new THREE.PlaneGeometry(0.45, 0.45));
    const steamMat = this.track(
      new THREE.MeshBasicMaterial({
        map: steamTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    this.steamInstanced = new THREE.InstancedMesh(steamGeo, steamMat, this.MAX_STEAM);
    this.steamInstanced.frustumCulled = false;
    this.steamInstanced.renderOrder = 12;
    for (let i = 0; i < this.MAX_STEAM; i++) {
      this.steamPuffs.push({
        x: 0,
        y: -10,
        z: 0,
        vy: 0.55 + Math.random() * 0.55,
        life: Math.random() * 2,
        maxLife: 1.8 + Math.random() * 0.9,
        scale: 0.8 + Math.random() * 1.1
      });
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.steamInstanced.setMatrixAt(i, _dummy.matrix);
    }
    this.steamInstanced.instanceMatrix.needsUpdate = true;
    this.beakerGroup.add(this.steamInstanced);

    // 4. Pour stream cone
    const streamGeo = this.track(new THREE.CylinderGeometry(0.045, 0.12, 1.9, 14));
    this.pourStreamMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.12,
        transparent: true,
        opacity: 0.85
      })
    );
    this.pourStreamMesh = new THREE.Mesh(streamGeo, this.pourStreamMat);
    this.pourStreamMesh.position.set(0, 2.75, 0);
    this.pourStreamMesh.visible = false;
    this.beakerGroup.add(this.pourStreamMesh);
  }

  private buildInteractiveTools() {
    // 1. Glass Stirring Rod
    const rodGeo = this.track(new THREE.CylinderGeometry(0.04, 0.04, 2.75, 16));
    const rodMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        roughness: 0.06,
        metalness: 0.05,
        transparent: true,
        opacity: 0.84,
        clearcoat: 1.0
      })
    );
    const rod = new THREE.Mesh(rodGeo, rodMat);
    rod.position.y = 1.4;
    rod.rotation.z = 0.14;
    const rodTip = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.06, 12, 10)), rodMat);
    rodTip.position.set(-0.18, 2.75, 0);
    this.stirRodGroup.add(rod, rodTip);
    this.stirRodGroup.position.set(0, 0.2, 0);
    this.stirRodGroup.visible = false;
    this.beakerGroup.add(this.stirRodGroup);

    // 2. Bar Magnet (N-S poles)
    const magTex = this.track(createMagnetLabelTexture());
    const magGeo = this.track(new THREE.BoxGeometry(1.35, 0.28, 0.36));
    const magMat = this.track(new THREE.MeshStandardMaterial({ map: magTex, metalness: 0.35, roughness: 0.35 }));
    const magBody = new THREE.Mesh(magGeo, magMat);
    magBody.castShadow = true;
    this.magnetGroup.add(magBody);
    this.magnetGroup.position.set(0, 3.8, 0);
    this.magnetGroup.visible = false;
    this.beakerGroup.add(this.magnetGroup);

    // 3. Filter Funnel & Erlenmeyer Collection Flask
    const standMat = this.track(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.28 }));
    const flaskGlassMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.06,
        transparent: true,
        opacity: 0.44,
        clearcoat: 1.0
      })
    );
    const funnelPts = [
      new THREE.Vector2(0.06, 0.0),
      new THREE.Vector2(0.06, 0.45),
      new THREE.Vector2(0.55, 1.1),
      new THREE.Vector2(0.5, 1.12),
      new THREE.Vector2(0.03, 0.45),
      new THREE.Vector2(0.03, 0.0)
    ];
    const funnelMesh = new THREE.Mesh(this.track(new THREE.LatheGeometry(funnelPts, 28)), flaskGlassMat);
    funnelMesh.position.y = 1.35;

    const paperCone = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.47, 0.56, 24, 1, true)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, side: THREE.DoubleSide, roughness: 0.9 }))
    );
    paperCone.rotation.x = Math.PI;
    paperCone.position.y = 2.15;

    this.filterResidueMesh = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(0.28, 0.25, 18)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xd4a373, roughness: 0.9 }))
    );
    this.filterResidueMesh.rotation.x = Math.PI;
    this.filterResidueMesh.position.y = 2.02;

    const flaskPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.58, 0),
      new THREE.Vector2(0.58, 0.14),
      new THREE.Vector2(0.2, 1.0),
      new THREE.Vector2(0.2, 1.35),
      new THREE.Vector2(0.24, 1.38)
    ];
    const flaskMesh = new THREE.Mesh(this.track(new THREE.LatheGeometry(flaskPts, 28)), flaskGlassMat);
    this.filterFiltrateMesh = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.44, 0.54, 0.45, 24)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.58, roughness: 0.12 }))
    );
    this.filterFiltrateMesh.position.y = 0.24;

    this.filterDropletMesh = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.045, 10, 10)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1 }))
    );
    this.filterDropletMesh.position.y = 1.25;

    const ringArm = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.03, 0.03, 2.5, 10)), standMat);
    ringArm.position.set(0.7, 1.25, 0);
    const ringBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.1, 0.08, 0.9)), standMat);
    ringBase.position.set(0.25, 0.04, 0);

    this.filterRigGroup.add(
      ringBase,
      ringArm,
      flaskMesh,
      this.filterFiltrateMesh,
      this.filterDropletMesh,
      funnelMesh,
      paperCone,
      this.filterResidueMesh
    );
    this.filterRigGroup.position.set(2.35, 0, 0.1);
    this.filterRigGroup.visible = false;
    this.apparatusGroup.add(this.filterRigGroup);

    // 4. Separating Funnel Rig
    const sepStandBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.0, 0.08, 0.9)), standMat);
    sepStandBase.position.set(-0.2, 0.04, 0);
    const sepPole = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.03, 0.03, 2.7, 10)), standMat);
    sepPole.position.set(-0.6, 1.35, 0);
    const sepBulb = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.45, 22, 18)), flaskGlassMat);
    sepBulb.position.y = 2.05;
    const sepOil = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.36, 0.42, 0.26, 20)),
      this.track(new THREE.MeshStandardMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.88, roughness: 0.12 }))
    );
    sepOil.position.y = 2.02;
    const sepStem = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.04, 0.04, 0.65, 12)), flaskGlassMat);
    sepStem.position.y = 1.35;
    const sepValve = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.04, 0.04, 0.24, 10)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.3 }))
    );
    sepValve.rotation.z = Math.PI / 2;
    sepValve.position.y = 1.48;
    const catchCup = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.38, 0.36, 0.72, 20)), flaskGlassMat);
    catchCup.position.y = 0.42;
    const catchWater = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.34, 0.34, 0.4, 20)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.6 }))
    );
    catchWater.position.y = 0.26;
    this.separatorDropletMesh = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.045, 10, 10)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1 }))
    );
    this.separatorDropletMesh.position.y = 0.95;

    this.separatorRigGroup.add(
      sepStandBase,
      sepPole,
      sepBulb,
      sepOil,
      sepStem,
      sepValve,
      catchCup,
      catchWater,
      this.separatorDropletMesh
    );
    this.separatorRigGroup.position.set(-2.35, 0, 0.1);
    this.separatorRigGroup.visible = false;
    this.apparatusGroup.add(this.separatorRigGroup);
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  };

  private handlePointerMove = (e: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
  };

  private handleContextRestored = () => {
    if (!this.disposed) this.tick();
  };

  public setDraggingOver(over: boolean) {
    this.isDraggingOver = over;
  }

  public syncSimulation(state: BeakerState, snapshot: SimulationSnapshot) {
    this.latestState = state;
    this.latestSnapshot = snapshot;

    let cursor = 0;
    for (const group of snapshot.solidGroups) {
      const col = new THREE.Color(group.color);
      for (let i = 0; i < group.count && cursor < this.MAX_SOLIDS; i++) {
        const p = this.solidParticles[cursor];
        const wasInactive = !p.active;
        p.active = true;
        p.color.copy(col);
        p.magnetic = group.magnetic;
        p.dissolvedRatio = group.dissolvedRatio;
        if (wasInactive) {
          p.angle = Math.random() * Math.PI * 2;
          p.radius = 0.08 + Math.random() * 0.66;
          p.x = Math.cos(p.angle) * p.radius;
          p.z = Math.sin(p.angle) * p.radius;
          p.y = 2.1 + Math.random() * 0.6;
          p.vy = -1.2 - Math.random() * 0.8;
          p.baseScale = 0.7 + Math.random() * 0.65;
          p.attractedToMagnet = false;
        }
        cursor++;
      }
    }
    for (let i = cursor; i < this.MAX_SOLIDS; i++) {
      this.solidParticles[i].active = false;
      this.solidParticles[i].attractedToMagnet = false;
    }
  }

  public triggerPourEffect(colorHex: string) {
    this.pourStreamMat.color.set(colorHex);
    this.pourStreamMesh.visible = true;
    this.pourTimer = 0.55;
    this.beakerBounce = 0.16;
  }

  public triggerToolAnimation(toolId: ToolId, residueColor?: string, filtrateColor?: string) {
    if (toolId === 'magnet') {
      this.magnetTimer = 2.1;
      this.magnetGroup.visible = true;
      this.solidParticles.forEach((p) => {
        if (p.active && p.magnetic) {
          p.attractedToMagnet = true;
        }
      });
    } else if (toolId === 'filter') {
      this.filterTimer = 3.6;
      this.filterRigGroup.visible = true;
      if (residueColor) {
        (this.filterResidueMesh.material as THREE.MeshStandardMaterial).color.set(residueColor);
      }
      if (filtrateColor) {
        (this.filterFiltrateMesh.material as THREE.MeshStandardMaterial).color.set(filtrateColor);
        (this.filterDropletMesh.material as THREE.MeshStandardMaterial).color.set(filtrateColor);
      }
    } else if (toolId === 'separator') {
      this.separatorTimer = 3.6;
      this.separatorRigGroup.visible = true;
    }
  }

  public resetCamera() {
    const aspect = (this.container.clientWidth || window.innerWidth) / (this.container.clientHeight || window.innerHeight);
    this.camera.position.set(0.4, 3.8, aspect < 0.85 ? 10.6 : 8.2);
    this.controls.target.set(0, 1.95, 0);
    this.controls.update();
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();

    this.updateSceneAnimation(dt, elapsed);

    if (!this.isSoftwareGl) {
      this.controls.update();
    }
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateSceneAnimation(dt: number, elapsed: number) {
    const state = this.latestState;
    const snap = this.latestSnapshot;

    this.waveUniforms.uTime.value = elapsed;

    // Drag-over highlight ring
    const ringMat = this.dropRingMesh.material as THREE.MeshBasicMaterial;
    const targetRingOpacity = this.isDraggingOver ? 0.78 + Math.sin(elapsed * 8) * 0.15 : 0;
    ringMat.opacity = THREE.MathUtils.damp(ringMat.opacity, targetRingOpacity, 10, dt);
    const ringScale = this.isDraggingOver ? 1.0 + Math.sin(elapsed * 6) * 0.05 : 0.92;
    this.dropRingMesh.scale.setScalar(ringScale);

    // Beaker squash/bounce on drop
    if (this.beakerBounce > 0) {
      this.beakerBounce = Math.max(0, this.beakerBounce - dt * 0.7);
      const wave = Math.sin(this.beakerBounce * 28) * this.beakerBounce * 0.35;
      this.beakerGroup.scale.set(1 + wave * 0.4, 1 - wave * 0.5, 1 + wave * 0.4);
    } else {
      this.beakerGroup.scale.set(1, 1, 1);
    }

    // Pour stream timer
    if (this.pourTimer > 0) {
      this.pourTimer -= dt;
      this.pourStreamMesh.scale.set(1, Math.min(1, this.pourTimer * 3), 1);
      if (this.pourTimer <= 0) {
        this.pourStreamMesh.visible = false;
      }
    }

    if (!state || !snap) return;

    this.waveUniforms.uVortex.value = THREE.MathUtils.damp(
      this.waveUniforms.uVortex.value,
      snap.vortexIntensity,
      5,
      dt
    );

    // 1. Multi-Layer Density Tower Stacking (Honey -> Glycerin -> Aqueous -> Oil -> Foam)
    let currentY = 0.06;

    if (snap.hasHoneyLayer) {
      const targetHoneyH = snap.honeyLevel * 1.8;
      this.honeyLayerMesh.visible = true;
      this.honeyLayerMesh.position.y = currentY;
      this.honeyLayerMesh.scale.y = THREE.MathUtils.damp(this.honeyLayerMesh.scale.y, targetHoneyH, 7, dt);
      currentY += this.honeyLayerMesh.scale.y;
    } else {
      this.honeyLayerMesh.visible = false;
    }

    if (snap.hasGlycerinLayer) {
      const targetGlyH = snap.glycerinLevel * 1.8;
      this.glycerinLayerMesh.visible = true;
      this.glycerinLayerMesh.position.y = currentY;
      this.glycerinLayerMesh.scale.y = THREE.MathUtils.damp(this.glycerinLayerMesh.scale.y, targetGlyH, 7, dt);
      currentY += this.glycerinLayerMesh.scale.y;
    } else {
      this.glycerinLayerMesh.visible = false;
    }

    const targetLiqHeight = Math.max(0.001, snap.liquidLevel * 1.9);
    if (snap.liquidLevel > 0.01) {
      this.liquidMesh.visible = true;
      this.liquidMesh.position.y = currentY;
      this.liquidMesh.scale.y = THREE.MathUtils.damp(this.liquidMesh.scale.y, targetLiqHeight, 7, dt);
      _targetColor.set(snap.liquidColor);
      this.liquidMat.color.lerp(_targetColor, 1 - Math.exp(-5 * dt));
      this.liquidMat.opacity = THREE.MathUtils.damp(this.liquidMat.opacity, snap.liquidOpacity, 6, dt);

      currentY += this.liquidMesh.scale.y;

      this.meniscusMesh.visible = true;
      this.meniscusMesh.position.y = currentY + 0.003;
      this.meniscusMat.color.copy(this.liquidMat.color).offsetHSL(0, 0, 0.08);
      this.meniscusRimMesh.visible = true;
      this.meniscusRimMesh.position.y = currentY + 0.004;
      this.meniscusRimMat.color.copy(this.liquidMat.color).offsetHSL(0, 0, 0.2);
    } else {
      this.liquidMesh.visible = false;
      this.meniscusMesh.visible = currentY > 0.08;
      this.meniscusRimMesh.visible = currentY > 0.08;
      if (this.meniscusMesh.visible) {
        this.meniscusMesh.position.y = currentY + 0.003;
        this.meniscusMat.color.set(snap.hasGlycerinLayer ? 0x94a3b8 : 0xd97706);
        this.meniscusRimMesh.position.y = currentY + 0.004;
        this.meniscusRimMat.color.set(0xffffff);
      }
    }

    if (snap.hasOilLayer) {
      this.oilLayerMesh.visible = true;
      this.oilLayerMesh.position.y = currentY;
      this.oilLayerMesh.rotation.y = elapsed * 0.3;
      currentY += 0.24;
      this.meniscusRimMesh.visible = true;
      this.meniscusRimMesh.position.y = currentY + 0.003;
      this.meniscusRimMat.color.set(0xfde68a);
    } else {
      this.oilLayerMesh.visible = false;
    }

    if (snap.foamLevel > 0.05 && currentY > 0.1) {
      this.foamMesh.visible = true;
      this.foamMesh.position.y = currentY - 0.04;
      const foamPulse = 0.8 + Math.sin(elapsed * 14) * 0.15;
      this.foamMesh.scale.y = THREE.MathUtils.damp(this.foamMesh.scale.y, snap.foamLevel * 1.3 * foamPulse, 6, dt);
    } else {
      this.foamMesh.visible = false;
    }

    if (snap.precipitateAmount > 0.05 && snap.precipitateColor) {
      this.precipitateMesh.visible = true;
      this.precipitateMat.color.set(snap.precipitateColor);
      this.precipitateMesh.scale.y = THREE.MathUtils.damp(this.precipitateMesh.scale.y, snap.precipitateAmount * 1.2, 4, dt);
    } else {
      this.precipitateMesh.visible = false;
    }

    if (snap.crystalAmount > 0.05 && snap.crystalColor) {
      this.crystalGroup.visible = true;
      this.crystalGroup.scale.setScalar(snap.crystalAmount);
      this.crystalGroup.children.forEach((child) => {
        const m = (child as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
        m.color.set(snap.crystalColor!);
      });
    } else {
      this.crystalGroup.visible = false;
    }

    // 2. Bunsen Burner Flame & Ceramic Heat Glow
    if (state.isHeating) {
      this.flameOuter.visible = true;
      this.flameInner.visible = true;
      const flicker = 0.92 + Math.sin(elapsed * 26) * 0.08 + Math.cos(elapsed * 19) * 0.05;
      this.flameOuter.scale.set(1, flicker, 1);
      this.flameInner.scale.set(1, flicker * 0.95, 1);
      this.flameLight.intensity = 1.8 * flicker;
      this.ceramicGlowMat.emissiveIntensity = THREE.MathUtils.damp(this.ceramicGlowMat.emissiveIntensity, 0.75, 3, dt);
    } else {
      this.flameOuter.visible = false;
      this.flameInner.visible = false;
      this.flameLight.intensity = 0;
      this.ceramicGlowMat.emissiveIntensity = THREE.MathUtils.damp(this.ceramicGlowMat.emissiveIntensity, 0, 3, dt);
    }

    // 3. Stirring Rod Animation
    if (state.isStirring) {
      this.stirRodGroup.visible = true;
      this.stirRodGroup.position.x = Math.cos(elapsed * 6.5) * 0.28;
      this.stirRodGroup.position.z = Math.sin(elapsed * 6.5) * 0.28;
      this.stirRodGroup.rotation.y = -elapsed * 6.5;
    } else {
      this.stirRodGroup.visible = false;
    }

    // 4. Bar Magnet Sweep
    if (this.magnetTimer > 0) {
      this.magnetTimer -= dt;
      const t = 1 - this.magnetTimer / 2.1;
      const dipY = t < 0.5 ? THREE.MathUtils.lerp(3.6, 2.55, t * 2) : THREE.MathUtils.lerp(2.55, 3.8, (t - 0.5) * 2);
      this.magnetGroup.position.set(Math.sin(t * Math.PI * 2) * 0.25, dipY, 0);
      this.magnetGroup.rotation.y = Math.sin(t * Math.PI) * 0.4;
      if (this.magnetTimer <= 0) {
        this.magnetGroup.visible = false;
      }
    }

    // 5. Filter & Separator Rig Timers + Dripping Droplets
    if (this.filterTimer > 0) {
      this.filterTimer -= dt;
      this.filterRigGroup.position.x = THREE.MathUtils.damp(this.filterRigGroup.position.x, 2.15, 6, dt);
      const dropCycle = (elapsed * 2.2) % 1;
      this.filterDropletMesh.position.y = THREE.MathUtils.lerp(1.32, 0.42, dropCycle);
      if (this.filterTimer <= 0) this.filterRigGroup.visible = false;
    }
    if (this.separatorTimer > 0) {
      this.separatorTimer -= dt;
      this.separatorRigGroup.position.x = THREE.MathUtils.damp(this.separatorRigGroup.position.x, -2.15, 6, dt);
      const dropCycle = (elapsed * 2.5) % 1;
      this.separatorDropletMesh.position.y = THREE.MathUtils.lerp(1.02, 0.42, dropCycle);
      if (this.separatorTimer <= 0) this.separatorRigGroup.visible = false;
    }

    // 6. Solid Particles
    const floorY = 0.09;
    const liqTopY = Math.max(floorY + 0.1, currentY);
    for (let i = 0; i < this.MAX_SOLIDS; i++) {
      const p = this.solidParticles[i];
      if (!p.active || p.dissolvedRatio >= 0.96) {
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.solidInstanced.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      if (p.attractedToMagnet && this.magnetGroup.visible) {
        _vec3.set(this.magnetGroup.position.x, this.magnetGroup.position.y - 0.16, this.magnetGroup.position.z);
        p.x = THREE.MathUtils.damp(p.x, _vec3.x + (Math.random() - 0.5) * 0.35, 9, dt);
        p.y = THREE.MathUtils.damp(p.y, _vec3.y, 9, dt);
        p.z = THREE.MathUtils.damp(p.z, _vec3.z + (Math.random() - 0.5) * 0.15, 9, dt);
      } else if (state.isStirring && currentY > 0.1) {
        p.angle += dt * (4.2 + (1 - p.radius) * 3.0);
        const swirlY = floorY + 0.08 + ((Math.sin(p.angle * 0.5 + i) + 1) * 0.5) * Math.max(0.2, liqTopY - 0.25);
        p.x = THREE.MathUtils.damp(p.x, Math.cos(p.angle) * p.radius, 8, dt);
        p.z = THREE.MathUtils.damp(p.z, Math.sin(p.angle) * p.radius, 8, dt);
        p.y = THREE.MathUtils.damp(p.y, swirlY, 6, dt);
      } else {
        if (p.y > floorY + (i % 4) * 0.022) {
          p.vy -= 4.8 * dt;
          p.y += p.vy * dt;
          if (p.y <= floorY + (i % 4) * 0.022) {
            p.y = floorY + (i % 4) * 0.022;
            p.vy = 0;
          }
        }
      }

      const scale = p.baseScale * (1 - p.dissolvedRatio * 0.92);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(i * 0.5 + p.angle * 0.2, p.angle, 0);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();
      this.solidInstanced.setMatrixAt(i, _dummy.matrix);
      this.solidInstanced.setColorAt(i, p.color);
    }
    this.solidInstanced.instanceMatrix.needsUpdate = true;
    if (this.solidInstanced.instanceColor) this.solidInstanced.instanceColor.needsUpdate = true;

    // 7. Rising Bubbles
    const activeBubbles = Math.floor(snap.bubbleRate * this.MAX_BUBBLES);
    for (let i = 0; i < this.MAX_BUBBLES; i++) {
      const b = this.bubbles[i];
      if (i >= activeBubbles || currentY < 0.1) {
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.bubbleInstanced.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      b.y += b.speed * (0.8 + snap.bubbleRate * 1.4) * dt;
      if (b.y > liqTopY) {
        b.y = 0.08 + Math.random() * 0.15;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.72;
        b.x = Math.cos(a) * r;
        b.z = Math.sin(a) * r;
      }
      _dummy.position.set(b.x + Math.sin(elapsed * 5 + i) * 0.03, b.y, b.z);
      _dummy.scale.setScalar(b.scale);
      _dummy.updateMatrix();
      this.bubbleInstanced.setMatrixAt(i, _dummy.matrix);
    }
    this.bubbleInstanced.instanceMatrix.needsUpdate = true;

    // 8. Soft Radial Steam Wisps (billboard toward camera!)
    const activeSteam = Math.floor(snap.steamRate * this.MAX_STEAM);
    for (let i = 0; i < this.MAX_STEAM; i++) {
      const s = this.steamPuffs[i];
      if (i >= activeSteam) {
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.steamInstanced.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      s.life += dt;
      if (s.life >= s.maxLife) {
        s.life = 0;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.52;
        s.x = Math.cos(a) * r;
        s.z = Math.sin(a) * r;
        s.y = Math.max(liqTopY + 0.1, 1.8);
      }
      const prog = s.life / s.maxLife;
      s.y += s.vy * dt;
      const puffScale = s.scale * Math.sin(prog * Math.PI);
      _dummy.position.set(s.x + Math.sin(elapsed * 2 + i) * 0.12, s.y, s.z);
      _dummy.quaternion.copy(this.camera.quaternion);
      _dummy.scale.setScalar(Math.max(0.01, puffScale));
      _dummy.updateMatrix();
      this.steamInstanced.setMatrixAt(i, _dummy.matrix);
    }
    this.steamInstanced.instanceMatrix.needsUpdate = true;

    // 9. Expressive Beaker Character Face Animation
    this.blinkTimer -= dt;
    let blinkScale = 0.01;
    if (this.blinkTimer <= 0) {
      if (this.blinkTimer > -0.14) {
        blinkScale = 1.0;
      } else {
        this.blinkTimer = 2.6 + Math.random() * 2.5;
      }
    }

    const px = THREE.MathUtils.clamp(this.pointerNdc.x * 0.04, -0.04, 0.04);
    const py = THREE.MathUtils.clamp(this.pointerNdc.y * 0.035, -0.035, 0.035);
    this.leftPupil.position.set(-0.22 + px, py, 0.085);
    this.rightPupil.position.set(0.22 + px, py, 0.085);

    const mood = snap.beakerMood;
    if (mood === 'fizzy') {
      this.leftEyelid.scale.y = 0.01;
      this.rightEyelid.scale.y = 0.01;
      this.leftBrow.position.y = 0.25 + Math.sin(elapsed * 16) * 0.02;
      this.rightBrow.position.y = 0.25 + Math.sin(elapsed * 16) * 0.02;
      this.mouthMesh.rotation.z = 0;
      this.mouthMesh.scale.setScalar(1.25 + Math.sin(elapsed * 14) * 0.12);
    } else if (mood === 'sparkle' || mood === 'happy') {
      this.leftEyelid.scale.y = blinkScale;
      this.rightEyelid.scale.y = blinkScale;
      this.leftBrow.position.y = 0.23;
      this.rightBrow.position.y = 0.23;
      this.mouthMesh.rotation.z = Math.PI;
      this.mouthMesh.scale.setScalar(1.2);
    } else if (mood === 'hot') {
      this.leftEyelid.scale.y = Math.max(blinkScale, 0.35);
      this.rightEyelid.scale.y = Math.max(blinkScale, 0.35);
      this.leftBrow.position.y = 0.19;
      this.rightBrow.position.y = 0.19;
      this.mouthMesh.rotation.z = 0;
      this.mouthMesh.scale.set(1.1, 0.7, 1);
    } else {
      this.leftEyelid.scale.y = blinkScale;
      this.rightEyelid.scale.y = blinkScale;
      this.leftBrow.position.y = 0.21;
      this.rightBrow.position.y = 0.21;
      this.mouthMesh.rotation.z = Math.PI;
      this.mouthMesh.scale.setScalar(0.95);
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.dispose();
    this.disposableResources.forEach((r) => r.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
