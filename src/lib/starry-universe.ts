/**
 * 安知鱼暗色星空（对照：scripts/dark_universe.js）。
 * 每颗星的两轴速度独立，始终向右上移动。右侧 1/4 开始淡出，越界后重新淡入。
 * 仅在星海模式且页面可见时绘制；速度和尺寸均以 CSS 像素为单位。
 */

export interface StarryUniverseOptions {
  particleDensityMultiplier?: number;
  enableComet?: boolean;
  enableGiantStars?: boolean;
}

interface StarParticle {
  giant: boolean;
  comet: boolean;
  x: number;
  y: number;
  r: number;
  dx: number;
  dy: number;
  fadingOut: boolean | null;
  fadingIn: boolean;
  opacity: number;
  opacityTresh: number;
  deltaOpacity: number;
  reset(): void;
  fadeIn(): void;
  fadeOut(): void;
  draw(ctx: CanvasRenderingContext2D, isDark: boolean): void;
  move(): void;
}

export function initStarryUniverse(options?: StarryUniverseOptions): (() => void) | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;

  const canvas = document.getElementById('universe') as HTMLCanvasElement | null;
  if (!canvas) return undefined;

  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return undefined;

  let animId = 0;
  let isRunning = false;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let firstLaunch = true;
  const particles: StarParticle[] = [];

  const baseSpeed = 0.05;
  const density = 0.216;
  const giantChance = 3;
  const cometChance = 10;
  const giantColor = 'rgb(180, 184, 240)';
  const regularColor = 'rgb(226, 225, 142)';
  const cometColor = 'rgb(226, 225, 224)';

  const isUniverseActive = () => {
    const bg = document.documentElement.dataset.background;
    return bg === 'universe';
  };

  const isDarkMode = () => {
    return document.documentElement.dataset.theme === 'dark';
  };

  const random = (min: number, max: number) => Math.random() * (max - min) + min;
  const chance = (threshold: number) => Math.floor(1000 * Math.random()) + 1 < 10 * threshold;

  class Star implements StarParticle {
    giant = false;
    comet = false;
    x = 0;
    y = 0;
    r = 1.5;
    dx = 0;
    dy = 0;
    fadingOut: boolean | null = null;
    fadingIn = true;
    opacity = 0;
    opacityTresh = 0.8;
    deltaOpacity = 0.001;

    constructor() {
      this.reset(false);
    }

    reset(reborn = true) {
      this.giant = options?.enableGiantStars !== false && chance(giantChance);
      this.comet = reborn && !firstLaunch && options?.enableComet !== false && !this.giant && chance(cometChance);

      this.x = random(0, Math.max(0, width - 10));
      this.y = random(0, height);
      this.r = random(1.1, 2.6);

      const boost = this.comet ? baseSpeed : 0;
      this.dx = random(baseSpeed, 6 * baseSpeed) + boost * random(50, 120) + 2 * baseSpeed;
      this.dy = -random(baseSpeed, 6 * baseSpeed) - boost * random(50, 120);

      this.fadingOut = null;
      this.fadingIn = true;
      this.opacity = 0;
      this.opacityTresh = random(0.2, 1 - (this.comet ? 0.4 : 0));
      this.deltaOpacity = random(0.0005, 0.002) + (this.comet ? 0.001 : 0);
    }

    fadeIn() {
      if (this.fadingIn) {
        this.fadingIn = !(this.opacity > this.opacityTresh);
        this.opacity += this.deltaOpacity;
      }
    }

    fadeOut() {
      if (this.fadingOut) {
        this.fadingOut = !(this.opacity < 0);
        this.opacity -= this.deltaOpacity / 2;
        if (this.x > width || this.y < 0) {
          this.fadingOut = false;
          this.reset();
        }
      }
    }

    move() {
      this.x += this.dx;
      this.y += this.dy;
      if (this.fadingOut === false) {
        this.reset();
      }
      if (this.x > width - width / 4 || this.y < 0) {
        this.fadingOut = true;
      }
    }

    draw(c: CanvasRenderingContext2D, isDark: boolean) {
      // 常规星只需一个矩形，避免逐粒构造路径和解析 rgba 字符串。
      const alpha = Math.max(0, Math.min(1, this.opacity));
      c.globalAlpha = alpha;
      if (!this.giant && !this.comet) {
        c.fillStyle = isDark ? regularColor : 'rgb(140, 165, 220)';
        c.fillRect(this.x, this.y, this.r, this.r);
        return;
      }

      c.beginPath();
      c.fillStyle = this.giant ? giantColor : cometColor;
      c.arc(this.x, this.y, this.giant ? 2 : 1.5, 0, 2 * Math.PI);
      if (this.giant) {
        c.fill();
        return;
      }

      // 原版逐段叠加拖尾；第 20 段起透明度为零，不再提交绘制。
      for (let t = 0; t < 20; t++) {
        c.globalAlpha = alpha * (1 - t / 20);
        c.rect(this.x - (this.dx / 4) * t, this.y - (this.dy / 4) * t - 2, 2, 2);
        c.fill();
      }
    }
  }

  const resize = () => {
    const oldWidth = width;
    const oldHeight = height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 旋转屏幕时保留原来的分布，补齐新星时不触发流星。
    const count = Math.max(0, Math.ceil(density * width * (options?.particleDensityMultiplier ?? 1)));
    if (particles.length > count) particles.length = count;
    for (const star of particles) {
      star.x *= width / oldWidth;
      star.y *= height / oldHeight;
    }
    while (particles.length < count) particles.push(new Star());
  };

  const render = () => {
    if (!isRunning) return;

    ctx.clearRect(0, 0, width, height);
    const isDark = isDarkMode();

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.move();
      p.fadeIn();
      p.fadeOut();
      p.draw(ctx, isDark);
    }

    animId = requestAnimationFrame(render);
  };

  const startLoop = () => {
    if (isRunning) return;
    isRunning = true;
    animId = requestAnimationFrame(render);
  };

  const stopLoop = () => {
    isRunning = false;
    cancelAnimationFrame(animId);
  };

  // 切走后立即停止绘制，CSS 用最后一帧完成淡出。
  const updateState = () => {
    if (isUniverseActive() && !document.hidden) startLoop();
    else stopLoop();
  };

  const observer = new MutationObserver(updateState);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-background'] });
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', updateState);

  resize();
  updateState();
  const launchTimer = window.setTimeout(() => {
    firstLaunch = false;
  }, 50);

  return () => {
    window.clearTimeout(launchTimer);
    stopLoop();
    observer.disconnect();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', updateState);
  };
}

export default initStarryUniverse;
