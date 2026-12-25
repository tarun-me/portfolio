import { useEffect, useMemo, useRef, useState } from 'react';
import { PORTFOLIO_CONFIG } from '../config/portfolio';
import { getISTGreeting } from '../utils/istGreeting';
import ProjectCursorPreview from './ProjectCursorPreview';

function tokenizeBioWords(text, highlights) {
  const ranges = [];
  for (const phrase of highlights) {
    const start = text.indexOf(phrase);
    if (start !== -1) {
      ranges.push({ start, end: start + phrase.length });
    }
  }

  const words = [];
  let currentWord = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') {
      if (currentWord.length > 0) {
        words.push(currentWord);
        currentWord = [];
      }
    } else {
      const isHighlight = ranges.some((r) => i >= r.start && i < r.end);
      currentWord.push({ char: ch, isHighlight });
    }
  }
  if (currentWord.length > 0) {
    words.push(currentWord);
  }
  return words;
}
import {
  CheckIcon,
  CopyIcon,
  GitHubIcon,
  InstagramIcon,
  MailIcon,
  MoonIcon,
  SunIcon,
} from './Icons';

function VenomWords({ text, className = '' }) {
  if (!text) return null;
  const words = text.split(' ');
  return words.map((word, idx) => (
    <span key={`${word}-${idx}`}>
      <span
        data-venom-word="true"
        className={`inline-block whitespace-nowrap ${className}`.trim()}
      >
        {word}
      </span>
      {idx < words.length - 1 ? ' ' : ''}
    </span>
  ));
}

/**
 * Scrollable portfolio sections layered over the fixed 3D Canvas:
 * 1. Sticky Hero-to-Split Stage (centered portrait -> right LEGO + left sharp name + IST greeting + small text)
 * 2. Dedicated About Me section
 * 3. Dedicated Skills section
 * 4. Featured Projects (bidirectional off-screen GSAP fly-in/out cards)
 * 5. Footer (icon-only social & email glass buttons)
 */
export default function PortfolioSections({
  portraitStatus,
  fallbackMessage,
  modelStatus,
  theme,
  isPaused,
  reducedMotion,
  onToggleTheme,
  onOpenContact,
  onNavigateSection,
}) {
  const [copiedFooter, setCopiedFooter] = useState(false);
  const [istGreeting, setIstGreeting] = useState(() => getISTGreeting());
  const [hoveredProjectId, setHoveredProjectId] = useState(null);
  const [expandedProjectId, setExpandedProjectId] = useState(null);
  const projectsSectionRef = useRef(null);
  const previewPointerRef = useRef({ x: 0, y: 0, hasMoved: false });
  const isLightMode = theme === 'light';
  const bioWords = useMemo(
    () =>
      tokenizeBioWords(
        PORTFOLIO_CONFIG.aboutBio,
        PORTFOLIO_CONFIG.aboutHighlights
      ),
    []
  );

  useEffect(() => {
    const intervalId = setInterval(() => {
      setIstGreeting(getISTGreeting());
    }, 60_000);
    return () => clearInterval(intervalId);
  }, []);

  // Auto-hide floating cursor preview if #projects leaves viewport, window blurs, or scroll moves away
  useEffect(() => {
    const section = projectsSectionRef.current;
    if (!section) return undefined;

    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) {
          setHoveredProjectId(null);
        }
      },
      { threshold: 0.05 }
    );
    io.observe(section);

    const handleBlur = () => setHoveredProjectId(null);
    window.addEventListener('blur', handleBlur);

    return () => {
      io.disconnect();
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  useEffect(() => {
    if (!hoveredProjectId) return undefined;
    const handleScrollSync = () => {
      const ptr = previewPointerRef.current;
      if (!ptr.hasMoved) return;
      const el = document.elementFromPoint(ptr.x, ptr.y);
      const row = el?.closest?.('[data-project-id]');
      const nextId = row?.getAttribute('data-project-id') || null;
      if (nextId !== hoveredProjectId) {
        setHoveredProjectId(nextId);
      }
    };
    window.addEventListener('scroll', handleScrollSync, { passive: true });
    return () => window.removeEventListener('scroll', handleScrollSync);
  }, [hoveredProjectId]);

  const toggleProjectExpand = (id) => {
    setExpandedProjectId((prev) => (prev === id ? null : id));
  };

  const handleCopyEmail = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(PORTFOLIO_CONFIG.contact.email);
      } else {
        const area = document.createElement('textarea');
        area.value = PORTFOLIO_CONFIG.contact.email;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopiedFooter(true);
      setTimeout(() => setCopiedFooter(false), 2000);
    } catch {
      setCopiedFooter(false);
    }
  };

  return (
    <div className="pointer-events-none relative z-20 overflow-x-clip">
      {/* Subtle outer-edge atmosphere only (center kept clear for portrait visibility) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 transition-opacity duration-500"
        style={{
          opacity: isLightMode ? 0.35 : 1,
          background: isLightMode
            ? 'radial-gradient(circle at 18% 20%, rgba(230, 69, 0, 0.06) 0%, transparent 45%), radial-gradient(circle at 82% 80%, rgba(17, 17, 19, 0.04) 0%, transparent 45%)'
            : 'radial-gradient(circle at 15% 22%, rgba(255, 77, 0, 0.11) 0%, transparent 42%), radial-gradient(circle at 85% 78%, rgba(255, 130, 60, 0.06) 0%, transparent 44%)',
        }}
      />

      {/* Subtle dark-mode film grain overlay */}
      {!isLightMode && (
        <div
          aria-hidden="true"
          className="ambient-grain pointer-events-none fixed inset-0 z-30 opacity-[0.03]"
        />
      )}

      {/* Minimal frosted glass navigation bar with Theme Toggle */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-5 py-5 sm:px-10 sm:py-7">
        <button
          type="button"
          onClick={() => onNavigateSection?.('#hero-stage')}
          className="nav-brand-label theme-text-primary pointer-events-auto flex items-center gap-2.5 text-left font-display text-sm font-semibold transition-colors"
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent)]" />
          <span>Tarun Jangir</span>
        </button>

        <nav aria-label="Primary" className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateSection?.('#about')}
            className="glass-btn hidden rounded-lg px-3.5 py-2 font-mono-cue text-xs sm:inline-flex"
          >
            About
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection?.('#skills')}
            className="glass-btn hidden rounded-lg px-3.5 py-2 font-mono-cue text-xs sm:inline-flex"
          >
            Skills
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection?.('#projects')}
            className="glass-btn hidden rounded-lg px-3.5 py-2 font-mono-cue text-xs sm:inline-flex"
          >
            Projects
          </button>
          <button
            type="button"
            onClick={onOpenContact}
            className="glass-btn-accent rounded-lg px-3.5 py-2 font-mono-cue text-xs"
          >
            Contact
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isLightMode ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            title={isLightMode ? 'Dark Mode' : 'Light Mode'}
            className="glass-btn flex items-center gap-1.5 rounded-lg px-3 py-2 font-mono-cue text-xs"
          >
            {isLightMode ? (
              <>
                <MoonIcon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Dark</span>
              </>
            ) : (
              <>
                <SunIcon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Light</span>
              </>
            )}
          </button>
        </nav>
      </header>

      {/* Non-blocking status notices if public assets are missing */}
      <div className="pointer-events-none fixed inset-x-0 top-16 z-30 flex flex-col items-center gap-2 px-4">
        {portraitStatus === 'fallback' && (
          <div className="glass-surface max-w-md rounded-xl px-4 py-2 text-center">
            <p className="theme-text-accent font-mono-cue text-xs">
              Portrait fallback active — add public/me.png
            </p>
            {fallbackMessage && (
              <p className="theme-text-muted mt-0.5 text-xs">{fallbackMessage}</p>
            )}
          </div>
        )}
        {modelStatus === 'missing' && (
          <div className="glass-surface max-w-md rounded-xl px-4 py-2 text-center">
            <p className="font-mono-cue text-xs text-amber-400">
              3D model missing — place your GLB at public/my-lego.glb
            </p>
          </div>
        )}
      </div>

      {/* SECTION 1 & 2: UNIFIED STICKY HERO-TO-SPLIT CHOREOGRAPHY */}
      <section id="hero-stage" className="relative min-h-[225vh] overflow-x-clip">
        <div id="hero" className="sticky top-0 h-screen w-full overflow-x-clip">
          {/* Left-column split composition (safely below fixed navbar) */}
          <div className="flex h-full w-full flex-col px-5 pt-20 pb-10 sm:px-12 sm:pt-28 md:justify-center md:pt-16 md:pb-0 lg:px-20">
            <div className="flex h-full flex-col md:h-auto md:w-[50%] lg:w-[46%]">
              {/* Live IST eyebrow above docked TARUN JANGIR */}
              <div className="split-eyebrow mb-1.5 sm:mb-2">
                <p className="font-mono-cue theme-text-accent text-[11px] font-medium tracking-[0.26em] uppercase sm:text-xs">
                  {istGreeting} — I&apos;m
                </p>
              </div>

              {/* Invisible pixel-exact top-left dock target for the gliding TARUN JANGIR name */}
              <div
                aria-hidden="true"
                className="hero-name-dock h-8 w-56 sm:h-11 sm:w-80"
              />

              {/* Staggered left-column text stack (Big Industrial Orange role first, small text second) */}
              <div className="split-left-stack mt-auto md:mt-5">
                <div className="split-big-text">
                  <h2 className="font-sharp text-3xl font-bold leading-[1.03] tracking-[-0.03em] text-[var(--accent)] sm:text-5xl lg:text-6xl">
                    <VenomWords text="Creative Developer." />
                  </h2>
                </div>

                <div className="split-small-text">
                  <p className="theme-text-secondary font-display mt-4 max-w-md text-sm leading-relaxed sm:text-base">
                    <VenomWords text="Developer & designer building tactile WebGL scenes, scroll-driven stories, and sharp interfaces." />
                  </p>

                  <div className="pointer-events-auto mt-6 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onNavigateSection?.('#projects')}
                      className="glass-btn-accent rounded-xl px-5 py-2.5 font-mono-cue text-xs tracking-wider uppercase"
                    >
                      View Projects
                    </button>
                    <button
                      type="button"
                      onClick={onOpenContact}
                      className="glass-btn rounded-xl px-5 py-2.5 font-mono-cue text-xs tracking-wider uppercase"
                    >
                      Contact
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Initial bottom-center hero name + helper lockup */}
          <div className="pointer-events-none absolute inset-x-0 bottom-9 flex flex-col items-center px-5 text-center sm:bottom-11 sm:px-10">
            <div className="hero-helper-fade mb-2.5 h-[2px] w-44 bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent accent-rule-glow sm:w-80" />

            {/* Moving name wrapper: glides diagonally from bottom-center -> top-left dock while scanline-wiping */}
            <div
              className="hero-name-mover relative inline-grid overflow-visible whitespace-nowrap will-change-transform"
              style={{ transformOrigin: 'left top' }}
            >
              <h1
                className="name-serif-layer font-editorial hero-title-outline col-start-1 row-start-1 m-0 block py-1 text-left text-2xl font-bold leading-[1.15] tracking-[0.1em] uppercase sm:text-5xl sm:tracking-[0.12em] md:text-6xl"
                style={{ clipPath: 'inset(-12px 0% -12px 0%)' }}
              >
                <VenomWords text={PORTFOLIO_CONFIG.name} />
              </h1>
              <span
                aria-hidden="true"
                className="name-sharp-layer font-sharp theme-text-primary pointer-events-none col-start-1 row-start-1 block py-1 text-left text-2xl font-bold leading-[1.15] tracking-[0.1em] uppercase sm:text-5xl sm:tracking-[0.12em] md:text-6xl"
                style={{ clipPath: 'inset(-12px 100% -12px 0%)' }}
              >
                <VenomWords text={PORTFOLIO_CONFIG.name} />
              </span>
              <span
                aria-hidden="true"
                className="name-wipe-scanline pointer-events-none absolute top-0 bottom-0 left-0 w-[2px] -translate-x-1/2 bg-[var(--accent)] opacity-0 shadow-[0_0_12px_var(--accent),0_0_4px_rgba(255,255,255,0.85)]"
              />
            </div>

            <div className="hero-helper-fade mt-2.5 flex w-full max-w-md flex-col items-center">
              <div className="flex w-full items-center gap-3">
                <span className="h-[2px] flex-1 bg-gradient-to-r from-transparent to-[var(--accent)] accent-rule-glow" />
                <p className="theme-text-primary font-display text-[11px] font-semibold tracking-[0.22em] uppercase sm:text-xs sm:tracking-[0.32em]">
                  {PORTFOLIO_CONFIG.subtitle}
                </p>
                <span className="h-[2px] flex-1 bg-gradient-to-l from-transparent to-[var(--accent)] accent-rule-glow" />
              </div>

              <div className="animate-cue mt-6 flex flex-col items-center gap-2">
                <span className="theme-text-accent font-mono-cue text-[10px] tracking-[0.2em] uppercase sm:text-[11px] sm:tracking-[0.32em]">
                  {PORTFOLIO_CONFIG.scrollCue}
                </span>
                <div className="h-5 w-px bg-gradient-to-b from-[var(--accent)] to-transparent" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: DEDICATED ABOUT ME SECTION (Open Center-to-Top + Letter Blur-Fade Reveal) */}
      <section
        id="about"
        className="pointer-events-none relative -mt-[100vh] min-h-[215vh] overflow-x-clip"
      >
        <div
          className="about-sticky pointer-events-none sticky top-0 flex h-screen w-full flex-col items-center justify-center px-5 pt-20 pb-20 sm:px-12 sm:pb-12 lg:px-20"
          style={{ transform: 'translateZ(0)', contain: 'layout style paint' }}
        >
          <div className="about-stage-inner flex w-full max-w-2xl flex-col items-center text-center md:max-w-[660px]">
            {/* Header materializes in viewport center then glides upward to top */}
            <div className="about-header flex flex-col items-center opacity-0 will-change-transform">
              <div className="flex items-center gap-3">
                <span className="h-[2px] w-6 bg-[var(--accent)] accent-rule-glow" />
                <span className="theme-text-accent font-mono-cue text-[11px] tracking-[0.26em] uppercase">
                  01 // Profile
                </span>
                <span className="h-[2px] w-6 bg-[var(--accent)] accent-rule-glow" />
              </div>

              <h2 className="font-editorial section-heading-accent mt-2 text-2xl font-bold tracking-[0.12em] uppercase sm:text-4xl">
                <VenomWords text="About Me" />
              </h2>

              {/* Thin Industrial Orange progress hairline synced to #about scroll progress */}
              <div
                aria-hidden="true"
                className="mt-3 h-[2px] w-36 overflow-hidden rounded-full bg-[#71717a]/25 sm:w-48"
              >
                <div
                  className="about-progress-line h-full w-full origin-left bg-[var(--accent)] shadow-[0_0_8px_var(--accent)] will-change-transform"
                  style={{ transform: 'scaleX(0)' }}
                />
              </div>
            </div>

            {/* Open hero-matched sharp bio (no card container so CloudCursor stays visible behind) */}
            <p className="about-bio font-sharp theme-text-primary mt-6 text-[17px] leading-[1.45] font-medium tracking-[-0.015em] opacity-0 sm:mt-8 sm:text-2xl sm:leading-[1.42] md:text-[1.68rem] md:leading-[1.4]">
              {bioWords.map((word, wIdx) => (
                <span key={wIdx}>
                  <span data-venom-word="true" className="inline-block whitespace-nowrap">
                    {word.map((item, cIdx) => (
                      <span
                        key={cIdx}
                        data-highlight={item.isHighlight ? '1' : '0'}
                        className="about-char inline-block"
                        style={{
                          opacity: 0.24,
                          color: 'transparent',
                          textShadow: '0 0 5px var(--text-primary)',
                        }}
                      >
                        {item.char}
                      </span>
                    ))}
                  </span>
                  {wIdx < bioWords.length - 1 ? ' ' : ''}
                </span>
              ))}
            </p>

            {/* 3 minimal real-glass fact pills */}
            <div className="about-pills pointer-events-auto mt-7 flex flex-wrap items-center justify-center gap-2.5 opacity-0 sm:mt-9 sm:gap-3">
              {PORTFOLIO_CONFIG.aboutPills.map((pill) => (
                <span
                  key={pill}
                  className="glass-surface theme-text-secondary rounded-full px-4 py-1.5 font-mono-cue text-[11px] tracking-[0.14em] uppercase"
                >
                  {pill}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: DEDICATED SKILLS SECTION (Open Editorial Index) */}
      <section
        id="skills"
        className="relative flex items-center overflow-x-hidden px-5 py-16 sm:px-12 sm:py-24 lg:px-20"
      >
        <div className="w-full md:ml-auto md:w-[58%] lg:w-[56%]">
          <div className="skills-header">
            <div className="flex items-center gap-3">
              <span className="h-[2px] w-8 bg-[var(--accent)] accent-rule-glow" />
              <span className="theme-text-accent font-mono-cue text-[11px] tracking-[0.24em] uppercase">
                02 // Stack
              </span>
            </div>
            <h2 className="font-editorial section-heading-accent mt-2 text-2xl font-bold tracking-[0.1em] uppercase sm:text-4xl">
              <VenomWords text="Skills" />
            </h2>
          </div>

          <div className="skills-index pointer-events-auto mt-8">
            {PORTFOLIO_CONFIG.skills.map((skill) => (
              <div key={skill.index} className="skill-row relative">
                <div className="skill-row-reveal will-change-transform">
                  <div className="skill-row-content flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 sm:py-5">
                    <div className="flex items-baseline gap-4 sm:gap-6">
                      <span className="skill-index font-mono-cue theme-text-muted w-6 shrink-0 text-xs font-medium tracking-[0.16em]">
                        {skill.index}
                      </span>
                      <span className="font-sharp theme-text-primary text-lg font-bold tracking-[-0.02em] sm:text-xl md:text-2xl">
                        <VenomWords text={skill.name} />
                      </span>
                    </div>
                    <span className="skill-cat font-sharp theme-text-secondary pl-10 text-[11px] font-semibold tracking-[0.16em] uppercase sm:pl-0 sm:text-right sm:text-xs">
                      <VenomWords text={skill.category} />
                    </span>
                  </div>

                  {/* Expanding 1px hairline + hover Industrial Orange underline sweep */}
                  <div className="skill-hairline relative h-px w-full will-change-transform">
                    <div
                      aria-hidden="true"
                      className="skill-hairline-accent pointer-events-none absolute inset-0"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 5: FEATURED PROJECTS (Concept 4: Open Rows + Floating Velocity-Tilted Preview) */}
      <section
        id="projects"
        ref={projectsSectionRef}
        className="relative flex scroll-mt-24 items-center overflow-x-clip px-5 pt-28 pb-24 sm:px-12 md:pt-32 md:pb-28 lg:px-20"
      >
        <div className="w-full md:w-[62%] lg:w-[58%]">
          <div className="projects-header">
            <div className="flex items-center gap-3">
              <span className="h-[2px] w-8 bg-[var(--accent)] accent-rule-glow" />
              <span className="theme-text-accent font-mono-cue text-[11px] tracking-[0.24em] uppercase">
                03 // Works
              </span>
            </div>
            <h2 className="font-editorial section-heading-accent mt-2 text-2xl font-bold tracking-[0.1em] uppercase sm:text-4xl">
              <VenomWords text="Projects" />
            </h2>
          </div>

          <div
            className="projects-index pointer-events-auto mt-9"
            onPointerMove={(e) => {
              if (e.pointerType === 'touch') return;
              previewPointerRef.current.x = e.clientX;
              previewPointerRef.current.y = e.clientY;
              previewPointerRef.current.hasMoved = true;
            }}
            onPointerLeave={() => setHoveredProjectId(null)}
          >
            {PORTFOLIO_CONFIG.projects.map((project) => {
              const isExpanded = expandedProjectId === project.id;
              return (
                <article
                  key={project.id}
                  data-project-id={project.id}
                  className="project-row relative"
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'touch') return;
                    previewPointerRef.current.x = e.clientX;
                    previewPointerRef.current.y = e.clientY;
                    previewPointerRef.current.hasMoved = true;
                    setHoveredProjectId(project.id);
                  }}
                >
                  <div className="project-row-reveal will-change-transform">
                    <div className="project-row-content flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:py-7">
                      <h3 className="m-0 flex min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => toggleProjectExpand(project.id)}
                          aria-expanded={isExpanded}
                          className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-4 text-left focus:outline-none sm:gap-6"
                        >
                          <span
                            className={`project-index font-mono-cue w-6 shrink-0 text-xs font-medium tracking-[0.16em] ${
                              isExpanded ? 'text-[var(--accent)]' : 'theme-text-muted'
                            }`}
                          >
                            {project.id}
                          </span>
                          <span className="font-sharp theme-text-primary text-2xl font-bold tracking-[-0.025em] sm:text-3xl md:text-4xl">
                            <VenomWords text={project.title} />
                          </span>
                        </button>
                      </h3>

                      <div className="flex shrink-0 items-center gap-3 pl-10 sm:gap-4 sm:pl-0">
                        <span className="font-sharp theme-text-secondary hidden text-[11px] font-semibold tracking-[0.16em] uppercase sm:inline sm:text-xs">
                          <VenomWords text={project.tag} />
                        </span>
                        <span className="font-mono-cue theme-text-muted text-xs tabular-nums">
                          {project.year}
                        </span>

                        {project.liveUrl && (
                          <a
                            href={project.liveUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="glass-btn-accent rounded-lg px-3 py-1.5 font-mono-cue text-[11px]"
                          >
                            {project.liveLabel || 'Live'}
                          </a>
                        )}

                        <a
                          href={project.repoUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`${project.title} GitHub repository`}
                          title="GitHub Repository"
                          className="glass-icon-btn flex h-8 w-8 items-center justify-center rounded-lg"
                        >
                          <GitHubIcon className="h-4 w-4" />
                        </a>
                      </div>
                    </div>

                    {/* Borderless inline detail strip (click-to-expand on desktop & mobile) */}
                    <div
                      className="project-expand-grid"
                      data-expanded={isExpanded ? 'true' : 'false'}
                    >
                      <div className="project-expand-inner">
                        <div className="pl-10 pb-6 pr-2 sm:pl-12">
                          <p className="font-sharp theme-text-secondary text-[11px] font-semibold tracking-[0.16em] uppercase sm:hidden">
                            {project.tag}
                          </p>
                          <p className="theme-text-secondary font-sharp mt-1 max-w-2xl text-sm leading-relaxed sm:mt-0 sm:text-base">
                            <VenomWords text={project.description} />
                          </p>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap gap-2">
                              {project.tech.map((item) => (
                                <span
                                  key={item}
                                  className="theme-chip rounded-md px-2.5 py-1 font-mono-cue text-xs"
                                >
                                  {item}
                                </span>
                              ))}
                            </div>

                            <div className="flex items-center gap-2">
                              <a
                                href={project.repoUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="glass-btn rounded-lg px-3 py-1.5 font-mono-cue text-[11px]"
                              >
                                Source
                              </a>
                              {project.liveUrl && (
                                <a
                                  href={project.liveUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="glass-btn-accent rounded-lg px-3 py-1.5 font-mono-cue text-[11px]"
                                >
                                  {project.liveLabel || 'Live'}
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Expanding 1px hairline + hover Industrial Orange underline sweep */}
                    <div className="project-hairline relative h-px w-full will-change-transform">
                      <div
                        aria-hidden="true"
                        className="project-hairline-accent pointer-events-none absolute inset-0"
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <ProjectCursorPreview
        hoveredProjectId={
          hoveredProjectId && hoveredProjectId !== expandedProjectId
            ? hoveredProjectId
            : null
        }
        pointerRef={previewPointerRef}
        isLightMode={isLightMode}
        isPaused={isPaused}
        reducedMotion={reducedMotion}
      />

      {/* SECTION 6: FOOTER (Icon-only social & email glass buttons) */}
      <footer
        id="footer"
        className="relative flex min-h-[58vh] flex-col items-center justify-center px-5 pt-16 pb-28 text-center md:py-24"
      >
        <div className="h-[2px] w-24 bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent accent-rule-glow" />
        <h2 className="font-editorial section-heading-accent mt-4 text-2xl font-bold tracking-[0.12em] uppercase sm:text-4xl">
          <VenomWords text="Connect" />
        </h2>

        <div className="pointer-events-auto mt-7 flex flex-wrap items-center justify-center gap-3">
          <a
            href={PORTFOLIO_CONFIG.contact.github}
            target="_blank"
            rel="noreferrer"
            aria-label="Tarun Jangir on GitHub"
            title="GitHub"
            className="glass-icon-btn flex h-11 w-11 items-center justify-center rounded-xl"
          >
            <GitHubIcon className="h-5 w-5" />
          </a>

          <a
            href={PORTFOLIO_CONFIG.contact.instagram}
            target="_blank"
            rel="noreferrer"
            aria-label="Tarun Jangir on Instagram"
            title="Instagram"
            className="glass-icon-btn flex h-11 w-11 items-center justify-center rounded-xl"
          >
            <InstagramIcon className="h-5 w-5" />
          </a>

          <a
            href={`mailto:${PORTFOLIO_CONFIG.contact.email}`}
            aria-label={`Email ${PORTFOLIO_CONFIG.contact.email}`}
            title={`Email ${PORTFOLIO_CONFIG.contact.email}`}
            className="glass-icon-btn flex h-11 w-11 items-center justify-center rounded-xl"
          >
            <MailIcon className="h-5 w-5" />
          </a>

          <button
            type="button"
            onClick={handleCopyEmail}
            aria-label={
              copiedFooter ? 'Email copied' : `Copy ${PORTFOLIO_CONFIG.contact.email}`
            }
            title={
              copiedFooter ? 'Copied!' : `Copy ${PORTFOLIO_CONFIG.contact.email}`
            }
            className="glass-icon-btn flex h-11 w-11 items-center justify-center rounded-xl"
          >
            {copiedFooter ? (
              <CheckIcon className="h-5 w-5 text-emerald-500" />
            ) : (
              <CopyIcon className="h-5 w-5" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenContact}
            aria-label="Open message dialog"
            title="Send a message"
            className="glass-btn-accent rounded-xl px-4 py-2.5 font-mono-cue text-xs tracking-wider uppercase"
          >
            Message
          </button>
        </div>

        <p className="theme-text-muted mt-10 font-mono-cue text-xs">
          © {new Date().getFullYear()} Tarun Jangir
        </p>
      </footer>
    </div>
  );
}
