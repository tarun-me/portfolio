import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import PhotoDots from './components/PhotoDots';
import UpsideDownSpores from './components/UpsideDownSpores';
import LegoCompanion from './components/LegoCompanion';
import LegoTrail from './components/LegoTrail';
import PortfolioSections from './components/PortfolioSections';
import ContactModal, { ContactModalErrorBoundary } from './components/ContactModal';
import Preloader from './components/Preloader';
import CloudCursor from './components/CloudCursor';
import GravityMeshBackground from './components/GravityMeshBackground';
import VenomSymbiote from './components/VenomSymbiote';
import SymbioteCapsule from './components/SymbioteCapsule';
import { PORTFOLIO_CONFIG } from './config/portfolio';

gsap.registerPlugin(ScrollTrigger);

/**
 * Keeps the WebGL canvas transparent so the z-1 CloudCursor layer shows cleanly behind
 * the 3D LEGO, PhotoDots, and frosted glass cards.
 */
function TransparentSceneClear() {
  const { gl, scene } = useThree();
  useEffect(() => {
    scene.background = null;
    gl.setClearColor(0x000000, 0);
  }, [gl, scene]);
  return null;
}

export default function App() {
  const [portraitStatus, setPortraitStatus] = useState('loading');
  const [fallbackMessage, setFallbackMessage] = useState('');
  const [modelStatus, setModelStatus] = useState('loading');
  const [particleCount, setParticleCount] = useState(0);
  const [morphTargetData, setMorphTargetData] = useState(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [theme, setTheme] = useState('dark');
  const [capsulePhase, setCapsulePhase] = useState('free');

  const isLightMode = theme === 'light';

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const appRootRef = useRef(null);
  const morphProgressRef = useRef(0);
  const isPausedRef = useRef(false);
  const lenisRef = useRef(null);
  const tooltipRef = useRef(null);
  const scrollBarRef = useRef(null);
  const capsuleHostRef = useRef({
    visible: false,
    cx: 0,
    cy: 0,
    rect: null,
    innerRect: null,
    mouthRect: null,
    mouthX: 0,
    mouthY: 0,
  });
  const legoHostRef = useRef({
    visible: false,
    cx: 0,
    cy: 0,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    isInfected: false,
  });
  const companionStateRef = useRef({
    x: 0,
    y: 0,
    z: 0,
    scale: 1,
    rotY: 0,
    rotX: 0,
  });

  // Sync theme attribute & meta theme-color
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isLightMode ? '#F5F4F0' : '#0A0A0C');
    }
  }, [theme, isLightMode]);

  // Preload hero portrait image and track viewport / reduced-motion media queries
  useEffect(() => {
    const preloadImg = new Image();
    preloadImg.src = PORTFOLIO_CONFIG.portraitSrc;

    const handleResize = () => setIsMobile(window.innerWidth < 768);
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleMotionChange = (e) => setReducedMotion(e.matches);

    window.addEventListener('resize', handleResize);
    mq.addEventListener('change', handleMotionChange);
    return () => {
      window.removeEventListener('resize', handleResize);
      mq.removeEventListener('change', handleMotionChange);
    };
  }, []);

  // Sync Lenis smooth scrolling with GSAP ScrollTrigger inside gsap.context()
  useEffect(() => {
    const lenis = new Lenis({
      duration: reducedMotion ? 0.01 : 1.15,
      smoothWheel: !reducedMotion,
    });
    lenisRef.current = lenis;

    const updateProgressBar = (progressValue) => {
      if (!scrollBarRef.current) return;
      const clamped = Math.max(0, Math.min(1, progressValue));
      scrollBarRef.current.style.transform = `scaleX(${clamped})`;
    };

    const handleNativeScroll = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      updateProgressBar(maxScroll > 0 ? window.scrollY / maxScroll : 0);
    };

    lenis.on('scroll', (e) => {
      ScrollTrigger.update();
      updateProgressBar(e?.progress ?? 0);
    });
    window.addEventListener('scroll', handleNativeScroll, { passive: true });

    const tick = (time) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();

      // Compute pixel-exact diagonal offset from bottom-center mover to top-left dock
      const getNameDelta = () => {
        const mover = document.querySelector('.hero-name-mover');
        const dock = document.querySelector('.hero-name-dock');
        if (!mover || !dock) return { dx: 0, dy: -400 };
        const prevTransform = mover.style.transform;
        mover.style.transform = 'none';
        const mRect = mover.getBoundingClientRect();
        const dRect = dock.getBoundingClientRect();
        mover.style.transform = prevTransform;
        return {
          dx: dRect.left - mRect.left,
          dy: dRect.top - mRect.top,
        };
      };

      // Unified scrubbed Hero-to-Split choreography timeline across #hero-stage
      const buildHeroStageTimeline = (legoTarget) => {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: '#hero-stage',
            start: 'top top',
            end: 'bottom bottom',
            scrub: reducedMotion ? true : 1,
            invalidateOnRefresh: true,
          },
        });

        // Beat 0 -> 0.22: Fade helper text & duplicate top-left navbar label out
        tl.to(
          '.hero-helper-fade',
          { opacity: 0, y: 14, ease: 'power2.out', duration: 0.2 },
          0
        );
        tl.to(
          '.hero-portrait-feather',
          { opacity: 0, ease: 'power2.out', duration: 0.28 },
          0.04
        );
        tl.to(
          '.nav-brand-label',
          { opacity: 0, ease: 'power2.out', duration: 0.18 },
          0.04
        );

        // Beat 0 -> 0.44: Morph dots -> 3D LEGO + glide from center to lower/mid-right
        tl.to(
          morphProgressRef,
          { current: 1, ease: 'none', duration: 0.44 },
          0
        );
        tl.to(
          companionStateRef.current,
          { ...legoTarget, ease: 'power2.inOut', duration: 0.44 },
          0
        );

        // Beat 0.04 -> 0.42: TARUN JANGIR glides diagonally up-left & scanline-wipes serif -> sharp sans
        tl.to(
          '.hero-name-mover',
          {
            x: () => getNameDelta().dx,
            y: () => getNameDelta().dy,
            scale: () => (window.innerWidth < 768 ? 0.72 : 0.68),
            ease: 'power2.inOut',
            duration: 0.38,
          },
          0.04
        );
        tl.fromTo(
          '.name-serif-layer',
          { clipPath: 'inset(-12px 0% -12px 0%)' },
          {
            clipPath: 'inset(-12px 0% -12px 100%)',
            ease: 'none',
            duration: 0.32,
          },
          0.07
        );
        tl.fromTo(
          '.name-sharp-layer',
          { clipPath: 'inset(-12px 100% -12px 0%)' },
          {
            clipPath: 'inset(-12px 0% -12px 0%)',
            ease: 'none',
            duration: 0.32,
          },
          0.07
        );
        tl.fromTo(
          '.name-wipe-scanline',
          { left: '0%' },
          {
            left: '100%',
            ease: 'none',
            duration: 0.32,
          },
          0.07
        );
        tl.fromTo(
          '.name-wipe-scanline',
          { opacity: 0 },
          { opacity: 1, ease: 'power1.out', duration: 0.03 },
          0.085
        );
        tl.to(
          '.name-wipe-scanline',
          { opacity: 0, ease: 'power1.in', duration: 0.03 },
          0.345
        );

        // Beat 0.36 -> 0.48: Live IST eyebrow fades in right above docked TARUN JANGIR
        tl.fromTo(
          '.split-eyebrow',
          { y: 10, opacity: 0 },
          { y: 0, opacity: 1, ease: 'power2.out', duration: 0.12 },
          0.36
        );

        // Beat 0.40 -> 0.58: Big Industrial Orange role headline enters FIRST
        tl.fromTo(
          '.split-big-text',
          { y: 28, opacity: 0 },
          { y: 0, opacity: 1, ease: 'power2.out', duration: 0.18 },
          0.4
        );

        // Beat 0.54 -> 0.72: Small supporting text & glassy CTAs enter SECOND
        tl.fromTo(
          '.split-small-text',
          { y: 20, opacity: 0 },
          { y: 0, opacity: 1, ease: 'power2.out', duration: 0.18 },
          0.54
        );

        // Beat 0.82 -> 1.00: Exit smoothly in reverse (small text -> big text -> eyebrow + name) into About Me
        tl.to(
          '.split-small-text',
          { y: -14, opacity: 0, ease: 'power2.in', duration: 0.11 },
          0.82
        );
        tl.to(
          '.split-big-text',
          { y: -18, opacity: 0, ease: 'power2.in', duration: 0.11 },
          0.86
        );
        tl.to(
          '.split-eyebrow',
          { y: -10, opacity: 0, ease: 'power2.in', duration: 0.1 },
          0.89
        );
        tl.to(
          '.hero-name-mover',
          { opacity: 0, ease: 'power2.in', duration: 0.1 },
          0.9
        );
        tl.to(
          '.nav-brand-label',
          { opacity: 1, ease: 'power2.out', duration: 0.1 },
          0.9
        );
      };

      // Scroll-scrubbed center-to-top + GPU-cheap text-shadow reveal for #about
      const buildAboutTimeline = () => {
        const aboutChars = gsap.utils.toArray('.about-char');
        const charHighlighted = aboutChars.map((el) => el.dataset.highlight === '1');
        const totalChars = aboutChars.length;
        const prevBuckets = new Array(totalChars).fill(-1);
        const span = 0.085;
        const stepScale = 16;

        const updateBioChars = (progress) => {
          for (let i = 0; i < totalChars; i++) {
            const charStart = (i / Math.max(totalChars - 1, 1)) * (1 - span);
            const rawT = (progress - charStart) / span;
            const t = rawT <= 0 ? 0 : rawT >= 0.995 ? 1 : rawT;
            const bucket =
              t === 0 ? 0 : t === 1 ? stepScale + 1 : Math.round(t * stepScale);
            if (prevBuckets[i] === bucket) continue;
            prevBuckets[i] = bucket;

            const el = aboutChars[i];
            if (t <= 0) {
              el.style.opacity = '0.24';
              el.style.color = 'transparent';
              el.style.textShadow = '0 0 5px var(--text-primary)';
            } else if (t >= 1) {
              el.style.opacity = '1';
              el.style.textShadow = 'none';
              el.style.color = charHighlighted[i] ? 'var(--accent)' : '';
            } else {
              el.style.opacity = (0.24 + 0.76 * t).toFixed(2);
              if (t < 0.42) {
                const blurPx = (5 * (1 - t * 1.35)).toFixed(1);
                el.style.color = 'transparent';
                el.style.textShadow = `0 0 ${blurPx}px var(--text-primary)`;
              } else {
                const blurPx = (2.8 * (1 - t)).toFixed(1);
                const isHl = charHighlighted[i];
                el.style.color = isHl ? 'var(--accent)' : '';
                el.style.textShadow = `0 0 ${blurPx}px ${
                  isHl ? 'var(--accent)' : 'var(--text-primary)'
                }`;
              }
            }
          }
        };

        const getAboutHeaderCenterY = () => {
          const sticky = document.querySelector('.about-sticky');
          const header = document.querySelector('.about-header');
          if (!sticky || !header) return 140;
          const prev = header.style.transform;
          header.style.transform = 'none';
          const sRect = sticky.getBoundingClientRect();
          const hRect = header.getBoundingClientRect();
          header.style.transform = prev;
          return sRect.top + sRect.height / 2 - (hRect.top + hRect.height / 2);
        };

        if (reducedMotion) {
          gsap.set('.about-header', { y: 0, scale: 1, opacity: 1 });
          gsap.set('.about-progress-line', { scaleX: 1 });
          gsap.set('.about-bio', { opacity: 1, y: 0 });
          gsap.set('.about-pills', { opacity: 1, y: 0 });
          updateBioChars(1);
          return;
        }

        updateBioChars(0);

        const aboutTl = gsap.timeline({
          scrollTrigger: {
            trigger: '#about',
            start: 'top top',
            end: 'bottom bottom',
            scrub: 0.6,
            invalidateOnRefresh: true,
          },
        });

        // Materialize in center (scale 0.92 -> 1, opacity 0 -> 1) then glide upward
        aboutTl.fromTo(
          '.about-header',
          { y: () => getAboutHeaderCenterY(), scale: 0.92, opacity: 0 },
          {
            y: () => getAboutHeaderCenterY(),
            scale: 1,
            opacity: 1,
            ease: 'power2.out',
            duration: 0.18,
          },
          0
        );
        aboutTl.to(
          '.about-header',
          { y: 0, ease: 'power2.inOut', duration: 0.18 },
          0.18
        );

        // Thin Industrial Orange horizontal progress hairline synced to #about scroll progress
        aboutTl.fromTo(
          '.about-progress-line',
          { scaleX: 0 },
          { scaleX: 1, ease: 'none', duration: 0.88 },
          0.06
        );

        // Reveal bio container, then sharpen alphabet-by-alphabet
        aboutTl.fromTo(
          '.about-bio',
          { opacity: 0, y: 12 },
          { opacity: 1, y: 0, ease: 'power2.out', duration: 0.1 },
          0.26
        );

        const charReveal = { p: 0 };
        aboutTl.to(
          charReveal,
          {
            p: 1,
            ease: 'none',
            duration: 0.54,
            onUpdate: () => updateBioChars(charReveal.p),
          },
          0.3
        );

        // 3 minimal glass fact pills fade in cleanly near reveal end
        aboutTl.fromTo(
          '.about-pills',
          { y: 14, opacity: 0 },
          { y: 0, opacity: 1, ease: 'power2.out', duration: 0.14 },
          0.8
        );
      };

      buildAboutTimeline();

      // Desktop choreography
      mm.add('(min-width: 768px)', () => {
        buildHeroStageTimeline({
          x: 1.55,
          y: -0.18,
          z: 0.15,
          scale: 0.72,
          rotY: -0.28,
          rotX: 0.03,
        });

        const comp = companionStateRef.current;

        gsap.timeline({
          scrollTrigger: {
            trigger: '#about',
            start: 'top top',
            end: '+=360',
            scrub: 1.0,
          },
        }).to(comp, {
          x: 2.25,
          y: -0.28,
          z: 0.25,
          scale: 0.36,
          rotY: -0.58,
          rotX: 0.05,
          ease: 'power2.inOut',
          immediateRender: false,
        });

        gsap.timeline({
          scrollTrigger: {
            trigger: '#skills',
            start: 'top 92%',
            end: 'top 42%',
            scrub: 1.0,
          },
        }).to(comp, {
          x: -1.85,
          y: -0.15,
          z: 0.25,
          scale: 0.44,
          rotY: 0.55,
          rotX: 0.05,
          ease: 'power2.inOut',
          immediateRender: false,
        });

        gsap.timeline({
          scrollTrigger: {
            trigger: '#projects',
            start: 'top 92%',
            end: 'top 42%',
            scrub: 1.0,
          },
        }).to(comp, {
          x: 1.85,
          y: -0.15,
          z: 0.25,
          scale: 0.44,
          rotY: -0.55,
          rotX: 0.05,
          ease: 'power2.inOut',
          immediateRender: false,
        });

        gsap.timeline({
          scrollTrigger: {
            trigger: '#footer',
            start: 'top 92%',
            end: 'top 48%',
            scrub: 1.0,
          },
        }).to(comp, {
          x: 0,
          y: -0.2,
          z: 0.4,
          scale: 0.54,
          rotY: 0,
          rotX: 0.02,
          ease: 'power2.inOut',
          immediateRender: false,
        });
      });

      // Mobile choreography (< 768px)
      mm.add('(max-width: 767px)', () => {
        buildHeroStageTimeline({
          x: 0,
          y: 0.26,
          z: 0.15,
          scale: 0.44,
          rotY: 0,
          rotX: 0.02,
        });

        gsap.timeline({
          scrollTrigger: {
            trigger: '#about',
            start: 'top top',
            end: '+=340',
            scrub: 1.0,
          },
        }).to(companionStateRef.current, {
          x: 0.72,
          y: -1.5,
          z: 0.25,
          scale: 0.22,
          rotY: -0.34,
          rotX: 0.05,
          ease: 'power2.inOut',
          immediateRender: false,
        });
      });

      // Editorial Index Skills: one-by-one bidirectional reveal + expanding 1px hairlines
      const skillHeader = document.querySelector('.skills-header');
      const skillReveals = gsap.utils.toArray('.skill-row-reveal');
      const skillHairlines = gsap.utils.toArray('.skill-hairline');

      if (reducedMotion) {
        if (skillHeader) gsap.set(skillHeader, { y: 0, opacity: 1 });
        gsap.set(skillReveals, { y: 0, opacity: 1 });
        gsap.set(skillHairlines, { scaleX: 1 });
      } else {
        if (skillHeader) {
          gsap.fromTo(
            skillHeader,
            { y: 20, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              ease: 'power2.out',
              scrollTrigger: {
                trigger: '#skills',
                start: 'top 90%',
                end: 'top 64%',
                scrub: 0.7,
                invalidateOnRefresh: true,
              },
            }
          );
        }

        if (skillReveals.length > 0) {
          const skillsTl = gsap.timeline({
            scrollTrigger: {
              trigger: '.skills-index',
              start: 'top 86%',
              end: 'bottom 70%',
              scrub: 0.8,
              invalidateOnRefresh: true,
            },
          });

          skillReveals.forEach((rowEl, idx) => {
            const startAt = idx * 0.14;
            const hairlineEl = skillHairlines[idx];
            skillsTl.fromTo(
              rowEl,
              { y: 24, opacity: 0 },
              { y: 0, opacity: 1, ease: 'power2.out', duration: 0.24 },
              startAt
            );
            if (hairlineEl) {
              skillsTl.fromTo(
                hairlineEl,
                { scaleX: 0 },
                { scaleX: 1, ease: 'power2.out', duration: 0.28 },
                startAt + 0.04
              );
            }
          });
        }
      }

      // Open Typographic Projects: one-by-one bidirectional reveal + expanding 1px hairlines
      const projectsHeader = document.querySelector('.projects-header');
      const projectReveals = gsap.utils.toArray('.project-row-reveal');
      const projectHairlines = gsap.utils.toArray('.project-hairline');

      if (reducedMotion) {
        if (projectsHeader) gsap.set(projectsHeader, { y: 0, opacity: 1 });
        gsap.set(projectReveals, { y: 0, opacity: 1 });
        gsap.set(projectHairlines, { scaleX: 1 });
      } else {
        if (projectsHeader) {
          gsap.fromTo(
            projectsHeader,
            { y: 22, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              ease: 'power2.out',
              scrollTrigger: {
                trigger: '#projects',
                start: 'top 90%',
                end: 'top 64%',
                scrub: 0.7,
                invalidateOnRefresh: true,
              },
            }
          );
        }

        if (projectReveals.length > 0) {
          const projectsTl = gsap.timeline({
            scrollTrigger: {
              trigger: '.projects-index',
              start: 'top 86%',
              end: 'bottom 70%',
              scrub: 0.8,
              invalidateOnRefresh: true,
            },
          });

          projectReveals.forEach((rowEl, idx) => {
            const startAt = idx * 0.28;
            const hairlineEl = projectHairlines[idx];
            projectsTl.fromTo(
              rowEl,
              { y: 28, opacity: 0 },
              { y: 0, opacity: 1, ease: 'power2.out', duration: 0.36 },
              startAt
            );
            if (hairlineEl) {
              projectsTl.fromTo(
                hairlineEl,
                { scaleX: 0 },
                { scaleX: 1, ease: 'power2.out', duration: 0.4 },
                startAt + 0.06
              );
            }
          });
        }
      }
    }, appRootRef);

    ScrollTrigger.refresh();
    handleNativeScroll();
    document.fonts?.ready.then(() => {
      ScrollTrigger.refresh();
    });

    return () => {
      lenisRef.current = null;
      window.removeEventListener('scroll', handleNativeScroll);
      ctx.revert();
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  }, [reducedMotion]);

  // Safely pause/resume Lenis and body scroll when modal opens/closes without recreating Lenis
  useEffect(() => {
    isPausedRef.current = contactOpen;
    if (contactOpen) {
      lenisRef.current?.stop();
      document.body.style.overflow = 'hidden';
    } else {
      lenisRef.current?.start();
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
    };
  }, [contactOpen]);

  const handleStatusChange = useCallback((status, meta) => {
    setPortraitStatus(status);
    if (status === 'fallback' && meta?.message) {
      setFallbackMessage(meta.message);
    }
  }, []);

  const handleModelStatus = useCallback((status) => {
    setModelStatus(status);
  }, []);

  const handleOpenContact = useCallback(() => {
    setContactOpen(true);
  }, []);

  const handleCloseContact = useCallback(() => {
    setContactOpen(false);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleToggleCapsule = useCallback(() => {
    setCapsulePhase((prev) => {
      if (prev === 'free') return 'capturing';
      if (prev === 'contained') return 'releasing';
      return prev;
    });
  }, []);

  const handleNavigateSection = useCallback((selector) => {
    const offset =
      selector === '#about' ? Math.round(window.innerHeight * 0.9) : 0;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(selector, { duration: 1.1, offset });
    } else {
      const target = document.querySelector(selector);
      if (target) {
        window.scrollTo({
          top: target.offsetTop + offset,
          behavior: 'smooth',
        });
      }
    }
  }, []);

  const isPortraitReady = portraitStatus === 'ready' || portraitStatus === 'fallback';

  return (
    <main
      ref={appRootRef}
      className="relative w-full bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors duration-300"
    >
      {/* Top-edge Industrial Orange scroll progress hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[2px] bg-black/5 dark:bg-white/[0.04]"
      >
        <div
          ref={scrollBarRef}
          style={{ transform: 'scaleX(0)' }}
          className="h-full w-full origin-left bg-[var(--accent)] will-change-transform"
        />
      </div>

      {/* Site-wide elastic Gravity Mesh at base layer (z-0) */}
      <GravityMeshBackground
        isLightMode={isLightMode}
        reducedMotion={reducedMotion}
        morphProgressRef={morphProgressRef}
      />

      {/* Atmospheric cloud cursor behind 3D Canvas & UI (z-1) */}
      <CloudCursor
        isLightMode={isLightMode}
        isPaused={contactOpen}
        reducedMotion={reducedMotion}
        morphProgressRef={morphProgressRef}
      />

      {/* Light-Mode-only Warm Paper radial grid feather strictly behind PhotoDots (z-2) */}
      <div
        aria-hidden="true"
        className="hero-portrait-feather pointer-events-none fixed inset-0 z-[2]"
      >
        <div
          className="h-full w-full transition-opacity duration-300"
          style={{
            opacity: isLightMode ? 1 : 0,
            background:
              'radial-gradient(ellipse 30vh 38vh at 50% 41vh, rgba(245, 244, 240, 0.85) 0%, rgba(245, 244, 240, 0.48) 48%, rgba(245, 244, 240, 0.12) 78%, transparent 100%)',
          }}
        />
      </div>

      {/* Fixed full-screen transparent Three.js Canvas (z-10, above CloudCursor) */}
      <div className="fixed inset-0 z-10 h-screen w-screen">
        <Canvas
          camera={{ position: [0, 0, 5], fov: 50 }}
          dpr={[1, 1.5]}
          gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
        >
          <TransparentSceneClear />
          <UpsideDownSpores
            count={84}
            isPausedRef={isPausedRef}
            reducedMotion={reducedMotion}
            isLightMode={isLightMode}
          />
          <PhotoDots
            src={PORTFOLIO_CONFIG.portraitSrc}
            morphTargetData={morphTargetData}
            morphProgressRef={morphProgressRef}
            companionStateRef={companionStateRef}
            isPausedRef={isPausedRef}
            isLightMode={isLightMode}
            onStatusChange={handleStatusChange}
            onParticleCountReady={setParticleCount}
          />
          <LegoTrail
            companionStateRef={companionStateRef}
            morphProgressRef={morphProgressRef}
            isPausedRef={isPausedRef}
            isMobile={isMobile}
            reducedMotion={reducedMotion}
          />
          <LegoCompanion
            src={PORTFOLIO_CONFIG.stage2ModelSrc}
            particleCount={particleCount}
            morphProgressRef={morphProgressRef}
            companionStateRef={companionStateRef}
            isPausedRef={isPausedRef}
            tooltipRef={tooltipRef}
            legoHostRef={legoHostRef}
            onSampled={setMorphTargetData}
            onModelStatus={handleModelStatus}
            onOpenContact={handleOpenContact}
            isMobile={isMobile}
            reducedMotion={reducedMotion}
            isLightMode={isLightMode}
          />
        </Canvas>
      </div>

      {/* Lightweight HTML hover tooltip outside Canvas */}
      <div
        ref={tooltipRef}
        aria-hidden="true"
        style={{ opacity: 0, left: 0, top: 0 }}
        className="glass-surface theme-text-primary pointer-events-none fixed z-30 whitespace-nowrap rounded-full px-3 py-1 font-mono-cue text-[11px] tracking-wide transition-opacity duration-150"
      >
        Click me to say hi
      </div>

      {/* Scrollable HTML sections layered cleanly over the Canvas (z-20) */}
      <PortfolioSections
        portraitStatus={portraitStatus}
        fallbackMessage={fallbackMessage}
        modelStatus={modelStatus}
        theme={theme}
        isPaused={contactOpen}
        reducedMotion={reducedMotion}
        onToggleTheme={handleToggleTheme}
        onOpenContact={handleOpenContact}
        onNavigateSection={handleNavigateSection}
      />

      {/* Real-time 3D Volumetric Raymarched Venom Symbiote overlay (z-40) */}
      <VenomSymbiote
        isLightMode={isLightMode}
        isPaused={contactOpen}
        reducedMotion={reducedMotion}
        morphProgressRef={morphProgressRef}
        legoHostRef={legoHostRef}
        capsuleHostRef={capsuleHostRef}
        capsulePhase={capsulePhase}
        onCapsulePhaseChange={setCapsulePhase}
      />

      {/* Interactive Architectural Symbiote Containment Capsule (z-50) */}
      <SymbioteCapsule
        phase={capsulePhase}
        isLightMode={isLightMode}
        onToggle={handleToggleCapsule}
        capsuleHostRef={capsuleHostRef}
      />

      {/* Top-level Contact Modal outside Canvas */}
      <ContactModalErrorBoundary isOpen={contactOpen} onClose={handleCloseContact}>
        <ContactModal isOpen={contactOpen} onClose={handleCloseContact} />
      </ContactModalErrorBoundary>

      {/* Smooth preloader overlay */}
      <Preloader isReady={isPortraitReady} />
    </main>
  );
}
