import { Component, lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, ArrowUpRight, Box, Check, CheckCircle2, Code2, Download, FileJson, FileUp, HardDrive, LoaderCircle, Play, RotateCcw, Shapes, ShieldCheck, Upload, X } from 'lucide-react';
import { isLabTestService, studioApiUrl } from '../../lib/lab-studio-api';
import type { StudioStarter } from './StudioCreativeTools';
import { studioExhibits } from '../../data/lab-studio';
import {
  LAB_WORK_METADATA_LIMITS,
  MAX_LAB_MODEL_BYTES,
  validateLabWorkInput,
  validateLabWorkPayload,
  validateLabWorkSummary,
  type LabScenePayload,
  type LabWorkInput,
  type LabWorkKind,
  type LabWorkPayloads,
  type LabWorkSummary,
} from '../../lib/lab-studio-data';
import { LAB_SECURITY_LIMITS, getUtf8ByteLength } from '../../lib/lab-schema';
import { PortableBundleCodec } from '../../lib/lab/PortableBundleCodec';
import type { StudioAsset } from './StudioPreview';
import StudioSceneInspector from './StudioSceneInspector';
import '../../styles/studio-composer.css';

const StudioPreview = lazy(() => import('./StudioPreview'));
const DRAFT_KEY = 'shijianus:lab:studio-draft:v1';
const DRAFT_VERSION = 'shijianus-studio-draft-v1';
const MAX_JSON_BYTES = Math.ceil(MAX_LAB_MODEL_BYTES / 3) * 4 + LAB_SECURITY_LIMITS.MAX_TOTAL_SOURCE_BYTES * 6 + 65536;
const DEFAULT_SCENE: LabScenePayload = { shape: 'wave', color: '#8495ff', amplitude: 0.8, frequency: 1.5 };
const kinds = [
  { kind: 'model', title: '3D 模型', detail: 'Blender · GLB', Icon: Box },
  { kind: 'scene', title: '参数场景', detail: 'Three.js · Python', Icon: Shapes },
  { kind: 'bundle', title: '源码工程', detail: 'Web · 实验包', Icon: Code2 },
] as const;

type ModelDraft = { encoded: string; name: string; size: number };
type Draft = {
  kind: LabWorkKind;
  title: string;
  author: string;
  description: string;
  scene: LabScenePayload;
  bundle: LabWorkPayloads['bundle'] | null;
  model: ModelDraft | null;
  modelName: string;
};
type PreviewSession = { asset: StudioAsset; signature: string; run: number };
export interface StudioComposerProps {
  onPublished: (work: LabWorkSummary) => void;
  onSaveLocal?: (work: LabWorkInput) => void | Promise<void>;
  publicAvailable?: boolean;
  starter?: StudioStarter;
  initialWork?: LabWorkInput;
}

function emptyDraft(kind: LabWorkKind = 'scene'): Draft {
  return { kind, title: '', author: '', description: '', scene: { ...DEFAULT_SCENE }, bundle: null, model: null, modelName: '' };
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function metadataError(draft: Pick<Draft, 'title' | 'author' | 'description'>): string {
  if (!draft.title.trim()) return '请为作品填写一个名称。';
  if (!draft.author.trim()) return '请填写作品的作者署名。';
  for (const field of ['title', 'author', 'description'] as const) {
    if (draft[field].length > LAB_WORK_METADATA_LIMITS[field] || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft[field]) ||
      (field !== 'description' && /[\r\n\t]/.test(draft[field]))) return '作品信息含有不支持的字符，或超出字数限制。';
  }
  return '';
}

function fromWork(work: LabWorkInput, allowIncomplete = false): Draft {
  const actualMetadata = {
    title: work.title.slice(0, LAB_WORK_METADATA_LIMITS.title),
    author: work.author.slice(0, LAB_WORK_METADATA_LIMITS.author),
    description: work.description.slice(0, LAB_WORK_METADATA_LIMITS.description),
  };
  const result = validateLabWorkInput(allowIncomplete ? {
    ...work,
    ...actualMetadata,
    title: actualMetadata.title.trim() || '未命名作品',
    author: actualMetadata.author.trim() || '待填写署名',
  } : work);
  if (result.ok === false) throw new Error(result.error);
  const valid = result.data;
  const draft = { ...emptyDraft(), kind: valid.kind, title: valid.title, author: valid.author, description: valid.description, ...(allowIncomplete ? actualMetadata : {}) };
  if (valid.kind === 'scene') draft.scene = valid.payload;
  if (valid.kind === 'bundle') draft.bundle = valid.payload;
  if (valid.kind === 'model') {
    draft.modelName = '我的模型.glb';
    draft.model = { encoded: valid.payload, name: draft.modelName, size: atob(valid.payload).length };
  }
  return draft;
}

function readDraft(value: unknown, includeModel: boolean): Draft {
  if (!object(value) || value.version !== DRAFT_VERSION || !['model', 'scene', 'bundle'].includes(String(value.kind))) {
    throw new Error('这不是可识别的工作台草稿。');
  }
  const draft = emptyDraft();
  draft.kind = value.kind as LabWorkKind;
  for (const field of ['title', 'author', 'description'] as const) {
    const text = value[field];
    if (typeof text !== 'string' || text.length > LAB_WORK_METADATA_LIMITS[field] || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) ||
      (field !== 'description' && /[\r\n\t]/.test(text))) throw new Error('草稿的作品信息无效。');
    draft[field] = text;
  }
  const scene = validateLabWorkPayload('scene', value.scene);
  if (scene.ok === false) throw new Error(scene.error);
  draft.scene = scene.data;
  if (value.bundle != null) {
    const bundle = validateLabWorkPayload('bundle', value.bundle);
    if (bundle.ok === false) throw new Error(bundle.error);
    draft.bundle = bundle.data;
  }
  draft.modelName = typeof value.modelName === 'string' ? value.modelName.slice(0, 160) : '';
  if (includeModel && value.model != null) {
    const model = validateLabWorkPayload('model', value.model);
    if (model.ok === false) throw new Error(model.error);
    draft.model = { encoded: model.data, name: draft.modelName || '我的模型.glb', size: atob(model.data).length };
  }
  return draft;
}

function serializableDraft(draft: Draft, includeModel = false) {
  return {
    version: DRAFT_VERSION,
    savedAt: new Date().toISOString(),
    kind: draft.kind,
    title: draft.title,
    author: draft.author,
    description: draft.description,
    scene: draft.scene,
    bundle: draft.bundle,
    modelName: draft.modelName,
    ...(includeModel && draft.model ? { model: draft.model.encoded } : {}),
  };
}

function download(value: unknown, filename: string, mime = 'application/json;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([typeof value === 'string' ? value : JSON.stringify(value, null, 2)], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function modelBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function exampleBundle(): LabWorkPayloads['bundle'] {
  const json = PortableBundleCodec.exportToJson({
    slug: 'breathing-orbit', title: '呼吸光环', description: '一个可以点击暂停的 CSS 动画。', category: 'visual', language: 'html-css-js',
    files: [
      { name: 'index.html', language: 'html', content: '<main>\n  <div class="orbit" aria-hidden="true"></div>\n  <h1>呼吸光环</h1>\n  <p>给灵感一点自由生长的时间。</p>\n  <button id="toggle" type="button">暂停动画</button>\n</main>' },
      { name: 'style.css', language: 'css', content: 'body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #111827; color: #edf2ff; font-family: system-ui, sans-serif; text-align: center; }\nmain { padding: 32px; }\n.orbit { width: 112px; height: 112px; margin: 0 auto 28px; border: 2px solid #98a7ff; border-radius: 50%; box-shadow: 0 0 44px #8495ff66, inset 0 0 34px #8495ff33; animation: breathe 3s ease-in-out infinite alternate; }\np { color: #aab6cf; font-size: 14px; }\nbutton { margin-top: 16px; padding: 10px 18px; border: 1px solid #596990; border-radius: 6px; background: #27324c; color: inherit; cursor: pointer; }\n@keyframes breathe { to { transform: scale(1.25); box-shadow: 0 0 70px #8495ffaa, inset 0 0 50px #8495ff55; } }\n@media (prefers-reduced-motion: reduce) { .orbit { animation: none; } }' },
      { name: 'main.js', language: 'javascript', content: 'const button = document.querySelector("#toggle");\nconst orbit = document.querySelector(".orbit");\nbutton.addEventListener("click", () => {\n  const paused = orbit.style.animationPlayState !== "paused";\n  orbit.style.animationPlayState = paused ? "paused" : "running";\n  button.textContent = paused ? "继续动画" : "暂停动画";\n});' },
    ],
    sourceKind: 'community',
  });
  const result = validateLabWorkPayload('bundle', JSON.parse(json));
  if (result.ok === false) throw new Error(result.error);
  return result.data;
}

class PreviewBoundary extends Component<{ children: ReactNode; onError: (message: string) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError('预览未能载入，请重试。你的草稿仍保留在本机。'); }
  render() { return this.state.failed ? <div className="composer-preview-message" role="alert"><AlertCircle size={25} /><strong>预览未能载入</strong><span>可重新预览，或先下载草稿。</span></div> : this.props.children; }
}

export default function StudioComposer({ onPublished, onSaveLocal, publicAvailable = true, starter, initialWork }: StudioComposerProps) {
  const id = useId();
  const initialKind = starter === 'Blender' ? 'model' : starter === 'JavaScript' ? 'bundle' : starter ? 'scene' : undefined;
  const initialRef = useRef<{ work?: LabWorkInput; kind?: LabWorkKind }>({ work: initialWork, kind: initialKind });
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [showPython, setShowPython] = useState(starter === 'Python');
  const previewRef = useRef<HTMLDivElement>(null);
  const testService = isLabTestService();
  const draftStorageKey = useRef<string | null>(initialWork ? null : initialKind ? `${DRAFT_KEY}:${initialKind}` : DRAFT_KEY);
  const storedDraft = useRef<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(initialWork?.kind ?? initialKind));
  const [hydrated, setHydrated] = useState(false);
  const [storageState, setStorageState] = useState<'loading' | 'saved' | 'restored' | 'manual' | 'unavailable'>('loading');
  const [notice, setNotice] = useState('');
  const [fileError, setFileError] = useState('');
  const [publishError, setPublishError] = useState('');
  const [localSaveError, setLocalSaveError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [reading, setReading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savingLocal, setSavingLocal] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [resetRequested, setResetRequested] = useState(false);
  const [preview, setPreview] = useState<PreviewSession | null>(null);
  const [readyPreview, setReadyPreview] = useState<PreviewSession | null>(null);
  const activePreview = useRef(preview);
  const [sourceIndex, setSourceIndex] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftFileRef = useRef<HTMLInputElement>(null);
  const fileOperation = useRef(0);
  const previewRun = useRef(0);
  const publishingRef = useRef(false);
  const savingLocalRef = useRef(false);
  const publishAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const { work, kind } = initialRef.current;
    if (work) {
      setStorageState('manual');
      try { setDraft(fromWork(work, true)); setNotice('已复制为独立草稿。可下载保管，原有本机草稿仍保留。'); }
      catch (error) { setFileError(error instanceof Error ? error.message : '无法载入这份作品。'); }
    } else {
      try {
        const key = draftStorageKey.current!;
        const current = window.localStorage.getItem(key);
        storedDraft.current = current;
        const text = current ?? (kind ? window.localStorage.getItem(DRAFT_KEY) : null);
        if (text) {
          if (text.length > MAX_JSON_BYTES) throw new Error('本机草稿超出大小限制，请重新导入。');
          const restored = readDraft(JSON.parse(text), false);
          if (!kind || restored.kind === kind) {
            setDraft(restored);
            setStorageState('restored');
            if (restored.kind === 'model' && restored.modelName) setNotice(`已恢复作品信息，请重新选择「${restored.modelName}」。模型文件不会写入浏览器草稿。`);
          } else if (current !== null) {
            draftStorageKey.current = null;
            setStorageState('manual');
            setNotice('已打开所选工具，原有草稿仍保留。当前草稿可下载保管。');
          }
        }
      } catch {
        draftStorageKey.current = null;
        setStorageState('unavailable');
        setNotice('本机草稿无法读取。可继续创作，并下载 JSON 草稿保管。');
      }
    }
    if (!work && kind === 'bundle') {
      setDraft(current => current.bundle ? current : { ...current, bundle: exampleBundle() });
    }
    setHydrated(true);
    return () => { fileOperation.current++; publishAbort.current?.abort(); };
  }, []);

  useEffect(() => {
    const key = draftStorageKey.current;
    if (!hydrated || !key) return;
    try {
      if (window.localStorage.getItem(key) !== storedDraft.current) {
        draftStorageKey.current = null;
        setStorageState('manual');
        setNotice('另一工作台已更新本机草稿。当前内容仍保留，可下载或保存到本机展厅。');
        return;
      }
      const text = JSON.stringify(serializableDraft(draft));
      window.localStorage.setItem(key, text);
      storedDraft.current = text;
      setStorageState(previous => previous === 'restored' ? 'restored' : 'saved');
    } catch { setStorageState('unavailable'); }
  }, [draft, hydrated]);

  useEffect(() => {
    const url = preview?.asset.kind === 'model' ? preview.asset.url : null;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [preview]);

  activePreview.current = preview;
  const payload = draft.kind === 'model' ? draft.model?.encoded ?? null : draft.kind === 'scene' ? draft.scene : draft.bundle;
  const signature = useMemo(() => JSON.stringify({ kind: draft.kind, payload }), [draft.kind, payload]);
  const hasPreview = preview?.signature === signature;
  const previewReady = hasPreview && readyPreview === preview && !previewError;
  const metaError = metadataError(draft);
  const busy = reading || publishing || savingLocal;
  const canSave = hydrated && previewReady && !metaError && !busy;
  const canPublish = canSave && publicAvailable;
  const selectedSource = draft.bundle?.files[sourceIndex] ?? draft.bundle?.files[0];
  const pythonScript = `import json\n\nscene = ${JSON.stringify(draft.scene, null, 2)}\nwith open("scene.json", "w", encoding="utf-8") as file:\n    json.dump(scene, file, ensure_ascii=False, indent=2)\n`;
  useEffect(() => { setConfirmPublish(false); }, [draft, previewReady, publicAvailable]);

  // Only render validated numeric geometry automatically. Source files always need a Run click.
  useEffect(() => {
    if (!hydrated || busy || preview || draft.kind !== 'scene' || fileError) return;
    const next: PreviewSession = { asset: { kind: 'scene', scene: draft.scene }, signature, run: ++previewRun.current };
    activePreview.current = next;
    setPreview(next);
  }, [hydrated, busy, preview, draft.kind, draft.scene, signature, fileError]);

  function clearPreview() {
    activePreview.current = null;
    setPreview(null);
    setReadyPreview(null);
    setPreviewError('');
    setPublishError('');
    setLocalSaveError('');
  }

  function previewSucceeded(session: PreviewSession) {
    if (activePreview.current !== session) return;
    setPreviewError('');
    setReadyPreview(session);
  }

  function previewFailed(session: PreviewSession, message: string) {
    if (activePreview.current !== session) return;
    setReadyPreview(null);
    setPreviewError(message);
  }

  function replaceDraft(next: Draft, message: string) {
    setDraft(next);
    clearPreview();
    setFileError('');
    setNotice(message);
    setSourceIndex(0);
    setResetRequested(false);
  }

  function chooseKind(kind: LabWorkKind) {
    if (kind === draft.kind || publishingRef.current || savingLocalRef.current) return;
    fileOperation.current++;
    setReading(false);
    setDraft(previous => ({ ...previous, kind }));
    clearPreview();
    setFileError('');
    setNotice('');
    setResetRequested(false);
  }

  function updateScene(patch: Partial<LabScenePayload>) {
    const result = validateLabWorkPayload('scene', { ...draft.scene, ...patch });
    if (result.ok === false) { setFileError(result.error); return; }
    const scene = result.data;
    setFileError('');
    if (JSON.stringify(scene) === JSON.stringify(draft.scene)) return;
    setDraft(previous => ({ ...previous, scene }));
    setReadyPreview(null);
    setPreviewError('');
    setPublishError('');
    setLocalSaveError('');
    if (preview?.asset.kind === 'scene') {
      const next = { asset: { kind: 'scene', scene } as StudioAsset, signature: JSON.stringify({ kind: 'scene', payload: scene }), run: preview.run };
      activePreview.current = next;
      setPreview(next);
    }
  }

  function editSource(content: string) {
    if (!draft.bundle || !selectedSource || busy) return;
    const files = draft.bundle.files.map(file => file.name === selectedSource.name ? { ...file, content, readonly: false } : file);
    // Revalidate the new revision, not the checksum of the imported original.
    const result = validateLabWorkPayload('bundle', { ...draft.bundle, files, contentDigest: undefined });
    if (result.ok === false) { setFileError(result.error); return; }
    clearPreview();
    setFileError('');
    setNotice('');
    setDraft(previous => ({ ...previous, bundle: result.data }));
  }

  async function importFile(input: File | 'sample-model') {
    if (publishingRef.current || savingLocalRef.current) return;
    const operation = ++fileOperation.current;
    setReading(true);
    setFileError('');
    setNotice('');
    clearPreview();
    try {
      let file: File;
      if (input === 'sample-model') {
        const sample = studioExhibits.find(entry => entry.asset.kind === 'model');
        if (sample?.asset.kind !== 'model') throw new Error('暂无示例模型。');
        const response = await fetch(sample.asset.url, { mode: 'same-origin', redirect: 'error' });
        if (!response.ok) throw new Error('无法读取示例模型，请稍后重试。');
        file = new File([await response.blob()], `${sample.title}.glb`);
        if (operation !== fileOperation.current) return;
      } else file = input;
      if (/\.glb$/i.test(file.name)) {
        if (!file.size || file.size > MAX_LAB_MODEL_BYTES) throw new Error(`请选择不超过 ${MAX_LAB_MODEL_BYTES / 1024 / 1024} MiB 的 GLB 模型。`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (operation !== fileOperation.current) return;
        const model = validateLabWorkPayload('model', modelBase64(bytes));
        if (model.ok === false) throw new Error(model.error);
        setDraft(previous => ({ ...previous, kind: 'model', model: { encoded: model.data, name: file.name.slice(0, 160), size: file.size }, modelName: file.name.slice(0, 160) }));
      } else {
        if (!/\.json$/i.test(file.name)) throw new Error('请选择 .glb 模型或 .json 文件。Python 源码请先在本机导出为场景 JSON。');
        if (!file.size || file.size > MAX_JSON_BYTES) throw new Error('JSON 文件为空或体积超出导入限制，请使用精简后的场景、实验包或工作台草稿。');
        const text = await file.text();
        if (operation !== fileOperation.current) return;
        let parsed: unknown;
        try { parsed = JSON.parse(text); } catch { throw new Error('文件不是有效的 JSON，请检查文件是否完整。'); }
        if (object(parsed) && parsed.version === DRAFT_VERSION) {
          replaceDraft(readDraft(parsed, true), `已导入草稿「${file.name}」。请先在本机预览。`);
          return;
        }
        if (object(parsed) && ['model', 'scene', 'bundle'].includes(String(parsed.kind)) && 'payload' in parsed) {
          const work = validateLabWorkInput({ kind: parsed.kind, payload: parsed.payload, title: parsed.title, author: parsed.author, description: parsed.description });
          if (work.ok === false) throw new Error(work.error);
          replaceDraft(fromWork(work.data), `已导入作品「${file.name}」，尚未发布。`);
          return;
        }
        if (object(parsed) && 'files' in parsed) {
          const bundle = validateLabWorkPayload('bundle', parsed);
          if (bundle.ok === false) throw new Error(bundle.error);
          setDraft(previous => ({ ...previous, kind: 'bundle', bundle: bundle.data, title: previous.title || bundle.data.title, description: previous.description || bundle.data.description }));
          setSourceIndex(0);
        } else {
          const scene = validateLabWorkPayload('scene', parsed);
          if (scene.ok === false) throw new Error(scene.error);
          setDraft(previous => ({ ...previous, kind: 'scene', scene: scene.data }));
        }
      }
      setNotice(`已导入「${file.name}」。`);
    } catch (error) {
      if (operation === fileOperation.current) setFileError(error instanceof Error ? error.message : '文件读取失败，请重新选择。');
    } finally {
      if (operation === fileOperation.current) setReading(false);
    }
  }

  function startPreview() {
    if (!hydrated || busy || publishingRef.current || savingLocalRef.current) return;
    const result = validateLabWorkPayload(draft.kind, payload);
    if (result.ok === false) { setFileError(result.error); return; }
    let asset: StudioAsset;
    if (draft.kind === 'model' && draft.model) {
      const bytes = Uint8Array.from(atob(draft.model.encoded), character => character.charCodeAt(0));
      asset = { kind: 'model', url: URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' })) };
    } else if (draft.kind === 'scene') asset = { kind: 'scene', scene: draft.scene };
    else if (draft.kind === 'bundle' && draft.bundle) asset = { kind: 'bundle', bundle: draft.bundle };
    else return;
    setFileError('');
    setPreviewError('');
    setReadyPreview(null);
    setPublishError('');
    setLocalSaveError('');
    const next = { asset, signature, run: ++previewRun.current };
    activePreview.current = next;
    setPreview(next);
    if (window.matchMedia('(max-width: 790px)').matches) previewRef.current?.scrollIntoView({ block: 'start' });
  }

  function loadExample(blank = false) {
    const sample = exampleBundle();
    const result = validateLabWorkPayload('bundle', blank ? {
      ...sample, title: '我的交互示例', description: '', slug: 'my-experiment', contentDigest: undefined,
      files: sample.files.map(file => ({ ...file, content: '' })),
    } : sample);
    if (result.ok === false) { setFileError(result.error); return; }
    const bundle = result.data;
    setDraft(previous => ({ ...previous, kind: 'bundle', bundle, title: previous.title || bundle.title, description: previous.description || bundle.description }));
    clearPreview();
    setSourceIndex(0);
    setFileError('');
    setNotice('');
  }

  async function saveLocal() {
    if (!onSaveLocal || !hydrated || busy || publishingRef.current || savingLocalRef.current) return;
    if (!previewReady) { setLocalSaveError('请先成功预览当前作品，再保存到本机展厅。'); return; }
    const checked = validateLabWorkInput({ kind: draft.kind, payload, title: draft.title, author: draft.author, description: draft.description });
    if (checked.ok === false) { setLocalSaveError(checked.error); return; }
    savingLocalRef.current = true;
    setSavingLocal(true);
    setLocalSaveError('');
    setNotice('');
    try {
      await onSaveLocal(checked.data);
      setNotice('已保存到本机展厅，可在当前浏览器查看。');
    } catch {
      setLocalSaveError('未能保存到本机展厅。当前内容仍保留，可重试或下载完整草稿。');
    } finally {
      savingLocalRef.current = false;
      setSavingLocal(false);
    }
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || busy || publishingRef.current || savingLocalRef.current) return;
    if (!canPublish || !publicAvailable) return;
    if (!confirmPublish) { setConfirmPublish(true); return; }
    const checked = validateLabWorkInput({ kind: draft.kind, payload, title: draft.title, author: draft.author, description: draft.description });
    if (checked.ok === false) { setPublishError(checked.error); return; }
    publishingRef.current = true;
    setPublishing(true);
    setPublishError('');
    const abort = new AbortController();
    publishAbort.current = abort;
    const timeout = window.setTimeout(() => abort.abort(), 30000);
    let published: LabWorkSummary | null = null;
    try {
      const response = await fetch(studioApiUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(checked.data), signal: abort.signal });
      const unavailable = '发布服务暂时不可用，你的本地草稿仍保留。';
      const isJson = /\bapplication\/(?:[\w.+-]*\+)?json\b/i.test(response.headers.get('content-type') ?? '');
      let body: unknown = null;
      if (isJson) { try { body = await response.json(); } catch { throw new Error('发布服务返回的数据不完整，尚未确认发布成功。你的本地草稿仍保留。'); } }
      if (!response.ok || (object(body) && (body.ok === false || body.success === false))) {
        if ([404, 405, 501, 503].includes(response.status) || !isJson) throw new Error(unavailable);
        const message = object(body) ? typeof body.error === 'string' ? body.error : typeof body.message === 'string' ? body.message : '' : '';
        throw new Error(message ? `发布未完成：${message.slice(0, 500)}（本地草稿仍保留）` : response.status === 429 ? '发布次数较多，请稍后重试。你的本地草稿仍保留。' : `发布未完成（${response.status}），你的本地草稿仍保留。`);
      }
      if (!isJson || !object(body)) throw new Error(unavailable);
      const summary = validateLabWorkSummary(body.work);
      if (!summary.ok || summary.data.kind !== checked.data.kind || summary.data.title !== checked.data.title || summary.data.author !== checked.data.author || summary.data.description !== checked.data.description) {
        throw new Error('发布服务未返回可确认的作品记录，尚未确认发布成功。你的本地草稿仍保留。');
      }
      published = summary.data;
    } catch (error) {
      setPublishError(error instanceof Error && error.name !== 'AbortError' && error.name !== 'TypeError' ? error.message : '发布服务暂时不可用，你的本地草稿仍保留。');
    } finally {
      window.clearTimeout(timeout);
      publishingRef.current = false;
      publishAbort.current = null;
      setPublishing(false);
    }
    if (published) onPublished(published);
  }

  const panelId = `${id}-panel`;
  const storageMessage = storageState === 'loading' ? '正在读取本机草稿…' : storageState === 'unavailable' ? '无法自动保存，请下载草稿' : storageState === 'manual' ? '当前草稿可下载保管' : storageState === 'restored' ? '已恢复草稿 · 自动保存在本机' : '草稿自动保存在本机';
  const previewStatus = previewError ? '预览失败' : previewReady ? '预览通过' : !hasPreview ? '等待预览' : draft.kind === 'bundle' ? '尚未完成预览' : '正在渲染…';
  const completionHint = payload === null ? '请先导入作品或使用示例。' : !previewReady ? '当前版本预览通过后才能保存和发布。' : metaError || '预览已通过，作品信息已填好。';
  return <div className="studio-composer" aria-busy={busy}>
    <div className="composer-draftbar">
      <span className={`composer-draft-state${storageState === 'unavailable' || storageState === 'manual' ? ' is-warning' : ''}`} role="status"><HardDrive size={14} aria-hidden="true" />{storageMessage}</span>
      <div className="composer-draft-actions">
        <button type="button" onClick={() => draftFileRef.current?.click()} disabled={!hydrated || busy}><FileUp size={14} aria-hidden="true" />导入草稿</button>
        <button type="button" onClick={() => { download(serializableDraft(draft, true), 'shijianus-lab-draft.json'); setNotice('JSON 草稿已生成，包含当前作品内容，可在此重新导入。'); }} disabled={!hydrated || busy}><Download size={14} aria-hidden="true" />下载草稿</button>
        <button type="button" aria-expanded={resetRequested} aria-controls={`${id}-reset`} onClick={() => setResetRequested(value => !value)} disabled={!hydrated || busy}><RotateCcw size={14} aria-hidden="true" />重置</button>
      </div>
      <input ref={draftFileRef} className="composer-visually-hidden" type="file" accept=".json,application/json" aria-label="导入工作台 JSON 草稿" tabIndex={-1} disabled={!hydrated || busy} onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void importFile(file); }} />
    </div>
    {resetRequested && <div className="composer-reset-confirm" id={`${id}-reset`} role="group" aria-label="确认重置草稿"><span>清空当前作品内容？需要保留时，请先下载完整草稿。</span><button type="button" disabled={busy} onClick={() => replaceDraft(emptyDraft(draft.kind), '已新建空白草稿。')}>确认重置</button><button type="button" disabled={busy} onClick={() => setResetRequested(false)}>取消</button></div>}
    <div className="composer-tabs" role="tablist" aria-label="选择作品类型">
      {kinds.map(({ kind, title, detail, Icon }, index) => <button key={kind} id={`${id}-tab-${kind}`} type="button" role="tab" aria-selected={draft.kind === kind} aria-controls={panelId} tabIndex={draft.kind === kind ? 0 : -1} disabled={!hydrated || busy} onClick={() => chooseKind(kind)} onKeyDown={event => {
        const next = event.key === 'ArrowRight' ? (index + 1) % kinds.length : event.key === 'ArrowLeft' ? (index + kinds.length - 1) % kinds.length : event.key === 'Home' ? 0 : event.key === 'End' ? kinds.length - 1 : -1;
        if (next >= 0) { event.preventDefault(); chooseKind(kinds[next].kind); document.getElementById(`${id}-tab-${kinds[next].kind}`)?.focus(); }
      }}><Icon size={21} strokeWidth={1.7} aria-hidden="true" /><span><strong>{title}</strong><small>{detail}</small></span><Check size={15} className="composer-tab-check" aria-hidden="true" /></button>)}
    </div>
    <div className="composer-grid" id={panelId} role="tabpanel" aria-labelledby={`${id}-tab-${draft.kind}`}>
      <section className="composer-workarea" aria-label="编辑作品内容">
        <div className="composer-section-label"><span>01</span><h3>{draft.kind === 'scene' ? '场景参数' : draft.kind === 'model' ? '导入模型' : '编辑源码'}</h3><span className="composer-local-badge"><ShieldCheck size={13} aria-hidden="true" />{draft.kind === 'bundle' ? '手动运行' : '本机处理'}</span></div>
        <p className="composer-section-copy">{draft.kind === 'scene' ? '拖动滑块实时预览，也可以导入 Python 生成的 JSON。' : draft.kind === 'model' ? '在 Blender 中导出 glTF Binary（.glb），文件需包含所有材质。' : '编辑 HTML、CSS 或 JavaScript，再点击「运行预览」。'}</p>
        {draft.kind === 'scene' ? <div className="composer-scene-editor">
          <StudioSceneInspector scene={draft.scene} onChange={updateScene} disabled={busy} />
          <div className="composer-inline-actions"><button type="button" onClick={() => fileRef.current?.click()} disabled={busy}><FileUp size={14} aria-hidden="true" />导入场景 JSON</button><button type="button" disabled={busy} onClick={() => download(draft.scene, 'shijianus-scene.json')}><Download size={14} aria-hidden="true" />导出场景 JSON</button></div>
        </div> : <div className={`composer-dropzone${dragging ? ' is-dragging' : ''}${draft.kind === 'bundle' && draft.bundle ? ' has-source' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDrop={event => { event.preventDefault(); setDragging(false); if (busy) return; if (event.dataTransfer.files.length !== 1) { setFileError('每次请选择一个文件。'); return; } void importFile(event.dataTransfer.files[0]); }}>
          {reading ? <LoaderCircle size={25} className="composer-spin" aria-hidden="true" /> : draft.kind === 'model' ? <Box size={27} strokeWidth={1.5} aria-hidden="true" /> : <FileJson size={27} strokeWidth={1.5} aria-hidden="true" />}
          <strong>{draft.kind === 'model' ? draft.model?.name || (draft.modelName ? `重新选择 ${draft.modelName}` : '把 GLB 模型拖到这里') : draft.bundle ? draft.bundle.title : '把实验包 JSON 拖到这里'}</strong>
          <span>{reading ? '正在读取和检查文件…' : draft.kind === 'model' ? draft.model ? `${(draft.model.size / 1024).toFixed(1)} KiB · 文件检查通过` : `单文件上限 ${MAX_LAB_MODEL_BYTES / 1024 / 1024} MiB，贴图需内嵌` : draft.bundle ? `${draft.bundle.files.length} 个源码文件 · ${(draft.bundle.files.reduce((sum, file) => sum + getUtf8ByteLength(file.content), 0) / 1024).toFixed(1)} KiB` : '兼容代码实验中「导出 JSON」生成的工程'} </span>
          <div className="composer-inline-actions">
            <button type="button" className="composer-file-button" onClick={() => fileRef.current?.click()} disabled={busy}><Upload size={14} aria-hidden="true" />{draft.kind === 'model' ? draft.model ? '更换模型' : '选择 GLB 文件' : draft.bundle ? '更换实验包' : '选择 JSON 文件'}</button>
            {draft.kind === 'bundle' && !draft.bundle && <>
              <button type="button" onClick={() => loadExample(true)} disabled={busy}>新建空白工程</button>
              <button type="button" onClick={() => loadExample()} disabled={busy}>试用示例工程</button>
            </>}
            {draft.kind === 'model' && !draft.model && <button type="button" onClick={() => void importFile('sample-model')} disabled={busy}>试用示例模型</button>}
          </div>
        </div>}
        <input ref={fileRef} className="composer-visually-hidden" type="file" accept={draft.kind === 'model' ? '.glb,.json,model/gltf-binary,application/json' : '.json,application/json'} aria-label={draft.kind === 'model' ? '选择本机 GLB 模型' : draft.kind === 'scene' ? '选择场景 JSON 文件' : '选择实验包 JSON 文件'} tabIndex={-1} disabled={!hydrated || busy} onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void importFile(file); }} />
        {fileError && <p className="composer-alert" role="alert"><AlertCircle size={15} aria-hidden="true" /><span>{fileError}</span></p>}
        {draft.kind === 'bundle' && draft.bundle && selectedSource && <div className="composer-source ignore-opencc" data-no-translate="true">
          <div className="composer-source-tabs" role="group" aria-label="选择源码文件">
            {draft.bundle.files.map((file, index) => <button type="button" key={file.name} aria-pressed={selectedSource.name === file.name} onClick={() => setSourceIndex(index)}>{file.name}</button>)}
          </div>
          <textarea key={selectedSource.name} aria-label={`${selectedSource.name} 源码`} autoCorrect="off" autoCapitalize="off" spellCheck={false} wrap="off" disabled={busy}
            placeholder={`在这里编写 ${selectedSource.name}`} value={selectedSource.content}
            onChange={event => editSource(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); startPreview(); }
            }} />
          <p><span>{selectedSource.content.split('\n').length} 行 · {(getUtf8ByteLength(selectedSource.content) / 1024).toFixed(1)} / 64 KiB</span><span>Ctrl / ⌘ + Enter 运行</span></p>
        </div>}
        {draft.kind === 'scene' ? <details className="composer-guidance" open={showPython} onToggle={event => setShowPython(event.currentTarget.open)}>
          <summary>用 Python 生成场景 JSON</summary>
          <p>下载下面的脚本，在自己的电脑上运行 <code>python export-scene.py</code>，再导入生成的 scene.json。网页只读取参数，不执行 Python。</p>
          <pre tabIndex={0} aria-label="Python 导出场景 JSON 示例" className="ignore-opencc" data-no-translate="true"><code>{pythonScript}</code></pre>
          <button type="button" onClick={() => download(pythonScript, 'export-scene.py', 'text/plain;charset=utf-8')}><Download size={14} />下载 Python 导出示例</button>
        </details> : <details key={draft.kind} className="composer-guidance">
          <summary>{draft.kind === 'model' ? '如何从 Blender 导出？' : '支持哪些源码与文件？'}</summary>
          {draft.kind === 'model' ? <p>选择「文件 → 导出 → glTF 2.0」，格式选择 glTF Binary（.glb）。简化网格、缩小贴图并嵌入文件，控制在 1 MiB 以内。这里不加载外链、解压插件或脚本。</p> : <p>可导入代码工坊导出的 JSON 实验包，支持 HTML、CSS、JavaScript 及受支持的 TypeScript。最多 {LAB_SECURITY_LIMITS.MAX_FILE_COUNT} 个文件，单文件 64 KiB，总源码 128 KiB。代码仅在独立沙盒内运行，请勿写入密钥或个人资料。</p>}
        </details>}
      </section>
      <div className="composer-preview-pane" ref={previewRef}>
        <div className="composer-preview-toolbar">
          <div className="composer-section-label"><span>02</span><h3 id={`${id}-preview-title`}>{draft.kind === 'bundle' ? '沙盒预览' : '三维预览'}</h3></div>
          <span id={`${id}-preview-status`} role="status"><span className={`composer-status-dot${previewReady ? ' is-ready' : ''}`} aria-hidden="true" />{previewStatus}</span>
          {!preview && <button type="button" className="composer-preview-button" onClick={startPreview} disabled={!hydrated || payload === null || busy} aria-describedby={`${id}-preview-status`}><Play size={14} fill="currentColor" />{draft.kind === 'bundle' ? '运行预览' : '本地预览'}</button>}
        </div>
        <div className="composer-preview-stage" aria-labelledby={`${id}-preview-title`}>
          {preview ? <PreviewBoundary key={preview.run} onError={message => previewFailed(preview, message)}>
            <Suspense fallback={<div className="composer-preview-message" role="status"><LoaderCircle size={24} className="composer-spin" /><strong>正在准备预览…</strong></div>}>
              <StudioPreview asset={preview.asset} runRequested onInvalidate={() => { setReadyPreview(null); setPreviewError(''); }} onReady={() => previewSucceeded(preview)} onError={message => previewFailed(preview, message)} />
            </Suspense>
          </PreviewBoundary> : <div className="composer-preview-message">
            <div className="composer-preview-emblem" aria-hidden="true">{draft.kind === 'model' ? <Box size={34} /> : draft.kind === 'scene' ? <Shapes size={34} /> : <Code2 size={34} />}</div>
            <strong>{draft.kind === 'model' ? '检查模型的材质与细节' : draft.kind === 'scene' ? '参数场景' : '在独立沙盒中运行'}</strong>
            <span>{payload === null ? '导入文件或试用示例后即可预览。' : draft.kind === 'bundle' ? '点击「运行预览」查看效果。修改源码将停止上一次运行。' : '拖动旋转 · 滚轮缩放 · 切换线框'}</span>
          </div>}
        </div>
        {previewError && <button type="button" className="composer-preview-button" onClick={startPreview} disabled={busy}>重新预览</button>}
      </div>
      <form className="composer-metadata" onSubmit={publish} aria-labelledby={`${id}-metadata-title`}>
        <div className="composer-fields">
        <div className="composer-section-label"><span>03</span><h3 id={`${id}-metadata-title`}>作品信息</h3></div>
        <label className="composer-field" htmlFor={`${id}-title`}><span>作品名称<i>必填</i></span><input id={`${id}-title`} type="text" value={draft.title} maxLength={LAB_WORK_METADATA_LIMITS.title} required placeholder="给这份创作起个名字" aria-describedby={`${id}-title-hint`} disabled={!hydrated || busy} onChange={event => { setDraft(previous => ({ ...previous, title: event.target.value })); setPublishError(''); setLocalSaveError(''); }} /><small id={`${id}-title-hint`}>{draft.title.length} / {LAB_WORK_METADATA_LIMITS.title}</small></label>
        <label className="composer-field" htmlFor={`${id}-author`}><span>作者署名<i>必填</i></span><input id={`${id}-author`} type="text" value={draft.author} maxLength={LAB_WORK_METADATA_LIMITS.author} required placeholder="你希望随作品展示的名字" autoComplete="nickname" aria-describedby={`${id}-author-hint`} disabled={!hydrated || busy} onChange={event => { setDraft(previous => ({ ...previous, author: event.target.value })); setPublishError(''); setLocalSaveError(''); }} /><small id={`${id}-author-hint`}>自署名称，与作品一起保存或发布。</small></label>
        <label className="composer-field" htmlFor={`${id}-description`}><span>创作说明<i>选填</i></span><textarea id={`${id}-description`} value={draft.description} maxLength={LAB_WORK_METADATA_LIMITS.description} rows={3} placeholder="灵感、操作方式，或想分享的细节" aria-describedby={`${id}-description-hint`} disabled={!hydrated || busy} onChange={event => { setDraft(previous => ({ ...previous, description: event.target.value })); setPublishError(''); setLocalSaveError(''); }} /><small id={`${id}-description-hint`}>{draft.description.length} / {LAB_WORK_METADATA_LIMITS.description}</small></label>
        </div>
        <div className="composer-destinations">
          <div className="composer-publish-summary"><ShieldCheck size={18} /><p>{confirmPublish ? `确认发布《${draft.title}》？` : '保存与分享'}
            <span>{testService ? '当前连接的是本机测试环境，发布不会上传到线上。' : '本机作品仅保存在当前浏览器。发布后，访客可查看和下载完整作品及署名。'}</span>
          </p></div>
          <p className="composer-publish-requirement" id={`${id}-save-hint`} role="status">{completionHint}</p>
          {onSaveLocal && !confirmPublish && <button className="composer-save-local" type="button" onClick={() => void saveLocal()} disabled={!canSave} aria-describedby={`${id}-save-hint`}>
            {savingLocal ? <LoaderCircle size={17} className="composer-spin" /> : <HardDrive size={17} />}{savingLocal ? '正在保存到本机…' : '保存到本机作品'}
          </button>}
          {localSaveError && <p className="composer-alert" role="alert"><AlertCircle size={16} /><span>{localSaveError}</span></p>}
          {confirmPublish && <button type="button" className="composer-save-local" disabled={busy} onClick={() => setConfirmPublish(false)}>取消发布</button>}
          <button className="composer-publish" type="submit" disabled={!canPublish} aria-describedby={`${id}-save-hint`}>
            {publishing ? <LoaderCircle size={17} className="composer-spin" /> : <ArrowUpRight size={17} />}
            {publishing ? '正在提交作品…' : confirmPublish ? testService ? '确认发布到测试展厅' : '确认公开发布' : testService ? '发布到测试展厅' : '发布到社区展厅'}
          </button>
          {!publicAvailable && <p className="composer-action-hint">社区服务暂未连接，可先保存到本机或下载草稿。</p>}
          {publishError && <p className="composer-alert" role="alert"><AlertCircle size={16} /><span>{publishError}</span></p>}
          {draft.kind === 'model' && <p className="composer-storage-note"><HardDrive size={13} />自动草稿不含模型。请保留 GLB 原文件或下载完整草稿。</p>}
        </div>
      </form>
    </div>
    {notice && <div className="composer-notice" role="status"><CheckCircle2 size={15} aria-hidden="true" /><span>{notice}</span><button type="button" aria-label="关闭工作台提示" onClick={() => setNotice('')}><X size={14} aria-hidden="true" /></button></div>}
  </div>;
}
