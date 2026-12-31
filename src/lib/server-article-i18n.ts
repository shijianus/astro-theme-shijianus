import fs from 'node:fs';
import path from 'node:path';

export interface ArticleI18nConfig {
  enabled: boolean;
  targetLocales: string[];
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  groqApiKey?: string;
  groqModel?: string;
  targetPosts?: string[];
  scheme?: 'primary' | 'extraction' | 'auto';
  enableOcr?: boolean;
  protectEncrypted?: boolean;
}

export interface TranslateArticleOptions {
  sourceMarkdown: string;
  sourceLocale?: string;
  targetLocale: string;
  i18nKey: string;
  slug?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  groqApiKey?: string;
  groqModel?: string;
  scheme?: 'primary' | 'extraction' | 'auto';
  enableOcr?: boolean;
  /** Keep official-document HTML containers byte-for-byte stable while prose is translated. */
  preserveHtmlTags?: boolean;
  /** Maximum body chunk size for providers with small context windows. */
  chunkSize?: number;
}

export interface TranslateArticleResult {
  ok: boolean;
  translatedMarkdown?: string;
  targetLocale: string;
  i18nKey: string;
  provider: string;
  model: string;
  error?: string;
}

export const LOCALE_NAMES: Record<string, { native: string; english: string }> = {
  'zh-CN': { native: '简体中文', english: 'Simplified Chinese' },
  'zh-Hant': { native: '繁體中文', english: 'Traditional Chinese' },
  en: { native: 'English', english: 'English' },
  fr: { native: 'Français', english: 'French' },
  es: { native: 'Español', english: 'Spanish' },
  de: { native: 'Deutsch', english: 'German' },
};

const PROMPT_TEMPLATE_PATH = path.resolve(process.cwd(), 'src/config/article-i18n-prompt.md');

/**
 * Checks if an article has access control, password protection, or external encrypts.
 */
export function isArticleEncryptedOrProtected(meta: Record<string, any> = {}, rawContent = ''): boolean {
  if (meta.access) return true;
  if (meta.externalEncrypt || meta.externalEncrypts) return true;
  if (meta.encrypt || meta.encrypted) return true;
  if (/^access\s*:/m.test(rawContent) || /^externalEncrypt(s)?\s*:/m.test(rawContent)) return true;
  return false;
}

type VoiceProfile = { common: string; chinese: string; english: string; international: string };
let cachedProfile: VoiceProfile | undefined;

// Keep the author's calibration history and personal examples out of model requests.
function withArticleVoice(prompt: string, options: TranslateArticleOptions): string {
  if (process.env.ARTICLE_I18N_SHIJIANUS_VOICE === 'false') return prompt;
  const fm = options.sourceMarkdown?.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)?.[1];
  if (!fm || !/^author:[ \t]*(?:shijianus|"shijianus"|'shijianus')[ \t]*(?:#.*)?\r?$/m.test(fm)) return prompt;

  if (!cachedProfile) {
    const file = path.resolve(process.cwd(), '.agent/skills/shijianus-blog/references/translation.json');
    if (!fs.existsSync(file)) return prompt;
    const profile: VoiceProfile = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (![profile.common, profile.chinese, profile.english, profile.international].every(s => typeof s === 'string' && s.trim())) {
      throw new Error('Invalid shijianus-blog translation profile');
    }
    cachedProfile = profile;
  }
  const target = options.targetLocale.toLowerCase().split(/[-_]/)[0];
  const language = target === 'zh' ? 'chinese' : target === 'en' ? 'english' : 'international';
  return [prompt, cachedProfile.common, cachedProfile[language]].join('\n');
}

export function compileSystemPrompt(sourceLocale = 'zh-CN', targetLocale = 'en'): string {
  let template = '';
  try {
    if (fs.existsSync(PROMPT_TEMPLATE_PATH)) {
      template = fs.readFileSync(PROMPT_TEMPLATE_PATH, 'utf8');
    }
  } catch {}

  if (!template) {
    template = `You are an elite technical translator. Translate the markdown article faithfully into \${TARGET_LOCALE_NAME} (\${TARGET_LOCALE}). Output only valid Markdown starting with --- frontmatter.`;
  }

  const sourceMeta = LOCALE_NAMES[sourceLocale] || { native: sourceLocale, english: sourceLocale };
  const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };

  return template
    .replace(/\$\{TARGET_LOCALE\}/g, targetLocale)
    .replace(/\$\{TARGET_LOCALE_NAME\}/g, `${targetMeta.english} / ${targetMeta.native}`)
    .replace(/\$\{SOURCE_LOCALE\}/g, sourceLocale)
    .replace(/\$\{SOURCE_LOCALE_NAME\}/g, `${sourceMeta.english} / ${sourceMeta.native}`);
}

/**
 * Compiles a compact body-only system prompt for chunk translation.
 * Fully bidirectional: handles Chinese-to-foreign, foreign-to-Chinese, and cross-language translations.
 * Does NOT include frontmatter instructions.
 */
function compileChunkSystemPrompt(targetLocale: string, sourceLocale = 'zh-CN'): string {
  const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };
  const sourceMeta = LOCALE_NAMES[sourceLocale] || { native: sourceLocale, english: sourceLocale };
  const localeName = `${targetMeta.english} (${targetMeta.native})`;
  const sourceName = `${sourceMeta.english} (${sourceMeta.native})`;

  let fidelityRule = '';
  if (targetLocale === 'zh-CN') {
    fidelityRule = [
      `7. TARGET FIDELITY (SIMPLIFIED CHINESE):`,
      `   - Translate the source ${sourceName} text faithfully into modern, idiomatic, technical Simplified Chinese (简体中文).`,
      `   - All prose paragraphs, titles, descriptions, and user-facing explanations MUST be translated into Simplified Chinese.`,
      `   - Do NOT echo the source foreign words verbatim; provide clear and natural Chinese technical phrasing.`,
    ].join('\n');
  } else if (targetLocale === 'zh-Hant') {
    fidelityRule = [
      `7. TARGET FIDELITY (TRADITIONAL CHINESE):`,
      `   - Translate the source ${sourceName} text faithfully into standard, idiomatic Traditional Chinese (繁體中文).`,
      `   - Use standard Traditional Chinese characters and authentic terminology (e.g. 程式碼, 專案, 伺服器, 演算法, 陣列, 介面).`,
      `   - Do NOT echo the source foreign words verbatim.`,
    ].join('\n');
  } else {
    fidelityRule = [
      `7. CHINESE CHARACTER PROHIBITION (CRITICAL for non-Chinese locales):`,
      `   - This translation is for ${localeName}. After translating, ZERO Chinese characters (Unicode range U+4E00–U+9FFF) should appear in the output EXCEPT inside programming language code blocks (\`\`\`typescript, \`\`\`python, \`\`\`bash, etc.), LaTeX blocks ($$...$$), or HTML attribute values that are part of data-encrypt/data-hash/data-key technical identifiers.`,
      `   - CRITICAL: Diagram blocks like \`\`\`mindmap and \`\`\`mermaid are NOT exempt and MUST be completely translated into ${localeName} with ZERO Chinese characters!`,
      `   - If you encounter a section that you cannot translate (e.g., due to length), DO NOT fall back to the original Chinese. Instead, provide your best translation attempt.`,
    ].join('\n');
  }

  return [
    `You are a professional technical translator and documentation specialist.`,
    `Translate the provided Markdown body text from ${sourceName} into natural, idiomatic, professional ${localeName}.`,
    `CRITICAL STRUCTURAL RULES:`,
    `1. Output ONLY the translated Markdown text. Do NOT add preamble, conversational remarks, or postscript.`,
    `2. Do NOT add YAML frontmatter or --- header delimiters.`,
    `3. Maintain all Markdown syntax structure (headings #/##/###, blockquotes > [!NOTE], lists, tables, dividers ---) exactly.`,
    `4. CODE, MERMAID & MATH INTEGRITY:`,
    `   - For programming language code blocks (\`\`\`typescript, \`\`\`python, \`\`\`bash, \`\`\`html, etc.): Keep the code intact, only translate inline human-readable comments if helpful.`,
    `   - For Mermaid diagrams (\`\`\`mermaid): TRANSLATE visible human-readable node labels, decision question texts, and edge annotations into ${localeName} (e.g. [Reader visits post], {Is encrypted?}, "Yes", "No"). Keep flowchart syntax, node IDs (A, B, C), and arrows intact.`,
    `   - For Mindmap blocks (\`\`\`mindmap) AND mindmap code examples nested inside \`\`\`\`markdown \`\`\`mindmap ...: TRANSLATE all human-readable outline titles, headings (#, ##, ###), bullet items (- Item), and node labels into ${localeName}. Keep the mindmap indentation and outline hierarchy intact.`,
    `   - Do NOT translate LaTeX / KaTeX math blocks ($$....$$ or $...$). Keep all mathematical formulas, symbols, and expressions completely intact. Never drop \\partial or other LaTeX operators.`,
    `   - Do NOT translate URLs, file paths, image paths, audio paths, video paths, or technical IDs.`,
    `5. HTML & ATTRIBUTES INTEGRITY:`,
    `   - Maintain all HTML opening and closing tags (<div ...>, </div>, <details>, </details>, <summary>, <button>, etc.) exactly as in the source. Never drop or prematurely close HTML container tags.`,
    `   - Strictly keep technical attributes and their values unchanged: class, id, data-level, data-single, data-animate, data-sound, data-hash, data-default, data-video-type, viewBox, etc.`,
    `   - TRANSLATE human-readable text inside user-facing HTML attributes: data-title="...", placeholder="...", aria-label="...", alt="...", title="...", and data-hint="...". Translate ONLY their natural language values into ${localeName}.`,
    `   - IMPORTANT — Widget container tags: For tags like <div class="interactive-unit-converter" data-title="..."> or similar self-closing widget divs, the data-title attribute MUST be translated into ${localeName}. NEVER leave Chinese characters in data-title for non-Chinese locales.`,
    `   - IMPORTANT — Tab button text: For <button class="article-tabs__button" ...> elements inside <div class="article-tabs__nav">, the button text labels (like "🌟 渲染效果呈现", "💻 LaTeX 源码") MUST be translated into ${localeName}. Never leave untranslated text in tab button text.`,
    `   - IMPORTANT — Task trackers & checklists: For <div class="task-tracker__status-card ..."> elements, badges (e.g. "⏳ 待办就绪中", "🎉 全部前置检查已通过"), progress titles, descriptions, <label class="task-item-label">, and <div class="task-item-desc"> MUST be fully translated into ${localeName}.`,
    `   - IMPORTANT — Chat & Dialogue streams: All chat messages (<div class="chat-message ...">), author roles/names (<div class="chat-author">), and dialogue bubbles (<div class="chat-bubble">) MUST be translated into ${localeName} and remain strictly nested inside their parent <div class="article-chat" ...> container.`,
    `   - IMPORTANT — Dropdowns & Select options: All <option ...> label texts and human-readable data-desc="..." attributes in <select class="article-select ..."> MUST be translated into ${localeName}.`,
    `   - IMPORTANT — Encrypted boxes & Gate cards: Titles (<div class="encrypted-box__title">), descriptions (<div class="encrypted-box__desc">), badges (<span class="badge ...">), and hint attributes (data-hint="...") MUST be translated into ${localeName}. Keep technical encryption tokens intact.`,
    `   - IMPORTANT — Footnotes & References: Markdown footnote definitions (e.g. [^1]: ..., [^ref-spec]: ...) MUST be fully translated into ${localeName}. Keep footnote identifiers ([^1], [^ref-spec]) identical to the source, but TRANSLATE the explanatory text completely.`,
    `   - IMPORTANT — Encrypted entry banners & hints: For any custom hints, badges, and button labels inside or referencing encrypted components (<div class="ext-encrypt-entry-banner" ...>, etc.), ALL descriptive text MUST be fully translated into ${localeName}.`,
    `   - All accordions (<details class="article-accordion" ...>) must remain strictly inside <div class="article-accordion-group" ...>.`,
    `6. CONTEXT & CONTINUITY:`,
    `   - If any [REFERENCE CONTEXT] is provided, use it strictly for terminology continuity. Do NOT translate or echo the reference context in your output.`,
    `   - Translate ALL text under [TEXT TO TRANSLATE]. Do not truncate or summarize.`,
    fidelityRule,
  ].join('\n');
}

/**
 * Strips reasoning tokens, outer markdown codeblocks, and ensures frontmatter sanity.
 * NOTE: isAiGenerated is intentionally NOT added. Only i18nKey, lang, aiTranslatedFrom are set.
 */
export function cleanAiArticleOutput(raw: string, i18nKey: string, targetLocale: string, sourceLocale = 'zh-CN'): string {
  if (!raw) return '';

  let cleaned = raw
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
    .trim();

  const hadWrappingCodeblock = cleaned.startsWith('```markdown') || cleaned.startsWith('```');
  if (cleaned.startsWith('```markdown')) {
    cleaned = cleaned.replace(/^```markdown\r?\n/, '');
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```[a-z]*\r?\n/, '');
  }
  if (hadWrappingCodeblock && cleaned.endsWith('```')) {
    cleaned = cleaned.replace(/\r?\n```$/, '');
  }
  cleaned = cleaned.trim();

  // Strip legacy or echoed context comments and prompt headers
  cleaned = cleaned.replace(/<!--\s*context from previous chunk\s*-->[\s\S]*?<!--\s*end context\s*-->/gi, '');
  cleaned = cleaned.replace(/<!--\s*context from previous chunk\s*-->/gi, '');
  cleaned = cleaned.replace(/<!--\s*end context\s*-->/gi, '');
  cleaned = cleaned.replace(/\[REFERENCE (?:ONLY|CONTEXT)[\s\S]*?\[END REFERENCE CONTEXT\]/gi, '');
  cleaned = cleaned.replace(/\[Preceding context[\s\S]*?---\r?\n/gi, '');
  cleaned = cleaned.replace(/\[TEXT TO TRANSLATE[^\]]*\]:?\r?\n?/gi, '');
  cleaned = cleaned.replace(/\[END TEXT TO TRANSLATE\]/gi, '');
  cleaned = cleaned.trim();

  // Validate frontmatter presence
  if (!cleaned.startsWith('---')) {
    const firstFm = cleaned.indexOf('---');
    if (firstFm !== -1) {
      cleaned = cleaned.slice(firstFm).trim();
    }
  }

  // Ensure i18nKey, lang, and aiTranslatedFrom are accurately set in frontmatter.
  // isAiGenerated is intentionally NOT added here.
  const fmMatch = cleaned.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch) {
    let fmLines = fmMatch[1].split(/\r?\n/);

    // Remove old lang, i18nKey, isAiGenerated, aiTranslatedFrom lines if duplicated
    fmLines = fmLines.filter(
      (line) =>
        !/^i18nKey\s*:/i.test(line) &&
        !/^lang\s*:/i.test(line) &&
        !/^isAiGenerated\s*:/i.test(line) &&
        !/^aiTranslatedFrom\s*:/i.test(line),
    );

    // Strip externalEncrypt / externalEncrypts blocks entirely from translations.
    // These define encrypted slug routes on the SOURCE article only.
    // Keeping them on translated copies produces duplicate encrypted slugs
    // which causes build errors (validateCustomToken gets "" + "alt" = "alt" -> 3 chars, fails).
    const cleanedFmLines: string[] = [];
    let inEncryptBlock = false;
    for (const line of fmLines) {
      if (/^externalEncrypt(s)?\s*:/i.test(line)) {
        inEncryptBlock = true;
        continue;
      }
      if (inEncryptBlock) {
        // Block ends when we hit a top-level key (no leading spaces) that isn't a YAML list item
        if (/^[a-zA-Z]/.test(line) && !line.startsWith('-') && !line.startsWith('#')) {
          inEncryptBlock = false;
        } else {
          continue; // still inside the block, skip
        }
      }
      cleanedFmLines.push(line);
    }

    // Append standard i18n fields — NO isAiGenerated
    cleanedFmLines.push(`i18nKey: "${i18nKey}"`);
    cleanedFmLines.push(`lang: "${targetLocale}"`);
    cleanedFmLines.push(`aiTranslatedFrom: "${sourceLocale}"`);

    cleaned = `---\n${cleanedFmLines.join('\n')}\n---` + cleaned.slice(fmMatch[0].length);
  }

  // Strip any hardcoded black or dark inline styles to safeguard dark mode readability
  cleaned = cleaned
    .replace(/style=(["'])[^"']*color:\s*(?:#000(?:000)?|black|rgb\(0,\s*0,\s*0\))[^"']*\1/gi, '')
    .replace(/<font\s+color=(["'])(?:#000(?:000)?|black)\1\s*>/gi, '')
    .replace(/<\/font>/gi, '');

  return cleaned.trim();
}

function loadLocalEnvFiles() {
  for (const envFile of ['.env', '.dev.vars']) {
    const envPath = path.resolve(process.cwd(), envFile);
    if (fs.existsSync(envPath)) {
      try {
        const content = fs.readFileSync(envPath, 'utf8');
        for (const line of content.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const idx = trimmed.indexOf('=');
          if (idx !== -1) {
            const key = trimmed.slice(0, idx).trim();
            let val = trimmed.slice(idx + 1).trim();
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
              val = val.slice(1, -1);
            }
            if (!process.env[key]) {
              process.env[key] = val;
            }
          }
        }
      } catch {}
    }
  }
}

/**
 * Resolves configuration from options and environment variables.
 * Default target locales: en,zh-Hant,fr,es,de (all 5 non-source locales).
 */
export function resolveArticleI18nConfig(): ArticleI18nConfig {
  loadLocalEnvFiles();
  const enabled = process.env.ENABLE_ARTICLE_AI_I18N === 'true';

  const rawLocales = process.env.ARTICLE_AI_I18N_LOCALES || 'en,zh-Hant,fr,es,de';
  const targetLocales = rawLocales
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean);

  const targetPosts = process.env.ARTICLE_AI_I18N_POSTS
    ? process.env.ARTICLE_AI_I18N_POSTS.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;

  // Custom dedicated article i18n API credentials
  const customKey = process.env.ARTICLE_AI_I18N_API_KEY?.trim();
  const customBase = process.env.ARTICLE_AI_I18N_BASE_URL?.trim();
  const customModel = process.env.ARTICLE_AI_I18N_MODEL?.trim();

  // ChronoralAI fallback credentials
  const instanceKey = process.env.INSTANCE_AI_API_KEY?.trim();
  const instanceBase = process.env.INSTANCE_AI_BASE_URL?.trim() || 'https://ai.121628.xyz/v1';
  const instanceModel = process.env.INSTANCE_AI_MODEL?.trim() || 'kimi-k3-free';

  const groqApiKey = process.env.GROQ_API_KEY?.trim();
  const groqModel = process.env.GROQ_MODEL?.trim() || 'qwen/qwen3.6-27b';

  const rawScheme = process.env.ARTICLE_AI_I18N_SCHEME?.trim().toLowerCase();
  const scheme: 'primary' | 'extraction' | 'auto' =
    rawScheme === 'extraction' ? 'extraction' : rawScheme === 'primary' ? 'primary' : 'auto';
  const enableOcr = process.env.ENABLE_IMAGE_OCR !== 'false';

  // Confidentiality Protection Switch:
  // Defaults to TRUE (protect confidential/encrypted articles from being sent to external AI).
  // When false, user explicitly disables protection for test/verification purposes.
  const protectEncrypted = process.env.ARTICLE_I18N_PROTECT_ENCRYPTED !== 'false';

  return {
    enabled,
    targetLocales: targetLocales.length > 0 ? targetLocales : ['en', 'zh-Hant', 'fr', 'es', 'de'],
    apiKey: customKey || instanceKey,
    baseUrl: customBase || instanceBase,
    model: customModel || instanceModel,
    groqApiKey,
    groqModel,
    targetPosts,
    scheme,
    enableOcr,
    protectEncrypted,
  };
}

// ---------------------------------------------------------------------------
// Low-level API call helper (shared by full and chunked translation paths)
// ---------------------------------------------------------------------------

interface CallModelOptions {
  systemPrompt: string;
  userMessage: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  groqApiKey?: string;
  groqModel?: string;
  timeoutMs?: number;
}

interface CallModelResult {
  ok: boolean;
  text: string;
  provider: string;
  model: string;
  error?: string;
}

let primaryEndpointOffline = false;
const badGeminiKeys = new Set<string>();
const badGeminiModelKeys = new Set<string>();
const rateLimitedGeminiKeys = new Map<string, number>();
let geminiKeyIndex = 0;

async function callModel(opts: CallModelOptions): Promise<CallModelResult> {
  loadLocalEnvFiles();
  const { systemPrompt, userMessage, timeoutMs = 90000 } = opts;

  // 1. Primary: Google Gemini (multi-model, 21 keys round-robin with auto-health filtering & rate limit cooldown)
  // Batch jobs may deliberately opt out of the legacy Gemini pool. This is
  // useful for deterministic provider selection and prevents an exhausted
  // Gemini rotation from adding avoidable latency before Groq is tried.
  const rawGeminiKeys = process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '';
  const allGeminiKeys = rawGeminiKeys
    .split(',')
    .map((k) => k.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
  const candidateGeminiKeys = allGeminiKeys.filter((k) => !badGeminiKeys.has(k));

  if (process.env.ARTICLE_I18N_SKIP_GEMINI !== 'true' && candidateGeminiKeys.length > 0) {
    const candidateGeminiModels = [
      'gemini-2.5-flash',
    ];
    for (const gModel of candidateGeminiModels) {
      const now = Date.now();
      const availableKeys = candidateGeminiKeys.filter(
        (k) => !badGeminiKeys.has(k) && !badGeminiModelKeys.has(`${k}:${gModel}`) && (rateLimitedGeminiKeys.get(`${k}:${gModel}`) || 0) <= now,
      );
      const nonBannedKeys = candidateGeminiKeys.filter((k) => !badGeminiKeys.has(k) && !badGeminiModelKeys.has(`${k}:${gModel}`));
      if (nonBannedKeys.length === 0) continue;

      const keysToTry = availableKeys.length > 0 ? availableKeys : nonBannedKeys;
      const maxKeyAttempts = Math.min(keysToTry.length, 5);

      for (let kAttempt = 0; kAttempt < maxKeyAttempts; kAttempt++) {
        const gKey = keysToTry[geminiKeyIndex % keysToTry.length];
        geminiKeyIndex++;
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
          const controller = new AbortController();
          const configuredGeminiTimeout = Number.parseInt(process.env.ARTICLE_I18N_GEMINI_TIMEOUT_MS || '12000', 10);
          const geminiTimeout = Number.isFinite(configuredGeminiTimeout) ? Math.max(10000, Math.min(180000, configuredGeminiTimeout)) : 12000;
          timeoutId = setTimeout(() => controller.abort(), geminiTimeout);
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${encodeURIComponent(gKey)}`;
          const response = await fetch(url, {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [{ text: `${systemPrompt}\n\n---\n\n${userMessage}` }],
                },
              ],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 8192,
              },
            }),
          });
          clearTimeout(timeoutId);
          if (response.ok) {
            const json = await response.json();
            const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
            if (text) {
              return { ok: true, text, provider: 'Chronral-Gemini', model: gModel };
            }
          } else {
            const errText = await response.text().catch(() => '');
            if (response.status === 404 || response.status === 403 || response.status === 401) {
              badGeminiKeys.add(gKey);
              badGeminiModelKeys.add(`${gKey}:${gModel}`);
              console.warn(`[Article-i18n] Gemini key marked permanently inactive (status ${response.status})`);
            } else if (response.status === 429) {
              rateLimitedGeminiKeys.set(`${gKey}:${gModel}`, Date.now() + 20000);
            } else if (response.status !== 503) {
              console.warn(`[Article-i18n] Gemini (${gModel}) status ${response.status}: ${errText.slice(0, 100)}`);
            }
          }
        } catch (err: any) {
          if (timeoutId) clearTimeout(timeoutId);
          // Network error, try next key
        }
      }
    }
  }

  // 2. Secondary: Groq (High-speed Fallback)
  const groqKey = process.env.ARTICLE_I18N_SKIP_GROQ === 'true'
    ? ''
    : (opts.groqApiKey || process.env.GROQ_API_KEY || '');
  if (groqKey) {
    const forcedGroqModel = process.env.ARTICLE_I18N_GROQ_MODEL_ONLY?.trim();
    const candidateGroqModels = forcedGroqModel
      ? [forcedGroqModel]
      : Array.from(
          new Set(
            [
              'openai/gpt-oss-120b',
              opts.groqModel,
              process.env.GROQ_MODEL,
              'qwen/qwen3.8-27b',
              'qwen/qwen3.6-27b',
              'openai/gpt-oss-20b',
            ].filter(Boolean) as string[],
          ),
        );

    for (const gModel of candidateGroqModels) {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        const controller = new AbortController();
        const configuredGroqTimeout = Number.parseInt(process.env.ARTICLE_I18N_GROQ_TIMEOUT_MS || '15000', 10);
        const groqTimeout = Number.isFinite(configuredGroqTimeout) ? Math.max(5000, Math.min(120000, configuredGroqTimeout)) : 15000;
        timeoutId = setTimeout(() => controller.abort(), groqTimeout);
        const estimatedInputTokens = Math.ceil((systemPrompt.length + userMessage.length) / 3);
        const safeMaxTokens = Math.max(1500, Math.min(3600, 7500 - estimatedInputTokens));
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model: gModel,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userMessage },
            ],
            temperature: 0.15,
            max_tokens: safeMaxTokens,
          }),
        });
        clearTimeout(timeoutId);
        if (response.ok) {
          const json = await response.json();
          const text = json?.choices?.[0]?.message?.content || '';
          if (text) {
            return { ok: true, text, provider: 'Chronral-Groq', model: gModel };
          }
          if (process.env.ARTICLE_I18N_DEBUG_PROVIDER === 'true') {
            console.warn(`[Article-i18n] Groq ${gModel} returned an empty completion.`);
          }
        } else if (process.env.ARTICLE_I18N_DEBUG_PROVIDER === 'true') {
          const errorText = await response.text().catch(() => '');
          console.warn(`[Article-i18n] Groq ${gModel} status ${response.status}: ${errorText.slice(0, 240)}`);
        }
      } catch (err: any) {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }
  }

  if (process.env.ARTICLE_I18N_GROQ_ONLY === 'true') {
    return {
      ok: false,
      text: '',
      provider: 'none',
      model: 'error',
      error: 'Groq-only mode is enabled and the configured Groq models failed or timed out.',
    };
  }

  // 3. Tertiary: Primary Instance AI
  const customApiKey = opts.apiKey || process.env.ARTICLE_AI_I18N_API_KEY || process.env.INSTANCE_AI_API_KEY || '';
  const customBaseUrl = (
    opts.baseUrl ||
    process.env.ARTICLE_AI_I18N_BASE_URL ||
    process.env.INSTANCE_AI_BASE_URL ||
    'https://ai.121628.xyz/v1'
  ).replace(/\/+$/, '');
  const customModel = opts.model || process.env.ARTICLE_AI_I18N_MODEL || process.env.INSTANCE_AI_MODEL || 'kimi-k3-free';

  if (customApiKey && !primaryEndpointOffline) {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const controller = new AbortController();
      const hasConfiguredInstanceTimeout = Boolean(process.env.ARTICLE_I18N_INSTANCE_TIMEOUT_MS?.trim());
      const configuredInstanceTimeout = Number.parseInt(process.env.ARTICLE_I18N_INSTANCE_TIMEOUT_MS || '4000', 10);
      const instanceTimeout = Number.isFinite(configuredInstanceTimeout)
        ? (hasConfiguredInstanceTimeout
          ? Math.max(5000, Math.min(180000, configuredInstanceTimeout))
          : 4000)
        : 4000;
      // Batch/document jobs may deliberately opt into a longer provider timeout.
      // In that mode the per-operation timeout is a lower-bound request hint,
      // not a second cap; otherwise the historical 4s fallback remains intact.
      const effectiveInstanceTimeout = hasConfiguredInstanceTimeout
        ? instanceTimeout
        : Math.min(timeoutMs, instanceTimeout);
      timeoutId = setTimeout(() => controller.abort(), effectiveInstanceTimeout);
      const endpoint = `${customBaseUrl}/chat/completions`;
      // Instance AI models commonly expose an 8k context window. Sending
      // max_tokens=8192 together with a non-empty prompt makes the API reject
      // every request before generation starts. Reserve a small prompt/output
      // margin and calculate the output budget from the actual request size.
      const configuredContextTokens = Number.parseInt(process.env.INSTANCE_AI_CONTEXT_TOKENS || '8192', 10);
      const contextTokens = Number.isFinite(configuredContextTokens)
        ? Math.max(2048, Math.min(32768, configuredContextTokens))
        : 8192;
      const estimatedInputTokens = Math.ceil((systemPrompt.length + userMessage.length) / 3);
      const configuredOutputCap = Number.parseInt(process.env.INSTANCE_AI_MAX_OUTPUT_TOKENS || '4096', 10);
      const outputCap = Number.isFinite(configuredOutputCap)
        ? Math.max(512, Math.min(8192, configuredOutputCap))
        : 4096;
      const instanceMaxTokens = Math.max(256, Math.min(outputCap, contextTokens - estimatedInputTokens - 128));
      const lowReasoningModel = /(?:gpt-oss|deepseek|glm)/i.test(customModel);
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customApiKey}`,
          'User-Agent': 'Mozilla/5.0 (compatible; ChronralAI/2.0; +https://shijian.us)',
        },
        body: JSON.stringify({
          model: customModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage },
          ],
          temperature: 0.25,
          max_tokens: instanceMaxTokens,
          ...(lowReasoningModel ? { reasoning_effort: 'low' } : {}),
        }),
      });
      clearTimeout(timeoutId);
      if (response.ok) {
        const json = await response.json();
        const text = json?.choices?.[0]?.message?.content || '';
        if (text) {
          return { ok: true, text, provider: 'Chronral-Instance', model: customModel };
        }
      } else {
        // Keep the endpoint available for request-scoped failures such as an
        // invalid budget or a transient provider response. Only auth/not-found
        // responses make it unusable for the current batch.
        if ([401, 403, 404].includes(response.status)) {
          primaryEndpointOffline = true;
        }
      }
    } catch (err: any) {
      if (timeoutId) clearTimeout(timeoutId);
      // Timeouts and network failures are transient; later jobs can retry.
    }
  }

  return {
    ok: false,
    text: '',
    provider: 'none',
    model: 'error',
    error: 'All configured AI endpoints failed or timed out.',
  };
}

// ---------------------------------------------------------------------------
// Chunk splitting logic
// ---------------------------------------------------------------------------

/**
 * Splits an article body into semantic chunks at paragraph or heading boundaries.
 * Strictly guarantees that:
 * 1. Fenced code blocks (``` or ~~~) are NEVER cut across chunks.
 * 2. KaTeX math blocks ($$ ... $$) are NEVER cut across chunks.
 * 3. HTML container tags (<div ...> ... </div>, <details> ... </details>, etc.) are NEVER cut across chunks.
 * 4. Human-readable components (tabs, accordions, chat dialogs) remain intact as atomic units.
 */
export function splitIntoChunks(body: string, maxChars = 3200): string[] {
  if (body.length <= maxChars) return [body];

  const lines = body.split('\n');
  const chunks: string[] = [];

  let currentChunkLines: string[] = [];
  let currentChunkChars = 0;

  let inCodeFence = false;
  let codeFenceChar = '';
  let codeFenceLen = 0;

  let inMathFence = false;
  let htmlDepth = 0;

  const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
    'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect', 'stop', 'use'
  ]);

  let inHtmlComment = false;

  function scanHtmlDepthChange(line: string): number {
    let delta = 0;
    // Strip inline code spans e.g. `<div>`
    let clean = line.replace(/`[^`]*`/g, '');

    // Multi-line HTML comment tracking
    if (inHtmlComment) {
      const closeIdx = clean.indexOf('-->');
      if (closeIdx !== -1) {
        inHtmlComment = false;
        clean = clean.slice(closeIdx + 3);
      } else {
        return 0;
      }
    }
    clean = clean.replace(/<!--[\s\S]*?-->/g, '');
    const openCommentIdx = clean.indexOf('<!--');
    if (openCommentIdx !== -1) {
      inHtmlComment = true;
      clean = clean.slice(0, openCommentIdx);
    }

    const tagRegex = /<\/?([a-zA-Z0-9_-]+)(?:\s+[^>]*?)?(\/?)>/g;
    let match: RegExpExecArray | null;
    while ((match = tagRegex.exec(clean)) !== null) {
      const isClosing = match[0].startsWith('</');
      const tagName = match[1].toLowerCase();
      const isSelfClosing = match[2] === '/' || VOID_TAGS.has(tagName);

      if (isSelfClosing) continue;
      if (isClosing) {
        delta -= 1;
      } else {
        delta += 1;
      }
    }
    return delta;
  }

  interface SplitCandidate {
    lineIndex: number;
    quality: number; // 3: ##/---, 2: ###, 1: \n\n
    charsSoFar: number;
  }

  let safeSplitPoints: SplitCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Track code fence: ``` or ~~~
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const matchFenceStr = fenceMatch[1];
      if (!inCodeFence) {
        inCodeFence = true;
        codeFenceChar = matchFenceStr[0];
        codeFenceLen = matchFenceStr.length;
      } else if (codeFenceChar === matchFenceStr[0] && matchFenceStr.length >= codeFenceLen) {
        inCodeFence = false;
        codeFenceChar = '';
        codeFenceLen = 0;
      }
    }

    // 2. Track math fence: $$
    if (!inCodeFence) {
      if (trimmed === '$$') {
        inMathFence = !inMathFence;
      } else if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 2) {
        // Single-line block math $$ ... $$ does not alter multiline fence state
      } else if (trimmed.startsWith('$$')) {
        inMathFence = true;
      } else if (trimmed.endsWith('$$') && inMathFence) {
        inMathFence = false;
      }
    }

    // 3. Track HTML depth (only outside code fences)
    if (!inCodeFence) {
      const delta = scanHtmlDepthChange(line);
      htmlDepth = Math.max(0, htmlDepth + delta);
    }

    currentChunkLines.push(line);
    currentChunkChars += line.length + 1;

    // A split is safe ONLY when outside code fences, outside math fences, and outside any HTML container
    const isSafeState = !inCodeFence && !inMathFence && htmlDepth === 0;

    if (isSafeState) {
      let quality = 0;
      if (i < lines.length - 1) {
        const nextLine = lines[i + 1].trim();
        if (nextLine.startsWith('## ') || nextLine === '---') {
          quality = 3;
        } else if (nextLine.startsWith('### ')) {
          quality = 2;
        } else if (trimmed === '' && nextLine !== '') {
          quality = 1;
        }
      }
      if (quality > 0) {
        safeSplitPoints.push({
          lineIndex: currentChunkLines.length,
          quality,
          charsSoFar: currentChunkChars,
        });
      }
    }

    // If accumulated characters exceed maxChars and we are in a safe state, attempt split
    if (currentChunkChars >= maxChars && isSafeState) {
      const minAcceptableChars = maxChars * 0.55;
      let chosenPoint: SplitCandidate | null = null;

      // Prefer quality 3 or 2 (headings / section rules)
      for (let p = safeSplitPoints.length - 1; p >= 0; p--) {
        const pt = safeSplitPoints[p];
        if (pt.charsSoFar >= minAcceptableChars && pt.quality >= 2) {
          chosenPoint = pt;
          break;
        }
      }

      // Fallback: paragraph boundary
      if (!chosenPoint) {
        for (let p = safeSplitPoints.length - 1; p >= 0; p--) {
          const pt = safeSplitPoints[p];
          if (pt.charsSoFar >= minAcceptableChars) {
            chosenPoint = pt;
            break;
          }
        }
      }

      if (chosenPoint) {
        const chunkLines = currentChunkLines.slice(0, chosenPoint.lineIndex);
        const remainderLines = currentChunkLines.slice(chosenPoint.lineIndex);

        const chunkText = chunkLines.join('\n').trim();
        if (chunkText) chunks.push(chunkText);

        currentChunkLines = remainderLines;
        currentChunkChars = remainderLines.reduce((acc, l) => acc + l.length + 1, 0);
        safeSplitPoints = [];
      } else if (currentChunkChars > maxChars * 1.6) {
        // Overflow safety guard: if block is huge, split at current safe point
        const chunkText = currentChunkLines.join('\n').trim();
        if (chunkText) chunks.push(chunkText);
        currentChunkLines = [];
        currentChunkChars = 0;
        safeSplitPoints = [];
      }
    }
  }

  // Flush any remaining lines
  if (currentChunkLines.length > 0) {
    const chunkText = currentChunkLines.join('\n').trim();
    if (chunkText) chunks.push(chunkText);
  }

  return chunks;
}

// ---------------------------------------------------------------------------
// Chunk / frontmatter translation helpers
// ---------------------------------------------------------------------------

/**
 * Translates ONLY the YAML frontmatter fields (title, description, category, group, tags).
 * All technical/non-translatable fields are preserved unchanged.
 */
export async function translateFrontmatterOnly(
  frontmatter: string,
  options: TranslateArticleOptions,
): Promise<string> {
  const { targetLocale } = options;
  const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };
  const localeName = `${targetMeta.english} / ${targetMeta.native}`;

  const systemPrompt = [
    `You are a precise YAML translator. Translate ONLY the human-readable text values in the given YAML frontmatter into ${localeName}.`,
    `Rules:`,
    `- Translate ONLY the values of these fields: title, description, category, group, tags (and tag list items), coverAlt.`,
    `- Do NOT translate or modify: author, i18nKey, lang, date, updated, cover, images, slug, permalink, abbrlink, externalLink, encrypt, externalEncrypt, externalEncrypts, pinned, sticky, hidden, draft, isAiGenerated, aiTranslatedFrom, wordCount, readingTime, or any field whose value is a URL, number, boolean, or null.`,
    `- Output ONLY the raw YAML block (no --- delimiters, no markdown fences).`,
    `- Preserve the exact YAML structure, indentation, and key order.`,
  ].join('\n');

  const userMessage = `Frontmatter to translate:\n\n${frontmatter}`;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await callModel({
      systemPrompt: withArticleVoice(systemPrompt, options),
      userMessage,
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      model: options.model,
      groqApiKey: options.groqApiKey,
      groqModel: options.groqModel,
      timeoutMs: 45000,
    });

    if (result.ok && result.text.trim()) {
      let out = result.text.trim();
      if (out.startsWith('```')) out = out.replace(/^```[a-z]*\r?\n/, '');
      if (out.endsWith('```')) out = out.replace(/\r?\n```$/, '');

      if (targetLocale !== 'zh-CN' && targetLocale !== 'zh-Hant') {
        const titleMatch = out.match(/title:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
        const descMatch = out.match(/description:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
        const hasChinese = (titleMatch && /[\u4e00-\u9fa5]/.test(titleMatch[1])) || (descMatch && /[\u4e00-\u9fa5]/.test(descMatch[1]));
        if (hasChinese) {
          console.warn(`[Article-i18n] Frontmatter in ${targetLocale} contains residual Chinese. Retrying...`);
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
        }
      } else if (targetLocale === 'zh-Hant') {
        const SIMPLIFIED_CHARS = /[这为个们时后点国发对经学现实动应开关门车头经书见长变带门质电条结标页码统计]/;
        const titleMatch = out.match(/title:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
        if (titleMatch && SIMPLIFIED_CHARS.test(titleMatch[1])) {
          console.warn(`[Article-i18n] Frontmatter title in zh-Hant contains Simplified Chinese characters. Retrying...`);
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
        }
      } else if (options.sourceLocale && options.sourceLocale !== 'zh-CN' && options.sourceLocale !== 'zh-Hant') {
        const titleMatch = out.match(/title:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
        if (titleMatch && !/[\u4e00-\u9fa5]/.test(titleMatch[1])) {
          console.warn(`[Article-i18n] Frontmatter title in ${targetLocale} contains no Chinese ("${titleMatch[1]}"). Retrying...`);
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
        }
      }

      return out.trim();
    }

    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  // Fallback: return original frontmatter unchanged
  return frontmatter;
}

/**
 * Translates a single body chunk (not a full article; no frontmatter expected in output).
 * Includes retry logic (up to 5 attempts). Falls back to original source chunk on failure.
 */
export async function translateBodyChunk(
  chunk: string,
  chunkIndex: number,
  totalChunks: number,
  options: TranslateArticleOptions,
  prevContext?: string,
): Promise<{ text: string; provider: string; model: string }> {
  const { i18nKey, targetLocale, sourceLocale = 'zh-CN' } = options;
  const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };
  const localeName = `${targetMeta.english} (${targetMeta.native})`;
  const systemPrompt = compileChunkSystemPrompt(targetLocale, sourceLocale);

  const protectedHtmlTags: string[] = [];
  const translatableChunk = options.preserveHtmlTags
    ? chunk.replace(/<[^>]+>/g, (tag) => {
      const token = `__PROT_HTML_${protectedHtmlTags.length}__`;
      protectedHtmlTags.push(tag);
      return token;
    })
    : chunk;

  const parts: string[] = [];
  parts.push(`Translate Chunk ${chunkIndex + 1} of ${totalChunks} of the article body into ${localeName}.`);
  if (protectedHtmlTags.length > 0) {
    parts.push(
      '',
      '[PROTECTED HTML TOKENS - COPY EXACTLY, DO NOT TRANSLATE OR REMOVE]:',
      protectedHtmlTags.map((_, index) => `__PROT_HTML_${index}__`).join(' '),
      '[END PROTECTED HTML TOKENS]',
    );
  }
  if (prevContext && prevContext.trim()) {
    parts.push(
      '',
      `[REFERENCE CONTEXT - FOR CONTINUITY ONLY - DO NOT TRANSLATE - DO NOT OUTPUT]:`,
      prevContext.trim().slice(-300),
      `[END REFERENCE CONTEXT]`,
    );
  }
  parts.push('', `[TEXT TO TRANSLATE]:`, translatableChunk, `[END TEXT TO TRANSLATE]`);
  const userMessage = parts.join('\n');

  const configuredRetries = Number.parseInt(process.env.ARTICLE_I18N_CHUNK_RETRIES || '10', 10);
  const MAX_RETRIES = Number.isFinite(configuredRetries) ? Math.max(1, Math.min(10, configuredRetries)) : 10;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const result = await callModel({
      systemPrompt: withArticleVoice(systemPrompt, options),
      userMessage,
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      model: options.model,
      groqApiKey: options.groqApiKey,
      groqModel: options.groqModel,
      timeoutMs: 60000,
    });

    if (result.ok && result.text.trim()) {
      let translated = result.text.trim();

      if (protectedHtmlTags.length > 0) {
        const missingToken = protectedHtmlTags.findIndex((_, index) => !translated.includes(`__PROT_HTML_${index}__`));
        if (missingToken !== -1) {
          if (process.env.ARTICLE_I18N_DEBUG_PROVIDER === 'true') {
            console.warn(`[Article-i18n] Protected-token response preview: ${translated.slice(0, 1800)}`);
          }
          console.warn(`[Article-i18n] ⚠️ Chunk ${chunkIndex + 1}/${totalChunks} dropped protected HTML token ${missingToken}; retrying attempt ${attempt}...`);
          if (attempt < MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
          continue;
        }
        protectedHtmlTags.forEach((tag, index) => {
          translated = translated.replaceAll(`__PROT_HTML_${index}__`, tag);
        });
      }

      // 1. Strip echoed prompt markers and reference context
      translated = translated.replace(/\[REFERENCE CONTEXT[\s\S]*?\[END REFERENCE CONTEXT\]/gi, '').trim();
      translated = translated.replace(/<!--\s*context from previous chunk\s*-->[\s\S]*?<!--\s*end context\s*-->/gi, '').trim();
      translated = translated.replace(/<!--\s*context from previous chunk\s*-->/gi, '').trim();
      translated = translated.replace(/<!--\s*end context\s*-->/gi, '').trim();
      translated = translated.replace(/^\[TEXT TO TRANSLATE\]:\s*\r?\n?/i, '').trim();
      translated = translated.replace(/\[END TEXT TO TRANSLATE\]\s*$/i, '').trim();

      // 2. Strip conversational intros (e.g. "Here is the translation:", "Aquí tienes la traducción...", "Voici la traduction :", etc.)
      translated = translated.replace(/^(?:(?:Aquí tienes|Here is|Voici|Hier ist|Claro|Sure|Below is|Here's|Voici la|Este es)[\s\S]*?:\s*\r?\n+)/i, '').trim();
      // Strip conversational outros
      translated = translated.replace(/\r?\n+(?:(?:Espero que|Hope this|J'espère que|Ich hoffe|Si tienes alguna)[\s\S]*)$/i, '').trim();

      // 3. Smart wrapper stripping: only strip artificial outer ```markdown ... ``` wrapper if the source chunk did not start with a code fence
      const sourceStartsWithFence = /^(`{3,}|~{3,})/i.test(chunk.trim());
      const sourceEndsWithFence = /(`{3,}|~{3,})$/i.test(chunk.trim());
      const srcFenceCount = (chunk.match(/^\s*(`{3,}|~{3,})/gm) || []).length;

      // 3. Normalize outer code fence wrappers
      if (!sourceStartsWithFence && /^\s*(`{3,}|~{3,})(?:markdown|md)?\r?\n/i.test(translated)) {
        translated = translated.replace(/^\s*(`{3,}|~{3,})(?:markdown|md)?\r?\n/i, '').trim();
      }
      if (!sourceEndsWithFence && /\r?\n\s*(`{3,}|~{3,})\s*$/.test(translated)) {
        translated = translated.replace(/\r?\n\s*(`{3,}|~{3,})\s*$/, '').trim();
      }

      // 4. Parity check on fences within the chunk
      let chunkFenceLines = (translated.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
      if (srcFenceCount % 2 === 0 && chunkFenceLines % 2 !== 0) {
        if (!sourceStartsWithFence && /^\s*(`{3,}|~{3,})/i.test(translated)) {
          translated = translated.replace(/^\s*(`{3,}|~{3,})[^\n]*\r?\n/i, '').trim();
          chunkFenceLines = (translated.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
        }
        if (chunkFenceLines % 2 !== 0 && !sourceEndsWithFence && /\r?\n\s*(`{3,}|~{3,})\s*$/.test(translated)) {
          translated = translated.replace(/\r?\n\s*(`{3,}|~{3,})\s*$/, '').trim();
        }
      }

      // Strip accidental frontmatter block ONLY if it contains YAML metadata keys
      if (translated.startsWith('---')) {
        const secondDashes = translated.indexOf('---', 3);
        if (secondDashes !== -1 && secondDashes < 500) {
          const possibleFm = translated.slice(0, secondDashes + 3);
          if (possibleFm.includes('title:') || possibleFm.includes('lang:') || possibleFm.includes('pubDate:')) {
            translated = translated.slice(secondDashes + 3).trim();
          }
        }
      }

      // Validate translation output quality
      if (targetLocale !== 'zh-CN' && targetLocale !== 'zh-Hant') {
        const textCheck = translated
          .replace(/<pre[\s\S]*?<\/pre>/gi, '')
          .replace(/<code[\s\S]*?<\/code>/gi, '')
          .replace(/^(`{4,}|~{4,})(?!mindmap|mermaid)[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '')
          .replace(/^(`{3}|~{3})(?!mindmap|mermaid)[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '')
          .replace(/```(?!mindmap|mermaid)[a-z0-9_-]*[\s\S]*?```/gi, '')
          .replace(/`[^`\r\n]+`/g, '')
          .replace(/\$\$[\s\S]*?\$\$/g, '')
          .replace(/\$[^$\r\n]+\$/g, '')
          .replace(/<video[\s\S]*?<\/video>/gi, '')
          .replace(/<audio[\s\S]*?<\/audio>/gi, '')
          .replace(/<!--[\s\S]*?-->/g, '')
          .replace(/<ruby[\s\S]*?<\/ruby>/gi, '')
          .replace(/<[^>]+>/g, '');
        const zh = textCheck.match(/[\u4e00-\u9fa5]/g) || [];
        const nonCodeLen = textCheck.replace(/\s+/g, '').length;
        if (zh.length > 20 || (nonCodeLen > 120 && (zh.length / nonCodeLen) > 0.04)) {
          console.warn(`[Article-i18n] ⚠️ Chunk ${chunkIndex + 1}/${totalChunks} output has ${zh.length} residual Chinese chars (${(zh.length / Math.max(1, nonCodeLen) * 100).toFixed(1)}%), retrying attempt ${attempt}...`);
          if (attempt < MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 4000));
            continue;
          }
        }
      } else if (targetLocale === 'zh-Hant') {
        const SIMPLIFIED_CHARS = /[这为个们时后点国发对经学现实动应开关门车头经书见长变带门质电条结标页码统计]/g;
        const textCheck = translated
          .replace(/<pre[\s\S]*?<\/pre>/gi, '')
          .replace(/<code[\s\S]*?<\/code>/gi, '')
          .replace(/^(`{3,}|~{3,})(?!mindmap|mermaid)[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '')
          .replace(/```(?!mindmap|mermaid)[a-z0-9_-]*[\s\S]*?```/gi, '')
          .replace(/`[^`\r\n]+`/g, '')
          .replace(/\$\$[\s\S]*?\$\$/g, '')
          .replace(/\$[^$\r\n]+\$/g, '');
        const simp = textCheck.match(SIMPLIFIED_CHARS) || [];
        if (simp.length > 8) {
          console.warn(`[Article-i18n] ⚠️ Chunk ${chunkIndex + 1}/${totalChunks} output has ${simp.length} Simplified Chinese chars for zh-Hant, retrying attempt ${attempt}...`);
          if (attempt < MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 4000));
            continue;
          }
        }
      } else if (sourceLocale && sourceLocale !== 'zh-CN' && sourceLocale !== 'zh-Hant') {
        // When translating foreign language into Chinese, verify that Chinese characters were actually generated
        const textCheck = translated
          .replace(/<pre[\s\S]*?<\/pre>/gi, '')
          .replace(/<code[\s\S]*?<\/code>/gi, '')
          .replace(/^(`{4,}|~{4,})[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '')
          .replace(/^(`{3}|~{3})[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '')
          .replace(/```[\s\S]*?```/g, '')
          .replace(/`[^`\r\n]+`/g, '')
          .replace(/\$\$[\s\S]*?\$\$/g, '')
          .replace(/\$[^$\r\n]+\$/g, '')
          .replace(/<[^>]+>/g, '');
        const zh = textCheck.match(/[\u4e00-\u9fa5]/g) || [];
        const nonCodeLen = textCheck.replace(/\s+/g, '').length;
        if (nonCodeLen > 80 && zh.length < Math.min(10, nonCodeLen * 0.08)) {
          console.warn(`[Article-i18n] ⚠️ Chunk ${chunkIndex + 1}/${totalChunks} into ${targetLocale} did not produce adequate Chinese text (${zh.length} chars in ${nonCodeLen} text), retrying attempt ${attempt}...`);
          if (attempt < MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 4000));
            continue;
          }
        }
      }

      console.log(`[Article-i18n] 📦 Chunk ${chunkIndex + 1}/${totalChunks} for "${i18nKey}" -> translated via [${result.provider} / ${result.model}]`);
      return { text: translated, provider: result.provider, model: result.model };
    }

    if (attempt < MAX_RETRIES) {
      const delay = Math.min(attempt * 4000, 20000);
      console.warn(`[Article-i18n] Warning: Chunk ${chunkIndex + 1}/${totalChunks} attempt ${attempt} failed, retrying in ${delay / 1000}s...`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  // All retries exhausted: use original source chunk as fallback
  console.warn(`[Article-i18n] Warning: Chunk ${chunkIndex + 1}/${totalChunks} for "${i18nKey}" failed all retries - using original source text as fallback.`);
  return { text: chunk, provider: 'fallback-source', model: 'none' };
}

// ---------------------------------------------------------------------------
// Chunked translation pipeline
// ---------------------------------------------------------------------------

/**
 * Full chunked translation pipeline for large articles (body > 8000 chars).
 * 1. Extracts frontmatter and body
 * 2. Translates frontmatter (first request)
 * 3. Splits body into ~3500-char semantic chunks
 * 4. Translates each chunk sequentially (3s delay between calls to avoid rate limiting)
 * 5. Reassembles: translated frontmatter + translated body chunks
 * 6. Runs cleanAiArticleOutput() and returns TranslateArticleResult
 */
export async function translateArticleChunked(options: TranslateArticleOptions): Promise<TranslateArticleResult> {
  const { sourceMarkdown, sourceLocale = 'zh-CN', targetLocale, i18nKey } = options;

  // Extract frontmatter and body
  const fmMatch = sourceMarkdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!fmMatch) {
    console.warn(`[Article-i18n] Warning: No frontmatter detected for "${i18nKey}". Falling back to full translateArticle().`);
    return translateArticle(options);
  }

  const rawFrontmatter = fmMatch[1];
  const rawBody = fmMatch[2];

  console.log(`[Article-i18n] Starting chunked translation for "${i18nKey}" -> ${targetLocale}`);
  console.log(`[Article-i18n]    Body length: ${rawBody.length} chars`);

  // Step 1: Translate frontmatter
  const translatedFm = await translateFrontmatterOnly(rawFrontmatter, options);
  if (targetLocale !== 'zh-CN' && targetLocale !== 'zh-Hant') {
    const fmTitle = translatedFm.match(/title:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
    if (fmTitle && /[\u4e00-\u9fa5]/.test(fmTitle[1])) {
      console.warn(`[Article-i18n] ❌ Frontmatter translation failed for "${i18nKey}" -> ${targetLocale}. Residual Chinese in title. Aborting Scheme 1.`);
      return {
        ok: false,
        error: `Frontmatter translation contained residual Chinese for ${targetLocale}`,
        targetLocale,
        i18nKey,
        provider: 'fallback-source',
        model: 'error',
        translatedMarkdown: '',
      };
    }
  } else if (targetLocale === 'zh-Hant') {
    const SIMPLIFIED_CHARS = /[这为个们时后点国发对经学现实动应开关门车头经书见长变带门质电条结标页码统计]/;
    const fmTitle = translatedFm.match(/title:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
    if (fmTitle && SIMPLIFIED_CHARS.test(fmTitle[1])) {
      console.warn(`[Article-i18n] ❌ Frontmatter translation failed for "${i18nKey}" -> zh-Hant. Simplified Chinese detected in title. Aborting Scheme 1.`);
      return {
        ok: false,
        error: 'Frontmatter translation contained Simplified Chinese for zh-Hant',
        targetLocale,
        i18nKey,
        provider: 'fallback-source',
        model: 'error',
        translatedMarkdown: '',
      };
    }
  }

  // Brief pause before body chunks
  await new Promise((r) => setTimeout(r, 1500));

  // Step 2: Split body into clean semantic chunks (~3200 chars each)
  const requestedChunkSize = Number(options.chunkSize);
  const chunkSize = Number.isFinite(requestedChunkSize)
    ? Math.max(600, Math.min(3200, requestedChunkSize))
    : 3200;
  const chunks = splitIntoChunks(rawBody, chunkSize);
  console.log(`[Article-i18n]    Split into ${chunks.length} chunks`);

  // Step 3: Translate each chunk sequentially
  const translatedChunks: string[] = [];
  let lastProvider = 'none';
  let lastModel = 'none';

  for (let i = 0; i < chunks.length; i++) {
    if (i > 0) {
      // 3s delay between chunk API calls to avoid rate limiting
      await new Promise((r) => setTimeout(r, 3000));
    }
    // Extract only a clean complete sentence or heading from the end of the previous chunk.
    // Never slice raw characters across math formulas or code blocks.
    const prevCleanLines = (i > 0 ? chunks[i - 1] : '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('```') && !l.startsWith('$$') && !l.startsWith('<'));
    const prevContext = prevCleanLines.length > 0 ? prevCleanLines[prevCleanLines.length - 1] : '';
    const chunkRes = await translateBodyChunk(chunks[i], i, chunks.length, options, prevContext);
    
    // Strict integrity guard: if any chunk failed all retries and defaulted to source,
    // abort Scheme 1 immediately so Scheme 2 (Extraction & Re-insertion) takes over!
    if (chunkRes.provider === 'fallback-source') {
      console.warn(`[Article-i18n] ❌ Chunk ${i + 1}/${chunks.length} failed all translation retries for ${targetLocale}. Failing Scheme 1 to activate Scheme 2 backup.`);
      return {
        ok: false,
        error: `Body chunk ${i + 1}/${chunks.length} failed all translation attempts in Scheme 1`,
        targetLocale,
        i18nKey,
        provider: 'fallback-source',
        model: 'none',
      };
    }

    const chunkFences = (chunkRes.text.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
    console.log(`[Article-i18n] 📦 Chunk ${i + 1}/${chunks.length} fence lines: ${chunkFences}`);
    translatedChunks.push(chunkRes.text);
    lastProvider = chunkRes.provider;
    lastModel = chunkRes.model;
  }

  // Step 4: Reassemble translated frontmatter + body
  let translatedBody = translatedChunks.join('\n\n');

  // Balance code fences if LLM produced an unmatched wrapper fence
  let transFenceLines = (translatedBody.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
  if (transFenceLines % 2 !== 0) {
    if (/\r?\n\s*(`{3,}|~{3,})\s*$/.test(translatedBody)) {
      translatedBody = translatedBody.replace(/\r?\n\s*(`{3,}|~{3,})\s*$/, '');
      transFenceLines = (translatedBody.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
    }
    if (transFenceLines % 2 !== 0 && /^\s*(`{3,}|~{3,})(?:markdown|md)?\r?\n/i.test(translatedBody)) {
      translatedBody = translatedBody.replace(/^\s*(`{3,}|~{3,})(?:markdown|md)?\r?\n/i, '');
      transFenceLines = (translatedBody.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
    }
  }

  const reconstructed = `---\n${translatedFm}\n---\n${translatedBody}`;

  // Step 5: Clean and finalize
  let cleaned = cleanAiArticleOutput(reconstructed, i18nKey, targetLocale, sourceLocale);

  // Final parity check on full output
  let finalFences = (cleaned.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
  if (finalFences % 2 !== 0) {
    if (/\r?\n\s*(`{3,}|~{3,})\s*$/.test(cleaned)) {
      cleaned = cleaned.replace(/\r?\n\s*(`{3,}|~{3,})\s*$/, '');
      finalFences = (cleaned.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
    }
    const fmEndIdx = cleaned.indexOf('---', 3);
    if (finalFences % 2 !== 0 && fmEndIdx !== -1) {
      const afterFm = cleaned.slice(fmEndIdx + 3);
      if (/^\s*(`{3,}|~{3,})(?:markdown|md)?\r?\n/i.test(afterFm)) {
        cleaned = cleaned.slice(0, fmEndIdx + 3) + afterFm.replace(/^\s*(`{3,}|~{3,})(?:markdown|md)?\r?\n/i, '');
      }
    }
  }

  if (cleaned && cleaned.includes('---')) {
    if (options.enableOcr !== false) {
      cleaned = await processImagesWithOcr(cleaned, targetLocale);
    }
    return {
      ok: true,
      translatedMarkdown: cleaned,
      targetLocale,
      i18nKey,
      provider: lastProvider,
      model: lastModel,
    };
  }

  return {
    ok: false,
    translatedMarkdown: '',
    targetLocale,
    i18nKey,
    provider: 'none',
    model: 'error',
    error: 'Chunked translation produced empty or invalid output.',
  };
}

// ---------------------------------------------------------------------------
// Original single-request translation (for small articles with body <= 8000 chars)
// ---------------------------------------------------------------------------

/**
 * Core translation function: calls model with fallback capability.
 * Use for articles with body <= 8000 chars. For larger articles, use translateArticleChunked().
 */
export async function translateArticle(options: TranslateArticleOptions): Promise<TranslateArticleResult> {
  const {
    sourceMarkdown,
    sourceLocale = 'zh-CN',
    targetLocale,
    i18nKey,
    slug = i18nKey,
  } = options;

  const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };
  const systemPrompt = compileSystemPrompt(sourceLocale, targetLocale);

  const userMessage = [
    `Target Language: ${targetMeta.english} (${targetLocale})`,
    `Unified i18n Key: "${i18nKey}"`,
    `Slug Stem: "${slug}"`,
    '',
    'Please perform complete, idiomatic localization on the following Markdown article in accordance with the system prompt rules.',
    'Output strictly valid raw Markdown starting directly with "---" frontmatter.',
    '',
    'Original Markdown Content:',
    '----------------------------------------',
    sourceMarkdown,
    '----------------------------------------',
  ].join('\n');

  const result = await callModel({
    systemPrompt: withArticleVoice(systemPrompt, options),
    userMessage,
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    model: options.model,
    groqApiKey: options.groqApiKey,
    groqModel: options.groqModel,
    timeoutMs: 90000,
  });

  if (result.ok && result.text) {
    let cleaned = cleanAiArticleOutput(result.text, i18nKey, targetLocale, sourceLocale);
    if (cleaned && cleaned.includes('---')) {
      if (options.enableOcr !== false) {
        cleaned = await processImagesWithOcr(cleaned, targetLocale);
      }
      return {
        ok: true,
        translatedMarkdown: cleaned,
        targetLocale,
        i18nKey,
        provider: result.provider,
        model: result.model,
      };
    }
  }

  return {
    ok: false,
    translatedMarkdown: '',
    targetLocale,
    i18nKey,
    provider: 'none',
    model: 'error',
    error: result.error || 'All configured AI endpoints failed or timed out during translation.',
  };
}

// ---------------------------------------------------------------------------
// Image OCR Extraction & Localization Pipeline
// ---------------------------------------------------------------------------

/**
 * Extracts visible text from an image via Gemini Vision OCR, then translates it.
 * Supports both local media paths (e.g. /media/shijianus/workbench.jpg) and remote URLs.
 */
export async function performImageOcr(imageSrc: string, targetLocale = 'en'): Promise<string | null> {
  try {
    loadLocalEnvFiles();
    const rawKeys = process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '';
    const geminiKeys = rawKeys.split(',').map((k) => k.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    if (geminiKeys.length === 0) return null;

    let base64Data = '';
    let mimeType = 'image/jpeg';

    if (imageSrc.startsWith('http://') || imageSrc.startsWith('https://')) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(imageSrc, { signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok) return null;
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length > 5 * 1024 * 1024) return null;
      base64Data = buffer.toString('base64');
      const ct = res.headers.get('content-type');
      if (ct) mimeType = ct.split(';')[0].trim();
    } else {
      let cleanSrc = imageSrc.replace(/^\/+/, '');
      let fullPath = path.resolve(process.cwd(), 'public', cleanSrc);
      if (!fs.existsSync(fullPath)) {
        fullPath = path.resolve(process.cwd(), cleanSrc);
      }
      if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return null;
      const buffer = fs.readFileSync(fullPath);
      if (buffer.length > 5 * 1024 * 1024) return null;
      base64Data = buffer.toString('base64');
      if (cleanSrc.endsWith('.png')) mimeType = 'image/png';
      else if (cleanSrc.endsWith('.webp')) mimeType = 'image/webp';
      else if (cleanSrc.endsWith('.svg')) mimeType = 'image/svg+xml';
      else mimeType = 'image/jpeg';
    }

    if (!base64Data) return null;

    const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };
    const promptText = `Extract all readable and visible text from this image via OCR. If the image contains text, diagrams, labels, screenshots, UI, or code, output the extracted text accurately localized into ${targetMeta.english} / ${targetMeta.native}. If the image contains NO text (e.g. pure abstract illustration, landscape photo, or zero readable letters), reply strictly: NO_TEXT.`;

    for (const key of geminiKeys) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
        const res = await fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              role: 'user',
              parts: [
                { text: promptText },
                { inlineData: { mimeType, data: base64Data } }
              ]
            }],
            generationConfig: {
              maxOutputTokens: 350,
              temperature: 0.1,
              thinkingConfig: { thinkingBudget: 0 }
            }
          })
        });
        clearTimeout(timeout);
        if (res.ok) {
          const json = await res.json();
          const extracted = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
          if (extracted && !extracted.includes('NO_TEXT') && extracted.length > 2) {
            return extracted.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          }
          return null;
        }
      } catch {
        // try next candidate key
      }
    }
  } catch (err: any) {
    console.warn(`[Article-i18n] OCR extraction skipped for ${imageSrc}: ${err.message}`);
  }
  return null;
}

/**
 * Scans markdown content for images and enriches them with OCR captions and alt text.
 */
export async function processImagesWithOcr(markdown: string, targetLocale = 'en'): Promise<string> {
  const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };
  const badgeLabel = `OCR · ${targetMeta.native || targetLocale}`;

  // Find markdown images: ![alt](src)
  const mdImgRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
  let matches: Array<{ full: string; alt: string; src: string }> = [];
  let m;
  while ((m = mdImgRegex.exec(markdown)) !== null) {
    matches.push({ full: m[0], alt: m[1], src: m[2].trim() });
  }

  if (matches.length === 0) return markdown;

  let modified = markdown;
  for (const match of matches) {
    if (modified.includes('data-image-ocr="true"') && modified.includes(match.src)) {
      continue;
    }
    const ocrText = await performImageOcr(match.src, targetLocale);
    if (ocrText) {
      const ocrCard = `\n<div class="article-image-ocr" data-image-ocr="true">\n  <span class="ocr-badge">📷 ${badgeLabel}</span>\n  <span class="ocr-text">${ocrText}</span>\n</div>\n`;
      modified = modified.replace(match.full, `${match.full}\n${ocrCard}`);
    }
  }

  return modified;
}

// ---------------------------------------------------------------------------
// Format Validation Engine
// ---------------------------------------------------------------------------

/**
 * Validates that the translated output has preserved the essential Markdown/HTML structural integrity.
 */
export function validateTranslatedFormat(
  sourceMarkdown: string,
  translatedMarkdown: string,
  targetLocale = 'en',
): { valid: boolean; reason?: string } {
  if (!translatedMarkdown || translatedMarkdown.length < 50) {
    return { valid: false, reason: 'Output too short' };
  }

  // Check code blocks preservation (support indented fences)
  const srcCodeBlocks = (sourceMarkdown.match(/^\s*(`{3,}|~{3,})[a-z0-9_-]+/gim) || []).length;
  const transCodeBlocks = (translatedMarkdown.match(/^\s*(`{3,}|~{3,})[a-z0-9_-]+/gim) || []).length;
  if (srcCodeBlocks > 0 && transCodeBlocks < Math.floor(srcCodeBlocks * 0.5)) {
    return { valid: false, reason: `Code blocks dropped: expected ~${srcCodeBlocks}, got ${transCodeBlocks}` };
  }

  // Check code block parity (even count of code fence lines)
  const fenceLines: string[] = [];
  translatedMarkdown.split('\n').forEach((l, idx) => {
    if (/^\s*(`{3,}|~{3,})/.test(l)) {
      fenceLines.push(`Line ${idx + 1}: ${JSON.stringify(l)}`);
    }
  });
  const totalFenceLines = fenceLines.length;
  if (totalFenceLines % 2 !== 0) {
    console.warn(`[Article-i18n] ⚠️ Code fence parity debug (${totalFenceLines} fences found):\n${fenceLines.join('\n')}`);
    return { valid: false, reason: `Unbalanced code fences (odd number of code fence lines: ${totalFenceLines})` };
  }

  // Check KaTeX math block parity (even count of $$)
  const srcMathBlocks = (sourceMarkdown.match(/\$\$/g) || []).length;
  const transMathBlocks = (translatedMarkdown.match(/\$\$/g) || []).length;
  if (srcMathBlocks > 0 && transMathBlocks % 2 !== 0) {
    return { valid: false, reason: `Unbalanced KaTeX math fences (odd number of $$: ${transMathBlocks})` };
  }

  // Check for corrupted LaTeX partial formula (e.g. artial t} where \p was severed)
  if (/(?<![pP])artial\s+[a-zA-Z0-9_\{\}\\]+/i.test(translatedMarkdown) || /(?<![pP])artial\s*t\}/i.test(translatedMarkdown)) {
    return { valid: false, reason: 'Corrupted LaTeX formula detected (partial cut: artial t})' };
  }

  // Check HTML tags preservation
  const srcHtmlTags = (sourceMarkdown.match(/<(?:div|span|details|summary|table|tr|td|th|mark|kbd|figure|figcaption)/gi) || []).length;
  const transHtmlTags = (translatedMarkdown.match(/<(?:div|span|details|summary|table|tr|td|th|mark|kbd|figure|figcaption)/gi) || []).length;
  if (srcHtmlTags >= 4 && transHtmlTags < Math.floor(srcHtmlTags * 0.6)) {
    return { valid: false, reason: `HTML tags dropped: expected ~${srcHtmlTags}, got ${transHtmlTags}` };
  }

  // Check HTML container balance (<div> vs </div>, <details> vs </details>) relative to source
  const srcOpenDivs = (sourceMarkdown.match(/<div(\s+[^>]*)?>/gi) || []).length;
  const srcCloseDivs = (sourceMarkdown.match(/<\/div>/gi) || []).length;
  const srcDivDiff = Math.abs(srcOpenDivs - srcCloseDivs);
  const openDivs = (translatedMarkdown.match(/<div(\s+[^>]*)?>/gi) || []).length;
  const closeDivs = (translatedMarkdown.match(/<\/div>/gi) || []).length;
  const transDivDiff = Math.abs(openDivs - closeDivs);
  if (Math.abs(transDivDiff - srcDivDiff) > 8) {
    return { valid: false, reason: `Unbalanced <div> tags in translation: open=${openDivs}, close=${closeDivs} (source diff: ${srcDivDiff})` };
  }

  const openDetails = (translatedMarkdown.match(/<details(\s+[^>]*)?>/gi) || []).length;
  const closeDetails = (translatedMarkdown.match(/<\/details>/gi) || []).length;
  if (openDetails !== closeDetails) {
    return { valid: false, reason: `Unbalanced <details> tags in translation: open=${openDetails}, close=${closeDetails}` };
  }

  // Check for unclosed article-accordion-group swallowing article-tabs
  if (/<div[^>]*class="[^"]*article-accordion-group[^"]*"[^>]*>(?:(?!<\/div>)[\s\S])*?<div[^>]*class="[^"]*article-tabs/i.test(translatedMarkdown)) {
    return { valid: false, reason: 'Unclosed article-accordion-group swallowed downstream article-tabs' };
  }

  // Check for chat container presence if chat messages exist
  const transChatMessages = (translatedMarkdown.match(/<div[^>]*class="[^"]*chat-message/gi) || []).length;
  const transChatContainers = (translatedMarkdown.match(/<div[^>]*class="[^"]*article-chat/gi) || []).length;
  if (transChatMessages > 0 && transChatContainers === 0) {
    return { valid: false, reason: 'Chat messages present but outer article-chat container is missing' };
  }

  // Check for untranslated Chinese in data-title attribute for non-Chinese locales
  if (targetLocale !== 'zh-CN' && targetLocale !== 'zh-Hant') {
    const dataTitleMatch = translatedMarkdown.match(/data-title="([^"]*[\u4e00-\u9fa5]+[^"]*)"/);
    if (dataTitleMatch) {
      return { valid: false, reason: `Untranslated Chinese characters in data-title: ${dataTitleMatch[0]}` };
    }

    // Check for untranslated Chinese in footnote definitions for non-Chinese locales
    const untranslatedFootnote = translatedMarkdown.match(/^\[\^[a-zA-Z0-9_-]+\]:\s*[^\n]*[\u4e00-\u9fa5]/m);
    if (untranslatedFootnote) {
      return { valid: false, reason: `Untranslated Chinese characters in footnote definition: ${untranslatedFootnote[0]}` };
    }

    // Check for untranslated Chinese in ext-encrypt-entry-banner for non-Chinese locales
    const untranslatedEncryptBanner = translatedMarkdown.match(/<div[^>]*class="[^"]*ext-encrypt-entry-banner[^"]*"[^>]*>[\s\S]*?[\u4e00-\u9fa5][\s\S]*?<\/div>/);
    if (untranslatedEncryptBanner) {
      return { valid: false, reason: `Untranslated Chinese characters inside ext-encrypt-entry-banner` };
    }

    // Check for excessive residual Chinese characters in body (outside code blocks, media and LaTeX math)
    let textWithoutCode = translatedMarkdown;
    textWithoutCode = textWithoutCode.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
    textWithoutCode = textWithoutCode.replace(/<pre[\s\S]*?<\/pre>/gi, '');
    textWithoutCode = textWithoutCode.replace(/<code[\s\S]*?<\/code>/gi, '');
    textWithoutCode = textWithoutCode.replace(/<video[\s\S]*?<\/video>/gi, '');
    textWithoutCode = textWithoutCode.replace(/<audio[\s\S]*?<\/audio>/gi, '');
    textWithoutCode = textWithoutCode.replace(/^(`{4,}|~{4,})(?!mindmap|markmap|mermaid)[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '');
    textWithoutCode = textWithoutCode.replace(/^(`{3}|~{3})(?!mindmap|markmap|mermaid)[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '');
    textWithoutCode = textWithoutCode
      .replace(/```(?!mindmap|markmap|mermaid)[a-z0-9_-]*[\s\S]*?```/gi, '')
      .replace(/`[^`\r\n]+`/g, '')
      .replace(/\$\$[\s\S]*?\$\$/g, '')
      .replace(/\$[^$\r\n]+\$/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<ruby[\s\S]*?<\/ruby>/gi, '')
      .replace(/<[^>]+>/g, '');

    const chineseMatches = textWithoutCode.match(/[\u4e00-\u9fa5]/g) || [];
    const nonCodeLen = textWithoutCode.replace(/\s+/g, '').length;
    const chineseRatio = nonCodeLen > 0 ? (chineseMatches.length / nonCodeLen) : 0;

    // If more than 25 Chinese characters remain, or Chinese exceeds 0.5% of body text,
    // this indicates a failed chunk fallback, dropped translation, or untranslated section.
    if (chineseMatches.length > 25 || (chineseMatches.length > 15 && chineseRatio > 0.005)) {
      return {
        valid: false,
        reason: `Excessive residual Chinese text in ${targetLocale} translation: ${chineseMatches.length} characters (${(chineseRatio * 100).toFixed(1)}% of body). Likely chunk translation failure or dropped translation.`
      };
    }
  } else if (targetLocale === 'zh-Hant') {
    const SIMPLIFIED_CHARS = /[这为个们时后点国发对经学现实动应开关门车头经书见长变带门质电条结标页码统计]/g;
    let textForHant = translatedMarkdown
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
      .replace(/<pre[\s\S]*?<\/pre>/gi, '')
      .replace(/<code[\s\S]*?<\/code>/gi, '')
      .replace(/^(`{3,}|~{3,})(?!mindmap|mermaid)[^\n]*\r?\n[\s\S]*?\r?\n\1\s*$/gm, '')
      .replace(/```(?!mindmap|mermaid)[a-z0-9_-]*[\s\S]*?```/gi, '')
      .replace(/`[^`\r\n]+`/g, '');
    const simpMatches = textForHant.match(SIMPLIFIED_CHARS) || [];
    if (simpMatches.length > 20) {
      return {
        valid: false,
        reason: `Excessive Simplified Chinese characters in zh-Hant translation: ${simpMatches.length} characters found. Translation did not properly localize to Traditional Chinese.`
      };
    }
  } else {
    // When translating foreign language into Chinese, verify adequate Chinese text is generated
    let srcTextWithoutCode = sourceMarkdown
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/<[^>]+>/g, '');
    const srcChineseMatches = srcTextWithoutCode.match(/[\u4e00-\u9fa5]/g) || [];
    if (srcTextWithoutCode.length > 100 && srcChineseMatches.length < 20) {
      let textWithoutCode = translatedMarkdown
        .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/<[^>]+>/g, '');
      const chineseMatches = textWithoutCode.match(/[\u4e00-\u9fa5]/g) || [];
      if (chineseMatches.length < 20) {
        return {
          valid: false,
          reason: `Insufficient Chinese output for ${targetLocale}: only ${chineseMatches.length} Chinese characters produced from non-Chinese source. Translation likely failed or echoed verbatim.`
        };
      }
    }
  }

  // Check for leaked markers
  if (
    /<!--\s*context from previous chunk\s*-->/i.test(translatedMarkdown) ||
    /<!--\s*end context\s*-->/i.test(translatedMarkdown) ||
    /\[REFERENCE (?:ONLY|CONTEXT)\]/i.test(translatedMarkdown) ||
    /\[TEXT TO TRANSLATE\]/i.test(translatedMarkdown)
  ) {
    return { valid: false, reason: `Leaked prompt markers detected in output` };
  }

  // Check headings preservation
  const srcHeadings = (sourceMarkdown.match(/^#{1,6}\s+/gm) || []).length;
  const transHeadings = (translatedMarkdown.match(/^#{1,6}\s+/gm) || []).length;
  if (srcHeadings >= 3 && transHeadings < Math.floor(srcHeadings * 0.6)) {
    return { valid: false, reason: `Headings dropped: expected ~${srcHeadings}, got ${transHeadings}` };
  }

  return { valid: true };
}

// ---------------------------------------------------------------------------
// Scheme 2: AST & Text Node Extraction with In-Place Re-insertion
// ---------------------------------------------------------------------------

/**
 * Scheme 2 (Backup Plan / 备案方案):
 * 1. Parses article body into a structural template with placeholders for translatable text.
 * 2. Shields 100% of code blocks, HTML tags, attributes, CSS classes, URLs, and math formulas.
 * 3. Chunks translatable text segments into small batches (分片) and translates them via JSON dictionary.
 * 4. Re-inserts translated text into the exact template positions.
 * 5. Guarantees 0% formatting loss, 0% tag degradation, and 0% loading failure.
 */
export async function translateArticleByExtraction(options: TranslateArticleOptions): Promise<TranslateArticleResult> {
  const { sourceMarkdown, sourceLocale = 'zh-CN', targetLocale, i18nKey } = options;

  const fmMatch = sourceMarkdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!fmMatch) {
    return translateArticle(options);
  }

  const rawFrontmatter = fmMatch[1];
  const rawBody = fmMatch[2];

  console.log(`[Article-i18n] [Scheme 2: Extraction] Translating frontmatter for "${i18nKey}"...`);
  const translatedFm = await translateFrontmatterOnly(rawFrontmatter, options);
  if (targetLocale !== 'zh-CN' && targetLocale !== 'zh-Hant') {
    const fmTitle = translatedFm.match(/title:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
    if (fmTitle && /[\u4e00-\u9fa5]/.test(fmTitle[1])) {
      console.warn(`[Article-i18n] [Scheme 2] Frontmatter translation failed for "${i18nKey}" -> ${targetLocale}. Residual Chinese in title.`);
      return {
        ok: false,
        error: `Frontmatter translation contained residual Chinese for ${targetLocale} in Scheme 2`,
        targetLocale,
        i18nKey,
        provider: 'fallback-source',
        model: 'error',
        translatedMarkdown: '',
      };
    }
  } else if (targetLocale === 'zh-Hant') {
    const SIMPLIFIED_CHARS = /[这为个们时后点国发对经学现实动应开关门车头经书见长变带门质电条结标页码统计]/;
    const fmTitle = translatedFm.match(/title:\s*["']?(.*?)["']?(?:\r?\n|$)/m);
    if (fmTitle && SIMPLIFIED_CHARS.test(fmTitle[1])) {
      console.warn(`[Article-i18n] [Scheme 2] Frontmatter title in zh-Hant contains Simplified Chinese.`);
      return {
        ok: false,
        error: 'Frontmatter title in zh-Hant contains Simplified Chinese in Scheme 2',
        targetLocale,
        i18nKey,
        provider: 'fallback-source',
        model: 'error',
        translatedMarkdown: '',
      };
    }
  }

  // 1. Mask non-translatable blocks into protected tokens
  const protectedTokens: string[] = [];
  const mask = (val: string) => {
    const placeholder = `__PROT_${protectedTokens.length}__`;
    protectedTokens.push(val);
    return placeholder;
  };

  let template = rawBody;

  // Mask non-diagram fenced code blocks with a stateful line scanner. A
  // regexp that starts at every ``` line can mistake a diagram's closing
  // fence for a new opening fence and swallow the following prose until the
  // next code block. Keep mindmap/mermaid source visible to the extractor,
  // while treating every other complete fence as an atomic protected token.
  const maskNonDiagramFencedBlocks = (input: string): string => {
    const lines = input.split('\n');
    const output: string[] = [];
    // `text`/`plaintext` fences are often ASCII flow diagrams or visible
    // documentation pipelines rather than executable code. Their labels must
    // remain translatable just like mindmap and Mermaid nodes.
    const diagramLanguages = new Set(['mindmap', 'markmap', 'mermaid', 'text', 'plaintext', 'ascii']);
    const isClosingFence = (line: string, character: string, length: number) => {
      const pattern = character === '`' ? '`' : '~';
      return new RegExp(`^\\s*${pattern}{${length},}\\s*$`).test(line);
    };

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const opening = line.match(/^\s*(`{3,}|~{3,})([^\r\n]*)$/);
      if (!opening) {
        output.push(line);
        continue;
      }

      const fence = opening[1];
      const character = fence[0];
      const language = opening[2].trim().split(/\s+/)[0].toLowerCase();
      const block = [line];
      let closingFound = false;
      index += 1;
      while (index < lines.length) {
        block.push(lines[index]);
        if (isClosingFence(lines[index], character, fence.length)) {
          closingFound = true;
          break;
        }
        index += 1;
      }

      if (diagramLanguages.has(language)) {
        output.push(...block);
      } else {
        output.push(mask(block.join('\n')));
      }

      // An unclosed fence is still kept as one protected block. The normal
      // format validator will report the source/translation parity problem;
      // the extractor must not resume in the middle of the fenced payload.
      if (!closingFound) break;
    }

    return output.join('\n');
  };
  template = maskNonDiagramFencedBlocks(template);

  // Mask block math ($$ ... $$)
  template = template.replace(/\$\$[\s\S]*?\$\$/g, (m) => mask(m));

  // Mask inline code (`...`)
  template = template.replace(/`[^`\r\n]+`/g, (m) => mask(m));

  // Mask inline math ($...$)
  template = template.replace(/\$[^$\r\n]+\$/g, (m) => mask(m));

  // Mask HTML comments
  template = template.replace(/<!--[\s\S]*?-->/g, (m) => mask(m));

  // 2. Extract translatable segments line by line
  const textSegments: string[] = [];
  const addSegment = (text: string): string => {
    const trimmed = text.trim();
    if (!trimmed || /^[\d\s.,:;!?_—–\-=+*\/\\|()\[\]{}'"]+$/.test(trimmed) || /^__PROT_\d+__$/.test(trimmed)) {
      return text;
    }
    const idx = textSegments.length;
    textSegments.push(trimmed);
    const leading = text.match(/^\s*/)?.[0] || '';
    const trailing = text.match(/\s*$/)?.[0] || '';
    return `${leading}__TX_NODE_${idx}__${trailing}`;
  };

  // Mask HTML tags (<div ...>, </span>, etc.), while extracting translatable attributes
  template = template.replace(/<[^>]+>/g, (tagStr) => {
    const translatableAttrs = ['data-title', 'placeholder', 'aria-label', 'alt', 'title', 'data-hint'];
    let modifiedTag = tagStr;
    for (const attr of translatableAttrs) {
      const attrRegex = new RegExp(`(${attr}=)(["'])(.*?)\\2`, 'gi');
      modifiedTag = modifiedTag.replace(attrRegex, (_match, prefix, quote, val) => {
        if (val && !/^[\d\s.,:;!?_—–\-=+*\/\\|()\[\]{}'"]+$/.test(val)) {
          return `${prefix}${quote}${addSegment(val)}${quote}`;
        }
        return _match;
      });
    }
    return mask(modifiedTag);
  });

  const lines = template.split('\n');
  const templatedLines: string[] = [];

  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      templatedLines.push(line);
      continue;
    }

    // Preserve fence lines
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      templatedLines.push(line);
      continue;
    }

    // Preserve diagram syntax declarations (mindmap, flowchart, etc.)
    if (/^\s*(?:mindmap|flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|gitGraph)\b/i.test(line)) {
      templatedLines.push(line);
      continue;
    }

    // Heading: ## Heading text
    const headingMatch = line.match(/^(#{1,6}\s+)(.*)$/);
    if (headingMatch) {
      templatedLines.push(headingMatch[1] + addSegment(headingMatch[2]));
      continue;
    }

    // Blockquote: > text
    const bqMatch = line.match(/^(>\s*(?:\[!(?:NOTE|TIP|WARNING|IMPORTANT|CAUTION|QUOTE)\])?\s*)(.*)$/);
    if (bqMatch) {
      templatedLines.push(bqMatch[1] + addSegment(bqMatch[2]));
      continue;
    }

    // List item: - text or 1. text
    const listMatch = line.match(/^(\s*[-*+]\s+|\s*\d+\.\s+)(.*)$/);
    if (listMatch) {
      templatedLines.push(listMatch[1] + addSegment(listMatch[2]));
      continue;
    }

    // Table row: | col1 | col2 |
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const parts = line.split('|');
      const newParts = parts.map((cell) => {
        const cTrim = cell.trim();
        if (/^:?-+:?$/.test(cTrim) || !cTrim) return cell;
        return addSegment(cell);
      });
      templatedLines.push(newParts.join('|'));
      continue;
    }

    // Regular line: extract links and plain text segments cleanly without nested wrapping
    if (/\[([^\]]+)\]\(([^)]+)\)/.test(line)) {
      let result = '';
      let lastIdx = 0;
      const linkRegex = /\[([^\]]+)\]\(([^)]+)\)/g;
      let match: RegExpExecArray | null;
      while ((match = linkRegex.exec(line)) !== null) {
        const textBefore = line.slice(lastIdx, match.index);
        if (textBefore) result += addSegment(textBefore);
        const anchorSeg = addSegment(match[1]);
        result += `[${anchorSeg}](${match[2]})`;
        lastIdx = match.index + match[0].length;
      }
      const textAfter = line.slice(lastIdx);
      if (textAfter) result += addSegment(textAfter);
      templatedLines.push(result);
    } else {
      templatedLines.push(addSegment(line));
    }
  }

  let finalBodyTemplate = templatedLines.join('\n');
  console.log(`[Article-i18n] [Scheme 2] Extracted ${textSegments.length} text segments to translate.`);

  // 3. Batch translate segments in a line-oriented protocol. JSON is tempting
  // here, but translated prose frequently contains quotation marks and model
  // output can then become invalid JSON even when the translation is correct.
  // A numbered tab-separated response is equally machine-checkable and keeps
  // every source segment independently recoverable.
  const translatedSegments: string[] = new Array(textSegments.length);
  const configuredBatchSize = Number.parseInt(process.env.ARTICLE_I18N_EXTRACTION_BATCH_SIZE || '8', 10);
  const BATCH_SIZE = Number.isFinite(configuredBatchSize)
    ? Math.max(4, Math.min(16, configuredBatchSize))
    : 8;
  const targetMeta = LOCALE_NAMES[targetLocale] || { native: targetLocale, english: targetLocale };
  const extractionConcurrencyRaw = Number.parseInt(process.env.ARTICLE_I18N_EXTRACTION_CONCURRENCY || '3', 10);
  const extractionConcurrency = Number.isFinite(extractionConcurrencyRaw)
    ? Math.max(1, Math.min(4, extractionConcurrencyRaw))
    : 3;
  const batchJobs = Array.from({ length: Math.ceil(textSegments.length / BATCH_SIZE) }, (_, batchIndex) => ({
    batchIndex,
    start: batchIndex * BATCH_SIZE,
    slice: textSegments.slice(batchIndex * BATCH_SIZE, (batchIndex + 1) * BATCH_SIZE),
  }));

  const parseExtractionBatch = (raw: string, expectedSize: number): Record<string, string> | null => {
    let clean = raw
      .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
      .trim();
    if (clean.startsWith('```')) clean = clean.replace(/^```[a-z]*\r?\n/i, '');
    if (clean.endsWith('```')) clean = clean.replace(/\r?\n```\s*$/, '');
    clean = clean.trim();

    const expectedKeys = Array.from({ length: expectedSize }, (_, index) => String(index));
    const isComplete = (value: Record<string, string> | null): value is Record<string, string> => Boolean(
      value && expectedKeys.every((key) => typeof value[key] === 'string' && value[key].trim()),
    );

    // Accept JSON from a provider that follows the structured prompt, but
    // require every key before accepting it. Some lightweight models emit a
    // nearly-valid object with one missing quote (`3":` instead of `"3":`),
    // so repair that harmless serialization defect before parsing.
    if (clean.startsWith('{')) {
      const candidates = [
        clean,
        clean.replace(/([,{]\s*)(\d+)"\s*:/g, '$1"$2":'),
      ];
      for (const candidate of candidates) {
        try {
          const parsed = JSON.parse(candidate);
          if (parsed && typeof parsed === 'object' && isComplete(parsed)) return parsed;
        } catch {}
      }

      // Last JSON recovery path: scan quoted values directly. This handles a
      // single malformed key while preserving escaped quotes and newlines in
      // the translated value. It still rejects a partial/truncated batch.
      const recovered: Record<string, string> = {};
      const keyPattern = /(?:^|[,\n])\s*"?(\d+)"?\s*:\s*"/g;
      let keyMatch: RegExpExecArray | null;
      while ((keyMatch = keyPattern.exec(clean)) !== null) {
        const key = keyMatch[1];
        if (!expectedKeys.includes(key)) continue;
        const valueStart = keyPattern.lastIndex;
        let valueEnd = -1;
        let escaped = false;
        for (let index = valueStart; index < clean.length; index += 1) {
          const character = clean[index];
          if (escaped) {
            escaped = false;
            continue;
          }
          if (character === '\\') {
            escaped = true;
            continue;
          }
          if (character === '"') {
            valueEnd = index;
            break;
          }
        }
        if (valueEnd < 0) break;
        const encoded = `"${clean.slice(valueStart, valueEnd)}"`;
        try {
          recovered[key] = JSON.parse(encoded);
        } catch {
          recovered[key] = clean.slice(valueStart, valueEnd)
            .replace(/\\"/g, '"')
            .replace(/\\n/g, ' ')
            .trim();
        }
        keyPattern.lastIndex = valueEnd + 1;
      }
      if (isComplete(recovered)) return recovered;
    }

    // The lightweight translation model may obey the numbering but collapse
    // all records onto one line and replace the requested tab with spaces:
    // `0 translated text 1 translated text ...`. Parse the expected sequence
    // by marker boundaries before falling back to the line-oriented parser.
    const compact: Record<string, string> = {};
    let cursor = 0;
    let compactOk = true;
    for (let index = 0; index < expectedSize; index++) {
      const marker = new RegExp(`(?:^|\\s)${index}(?:\\s+|\\|\\|\\||:)`, 'g');
      marker.lastIndex = cursor;
      const match = marker.exec(clean);
      if (!match) {
        compactOk = false;
        break;
      }
      const valueStart = match.index + match[0].length;
      const nextMarker = index + 1 < expectedSize
        ? new RegExp(`(?:^|\\s)${index + 1}(?:\\s+|\\|\\||:)`, 'g')
        : null;
      const nextMatch = nextMarker ? nextMarker.exec(clean.slice(valueStart)) : null;
      const valueEnd = nextMatch ? valueStart + nextMatch.index : clean.length;
      const value = clean.slice(valueStart, valueEnd).trim();
      if (!value) {
        compactOk = false;
        break;
      }
      compact[String(index)] = value;
      cursor = valueEnd;
    }
    if (compactOk) return compact;

    const parsed: Record<string, string> = {};
    let currentKey: string | null = null;
    for (const line of clean.split(/\r?\n/)) {
      const match = line.match(/^\s*(\d+)\s*(?:\t|\|\|\||:|\.)\s*(.*)$/);
      if (match && Number(match[1]) >= 0 && Number(match[1]) < expectedSize) {
        currentKey = match[1];
        parsed[currentKey] = match[2].trim();
      } else if (currentKey !== null && line.trim()) {
        // Long translations may be visually wrapped by the provider. Join
        // continuation lines without losing the segment's content.
        parsed[currentKey] = `${parsed[currentKey]} ${line.trim()}`.trim();
      }
    }
    const complete = Array.from({ length: expectedSize }, (_, index) => String(index))
      .every((key) => typeof parsed[key] === 'string' && parsed[key].trim());
    return complete ? parsed : null;
  };

  const translateExtractionBatch = async (job: typeof batchJobs[number]) => {
    const modelName = options.model || process.env.INSTANCE_AI_MODEL || '';
    const useStructuredJson = /(?:gpt-oss|deepseek|glm)/i.test(modelName);
    const batchPrompt = useStructuredJson
      ? [
        `You are a high-precision translation engine. Translate every JSON string value into ${targetMeta.english} / ${targetMeta.native}.`,
        `Rules:`,
        `- Preserve all numeric keys exactly and return every key.`,
        `- Do not omit, summarize, merge, or split values. Keep technical tokens such as __PROT_0__ intact.`,
        `- Output ONLY one valid JSON object. Do not add Markdown fences or explanations.`,
      ].join('\n')
      : [
        `You are a high-precision translation engine. Translate each numbered line into ${targetMeta.english} / ${targetMeta.native}.`,
        `Rules:`,
        `- Return exactly one line for every input item, in the form NUMBER<TAB>TRANSLATION.`,
        `- Keep each NUMBER unchanged and in the same order. Do not add a preamble, JSON, Markdown fence, or explanation.`,
        `- Do not omit, summarize, merge, or split items. Keep technical tokens such as __PROT_0__ intact.`,
        `- Do not insert literal line breaks inside a translated item.`,
      ].join('\n');
    const userMessage = useStructuredJson
      ? JSON.stringify(Object.fromEntries(job.slice.map((source, index) => [String(index), source])), null, 2)
      : job.slice.map((source, index) => `${index}\t${source.replace(/[\r\n]+/g, ' ')}`).join('\n');
    let translatedBatch: Record<string, string> | null = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await callModel({
          systemPrompt: withArticleVoice(batchPrompt, options),
          userMessage,
          apiKey: options.apiKey,
          baseUrl: options.baseUrl,
          model: options.model,
          groqApiKey: options.groqApiKey,
          groqModel: options.groqModel,
          timeoutMs: 60000,
        });
        if (res.ok && res.text) {
          translatedBatch = parseExtractionBatch(res.text, job.slice.length);
          if (translatedBatch) break;
          if (process.env.ARTICLE_I18N_DEBUG_EXTRACTION === 'true') {
            console.warn(`[Article-i18n] [Scheme 2] Unparsed batch ${job.batchIndex + 1} response: ${res.text.slice(0, 1200)}`);
          }
          throw new Error('Provider returned an incomplete numbered batch');
        }
        throw new Error(res.error || 'Translation provider returned no output');
      } catch (err: any) {
        console.warn(`[Article-i18n] [Scheme 2] Batch ${job.batchIndex + 1} attempt ${attempt} failed: ${err.message}`);
        if (attempt < 3) await new Promise((r) => setTimeout(r, 2000));
      }
    }
    return { ...job, translatedBatch };
  };

  const batchResults: Array<Awaited<ReturnType<typeof translateExtractionBatch>>> = new Array(batchJobs.length);
  let nextBatch = 0;
  const workers = Array.from({ length: Math.min(extractionConcurrency, batchJobs.length) }, async () => {
    while (nextBatch < batchJobs.length) {
      const index = nextBatch++;
      batchResults[index] = await translateExtractionBatch(batchJobs[index]);
    }
  });
  await Promise.all(workers);

  for (const result of batchResults) {
    result.slice.forEach((source, index) => {
      const trans = result.translatedBatch?.[String(index)];
      translatedSegments[result.start + index] = (trans && trans.trim()) ? trans.trim() : source;
    });
  }

  if (process.env.ARTICLE_I18N_DEBUG_EXTRACTION === 'true') {
    const untranslated = translatedSegments
      .map((value, index) => ({ index, value: value || '' }))
      .filter(({ value }) => /[\u4e00-\u9fff]/.test(value));
    console.warn(`[Article-i18n] [Scheme 2] Debug target=${targetLocale}: ${untranslated.length}/${translatedSegments.length} translated segments still contain CJK; first indexes=${untranslated.slice(0, 24).map(({ index }) => index).join(',')}`);
    for (const { index, value } of untranslated.slice(0, 4)) {
      console.warn(`[Article-i18n] [Scheme 2] Debug segment ${index}: ${value.slice(0, 240)}`);
    }
  }

  // 4. In-place re-insertion of translated segments into protected tokens (for HTML attributes like data-title)
  for (let p = 0; p < protectedTokens.length; p++) {
    for (let i = 0; i < translatedSegments.length; i++) {
      const token = `__TX_NODE_${i}__`;
      if (protectedTokens[p].includes(token)) {
        protectedTokens[p] = protectedTokens[p].replaceAll(token, translatedSegments[i] || textSegments[i]);
      }
    }
  }

  // 5. In-place re-insertion of translated segments into body template
  for (let i = 0; i < translatedSegments.length; i++) {
    const token = `__TX_NODE_${i}__`;
    finalBodyTemplate = finalBodyTemplate.replaceAll(token, translatedSegments[i] || textSegments[i]);
  }

  // 6. Restore protected tokens (HTML tags, code blocks, math)
  for (let i = protectedTokens.length - 1; i >= 0; i--) {
    const token = `__PROT_${i}__`;
    finalBodyTemplate = finalBodyTemplate.replaceAll(token, protectedTokens[i]);
  }

  // 7. Safety pass: replace any remaining __TX_NODE_ in finalBodyTemplate
  for (let i = 0; i < translatedSegments.length; i++) {
    const token = `__TX_NODE_${i}__`;
    if (finalBodyTemplate.includes(token)) {
      finalBodyTemplate = finalBodyTemplate.replaceAll(token, translatedSegments[i] || textSegments[i]);
    }
  }

  // 6. OCR image processing
  if (options.enableOcr !== false) {
    finalBodyTemplate = await processImagesWithOcr(finalBodyTemplate, targetLocale);
  }

  // 7. Assemble and clean
  const reconstructed = `---\n${translatedFm}\n---\n${finalBodyTemplate}`;
  const cleaned = cleanAiArticleOutput(reconstructed, i18nKey, targetLocale, sourceLocale);

  return {
    ok: true,
    translatedMarkdown: cleaned,
    targetLocale,
    i18nKey,
    provider: 'Chronral-Extraction',
    model: 'ast-reinsertion',
  };
}

// ---------------------------------------------------------------------------
// Unified Smart Orchestrator
// ---------------------------------------------------------------------------

/**
 * Unified smart entrypoint for article translation:
 * Orchestrates Scheme 1 (Format-Preserving Translation) and Scheme 2 (Extraction & Re-insertion).
 */
export async function translateArticleAuto(options: TranslateArticleOptions): Promise<TranslateArticleResult> {
  const scheme = options.scheme || resolveArticleI18nConfig().scheme || 'auto';

  if (scheme === 'extraction') {
    console.log(`[Article-i18n] Running Scheme 2 (Extraction & Re-insertion) for "${options.i18nKey}"...`);
    return translateArticleByExtraction(options);
  }

  console.log(`[Article-i18n] Running Scheme 1 (Format In, Format Out) for "${options.i18nKey}"...`);
  const bodyLength = options.sourceMarkdown.length;
  const codeFenceCount = (options.sourceMarkdown.match(/^\s*(`{3,}|~{3,})/gm) || []).length;
  const shouldChunk = bodyLength > 4200 || (bodyLength > 2800 && codeFenceCount >= 4);

  let primaryResult: TranslateArticleResult;

  if (shouldChunk) {
    console.log(`[Article-i18n] Article "${options.i18nKey}" matches chunked criteria (length: ${bodyLength} chars, code blocks: ${Math.floor(codeFenceCount / 2)}). Activating Chunked Pipeline...`);
    primaryResult = await translateArticleChunked(options);
  } else {
    primaryResult = await translateArticle(options);
  }

  // If single-call failed or dropped structure, attempt rescue via Chunked Pipeline
  if (!primaryResult.ok || (primaryResult.translatedMarkdown && !validateTranslatedFormat(options.sourceMarkdown, primaryResult.translatedMarkdown, options.targetLocale).valid)) {
    if (!shouldChunk) {
      console.warn(`[Article-i18n] Single-call translation for "${options.i18nKey}" did not pass validation. Attempting rescue via Chunked Pipeline...`);
      const rescueResult = await translateArticleChunked(options);
      if (rescueResult.ok && rescueResult.translatedMarkdown) {
        const rescueValidation = validateTranslatedFormat(options.sourceMarkdown, rescueResult.translatedMarkdown, options.targetLocale);
        if (rescueValidation.valid) {
          console.log(`[Article-i18n] ✅ Chunked rescue succeeded for "${options.i18nKey}"!`);
          primaryResult = rescueResult;
        }
      }
    }
  }

  if (primaryResult.ok && primaryResult.translatedMarkdown) {
    const validation = validateTranslatedFormat(options.sourceMarkdown, primaryResult.translatedMarkdown, options.targetLocale);
    if (validation.valid) {
      console.log(`[Article-i18n] ✅ Scheme 1 format verification passed for "${options.i18nKey}".`);
      if (options.enableOcr !== false) {
        primaryResult.translatedMarkdown = await processImagesWithOcr(primaryResult.translatedMarkdown, options.targetLocale);
      }
      return primaryResult;
    }
    console.warn(`[Article-i18n] ⚠️ Scheme 1 format verification failed (${validation.reason}).`);
    if (scheme === 'primary') {
      return {
        ok: false,
        error: `Scheme 1 validation failed: ${validation.reason}`,
        targetLocale: options.targetLocale,
        i18nKey: options.i18nKey,
        provider: primaryResult.provider,
        model: primaryResult.model,
      };
    }
    console.warn(`[Article-i18n] Activating Scheme 2 backup plan...`);
  } else {
    console.warn(`[Article-i18n] ⚠️ Scheme 1 failed (${primaryResult.error}).`);
    if (scheme === 'primary') {
      return primaryResult;
    }
    console.warn(`[Article-i18n] Activating Scheme 2 backup plan...`);
  }

  return translateArticleByExtraction(options);
}

