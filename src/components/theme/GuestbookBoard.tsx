import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import {
  Rocket,
  MessageSquare,
  Sparkles,
  Flame,
  Clock,
  Search,
  Bold,
  Italic,
  Code,
  Quote,
  List,
  Link as LinkIcon,
  Smile,
  Image as ImageIcon,
  Send,
  Pencil,
  X,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Pin,
  CheckCircle2,
  Bookmark,
  Eye,
  Minus,
  Maximize2,
  Minimize2,
  GripVertical,
} from 'lucide-react';
import {
  fetchComments,
  createComment,
  readCommentIdentity,
  getCommentInitials,
  uploadCommentImage,
  type BlogComment,
  type CommentIdentity,
} from '../../lib/comment-client';
import { renderCommentMarkdown } from '../../lib/comment-markdown';
import { BOOST_LIMIT, MAX_BOOST_LIMIT, MIN_BOOST_LIMIT, PULSE_LABEL, isBoostLimit } from '../../lib/gesture-text';
import { resolveAuthorBadges } from '../../lib/gesture-client';
import { GestureDetailPage } from './gesture-detail/GestureDetailPage';
import { getOrCreateGestureSessionToken } from '../../lib/gesture-detail-client';

// Board topic channels / dimensions configuration
export const CHANNELS = [
  { id: 'all', label: '全部维度', icon: '🌟', desc: '全站所有主题留言与讨论' },
  { id: 'chat', label: '畅所欲言', icon: '💬', desc: '自由闲聊、日常问候与生活点滴' },
  { id: 'tech', label: '技术探讨', icon: '🛠️', desc: '前端工程、边缘计算、AI与架构心得' },
  { id: 'ideas', label: '灵感交流', icon: '💡', desc: '设计思考、新颖想法与作品探讨' },
  { id: 'life', label: '生活碎碎念', icon: '☕', desc: '阅读留痕、咖啡时光与随感随笔' },
  { id: 'feedback', label: '站点建议', icon: '📮', desc: '功能建议、体验反馈与缺陷报告' },
] as const;

export type ChannelId = (typeof CHANNELS)[number]['id'];

// Horizontal category tabs lined up in sequence after "维度" (Dimension)
export const HORIZONTAL_TABS = [
  { id: 'latest', label: '最新', icon: Clock },
  { id: 'recent', label: '近期', icon: Sparkles },
  { id: 'hot', label: '热门', icon: Flame },
  { id: 'featured', label: '精选', icon: Pin },
  { id: 'my', label: '我的贴文', icon: MessageSquare },
  { id: 'read', label: '已读', icon: Eye },
  { id: 'bookmarked', label: '书签', icon: Bookmark },
] as const;

export const NAV_CATEGORIES = HORIZONTAL_TABS;
export type NavCategoryId = (typeof HORIZONTAL_TABS)[number]['id'] | 'dimensions';

// Curated Emojis Palette
const EMOJI_GROUPS = [
  {
    name: '常用表情',
    emojis: ['😀', '😃', '😄', '😆', '😅', '😂', '🤣', '😊', '🥹', '😍', '🥰', '😋', '🤔', '🤫', '🤗', '🫡', '🥳', '😎'],
  },
  {
    name: '思想与手势',
    emojis: ['👍', '🙌', '👏', '🤝', '✌️', '🫰', '🤙', '💪', '🙏', '💡', '🔥', '🚀', '✨', '🎯', '💯', '⚡', '🎉', '🌟'],
  },
  {
    name: '生活与符号',
    emojis: ['☕', '🍵', '🌱', '🌿', '📖', '💻', '🎨', '🎵', '🕹️', '🛡️', '💬', '💭', '❤️', '🧡', '💛', '💚', '💙', '💜'],
  },
];

// Starter Boost viewpoint messages (ensuring top stream has diverse thoughts on first view)
const STARTER_BOOSTS: BlogComment[] = [
  // Track 1 (Index 0, 3, 6)
  {
    id: 'boost_starter_1',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'chat',
    authorId: 'reader_1',
    authorName: '星河漫游者',
    authorAvatar: '/media/shijianus/avatar.jpg',
    authorRole: 'reader',
    message: '🌟 尺素寸心，愿我们的独立思考在边缘节点恒久闪烁！',
    likesCount: 5,
    reactions: { summary: { '❤️': 3, '🚀': 2 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T01:00:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇨🇳',
    ipCountryName: '中国',
    ipLocation: '上海',
  },
  {
    id: 'boost_starter_4',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'ideas',
    authorId: 'reader_4',
    authorName: 'DesignCrafter',
    authorRole: 'reader',
    message: '🎨 设计中留白的克制感往往比繁复的修饰更打动人心。',
    likesCount: 6,
    reactions: { summary: { '💡': 4, '✨': 2 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T02:15:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇯🇵',
    ipCountryName: '日本',
    ipLocation: 'Tokyo',
  },
  {
    id: 'boost_starter_7',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'tech',
    authorId: 'reader_7',
    authorName: 'Rustacean',
    authorRole: 'reader',
    message: '🦀 边缘运行时轻量可靠，低延迟交互让全站讨论流畅如飞。',
    likesCount: 4,
    reactions: { summary: { '⚡': 4 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T03:00:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇩🇪',
    ipCountryName: '德国',
    ipLocation: 'Frankfurt',
  },

  // Track 2 (Index 1, 4, 7)
  {
    id: 'boost_starter_2',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'tech',
    authorId: 'reader_2',
    authorName: 'KernelHacker',
    authorRole: 'reader',
    message: '⚡ 边缘计算的毫秒级落盘体验非常丝滑，短句观点随手记录毫无负担！',
    likesCount: 4,
    reactions: { summary: { '🔥': 4 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T01:30:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇸🇬',
    ipCountryName: '新加坡',
    ipLocation: 'Singapore',
  },
  {
    id: 'boost_starter_5',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'feedback',
    authorId: 'reader_5',
    authorName: 'CodePilot',
    authorRole: 'reader',
    message: '💻 刚刚重构完分布式边缘函数，低延迟架构确实让人赏心悦目。',
    likesCount: 2,
    reactions: { summary: { '🎉': 2 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T02:40:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇺🇸',
    ipCountryName: '美国',
    ipLocation: 'California',
  },
  {
    id: 'boost_starter_8',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'life',
    authorId: 'reader_8',
    authorName: '青空与海',
    authorRole: 'reader',
    message: '🌊 无论身处何地，敲下几句此刻的想法，都是给世界的信号。',
    likesCount: 5,
    reactions: { summary: { '✨': 3, '❤️': 2 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T03:20:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇨🇦',
    ipCountryName: '加拿大',
    ipLocation: 'Vancouver',
  },

  // Track 3 (Index 2, 5, 8)
  {
    id: 'boost_starter_3',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'life',
    authorId: 'reader_3',
    authorName: '晨光微熹',
    authorRole: 'reader',
    message: '☕ 清晨喝一杯手冲曼特宁，阅读博主的工程规范，收获满满。',
    likesCount: 3,
    reactions: { summary: { '👍': 3 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T02:00:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇨🇳',
    ipCountryName: '中国',
    ipLocation: '浙江 · 杭州',
  },
  {
    id: 'boost_starter_6',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'chat',
    authorId: 'reader_6',
    authorName: '极客漫步',
    authorRole: 'reader',
    message: '📖 博客的排版与字体读起来非常舒适，期待更多深度好文！',
    likesCount: 7,
    reactions: { summary: { '💯': 4, '👍': 3 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T02:50:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇨🇳',
    ipCountryName: '中国',
    ipLocation: '北京',
  },
  {
    id: 'boost_starter_9',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'boost',
    tag: 'ideas',
    authorId: 'reader_9',
    authorName: 'PixelArtist',
    authorRole: 'reader',
    message: '🌱 保持好奇与专注，每一行代码都是与数字世界的真诚对话。',
    likesCount: 3,
    reactions: { summary: { '🎨': 3 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T03:40:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇦🇺',
    ipCountryName: '澳大利亚',
    ipLocation: 'Sydney',
  },
];

// Official Pinned Welcome Thread (Clean & Welcoming, zero lecturing)
export const OFFICIAL_PINNED_POSTS: BlogComment[] = [
  {
    id: 'pinned_welcome_official',
    postSlug: 'guestbook',
    parentId: null,
    postType: 'gesture',
    tag: 'chat',
    authorId: 'admin',
    authorName: 'shijianus',
    authorAvatar: '/media/shijianus/avatar.jpg',
    authorRole: 'admin',
    authorWebsite: 'https://blog.epocanvas.com',
    message: `### 🌟 欢迎来到读者留言与交流广场

欢迎在此留下你的足迹、想法与问候，探讨技术、交流灵感或随心闲聊。期待与你的每一次思想碰撞！✨`,
    likesCount: 16,
    reactions: {
      summary: { '👍': 8, '✨': 5, '❤️': 6 },
      users: {},
    },
    status: 'pinned',
    createdAt: '2026-08-03T08:15:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇨🇳',
    ipCountryName: '中国',
    ipLocation: '浙江 · 杭州',
  },
];

const OFFICIAL_PINNED_POST = OFFICIAL_PINNED_POSTS[0];

// Starter replies for pinned post to demonstrate the floor slider immediately
const STARTER_PINNED_REPLIES: BlogComment[] = [
  {
    id: 'reply_floor_2_official',
    postSlug: 'guestbook',
    parentId: 'pinned_welcome_official',
    postType: 'gesture',
    tag: 'tech',
    authorId: 'reader_alice',
    authorName: 'Alice',
    authorRole: 'reader',
    message: '刚刚把旧博客的 Markdown 笔记迁移过来，静下心写长文时还是纯文字流最耐看，代码片段和公式排版也很利落。',
    likesCount: 3,
    reactions: { summary: { '👍': 3 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T00:15:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇨🇳',
    ipCountryName: '中国',
    ipLocation: '北京',
  },
  {
    id: 'reply_floor_3_official',
    postSlug: 'guestbook',
    parentId: 'pinned_welcome_official',
    postType: 'gesture',
    tag: 'tech',
    authorId: 'reader_bob',
    authorName: 'Bob_Dev',
    authorRole: 'reader',
    message: '补充一个 wrangler 本地开发小技巧：把 .dev.vars 放在根目录后，本地模拟 D1 和加密环境变量都能直接跑通。',
    likesCount: 4,
    reactions: { summary: { '🚀': 2, '❤️': 2 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T00:45:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇺🇸',
    ipCountryName: '美国',
    ipLocation: 'San Jose',
  },
  {
    id: 'reply_floor_4_official',
    postSlug: 'guestbook',
    parentId: 'pinned_welcome_official',
    postType: 'gesture',
    tag: 'tech',
    authorId: 'reader_carol',
    authorName: 'Carol_UI',
    authorRole: 'reader',
    message: '同感，尤其是把草稿先在本地沙盒跑一遍构建检查，能提前拦住不少静态导出路径问题。',
    likesCount: 2,
    reactions: { summary: { '💡': 2 }, users: {} },
    status: 'published',
    createdAt: '2026-10-31T01:10:00.000Z',
    showLocation: true,
    ipCountryFlag: '🇨🇳',
    ipCountryName: '中国',
    ipLocation: '广东 · 深圳',
  },
];

export function GuestbookBoard() {
  // Navigation & View state
  const [activeView, setActiveView] = useState<'list' | 'detail'>('list');
  const [activeGestureId, setActiveGestureId] = useState<string | null>(null);
  // The Board stays mounted: filters, search, ordering and composer UI retain state.
  const listReadingContext = useRef<{ y: number; id: string; key: string; step: number } | null>(null);

  useLayoutEffect(() => {
    if (activeView !== 'list' || !listReadingContext.current) return;
    let frame = 0;
    const restore = () => {
      const saved = listReadingContext.current!;
      document.getElementById(`gb-topic-${saved.id}`)?.focus({ preventScroll: true });
      window.scrollTo({ top: saved.y, behavior: 'instant' });
    };
    restore();
    frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [activeView]);
  const [categoryFilter, setCategoryFilter] = useState<NavCategoryId>('latest');
  const [selectedDimension, setSelectedDimension] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showDimensionDropdown, setShowDimensionDropdown] = useState(false);
  const dimensionDropdownRef = useRef<HTMLDivElement>(null);

  // Local storage lists for read & bookmarked posts
  const [readPostIds, setReadPostIds] = useState<string[]>([]);
  const [storedBookmarkIds, setStoredBookmarkIds] = useState<string[]>([]);
  useEffect(() => {
    function loadIds(key: string): string[] {
      try {
        const saved = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [];
      } catch {
        return [];
      }
    }
    setReadPostIds(loadIds('shijianus_guestbook_reads'));
    setStoredBookmarkIds(loadIds('shijianus_guestbook_bookmarks'));
  }, []);

  // DB comments
  const [dbComments, setDbComments] = useState<BlogComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; isError: boolean } | null>(null);
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [identity, setIdentity] = useState<CommentIdentity | null>(null);

  // Top Boost Stream State
  const [isBoostMarqueePaused, setIsBoostMarqueePaused] = useState(false);

  // Floating Non-blocking Composer Dock State
  const [showComposer, setShowComposer] = useState(false);
  const [isComposerMinimized, setIsComposerMinimized] = useState(false);
  const [isComposerMaximized, setIsComposerMaximized] = useState(false);
  const [composerPos, setComposerPos] = useState<{ x: number; y: number } | null>(null);
  const [showComposerChannelDropdown, setShowComposerChannelDropdown] = useState(false);

  const composerRef = useRef<HTMLDivElement>(null);
  const composerChannelDropdownRef = useRef<HTMLDivElement>(null);
  const isDraggingComposerRef = useRef(false);
  const dragStartOffsetRef = useRef({ x: 0, y: 0 });

  // Unified Draft inputs for Composer (Intelligently detects Boost vs Gesture)
  const [composerTitle, setComposerTitle] = useState('');
  const [composerBoostLimit, setComposerBoostLimit] = useState(String(BOOST_LIMIT));
  const [composerText, setComposerText] = useState('');
  const [composerDimension, setComposerDimension] = useState<string>('all');
  const [composerTagsList, setComposerTagsList] = useState<string[]>([]);
  const [composerTagInput, setComposerTagInput] = useState('');
  const [composerImages, setComposerImages] = useState<string[]>([]);
  const [composerUploading, setComposerUploading] = useState(false);
  const [composerPreviewTab, setComposerPreviewTab] = useState<'write' | 'preview'>('write');
  const [composerShowEmoji, setComposerShowEmoji] = useState(false);
  const [composerSubmitting, setComposerSubmitting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  // Multi-tag helper methods (max 5 tags, max 20 chars per tag)
  const handleAddTag = (raw: string) => {
    const cleaned = raw.trim().replace(/^#+/, '').trim().slice(0, 20);
    if (!cleaned) return;
    if (composerTagsList.length >= 5) return;
    if (composerTagsList.includes(cleaned)) {
      setComposerTagInput('');
      return;
    }
    setComposerTagsList((prev) => [...prev, cleaned]);
    setComposerTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setComposerTagsList((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === ' ') {
      e.preventDefault();
      handleAddTag(composerTagInput);
    } else if (e.key === 'Backspace' && !composerTagInput && composerTagsList.length > 0) {
      setComposerTagsList((prev) => prev.slice(0, -1));
    }
  };

  // Dedicated Drag Handler for Composer (Only drag button moves the window)
  const handleComposerDragStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const composerEl = composerRef.current;
    if (!composerEl) return;

    const rect = composerEl.getBoundingClientRect();
    dragStartOffsetRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
    isDraggingComposerRef.current = true;

    const handlePointerMove = (moveEvt: PointerEvent) => {
      if (!isDraggingComposerRef.current) return;
      const width = rect.width;
      const height = rect.height;

      let newX = moveEvt.clientX - dragStartOffsetRef.current.x;
      let newY = moveEvt.clientY - dragStartOffsetRef.current.y;

      // Keep within screen viewport
      const minX = 10;
      const maxX = Math.max(10, window.innerWidth - width - 10);
      const minY = 10;
      const maxY = Math.max(10, window.innerHeight - height - 10);

      newX = Math.max(minX, Math.min(maxX, newX));
      newY = Math.max(minY, Math.min(maxY, newY));

      setComposerPos({ x: newX, y: newY });
    };

    const handlePointerUp = () => {
      isDraggingComposerRef.current = false;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  // Clamp composer position on window resize
  useEffect(() => {
    const handleResize = () => {
      setComposerPos((prev) => {
        if (!prev) return null;
        const maxX = Math.max(10, window.innerWidth - 690);
        const maxY = Math.max(10, window.innerHeight - 500);
        return {
          x: Math.min(prev.x, maxX),
          y: Math.min(prev.y, maxY),
        };
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const gestureTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (message: string, isError = false) => setToast({ message, isError });

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dimensionDropdownRef.current &&
        !dimensionDropdownRef.current.contains(target)
      ) {
        setShowDimensionDropdown(false);
      }
      if (
        composerChannelDropdownRef.current &&
        !composerChannelDropdownRef.current.contains(target)
      ) {
        setShowComposerChannelDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Load identity & fetch comments
  useEffect(() => {
    let requestVersion = 0;

    async function loadData(nextIdentity: CommentIdentity | null) {
      const version = ++requestVersion;
      setIdentity(nextIdentity);
      try {
        setLoading(true);
        const token = nextIdentity?.token || getOrCreateGestureSessionToken();
        const res = await fetchComments('guestbook', 'new', token ? { token } : undefined);
        if (version !== requestVersion) return;
        setDbComments(Array.isArray(res) ? res : []);
      } catch (err) {
        if (version === requestVersion) console.error('Failed to load guestbook comments:', err);
      } finally {
        if (version === requestVersion) setLoading(false);
      }
    }

    void loadData(readCommentIdentity());
    const handleAccountChange = (event: Event) => {
      const detail = (event as CustomEvent<CommentIdentity | null>).detail;
      void loadData(detail ?? readCommentIdentity());
    };
    window.addEventListener('shijianus:comment-account-change', handleAccountChange);
    return () => {
      requestVersion += 1;
      window.removeEventListener('shijianus:comment-account-change', handleAccountChange);
    };
  }, []);

  // Sync with URL hash for direct links (e.g., #gesture-<id> or #gesture-<id>-floor-<n>)
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#gesture-')) {
        const raw = hash.replace('#gesture-', '');
        const targetId = raw.replace(/-floor-\d+(?:~[\w-]+)?$/, '');
        const saved = listReadingContext.current;
        if (saved) {
          const entry = history.state?.gestureReading;
          saved.step = entry?.key === saved.key ? entry.step : saved.step + 1;
          history.replaceState({ ...history.state, gestureReading: { key: saved.key, step: saved.step } }, '');
        }
        setActiveGestureId(targetId);
        setActiveView('detail');
        markAsRead(targetId);
      } else if (!hash) {
        setActiveView('list');
        setActiveGestureId(null);
      }
    };

    handleHashChange();
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Update read posts
  const markAsRead = useCallback((id: string) => {
    setReadPostIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [id, ...prev];
      try {
        localStorage.setItem('shijianus_guestbook_reads', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // Toast timer
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Merge starter Boosts with DB Boosts
  const allBoostComments = useMemo(() => {
    const fromDb = dbComments.filter((c) => c.postType === 'boost');
    const existingIds = new Set(fromDb.map((c) => c.id));
    const starters = STARTER_BOOSTS.filter((c) => !existingIds.has(c.id));
    return [...fromDb, ...starters];
  }, [dbComments]);

  // 3 Tracks partitioning for Boost stream (Each Boost comment appears strictly ONCE)
  const { boostRow1, boostRow2, boostRow3 } = useMemo(() => {
    const row1: BlogComment[] = [];
    const row2: BlogComment[] = [];
    const row3: BlogComment[] = [];

    allBoostComments.forEach((b, idx) => {
      if (idx % 3 === 0) row1.push(b);
      else if (idx % 3 === 1) row2.push(b);
      else row3.push(b);
    });

    return { boostRow1: row1, boostRow2: row2, boostRow3: row3 };
  }, [allBoostComments]);

  // Animation speed directly proportional to information density:
  // More items -> faster scroll (shorter duration); Fewer items -> slower scroll (longer duration)
  const boostAnimDuration = useMemo(() => {
    const count = allBoostComments.length;
    const dur = Math.max(18, Math.min(58, Math.round(58 - count * 1.5)));
    return `${dur}s`;
  }, [allBoostComments.length]);

  // Merge starter pinned posts (all 4 official topics) & starter replies with DB comments
  const allGestureCommentsWithPinned = useMemo(() => {
    const existingIds = new Set(dbComments.map((c) => c.id));
    const missingPinned = OFFICIAL_PINNED_POSTS.filter((p) => !existingIds.has(p.id));
    let list = [...missingPinned, ...dbComments];

    // Ensure starter replies exist if pinned post has no replies
    const hasStarterReplies = list.some((c) => c.parentId === OFFICIAL_PINNED_POSTS[0].id);
    if (!hasStarterReplies) {
      list = [...list, ...STARTER_PINNED_REPLIES];
    }
    return list;
  }, [dbComments]);

  // The server can identify visitors and site owners even when their author IDs differ.
  const ownGestureIds = useMemo(() => {
    const ids = new Set<string>();
    for (const comment of allGestureCommentsWithPinned) {
      const isOwn = comment.isOwn ?? (
        (identity?.id && identity.id === comment.authorId) ||
        (identity?.role === 'admin' && comment.authorId === 'admin')
      );
      if (isOwn) ids.add(comment.id);
    }
    return ids;
  }, [allGestureCommentsWithPinned, identity]);

  // Hide old self-bookmarks without removing another account's bookmarks on this device.
  const bookmarkedPostIds = useMemo(
    () => storedBookmarkIds.filter((id) => !ownGestureIds.has(id)),
    [storedBookmarkIds, ownGestureIds],
  );

  const toggleBookmark = (id: string, isOwn = false) => {
    if (!id || isOwn || ownGestureIds.has(id)) return;
    const isBookmarked = storedBookmarkIds.includes(id);
    const next = isBookmarked ? storedBookmarkIds.filter((item) => item !== id) : [id, ...storedBookmarkIds];
    try {
      localStorage.setItem('shijianus_guestbook_bookmarks', JSON.stringify(next));
    } catch {
      showToast('书签保存失败，请检查浏览器存储设置', true);
      return;
    }
    setStoredBookmarkIds(next);
    showToast(isBookmarked ? '已移出书签' : '已加入书签');
  };

  // Intelligent Dynamic Type Detection for Floating Composer:
  // - < 8 chars: definitely Boost
  // - <= 30 chars with no title, no custom tag, no image, no specific dimension: Boost
  // - otherwise: Gesture
  const trimmedComposerText = composerText.trim();
  const hasComposerTitle = composerTitle.trim().length > 0;
  const hasComposerTags = composerTagsList.length > 0 || composerTagInput.trim().length > 0;
  const hasComposerImages = composerImages.length > 0;
  const hasComposerSpecificDim = composerDimension !== 'all' && composerDimension !== '';

  // Dynamic Intelligent Detection for Composer Type (Boost vs Gesture)
  // Rule:
  // - If user provides title, custom tags, attached images, or specific channel/dimension -> Gesture
  // - Otherwise, if content length <= 30 chars (including default empty or < 8 chars) -> Boost
  // - All other cases (e.g. text > 30 chars) -> Gesture
  const determinedType: 'boost' | 'gesture' = useMemo(() => {
    if (hasComposerTitle || hasComposerTags || hasComposerImages || hasComposerSpecificDim) {
      return 'gesture';
    }
    const len = trimmedComposerText.length;
    if (len <= 30) {
      return 'boost';
    }
    return 'gesture';
  }, [trimmedComposerText, hasComposerTitle, hasComposerTags, hasComposerImages, hasComposerSpecificDim]);

  const currentComposerDimObj =
    CHANNELS.find((c) => c.id === composerDimension) ||
    (composerDimension === 'all'
      ? { id: 'all', label: '综合分区', icon: '🌟', desc: '随心分享，轻量短句或全站综合交流' }
      : CHANNELS[0]);

  // Result only: clean character count
  const composerWordResult = useMemo(() => {
    const len = trimmedComposerText.length;
    return len > 0 ? `${len} 字` : '';
  }, [trimmedComposerText]);

  const isWordCountWarning = false;
  const isWordCountNeedMore = false;

  // Organize Gestures into Top-Level Posts vs Replies
  const { topLevelGestures, repliesByParent } = useMemo(() => {
    const top: BlogComment[] = [];
    const rep: Record<string, BlogComment[]> = {};

    for (const c of allGestureCommentsWithPinned) {
      // Exclude Boost from Gesture feed
      if (c.postType === 'boost') continue;

      if (c.parentId) {
        if (!rep[c.parentId]) rep[c.parentId] = [];
        rep[c.parentId].push(c);
      } else {
        top.push(c);
      }
    }

    return { topLevelGestures: top, repliesByParent: rep };
  }, [allGestureCommentsWithPinned]);

  // Filtered Gestures according to the 8 horizontal categories
  const filteredGestures = useMemo(() => {
    let list = [...topLevelGestures];

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (c) =>
          c.message.toLowerCase().includes(q) ||
          (c.authorName && c.authorName.toLowerCase().includes(q)) ||
          (c.tag && c.tag.toLowerCase().includes(q))
      );
    }

    // Dimension / Tag filter (when active or selected)
    if (selectedDimension !== 'all') {
      list = list.filter((c) => (c.tag || 'tech') === selectedDimension);
    }

    // Apply the 8 categories
    switch (categoryFilter) {
      case 'latest':
        // Pinned on top, then newest
        list.sort((a, b) => {
          if (a.status === 'pinned' && b.status !== 'pinned') return -1;
          if (b.status === 'pinned' && a.status !== 'pinned') return 1;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
        break;

      case 'recent':
        // Active recently (within 7 days)
        const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        list = list.filter(
          (c) => new Date(c.createdAt).getTime() >= sevenDaysAgo || c.status === 'pinned'
        );
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;

      case 'dimensions':
        // Kept filtered by dimension, default order
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;

      case 'hot':
        // Hot: sort by replies count * 3 + likes
        list.sort((a, b) => {
          const scoreA = (repliesByParent[a.id]?.length || 0) * 3 + (a.likesCount || 0);
          const scoreB = (repliesByParent[b.id]?.length || 0) * 3 + (b.likesCount || 0);
          return scoreB - scoreA;
        });
        break;

      case 'featured':
        // Featured: pinned or high likes
        list = list.filter((c) => c.status === 'pinned' || (c.likesCount || 0) >= 3);
        list.sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0));
        break;

      case 'my':
        list = list.filter((c) => ownGestureIds.has(c.id));
        break;

      case 'read':
        // Read posts
        list = list.filter((c) => readPostIds.includes(c.id));
        break;

      case 'bookmarked':
        // Include the thread when any Gesture floor in it is bookmarked.
        list = list.filter((gesture) =>
          bookmarkedPostIds.includes(gesture.id) ||
          (repliesByParent[gesture.id] || []).some((reply) => bookmarkedPostIds.includes(reply.id)),
        );
        break;
    }

    return list;
  }, [
    topLevelGestures,
    categoryFilter,
    selectedDimension,
    searchQuery,
    repliesByParent,
    ownGestureIds,
    readPostIds,
    bookmarkedPostIds,
  ]);

  // Active Gesture Display Cap (At most 20 items per view, older items remain in DB and searchable)
  const displayedGestures = useMemo(() => {
    return filteredGestures.slice(0, 20);
  }, [filteredGestures]);

  // Current Active Gesture in detail view
  const currentGesture = useMemo(() => {
    if (!activeGestureId) return null;
    return allGestureCommentsWithPinned.find((c) => c.id === activeGestureId) || null;
  }, [activeGestureId, allGestureCommentsWithPinned]);

  // Current Active Gesture's replies
  const currentReplies = useMemo(() => {
    if (!activeGestureId) return [];
    const rep = repliesByParent[activeGestureId] || [];
    return [...rep].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [activeGestureId, repliesByParent]);

  // Enter Gesture Detail View
  const openGestureDetail = (item: BlogComment) => {
    listReadingContext.current = { y: window.scrollY, id: item.id, key: `${Date.now()}-${item.id}`, step: 0 };
    setActiveGestureId(item.id);
    setActiveView('detail');
    markAsRead(item.id);
    window.location.hash = `#gesture-${item.id}`;
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // Exit Gesture Detail View
  const closeGestureDetail = () => {
    const saved = listReadingContext.current;
    if (saved?.step) {
      history.go(-saved.step);
      return;
    }
    // Direct deep links have no prior list entry in this chat's history.
    history.replaceState(history.state, '', location.pathname + location.search);
    setActiveView('list');
    setActiveGestureId(null);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // Open Floating Dock Composer
  const openFloatingComposer = useCallback(() => {
    setShowComposer(true);
    setIsComposerMinimized(false);
    setComposerError(null);
  }, []);

  // ----------------------------------------------------
  // SUBMISSION HANDLERS
  // ----------------------------------------------------

  // 1. Submit from Floating Composer (Intelligently handles Boost or Gesture)
  const handleComposerSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = composerText.trim();
    if (!text) {
      setComposerError('请输入内容');
      return;
    }

    try {
      setComposerSubmitting(true);
      setComposerError(null);

      if (determinedType === 'boost') {
        if (text.length > 30) {
          setComposerError('短句不能超过 30 字');
          setComposerSubmitting(false);
          return;
        }

        const res = await createComment({
          slug: 'guestbook',
          message: text,
          postType: 'boost',
          tag: composerDimension !== 'all' ? composerDimension : 'chat',
          author: identity || undefined,
        });

        if (res.ok && res.comment) {
          setDbComments((prev) => [res.comment!, ...prev]);
          setComposerText('');
          setShowComposer(false);
          showToast('✨ 发布成功！');
        } else {
          setComposerError(res.error || '发布失败，请稍后重试');
        }
      } else {
        // Gesture Mode
        const boostLimit = Number(composerBoostLimit);
        if (!isBoostLimit(boostLimit)) {
          setComposerError('Boost 字数上限须为 8–32 的整数');
          return;
        }
        if (text.length < 8 && !composerTitle.trim()) {
          setComposerError('至少需要 8 字');
          setComposerSubmitting(false);
          return;
        }

        let finalMessage = text;
        if (composerTitle.trim()) {
          finalMessage = `### ${composerTitle.trim()}\n\n${finalMessage}`;
        }
        const allTags = [...composerTagsList];
        const pending = composerTagInput.trim().replace(/^#+/, '').trim().slice(0, 20);
        if (pending && !allTags.includes(pending) && allTags.length < 5) {
          allTags.push(pending);
        }
        if (allTags.length > 0) {
          const formattedTags = allTags
            .map((t) => (t.startsWith('#') ? t : `#${t}`))
            .join(' ');
          finalMessage = `${finalMessage}\n\n${formattedTags}`;
        }
        if (composerImages.length > 0) {
          const imgMd = composerImages.map((src) => `\n![image](${src})`).join('');
          finalMessage += imgMd;
        }

        const res = await createComment({
          slug: 'guestbook',
          message: finalMessage,
          postType: 'gesture',
          boostLimit,
          tag: composerDimension !== 'all' ? composerDimension : 'tech',
          sessionToken: identity?.token || getOrCreateGestureSessionToken(),
          author: identity || undefined,
        });

        if (res.ok && res.comment) {
          setDbComments((prev) => [res.comment!, ...prev]);
          setShowComposer(false);
          setComposerTitle('');
          setComposerBoostLimit(String(BOOST_LIMIT));
          setComposerText('');
          setComposerTagsList([]);
          setComposerTagInput('');
          setComposerImages([]);
          showToast('✨ 发布成功！');
          openGestureDetail(res.comment);
        } else {
          setComposerError(res.error || '发布失败，请检查网络');
        }
      }
    } catch (err: any) {
      setComposerError(err.message || '网络连接异常');
    } finally {
      setComposerSubmitting(false);
    }
  };

  // Markdown tool handler
  const insertMarkdownHelper = (
    ref: React.RefObject<HTMLTextAreaElement | null>,
    setter: React.Dispatch<React.SetStateAction<string>>,
    prefix: string,
    suffix: string = ''
  ) => {
    const textarea = ref.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    const selected = val.substring(start, end);
    const replacement = `${prefix}${selected}${suffix}`;
    setter(val.substring(0, start) + replacement + val.substring(end));
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, end + prefix.length);
    }, 50);
  };

  // Image Upload helper
  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setUploading: (b: boolean) => void,
    setImages: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploading(true);
      const res = await uploadCommentImage(file);
      if (res.ok && res.url) {
        setImages((prev) => [...prev, res.url!]);
        showToast('🖼️ 图片上传成功！');
      } else {
        showToast(res.error || '图片上传失败');
      }
    } catch (err: any) {
      showToast(err.message || '上传异常');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const formatTime = (isoString?: string) => {
    if (!isoString) return '刚刚';
    try {
      const date = new Date(isoString);
      const diff = Date.now() - date.getTime();
      const minutes = Math.floor(diff / 60000);
      if (minutes < 1) return '刚刚';
      if (minutes < 60) return `${minutes}分钟前`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours}小时前`;
      const days = Math.floor(hours / 24);
      if (days < 30) return `${days}天前`;
      return date.toLocaleDateString();
    } catch {
      return '刚刚';
    }
  };

  const currentDimensionObj = CHANNELS.find((c) => c.id === selectedDimension) || CHANNELS[0];

  return (
    <div className="guestbook-board-container">
      {/* Toast Notification */}
      {toast && (
        <div className="gb-toast" role="status">
          {toast.isError ? <AlertCircle className="w-4 h-4 text-rose-400" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Lightbox Zoom */}
      {zoomedImage && (
        <div className="gb-lightbox" onClick={() => setZoomedImage(null)}>
          <button type="button" className="gb-lightbox__close" aria-label="关闭图片预览" onClick={() => setZoomedImage(null)}>
            <X className="w-5 h-5" />
          </button>
          <img src={zoomedImage} alt="Zoomed view" className="gb-lightbox__img" />
        </div>
      )}

      {/* ========================================================
          1. 楼上：BOOST 实时观点流 & 横排分类导航 (仅在列表广场态渲染，详情沉浸态彻底移除)
          ======================================================== */}
      {activeView === 'list' && (
        <>
      <section className="gb-boost-wall-card" aria-label="Boost 实时观点流">
        {/* Boost Header */}
        <div className="gb-boost-wall-head">
          <div className="gb-boost-head-left">
            <span className="gb-boost-badge">
              <span className="gb-pulse-dot"></span>
              <Rocket className="w-3.5 h-3.5 mr-1" /> Boost
            </span>
            <span className="gb-boost-status-count">
              {allBoostComments.length}
            </span>
          </div>
        </div>

        {/* 3 Tracks Stream (Smooth Horizontal Floating Viewpoints, Speed Adaptive) */}
        <div
          className={`gb-boost-marquee-container is-three-rows ${isBoostMarqueePaused ? 'is-paused' : ''}`}
          onMouseEnter={() => setIsBoostMarqueePaused(true)}
          onMouseLeave={() => setIsBoostMarqueePaused(false)}
        >
          {/* Track 1: Normal Direction */}
          <div
            className="gb-boost-track gb-track-1"
            style={{ animationDuration: boostAnimDuration }}
          >
            {boostRow1.map((b) => (
              <div key={`track1-${b.id}`} className="gb-boost-pill-card">
                <div className="gb-boost-pill__avatar">
                  {b.authorAvatar ? (
                    <img src={b.authorAvatar} alt={b.authorName} />
                  ) : (
                    <span>{getCommentInitials(b.authorName)}</span>
                  )}
                </div>
                <div className="gb-boost-pill__body">
                  <div className="gb-boost-pill__meta">
                    <span className="gb-boost-pill__name">{b.authorName || '访客'}</span>
                    {b.ipCountryFlag && (
                      <span className="gb-boost-pill__flag" title={b.ipCountryName}>
                        {b.ipCountryFlag}
                      </span>
                    )}
                    <span className="gb-boost-pill__time">{formatTime(b.createdAt)}</span>
                  </div>
                  <div className="gb-boost-pill__text">{b.message}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Track 2: Reverse Direction */}
          <div
            className="gb-boost-track gb-track-2 is-reverse"
            style={{ animationDuration: boostAnimDuration }}
          >
            {boostRow2.map((b) => (
              <div key={`track2-${b.id}`} className="gb-boost-pill-card is-reverse">
                <div className="gb-boost-pill__avatar is-purple">
                  {b.authorAvatar ? (
                    <img src={b.authorAvatar} alt={b.authorName} />
                  ) : (
                    <span>{getCommentInitials(b.authorName)}</span>
                  )}
                </div>
                <div className="gb-boost-pill__body">
                  <div className="gb-boost-pill__meta">
                    <span className="gb-boost-pill__name">{b.authorName || '访客'}</span>
                    {b.ipCountryFlag && (
                      <span className="gb-boost-pill__flag" title={b.ipCountryName}>
                        {b.ipCountryFlag}
                      </span>
                    )}
                    <span className="gb-boost-pill__time">{formatTime(b.createdAt)}</span>
                  </div>
                  <div className="gb-boost-pill__text">{b.message}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Track 3: Normal Direction (Teal Accent) */}
          <div
            className="gb-boost-track gb-track-3 is-track-3"
            style={{ animationDuration: boostAnimDuration }}
          >
            {boostRow3.map((b) => (
              <div key={`track3-${b.id}`} className="gb-boost-pill-card is-teal">
                <div className="gb-boost-pill__avatar is-emerald">
                  {b.authorAvatar ? (
                    <img src={b.authorAvatar} alt={b.authorName} />
                  ) : (
                    <span>{getCommentInitials(b.authorName)}</span>
                  )}
                </div>
                <div className="gb-boost-pill__body">
                  <div className="gb-boost-pill__meta">
                    <span className="gb-boost-pill__name">{b.authorName || '访客'}</span>
                    {b.ipCountryFlag && (
                      <span className="gb-boost-pill__flag" title={b.ipCountryName}>
                        {b.ipCountryFlag}
                      </span>
                    )}
                    <span className="gb-boost-pill__time">{formatTime(b.createdAt)}</span>
                  </div>
                  <div className="gb-boost-pill__text">{b.message}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ========================================================
          2. 横排分类与维度导航条 (NAV BAR)
          - 顺序："维度" 放在第一个（下拉菜单，最多 4 项滚动展示）
          - 其后排开横向分类 Tabs："最新" "近期" "热门" "精选" "我的贴文" "已读" "书签"
          - 右侧保留统一发布入口：发布 Gesture
          ======================================================== */}
      <nav className="gb-nav-bar" aria-label="Gesture 讨论分类与维度">
        <div className="gb-nav-bar__categories">
          {/* 1. 维度下拉选择器 (Dimension Dropdown) - 位于首位 */}
          <div className="gb-dropdown-wrapper gb-dim-dropdown-wrapper" ref={dimensionDropdownRef}>
            <button
              type="button"
              className={`gb-dim-dropdown-btn ${selectedDimension !== 'all' ? 'is-filtered' : ''}`}
              onClick={() => setShowDimensionDropdown((prev) => !prev)}
              aria-haspopup="listbox"
              aria-expanded={showDimensionDropdown}
            >
              <span className="gb-dim-prefix">维度:</span>
              <span className="mr-1 text-sm flex-shrink-0">{currentDimensionObj?.icon || '🌟'}</span>
              <span className="gb-dim-value">{selectedDimension === 'all' ? '全部维度' : currentDimensionObj?.label}</span>
              <ChevronDown className={`w-3.5 h-3.5 ml-1 text-slate-400 transition-transform ${showDimensionDropdown ? 'rotate-180' : ''}`} />
            </button>

            {showDimensionDropdown && (
              <div className="gb-scrollable-dropdown is-four-items-max" role="listbox">
                {CHANNELS.map((ch) => {
                  const isSelected = selectedDimension === ch.id;

                  return (
                    <button
                      key={ch.id}
                      type="button"
                      className={`gb-scrollable-dropdown__item ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => {
                        setSelectedDimension(ch.id);
                        setShowDimensionDropdown(false);
                      }}
                      role="option"
                      aria-selected={isSelected}
                    >
                      <span className="mr-2 text-base flex-shrink-0">{ch.icon}</span>
                      <span className="gb-dropdown-item__label">{ch.label}</span>
                      {isSelected && <span className="gb-dropdown-item__check">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. 横向排开的各分类标签项 (最新, 近期, 热门, 精选, 我的贴文, 已读, 书签) */}
          {HORIZONTAL_TABS.map((cat) => {
            const Icon = cat.icon;
            const isActive = categoryFilter === cat.id;
            const count =
              cat.id === 'bookmarked'
                ? bookmarkedPostIds.length
                : cat.id === 'read'
                ? readPostIds.length
                : 0;

            return (
              <button
                key={cat.id}
                type="button"
                data-cat-id={cat.id}
                className={`gb-cat-tab-btn ${isActive ? 'is-active' : ''}`}
                aria-pressed={isActive}
                onClick={() => setCategoryFilter(cat.id)}
              >
                <Icon className="w-3.5 h-3.5 mr-1.5 flex-shrink-0" />
                <span>{cat.label}</span>
                {count > 0 && <span className="gb-cat-badge">{count}</span>}
              </button>
            );
          })}
        </div>

        {/* Right Tools: Search & New Gesture Button */}
        <div className="gb-nav-bar__tools">
          <div className="gb-nav-search">
            <Search className="w-3.5 h-3.5 gb-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索 Gesture…"
              className="gb-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                className="gb-search-clear"
                aria-label="清除 Gesture 搜索"
                onClick={() => setSearchQuery('')}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            className="gb-new-gesture-btn"
            onClick={openFloatingComposer}
          >
            <Pencil className="w-4 h-4 mr-1.5" />
            <span>发布 Gesture</span>
          </button>
        </div>
      </nav>

      {/* Dimension Pills Quick Strip (When Dimensions is selected) */}
      {selectedDimension !== 'all' && (
        <div className="gb-active-dimension-strip">
          <span className="gb-active-dim-label">当前维度筛选：</span>
          <span className="gb-active-dim-pill">
            {CHANNELS.find((c) => c.id === selectedDimension)?.icon}{' '}
            {CHANNELS.find((c) => c.id === selectedDimension)?.label}
          </span>
          <button
            type="button"
            className="gb-active-dim-reset"
            onClick={() => setSelectedDimension('all')}
          >
            清除维度筛选 <X className="w-3 h-3 ml-0.5 inline" />
          </button>
        </div>
      )}
        </>
      )}

      {/* ========================================================
          3. 楼下：GESTURE 广场列表 / 详情双视图 (GESTURE STREAM)
          ======================================================== */}
      {activeView === 'list' ? (
        /* LIST VIEW (GESTURE 列表广场) */
        <main className="gb-gesture-list-view">
          {loading ? (
            <div className="gb-loading-state">
              <div className="gb-spinner"></div>
              <span>正在连接边缘节点并加载 Gesture 讨论广场...</span>
            </div>
          ) : filteredGestures.length === 0 ? (
            <div className="gb-empty-state">
              <div className="gb-empty-icon">🌱</div>
              <h3 className="gb-empty-title">
                {searchQuery ? '未找到匹配的 Gesture' : '暂无 Gesture'}
              </h3>
              <p className="gb-empty-desc">
                {searchQuery
                  ? '可以尝试更换关键词或清除筛选条件'
                  : '留下你的足迹吧！写下你的见解，开启交流。'}
              </p>
              <button
                type="button"
                className="gb-new-gesture-btn"
                onClick={openFloatingComposer}
              >
                <Pencil className="w-4 h-4 mr-1.5" /> 发起第一条 Gesture
              </button>
            </div>
          ) : (
            <div className="gb-gesture-table">
              {displayedGestures.map((item) => {
                const isPinned = item.status === 'pinned';
                const isBookmarked = bookmarkedPostIds.includes(item.id);
                const isOwn = ownGestureIds.has(item.id);
                const bookmarkLabel = isOwn ? '不能收藏自己的 Gesture' : isBookmarked ? '移出书签' : '加入书签';
                const isRead = readPostIds.includes(item.id);
                const replies = repliesByParent[item.id] || [];
                const channel = CHANNELS.find((c) => c.id === item.tag) || CHANNELS[2];
                const userLevel = resolveAuthorBadges(item);

                // Excerpt clean up
                const cleanExcerpt = item.message
                  .replace(/^###\s+.*$/m, '')
                  .replace(/!\[.*?\]\(.*?\)/g, '')
                  .replace(/[#*`_>]/g, '')
                  .trim();

                // Extract title if present
                const titleMatch = item.message.match(/^###\s+(.*)$/m);
                const title = titleMatch ? titleMatch[1] : cleanExcerpt.slice(0, 48) || '无标题讨论';

                return (
                  <article
                    key={item.id}
                    id={`gb-topic-${item.id}`}
                    tabIndex={0}
                    role="link"
                    className={`gb-gesture-row ${isPinned ? 'is-pinned-row' : ''} ${isRead ? 'is-read-row' : ''}`}
                    onClick={() => openGestureDetail(item)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openGestureDetail(item);
                      }
                    }}
                  >
                    {/* Left: Author Avatar & Channel Icon */}
                    <div className="gb-gesture-row__avatar-wrap">
                      <div className="gb-gesture-row__avatar">
                        {item.authorAvatar ? (
                          <img src={item.authorAvatar} alt={item.authorName} />
                        ) : (
                          <span>{getCommentInitials(item.authorName)}</span>
                        )}
                      </div>
                      <span className="gb-gesture-row__channel-icon" title={channel.label}>
                        {channel.icon}
                      </span>
                    </div>

                    {/* Middle: Title & Meta Info */}
                    <div className="gb-gesture-row__main">
                      <div className="gb-gesture-row__header">
                        {isPinned && (
                          <span className="gb-badge is-pinned" title="官方置顶">
                            <Pin className="w-3 h-3 inline mr-0.5" /> 官方置顶
                          </span>
                        )}
                        <span className="gb-channel-tag">
                          {channel.icon} {channel.label}
                        </span>
                        <h2 className="gb-gesture-row__title">
                          {title}
                        </h2>
                      </div>

                      <p className="gb-gesture-row__excerpt">
                        {cleanExcerpt.slice(0, 110)}
                        {cleanExcerpt.length > 110 ? '...' : ''}
                      </p>

                      <div className="gb-gesture-row__footer">
                        <span className="gb-gesture-row__author">
                          {item.authorName || '访客'}
                          {item.authorRole === 'admin' && (
                            <span className="gb-badge is-admin ml-1">👑 站长</span>
                          )}
                          <span className="gb-level-badge ml-1">{userLevel.levelLabel}</span>
                        </span>
                        <span className="gb-dot-divider">•</span>
                        <time className="gb-gesture-row__time">{formatTime(item.createdAt)}</time>
                        {item.ipLocation && (
                          <>
                            <span className="gb-dot-divider">•</span>
                            <span className="gb-gesture-row__loc">
                              {item.ipCountryFlag} {item.ipLocation}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right: Metrics & Bookmark */}
                    <div className="gb-gesture-row__right">
                      {/* Replies count */}
                      <div className="gb-gesture-metric is-replies" title="Gesture 数量">
                        <MessageSquare className="w-4 h-4 mr-1 text-indigo-500" />
                        <span>{replies.length}</span>
                      </div>

                      {/* Likes count */}
                      <div className="gb-gesture-metric is-likes" title={PULSE_LABEL + ' 次数'}>
                        <Flame className="w-4 h-4 mr-1 text-orange-500" />
                        <span>{item.likesCount || 0}</span>
                      </div>

                      {/* Bookmark Button */}
                      <button
                        type="button"
                        className={`gb-bookmark-toggle ${isBookmarked ? 'is-bookmarked' : ''}`}
                        title={bookmarkLabel}
                        aria-label={bookmarkLabel}
                        aria-pressed={isBookmarked}
                        disabled={isOwn}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleBookmark(item.id, isOwn);
                        }}
                      >
                        <Bookmark className="w-4 h-4" />
                      </button>
                    </div>
                  </article>
                );
              })}

              {/* 20-Item Display Cap Notice */}
              {filteredGestures.length > 20 && (
                <div className="gb-list-cap-notice">
                  <span>共 {filteredGestures.length} 篇 Gesture</span>
                </div>
              )}
            </div>
          )}
        </main>
      ) : (
        /* ========================================================
           DETAIL VIEW (GESTURE 详情与楼层时间轴滑块 - 独立沉浸架构)
           ======================================================== */
        activeGestureId && (
          <GestureDetailPage
            gestureId={activeGestureId}
            fallbackGesture={currentGesture}
            fallbackReplies={currentReplies}
            channels={CHANNELS}
            identity={identity}
            bookmarkedPostIds={bookmarkedPostIds}
            onToggleBookmark={toggleBookmark}
            onBackToList={closeGestureDetail}
            onToast={showToast}
            onZoomImage={(src) => setZoomedImage(src)}
            onSyncNewComment={(comment) => setDbComments((prev) => [...prev, comment])}
          />
        )
      )}

      {/* ========================================================
          4. 悬浮非阻塞草拟面板 (FLOATING NON-BLOCKING COMPOSER DOCK)
          智能识别机制：
          - 低于 8 字：默认智能识别为 Boost
          - 低于 30 字且无标题、无自定义 Tag、无特定分类：默认智能识别为 Boost
          - 其余情况（包含标题、选择专属分类、输入 Tag、或达到 30 字以上）：自动转为 Gesture
          ======================================================== */}
      {activeView === 'list' && showComposer && (
        isComposerMinimized ? (
          <div
            className="gb-composer-minimized-pill"
            onClick={() => setIsComposerMinimized(false)}
            role="button"
            tabIndex={0}
            title="展开草拟面板"
          >
            <span className="gb-pulse-dot"></span>
            <span className="gb-minimized-badge">草稿</span>
            <span className="gb-minimized-preview">
              {composerTitle.trim() || composerText.trim()
                ? (composerTitle.trim() || composerText.trim()).slice(0, 20)
                : '草稿...'}
            </span>
            <div className="gb-minimized-actions">
              <button
                type="button"
                className="gb-minimized-btn"
                title="展开"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsComposerMinimized(false);
                }}
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                className="gb-minimized-btn is-close"
                title="关闭"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowComposer(false);
                }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div
            ref={composerRef}
            className={`gb-floating-composer ${isComposerMaximized ? 'is-maximized' : ''} ${composerPos ? 'is-dragged' : ''}`}
            style={
              !isComposerMaximized && composerPos
                ? {
                    left: `${composerPos.x}px`,
                    top: `${composerPos.y}px`,
                    right: 'auto',
                    bottom: 'auto',
                    transform: 'none',
                  }
                : undefined
            }
          >
            {/* Composer Header: Drag Handle, Title & Window Tools */}
            <div className="gb-composer-header">
              <div className="gb-composer-header-left">
                <button
                  type="button"
                  className="gb-drag-handle-btn"
                  title="按住拖拽窗口位置"
                  aria-label="按住拖拽窗口位置"
                  onPointerDown={handleComposerDragStart}
                >
                  <GripVertical className="w-4 h-4" />
                </button>
                <span className="gb-composer-title-main">发表 Gesture</span>
              </div>

              <div className="gb-composer-window-tools">
                <button
                  type="button"
                  className="gb-window-tool-btn"
                  title="最小化"
                  onClick={() => setIsComposerMinimized(true)}
                >
                  <Minus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  className="gb-window-tool-btn"
                  title={isComposerMaximized ? '恢复' : '最大化'}
                  onClick={() => setIsComposerMaximized((prev) => !prev)}
                >
                  {isComposerMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  className="gb-window-tool-btn is-close"
                  title="关闭"
                  onClick={() => setShowComposer(false)}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Composer Content Body */}
            <div className="gb-composer-body">
              {/* Title Input */}
              <div className="gb-modal-row">
                <input
                  type="text"
                  value={composerTitle}
                  onChange={(e) => setComposerTitle(e.target.value)}
                  placeholder="标题（可选）"
                  maxLength={100}
                  className="gb-modal-title-input"
                />
              </div>

              {determinedType === 'gesture' && (
                <label className="gb-boost-limit">
                  <span>讨论内 Boost 字数上限</span>
                  <input type="number" min={MIN_BOOST_LIMIT} max={MAX_BOOST_LIMIT} step={1}
                    value={composerBoostLimit} onChange={(e) => setComposerBoostLimit(e.target.value)} />
                  <span>字</span>
                </label>
              )}

              {/* Partition Selection & Multi-Tag Row */}
              <div className="gb-composer-meta-row">
                {/* Partition (Compact: 1 partition at most, does not take excessive room) */}
                <div className="gb-composer-channel-picker-wrap" ref={composerChannelDropdownRef}>
                  <label className="gb-composer-field-label">分区：</label>
                  <div className="gb-composer-channel-dropdown-box">
                    <button
                      type="button"
                      className="gb-composer-channel-trigger"
                      onClick={() => setShowComposerChannelDropdown((prev) => !prev)}
                      aria-haspopup="listbox"
                      aria-expanded={showComposerChannelDropdown}
                      title={`当前选择分区: ${currentComposerDimObj.label}`}
                    >
                      <span className="gb-composer-ch-icon">{currentComposerDimObj.icon}</span>
                      <span className="gb-composer-ch-name">{currentComposerDimObj.label}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${showComposerChannelDropdown ? 'rotate-180' : ''}`} />
                    </button>

                    {showComposerChannelDropdown && (
                      <div className="gb-composer-channel-dropdown-menu" role="listbox">
                        {CHANNELS.map((ch) => {
                          const isSelected =
                            composerDimension === ch.id ||
                            (composerDimension === 'all' && ch.id === 'all');
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              className={`gb-composer-channel-option ${isSelected ? 'is-selected' : ''}`}
                              onClick={() => {
                                setComposerDimension(ch.id);
                                setShowComposerChannelDropdown(false);
                              }}
                              role="option"
                              aria-selected={isSelected}
                            >
                              <span className="gb-ch-opt-icon">{ch.icon}</span>
                              <div className="gb-ch-opt-text">
                                <span className="gb-ch-opt-name">{ch.label}</span>
                                <span className="gb-ch-opt-desc">{ch.desc}</span>
                              </div>
                              {isSelected && <span className="gb-ch-opt-check">✓</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Multi-Tag Input (Flexible space, up to 5 tags, max 20 chars per tag) */}
                <div className="gb-composer-tag-picker-wrap">
                  <label className="gb-composer-field-label">标签：</label>
                  <div className="gb-composer-tags-container">
                    {composerTagsList.map((tag) => (
                      <span key={tag} className="gb-composer-tag-chip">
                        <span className="gb-tag-hash">#</span>
                        <span className="gb-tag-name">{tag}</span>
                        <button
                          type="button"
                          className="gb-tag-chip-remove"
                          title={`移除标签 #${tag}`}
                          aria-label={`移除标签 #${tag}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveTag(tag);
                          }}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}

                    {composerTagsList.length < 5 ? (
                      <div className="gb-tag-inline-input-box">
                        <input
                          type="text"
                          value={composerTagInput}
                          onChange={(e) => setComposerTagInput(e.target.value.replace(/[\s,，]+/g, ''))}
                          onKeyDown={handleTagKeyDown}
                          onBlur={() => {
                            if (composerTagInput.trim()) {
                              handleAddTag(composerTagInput);
                            }
                          }}
                          placeholder={
                            composerTagsList.length === 0
                              ? '#添加标签...'
                              : '#添加...'
                          }
                          maxLength={20}
                          className="gb-composer-tag-input"
                        />
                      </div>
                    ) : (
                      <span className="gb-tag-max-hint" title="已达 5 个标签上限">
                        已满(5/5)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Toolbar */}
              <div className="gb-md-toolbar">
                <button
                  type="button"
                  title="粗体"
                  onClick={() =>
                    insertMarkdownHelper(gestureTextareaRef, setComposerText, '**', '**')
                  }
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="斜体"
                  onClick={() =>
                    insertMarkdownHelper(gestureTextareaRef, setComposerText, '*', '*')
                  }
                >
                  <Italic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="代码块"
                  onClick={() =>
                    insertMarkdownHelper(gestureTextareaRef, setComposerText, '\n```\n', '\n```\n')
                  }
                >
                  <Code className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="引用"
                  onClick={() =>
                    insertMarkdownHelper(gestureTextareaRef, setComposerText, '\n> ', '\n')
                  }
                >
                  <Quote className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="列表"
                  onClick={() =>
                    insertMarkdownHelper(gestureTextareaRef, setComposerText, '\n- ', '\n')
                  }
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="超链接"
                  onClick={() =>
                    insertMarkdownHelper(gestureTextareaRef, setComposerText, '[说明](', ')')
                  }
                >
                  <LinkIcon className="w-4 h-4" />
                </button>

                <div className="gb-toolbar-divider"></div>

                <button
                  type="button"
                  title="插入表情"
                  onClick={() => setComposerShowEmoji((prev) => !prev)}
                >
                  <Smile className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  title="上传图片"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon className="w-4 h-4" />
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) =>
                    handleImageFileChange(e, setComposerUploading, setComposerImages)
                  }
                />

                <div className="gb-tab-switch ml-auto">
                  <button
                    type="button"
                    className={`gb-tab-btn ${composerPreviewTab === 'write' ? 'is-active' : ''}`}
                    onClick={() => setComposerPreviewTab('write')}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    className={`gb-tab-btn ${composerPreviewTab === 'preview' ? 'is-active' : ''}`}
                    onClick={() => setComposerPreviewTab('preview')}
                  >
                    实时预览
                  </button>
                </div>
              </div>

              {/* Emoji Popover */}
              {composerShowEmoji && (
                <div className="gb-emoji-popover">
                  {EMOJI_GROUPS.map((group, idx) => (
                    <div key={idx} className="gb-emoji-group">
                      <span className="gb-emoji-group__title">{group.name}</span>
                      <div className="gb-emoji-grid">
                        {group.emojis.map((em) => (
                          <button
                            key={em}
                            type="button"
                            className="gb-emoji-btn"
                            onClick={() => {
                              insertMarkdownHelper(gestureTextareaRef, setComposerText, em);
                              setComposerShowEmoji(false);
                            }}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Textarea or Preview */}
              {composerPreviewTab === 'write' ? (
                <textarea
                  ref={gestureTextareaRef}
                  rows={isComposerMaximized ? 12 : 5}
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  placeholder="说点什么..."
                  className="gb-textarea is-modal-textarea"
                />
              ) : (
                <div className="gb-preview-box is-modal-preview">
                  {composerText.trim() ? (
                    <div
                      className="gb-markdown-body"
                      dangerouslySetInnerHTML={{
                        __html: renderCommentMarkdown(composerText),
                      }}
                    />
                  ) : (
                    <span className="text-slate-400 text-xs">暂无预览内容</span>
                  )}
                </div>
              )}

              {/* Attached Images */}
              {composerImages.length > 0 && (
                <div className="gb-attached-images">
                  {composerImages.map((src, idx) => (
                    <div key={idx} className="gb-thumb-wrap">
                      <img src={src} alt="Attached" className="gb-thumb" />
                      <button
                        type="button"
                        className="gb-thumb-del"
                        aria-label={`移除第 ${idx + 1} 张图片`}
                        onClick={() =>
                          setComposerImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Error Alert */}
              {composerError && (
                <div className="gb-error-alert">
                  <AlertCircle className="w-4 h-4 mr-1 text-rose-500" />
                  <span>{composerError}</span>
                </div>
              )}

              {/* Footer */}
              <div className="gb-modal-foot">
                <span
                  className={`gb-word-count ${
                    isWordCountWarning
                      ? 'is-warning'
                      : isWordCountNeedMore
                      ? 'is-need-more'
                      : ''
                  }`}
                >
                  {composerWordResult}
                </span>
                <div className="gb-modal-actions">
                  <button
                    type="button"
                    className="gb-cancel-btn"
                    onClick={() => setShowComposer(false)}
                  >
                    取消
                  </button>

                  <button
                    type="button"
                    disabled={composerSubmitting || !trimmedComposerText}
                    onClick={handleComposerSubmit}
                    className="gb-submit-btn"
                  >
                    <Send className="w-3.5 h-3.5 mr-1" />
                    <span>{composerSubmitting ? '发布中...' : '发布'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}

export default GuestbookBoard;
