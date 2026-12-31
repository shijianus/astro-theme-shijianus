import React, { useEffect } from 'react';
import { SnowMantleEngine, type SnowMantleOptions } from '../lib/snow-mantle';

interface CinematicSnowParticle {
  x: number;
  y: number;
  radius: number;
  opacity: number;
  vx: number;
  vy: number;
  wobble: number;
  wobbleSpeed: number;
  swayAmplitude: number;
  path: Path2D;
  daylight: CanvasGradient | string;
  moonlight: string;
  layer: number; // 0: back (distant dust), 1: mid (standard snow over cards), 2: front (close flakes), 3: camera (lens flakes)
}

/**
 * ThemeUniverse: EpoCanvas Cinematic Snowfall Engine (时简 / EpoCanvas 自研电影级多层雪境引擎).
 * 
 * 架构核心特性 (Architecture Pillars):
 * 1. Organic Smooth Clump Aggregates (自研有机贝塞尔雪絮团簇算法):
 *    - 程序化 5~8 顶点不规则偏移并在相邻中点间绘制二次贝塞尔曲线 (quadraticCurveTo)。
 *    - 彻底消除生硬多边形尖角、剪纸矢量印章与空心圆环，还原真实自然落雪质感。
 * 2. Physical Size-Speed Correlation & Parallax (空气动力学物理终端速度与视差关联):
 *    - 终端速度严格正比于雪片半径 (v_y = (radius / 2.5) * sMult)。
 *    - 大雪团受重力影响快速降落且摆动幅度大，远景微小冰尘轻盈缓漂。
 * 3. Dynamic Multi-Scale Harmonic Wind System (三频谐波多尺度动态风场模拟):
 *    - 慢速主波长换向 (~20-40s 宏观漂移)
 *    - 中频环境气流复合扰动与高频微风颤动
 *    - 随机自然阵风爆发 (Gusts, 2-5s 平滑正弦渐变)
 *    - 双频阻力左右摇曳与倾角翻仰 (aerodynamic tilt)
 * 4. 3-Canvas True Depth-of-Field Layering (3层视口全景景深空间架构):
 *    - 天幕底层画布 (#theme-snow-universe, z-index: -1): Layer 0 远景微尘，漫漫悬浮于卡片后方；
 *    - 正文聚焦雪画布 (#theme-snow-mid, z-index: 20): Layer 1 清晰聚焦雪絮，优雅漫越于所有卡片与正文上方；
 *    - 镜头散景前景画布 (#theme-snow-foreground, z-index: 25): Layer 2 近景与 Layer 3 掠镜超大雪球，
 *      配合 GPU 硬件级 CSS filter: blur(2.5px) 营造电影级镜头散景 (Bokeh)。
 * 5. Directional Winter Light Model (白昼定向冬日光影模型):
 *    - 白昼模式：迎光面纯白 (#fff) -> 晶莹粉雪芯 -> 背光面微冷天幕散射自阴影 (rgba(138, 172, 210, 0.94))，
 *      在纯白卡片 (#ffffff) 上立体鲜明、柔和自然，杜绝空心蓝环与黑脏描边；
 *    - 夜间模式：纯净皎洁白光与晶莹冰蓝折射。
 * 6. High Performance & Zero DOM Pollution (极致性能与纯净架构):
 *    - 严格 0 ctx.shadowBlur，锁定 60FPS 丝滑流畅；
 *    - 画布配置 pointer-events: none，全站 UI 交互穿透率 100%；卡片 DOM 保持零污染。
 */
export function initThemeUniverse(options?: SnowMantleOptions): (() => void) | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;

  const bgCanvas = document.getElementById('theme-snow-universe') as HTMLCanvasElement | null;
  const midCanvas = document.getElementById('theme-snow-mid') as HTMLCanvasElement | null;
  const fgCanvas = document.getElementById('theme-snow-foreground') as HTMLCanvasElement | null;
  if (!bgCanvas) return undefined;

    const bgCtx = bgCanvas.getContext('2d', { alpha: true });
    const midCtx = midCanvas ? midCanvas.getContext('2d', { alpha: true }) : null;
    const fgCtx = fgCanvas ? fgCanvas.getContext('2d', { alpha: true }) : null;
    if (!bgCtx) return;

    let animId = 0;
    let frameTimeout = 0;
    let startupTimeout = 0;
    let isRunning = false;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let particles: CinematicSnowParticle[] = [];
    let still = false;
    let scrollUntil = 0;
    let scrollPauseTimer = 0;
    let lastFrame = 0;
    let slowFrames = 0;
    const root = document.documentElement;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let snowMantleEngine: SnowMantleEngine | null = null;
    const configureMantle = (detail?: SnowMantleOptions) => {
      const config = { ...options, ...(window as any).__SNOW_MANTLE_CONFIG__, ...detail };
      if (!midCtx || !(config.enableMantle ?? config.enableAccumulation)) {
        snowMantleEngine?.destroy();
        snowMantleEngine = null;
      } else if (snowMantleEngine) {
        snowMantleEngine.updateConfig(config);
      } else {
        snowMantleEngine = new SnowMantleEngine(midCtx, config);
      }
    };

    const hasLimitedBudget = () => root.dataset.motionBudget === 'limited' || root.dataset.motionBudget === 'pending';

    const isSnowActive = () => {
      const bg = document.documentElement.dataset.background;
      return bg === 'snow';
    };

    const isDarkMode = () => {
      return document.documentElement.dataset.theme === 'dark';
    };

    // Helper: random number in range [min, max]
    const random = (min: number, max: number) => Math.random() * (max - min) + min;

    // Helper: Create irregular 5-8 vertex polygon offsets
    const createOrganicOffsets = (radius: number, rough: number) => {
      const points = 5 + Math.floor(Math.random() * 4); // 5 to 8 vertices
      const offsets: { x: number; y: number }[] = [];
      for (let i = 0; i < points; i++) {
        const angle = (i / points) * Math.PI * 2;
        const variance = 1 + (Math.random() - 0.5) * rough;
        offsets.push({
          x: Math.cos(angle) * radius * variance,
          y: Math.sin(angle) * radius * variance,
        });
      }
      return offsets;
    };

    // Helper: Smooth organic clump contour using quadratic curves through midpoints
    const pathSmoothClump = (ctx: Path2D, offsets: { x: number; y: number }[], radius: number) => {
      const n = offsets.length;
      if (n < 3) {
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        return;
      }
      const mx0 = (offsets[n - 1].x + offsets[0].x) / 2;
      const my0 = (offsets[n - 1].y + offsets[0].y) / 2;
      ctx.moveTo(mx0, my0);
      for (let i = 0; i < n; i++) {
        const curr = offsets[i];
        const next = offsets[(i + 1) % n];
        const mx = (curr.x + next.x) / 2;
        const my = (curr.y + next.y) / 2;
        ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
      }
      ctx.closePath();
    };

    // EpoCanvas Dynamic multi-scale harmonic wind simulation
    const windState = {
      time: 0,
      gustTime: 0,
      gustStrength: 0,
      gustDirection: 1,
    };

    const getDynamicWind = (baseWind: number, step: number) => {
      windState.time += 0.016 * step;

      // Slow primary wave (shifts direction every ~20-40s)
      const slowWave = Math.sin(windState.time * 0.05) * 0.7;
      // Secondary medium oscillation
      const mediumWave = Math.sin(windState.time * 0.15) * 0.3;
      // Tertiary rapid flutter
      const quickWave = Math.sin(windState.time * 0.8) * 0.1;

      // Occasional random wind gusts (every 25-45s)
      windState.gustTime -= 0.016 * step;
      if (windState.gustTime <= 0) {
        if (Math.random() < 0.0008 * step) {
          windState.gustStrength = 0.5 + Math.random() * 1.5;
          windState.gustDirection = Math.random() > 0.5 ? 1 : -1;
          windState.gustTime = 2 + Math.random() * 3; // 2-5 seconds
        }
      }

      const gustFactor = windState.gustTime > 0
        ? Math.sin((windState.gustTime / 3) * Math.PI) * windState.gustStrength * windState.gustDirection
        : 0;

      return baseWind * (1 + slowWave + mediumWave + quickWave + gustFactor);
    };

    // Generate particles for a specific optical depth tier
    const createTierParticles = (
      count: number,
      rMin: number,
      rMax: number,
      sMult: number,
      layer: number,
      roughness: number
    ): CinematicSnowParticle[] => {
      const list: CinematicSnowParticle[] = [];
      for (let i = 0; i < count; i++) {
        const radius = random(rMin, rMax);
        const sizeFactor = (radius - rMin) / (rMax - rMin || 1);

        // Opacity: larger flakes are more solid, smaller are hazy
        let opacity = 0.3 + (sizeFactor * 0.55) + (Math.random() * 0.2 - 0.1);
        opacity = Math.max(0.25, Math.min(1.0, opacity));

        // Speed: physically correlated with radius (terminal velocity)
        const baseSpeed = (radius / 2.5) * sMult;
        const speedVariance = random(0.85, 1.15);
        const sizeScale = Math.max(0.5, radius / 2.5);

        // Shape and lighting are local to each flake, not to the current frame.
        const path = new Path2D();
        pathSmoothClump(path, radius > 1.2 ? createOrganicOffsets(radius, roughness) : [], radius);
        const moonlight = layer === 0 ? `rgba(195,220,255,${opacity * 0.45})`
          : layer === 1 ? `rgba(255,255,255,${opacity * 0.95})` : `rgba(215,238,255,${opacity * 0.88})`;
        let daylight: string | CanvasGradient = `rgba(145,175,210,${opacity * 0.70})`;
        if (layer > 0) {
          const ctx = (layer === 1 ? midCtx : fgCtx) || bgCtx!;
          daylight = ctx.createLinearGradient(0, -radius, 0, radius);
          if (layer === 1) {
            daylight.addColorStop(0, `rgba(255,255,255,${opacity * 0.98})`);
            daylight.addColorStop(0.45, `rgba(238,246,255,${opacity * 0.96})`);
            daylight.addColorStop(1, `rgba(138,172,210,${opacity * 0.94})`);
          } else {
            daylight.addColorStop(0, `rgba(255,255,255,${opacity * 0.90})`);
            daylight.addColorStop(1, `rgba(165,195,228,${opacity * 0.85})`);
          }
        }
        list.push({
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          opacity,
          vx: random(-0.1, 0.1) * sizeScale,
          vy: baseSpeed * speedVariance,
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: random(0.006, 0.024),
          swayAmplitude: random(0.3, 0.75) * sizeScale,
          path, daylight, moonlight,
          layer,
        });
      }
      return list;
    };

    // Initialize 4-tier optical layering
    const initParticles = () => {
      const density = Math.min(320, Math.max(160, Math.round((width * height) / 5800)));
      const roughness = 0.88;

      // 1. Back: Distant snow dust & micro flakes (on bgCanvas, z-index: -1, behind cards)
      const backParticles = createTierParticles(
        Math.floor(density * 0.40),
        0.5,
        1.5,
        0.55,
        0,
        0.7
      );

      // 2. Mid: In-focus standard snowflakes (on midCanvas, z-index: 20, drifting over cards)
      const midParticles = createTierParticles(
        Math.floor(density * 0.48),
        1.8,
        3.8,
        1.15,
        1,
        roughness
      );

      // 3. Front: Fast close flakes (on fgCanvas, z-index: 25 with blur)
      const frontParticles = createTierParticles(
        Math.max(6, Math.floor(density * 0.10)),
        3.5,
        5.8,
        1.45,
        2,
        roughness
      );

      // 4. Camera: Rare massive lens flakes (cinematic out-of-focus close calls on fgCanvas)
      const cameraParticles = createTierParticles(
        Math.max(2, Math.floor(density * 0.015)),
        7.5,
        13.0,
        2.0,
        3,
        roughness
      );

      particles = [...backParticles, ...midParticles, ...frontParticles, ...cameraParticles];
    };

    // Responsive Canvas Resize for all 3 canvases
    const resize = () => {
      // Only the reader's motion preference calls for a still image.
      const nextStill = reducedMotion.matches;
      const lowResolution = nextStill || hasLimitedBudget();
      const nextDpr = Math.min(window.devicePixelRatio || 1, lowResolution ? 1 : 2);
      if (width === window.innerWidth && height === window.innerHeight && nextDpr === dpr && still === nextStill) return;
      still = nextStill;
      dpr = nextDpr;
      width = window.innerWidth;
      height = window.innerHeight;

      // 1. Background canvas (z-index: -1)
      bgCanvas.width = Math.round(width * dpr);
      bgCanvas.height = Math.round(height * dpr);
      bgCanvas.style.width = `${width}px`;
      bgCanvas.style.height = `${height}px`;
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 2. Content mid canvas (z-index: 20)
      if (midCanvas && midCtx) {
        midCanvas.width = still ? 1 : Math.round(width * dpr);
        midCanvas.height = still ? 1 : Math.round(height * dpr);
        midCanvas.style.width = `${width}px`;
        midCanvas.style.height = `${height}px`;
        midCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      // 3. Foreground blurred canvas (z-index: 25)
      if (fgCanvas && fgCtx) {
        // Near-field flakes are intentionally out of focus. Avoid a full-DPR backing store.
        const scale = dpr / 2;
        fgCanvas.width = still ? 1 : Math.round(width * scale);
        fgCanvas.height = still ? 1 : Math.round(height * scale);
        fgCanvas.style.width = `${width}px`;
        fgCanvas.style.height = `${height}px`;
        fgCtx.setTransform(scale, 0, 0, scale, 0, 0);
      }

      initParticles();
      if (snowMantleEngine) {
        snowMantleEngine.scanCards();
      }
    };

    // Stage 3: Aerodynamic cursor interaction field
    let pointerX = -1000;
    let pointerY = -1000;
    let pointerVx = 0;
    let pointerVy = 0;
    let lastPointerX = -1000;
    let lastPointerY = -1000;
    let lastPointerTime = 0;

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const now = performance.now();
      const dt = Math.max(16, now - lastPointerTime);
      lastPointerTime = now;

      pointerX = e.clientX;
      pointerY = e.clientY;

      if (lastPointerX > -500) {
        const rawVx = (pointerX - lastPointerX) / (dt / 16.6);
        const rawVy = (pointerY - lastPointerY) / (dt / 16.6);
        pointerVx = Math.max(-12, Math.min(12, pointerVx * 0.65 + rawVx * 0.35));
        pointerVy = Math.max(-12, Math.min(12, pointerVy * 0.65 + rawVy * 0.35));
      }
      lastPointerX = pointerX;
      lastPointerY = pointerY;
    };

    const handlePointerLeave = () => {
      pointerX = -1000;
      pointerY = -1000;
      pointerVx = 0;
      pointerVy = 0;
      lastPointerX = -1000;
      lastPointerY = -1000;
    };

    // Main animation render loop
    const render = (now: number) => {
      if (!isRunning) return;
      animId = 0;
      const elapsed = now - lastFrame;
      const limited = hasLimitedBudget();
      const throttled = limited || now < scrollUntil;
      const interval = 1000 / (throttled ? 30 : 60);
      if (lastFrame && elapsed < interval - 1) {
        animId = requestAnimationFrame(render);
        return;
      }
      // Intentional frame skips must not trigger (or repeatedly reapply) a downgrade.
      if (lastFrame && !throttled && !still) {
        slowFrames = elapsed >= 34 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
        if (slowFrames >= 5) {
          slowFrames = 0;
          root.dataset.motionBudget = 'limited';
        }
      }
      const step = lastFrame ? Math.min(3, elapsed * 0.06) : 1;
      lastFrame = now;

      bgCtx.clearRect(0, 0, width, height);
      if (midCtx) midCtx.clearRect(0, 0, width, height);
      if (fgCtx) fgCtx.clearRect(0, 0, width, height);

      const isDark = isDarkMode();
      const currentWind = getDynamicWind(0.32, step);

      // Aerodynamic decay
      const decay = 0.90 ** step;
      pointerVx *= decay;
      pointerVy *= decay;
      if (Math.abs(pointerVx) < 0.02) pointerVx = 0;
      if (Math.abs(pointerVy) < 0.02) pointerVy = 0;

      // Sample every depth tier at half density on slower devices.
      const stride = limited ? 2 : 1;
      for (let i = 0; i < particles.length; i += stride) {
        const p = particles[i];
        p.wobble += p.wobbleSpeed * step;

        // Dual-frequency aerodynamic sway
        const primarySway = Math.sin(p.wobble) * p.swayAmplitude;
        const secondarySway = Math.cos(p.wobble * 1.8 + p.y * 0.01) * (p.swayAmplitude * 0.2);

        // Wind multiplier based on optical depth
        const wMult = p.layer === 0 ? 0.6 : p.layer === 1 ? 1.0 : 1.5;

        // Position update
        p.x += (currentWind * wMult + p.vx + primarySway + secondarySway) * step;
        p.y += p.vy * step;

        // Stage 3: Aerodynamic cursor interaction field (radial scatter + slipstream wake within 120px)
        if (pointerX > -500) {
          const dx = p.x - pointerX;
          const dy = p.y - pointerY;
          const distSq = dx * dx + dy * dy;
          const interactRadius = 120;
          if (distSq < interactRadius * interactRadius && distSq > 4) {
            const dist = Math.sqrt(distSq);
            const force = 1 - dist / interactRadius;
            const depthWeight = p.layer === 0 ? 0.35 : p.layer === 1 ? 0.9 : 1.35;
            const nx = dx / dist;
            const ny = dy / dist;
            p.x += nx * force * 3.2 * depthWeight + pointerVx * force * 0.22;
            p.y += ny * force * 1.8 * depthWeight + pointerVy * force * 0.18;
          }
        }

        // Boundary wrap-around
        if (p.y > height + p.radius * 2.5) {
          p.y = -p.radius * 2;
          p.x = Math.random() * width;
        }
        if (p.x > width + p.radius * 2.5) {
          p.x = -p.radius * 2;
        } else if (p.x < -p.radius * 2.5) {
          p.x = width + p.radius * 2;
        }

        // Target canvas context routing:
        // Layer 0 -> bgCtx (z-index: -1, behind cards)
        // Layer 1 -> midCtx (z-index: 20, drifting in front of cards)
        // Layer 2 & 3 -> fgCtx (z-index: 25, blurred bokeh camera flakes)
        let targetCtx = bgCtx;
        if (!still && p.layer === 1) {
          targetCtx = midCtx || bgCtx;
        } else if (!still && p.layer >= 2) {
          targetCtx = fgCtx || bgCtx;
        }

        targetCtx.save();
        targetCtx.translate(p.x, p.y);
        targetCtx.rotate(Math.sin(p.wobble));
        targetCtx.fillStyle = isDark ? p.moonlight : p.daylight;
        targetCtx.fill(p.path);
        targetCtx.restore();
      }

      if (!still) animId = requestAnimationFrame(render);
    };

    // Some visible webviews stop delivering animation frames. Replace a stalled
    // request, never run a second render loop alongside a healthy one.
    const checkFrame = () => {
      frameTimeout = 0;
      if (!animId || document.hidden) return;
      const now = performance.now();
      if (now - lastFrame >= 100) {
        cancelAnimationFrame(animId);
        render(now);
      }
      if (animId) frameTimeout = window.setTimeout(checkFrame, 100);
    };

    const startLoop = () => {
      if (animId || document.hidden || scrollPauseTimer) return;
      lastFrame = 0;
      isRunning = true;
      animId = requestAnimationFrame(render);
      if (!frameTimeout) frameTimeout = window.setTimeout(checkFrame, 100);
    };

    const stopLoop = () => {
      window.clearTimeout(startupTimeout);
      window.clearTimeout(frameTimeout);
      window.clearTimeout(scrollPauseTimer);
      scrollPauseTimer = 0;
      frameTimeout = 0;
      if (animId) cancelAnimationFrame(animId);
      animId = 0;
      scrollUntil = 0;
      isRunning = false;
      if (animId) cancelAnimationFrame(animId);
      animId = 0;
      if (bgCtx) bgCtx.clearRect(0, 0, width, height);
      if (midCtx) midCtx.clearRect(0, 0, width, height);
      if (fgCtx) fgCtx.clearRect(0, 0, width, height);
    };

    const showSnow = () => {
      if (document.hidden || !isSnowActive()) return;
      resize();
      bgCanvas.style.opacity = '1';
      if (midCanvas) midCanvas.style.opacity = still ? '0' : '1';
      if (fgCanvas) fgCanvas.style.opacity = still ? '0' : '1';
      configureMantle();
      startLoop();
    };

    const updateState = () => {
      window.clearTimeout(startupTimeout);
      if (isSnowActive()) {
        // The layout's startup probe also relies on animation frames. Bound the
        // wait locally without changing the budget of unrelated page effects.
        if (root.dataset.motionBudget === 'pending' && !isRunning) {
          startupTimeout = window.setTimeout(showSnow, 500);
        } else {
          showSnow();
        }
      } else {
        if (bgCanvas) bgCanvas.style.opacity = '0';
        if (midCanvas) midCanvas.style.opacity = '0';
        if (fgCanvas) fgCanvas.style.opacity = '0';
        if (snowMantleEngine) {
          snowMantleEngine.clearAllMantles();
        }
        setTimeout(() => {
          if (!isSnowActive()) stopLoop();
        }, 300);
      }
    };

    // Dynamic config event listener
    const handleConfigUpdate = (e: Event) => configureMantle((e as CustomEvent).detail);
    // Keep the last painted snow scene while content is moving. Repainting
    // three full-screen canvases also invalidates the glass cards underneath;
    // reducing the snow to 30fps still makes the page miss its 60fps budget.
    // Resume after a short idle period, without removing any scenery or flakes.
    const handleScroll = () => {
      if (!isRunning || still) return;
      scrollUntil = performance.now() + 350;
      if (animId) cancelAnimationFrame(animId);
      animId = 0;
      window.clearTimeout(frameTimeout);
      frameTimeout = 0;
      window.clearTimeout(scrollPauseTimer);
      scrollPauseTimer = window.setTimeout(() => {
        scrollPauseTimer = 0;
        if (isRunning && isSnowActive() && !document.hidden) startLoop();
      }, 350);
    };
    const handleResize = () => {
      if (!isRunning || !isSnowActive()) return;
      resize();
      startLoop();
    };

    // Tab visibility handling
    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        showSnow();
      }
    };

    // Mutation observer for data-background and data-theme changes
    const observer = new MutationObserver(updateState);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-background', 'data-theme', 'data-motion-budget'],
    });

    reducedMotion.addEventListener('change', updateState);
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    window.addEventListener('shijianus:snow-config-update', handleConfigUpdate);
    document.addEventListener('visibilitychange', handleVisibility);

    // Initial setup
    updateState();

    return () => {
      stopLoop();
      if (snowMantleEngine) snowMantleEngine.destroy();
      observer.disconnect();
      reducedMotion.removeEventListener('change', updateState);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('shijianus:snow-config-update', handleConfigUpdate);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
}

export function ThemeUniverse() {
  useEffect(() => {
    return initThemeUniverse();
  }, []);

  return null;
}

export default ThemeUniverse;
