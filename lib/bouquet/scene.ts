/**
 * Cảnh three.js: renderer + hậu kỳ bloom, camera, điều khiển xoay/zoom,
 * bó hoa (một THREE.Points duy nhất), con bướm, vệt bụi sáng, bụi lơ lửng.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildBouquet, CAMERA_HOME, PHOTO } from './composition';
import { buildButterfly, BUTTERFLY_SCALE } from './shapes/butterfly';
import { flightPath, BUILD_END } from './timeline';
import { buildPortrait, loadImageData } from './portrait';
import { POS_SCALE, SIZE_SCALE, DELAY_SCALE, type CloudData } from './cloud';
import * as S from './shaders';
import { vec, TAU } from './math';
import { Rng } from './random';

export type Quality = 'low' | 'medium' | 'high';
export type Backdrop = 'night' | 'studio';

/** Khoảng cách giữa các hạt (đơn vị thế giới) theo mức chất lượng. */
export const QUALITY_SPACING: Record<Quality, number> = { low: 0.012, medium: 0.0085, high: 0.0064 };
/** Bước lấy mẫu ảnh chân dung (pixel ảnh) theo mức chất lượng. */
const PORTRAIT_STEP: Record<Quality, number> = { low: 2.1, medium: 1.45, high: 1.1 };
/**
 * Que cắm ảnh: cố định trong bó hoa, CẮM TỪ NGỌN XUỐNG giữa các bông (như ảnh mẫu):
 *   • tấm ảnh đứng ở ngọn vòm hoa, lùi vào gần tâm (z nhỏ) → các bông phía trước che phần thân dưới,
 *   • phần mặt nhô lên trên các bông, que cắm sâu vào giữa bó hoa (khuất trong hoa),
 *   • hơi ngả ra sau để nhìn từ trên xuống (góc chụp) vẫn thấy rõ mặt.
 */
const PICK_CENTER = new THREE.Vector3(-0.03, 1.98, 0.22);
const PICK_HEIGHT = 0.86;
const PICK_TILT = (8 * Math.PI) / 180;
const PICK_RIGHT = new THREE.Vector3(1, 0, 0);
const PICK_UP = new THREE.Vector3(0, Math.cos(PICK_TILT), -Math.sin(PICK_TILT));
const PICK_NORMAL = new THREE.Vector3(0, Math.sin(PICK_TILT), Math.cos(PICK_TILT));

export interface SceneStats {
  fps: number;
  points: number;
  gpu: string;
  buildMs: number;
}

export interface SceneOptions {
  onStats?: (s: SceneStats) => void;
  /** bắt đầu từ giây thứ t của hiệu ứng (dùng để kiểm thử) */
  startTime?: number;
  /** đứng yên thời gian (dùng để chụp ảnh so sánh) */
  freeze?: boolean;
  backdrop?: Backdrop;
  /** tự xoay chậm quanh bó hoa (mặc định tắt) */
  autoRotate?: boolean;
  /** ảnh chân dung (PNG nền trong suốt); null = không dùng */
  portraitUrl?: string | null;
  /** gọi khi bó hoa đã lắp ráp xong (để hiện nút) */
  onAssembled?: () => void;
  /** gọi khi chân dung được bật / tắt */
  onPortrait?: (visible: boolean) => void;
  /** gọi khi hiệu ứng lắp ráp bắt đầu lại (nhấp đúp) — để giao diện ẩn nút "Ú òa" cho tới khi dựng xong */
  onReplay?: () => void;
  /** chưa chạy hiệu ứng lắp ráp sau khi dựng xong — đợi gọi begin() (để khớp với lúc nhạc bắt đầu) */
  holdStart?: boolean;
}

const PHOTO_ASPECT = PHOTO.width / PHOTO.height;
/** độ phân giải render tối đa (×devicePixelRatio) — ưu tiên nét */
const MAX_PIXEL_RATIO = 3;
/**
 * Trần tổng số điểm ảnh của bộ đệm render (~5 megapixel): điện thoại ×3 (~3 MP) vẫn nét tối đa,
 * màn 4K được giới hạn nhẹ để bộ đệm HDR không ngốn hàng trăm MB bộ nhớ.
 */
const MAX_RENDER_PIXELS = 5.2e6;

/** Sau khi dữ liệu đã lên GPU thì bỏ bản sao trong RAM của JavaScript (không cần dùng lại). */
function freeAfterUpload(attr: THREE.BufferAttribute): THREE.BufferAttribute {
  return attr.onUpload(function (this: THREE.BufferAttribute) {
    (this as unknown as { array: ArrayLike<number> | null }).array = null;
  });
}
/** lưới an toàn: chỉ khi FPS thấp hơn mức này kéo dài ~3 giây mới hạ độ phân giải, không thấp hơn MIN */
const SAFETY_FPS = 20;
const MIN_PIXEL_RATIO = 1.25;
const LIGHT_DIR = new THREE.Vector3(-0.45, 0.8, 0.65).normalize();

/** Vệt bụi con bướm để lại: bộ đệm vòng, vị trí theo tuổi được tính trên GPU. */
class Trail {
  readonly points: THREE.Points;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly birth: Float32Array;
  private readonly life: Float32Array;
  private readonly seed: Float32Array;
  private i = 0;

  constructor(
    private readonly max: number,
    material: THREE.ShaderMaterial,
  ) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.birth = new Float32Array(max).fill(-1e6);
    this.life = new Float32Array(max).fill(1);
    this.seed = new Float32Array(max);
    const dyn = <T extends THREE.BufferAttribute>(a: T) => a.setUsage(THREE.DynamicDrawUsage) as T;
    this.geo.setAttribute('position', dyn(new THREE.BufferAttribute(this.pos, 3)));
    this.geo.setAttribute('aVel', dyn(new THREE.BufferAttribute(this.vel, 3)));
    this.geo.setAttribute('aBirth', dyn(new THREE.BufferAttribute(this.birth, 1)));
    this.geo.setAttribute('aLife', dyn(new THREE.BufferAttribute(this.life, 1)));
    this.geo.setAttribute('aSeed', dyn(new THREE.BufferAttribute(this.seed, 1)));
    this.points = new THREE.Points(this.geo, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  spawn(p: THREE.Vector3, v: THREE.Vector3, t: number, life: number, seed: number) {
    const i = this.i;
    this.i = (this.i + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.birth[i] = t;
    this.life[i] = life;
    this.seed[i] = seed;
  }

  commit() {
    for (const name of ['position', 'aVel', 'aBirth', 'aLife', 'aSeed']) this.geo.getAttribute(name).needsUpdate = true;
  }

  reset() {
    this.birth.fill(-1e6);
    this.commit();
  }

  dispose() {
    this.geo.dispose();
  }
}

function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const raw = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const angle = /^ANGLE \((.*)\)$/.exec(raw);
  const name = angle ? (angle[1].split(', ')[1] ?? angle[1]) : raw;
  return name.replace(/\(0x[0-9a-f]+\)/i, '').replace(/\s*(Direct3D|OpenGL|Vulkan|Metal).*$/i, '').trim();
}

function backdropTexture(mode: Backdrop): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(256, 230, 20, 256, 256, 380);
  if (mode === 'night') {
    grad.addColorStop(0, '#1c1522');
    grad.addColorStop(0.55, '#0c0a11');
    grad.addColorStop(1, '#030305');
  } else {
    // xám studio giống nền ảnh mẫu (#979a9f)
    grad.addColorStop(0, '#a7aaaf');
    grad.addColorStop(1, '#8c8f94');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class BouquetScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private readonly scene = new THREE.Scene();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly ro: ResizeObserver;
  private readonly gpu: string;

  private readonly shared = {
    uTime: { value: 0 },
    uSizeScale: { value: 800 },
    uMaxPoint: { value: 128 },
    /** vòng bay của bướm: (co ngang, co bán kính, nâng cao) — đổi theo tỉ lệ màn hình */
    uOrbit: { value: new THREE.Vector3(1, 1, 0) },
  };
  private readonly bouquetMat: THREE.ShaderMaterial;
  private readonly butterflyMat: THREE.ShaderMaterial;
  private readonly trail: Trail;
  private readonly butterfly = new THREE.Group();
  private readonly dust: THREE.Points;
  private bouquet: THREE.Points | null = null;
  private backdrop: THREE.CanvasTexture | null = null;
  private portrait: THREE.Points | null = null;
  private readonly portraitMat: THREE.ShaderMaterial;
  private portraitImage: Promise<ImageData | null> | null = null;
  private portraitTarget = 0;
  private portraitProgress = 0;
  private assembledFired = false;

  private t0 = 0;
  private started = false;
  private time = 0;
  private lastFrame = 0;
  private fpsFrames = 0;
  private fpsSince = 0;
  private points = 0;
  private buildMs = 0;
  private buildToken = 0;
  private builtQuality: Quality | null = null;
  private userMoved = false;
  private disposed = false;
  private perfSince = 0;
  private perfFrames = 0;
  /** giới hạn pixel ratio do lưới an toàn hiệu năng hạ xuống (mặc định không giới hạn thêm) */
  private prLimit = MAX_PIXEL_RATIO;
  private readonly rng = new Rng(99);

  constructor(
    private readonly host: HTMLElement,
    private readonly opts: SceneOptions = {},
  ) {
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    // pixel ratio thật được tính trong resize(): ưu tiên nét, có trần tổng điểm ảnh (MAX_RENDER_PIXELS)
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral giữ đúng sắc độ màu gốc (hồng không bị bệch trắng như ACES)
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    host.appendChild(renderer.domElement);
    this.renderer = renderer;
    const gl = renderer.getContext();
    this.gpu = gpuName(gl);
    this.shared.uMaxPoint.value = Math.min(256, (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array)[1] || 64);

    this.camera = new THREE.PerspectiveCamera(CAMERA_HOME.fov, 1, 0.05, 100);
    this.camera.position.set(CAMERA_HOME.position.x, CAMERA_HOME.position.y, CAMERA_HOME.position.z);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.target.set(CAMERA_HOME.target.x, CAMERA_HOME.target.y, CAMERA_HOME.target.z);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.6;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 18;
    this.controls.maxPolarAngle = Math.PI * 0.82;
    this.controls.autoRotate = opts.autoRotate ?? false;
    this.controls.autoRotateSpeed = 1.0; // ~60 giây một vòng
    this.controls.addEventListener('start', () => (this.userMoved = true));
    this.controls.update();
    // nhấp / chạm đúp vào bó hoa → xem lại hiệu ứng lắp ráp. Tự nhận diện thay vì dùng 'dblclick' vì
    // canvas đặt touch-action: none (để kéo xoay mượt) nên nhiều trình duyệt di động không phát 'dblclick'.
    renderer.domElement.addEventListener('pointerdown', this.onTapDown);
    renderer.domElement.addEventListener('pointerup', this.onTapUp);
    // dữ liệu hạt đã bỏ khỏi RAM sau khi lên GPU → nếu mất ngữ cảnh WebGL thì dựng lại
    renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    // hậu kỳ: render vào buffer HDR → bloom → tone map. Số mẫu MSAA chọn trong resize() theo mật độ điểm ảnh:
    // màn thường dùng MSAA ×2 cho mép hạt mịn; màn mật độ cao (≥1.5) đã đủ mịn → tắt MSAA, tiết kiệm bộ nhớ.
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.55, 0.78);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.bouquetMat = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        // hạt trái tim phủ ít diện tích hơn hạt tròn → nhích kích thước lên một chút để mặt hoa vẫn kín
        uPointScale: { value: 1.25 },
        uLightDir: { value: LIGHT_DIR },
        uExposure: { value: 1 },
        uSparkle: { value: 1 },
        uDim: { value: 1 },
        uPosScale: { value: POS_SCALE },
        uSizeMax: { value: SIZE_SCALE },
        uDelayScale: { value: DELAY_SCALE },
      },
      vertexShader: S.bouquetVertex,
      fragmentShader: S.bouquetFragment,
      alphaToCoverage: true,
    });

    this.portraitMat = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        uProgress: { value: 0 },
        uPointSize: { value: 0.005 },
        uBright: { value: 1 },
        uCardNormal: { value: PICK_NORMAL },
      },
      vertexShader: S.portraitVertex,
      fragmentShader: S.bouquetFragment,
      alphaToCoverage: true,
    });

    // con bướm
    const bf = buildButterfly();
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(bf.position, 3));
    bg.setAttribute('aColor', new THREE.BufferAttribute(bf.color, 3));
    bg.setAttribute('aSize', new THREE.BufferAttribute(bf.size, 1));
    bg.setAttribute('aSide', new THREE.BufferAttribute(bf.side, 1));
    bg.setAttribute('aHind', new THREE.BufferAttribute(bf.hind, 1));
    this.butterflyMat = new THREE.ShaderMaterial({
      uniforms: { ...this.shared, uFlap: { value: 0 }, uGlow: { value: 1.2 } },
      vertexShader: S.butterflyVertex,
      fragmentShader: S.glowFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const bfPoints = new THREE.Points(bg, this.butterflyMat);
    bfPoints.frustumCulled = false;
    bfPoints.renderOrder = 2;
    this.butterfly.add(bfPoints);
    this.butterfly.scale.setScalar(BUTTERFLY_SCALE);
    this.scene.add(this.butterfly);

    const softMat = (vertexShader: string, extra: Record<string, THREE.IUniform> = {}) =>
      new THREE.ShaderMaterial({
        uniforms: { ...this.shared, ...extra },
        vertexShader,
        fragmentShader: S.softFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
    this.trail = new Trail(3000, softMat(S.trailVertex));
    this.scene.add(this.trail.points);
    this.dust = this.makeDust(softMat(S.dustVertex, { uDust: { value: 1 } }));
    this.scene.add(this.dust);

    this.setBackdrop(opts.backdrop ?? 'night');

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    renderer.setAnimationLoop(this.frame);
  }

  private makeDust(mat: THREE.ShaderMaterial): THREE.Points {
    const n = 650;
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    const speed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = 0.6 + Math.sqrt(this.rng.next()) * 2.4;
      const a = this.rng.next() * TAU;
      pos.set([r * Math.cos(a), this.rng.range(-1.3, 2.5), r * Math.sin(a)], i * 3);
      seed[i] = this.rng.next();
      speed[i] = this.rng.range(0.015, 0.06) * (this.rng.next() < 0.5 ? -1 : 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false;
    p.renderOrder = 4;
    return p;
  }

  /** Dựng (hoặc dựng lại) bó hoa với mức chất lượng q. */
  async build(q: Quality): Promise<void> {
    if (q === this.builtQuality) return;
    const token = ++this.buildToken;
    // nhường một khung hình để giao diện kịp hiện "đang dựng..."
    await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    if (this.disposed || token !== this.buildToken) return;
    const res = buildBouquet(QUALITY_SPACING[q]);
    if (this.disposed || token !== this.buildToken) return;

    const c = res.cloud;
    const geo = new THREE.BufferGeometry();
    // dữ liệu đã nén (20 byte/hạt): normalized = true → GPU tự đổi số nguyên về [-1, 1] / [0, 1]
    const attr = (name: string, a: ArrayLike<number> & { length: number }, size: number, normalized: boolean) =>
      geo.setAttribute(name, freeAfterUpload(new THREE.BufferAttribute(a as unknown as Int16Array, size, normalized)));
    attr('position', c.position, 3, true);
    attr('aNormal', c.normal, 3, true);
    attr('aColor', c.color, 3, true);
    attr('aSize', c.size, 1, true);
    attr('aDelay', c.delay, 1, true);
    attr('aScatter', c.scatter, 3, true);
    attr('aRand', c.rand, 1, true);
    attr('aMat', c.mat, 1, false);
    // three.js cần "khối cầu bao" để sắp thứ tự vẽ; đặt sẵn theo kích thước thật của bó hoa
    // (dữ liệu toạ độ đã bị xoá khỏi RAM sau khi lên GPU nên không để three.js tự tính lại)
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 2.6);
    const pts = new THREE.Points(geo, this.bouquetMat);
    pts.frustumCulled = false;
    pts.renderOrder = 1;
    if (this.bouquet) {
      this.scene.remove(this.bouquet);
      this.bouquet.geometry.dispose();
    }
    this.bouquet = pts;
    this.scene.add(pts);
    this.points = c.count;
    this.buildMs = res.ms;
    this.builtQuality = q;
    this.resize();
    if (!this.started && !this.opts.holdStart) this.replay();
    if (new URLSearchParams(window.location.search).has('debug')) {
      console.info('[bouquet]', q, c.count, 'points', Math.round(res.ms) + 'ms', JSON.stringify(res.parts));
    }
    await this.buildPortrait(q, c, token);
  }

  /** Dựng chân dung bằng hạt từ ảnh (nếu có). Lỗi tải ảnh → bỏ qua, bó hoa vẫn chạy. */
  private async buildPortrait(q: Quality, cloud: CloudData, token: number): Promise<void> {
    const url = this.opts.portraitUrl === undefined ? '/portrait.png' : this.opts.portraitUrl;
    if (!url) return;
    this.portraitImage ??= loadImageData(url).catch((e: unknown) => {
      console.warn('[bouquet] không tải được ảnh chân dung', e);
      return null;
    });
    const img = await this.portraitImage;
    if (!img || this.disposed || token !== this.buildToken) return;
    const d = buildPortrait(img, PORTRAIT_STEP[q], cloud);
    // vị trí cố định của từng hạt trên tấm ảnh (toạ độ thế giới)
    const target = new Float32Array(d.count * 3);
    for (let i = 0; i < d.count; i++) {
      const ox = d.offset[i * 2] * PICK_HEIGHT;
      const oy = d.offset[i * 2 + 1] * PICK_HEIGHT;
      target[i * 3] = PICK_CENTER.x + PICK_RIGHT.x * ox + PICK_UP.x * oy;
      target[i * 3 + 1] = PICK_CENTER.y + PICK_RIGHT.y * ox + PICK_UP.y * oy;
      target[i * 3 + 2] = PICK_CENTER.z + PICK_RIGHT.z * ox + PICK_UP.z * oy;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', freeAfterUpload(new THREE.BufferAttribute(d.start, 3)));
    geo.setAttribute('aTarget', freeAfterUpload(new THREE.BufferAttribute(target, 3)));
    geo.setAttribute('aColor', freeAfterUpload(new THREE.BufferAttribute(d.color, 3, true)));
    geo.setAttribute('aGlow', freeAfterUpload(new THREE.BufferAttribute(d.glow, 1)));
    geo.setAttribute('aOrder', freeAfterUpload(new THREE.BufferAttribute(d.order, 1)));
    geo.setAttribute('aRand', freeAfterUpload(new THREE.BufferAttribute(d.rand, 1)));
    geo.boundingSphere = new THREE.Sphere(PICK_CENTER.clone(), 1.6);
    const pts = new THREE.Points(geo, this.portraitMat);
    pts.frustumCulled = false;
    pts.renderOrder = 1;
    if (this.portrait) {
      this.scene.remove(this.portrait);
      this.portrait.geometry.dispose();
    }
    this.portrait = pts;
    this.scene.add(pts);
    this.portraitMat.uniforms.uPointSize.value = d.spacing * PICK_HEIGHT * 1.9;
    this.points = (this.bouquet?.geometry.getAttribute('position').count ?? 0) + d.count;
    // ảnh tải xong sau khi bó hoa đã lắp ráp → báo lại để giao diện hiện nút
    if (this.assembledFired) this.opts.onAssembled?.();
  }

  /** Hiện / ẩn chân dung: hạt bay từ các bông hoa lên thành ảnh, hoặc bay ngược về. */
  setPortraitVisible(on: boolean): void {
    this.portraitTarget = on ? 1 : 0;
    this.opts.onPortrait?.(on);
  }

  get hasPortrait(): boolean {
    return this.portrait !== null;
  }

  /** Bắt đầu hiệu ứng lắp ráp (dùng với holdStart) — chỉ chạy một lần. */
  begin(): void {
    if (!this.started) this.replay();
  }

  /** Chạy lại hiệu ứng lắp ráp từ đầu. */
  replay(): void {
    this.resetView(); // xem lại từ đầu → trả góc nhìn và mức zoom về mặc định
    this.started = true;
    this.t0 = performance.now();
    this.trail.reset();
    this.portraitProgress = 0;
    this.assembledFired = false;
    if (this.portraitTarget !== 0) this.setPortraitVisible(false);
    this.opts.onReplay?.();
  }

  setAutoRotate(on: boolean): void {
    this.controls.autoRotate = on;
  }

  setBackdrop(mode: Backdrop): void {
    this.backdrop?.dispose();
    this.backdrop = backdropTexture(mode);
    this.scene.background = this.backdrop;
    const night = mode === 'night';
    // bloom vừa phải: chỉ vùng thật sáng (mép giấy, lấp lánh, con bướm) mới toả quầng
    this.bloom.strength = night ? 0.3 : 0.12;
    this.bloom.radius = night ? 0.4 : 0.3;
    this.bloom.threshold = night ? 0.98 : 0.97;
    (this.dust.material as THREE.ShaderMaterial).uniforms.uDust.value = night ? 0.8 : 0.2;
    this.renderer.toneMappingExposure = night ? 0.86 : 1.1;
  }

  private tapDown = { x: 0, y: 0, t: 0 };
  private lastTap = { x: -1e9, y: -1e9, t: -1e9 };

  private onTapDown = (e: PointerEvent) => {
    this.tapDown = { x: e.clientX, y: e.clientY, t: performance.now() };
  };

  /** Một "chạm" = nhấn-nhả nhanh (< 300 ms), gần như không dịch chuyển (không phải kéo xoay). */
  private onTapUp = (e: PointerEvent) => {
    const now = performance.now();
    const moved = Math.hypot(e.clientX - this.tapDown.x, e.clientY - this.tapDown.y);
    if (now - this.tapDown.t > 300 || moved > 12) return;
    const gap = now - this.lastTap.t;
    const near = Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 40;
    if (gap < 350 && near) {
      this.lastTap = { x: -1e9, y: -1e9, t: -1e9 };
      this.replay();
    } else {
      this.lastTap = { x: e.clientX, y: e.clientY, t: now };
    }
  };

  private onContextRestored = () => {
    const q = this.builtQuality;
    this.builtQuality = null;
    if (q) void this.build(q);
  };

  /** Về góc nhìn trùng với ảnh mẫu. */
  resetView(): void {
    this.userMoved = false;
    this.controls.target.set(CAMERA_HOME.target.x, CAMERA_HOME.target.y, CAMERA_HOME.target.z);
    this.fitHome();
  }

  /**
   * Khoảng cách camera của khung hình mặc định. Màn hình hẹp hơn ảnh mẫu → lùi camera để bó hoa
   * không bị cắt ngang; khi xem thường chừa thêm khoảng trống phía trên cho que ảnh.
   */
  private homeDistance(): number {
    const aspect = this.camera.aspect;
    const base = Math.hypot(
      CAMERA_HOME.position.x - CAMERA_HOME.target.x,
      CAMERA_HOME.position.y - CAMERA_HOME.target.y,
      CAMERA_HOME.position.z - CAMERA_HOME.target.z,
    );
    const k = aspect < PHOTO_ASPECT ? Math.pow(PHOTO_ASPECT / aspect, 0.85) : 1;
    return base * k * (this.opts.freeze ? 1.02 : 1.16);
  }

  private fitHome(): void {
    const home = new THREE.Vector3(CAMERA_HOME.position.x, CAMERA_HOME.position.y, CAMERA_HOME.position.z);
    const target = new THREE.Vector3(CAMERA_HOME.target.x, CAMERA_HOME.target.y, CAMERA_HOME.target.z);
    const dir = home.sub(target).normalize();
    if (!this.opts.freeze) target.y += 0.26;
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(dir.multiplyScalar(this.homeDistance()));
    this.controls.update();
  }

  private resize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    // độ phân giải render: ưu tiên nét (đúng mật độ điểm ảnh của màn hình, tối đa ×3)
    // nhưng tổng điểm ảnh ≤ MAX_RENDER_PIXELS để bộ đệm HDR không ngốn bộ nhớ trên màn rất lớn
    const cap = Math.sqrt(MAX_RENDER_PIXELS / (w * h));
    const pr = Math.max(0.75, Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO, this.prLimit, cap));
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    // MSAA: màn thường ×2 cho mép hạt mịn; màn mật độ cao (≥1.5) điểm ảnh đã đủ nhỏ → tắt, đỡ ×2 bộ nhớ
    const samples = pr < 1.5 ? 2 : 0;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== samples) {
        rt.samples = samples;
        rt.dispose();
      }
    }
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.shared.uSizeScale.value = (h * pr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    // màn hình dọc hẹp (điện thoại): thu vòng bay của bướm theo chiều ngang và cho bay cao hơn
    const narrow = Math.min(1, Math.max(0.6, this.camera.aspect / PHOTO_ASPECT));
    const n01 = (narrow - 0.6) / 0.4; // 0 = rất hẹp, 1 = rộng
    this.shared.uOrbit.value.set(narrow, 0.82 + 0.18 * n01, 0.4 * (1 - n01));
    // giới hạn thu nhỏ: chỉ lùi xa hơn khung mặc định 20% (phóng to vẫn tự do tới minDistance)
    this.controls.maxDistance = this.homeDistance() * 1.2;
    if (!this.userMoved) this.fitHome();
    else this.controls.update();
  }

  private readonly tmpP = vec();
  private readonly tmpQ = vec();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly vp = new THREE.Vector3();
  private readonly vv = new THREE.Vector3();
  private readonly vr = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();

  private updateButterfly(t: number, dt: number) {
    const o = this.shared.uOrbit.value;
    const P = flightPath(t, this.tmpP, o.x, o.y, o.z);
    const Q = flightPath(t + 0.04, this.tmpQ, o.x, o.y, o.z);
    const fwd = this.v1.set(Q.x - P.x, Q.y - P.y, Q.z - P.z).normalize();
    const x = this.v2.set(0, 1, 0).cross(fwd).normalize();
    const y = this.v3.crossVectors(fwd, x);
    this.basis.makeBasis(x, y, fwd);
    this.butterfly.quaternion.setFromRotationMatrix(this.basis);
    this.butterfly.rotateX(-0.45); // thân chúc đầu lên khi bay
    this.butterfly.position.set(P.x, P.y, P.z);
    this.butterflyMat.uniforms.uFlap.value = 0.35 + 0.85 * Math.sin(t * TAU * 4.3);

    // rắc bụi lấp lánh (dùng lại các vector có sẵn — không tạo object mới mỗi khung hình)
    const rate = 150;
    const n = Math.floor(rate * dt + this.rng.next());
    const p = this.vp;
    const v = this.vv;
    for (let i = 0; i < n; i++) {
      p.set(P.x + this.rng.normal() * 0.03, P.y + this.rng.normal() * 0.03, P.z + this.rng.normal() * 0.03);
      v.copy(fwd)
        .multiplyScalar(-0.12)
        .add(this.vr.set(this.rng.normal() * 0.04, -0.03 + this.rng.normal() * 0.03, this.rng.normal() * 0.04));
      this.trail.spawn(p, v, t, this.rng.range(1.1, 2.1), this.rng.next());
    }
    if (n > 0) this.trail.commit();
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    const gapMs = this.lastFrame ? now - this.lastFrame : 16;
    const dt = Math.min(0.1, gapMs / 1000);
    this.lastFrame = now;
    if (this.started) {
      this.time = this.opts.freeze ? (this.opts.startTime ?? 0) : (now - this.t0) / 1000 + (this.opts.startTime ?? 0);
    }
    this.shared.uTime.value = this.time;
    this.updateButterfly(this.time, this.opts.freeze ? 0 : dt);

    // chân dung: tiến dần về trạng thái đích (≈2.6 giây cho cả hiệu ứng)
    const step = (this.opts.freeze ? 1 : dt) / 2.6;
    this.portraitProgress += Math.max(-step, Math.min(step, this.portraitTarget - this.portraitProgress));
    this.portraitMat.uniforms.uProgress.value = this.portraitProgress;
    this.bouquetMat.uniforms.uDim.value = 1 - 0.12 * this.portraitProgress;
    if (this.portrait) this.portrait.visible = this.portraitProgress > 0.0005;

    if (this.started && !this.assembledFired && this.time > BUILD_END) {
      this.assembledFired = true;
      this.opts.onAssembled?.();
    }

    this.controls.update(dt);
    this.composer.render();
    this.safetyCheck(now, gapMs);

    this.fpsFrames++;
    if (now - this.fpsSince > 500) {
      const fps = (this.fpsFrames * 1000) / (now - this.fpsSince);
      this.fpsFrames = 0;
      this.fpsSince = now;
      this.opts.onStats?.({ fps, points: this.points, gpu: this.gpu, buildMs: this.buildMs });
    }
  };

  /**
   * Lưới an toàn hiệu năng: giữ độ nét tối đa, chỉ khi thiết bị quá yếu (FPS < 20 trong ~3 giây,
   * sau khi bó hoa đã lắp xong) mới hạ độ phân giải render ×0.8 mỗi bậc, không thấp hơn ×1.25.
   */
  private safetyCheck(now: number, gapMs: number): void {
    if (this.opts.freeze || !this.started || this.time < BUILD_END + 1) return;
    // tab bị ẩn / khung hình bị treo lâu → bỏ lượt đo này
    if (this.perfSince === 0 || gapMs > 250) {
      this.perfSince = now;
      this.perfFrames = 0;
      return;
    }
    this.perfFrames++;
    const span = now - this.perfSince;
    if (span < 3000) return;
    const fps = (this.perfFrames * 1000) / span;
    const pr = this.renderer.getPixelRatio();
    if (fps < SAFETY_FPS && pr > MIN_PIXEL_RATIO) {
      this.prLimit = Math.max(MIN_PIXEL_RATIO, pr * 0.8);
      this.resize();
    }
    this.perfSince = now;
    this.perfFrames = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.onTapDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onTapUp);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.controls.dispose();
    this.bouquet?.geometry.dispose();
    this.bouquetMat.dispose();
    this.portrait?.geometry.dispose();
    this.portraitMat.dispose();
    this.butterflyMat.dispose();
    this.butterfly.traverse((o) => (o as THREE.Points).geometry?.dispose());
    this.trail.dispose();
    (this.trail.points.material as THREE.Material).dispose();
    this.dust.geometry.dispose();
    (this.dust.material as THREE.Material).dispose();
    this.backdrop?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
