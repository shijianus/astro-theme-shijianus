import { useEffect, useLayoutEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import {
  Bold, Code, Eye, Image as ImageIcon, Italic, Link, List, Maximize2, Minimize2,
  Minus, Pencil, Quote, Rocket, Smile, X,
} from 'lucide-react';
import { uploadCommentImage } from '../../../lib/comment-client';
import { renderGestureMarkdown } from '../../../lib/gesture-markdown';
import { GESTURE_REPLY_LIMIT, boostLength, discussionPostType, scopedBoostCapacity, type GestureReplyMode } from '../../../lib/gesture-text';
import type { GestureNode, GestureReplyPayload } from '../../../lib/gesture-detail-client';
import { GesturePopover } from './GesturePopover';
import { IconReplyFilled } from './GestureIcons';
import { GestureAvatar } from './GestureAvatar';

const EMOJI = ['😀', '😄', '😅', '😊', '🤔', '🥳', '😎', '👍', '❤️', '🚀', '💡', '🔥', '✨', '🎉', '👏', '☕', '💻', '🌟'];
const FORMATS = [
  ['粗体', Bold, '**', '**'], ['斜体', Italic, '*', '*'], ['超链接', Link, '[', '](https://)'],
  ['引用', Quote, '\n> ', '\n'], ['代码块', Code, '\n```\n', '\n```\n'], ['列表', List, '\n- ', ''],
] as const;

interface Props {
  draftKey: string;
  boostLimit: number;
  replyTarget: GestureNode;
  boostCount: number;
  openSequence: number;
  onClose: () => void;
  onSubmit: (payload: GestureReplyPayload) => Promise<boolean>;
  onToast: (msg: string) => void;
}

function readDraft(key: string) {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || '{}');
    return {
      message: typeof data.message === 'string' ? data.message as string : '',
      images: Array.isArray(data.images) ? data.images.filter((v: unknown): v is string => typeof v === 'string') as string[] : [],
      quoted: data.quoted === true,
    };
  } catch { return { message: '', images: [], quoted: false }; }
}

export function GestureInlineReplyComposer({
  draftKey, boostLimit, replyTarget: target, boostCount, openSequence, onClose, onSubmit, onToast,
}: Props) {
  const [draft] = useState(() => readDraft(draftKey));
  const [message, setMessage] = useState(draft.message);
  const [images, setImages] = useState(draft.images);
  const [quoted, setQuoted] = useState(draft.quoted);
  const [compact, setCompact] = useState(() => window.innerWidth <= 768);
  const [preview, setPreview] = useState(!compact);
  const previewOnly = preview && compact;
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [height, setHeight] = useState<number>();
  const [showEmoji, setShowEmoji] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState<GestureReplyMode | null>(null);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);
  const editor = useRef<HTMLElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const emojiButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const toBoost = target.postType === 'boost';
  const body = (message.trim() + images.map((src) => `\n![图片](${src})`).join('')).trim();
  const length = useMemo(() => boostLength(body), [body]);
  const busy = submitting !== null || uploading;
  const invalid = body.length > GESTURE_REPLY_LIMIT;
  const boostCapacity = scopedBoostCapacity(Boolean(target.parentId));
  const boostFull = !toBoost && boostCount >= boostCapacity;
  const canBoost = !toBoost && !boostFull && !invalid && length <= boostLimit &&
    discussionPostType(body, boostLimit, quoted) === 'boost';
  const isBoost = canBoost && submitting !== 'gesture';
  const [previewBody, setPreviewBody] = useState(body);
  const pendingSave = useRef<(() => void) | null>(null);
  const previewHtml = useMemo(() => preview && !isBoost && previewBody
    ? { __html: renderGestureMarkdown(previewBody) } : undefined, [preview, isBoost, previewBody]);

  useEffect(() => {
    if (!preview || isBoost || body === previewBody) return;
    const timer = window.setTimeout(() => setPreviewBody(body), 110);
    return () => window.clearTimeout(timer);
  }, [preview, isBoost, body, previewBody]);
  const name = target.authorName || '访客';
  const context = `${toBoost ? 'Boost · ' : ''}第 ${target.floorIndex} 楼`;
  const excerpt = target.message.replace(/^#{1,6}\s+/, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]').replace(/\s+/gu, ' ').slice(0, 140);

  useLayoutEffect(() => {
    const flush = () => pendingSave.current?.();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  useLayoutEffect(() => {
    pendingSave.current = () => {
      pendingSave.current = null;
      try {
        if (message || images.length) sessionStorage.setItem(draftKey, JSON.stringify({ message, images, quoted }));
        else sessionStorage.removeItem(draftKey);
      } catch { /* Storage is optional. */ }
    };
    const timer = window.setTimeout(() => pendingSave.current?.(), 240);
    return () => window.clearTimeout(timer);
  }, [draftKey, message, images, quoted]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 768px)');
    const change = () => { setCompact(media.matches); setPreview(!media.matches); };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  useLayoutEffect(() => {
    setMinimized(false);
    if (compact) setPreview(false);
  }, [openSequence, compact]);

  useLayoutEffect(() => {
    if (!minimized && !previewOnly) textarea.current?.focus({ preventScroll: true });
  }, [minimized, previewOnly, openSequence]);

  // Reserve only the space covered by the open dock. Reading and changing targets stay possible.
  useLayoutEffect(() => {
    const dock = editor.current;
    const root = dock?.closest<HTMLElement>('.gd-detail-root');
    if (!dock || !root) return;
    const measure = () => root.style.setProperty('--gd-dock-height', `${dock.offsetHeight}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    measure();
    return () => { observer.disconnect(); root.style.removeProperty('--gd-dock-height'); };
  }, []);

  function clearDraft() {
    pendingSave.current = null;
    try { sessionStorage.removeItem(draftKey); } catch { /* No local draft. */ }
  }

  function discard() {
    if ((body || message) && !window.confirm('舍弃这条未发送的草稿？')) return;
    clearDraft();
    onClose();
  }

  function insert(prefix: string, suffix = '') {
    const el = textarea.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end, value } = el;
    setMessage(value.slice(0, start) + prefix + value.slice(start, end) + suffix + value.slice(end));
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      el.setSelectionRange(start + prefix.length, end + prefix.length);
    });
  }

  async function upload(file?: File) {
    if (!file || busy) return;
    setUploading(true);
    try {
      const res = await uploadCommentImage(file);
      if (res.ok && res.url) setImages((prev) => [...prev, res.url!]);
      else onToast(res.error || '图片上传失败');
    } catch { onToast('图片上传失败，请重试'); }
    finally { setUploading(false); }
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || inFlight.current || invalid || !body || target.isOwn) return;
    const submitter = event.nativeEvent.submitter;
    const publishMode = canBoost && submitter?.dataset.publishMode !== 'gesture' ? 'boost' : 'gesture';
    inFlight.current = true;
    setSubmitting(publishMode);
    setFailed(false);
    try {
      const ok = await onSubmit({ message: body, quoteId: quoted || toBoost ? target.id : null, publishMode });
      if (ok) clearDraft();
      else setFailed(true);
    } catch { setFailed(true); }
    finally { inFlight.current = false; setSubmitting(null); }
  }

  const toggleMinimize = () => {
    setShowEmoji(false);
    setMinimized((v) => !v);
  };
  const resize = (value: number) => {
    setMaximized(false);
    setHeight(Math.max(216, Math.min(window.innerHeight - 80, value)));
  };

  return (
    <section ref={editor} id="detail-reply-composer" className="gd-reply-composer"
      aria-label={`回复 · ${name} · ${context}`} data-target-id={target.id} data-mode={isBoost ? 'boost' : 'gesture'}
      data-minimized={minimized} data-maximized={maximized}
      style={!minimized && !maximized && height ? { height } : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !showEmoji && !busy) {
          event.stopPropagation();
          if (previewOnly) setPreview(false);
          else if (maximized) setMaximized(false);
          else onClose();
        }
      }}>
      {!minimized && (
        <div role="separator" tabIndex={0} aria-label="调整编辑器高度" aria-orientation="horizontal"
          className="gd-composer-grip"
          onPointerDown={(e) => {
            drag.current = { y: e.clientY, height: editor.current!.offsetHeight };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => { if (drag.current) resize(drag.current.height + drag.current.y - e.clientY); }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            resize(editor.current!.offsetHeight + (e.key === 'ArrowUp' ? 32 : -32));
          }} />
      )}
      <div className="gd-reply-composer__head">
        <button type="button" className="gd-composer-target" onClick={toggleMinimize}
          title={minimized ? '继续编辑' : '最小化'} aria-expanded={!minimized}>
          <IconReplyFilled size={16} />
          <GestureAvatar name={name} avatar={target.authorAvatar} size={24} />
          <strong>@{name}</strong><span>{context}</span>
        </button>
        {!minimized && !toBoost && (
          <button type="button" title={quoted ? '取消引用原文' : '引用原文'} aria-pressed={quoted}
            disabled={busy} onClick={() => setQuoted(!quoted)}><Quote size={16} /></button>
        )}
        {!minimized && (
          <button type="button" title={maximized ? '还原编辑器' : '最大化编辑器'}
            onClick={() => setMaximized(!maximized)}>{maximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        )}
        <button type="button" title={minimized ? '继续编辑' : '最小化编辑器'} onClick={toggleMinimize}>
          {minimized ? <Pencil size={16} /> : <Minus size={16} />}
        </button>
        <button type="button" title="关闭并保留草稿" disabled={busy} onClick={onClose}><X size={17} /></button>
      </div>
      {!minimized && (
        <form onSubmit={submit}>
          <div className="gd-composer-source" data-quoted={quoted || toBoost} title={excerpt}>
            {quoted && !toBoost && '引用 · '}{excerpt}
          </div>
          <div className="gd-composer-workspace" data-preview={preview}>
            <textarea ref={textarea} aria-label="发布内容" value={message}
              readOnly={submitting !== null} onChange={(e) => { setMessage(e.target.value); setFailed(false); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              onPaste={(e) => {
                if (e.clipboardData.files[0]?.type.startsWith('image/')) {
                  e.preventDefault();
                  void upload(e.clipboardData.files[0]);
                }
              }}
              onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
              onDrop={(e) => {
                if (e.dataTransfer.files.length) {
                  e.preventDefault();
                  if (e.dataTransfer.files[0].type.startsWith('image/')) void upload(e.dataTransfer.files[0]);
                }
              }}
              placeholder={`写给 @${name}${toBoost ? ' 的 Boost' : ''}…`}
              className="gd-reply-textarea" />
            {preview && <div className="gd-reply-preview gd-markdown-body" aria-label="发布预览">
              {!body ? <span className="gd-preview-empty">预览</span> : isBoost ? <span>{body}</span> :
                <div dangerouslySetInnerHTML={previewHtml} />}
            </div>}
          </div>
          {images.length > 0 && <div className="gd-attached-thumbs">
            {images.map((src, i) => <div key={`${src}:${i}`} className="gd-thumb-item">
              <img src={src} alt="附件" />
              <button type="button" disabled={busy} title="移除附件" onClick={() => setImages(images.filter((_, idx) => idx !== i))}><X size={14} /></button>
            </div>)}
          </div>}
          <div className="gd-composer-feedback" role="status">
            {uploading ? '图片上传中…' : invalid ? `内容不能超过 ${GESTURE_REPLY_LIMIT} 字` : failed ? '未发送，草稿已保留。' : ''}
            <span className="gd-char-count" data-invalid={invalid}>
              <strong className="gd-publish-kind">{canBoost ? 'Boost / Gesture 可选' : body || toBoost || quoted || boostFull ? 'Gesture' : ''}</strong>
              {length} 字{boostFull ? ` · Boost 已满（${boostCapacity} 条）` :
                !toBoost && !quoted && !images.length && ` · Boost 上限 ${boostLimit} 字`}
            </span>
          </div>
          <div className="gd-reply-composer__foot">
            <div className="gd-md-toolbar" role="group" aria-label="编辑工具">
              <button type="button" title={preview ? (compact ? '继续编辑' : '收起预览') : '预览'} aria-pressed={preview}
                onClick={() => { setPreviewBody(body); setPreview(!preview); setShowEmoji(false); }}>{previewOnly ? <Pencil size={16} /> : <Eye size={16} />}</button>
              {!previewOnly && FORMATS.map(([title, Icon, prefix, suffix]) => (
                <button key={title} type="button" title={title} disabled={busy} onClick={() => insert(prefix, suffix)}><Icon size={16} /></button>
              ))}
              {!previewOnly && <button type="button" title="上传图片" disabled={busy} onClick={() => fileInput.current?.click()}><ImageIcon size={16} /></button>}
              {!previewOnly && <button ref={emojiButton} aria-expanded={showEmoji} type="button" title="表情" disabled={busy}
                onClick={() => setShowEmoji(!showEmoji)}><Smile size={16} /></button>}
            </div>
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = '';
            }} />
            <button type="button" className="gd-discard-draft" disabled={busy} onClick={discard}>舍弃</button>
            {canBoost && (
              <button type="submit" data-publish-mode="boost" className="gd-submit-reply-btn gd-submit-reply-btn--boost"
                disabled={busy} title="发布 Boost · Ctrl / ⌘ + Enter">
                <Rocket size={16} />{submitting === 'boost' ? '发布中…' : '发布 Boost'}
              </button>
            )}
            <button type="submit" data-publish-mode="gesture" className="gd-submit-reply-btn"
              disabled={busy || !body || invalid} title={canBoost ? '发布 Gesture' : '回复 · Ctrl / ⌘ + Enter'}>
              <IconReplyFilled size={16} />{submitting === 'gesture' ? '发布中…' : canBoost ? '发布 Gesture' : '回复'}
            </button>
          </div>
          {showEmoji && <GesturePopover anchor={emojiButton} label="插入表情" onClose={() => setShowEmoji(false)}>
            <div className="gd-emoji-grid">{EMOJI.map((em) => (
              <button key={em} type="button" onClick={() => { insert(em); setShowEmoji(false); }}>{em}</button>
            ))}</div>
          </GesturePopover>}
        </form>
      )}
    </section>
  );
}
