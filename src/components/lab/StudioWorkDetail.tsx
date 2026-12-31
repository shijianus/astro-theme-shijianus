import { lazy, Suspense, useEffect, useState } from 'react';
import { Check, Download, GitFork, HardDrive, Link2, LoaderCircle, RotateCcw } from 'lucide-react';
import type { StudioExhibit } from '../../data/lab-studio';
import { studioApiUrl } from '../../lib/lab-studio-api';
import { readLocalStudioWork } from '../../lib/lab-studio-local';
import { validateLabWork, type LabScenePayload, type LabWork, type LabWorkInput } from '../../lib/lab-studio-data';
import type { StudioAsset } from './StudioPreview';
import StudioSceneInspector from './StudioSceneInspector';

const StudioPreview = lazy(() => import('./StudioPreview'));

function DownloadJson({ value, name, label }: { value: unknown; name: string; label: string }) {
  function download() {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <button className="studio-quiet" type="button" onClick={download}><Download size={15} />{label}</button>;
}

function WorkViewer({ asset, exhibit, community, local, onRemix }: { asset: StudioAsset; exhibit?: StudioExhibit; community?: LabWork; local?: boolean; onRemix?: (work: LabWorkInput) => void }) {
  const [scene, setScene] = useState<LabScenePayload | null>(asset.kind === 'scene' ? asset.scene : null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const title = exhibit?.title ?? community?.title;
  const id = exhibit?.id ?? community!.id;
  const visibleAsset: StudioAsset = scene ? { kind: 'scene', scene } : asset;
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  }
  return <>
    <header className="studio-dialog-head">
      <span className="studio-kicker">{exhibit ? `${exhibit.medium} / ${exhibit.format}` : local ? <><HardDrive size={13} />我的作品 / 仅本机</> : '社区作品'}</span>
      <h2 id="studio-dialog-title">{title}</h2>
      <p>{exhibit?.description ?? community?.description}</p>
    </header>
    <div className={scene ? 'studio-model-layout is-parametric' : 'studio-model-layout'}>
      <div className="studio-viewer-shell">
        <Suspense fallback={<div className="studio-loading" role="status"><LoaderCircle />正在载入查看器…</div>}>
          <StudioPreview asset={visibleAsset} />
        </Suspense>
      </div>
      {scene && asset.kind === 'scene' && <aside className="studio-model-inspector" aria-label="场景参数">
        <header><h3>场景参数</h3><button className="studio-quiet" type="button" onClick={() => setScene(asset.scene)}><RotateCcw size={14} />复位</button></header>
        <StudioSceneInspector scene={scene} onChange={setScene} />
      </aside>}
    </div>
    <div className="studio-work-footer">
      <span className="studio-byline">{exhibit ? '官方作品' : local ? '本机作品' : '作者自署'} · {exhibit?.author ?? community?.author}</span>
      <div className="studio-work-actions">
        {onRemix && (scene || community) && <button type="button" className="studio-quiet is-remix" onClick={() => {
          if (scene) onRemix({ title: `${title} · 我的改作`, author: '', description: exhibit?.description ?? community?.description ?? '', kind: 'scene', payload: scene });
          else if (community) {
            const { id: _id, createdAt: _createdAt, ...input } = community;
            onRemix({ ...input, title: `${title} · 我的改作`, author: '' });
          }
        }}><GitFork size={14} />在我的沙盒中改作</button>}
        {asset.kind === 'model' && <a className="studio-quiet" href={asset.url} download={`${id}.glb`}><Download size={15} />模型文件</a>}
        {scene && <DownloadJson value={scene} name={id} label="导出场景" />}
        {asset.kind === 'bundle' && <DownloadJson value={asset.bundle} name={id} label="导出工程" />}
        {exhibit?.source && <a className="studio-quiet" href={exhibit.source.url} download><Download size={15} />{exhibit.source.label}</a>}
        {local && community ? <DownloadJson value={{ title: community.title, author: community.author, description: community.description, kind: community.kind, payload: scene ?? community.payload }} name={id} label="导出完整作品" /> : <button type="button" className="studio-quiet" onClick={copyLink}>{copyState === 'copied' ? <Check size={15} /> : <Link2 size={15} />}{copyState === 'copied' ? '链接已复制' : '复制链接'}</button>}
      </div>
    </div>
    {copyState === 'manual' && <label className="studio-link-field">作品链接<input readOnly value={window.location.href} onFocus={e => e.target.select()} /></label>}
    <p className="studio-detail-note">{local && '这件作品保存在当前浏览器中。导出完整作品可备份或带到另一台设备，清除网站数据会移除本机记录。 '}{asset.kind === 'model' ? 'Blender 模型通过 Three.js 查看。下载 GLB 或建模脚本，可以在本机继续创作。' : '参数调整仅作用于当前预览。点击「在我的沙盒中改作」可创建自己的副本。'}{exhibit?.medium === 'Python' && ' Python 脚本在本机运行，生成场景 JSON 后可导入沙盒。'}</p>
  </>;
}

function CommunityDetail({ id, local, onRemix }: { id: string; local?: boolean; onRemix?: (work: LabWorkInput) => void }) {
  const [entry, setEntry] = useState<{ work: LabWork; asset: StudioAsset } | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let modelUrl = '';
    setEntry(null);
    setError('');
    async function load() {
      let work: LabWork;
      if (local) work = await readLocalStudioWork(id);
      else {
        const response = await fetch(studioApiUrl(`?id=${encodeURIComponent(id)}`), { signal: abort.signal });
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error(response.status === 404 ? '这件作品不存在或已下架。' : '暂时无法读取作品，请稍后重试。');
        const result = validateLabWork((await response.json()).work);
        if (result.ok === false) throw new Error(result.error);
        work = result.data;
      }
      if (abort.signal.aborted) return;
      let asset: StudioAsset;
      if (work.kind === 'model') {
        const bytes = Uint8Array.from(atob(work.payload), c => c.charCodeAt(0));
        modelUrl = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
        asset = { kind: 'model', url: modelUrl };
      } else if (work.kind === 'scene') {
        asset = { kind: 'scene', scene: work.payload };
      } else {
        asset = { kind: 'bundle', bundle: work.payload };
      }
      setEntry({ work, asset });
    }
    load().catch(reason => { if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : '读取失败，请重试。'); });
    return () => { abort.abort(); if (modelUrl) URL.revokeObjectURL(modelUrl); };
  }, [id, local, attempt]);
  if (entry) return <WorkViewer community={entry.work} asset={entry.asset} local={local} onRemix={onRemix} />;
  return <div className="studio-dialog-message"><h2 id="studio-dialog-title">{local ? '我的作品' : '社区作品'}</h2>
    {error ? <><p role="alert">{error}</p><button type="button" className="studio-quiet" onClick={() => retry(n => n + 1)}>重新读取</button></> : <p role="status">正在读取作品…</p>}
  </div>;
}

export default function StudioWorkDetail({ id, exhibit, local, onRemix }: { id: string; exhibit?: StudioExhibit; local?: boolean; onRemix?: (work: LabWorkInput) => void }) {
  return exhibit ? <WorkViewer exhibit={exhibit} asset={exhibit.asset} onRemix={onRemix} /> : <CommunityDetail id={id} local={local} onRemix={onRemix} />;
}
