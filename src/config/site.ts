import { telegramNotificationConfig } from './telegram';
import { aboutConfig } from './about';
import { starfieldEnabled } from './starfield';

const siteOrigin = 'https://shijian.us';

export type SiteNavIcon =
  | 'github'
  | 'mail'
  | 'archive'
  | 'tags'
  | 'about'
  | 'home'
  | 'category'
  | 'rss'
  | 'link'
  | 'book'
  | 'message'
  | 'flask'
  | 'music'
  | 'video'
  | 'circle-info'
  | 'user'
  | 'compass'
  | 'mug-hot';

export type SiteNavItem = {
  label: string;
  href: string;
  description?: string;
  external?: boolean;
  /** 可单项覆盖全局图标开关 */
  showIcon?: boolean;
  /** 可单项覆盖全局副标题开关 */
  showSubtitle?: boolean;
  /**
   * 可单项覆盖父级死按钮开关（仅当存在 children 时有效）
   * - false: 保持父级按钮独立 URL，点击可直接跳转到新界面
   * - true: 将该父级按钮设为死按钮 (href="javascript:void(0);" 且阻止跳转)，仅作为下拉容器，只有子菜单项才有用
   */
  disableParentNav?: boolean;
  children?: Array<{
    label: string;
    href: string;
    description?: string;
    external?: boolean;
    icon?: SiteNavIcon;
    showIcon?: boolean;
  }>;
  icon?: SiteNavIcon;
};

export type SiteNavigationConfig = {
  /**
   * 是否在主导航顶部按钮中显示图标 (Nav Icon Switch)
   * - false (默认): 关闭图标，保留纯文本，向安知鱼纯文本极简看齐
   * - true: 开启图标显示。若未在具体项中单独配置 icon，则由底层内置默认映射兜底
   */
  showIcon?: boolean;
  /**
   * 是否在主导航顶部按钮中显示副标题/英文缩写 (Nav Subtitle Switch)
   * - false (默认): 关闭副标题，仅保留纯中文主标题
   * - true: 开启副标题显示 (class="site-page__subtitle")
   */
  showSubtitle?: boolean;
  /**
   * 是否在子菜单下拉列表中显示图标 (Submenu Icon Switch)
   * - true (默认): 子菜单显示图标以增强指引性
   * - false: 子菜单隐藏图标
   */
  showSubmenuIcon?: boolean;
  /**
   * 是否将带有子菜单的父级菜单项设置为不可跳转的死按钮 (Disable Parent Nav Switch)
   * - false (默认): 默认关闭死按钮模式，父级按钮保留 URL，点击直接跳转到新界面
   * - true: 开启死按钮模式，所有 class="menus_item has-children" 的父级按钮变为无法直接使用的死 button (href="javascript:void(0);" 且拦截跳转)，仅展开下拉列表，只有下方的下拉子菜单项点击才生效
   */
  disableParentNav?: boolean;
  primary: SiteNavItem[];
  utility: SiteNavItem[];
  quickActions: SiteNavItem[];
};

export type HomeCategory = {
  label: string;
  description: string;
  href: string;
  accent: 'signal' | 'teal' | 'lime' | 'slate';
  icon: 'boxes' | 'code' | 'book' | 'compass';
};

export type HomeStatusCard = {
  title: string;
  value: string;
  detail: string;
};

export type HeroStat = {
  label: string;
  value: string;
  detail: string;
};

export type HeroShowcase = {
  eyebrow: string;
  leadTop: string;
  leadBottom: string;
  foot: string;
  hoverHint: string;
  tiles: HeroShowcaseTile[];
};

export type HeroShowcaseTile = {
  label: string;
  short: string;
  accent: 'blue' | 'dark' | 'light' | 'teal' | 'orange' | 'green';
};

export type HeroTopDeck = {
  hoverMonogram: string;
  hoverActionLabel: string;
  hoverActionHint: string;
  primaryCardBadge: string;
  secondaryCardBadge: string;
  toggleLabel: string;
  panelLabel: string;
  panelAction: string;
  panelFootnote: string;
  todayCard?: {
    tips: string;
    title: string;
    href: string;
    cover: string;
    coverAlt?: string;
  };
};

export type HomeCategoryRail = {
  homeLabel: string;
  moreLabel: string;
  nextLabel: string;
};

export type HomeAnnouncement = {
  eyebrow: string;
  title: string;
  summary: string;
  href: string;
  linkLabel: string;
};

export type HomeSpotlight = {
  eyebrow: string;
  title: string;
  summary: string;
  href: string;
};

export type AboutSkill = {
  label: string;
  icon: string;
  accent: string;
};

export type AboutCareer = {
  label: string;
  accent: string;
};

export type AboutReward = {
  name: string;
  amount: string;
  date: string;
};

export type AboutGearItem = {
  name: string;
  desc: string;
  icon: string;
  badge?: string;
};

export type AboutManifestoPillar = {
  title: string;
  desc: string;
  tag: string;
  icon: string;
};

export type AboutTrait = {
  label: string;
  value: number;
  desc: string;
};

export type AboutConnectItem = {
  label: string;
  href: string;
  desc: string;
  icon: string;
};

export type CommentProvider = 'local' | 'cloudflare' | 'giscus' | 'waline' | 'twikoo';

export type RewardChannel = {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  qrImageSrc: string;
  note?: string;
  priority?: 'primary' | 'secondary' | 'extra';
  gate?: 'direct' | 'spoiler' | 'modal';
  qrHidden?: boolean;
  revealLabel?: string;
  clickNotice?: string;
  clickNoticeTitle?: string;
  availability?: 'always' | 'crypto-eligible-only';
  walletNetwork?: string;
  accent: string;
};

export type RewardRegionId = 'cn' | 'hk' | 'uk';

export type RewardRegion = {
  id: RewardRegionId;
  label: string;
  shortLabel: string;
  description: string;
  ipCountryCodes: string[];
  channels: RewardChannel[];
};

export type SharePlatform = {
  id:
    | 'native'
    | 'copy'
    | 'wechat'
    | 'x'
    | 'facebook'
    | 'threads'
    | 'linkedin'
    | 'telegram'
    | 'reddit'
    | 'weibo'
    | 'qq'
    | 'email';
  label: string;
  shortLabel: string;
  description: string;
  accent: string;
};

export type SnowEffectConfig = {
  /**
   * 雪花成积/雪幔特效开关 (Snow Mantle Accumulation Toggle)
   * - false (默认): 仅保留天幕降雪飘落动画，卡片不生成任何积雪成积效果
   * - true: 允许站长开启卡片顶部程序化有机雪幔与融雪成积特效
   * 注：此为后端站点配置参数，不在前端 UI/控制台中显式展示
   */
  enableMantle?: boolean;
  /**
   * 仅在首页展示雪花成积特效 (Homepage Only Snow Accumulation)
   * - false (默认): 开启成积特效后全站（文章页、归档等）均展示
   * - true: 开启成积特效后仅对首页 (/) 生效，其它界面保持正常无积雪排版，绝不影响正常展示
   * 注：此为后端站点配置参数，不在前端 UI/控制台中显式展示
   */
  homeOnly?: boolean;
  /** 兼容别名 */
  enableAccumulation?: boolean;
  onlyHome?: boolean;
};

export const siteConfig = {
  site: {
    name: 'shijianus',
    title: 'shijianus',
    url: siteOrigin,
    domainLabel: 'shijian.us',
    locale: 'zh-CN',
    description: '用 Astro、React 和 Tailwind 搭建一套高信息密度、重阅读体验、能长期维护的个人博客。',
    author: {
      name: 'shijianus',
      role: '00后在读大学生 · Web 全栈初探者 · 数字花园建造者',
      motto: '厚土潜藏细脉 大荒广构通衢',
      bio: '生于 2006 年，计算机专业在读大学生。深潜底层打磨隐秘细脉，拓越远方构筑长效通衢。把博客做成真正能持续生长的数字花园。',
      email: 'shijianus@epocanvas.com',
      location: 'UTC-8',
      avatar: '/media/shijianus/avatar.jpg',
      cover: '/media/shijianus/geek-cover.jpg',
      statusLabel: '求索构建中',
    },
  },
  theme: {
    defaultMode: 'light',
    background: {
      defaultMode: 'snow',
      darkMode: starfieldEnabled ? 'universe' : 'clean',
      modes: [
        { id: 'snow', label: '冬日雪境' },
        ...(starfieldEnabled ? [{ id: 'universe', label: '深空星海' }] : []),
        { id: 'clean', label: '纯净纯色' },
      ],
      snow: {
        /**
         * 雪花成积/雪幔特效开关 (Snow Mantle Accumulation Toggle)
         * - false (默认): 仅保留天幕降雪飘落动画，卡片不生成任何积雪成积效果
         * - true: 允许站长开启卡片顶部程序化有机雪幔与融雪成积特效
         * 注：此为后端站点配置参数，不在前端 UI/控制台中显式展示
         */
        enableMantle: false,
        /**
         * 仅在首页展示雪花成积特效 (Homepage Only Snow Accumulation)
         * - false (默认): 开启成积特效后全站（文章页、归档等）均展示
         * - true: 开启成积特效后仅对首页 (/) 生效，其它界面保持正常无积雪排版，绝不影响正常展示
         * 注：此为后端站点配置参数，不在前端 UI/控制台中显式展示
         */
        homeOnly: false,
      },
      universe: {
        enabled: starfieldEnabled,
        /**
         * 离子彗星/流星与幽蓝巨星开关 (Anzhiyu Comet & Giant Stars)
         */
        enableComet: true,
        enableGiantStars: true,
      },
    },
    /**
     * 卡片视觉风格与质感模式 (Card Visual Style Mode)
     * 仅限管理员(站长)在此配置文件中进行修改与集中设置，不在个人中心 (Account Center) 开放访客随意修改。
     * - 'transparent': 透明模式 (Clear Glass, 默认推荐) - 35% 清透透明 + 8px 晶莹毛玻璃，背景星空与雪境随心透出
     * - 'gray': 磨砂模式 (Frosted Glass / Gray) - 85% 半透明 + 16px 视网膜毛玻璃
     * - 'solid': 纯色模式 (Solid Opaque) - 100% 扎实不透明，无模糊开销
     */
    cardStyle: 'transparent' as 'solid' | 'gray' | 'transparent',
    translucent: {
      /**
       * 方框/卡片半透明毛玻璃模式开关 (Translucent Frosted Glass - 兼容旧版配置)
       * - true (默认): 开启全局卡片、侧边栏、正文框等容器的半透明与毛玻璃 (backdrop-filter) 特效
       * - false: 纯色不透明卡片模式 (Solid Opaque Cards)
       */
      enable: true,
      /**
       * 默认卡片风格 (透明模式)
       */
      defaultStyle: 'transparent' as 'solid' | 'gray' | 'transparent',
      /**
       * 卡片不透明度 (0.0 ~ 1.0)
       * 默认 0.85 (85% 卡片质感，15% 透底)
       */
      cardOpacity: 0.85,
      /**
       * 毛玻璃模糊半径 (Backdrop Blur Radius in px)
       * 默认 16 (16px 视网膜级柔和模糊)
       */
      blurRadius: 16,
      /**
       * 饱和度提升比例 (Saturate Filter, 100% ~ 200%)
       * 默认 180% (苹果/安知鱼经典鲜活通透感)
       */
      saturate: 180,
    },
    snackbar: {
      enable: true,
      position: 'top-center',
      duration: 2000,
      minRecommendedDuration: 1500,
      maxRecommendedDuration: 3500,
      bgLight: '#425AEF',
      bgDark: '#131B2E',
    },
    consolePanel: {
      enabled: true,
      defaultOpen: false,
      disabledNotice: '由于当前处于维护与安全审查阶段，我们暂时关闭了控制台下访问网站的权限，请联系管理员。',
    },
    features: {
      hero: true,
      categoryRail: true,
      featuredDeck: true,
      homeStats: true,
      homeSkillFlow: true,
      asideAuthor: true,
      asideStatus: true,
      asideTags: true,
      asideArchives: true,
      asideCategories: true,
      asideFeatureCard: true,
      asideWebInfo: true,
      postToc: true,
      relatedPosts: true,
      postCopyright: true,
      loadingScreen: true,
      pageIntro: true,
      particles: true,
      searchPanel: true,
      centerConsole: true,
      rightClickMenu: true,
      footerSocialBar: true,
      footerRuntime: true,
    },
    motion: {
      heroParticles: 18,
      pageRevealDurationMs: 980,
    },
  },
  navigation: {
    showIcon: false, // 默认关闭图标，纯文本简洁优雅（向安知鱼纯文本极简看齐）
    showSubtitle: false, // 默认关闭副标题（可由用户/创作者在配置中开启，默认不显示）
    showSubmenuIcon: true, // 子菜单项保留图标指引
    disableParentNav: false, // 带有子菜单的父级按钮是否设为死按钮（默认 false：关闭死按钮，保留 URL 正常跳转；设为 true 则变为死 button，只有下拉菜单项才有用）
    primary: [
      {
        label: '文章',
        href: '/standards/', // 默认解耦导航到"工程标准"说明文档，避免与子菜单“全部文章 (/archives/)”冲突；站长可在配置中自由自定义
        description: 'ART',
        icon: 'book',
        children: [
          { label: '全部文章', href: '/archives/', description: '时间线总览', icon: 'archive' },
          { label: '分类索引', href: '/categories/', description: '按主题浏览文章', icon: 'category' },
          { label: '标签聚合', href: '/tags/', description: '关键词索引', icon: 'tags' },
        ],
      },
      {
        label: '友邻',
        href: '/status/', // 默认解耦导航到"站点状态"说明页面，承载重构与服务进度；站长可在配置中自由自定义
        description: 'FRD',
        icon: 'link',
        children: [
          { label: '友人帐', href: '/friends/', description: '博友名片与互链档案', icon: 'link' },
          { label: '朋友圈', href: '/moments/', description: '友邻动态雷达与漫游', icon: 'rss' },
          { label: '留言板', href: '/guestbook/', description: '弹幕互动与祝福留言墙', icon: 'message' },
        ],
      },
      {
        label: '工坊',
        href: '/roadmap/', // 默认解耦导航到"专案路线图"官方规划文档；站长可在配置中自由自定义
        description: 'LAB',
        icon: 'flask',
        children: [
          { label: '实验田', href: '/lab/', description: '组件与交互物理试验场', icon: 'flask' },
          { label: '留声机', href: '/music/', description: '沉浸黑胶与环境白噪音', icon: 'music' },
          { label: '放映室', href: '/cinema/', description: '经典极客影像与放映厅', icon: 'video' },
        ],
      },
      {
        label: '关于',
        href: '/about/doc/', // 默认解耦导航到"作者自述与建站说明"官方Markdown文档；站长可在配置中自由自定义
        description: 'ABT',
        icon: 'circle-info',
        children: [
          { label: '关于作者', href: '/about/', description: '作者画像与生活状态', icon: 'user' },
          { label: '关于本站', href: '/about/site/', description: '建站理念与架构自述', icon: 'circle-info' },
          { label: '版本规范', href: '/version/', description: '版本演进与架构分层', icon: 'compass' },
          { label: '请喝咖啡', href: '/support/', description: '赞赏与支援名录', icon: 'mug-hot' },
        ],
      },
    ] satisfies SiteNavItem[],
    utility: [
      { label: 'GitHub', href: 'https://github.com/shijianus', external: true },
      { label: '邮箱', href: 'mailto:shijianus@epocanvas.com', external: true },
    ] satisfies SiteNavItem[],
    quickActions: [
      { label: '随便逛逛', href: '/posts/readable-geek-interfaces/' },
      { label: '进入归档', href: '/archives/' },
    ] satisfies SiteNavItem[],
  },
  home: {
    hero: {
      badge: '主题系统',
      eyebrow: '写作系统 / 持续构建',
      title: '把研究、开发和生活折叠成可读的记录',
      emphasis: '在高信息密度里保留阅读秩序',
      summary:
        '用更稳定的首页结构、交互节奏和作者表达，把数据、组件和配置收束成一套更适合长期维护的 Astro 体系。',
      showcase: {
        eyebrow: 'shijian.us',
        leadTop: '内容优先',
        leadBottom: '界面有序。',
        foot: '内容、结构与交互一起重做',
        hoverHint: '点击快速进入当前推荐文章',
        tiles: [
          { label: 'Astro', short: 'AS', accent: 'light' },
          { label: 'React', short: 'RC', accent: 'blue' },
          { label: 'Tailwind', short: 'TW', accent: 'green' },
          { label: 'Motion', short: 'MT', accent: 'dark' },
          { label: 'TypeScript', short: 'TS', accent: 'light' },
          { label: 'Config', short: 'CF', accent: 'orange' },
        ] satisfies HeroShowcaseTile[],
      } satisfies HeroShowcase,
      topDeck: {
        hoverMonogram: 'SJ',
        hoverActionLabel: '随便逛逛',
        hoverActionHint: '打开当前推荐文章',
        primaryCardBadge: '荐',
        secondaryCardBadge: '文',
        toggleLabel: '更多推荐',
        panelLabel: '本次重构',
        panelAction: '更多推荐',
        panelFootnote: '推荐卡组会在这里继续展开',
        todayCard: {
          tips: '创意工坊',
          title: 'EpoCanvas',
          href: 'https://epocanvas.com',
          cover: 'https://drawing.shijian.qzz.io/file/AgACAgEAAyEGAAS6jkJbAAMTaojJ2HJEypU1KmG8jAv2wXTVKB4AAjYMaxuc3khE9paUm5Tomx8BAAMCAAN3AAM9BA.png',
          coverAlt: 'EpoCanvas 创意画布',
        },
      } satisfies HeroTopDeck,
      primaryCta: { label: '开始阅读', href: '/archives/' },
      secondaryCta: { label: '关于主题', href: '/about/' },
      image: '/media/shijianus/hero.jpg',
      imageAlt: '博客首页头图',
      chips: ['Astro 6', 'React 19', 'Tailwind 4', 'Config First'],
      stats: [
        { label: '核心结构', value: 'SSR + Islands', detail: '内容和交互边界清晰' },
        { label: '界面目标', value: '编辑式阅读系统', detail: '首页与文章页持续精修' },
        { label: '演进方向', value: '本地优先 / 可接远端', detail: '数据源后续可替换' },
      ] satisfies HeroStat[],
      skillFlow: [
        'Astro',
        'React',
        'Tailwind',
        'TypeScript',
        'Content Collections',
        'MDX',
        'Motion',
        'SSR',
      ],
    },
    categories: [
      { label: '系统设计', description: '架构判断与演进记录', href: '/categories/系统设计/', accent: 'signal', icon: 'boxes' },
      { label: '前端工程', description: '界面、组件和体验实现', href: '/categories/前端工程/', accent: 'teal', icon: 'code' },
      { label: '学习笔记', description: '课程、实验与思考', href: '/categories/学习笔记/', accent: 'lime', icon: 'book' },
      { label: '产品观察', description: '工具、写作与产品判断', href: '/categories/产品观察/', accent: 'slate', icon: 'compass' },
    ] satisfies HomeCategory[],
    categoryRail: {
      homeLabel: '首页',
      moreLabel: '更多',
      nextLabel: '向右查看更多分类',
    } satisfies HomeCategoryRail,
    statusCards: [
      { title: '当前阶段', value: 'UI 精修中', detail: '先把首页、文章页和侧栏系统做完整' },
      { title: '实现原则', value: '配置先行', detail: '所有区块都有明确配置入口' },
      { title: '长期方向', value: '随时接远端', detail: '远程数据接入不需要重写模板' },
    ] satisfies HomeStatusCard[],
    announcement: {
      eyebrow: '本次重构',
      title: '先把真正的主题感和交互密度做出来',
      summary:
        '这一步不再停留在“有内容的默认壳子”，而是把头图、导航、卡片、侧栏、按钮反馈、开场过渡和页面层次一起重新做完整。',
      href: '/about/',
      linkLabel: '更多',
    } satisfies HomeAnnouncement,
    spotlight: [
      {
        eyebrow: '结构',
        title: '首页不是 Landing Page',
        summary: '首屏要能建立作者感，也要直接把内容入口交给读者。',
        href: '/archives/',
      },
      {
        eyebrow: '样式',
        title: '交互要有手感',
        summary: '按钮、卡片、滚动和开场都要有明确反馈，而不是静止排版。',
        href: '/tags/',
      },
      {
        eyebrow: '工程',
        title: '数据面不能写死',
        summary: '所有主要区块都必须保留后续切 API 或增删模块的能力。',
        href: '/about/',
      },
    ] satisfies HomeSpotlight[],
    feed: {
      eyebrow: '最新发布',
      title: '近期更新',
      summary: '保留强结构文章流和明显封面卡片，用更稳定的元信息层次提高扫描效率。',
      pageSize: 10,
    },
  },
  aside: {
    stack: ['Astro', 'React', 'Tailwind', 'MDX', 'Content Collections'],
    announcement:
      '这里会继续同步当前重构进度，优先把首页、侧栏、文章页和基础交互动效做成完整、稳定、可长期维护的版本。',
    featureCard: {
      eyebrow: '界面状态',
      title: '继续打磨真实可用的阅读与交互手感',
      summary: '这一轮优先收口侧栏系统、目录固定、首页分页、控制台按钮和页脚头像，再继续处理页面级细节。',
      chips: ['目录固定', '首页分页', '控制台', '动态头像'],
    },
    telegramWidget: {
      title: 'Telegram',
      subtitle: '加入 chronoral 社群',
      summary: '海外更新、测试通知和小范围交流入口。',
      qrImage: '/media/shijianus/@chronoral.tg.jpg',
      href: 'https://t.me/chronoral',
      handle: '@chronoral',
      ctaLabel: '加入',
      backLabel: '扫码加入',
      note: '悬停翻面查看二维码，点击直接跳转 Telegram。',
      qrCrop: {
        enable: false,
        scale: 1.5,
        offsetX: '0px',
        offsetY: '0px'
      }
    },
    notes: [
      '配置先于样式，保证每个模块都能被开关和替换。',
      '首页优先服务阅读，不做空洞品牌页。',
      '交互只在需要时 Hydrate，内容结构保持 Astro 驱动。',
    ],
    status: [
      { title: '主题状态', value: '持续重构中', detail: '共享壳层、首页、文章页同步重做' },
      { title: '界面语气', value: '克制但有手感', detail: '强化作者感，但不牺牲阅读性' },
    ] satisfies HomeStatusCard[],
    overviewCard: {
      tagsLimit: 24,
      categoriesLimit: 6,
      webinfo: {
        liveStatusText: '正常运行',
        // 站点资讯指标卡片：上限最多展示 4 个，直接展示纯数字与规范日期，消除多语系单位长度差异造成的排版错乱
        // 默认激活的 4 个基础卡片：
        items: [
          { key: 'posts', label: '文章总数', href: '/archives/' },
          { key: 'runtime', label: '建站天数' },
          { key: 'words', label: '全站字数' }, // 彻底替换静态“核心协议”，动态同步全站 Markdown 扫描字数
          { key: 'lastUpdate', label: '最后推送', href: 'auto' }, // 自动指向最新发布文章
        ],
        // 可自由切换替代的单一卡片候选池（用户可将上述 items 中的任意项替换为以下候选组件之一，最多保留4个）：
        // - { key: 'tags', label: '标签总数', href: '/tags/' }
        // - { key: 'version', label: '版本协议', href: '/version/' }
        // - { key: 'activeLevel', label: '活跃等级', href: '/standards/' }
        // - { key: 'density', label: '内容密度', href: '/standards/' }
        // - { key: 'reading', label: '全站阅读' }
        // - { key: 'architecture', label: '系统架构' }
      },
    },
  },
  footer: {
    since: 2020,
    startedAt: '2020-06-01',
    badges: ['Astro', 'React', 'Tailwind', 'TypeScript', 'MDX'],
    quote: '把博客当成长期维护的软件来做。',
    customText: '以时代为画布，深潜细脉，广构通衢。在算法与速朽的喧嚣之外，把每一次构建都沉淀为自由生长的思想秩序。',
    miniLogoVideo: '/media/shijianus/avatar-dynamic.mp4',
    socialBar: {
      left: [
        { label: 'GitHub', href: 'https://github.com/shijianus', external: true, icon: 'github' },
        { label: '邮箱', href: 'mailto:shijianus@epocanvas.com', external: true, icon: 'mail' },
        { label: '归档', href: '/archives/', icon: 'archive' },
        { label: '标签', href: '/tags/', icon: 'tags' },
      ] satisfies SiteNavItem[],
      right: [
        { label: '关于', href: '/about/', icon: 'about' },
        { label: '首页', href: '/', icon: 'home' },
        { label: '动态', href: '/tags/', icon: 'rss' },
        { label: '链接', href: '/categories/', icon: 'link' },
      ] satisfies SiteNavItem[],
    },
    runtime: {
      label: '运行状态',
      workLabel: '持续维护中',
      workDetail: '目前正在同步打磨首页、文章页、页脚、按钮反馈与交互动效。',
    },
    barLinks: [
      { label: 'GitHub · 开源仓库', href: 'https://github.com/shijianus', external: true, icon: 'github' },
      { label: '归档 · 时间线总览', href: '/archives/', icon: 'archive' },
      { label: '标签 · 关键词索引', href: '/tags/', icon: 'tags' },
      { label: '关于 · 站点与作者', href: '/about/', icon: 'about' },
    ] satisfies SiteNavItem[],
    links: [
      { label: 'GitHub · 开源仓库', href: 'https://github.com/shijianus', external: true, icon: 'github' },
      { label: '归档 · 时间线总览', href: '/archives/', icon: 'archive' },
      { label: '标签 · 关键词索引', href: '/tags/', icon: 'tags' },
      { label: '关于 · 站点与作者', href: '/about/', icon: 'about' },
    ] satisfies SiteNavItem[],
    groups: [
      {
        title: '服务',
        links: [
          { label: '朋友圈', href: '/moments/' },
          { label: '留言板', href: '/guestbook/' },
          { label: '实验田', href: '/lab/' },
          { label: '赞赏支持', href: '/support/' },
        ] satisfies SiteNavItem[],
      },
      {
        title: '主题',
        links: [
          { label: '关于本站', href: '/about/' },
          { label: '专案路线', href: '/roadmap/' },
          { label: '工程标准', href: '/standards/' },
          { label: '版本规范', href: '/version/' },
        ] satisfies SiteNavItem[],
      },
      {
        title: '导航',
        links: [
          { label: '全站首页', href: '/' },
          { label: '文章归档', href: '/archives/' },
          { label: '全部分类', href: '/categories/' },
          { label: '标签索引', href: '/tags/' },
        ] satisfies SiteNavItem[],
      },
      {
        title: '协议',
        links: [
          { label: '隐私说明', href: '/community/privacy-and-data/' },
          { label: '使用条款', href: '/community/terms-of-use/' },
          { label: '版权说明', href: '/community/content-license/' },
          { label: '社群政策', href: '/community/' },
        ] satisfies SiteNavItem[],
      },
      {
        title: '友链',
        links: [
          { label: 'Epomail', href: 'https://mail.epocanvas.com', external: true },
          { label: 'Sonic', href: 'https://sonic.epocanvas.com', external: true },
          { label: 'ECCP', href: 'https://github.com/EpoCanvas-com/ECCP', external: true },
          { label: 'EpoCanva', href: 'https://epocanvas.com', external: true },
        ] satisfies SiteNavItem[],
      },
    ],
  },
  support: {
    reward: {
      title: '赞赏支持',
      summary: '如果觉得文章对你有启发或帮助，欢迎请作者喝杯咖啡 ☕️',
      historyLabel: '查看支持记录',
      historyHref: '/support/#sponsor-records',
      geoEndpoint: '/api/geo-risk',
      storageKey: 'shijianus-reward-region',
      detect: {
        regionLabel: '打赏地区',
        autoLabel: '按地区推荐',
        autoDescription: '将优先根据访问地区、时区和语言环境推荐合适的打赏方式。',
        switchLabel: '切换地区',
        manualDescription: '若识别到的地区与实际不符，可手动切换地区。',
        resetLabel: '恢复按地区推荐',
        unsupportedTitle: '该地区暂不支援打赏',
        unsupportedDescription: '当前仅开放中国大陆、中国香港与英国三个打赏区。',
        moreChannelsLabel: '展开更多方式',
        lessChannelsLabel: '收起附加方式',
        cryptoBlockedTitle: '当前环境不展示加密钱包',
        cryptoBlockedDescription: '检测到当前网络或设备画像处于中国大陆环境，已关闭 USDT 钱包展示。',
        modalConfirmLabel: '继续查看',
        modalDismissLabel: '暂不显示',
      },
      regions: [
        {
          id: 'cn',
          label: '中国大陆',
          shortLabel: 'CN',
          description: '中国大陆区打赏方式',
          ipCountryCodes: ['CN'],
          channels: [
            {
              id: 'weixin-pay-cn',
              label: '微信支付',
              shortLabel: 'WX',
              description: '使用微信扫一扫赞赏作者',
              qrImageSrc: '/media/shijianus/support/weixin-pay-cn.jpg',
              note: '请使用微信扫一扫。',
              priority: 'primary',
              gate: 'direct',
              accent: '#07c160',
            },
            {
              id: 'alipay-cn',
              label: '支付宝',
              shortLabel: 'ALI',
              description: '使用支付宝扫一扫赞赏作者',
              qrImageSrc: '/media/shijianus/support/alipay-cn.jpg',
              note: '请使用支付宝扫一扫。',
              priority: 'primary',
              gate: 'direct',
              accent: '#1677ff',
            },
          ] satisfies RewardChannel[],
        },
        {
          id: 'hk',
          label: '中国香港',
          shortLabel: 'HK',
          description: '中国香港区打赏方式',
          ipCountryCodes: ['HK'],
          channels: [
            {
              id: 'alipay-hk',
              label: 'Alipay HK',
              shortLabel: 'ALI-HK',
              description: '中国香港默认推荐渠道，适合使用 Alipay HK 扫码打赏。',
              qrImageSrc: '/media/shijianus/support/alipay-hk.jpg',
              note: '请使用 Alipay HK 扫码。',
              priority: 'primary',
              gate: 'direct',
              accent: '#7b61ff',
            },
            {
              id: 'paypal-hk',
              label: 'PayPal HK',
              shortLabel: 'PP-HK',
              description: '中国香港与跨区支付的主推荐渠道，优先按 HKD 汇款。',
              qrImageSrc: '/media/shijianus/support/paypal-hk.jpg',
              note: '推荐以 HKD 汇款。',
              priority: 'extra',
              gate: 'modal',
              qrHidden: true,
              revealLabel: '点击显示 PayPal HK 二维码',
              clickNoticeTitle: 'PayPal HK 使用提醒',
              clickNotice: '建议优先选择 HKD 汇款；若你的钱包或银行卡会产生跨币种手续费，建议在付款前先确认换汇与手续费规则。',
              accent: '#003087',
            },
            {
              id: 'wechat-pay-hk',
              label: 'WeChat Pay HK',
              shortLabel: 'WX-HK',
              description: '中国香港次选渠道，适合使用 WeChat Pay HK 扫码。',
              qrImageSrc: '/media/shijianus/support/wechat-pay-hk.jpg',
              note: '请使用 WeChat Pay HK 扫码。',
              priority: 'secondary',
              gate: 'direct',
              accent: '#00c26f',
            },
          ] satisfies RewardChannel[],
        },
        {
          id: 'uk',
          label: '英国',
          shortLabel: 'UK',
          description: '英国区与国际支付方式',
          ipCountryCodes: ['GB'],
          channels: [
            {
              id: 'paypal-hk-uk',
              label: 'PayPal HK',
              shortLabel: 'PP-HK',
              description: '英国区默认推荐渠道，优先使用中国香港区 PayPal 汇款，通常比部分跨区路径更稳。',
              qrImageSrc: '/media/shijianus/support/paypal-hk.jpg',
              note: '建议优先使用 HKD 汇款。',
              priority: 'primary',
              gate: 'modal',
              qrHidden: true,
              revealLabel: '点击显示 PayPal HK 二维码',
              clickNoticeTitle: 'PayPal HK 使用提醒',
              clickNotice: '若你位于英国或欧洲，建议先确认 PayPal 的换汇成本；当 GBP 费率不理想时，可以优先使用 HKD 汇款到 PayPal HK。',
              accent: '#003087',
            },
            {
              id: 'paypal-uk',
              label: 'PayPal UK',
              shortLabel: 'PP-UK',
              description: '英国本地渠道，适合已经确认要使用 GBP 的用户。',
              qrImageSrc: '/media/shijianus/support/paypal-uk.jpg',
              note: '如果跨区付款手续费较高，建议改用中国香港区 PayPal 并以 HKD 汇款。',
              priority: 'extra',
              gate: 'modal',
              qrHidden: true,
              revealLabel: '点击显示 PayPal UK 二维码',
              clickNoticeTitle: 'PayPal UK 使用提醒',
              clickNotice: '如果付款方或收款方的换汇成本偏高，建议退回 PayPal HK 路径；此渠道更适合明确需要使用 GBP 的场景。',
              accent: '#012169',
            },
            {
              id: 'trustwallet-usdt',
              label: 'Trust Wallet / USDT',
              shortLabel: 'USDT',
              description: '仅在高置信度的非中国大陆访问环境下显示，用于加密货币打赏。',
              qrImageSrc: '/media/shijianus/support/trust-wallet.jpg',
              note: '仅支持在确认网络与币种后继续。',
              priority: 'extra',
              gate: 'modal',
              qrHidden: true,
              revealLabel: '点击显示 USDT 钱包地址',
              clickNoticeTitle: 'USDT 钱包使用提醒',
              clickNotice: '继续前请确认你使用的是正确的链路与网络，建议仅在你完全理解转账不可逆、手续费和币种风险时再继续。',
              availability: 'crypto-eligible-only',
              walletNetwork: 'USDT',
              accent: '#18c58f',
            },
          ] satisfies RewardChannel[],
        },
      ] satisfies RewardRegion[],
    },
    share: {
      title: '分享这篇文章',
      summary: '保留系统分享，同时补齐国际平台和本地平台的显式分享入口。',
      qrcodeLabel: '扫码分享',
      qrcodeDescription: '使用手机扫码，直接在另一台设备上打开当前页面。',
      platforms: [
        { id: 'native', label: '系统分享', shortLabel: 'SYS', description: '唤起系统分享面板', accent: '#425AEF' },
        { id: 'copy', label: '复制链接', shortLabel: 'COPY', description: '复制当前文章链接', accent: '#111827' },
        { id: 'wechat', label: '二维码', shortLabel: 'QR', description: '通过二维码在移动端继续阅读', accent: '#07c160' },
        { id: 'x', label: 'X', shortLabel: 'X', description: '分享到 X', accent: '#111111' },
        { id: 'facebook', label: 'Facebook', shortLabel: 'FB', description: '分享到 Facebook', accent: '#1877f2' },
        { id: 'threads', label: 'Threads', shortLabel: 'TH', description: '分享到 Threads', accent: '#101010' },
        { id: 'linkedin', label: 'LinkedIn', shortLabel: 'IN', description: '分享到 LinkedIn', accent: '#0a66c2' },
        { id: 'telegram', label: 'Telegram', shortLabel: 'TG', description: '分享到 Telegram', accent: '#229ed9' },
        { id: 'reddit', label: 'Reddit', shortLabel: 'RD', description: '分享到 Reddit', accent: '#ff4500' },
        { id: 'weibo', label: 'Weibo', shortLabel: 'WB', description: '分享到微博', accent: '#e6162d' },
        { id: 'qq', label: 'QQ', shortLabel: 'QQ', description: '分享到 QQ', accent: '#12b7f5' },
        { id: 'email', label: '邮件', shortLabel: 'MAIL', description: '通过邮件分享', accent: '#7c3aed' },
      ] satisfies SharePlatform[],
    },
  },
  post: {
    hero: {
      detectOriginalTag: true,
      maxTags: 10,
      autoFitTitle: true,
      runtimeMetrics: true,
      showVersion: true, // 站长可配置开启/关闭版本号展示，默认开启
      showDates: true, // 站长可配置开启/关闭日期展示，默认开启
      fallbackImage: '/media/shijianus/default.png',
      remoteFallbackImage:
        'https://drawing.shijian.qzz.io/file/AgACAgEAAyEGAAS6jkJbAAMUapQaP6X-fJmi1j0qYD5NgooECLwAAlEMaxuQM6BEoSo1dHbP8ioBAAMCAAN3AAM9BA.png',
      summaryFallback: '文章头图、标签和元信息会从 Markdown 自动扫描，小字部分按模板规则收束展示。',
      metaLabels: {
        published: '发表于',
        updated: '更新于',
        version: '版本',
        category: '分类',
        words: '字数',
        reading: '阅读',
        views: '浏览',
        dwell: '停留',
      },
      /**
       * 是否将官方规范与政策文档 (community, standards, operations) 与普通文章 (post) 的 Hero 规范隔离
       * true: 开启隔离，官方文档采用独立的端庄规范布局，博客文章采用黄金视觉流 (默认推荐)
       * false: 关闭隔离，官方文档完全直接同步复用博客文章的样式规范
       */
      isolateOfficialDocHero: true,
      /**
       * 多语言 (i18n) Hero 高度与方框管理配置
       * 允许站长选择在切换多语言时是保持统一规格方框（fixed），还是按单语言文本量自然贴合（adaptive）
       */
      i18n: {
        mode: 'fixed' as 'fixed' | 'adaptive', // 'fixed' (固定对齐统一方框) | 'adaptive' (各语言自适应紧凑)
        fixedStrategy: 'max-content' as 'max-content' | 'custom', // 'max-content' (智能按最多文字版本对齐) | 'custom' (使用自定义高度)
        customHeights: {
          desktop: 'clamp(360px, 28vw, 420px)',
          mobile: 'clamp(320px, 40vh, 380px)',
        },
        contentAlign: 'center' as 'flex-start' | 'center' | 'space-between', // 垂直对齐策略
        maxLines: {
          title: 2,
          lede: 2,
        },
        smoothTransition: true, // 切换语言时的平滑尺寸过渡
        /**
         * 针对内容极少/极短时的紧凑自适应策略 (画圈分区防空旷)
         * 当标题极短且无摘要时，智能收拢高度并放大标题字号填补视觉空白
         */
        compactWhenShort: true,
      },
    },
    tools: {
      aboutTitle: '关于说明',
      modeLabel: '运营模式与责任',
      modeHref: '/about/',
      modeDescription: '这篇文章按长期维护内容来处理，分享、转载和支持入口都统一收口，便于后续持续更新。',
      shareLabel: '分享文章',
      rewardHref: '/about/#about-reward',
      rewardDescription: '如果这篇文章对你有帮助，可以直接使用二维码支持入口，或把它分享到你正在使用的平台。',
      copyDoneLabel: '链接已复制',
      shareDoneLabel: '已唤起系统分享',
      shareFallbackLabel: '当前环境不支持系统分享，已回退为复制链接',
    },
    copyright: {
      badge: '原创',
      title: '转载或引用请保留出处',
      notice:
        '除特别声明外，本文由 shijianus 原创并采用 CC BY-NC-SA 4.0 许可协议。转载请注明出处及原文链接，商业转载请联系作者授权。',
      copyLabel: '复制链接',
      rewardLabel: '赞赏支持',
      rewardNote: '感谢你赐予我继续写下去的动力。',
    },
    outdate: {
      systemDays: 365,
    },
    ai: {
      unavailableMessage: '这次没有接通摘要服务，先用文章自带的简介继续读吧。过一会儿再试，通常就能恢复。',
      relatedEmptyMessage: '当前还没有找到合适的延伸阅读，可以先回到首页看看最近更新。',
      introTemplates: [
        '{author} 在这里持续写作与构建，重点关注长期可维护的博客系统、界面交互和内容结构。',
        '这里是 {author} 的工作台：记录代码、产品判断，也记录那些值得反复打磨的阅读细节。',
        '{author} 更在意一件事能不能长久使用，所以会把内容、组件和交互一起做成可继续生长的系统。',
        '如果你刚来到这里，可以把它当作一份持续更新的实践档案，里面有 Astro、前端工程、写作和真实项目里的取舍。',
        '我喜欢把复杂问题拆成清楚的结构，再用克制的界面把它交给读者。这是 {author} 正在进行的长期实验。',
      ],
    },
    related: {
      eyebrow: '顺着这条线继续读',
      title: '再向前一步',
    },
    comments: {
      title: '评论',
      policyLabel: '隐私政策',
      notice: '你无需删除空行，直接评论即可保留最佳展示效果。',
      submitLabel: '发送',
      previewLabel: '预览',
      emptyTitle: '还没有公开评论',
      emptySummary: '留下第一条反馈后，评论会直接出现在下方的公开评论流中。',
      tips: ['理性交流', '就事论事', '欢迎补充资料'],
      accountTitle: '账号中心',
      accountSummary: '头像、昵称、提醒和评论身份都统一收在独立账号面板里，文章页只保留输入区和公开评论流。',
      disabledNotice: '当前没有接入外部评论数据库，账号面板仍可保存本地身份，后续接入远端后会自动复用。',
      loginHint: '未登录时评论输入会保持灰色锁定，点击后会提示你先创建一个本地账号。',
    },
  },
  pages: {
    about: aboutConfig,
    categories: {
      title: '分类',
      summary: '把长期主题拆成稳定入口，方便从具体兴趣点快速进入文章流。',
    },
    tags: {
      title: '标签',
      summary: '用更细的关键词把相邻主题串起来，减少信息孤岛。',
    },
    archives: {
      title: '文章总览',
      summary: '按年份集中查看所有记录，把时间感和主题线索保留下来。',
    },
  },
  integrations: {
    dataSource: {
      homeFeed: 'local',
      metrics: 'local',
      search: 'future-api',
    },
    comments: {
      provider: 'local' as CommentProvider,
      fallback: 'local' as CommentProvider,
      cloudflare: {
        apiBase: '/api/comments',
      },
      giscus: {
        repo: '',
        repoId: '',
        category: '',
        categoryId: '',
        mapping: 'pathname',
        theme: 'light',
      },
      waline: {
        serverURL: '',
        lang: 'zh-CN',
        pageSize: 10,
      },
      twikoo: {
        envId: '',
        region: '',
        lang: 'zh-CN',
      },
    },
    telegram: telegramNotificationConfig,
  },
} as const;

export type SiteConfig = typeof siteConfig;

export type SiteSnackbarConfig = {
  enable: boolean;
  position: 'top-center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
  duration: number;
  minRecommendedDuration: number;
  maxRecommendedDuration: number;
  bgLight: string;
  bgDark: string;
};

/**
 * 校验并警告 Snackbar 提示持续时间配置
 * 借鉴 hexo-theme-anzhiyu 的黄金加载区间 (1500ms - 3500ms，默认 2000ms)
 */
export function validateSnackbarConfig(config: typeof siteConfig.theme.snackbar): void {
  if (!config?.enable) return;
  const { duration, minRecommendedDuration, maxRecommendedDuration } = config;
  if (duration < 1000) {
    console.warn(
      `[SiteConfig Warning] theme.snackbar.duration (${duration}ms) 过短（推荐 >= ${minRecommendedDuration}ms，默认 2000ms）。读者可能无法完整阅读交互提示内容。`
    );
  } else if (duration > 4000) {
    console.warn(
      `[SiteConfig Warning] theme.snackbar.duration (${duration}ms) 过长（推荐 <= ${maxRecommendedDuration}ms，默认 2000ms）。顶部导航栏提示停留过久可能遮挡重要导航与菜单交互。`
    );
  }
}

validateSnackbarConfig(siteConfig.theme.snackbar);
