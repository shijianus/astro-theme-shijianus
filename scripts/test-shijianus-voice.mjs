// Offline integration checks. Run from the project root with Node 24.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { translateArticle, translateBodyChunk, translateArticleByExtraction } from '../src/lib/server-article-i18n.ts';

const rules = JSON.parse(readFileSync('.agent/skills/shijianus-blog/references/translation.json', 'utf8'));
const post = readFileSync('src/content/posts/custom-ai-writing-skill.md', 'utf8');
const options = {
  apiKey: 'offline', baseUrl: 'https://test.invalid/v1', model: 'test',
  enableOcr: false, sourceMarkdown: post, sourceLocale: 'zh-Hant', targetLocale: 'en',
  i18nKey: 'custom-ai-writing-skill',
};
const english = "---\ntitle: My writing test\nauthor: shijianus\n---\nI couldn't get it to work. I have not tried the other method yet.";
const prompts = [];
let reply = () => english;

function check(kind) {
  assert.ok(prompts.length);
  for (const prompt of prompts.splice(0)) {
    assert.equal(prompt.includes(rules.common), Boolean(kind));
    for (const key of ['international', 'chinese', 'english']) assert.equal(prompt.includes(rules[key]), kind === key);
    assert.ok(!prompt.includes('周一18min'));
    assert.ok(!prompt.includes('85 current'));
  }
}

test('article voice routes with a fake model', async t => {
  process.env.ARTICLE_I18N_SKIP_GEMINI = 'true';
  delete process.env.GROQ_API_KEY;
  delete process.env.ARTICLE_I18N_SHIJIANUS_VOICE;
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { messages } = JSON.parse(init.body);
    prompts.push(messages[0].content);
    return Response.json({ choices: [{ message: { content: reply(messages[1].content) } }] });
  });

  for (const targetLocale of ['en', 'en-US', 'en-GB', 'fr', 'de', 'es']) {
    const result = await translateArticle({ ...options, targetLocale });
    assert.equal(result.ok, true);
    assert.ok(result.translatedMarkdown.includes('author: shijianus'));
    check(targetLocale.startsWith('en') ? 'english' : 'international');
  }
  for (const sourceMarkdown of [post.replace('author: "shijianus"', 'author: guest'), '---\ntitle: demo\n---\nauthor: shijianus']) {
    await translateArticle({ ...options, sourceMarkdown });
    check(null);
  }
  process.env.ARTICLE_I18N_SHIJIANUS_VOICE = 'false';
  await translateArticle(options);
  check(null);
  delete process.env.ARTICLE_I18N_SHIJIANUS_VOICE;

  for (const targetLocale of ['zh-Hant', 'zh-CN']) {
    reply = () => targetLocale === 'zh-Hant' ? '我沒成功。另一種方法我還沒試過。' : '我没成功。另一种方法我还没试过。';
    const chineseText = reply();
    reply = () => '---\ntitle: 測試\nauthor: shijianus\n---\n' + chineseText;
    const back = await translateArticle({ ...options, sourceLocale: 'en', targetLocale, sourceMarkdown: english });
    assert.ok(back.translatedMarkdown.includes(chineseText));
    check('chinese');
    reply = () => chineseText;
    const chunk = await translateBodyChunk(english.split('---')[2], 0, 1, {
      ...options, sourceLocale: 'en', targetLocale, sourceMarkdown: english,
    });
    assert.equal(chunk.text, reply());
    check('chinese');
  }

  for (const model of ['test', 'deepseek-test']) {
    reply = input => {
      if (input.startsWith('Frontmatter')) return 'title: My test\nauthor: shijianus';
      if (input.startsWith('{')) return JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(input)).map(k => [k, 'I have not tried this method yet.'])));
      return input.split('\n').map((_, i) => i + '\tI have not tried this method yet.').join('\n');
    };
    const result = await translateArticleByExtraction({
      ...options, model, sourceMarkdown: '---\ntitle: 測試\nauthor: shijianus\n---\n這個方法我還沒有試過。\n',
    });
    assert.equal(result.ok, true, result.error);
    assert.ok(prompts.length >= 2);
    assert.ok(result.translatedMarkdown.includes('I have not tried'));
    check('english');
  }
});
