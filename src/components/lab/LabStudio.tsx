import { lazy, Suspense, useEffect, useRef, useState, type MouseEvent } from 'react';
import { ArrowLeft, ArrowUpRight, Bookmark, Box, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Code2, Download, FlaskConical, Grid2X2, HardDrive, Layers3, List, Play, Plus, Search, Shapes, ShieldCheck, SlidersHorizontal, Users, X } from 'lucide-react';
import { studioExhibits, type StudioExperiment } from '../../data/lab-studio';
import { studioApiUrl, isLabTestService } from '../../lib/lab-studio-api';
import { isLabWorkId, validateLabWorkSummary, type LabWorkInput, type LabWorkSummary } from '../../lib/lab-studio-data';
import { listLocalStudioWorks, saveLocalStudioWork } from '../../lib/lab-studio-local';
import { StudioToolchain, ToolLogo, type StudioStarter } from './StudioCreativeTools';
import '../../styles/lab-studio.css';

const Composer = lazy(() => import('./StudioComposer'));
const WorkDetail = lazy(() => import('./StudioWorkDetail'));
const ExperimentDetail = lazy(() => import('./StudioExperimentDetail'));
const filters = [['all', '全部作品'], ['model', '3D 模型'], ['example', '交互示例'], ['community', '社区作品'], ['local', '本机作品'], ['saved', '收藏']] as const;
type Filter = (typeof filters)[number][0];
type Panel = { mode: 'create'; initialWork?: LabWorkInput; starter?: StudioStarter } | { mode: 'work'; id: string; local: boolean };
type Listing = Pick<LabWorkSummary, 'id' | 'title' | 'description' | 'kind' | 'author'> & {
  source: 'official' | 'community' | 'local'; medium: string; category: string; tags: string[]; cover?: string; date?: string;
};
const labels = { model: 'GLB 模型', scene: '参数场景', bundle: '代码工程' };
const workHref = (id: string, local = false) => `?${local ? 'local' : 'work'}=${encodeURIComponent(id)}`;
const bookmarkKey = 'shijianus:lab:bookmarks:v1';

function asListing(work: LabWorkSummary, source: 'local' | 'community'): Listing {
  return { ...work, source, date: work.createdAt, medium: labels[work.kind], category: labels[work.kind], tags: work.kind === 'model' ? ['GLB'] : work.kind === 'scene' ? ['Three.js', 'JSON'] : ['代码'] };
}

type OpenWork = (event: MouseEvent<HTMLAnchorElement>, id: string, local?: boolean) => void;
function ExhibitCard({ item, onOpen, saved, toggle, eager }: { item: Listing; onOpen: OpenWork; saved: boolean; toggle: () => void; eager?: boolean }) {
  const Icon = item.kind === 'model' ? Box : item.kind === 'bundle' ? Code2 : Shapes;
  const local = item.source === 'local';
  const exhibit = item.source === 'official' && studioExhibits.find(entry => entry.id === item.id);
  return <article className="studio-card">
    <a href={workHref(item.id, local)} onClick={e => onOpen(e, item.id, local)} aria-label={`预览${item.title}`}>
      <div className={`studio-card-art is-${item.kind}`}>
        {item.cover ? <img src={item.cover} alt="" loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} decoding={eager ? 'sync' : 'async'} width="560" height="315" /> : <div className="studio-poster" aria-hidden="true"><Icon size={62} strokeWidth={1.2} /></div>}
        <span className="studio-medium">{exhibit ? <ToolLogo name={exhibit.medium} size={15} /> : <Icon size={14} />}{item.medium}</span>
        <span className="studio-play"><Play size={14} fill="currentColor" /></span>
      </div>
      <div className="studio-card-info">
        <h3 title={item.title}>{item.title}</h3>
        <p>{item.description || labels[item.kind]}</p>
        <div className="studio-attribution">
          <span>{item.source === 'official' ? <img src="/media/preview/avatar-256.webp" alt="" width="20" height="20" loading="lazy" decoding="async" /> : local ? <HardDrive size={14} /> : <Users size={14} />}<bdi>{item.author}</bdi></span>
          <span>{local ? '仅本机' : item.source === 'community' ? '社区 · 自署' : item.category}</span>
        </div>
      </div>
    </a>
    <button type="button" className="studio-bookmark" aria-pressed={saved} aria-label={`${saved ? '取消收藏' : '收藏'}${item.title}`} title={saved ? '取消收藏' : '收藏到此浏览器'} onClick={toggle}><Bookmark size={16} fill={saved ? 'currentColor' : 'none'} /></button>
  </article>;
}

function WorkOverview({ index, setIndex, onOpen, onRemix }: { index: number; setIndex: (index: number) => void; onOpen: OpenWork; onRemix: (work: LabWorkInput) => void }) {
  const feature = studioExhibits[index];
  const asset = feature.asset;
  const count = studioExhibits.length;
  return <section className="studio-overview-card" aria-label="当前作品">
    <header className="studio-overview-card__head"><span>当前作品</span><span>{String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}</span></header>
    <div className="studio-overview-card__body">
      <a className="studio-overview-card__image" href={workHref(feature.id)} onClick={event => onOpen(event, feature.id)} aria-label={`打开${feature.title}`}>
        <img key={feature.id} src={feature.cover} alt={feature.alt} width="420" height="240" />
      </a>
      <div className="studio-overview-card__copy">
        <div className="studio-overview-card__meta"><ToolLogo name={feature.medium} size={15} />{feature.medium}<b>/</b>{feature.format}</div>
        <h2>{feature.title}</h2>
        <p>{feature.description}</p>
        <div className="studio-overview-card__actions">
          <a className="studio-button studio-primary" href={workHref(feature.id)} onClick={event => onOpen(event, feature.id)}><Play size={14} fill="currentColor" />打开预览</a>
          {asset.kind === 'model' ? <a className="studio-button studio-secondary" href={asset.url} download><Download size={14} />下载 GLB</a> : <button type="button" className="studio-button studio-secondary" onClick={() => onRemix({ kind: 'scene', title: `${feature.title} · 我的改作`, author: '', description: feature.description, payload: asset.scene })}><SlidersHorizontal size={14} />复制到工作区</button>}
        </div>
      </div>
    </div>
    <footer className="studio-overview-card__foot">
      <div className="studio-overview-card__track" role="group" aria-label="切换当前作品">
        {studioExhibits.map((entry, n) => <button key={entry.id} type="button" title={entry.title} aria-label={`切换到${entry.title}`} aria-pressed={n === index} onClick={() => setIndex(n)} />)}
      </div>
      <div className="studio-overview-card__pages" role="group" aria-label="切换当前作品">
        <button type="button" aria-label="上一个作品" onClick={() => setIndex((index + count - 1) % count)}><ChevronLeft size={16} /></button>
        <button type="button" aria-label="下一个作品" onClick={() => setIndex((index + 1) % count)}><ChevronRight size={16} /></button>
      </div>
    </footer>
  </section>;
}

export default function LabStudio({ experiments }: { experiments: StudioExperiment[] }) {
  const [interactive, setInteractive] = useState(false);
  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const galleryScroll = useRef(0);
  const workspaceRef = useRef<HTMLElement>(null);
  const [medium, setMedium] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('featured');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [works, setWorks] = useState<LabWorkSummary[]>([]);
  const [localWorks, setLocalWorks] = useState<LabWorkSummary[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [localError, setLocalError] = useState('');
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refresh, setRefresh] = useState(0);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [notice, setNotice] = useState('');
  const galleryRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const testService = isLabTestService();

  useEffect(() => { setInteractive(true); }, []);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const target = event.target;
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || panel || (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))) return;
      event.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, [panel]);

  useEffect(() => {
    function syncWork(event?: PopStateEvent) {
      const params = new URL(window.location.href).searchParams;
      const local = params.get('local');
      const id = local || params.get('work');
      if (id) setPanel({ mode: 'work', id, local: Boolean(local) });
      else if (event?.state?.labStudioPanel === 'create') setPanel({ mode: 'create', starter: event.state.starter });
      else {
        setPanel(null);
        if (event) requestAnimationFrame(() => window.scrollTo({ top: galleryScroll.current, behavior: 'instant' }));
      }
    }
    syncWork();
    try {
      const value = JSON.parse(localStorage.getItem(bookmarkKey) ?? '[]');
      if (Array.isArray(value)) setSaved(value.filter(id => typeof id === 'string'));
    } catch { /* Storage is optional. */ }
    window.addEventListener('popstate', syncWork);
    return () => window.removeEventListener('popstate', syncWork);
  }, []);

  useEffect(() => {
    let cancelled = false;
    listLocalStudioWorks().then(records => { if (!cancelled) { setLocalWorks(records); setLocalError(''); } })
      .catch(error => { if (!cancelled) setLocalError(error instanceof Error ? error.message : '无法读取本机作品。'); });
    return () => { cancelled = true; };
  }, [refresh]);

  useEffect(() => {
    const abort = new AbortController();
    let cancelled = false;
    const timeout = window.setTimeout(() => abort.abort(), 10000);
    setListState('loading');
    async function load() {
      const response = await fetch(studioApiUrl(), { signal: abort.signal, cache: 'no-store' });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('list');
      const data = await response.json();
      if (!Array.isArray(data.works)) throw new Error('list');
      const records: LabWorkSummary[] = [];
      for (const entry of data.works) {
        const result = validateLabWorkSummary(entry);
        if (result.ok) records.push(result.data);
      }
      if (!abort.signal.aborted) { setWorks(records); setListState('ready'); }
    }
    load().catch(() => { if (!cancelled) setListState('error'); }).finally(() => window.clearTimeout(timeout));
    return () => { cancelled = true; window.clearTimeout(timeout); abort.abort(); };
  }, [refresh]);

  const openWork: OpenWork = (event, id, local = false) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    galleryScroll.current = window.scrollY;
    const url = new URL(window.location.href);
    url.searchParams.delete('work');
    url.searchParams.delete('local');
    url.searchParams.set(local ? 'local' : 'work', id);
    history.pushState({ ...history.state, labStudioPanel: 'work' }, '', url);
    setPanel({ mode: 'work', id, local });
  };
  function removeQuery() {
    const url = new URL(window.location.href);
    url.searchParams.delete('work');
    url.searchParams.delete('local');
    history.replaceState({ ...history.state, labStudioPanel: false }, '', url);
  }
  function closePanel() {
    if (panel?.mode === 'work') {
      if (history.state?.labStudioPanel) history.back();
      else { removeQuery(); setPanel(null); }
    } else if (history.state?.labStudioPanel === 'create') history.back();
    else { setPanel(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }
  function create(starter?: StudioStarter, initialWork?: LabWorkInput) {
    if (!panel) galleryScroll.current = window.scrollY;
    const url = new URL(window.location.href);
    url.searchParams.delete('work');
    url.searchParams.delete('local');
    history.pushState({ ...history.state, labStudioPanel: 'create', starter }, '', url);
    setPanel({ mode: 'create', starter, initialWork });
  }
  function startRemix(work: LabWorkInput) { create(undefined, work); }
  function selectFilter(value: Filter) { setFilter(value); setMedium(''); setSearch(''); }
  function showGallery(value: Filter, message: string) {
    removeQuery();
    setPanel(null); setNotice(message); selectFilter(value); setSort('newest');
    requestAnimationFrame(() => galleryRef.current?.scrollIntoView({ block: 'start' }));
  }
  async function onSaveLocal(input: LabWorkInput) {
    const work = await saveLocalStudioWork(input);
    setLocalWorks(previous => [work, ...previous]);
    showGallery('local', `《${work.title}》已保存，仅在当前浏览器可见。`);
  }
  function onPublished(work: LabWorkSummary) {
    setWorks(previous => [work, ...previous.filter(entry => entry.id !== work.id)]);
    showGallery('community', `《${work.title}》已发布到${testService ? '本机测试展厅，未上传到线上' : '社区展厅'}。`);
  }
  function toggleBookmark(key: string) {
    const next = saved.includes(key) ? saved.filter(k => k !== key) : [...saved, key];
    setSaved(next);
    try { localStorage.setItem(bookmarkKey, JSON.stringify(next)); }
    catch { setNotice('当前浏览器无法持久保存收藏，仅在本次浏览期间可用。'); }
  }

  const exhibits: Listing[] = studioExhibits.map(item => ({ ...item, source: 'official', kind: item.asset.kind, category: item.format, tags: [item.medium, item.format] }));
  const samples: Listing[] = experiments.map(item => ({ ...item, date: item.createdAt, source: 'official', kind: 'bundle', medium: item.tags[0], cover: `/lab/studio/experiments/${item.id}.webp` }));
  const entries = [...exhibits.slice(1), ...samples.slice(0, 2), ...exhibits.slice(0, 1), ...works.map(work => asListing(work, 'community')), ...samples.slice(2), ...localWorks.map(work => asListing(work, 'local'))];
  const matchesFilter = (item: Listing) => {
    switch (filter) {
      case 'model': return item.kind === 'model';
      case 'example': return item.kind !== 'model';
      case 'local': case 'community': return item.source === filter;
      case 'saved': return saved.includes(item.id);
      default: return true;
    }
  };
  const pool = entries.filter(matchesFilter);
  const options = Array.from(new Set(pool.flatMap(item => [item.category, ...item.tags])));
  const query = search.trim().toLowerCase();
  const matches = pool.filter(item => (!medium || item.tags.includes(medium) || item.category === medium) &&
    [item.title, item.author, item.description, item.medium, item.category, labels[item.kind], ...item.tags].join(' ').toLowerCase().includes(query));
  if (sort === 'newest') matches.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  if (sort === 'title') matches.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
  const searching = Boolean(query || medium);
  const exhibit = panel?.mode === 'work' && !panel.local ? studioExhibits.find(item => item.id === panel.id) : undefined;
  const experiment = panel?.mode === 'work' && !panel.local ? experiments.find(item => item.id === panel.id) : undefined;
  useEffect(() => {
    if (!panel) return;
    workspaceRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [panel?.mode, panel?.mode === 'work' ? panel.id : undefined]);
  return <div className="lab-studio">
    {panel ? <section ref={workspaceRef} className="studio-workspace" id="studio-workspace" tabIndex={-1} aria-label={panel.mode === 'create' ? '创作工作区' : '作品预览'}>
      <header className="studio-workspace-nav">
        <button type="button" onClick={closePanel}><ArrowLeft size={16} />{panel.mode === 'create' && panel.initialWork ? '返回上一页' : '返回作品广场'}</button>
        <h1><FlaskConical size={16} />实验田<ChevronRight size={14} />{panel.mode === 'create' ? '创作沙盒' : '作品预览'}</h1>
      </header>
      <div className="studio-workspace-surface">
        {panel.mode === 'create' ? <>
          <header className="studio-workspace-heading">
            <h2>{panel.initialWork ? '改作副本' : '创建作品'}</h2>
            <span><ShieldCheck size={15} />预览不会发布作品或修改原作</span>
          </header>
          <Suspense fallback={<p className="studio-loading" role="status">正在载入创作工具…</p>}>
            <Composer initialWork={panel.initialWork} starter={panel.starter} onSaveLocal={onSaveLocal} publicAvailable={listState === 'ready'} onPublished={onPublished} />
          </Suspense>
        </> : experiment ? <Suspense fallback={<p className="studio-loading" role="status">正在载入交互示例…</p>}>
          <ExperimentDetail key={experiment.id} item={experiment} onRemix={startRemix} />
        </Suspense> : exhibit || isLabWorkId(panel.id) ? <Suspense fallback={<p className="studio-loading" role="status">正在载入作品预览…</p>}>
          <WorkDetail key={panel.id} id={panel.id} local={panel.local} exhibit={exhibit} onRemix={startRemix} />
        </Suspense> : <p className="studio-work-error" role="alert">作品链接无效，请返回作品广场后重新选择。</p>}
      </div>
    </section> : <>
    <header className="studio-heading">
      <h1><FlaskConical size={25} strokeWidth={2.1} />实验田<small>Creative Lab</small></h1>
      <div className="studio-actions">
        <a className="studio-button studio-secondary" href="/lab/playground/"><Code2 size={17} />代码工坊<ArrowUpRight size={14} /></a>
        <button className="studio-button studio-primary" type="button" onClick={() => create()}><Plus size={18} />新建作品</button>
      </div>
    </header>
    <div className="studio-overview-grid">
      <WorkOverview index={featuredIndex} setIndex={setFeaturedIndex} onOpen={openWork} onRemix={startRemix} />
      <StudioToolchain onSelect={create} />
    </div>
    <section className="studio-gallery" id="studio-gallery" aria-label="作品广场" ref={galleryRef}>
      <div className="studio-gallery-heading">
        <div className="studio-filters" role="group" aria-label="筛选作品">{filters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => { selectFilter(value); setNotice(''); }}>
          {value === 'saved' && <Bookmark size={15} />}{label}{value === 'all' && <span>{entries.length}</span>}
        </button>)}</div>
        <div className="studio-tools">
          <label className="studio-search"><Search size={16} /><input type="search" ref={searchRef} aria-label="搜索作品、作者或技术" placeholder="搜索作品、作者…" disabled={!interactive} value={search} onChange={event => setSearch(event.target.value)} />{!search && <kbd>/</kbd>}</label>
          <label className="studio-select" title="按分类或技术筛选"><SlidersHorizontal size={15} /><span>{medium || '筛选'}</span><ChevronDown size={12} /><select aria-label="按分类或技术筛选" value={medium} onChange={event => setMedium(event.target.value)}><option value="">全部技术和分类</option>{options.map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="studio-select"><span>{sort === 'featured' ? '默认排序' : sort === 'title' ? '名称排序' : '最新优先'}</span><ChevronDown size={13} /><select aria-label="作品排序" value={sort} onChange={event => setSort(event.target.value)}><option value="featured">默认排序</option><option value="newest">最新优先</option><option value="title">名称排序</option></select></label>
          <button type="button" className="studio-view" title={view === 'grid' ? '列表视图' : '网格视图'} aria-label={view === 'grid' ? '列表视图' : '网格视图'} onClick={() => setView(view === 'grid' ? 'list' : 'grid')}>{view === 'grid' ? <List size={18} /> : <Grid2X2 size={17} />}</button>
        </div>
      </div>
      {notice && <div className="studio-notice" role="status"><CheckCircle2 size={16} /><span>{notice}</span><button aria-label="关闭提示" onClick={() => setNotice('')} type="button"><X size={15} /></button></div>}
      {searching && <div className="studio-results" role="status">找到 {matches.length} 件作品<button type="button" onClick={() => selectFilter(filter)}><X size={14} />清除筛选</button></div>}
      {filter === 'community' && <div className="studio-results" role="status"><Users size={15} />{listState === 'error' ? '社区暂未连接，本机创作仍可使用' : listState === 'loading' ? '正在读取社区作品…' : testService ? '本机测试展厅 · 仅连接本地数据库' : '展示最近发布的 50 件社区作品'}<button type="button" disabled={listState === 'loading'} onClick={() => setRefresh(n => n + 1)}>刷新</button></div>}
      {filter === 'local' && <div className="studio-results"><HardDrive size={15} />{localError || '仅在当前浏览器可见，可导出完整作品备份。'}</div>}
      {matches.length ? <div className={`studio-grid${view === 'list' ? ' is-list' : ''}`}>
        {matches.map((item, index) => <ExhibitCard key={item.id} item={item} onOpen={openWork} saved={saved.includes(item.id)} eager={view === 'grid' && index < 3} toggle={() => toggleBookmark(item.id)} />)}
      </div> : <div className="studio-empty"><Layers3 size={30} /><h3>{searching ? '没有匹配的作品' : filter === 'local' ? '还没有本机作品' : filter === 'saved' ? '点击作品右上角的书签即可收藏' : listState === 'error' ? '暂时无法读取社区作品' : listState === 'loading' ? '正在载入…' : '社区还没有作品'}</h3>
        <button type="button" className="studio-button studio-primary" onClick={() => searching || filter === 'saved' ? selectFilter('all') : create()}>{searching || filter === 'saved' ? '查看全部作品' : '打开创作沙盒'}</button></div>}
    </section>
    </>}
  </div>;
}
