export const BOOST_LIMIT = 16;
export const MIN_BOOST_LIMIT = 8;
export const MAX_BOOST_LIMIT = 32;
export const PULSE_LABEL = 'Pulse';
export const GESTURE_REPLY_LIMIT = 5000;

export type GestureReplyMode = 'boost' | 'gesture';

export function scopedBoostCapacity(isSubGesture: boolean) {
  return isSubGesture ? 44 : 53;
}

export function isBoostLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_BOOST_LIMIT && value <= MAX_BOOST_LIMIT;
}

export function discussionPostType(message: string, limit = BOOST_LIMIT, hasQuote = false) {
  return hasQuote || /!\[[^\]]*\]\(/u.test(message) || !validBoost(message.trim(), limit) ? 'subGesture' : 'boost';
}
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

const LEGACY_STARTER_FAKE_REFS_RE =
  /[ \t]*相关参考：\[博客功能与内容格式指南\]\(\/posts\/content-formats-and-markup-mastery\/\)\s*与\s*\[社区规范与等级体系\]\(\/community\/identity-levels-and-badges\/\)。?/g;

export const CLEAN_STARTER_OP_MESSAGE = `欢迎来到这里的公共讨论区，无论是记录阅读随笔、分享技术折腾心得，还是随便打个招呼，都可以直接留下一串对话。

平时在本地调试静态站点和边缘接口时，我习惯先用一条命令把构建产物和 D1 沙盒一起跑起来，再顺手把踩坑记录贴到这里备忘：

\`\`\`bash
npm run pages:build && npx wrangler pages dev dist
\`\`\`

探讨技术、交流灵感或记录日常折腾，期待与你的每一次认真交流。`;

export const CLEAN_STARTER_REPLIES: Record<string, string> = {
  reply_floor_2_official:
    '刚刚把旧博客的 Markdown 笔记迁移过来，静下心写长文时还是纯文字流最耐看，代码片段和公式排版也很利落。',
  reply_floor_3_official:
    '补充一个 `wrangler` 本地开发小技巧：把 `.dev.vars` 放在根目录后，本地模拟 D1 和加密环境变量都能直接跑通，不用每次推到云端才测得到。',
  reply_floor_4_official:
    '同感，尤其是把草稿先在本地沙盒跑一遍构建检查，能提前拦住不少静态导出路径问题。',
  reply_floor_5_official: `> 先把边缘场景写成最小复现，再动手拆组件。

非常认同主楼这句话。之前修过一轮跨页状态同步的 Bug，最后也是靠先写一条最小复现用例才定位到根因。`,
};

export const CLEAN_STARTER_QUOTE_EXCERPT = '探讨技术、交流灵感或记录日常折腾，期待与你的每一次认真交流。';

export const CLEAN_STARTER_BOOSTS: Record<string, string> = {
  boost_detail_op_1: '路过打卡，欢迎常来串门',
  boost_detail_op_2: '刚迁完静态站，同感很深',
  boost_detail_sub_3: '本地 D1 联调确实省心',
};

const LEGACY_STARTER_OP_RE = /右侧时间轴滑块快速穿梭|自由开启话题（Gesture）/;
const LEGACY_STARTER_REPLY_SIGNATURES: Record<string, RegExp> = {
  reply_floor_2_official: /长条百分比楼层滑块|毫无迷航感/,
  reply_floor_3_official: /单层暗色毛玻璃|分级 Boost 把即时短评/,
  reply_floor_4_official: /返程刻度一键回到原位|这个滑块设计很实用/,
  reply_floor_5_official: /双粘性头像体验|补充测试数据/,
};
const LEGACY_STARTER_BOOST_SIGNATURES: Record<string, RegExp> = {
  boost_detail_op_1: /前排支持站长/,
  boost_detail_op_2: /毛玻璃|星空背景太帅/,
  boost_detail_sub_3: /层次感确实清晰/,
};

export function boostLength(value: string) {
  return Array.from(graphemes.segment(value.trim())).length;
}

export function normalizeBoostDisplay(content: string, id?: string): string {
  const trimmed = (content || '').trim();
  if (id && id in CLEAN_STARTER_BOOSTS) {
    const legacyPattern = LEGACY_STARTER_BOOST_SIGNATURES[id];
    if (legacyPattern && legacyPattern.test(trimmed)) {
      return CLEAN_STARTER_BOOSTS[id];
    }
  }
  return trimmed;
}

export function stripLegacyFakeWelcomeRefs(id: string | undefined, message: string): string {
  if (id !== 'pinned_welcome_official' || !message) return message;
  return message
    .replace(LEGACY_STARTER_FAKE_REFS_RE, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function normalizeStarterMessage(id: string | undefined, message: string): string {
  const stripped = stripLegacyFakeWelcomeRefs(id, message);
  if (!id || !stripped) return stripped;
  if (id === 'pinned_welcome_official' && LEGACY_STARTER_OP_RE.test(stripped)) {
    return CLEAN_STARTER_OP_MESSAGE;
  }
  const legacyReplyPattern = LEGACY_STARTER_REPLY_SIGNATURES[id];
  if (legacyReplyPattern && legacyReplyPattern.test(stripped)) {
    return CLEAN_STARTER_REPLIES[id];
  }
  return stripped;
}

export function normalizeStarterQuoteSource(id: string | undefined, quoteSource: string | undefined): string {
  if (id !== 'reply_floor_5_official' || !quoteSource) return quoteSource || '';
  if (/思想碰撞|右侧时间轴滑块/.test(quoteSource)) {
    return JSON.stringify({
      id: 'pinned_welcome_official',
      floorIndex: 1,
      authorName: 'shijianus',
      authorAvatar: '/media/shijianus/avatar.jpg',
      excerpt: CLEAN_STARTER_QUOTE_EXCERPT,
      fullMessage: CLEAN_STARTER_OP_MESSAGE,
    });
  }
  return quoteSource;
}

export function validBoost(value: string, limit = BOOST_LIMIT) {
  return Boolean(value.trim()) && !/[\r\n\u2028\u2029]/u.test(value) && boostLength(value) <= limit;
}

export function parseGestureHash(hash: string) {
  const m = /^#gesture-([\w-]+?)(?:-floor-(\d+)(?:~([\w-]+))?)?$/.exec(hash);
  return m ? { id: m[1], floor: Math.max(1, Number(m[2]) || 1), postId: m[3] } : null;
}

// SQLite CURRENT_TIMESTAMP has no offset and always represents UTC.
export function gestureTimestamp(value: string) {
  return /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value)
    ? value.replace(' ', 'T') + 'Z' : value;
}
