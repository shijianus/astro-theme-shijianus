---
title: "I Asked AI to Learn My Writing Style Again, This Time in English"
pubDate: 2026-12-31
description: "An unplayed Steam library, six rounds of English writing tests and a small script for developing your own writing Skill."
author: "shijianus"
category: "Study Notes"
tags: ["AI", "Agent Skills", "English"]
i18nKey: "bilingual-writing-skill"
lang: "en"
version: "v1.0.0"
draft: false
---

Towards the end of [my previous article](/posts/custom-ai-writing-skill/), I mentioned that I wanted to incorporate my writing Skill into the translation process for this blog. By then I'd already spent eight rounds teaching AI how I write in Chinese. I still had one fairly obvious question.

What exactly was my English writing style supposed to sound like?

I'd describe myself as something of a parrot when it comes to learning English. Occasionally, I'll come across an expression I like and try to use it myself. Whether I've actually used it correctly is another matter entirely...

## Was there something wrong with my Steam games?

One of the exercises was to write about something I'd purchased and barely used. I chose the games in my Steam library. Here's how I ended my answer:

> but most of the time it hasn't launched...

Before purchasing a game, I'm usually convinced I'll play it. What I meant was:

> Most of the time, I never even launch them...

The original sentence could easily give someone the impression that I'd tried to launch a game and had trouble getting it to work. In my case, I hadn't even bothered to click Play.

If I were to ask AI to reproduce my English as accurately as possible, would it have to reproduce my grammatical mistakes as well?

I decided to keep two separate answers for each question. How would I normally say this, and how would I prefer to put it? There are quite a few expressions I'd happily use if I could actually think of them at the time.

## I eventually dropped the Chinese prompts

Initially, I was given a Chinese sentence followed by several possible English translations. I found myself leaning towards whichever version followed the Chinese word order most closely. I asked for the remaining exercises to be entirely in English.

The first six rounds of the Chinese experiment had included 20 comparisons. The English experiment took six rounds in total, ranging from individual sentences and short paragraphs to original writing and two complete articles.

The first article was about customizing my AI writing Skill. It came pretty close to what I had in mind, although I recognized a familiar problem.

In Chinese, AI had developed a habit of reminding readers that I was personally expressing my own personal opinion. In English, I kept coming across *particularly*, *considerably* and *subsequently*.

I did want to expand my vocabulary. I hadn't expected a revision exercise every few paragraphs.

For the final round, I asked for an article on a subject I hadn't provided any material on. It chose the Svalbard Global Seed Vault in Norway and somehow managed to get from withdrawing seeds to keeping off-site backups. That was much closer to the English I'd like to write.

## What survives a round trip?

Suppose I write “我沒成功” in a tutorial. “I couldn't get it to work” would be a perfectly reasonable translation. I'd be happy with “我試了，沒成功” on the way back.

If I ended up with “這個方法已經失效了”, I'd probably have to repeat the entire test before I could publish it. I'd just gone from describing one unsuccessful attempt to announcing that the method no longer worked.

The blog's article translator now selects the writing guidance according to the target language. It's restricted to articles explicitly credited to me. I doubt everyone else wants to write like me anyway.

## Trying it yourself

I've put the [script, interview prompt and instructions](https://github.com/shijianus/astro-theme-shijianus/blob/dots/shijianus-blog-bilingual-v100/docs/voice-workshop.md) on the development branch.

**The generic template may be less accurate than a profile refined against your own drafts.** Even after several rounds I was still asking AI to tone things down. I'd be a little skeptical of a questionnaire that claimed to have figured me out after eight questions.

If you'd prefer to do this without AI, run the following from the repository root with Python 3.9 or later:

```sh
cd .agent/skills/shijianus-blog
python3 scripts/voice.py init ~/my-voice --lang en
python3 scripts/voice.py ask ~/my-voice
python3 scripts/voice.py export ~/my-voice --name my-blog-en
```

If you wouldn't say either, enter `-` and write your own version. The offline script doesn't interpret free-form answers. Add any rules you'd like to keep to approved_rules in session.json before exporting.

For the assisted version, start a fresh session with `--mode ai` and give the resulting prompt.md to your preferred assistant. Use `--lang zh` for Chinese. I'd suggest doing the two assessments separately and then translating the same paragraph in both directions.

Incidentally, the exported ZIP contains only your generated Skill. There's no need to publish your drafts and questionnaire answers on GitHub along with it.
