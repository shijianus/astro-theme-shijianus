import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Box, Code2, Expand, Grid2X2, LoaderCircle, Maximize2, Minimize2, MousePointer2, Play, RotateCcw, RotateCw, ShieldCheck, Square, Terminal, TriangleAlert } from 'lucide-react';
import type * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MAX_LAB_MODEL_BYTES, validateLabWorkPayload, type LabScenePayload } from '../../lib/lab-studio-data';
import { LAB_SECURITY_LIMITS, type LabPortableBundle } from '../../lib/lab-schema';
import { createSandboxSessionId, resolveSafeExternalSandboxOrigin, type SandboxConsoleEntry } from '../../lib/lab-sandbox-protocol';
import '../../styles/studio-preview.css';

export type StudioAsset =
  | { kind: 'model'; url: string }
  | { kind: 'scene'; scene: LabScenePayload }
  | { kind: 'bundle'; bundle: LabPortableBundle };

export interface StudioPreviewProps {
  asset: StudioAsset;
  /** Only set when the composer mounts this preview in response to a Run click. */
  runRequested?: boolean;
  onInvalidate?: () => void;
  onReady?: () => void;
  onError?: (message: string) => void;
}

type PreviewStatus = { phase: 'idle' | 'loading' | 'ready' | 'error'; message: string };
type GeometryAsset = Exclude<StudioAsset, { kind: 'bundle' }>;
type GeometrySession = {
  reset: () => void;
  rotate: (enabled: boolean) => void;
  wireframe: (enabled: boolean) => void;
  updateScene: (payload: LabScenePayload) => void;
};

class PreviewError extends Error {}

function PreviewFrame({ kind, status, toolbar, meta, children }: {
  kind: StudioAsset['kind'];
  status: PreviewStatus;
  toolbar?: ReactNode;
  meta: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const element = root.current;
    setCanFullscreen(Boolean(document.fullscreenEnabled && element?.requestFullscreen));
    function sync() { setFullscreen(document.fullscreenElement === element); }
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      if (document.fullscreenElement === element) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  async function toggleFullscreen() {
    try {
      setNotice('');
      if (document.fullscreenElement === root.current) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      setNotice('暂时无法全屏，请在当前窗口中查看。');
    }
  }
  const Icon = kind === 'bundle' ? Code2 : Box;
  return <section className={`studio-preview studio-preview--${kind}`} ref={root} aria-label={kind === 'bundle' ? '实验包预览' : '三维作品查看器'} data-preview-state={status.phase}>
    <div className="studio-preview__toolbar">
      <div className="studio-preview__identity"><Icon size={17} aria-hidden="true" /><strong>{kind === 'bundle' ? '沙盒预览' : '空间预览'}</strong><span>{kind === 'model' ? 'GLB' : kind === 'scene' ? 'THREE.JS' : 'WEB'}</span></div>
      <div className="studio-preview__actions" role="group" aria-label="预览工具">
        {toolbar}
        {canFullscreen && <button type="button" className="studio-preview__tool studio-preview__tool--icon" onClick={toggleFullscreen} aria-label={fullscreen ? '退出全屏' : '全屏查看'} title={fullscreen ? '退出全屏（Esc）' : '全屏查看'}>{fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>}
      </div>
    </div>
    <div className="studio-preview__viewport" aria-busy={status.phase === 'loading'}>{children}</div>
    <div className="studio-preview__footer">
      <span className="studio-preview__hint"><MousePointer2 size={13} aria-hidden="true" />{kind === 'bundle' ? '在独立沙盒中交互' : <><span className="studio-preview__desktop-hint">拖动旋转 · 滚轮缩放 · 右键平移</span><span className="studio-preview__touch-hint">单指旋转 · 双指缩放与平移</span></>}</span>
      <span className="studio-preview__meta" title={meta}><i data-state={status.phase} />{meta}</span>
    </div>
    {notice && <p className="studio-preview__notice" role="status">{notice}</p>}
  </section>;
}

function PreviewMessage({ status, onRetry, children }: { status: PreviewStatus; onRetry?: () => void; children?: ReactNode }) {
  if (status.phase === 'ready') return null;
  return <div className={`studio-preview__message is-${status.phase}`} role={status.phase === 'error' ? 'alert' : 'status'}>
    <div className="studio-preview__message-icon">{status.phase === 'loading' ? <LoaderCircle className="studio-preview__spinner" size={25} /> : status.phase === 'error' ? <TriangleAlert size={25} /> : <ShieldCheck size={27} />}</div>
    <strong>{status.phase === 'loading' ? '正在准备预览' : status.phase === 'error' ? '暂时无法预览' : '让创意在沙盒中运行'}</strong>
    <p>{status.message}</p>
    {onRetry && status.phase === 'error' && <button className="studio-preview__retry" type="button" onClick={onRetry}><RotateCcw size={14} />重新载入</button>}
    {children}
  </div>;
}

/** The loader only receives bounded, validated GLB bytes; it never fetches model dependencies. */
async function readModel(url: string, signal: AbortSignal, onProgress: (text: string) => void): Promise<ArrayBuffer> {
  let source: URL;
  try { source = new URL(url, window.location.href); }
  catch { throw new PreviewError('模型地址无效，请重新选择本地 GLB 文件。'); }
  if (source.origin !== window.location.origin || source.username || source.password ||
      !['http:', 'https:', 'blob:'].includes(source.protocol) ||
      (source.protocol !== 'blob:' && !/\.glb$/i.test(source.pathname))) {
    throw new PreviewError('仅支持本站 GLB 文件或当前页面选择的本地模型。');
  }
  const response = await fetch(source.href, { signal, credentials: 'omit', mode: 'same-origin', redirect: 'error' });
  if (!response.ok || !response.body) throw new PreviewError('无法读取模型文件，请检查文件是否仍然可用。');
  const expected = Number(response.headers.get('content-length'));
  if (expected > MAX_LAB_MODEL_BYTES) throw new PreviewError('GLB 文件超过 1 MiB 的轻量预览上限。');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > MAX_LAB_MODEL_BYTES) {
        await reader.cancel();
        throw new PreviewError('GLB 文件超过 1 MiB 的轻量预览上限。');
      }
      chunks.push(chunk.value);
      onProgress(`正在读取 GLB · ${Math.ceil(length / 1024)} KiB`);
    }
  } finally { reader.releaseLock(); }
  signal.throwIfAborted();
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  const validation = validateLabWorkPayload('model', btoa(binary));
  if (validation.ok === false) throw new PreviewError(validation.error);
  return bytes.buffer;
}

function disposeObjects(roots: THREE.Object3D[]) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();
  for (const root of roots) root.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
    const skinned = object as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) skeletons.add(skinned.skeleton);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value && typeof value === 'object' && (value as THREE.Texture).isTexture) textures.add(value as THREE.Texture);
    }
    material.dispose();
  }
  for (const texture of textures) {
    texture.dispose();
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const skeleton of skeletons) skeleton.dispose();
}

function proceduralMesh(three: typeof THREE, payload: LabScenePayload): THREE.Mesh {
  const validation = validateLabWorkPayload('scene', payload);
  if (validation.ok === false) throw new PreviewError(validation.error);
  const { shape, color, amplitude, frequency } = validation.data;
  let geometry: THREE.BufferGeometry;
  if (shape === 'wave') {
    geometry = new three.PlaneGeometry(2 * Math.PI, 2 * Math.PI, 80, 80);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      positions.setY(i, amplitude * Math.sin(positions.getX(i) * frequency) * Math.cos(positions.getZ(i) * frequency));
    }
    geometry.computeVertexNormals();
  } else {
    // Odd winding counts keep the closed (2, q) curve a single knot.
    geometry = new three.TorusKnotGeometry(1.5, 0.18 * amplitude, 224, 20, 2, 2 * Math.max(1, Math.round(frequency)) + 1);
  }
  return new three.Mesh(geometry, new three.MeshStandardMaterial({ color, metalness: 0.26, roughness: 0.32, side: three.DoubleSide }));
}

function GeometryPreview({ asset, onReady, onError }: Omit<StudioPreviewProps, 'asset'> & { asset: GeometryAsset }) {
  const host = useRef<HTMLDivElement>(null);
  const session = useRef<GeometrySession | null>(null);
  const callbacks = useRef({ onReady, onError });
  callbacks.current = { onReady, onError };
  const scenePayload = asset.kind === 'scene' ? asset.scene : null;
  const latestScene = useRef(scenePayload);
  latestScene.current = scenePayload;
  const modelUrl = asset.kind === 'model' ? asset.url : '';
  const [status, setStatus] = useState<PreviewStatus>({ phase: 'loading', message: '正在载入三维查看器…' });
  const [meta, setMeta] = useState('按需渲染');
  const [autoRotate, setAutoRotate] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const settings = useRef({ autoRotate, wireframe });
  settings.current = { autoRotate, wireframe };

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const abort = new AbortController();
    let disposed = false;
    let failed = false;
    let renderer: THREE.WebGLRenderer | undefined;
    let controls: OrbitControls | undefined;
    let world: THREE.Scene | undefined;
    let extraScenes: THREE.Object3D[] = [];
    let frame = 0;
    let stopObservers = () => {};
    setStatus({ phase: 'loading', message: '正在载入三维查看器…' });
    setMeta('按需渲染');
    function fail(message: string) {
      if (disposed || failed) return;
      failed = true;
      abort.abort();
      window.clearTimeout(deadline);
      cancelAnimationFrame(frame);
      frame = 0;
      setStatus({ phase: 'error', message });
      callbacks.current.onError?.(message);
    }
    const deadline = window.setTimeout(() => fail('载入超时，请检查文件或网络连接后重试。'), 15000);

    async function initialize() {
      const [three, { OrbitControls: Orbit }, { GLTFLoader }] = await Promise.all([
        import('three'), import('three/addons/controls/OrbitControls.js'), import('three/addons/loaders/GLTFLoader.js'),
      ]);
      if (disposed || failed) return;
      const scene = new three.Scene();
      world = scene;
      scene.background = new three.Color('#101923');
      const camera = new three.PerspectiveCamera(40, 1, 0.03, 150);
      let engine: THREE.WebGLRenderer;
      try { engine = new three.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' }); }
      catch { throw new PreviewError('浏览器无法启动 WebGL 2。请开启硬件加速，或使用支持 WebGL 的浏览器。'); }
      renderer = engine;
      engine.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      engine.outputColorSpace = three.SRGBColorSpace;
      engine.toneMapping = three.ACESFilmicToneMapping;
      engine.toneMappingExposure = 1.15;
      engine.domElement.setAttribute('aria-label', '三维作品；拖动旋转、滚轮缩放，也可聚焦后使用方向键平移');
      engine.domElement.setAttribute('role', 'img');
      engine.domElement.tabIndex = 0;
      container!.appendChild(engine.domElement);
      const orbit = new Orbit(camera, engine.domElement);
      controls = orbit;
      orbit.enableDamping = true;
      orbit.dampingFactor = 0.09;
      orbit.autoRotateSpeed = 1.1;
      orbit.minDistance = 0.5;
      orbit.maxDistance = 35;
      const content = new three.Group();
      scene.add(content);
      scene.add(new three.HemisphereLight('#d2e7ff', '#3a3147', 2.4));
      const key = new three.DirectionalLight('#fff0dd', 3.5);
      key.position.set(4, 7, 5);
      const rim = new three.DirectionalLight('#8bbdff', 2.5);
      rim.position.set(-5, 3, -4);
      scene.add(key, rim);
      const grid = new three.GridHelper(12, 24, '#526981', '#2e4255');
      for (const material of Array.isArray(grid.material) ? grid.material : [grid.material]) {
        material.transparent = true; material.opacity = 0.32; material.depthWrite = false;
      }
      scene.add(grid);
      let visible = true;
      let hasContent = false;
      let ready = false;
      let previousTime = 0;
      let homeDistance = 8;
      const viewDirection = new three.Vector3(6, 4.5, 7).normalize();
      const homeTarget = new three.Vector3();
      function invalidate() {
        if (!disposed && !failed && visible && !document.hidden && !frame && hasContent) frame = requestAnimationFrame(render);
      }
      function render(time: number) {
        frame = 0;
        if (disposed || failed || !visible || document.hidden || !hasContent) return;
        try {
          orbit.update(previousTime ? Math.min((time - previousTime) / 1000, 0.1) : 1 / 60);
          previousTime = time;
          engine.render(scene, camera);
          if (engine.getContext().isContextLost()) { fail('WebGL 连接已中断，请重新载入预览。'); return; }
          if (!ready) {
            ready = true;
            window.clearTimeout(deadline);
            setStatus({ phase: 'ready', message: '' });
            callbacks.current.onReady?.();
          }
          if (orbit.autoRotate) invalidate();
        } catch { fail('三维画面渲染失败，请重新载入预览。'); }
      }
      function fitCamera() {
        const vertical = three.MathUtils.degToRad(camera.fov);
        const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect);
        homeDistance = 3.1 / Math.sin(Math.min(vertical, horizontal) / 2);
        orbit.target.copy(homeTarget);
        camera.position.copy(viewDirection).multiplyScalar(homeDistance);
        orbit.update();
        orbit.saveState();
      }
      function resize() {
        const { width, height } = container!.getBoundingClientRect();
        if (!width || !height) return;
        const previousAspect = camera.aspect;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        engine.setSize(width, height, false);
        if (!hasContent || Math.abs(previousAspect - camera.aspect) > 0.35) fitCamera();
        invalidate();
      }
      function setWireframe(enabled: boolean) {
        content.traverse(object => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;
          for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            if ('wireframe' in material && material.wireframe !== enabled) {
              material.wireframe = enabled;
              material.needsUpdate = true;
            }
          }
        });
        invalidate();
      }
      function normalizeContent() {
        content.position.set(0, 0, 0);
        content.scale.setScalar(1);
        content.updateMatrixWorld(true);
        const bounds = new three.Box3().setFromObject(content, true);
        const size = bounds.getSize(new three.Vector3());
        const extent = Math.max(size.x, size.y, size.z);
        const center = bounds.getCenter(new three.Vector3());
        if (bounds.isEmpty() || ![extent, center.x, center.y, center.z].every(Number.isFinite) || extent <= 1e-8) {
          throw new PreviewError('模型没有可显示的几何体，或空间范围无效。');
        }
        const scale = 4 / extent;
        content.scale.setScalar(scale);
        content.position.copy(center).multiplyScalar(-scale);
        grid.position.y = (bounds.min.y - center.y) * scale - 0.06;
        content.updateMatrixWorld(true);
        let meshes = 0;
        let triangles = 0;
        content.traverse(object => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh) {
            meshes++;
            triangles += Math.floor((mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3);
          }
        });
        if (!meshes) throw new PreviewError('模型中没有可预览的三角网格。');
        setMeta(`${meshes} 个网格 · ${triangles.toLocaleString('zh-CN')} 三角面`);
        hasContent = true;
        ready = false;
        setWireframe(settings.current.wireframe);
      }
      function updateScene(payload: LabScenePayload) {
        if (disposed || failed) return;
        try {
          const mesh = proceduralMesh(three, payload);
          const previous = [...content.children];
          content.clear();
          disposeObjects(previous);
          content.add(mesh);
          normalizeContent();
          invalidate();
        } catch (error) { fail(error instanceof PreviewError ? error.message : '场景参数无法生成有效几何体。'); }
      }
      function visibilityChange() {
        if (document.hidden || !visible) { cancelAnimationFrame(frame); frame = 0; previousTime = 0; }
        else invalidate();
      }
      function contextLost(event: Event) {
        event.preventDefault();
        fail('WebGL 连接已中断，请重新载入预览。');
      }
      // OrbitControls owns pointer input; keyboard input stays local to this canvas.
      orbit.listenToKeyEvents(engine.domElement);
      orbit.addEventListener('change', invalidate);
      engine.domElement.addEventListener('webglcontextlost', contextLost);
      document.addEventListener('visibilitychange', visibilityChange);
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container!);
      const intersection = new IntersectionObserver(entries => {
        visible = entries[0]?.isIntersecting ?? false;
        visibilityChange();
      });
      intersection.observe(container!);
      stopObservers = () => {
        resizeObserver.disconnect(); intersection.disconnect();
        document.removeEventListener('visibilitychange', visibilityChange);
        engine.domElement.removeEventListener('webglcontextlost', contextLost);
        orbit.removeEventListener('change', invalidate);
      };
      session.current = {
        reset: () => { orbit.reset(); invalidate(); },
        rotate: enabled => { orbit.autoRotate = enabled; previousTime = 0; invalidate(); },
        wireframe: setWireframe,
        updateScene,
      };
      orbit.autoRotate = settings.current.autoRotate;
      resize();
      if (asset.kind === 'scene') updateScene(latestScene.current!);
      else {
        setStatus({ phase: 'loading', message: '正在读取本地 GLB 文件…' });
        const bytes = await readModel(modelUrl, abort.signal, message => { if (!disposed && !failed) setStatus({ phase: 'loading', message }); });
        if (disposed || failed) return;
        setStatus({ phase: 'loading', message: '正在解析几何体与内嵌材质…' });
        const manager = new three.LoadingManager();
        manager.setURLModifier(resource => {
          if (resource.startsWith('blob:') && new URL(resource).origin === window.location.origin) return resource;
          throw new PreviewError('模型包含不支持的外部资源，请将所有资源嵌入 GLB 文件。');
        });
        const gltf = await new GLTFLoader(manager).parseAsync(bytes, '');
        if (disposed || failed) { disposeObjects(gltf.scenes); return; }
        extraScenes = gltf.scenes;
        content.add(gltf.scene);
        normalizeContent();
      }
      if (disposed || failed) return;
      fitCamera();
      // Draw the initial view without waiting for a compositor animation frame.
      cancelAnimationFrame(frame);
      render(performance.now());
    }
    initialize().catch(error => fail(error instanceof PreviewError ? error.message : '无法载入预览，请检查模型文件或浏览器的图形支持。'));
    return () => {
      disposed = true;
      session.current = null;
      abort.abort();
      window.clearTimeout(deadline);
      cancelAnimationFrame(frame);
      stopObservers();
      controls?.dispose();
      disposeObjects([...(world ? [world] : []), ...extraScenes]);
      renderer?.dispose();
      renderer?.forceContextLoss();
      renderer?.domElement.remove();
    };
  }, [asset.kind, modelUrl, attempt]);

  useEffect(() => { session.current?.rotate(autoRotate); }, [autoRotate]);
  useEffect(() => { session.current?.wireframe(wireframe); }, [wireframe]);
  useEffect(() => {
    if (latestScene.current) session.current?.updateScene(latestScene.current);
  }, [scenePayload?.shape, scenePayload?.color, scenePayload?.amplitude, scenePayload?.frequency]);

  const usable = status.phase === 'ready';
  return <PreviewFrame kind={asset.kind} status={status} meta={status.phase === 'error' ? '预览已停止' : meta} toolbar={<>
    <button type="button" className="studio-preview__tool" disabled={!usable} aria-pressed={autoRotate} title="自动旋转视角" onClick={() => setAutoRotate(value => !value)}><RotateCw size={15} /><span>旋转</span></button>
    <button type="button" className="studio-preview__tool" disabled={!usable} aria-pressed={wireframe} title="切换线框，查看几何结构" onClick={() => setWireframe(value => !value)}><Grid2X2 size={15} /><span>线框</span></button>
    <button type="button" className="studio-preview__tool" disabled={!usable} title="恢复初始视角" onClick={() => session.current?.reset()}><Expand size={15} /><span>复位</span></button>
  </>}>
    <div className="studio-preview__canvas" ref={host} />
    {usable && <span className="studio-preview__view-label" aria-hidden="true">透视视图<span>Y ↑</span></span>}
    <PreviewMessage status={status} onRetry={() => setAttempt(value => value + 1)} />
  </PreviewFrame>;
}

function BundlePreview({ bundle, onReady, onError, onInvalidate, runRequested }: Omit<StudioPreviewProps, 'asset'> & { bundle: LabPortableBundle }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const callbacks = useRef({ onReady, onError });
  callbacks.current = { onReady, onError };
  const validation = useMemo(() => validateLabWorkPayload('bundle', bundle), [bundle]);
  const validated = useRef(validation);
  validated.current = validation;
  // Use the bounded source itself: a weak content digest cannot identify an execution revision.
  const revision = validation.ok === false ? `error:${validation.error}` : JSON.stringify([validation.data.slug, validation.data.title, validation.data.language, validation.data.files]);
  const [request, setRequest] = useState<{ revision: string; sequence: number } | null>(() => runRequested ? { revision, sequence: 1 } : null);
  const [logs, setLogs] = useState<SandboxConsoleEntry[]>([]);
  const [status, setStatus] = useState<PreviewStatus>({ phase: 'idle', message: '点击运行，在独立沙盒中打开这个实验包。' });
  const [available, setAvailable] = useState(false);
  const requested = request?.revision === revision;
  useEffect(() => {
    let disposed = false;
    let failed = false;
    let readyFrame = 0;
    let runtime: import('../../lib/lab/adapters/BrowserDomRuntime').BrowserDomRuntime | undefined;
    const frame = iframe.current;
    function clearFrame() {
      if (!frame) return;
      frame.removeAttribute('srcdoc');
      frame.src = 'about:blank';
    }
    function fail(message: string) {
      if (disposed || failed) return;
      failed = true;
      cancelAnimationFrame(readyFrame);
      setStatus({ phase: 'error', message: message.slice(0, 500) });
      callbacks.current.onError?.(message.slice(0, 500));
      void runtime?.dispose();
      clearFrame();
    }
    const candidate = validated.current;
    const resolution = resolveSafeExternalSandboxOrigin(import.meta.env.PUBLIC_LAB_SANDBOX_ORIGIN, window.location.origin);
    setAvailable(candidate.ok && resolution.enabled);
    if (candidate.ok === false) { fail(candidate.error); return; }
    if (!resolution.enabled || !resolution.origin) {
      fail('当前环境的独立沙盒尚未就绪，暂时无法运行实验包。GLB 模型与参数场景仍可正常预览。');
      return;
    }
    if (!requested) {
      clearFrame();
      setStatus({ phase: 'idle', message: '点击运行，在独立沙盒中打开这个实验包。' });
      return;
    }
    setLogs([]);
    setStatus({ phase: 'loading', message: '正在连接独立沙盒…' });
    async function run() {
      const { BrowserDomRuntime } = await import('../../lib/lab/adapters/BrowserDomRuntime');
      if (disposed || !frame || candidate.ok === false) return;
      runtime = new BrowserDomRuntime();
      frame.removeAttribute('srcdoc');
      await runtime.run({
        id: 'studio-bundle', slug: candidate.data.slug, title: candidate.data.title,
        files: candidate.data.files, language: candidate.data.language, authorRole: 'community',
      }, {
        sessionId: createSandboxSessionId(),
        iframe: frame,
        sourceKind: 'community',
        externalOrigin: resolution.origin,
        timeoutMs: 5000,
        theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        onConsole: entry => {
          if (!disposed && !failed) setLogs(current => [...current, entry].slice(-LAB_SECURITY_LIMITS.MAX_CONSOLE_ENTRIES));
        },
        onError: error => fail(error.message),
        onAbort: () => fail('实验包已因超时或无响应停止，请检查代码后重新运行。'),
        onComplete: () => {
          // Bridge ready/running signals precede user-code execution and must not enable publishing.
          if (disposed || failed) return;
          readyFrame = requestAnimationFrame(() => {
            if (disposed || failed) return;
            setStatus({ phase: 'ready', message: '' });
            callbacks.current.onReady?.();
          });
        },
      });
    }
    void run().catch(() => fail('无法建立实验包预览，请检查独立沙盒后重新运行。'));
    return () => {
      disposed = true;
      cancelAnimationFrame(readyFrame);
      void runtime?.dispose();
      clearFrame();
    };
  }, [revision, requested, request?.sequence]);

  function start() {
    onInvalidate?.();
    setRequest(previous => ({ revision, sequence: (previous?.sequence ?? 0) + 1 }));
  }
  function stop() {
    onInvalidate?.();
    setRequest(null);
  }
  const running = status.phase === 'loading' || status.phase === 'ready';
  const meta = status.phase === 'ready' ? '隔离运行' : status.phase === 'loading' ? '正在连接' : status.phase === 'error' ? '预览已停止' : '等待运行';
  return <>
    <PreviewFrame kind="bundle" status={status} meta={meta} toolbar={<>
      {running && <button type="button" className="studio-preview__tool" onClick={stop}><Square size={13} fill="currentColor" />停止</button>}
      {status.phase === 'ready' && <button type="button" className="studio-preview__tool" onClick={start}><RotateCcw size={15} />重新运行</button>}
    </>}>
      <iframe ref={iframe} className="studio-preview__sandbox" title="实验包独立沙盒预览" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'" tabIndex={status.phase === 'ready' ? 0 : -1} aria-hidden={status.phase !== 'ready'} />
      <PreviewMessage status={status} onRetry={available ? start : undefined}>
        {status.phase === 'idle' && available && <button className="studio-preview__retry" type="button" onClick={start}><Play size={14} />运行实验包</button>}
      </PreviewMessage>
    </PreviewFrame>
    {logs.length > 0 && <details className="studio-preview-log ignore-opencc" data-no-translate="true">
      <summary><Terminal size={14} />控制台输出 · {logs.length}</summary>
      <div tabIndex={0}>{logs.map((entry, index) => <pre key={index} data-level={entry.level}>{entry.args.join(' ').slice(0, LAB_SECURITY_LIMITS.MAX_CONSOLE_MESSAGE_LENGTH)}</pre>)}</div>
    </details>}
  </>;
}

export default function StudioPreview({ asset, onReady, onError, onInvalidate, runRequested }: StudioPreviewProps) {
  return asset.kind === 'bundle'
    ? <BundlePreview bundle={asset.bundle} onReady={onReady} onError={onError} onInvalidate={onInvalidate} runRequested={runRequested} />
    : <GeometryPreview asset={asset} onReady={onReady} onError={onError} />;
}
