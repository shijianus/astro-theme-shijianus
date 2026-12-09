import { GesturePopover } from './GesturePopover';
import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Code,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  Quote,
  Smile,
} from 'lucide-react';
import { uploadCommentImage } from '../../../lib/comment-client';
import { renderGestureMarkdown } from '../../../lib/gesture-markdown';
import { boostLength, discussionPostType } from '../../../lib/gesture-text';
import type { GestureNode, GestureQuote } from '../../../lib/gesture-detail-client';
import { IconCloseBold, IconCommentFilled, IconSendFilled } from './GestureIcons';

const COMPACT_EMOJI_LIST = [
  '😀', '😄', '😅', '😊', '🤔', '🥳', '😎', '👍', '❤️',
  '🚀', '💡', '🔥', '✨', '🎉', '👏', '☕', '💻', '🌟',
];

interface GestureInlineReplyComposerProps {
  draftKey: string;
  boostLimit: number;
  replyTarget: GestureNode | null;
  quoteTarget: GestureQuote | null;
  onClearReplyTarget: () => void;
  onClearQuoteTarget: () => void;
  onSubmit: (payload: {
    message: string;
    replyToId: string | null;
    quoteId: string | null;
    quote: GestureQuote | null;
  }) => Promise<boolean>;
  onToast: (msg: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function GestureInlineReplyComposer({
  draftKey,
  boostLimit,
  replyTarget,
  quoteTarget,
  onClearReplyTarget,
  onClearQuoteTarget,
  onSubmit,
  onToast,
  textareaRef,
}: GestureInlineReplyComposerProps) {
  const [savedDraft] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(draftKey) || '{}'); } catch { return {}; }
  });
  const [message, setMessage] = useState(typeof savedDraft.message === 'string' ? savedDraft.message : '');
  const [images, setImages] = useState<string[]>(Array.isArray(savedDraft.images) ? savedDraft.images.filter((v: unknown) => typeof v === 'string') : []);
  const [uploading, setUploading] = useState(false);
  const [previewTab, setPreviewTab] = useState<'write' | 'preview'>('write');
  const [showEmoji, setShowEmoji] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const inFlight = useRef(false);
  const emojiButton = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const length = boostLength(message);
  const body = message.trim() + images.map((src) => `\n![图片](${src})`).join('');
  const kind = discussionPostType(body, boostLimit, Boolean(quoteTarget)) === 'boost' ? 'Boost' : 'SubGesture';

  useEffect(() => {
    try {
      if (message || images.length) sessionStorage.setItem(draftKey, JSON.stringify({ message, images, replyToId: replyTarget?.id, quote: quoteTarget }));
      else sessionStorage.removeItem(draftKey);
    } catch { /* Drafts remain in component state if storage is unavailable. */ }
  }, [draftKey, message, images, replyTarget, quoteTarget]);

  const insertMarkdown = (prefix: string, suffix = '') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const val = el.value;
    const selected = val.substring(start, end);
    const next = val.substring(0, start) + prefix + selected + suffix + val.substring(end);
    setMessage(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, end + prefix.length);
    }, 30);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const res = await uploadCommentImage(file);
      if (res.ok && res.url) {
        setImages((prev) => [...prev, res.url!]);
        onToast('🖼️ 图片上传成功');
      } else {
        onToast(res.error || '图片上传失败');
      }
    } catch (err: any) {
      onToast(err?.message || '上传失败');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlight.current || uploading) return;
    if (!body.trim()) {
      onToast('请输入发布内容');
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setSubmitError('');
    try {
      const ok = await onSubmit({
      message: body,
      replyToId: replyTarget?.id || null,
      quoteId: quoteTarget?.id || null,
      quote: quoteTarget || null,
    });
      if (ok) {
        setMessage('');
        setImages([]);
        setPreviewTab('write');
      } else setSubmitError('发布失败，内容已保留，请重试。');
    } catch { setSubmitError('网络异常，内容已保留，请重试。'); }
    finally { inFlight.current = false; setSubmitting(false); }
  };

  return (
    <section id="detail-reply-composer" className="gd-reply-composer">
      <div className="gd-reply-composer__head">
        <span className="gd-reply-composer__title">
          <IconCommentFilled size={15} />
          <span>发布到讨论</span>
        </span>

        <div className="gd-reply-composer__targets">
          {replyTarget && (
            <span className="gd-composer-chip">
              <span>发布到 @{replyTarget.authorName}</span>
              <button type="button" onClick={onClearReplyTarget} aria-label="清除发布对象">
                <IconCloseBold size={11} />
              </button>
            </span>
          )}
          {quoteTarget && (
            <span className="gd-composer-chip is-quote">
              <span>引用 @{quoteTarget.authorName}</span>
              <button type="button" onClick={onClearQuoteTarget} aria-label="取消引用">
                <IconCloseBold size={11} />
              </button>
            </span>
          )}
        </div>
      </div>

      <form onSubmit={handleFormSubmit}>
        <div className="gd-md-toolbar">
          <button type="button" title="粗体" onClick={() => insertMarkdown('**', '**')}>
            <Bold className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>
          <button type="button" title="斜体" onClick={() => insertMarkdown('*', '*')}>
            <Italic className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>
          <button type="button" title="代码块" onClick={() => insertMarkdown('\n```\n', '\n```\n')}>
            <Code className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>
          <button type="button" title="引用" onClick={() => insertMarkdown('\n> ', '\n')}>
            <Quote className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>
          <button type="button" title="列表" onClick={() => insertMarkdown('\n- ', '\n')}>
            <List className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>
          <button type="button" title="超链接" onClick={() => insertMarkdown('[说明](', ')')}>
            <LinkIcon className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>

          <span className="gd-toolbar-sep" />

          <button ref={emojiButton} aria-expanded={showEmoji} type="button" title="表情" onClick={() => setShowEmoji((p) => !p)}>
            <Smile className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>
          <button
            type="button"
            title={uploading ? '上传中...' : '上传图片'}
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImageIcon className="w-3.5 h-3.5" strokeWidth={2.25} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleImageUpload}
          />

          <div className="gd-composer-tabs">
            <button
              type="button"
              className={previewTab === 'write' ? 'is-active' : ''}
              onClick={() => setPreviewTab('write')}
            >
              编辑
            </button>
            <button
              type="button"
              className={previewTab === 'preview' ? 'is-active' : ''}
              onClick={() => setPreviewTab('preview')}
            >
              预览
            </button>
          </div>
        </div>

        {showEmoji && (
          <GesturePopover anchor={emojiButton} label="插入表情" onClose={() => setShowEmoji(false)}><div className="gd-emoji-grid">
            {COMPACT_EMOJI_LIST.map((em) => (
              <button
                key={em}
                type="button"
                className="gd-emoji-item"
                onClick={() => {
                  insertMarkdown(em);
                  setShowEmoji(false);
                }}
              >
                {em}
              </button>
            ))}
          </div></GesturePopover>
        )}

        {previewTab === 'write' ? (
          <textarea
            ref={textareaRef}
            aria-label="发布内容"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              replyTarget
                ? `发布到 @${replyTarget.authorName}…（支持 Markdown，可用 # / ## 排版）`
                : '写下你想发布的内容…（支持 Markdown，可用 # / ## 排版）'
            }
            className="gd-reply-textarea"
          />
        ) : (
          <div className="gd-reply-preview">
            {message.trim() ? (
              <div
                className="gd-markdown-body"
                dangerouslySetInnerHTML={{ __html: renderGestureMarkdown(message) }}
              />
            ) : (
              <span className="gd-preview-empty">暂无预览内容</span>
            )}
          </div>
        )}

        {images.length > 0 && (
          <div className="gd-attached-thumbs">
            {images.map((src, i) => (
              <div key={i} className="gd-thumb-item">
                <img src={src} alt="附件" />
                <button
                  type="button"
                  onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  <IconCloseBold size={10} />
                </button>
              </div>
            ))}
          </div>
        )}

        {submitError && <p className="gd-error-banner" role="alert">{submitError}</p>}
        <div className="gd-reply-composer__foot">
          <div className="gd-publish-meta">
            <span className="gd-publish-kind" role="status">{body.trim() ? kind : 'Boost / SubGesture'}</span>
            <span className="gd-char-count">{length} 字 · Boost 上限 {boostLimit} 字</span>
          </div>
          <button
            type="submit"
            disabled={submitting || uploading || !body.trim()}
            className="gd-submit-reply-btn"
          >
            <IconSendFilled size={13} />
            <span>{submitting ? '发布中…' : '发布'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
