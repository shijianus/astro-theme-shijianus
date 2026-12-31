import { useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, Code2, GitFork, LoaderCircle } from 'lucide-react';
import type { StudioExperiment } from '../../data/lab-studio';
import { validateLabWorkPayload, type LabWorkInput, type LabWorkPayloads } from '../../lib/lab-studio-data';
import { PortableBundleCodec } from '../../lib/lab/PortableBundleCodec';
import StudioPreview from './StudioPreview';

/** Only fetch source for an experiment a visitor has actually opened. */
export default function StudioExperimentDetail({ item, onRemix }: { item: StudioExperiment; onRemix: (work: LabWorkInput) => void }) {
  const [bundle, setBundle] = useState<LabWorkPayloads['bundle'] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const timer = window.setTimeout(() => abort.abort(), 10000);
    let disposed = false;
    async function load() {
      setError(false);
      const response = await fetch(`/lab/sources/${item.id}.json`, { signal: abort.signal });
      if (!response.ok) throw Error();
      const source = await response.json();
      if (source.slug !== item.id || !Array.isArray(source.files)) throw Error();
      const raw = PortableBundleCodec.exportToJson({ slug: item.id, title: item.title, description: item.description, language: item.language, files: source.files, sourceKind: 'community' });
      const checked = validateLabWorkPayload('bundle', JSON.parse(raw));
      if (!checked.ok) throw Error();
      if (!disposed) setBundle(checked.data);
    }
    load().catch(() => { if (!disposed) setError(true); }).finally(() => clearTimeout(timer));
    return () => { disposed = true; abort.abort(); clearTimeout(timer); };
  }, [item, attempt]);
  return <>
    <header className="studio-dialog-head"><span className="studio-kicker">{item.category} / {item.tags[0]}</span><h2>{item.title}</h2><p>{item.description}</p></header>
    {bundle ? <StudioPreview asset={{ kind: 'bundle', bundle }} /> : error ? <p role="alert" className="studio-dialog-message">无法载入源码。<button className="studio-quiet" type="button" onClick={() => setAttempt(n => n + 1)}>重试</button></p> : <div className="studio-loading" role="status"><LoaderCircle />正在读取实验…</div>}
    <div className="studio-work-footer"><span className="studio-byline">官方示例 · {item.author}</span><div className="studio-work-actions">
      <button className="studio-quiet is-remix" type="button" disabled={!bundle} onClick={() => bundle && onRemix({ kind: 'bundle', payload: bundle, title: `${item.title} · 我的改作`, author: '', description: item.description })}><GitFork size={15} />在我的沙盒中改作</button>
      <a className="studio-quiet" href={`/lab/${item.id}/`}><BookOpen size={15} />原理与源码</a>
      <a className="studio-quiet" href={`/lab/playground/?slug=${item.id}`}><Code2 size={15} />代码工坊</a>
      <a className="studio-quiet" href={`/lab/preview/${item.id}/`}>独立预览<ArrowUpRight size={14} /></a>
    </div></div>
  </>;
}
