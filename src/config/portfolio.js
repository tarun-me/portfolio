export const PORTFOLIO_CONFIG = {
  name: 'TARUN JANGIR',
  subtitle: 'Developer & Designer',
  scrollCue: 'SCROLL TO EXPLORE',
  portraitSrc: '/me.png',
  stage2ModelSrc: '/my-lego.glb',
  contact: {
    email: 'tarunjangir9413@gmail.com',
    github: 'https://github.com/Tarun-me',
    instagram: 'https://instagram.com/Tarun.me_',
  },
  aboutBio:
    "Hey, I'm Tarun Jangir. I'm a developer and designer who likes sitting right at the intersection of code and aesthetics. Whether it's WebGL particle physics, scroll-driven storytelling, or razor-sharp interfaces, I care about making the web feel tactile and alive—never generic, never boring.",
  aboutHighlights: [
    'WebGL particle physics',
    'scroll-driven storytelling',
    'razor-sharp interfaces',
  ],
  aboutPills: ['19 · India', 'React · Three.js · GSAP', 'Open to Build'],
  skills: [
    { index: '01', name: 'React & Three.js', category: 'INTERACTIVE 3D' },
    { index: '02', name: 'GSAP & Lenis', category: 'MOTION' },
    { index: '03', name: 'TypeScript & JavaScript', category: 'FRONTEND' },
    { index: '04', name: 'Tailwind CSS & UI Architecture', category: 'DESIGN SYSTEMS' },
    { index: '05', name: 'Kotlin & Java', category: 'ANDROID' },
    { index: '06', name: 'Python & Automation', category: 'SCRIPTING' },
    { index: '07', name: 'SQL & Supabase', category: 'DATABASES' },
  ],
  projects: [
    {
      id: '01',
      title: 'Chessera',
      tag: 'Android & WebGL',
      year: '2026',
      description:
        'Ad-free Android chess app with Liquid Glass UI, offline Stockfish 19, 3D WebGL boards, and Lichess multiplayer.',
      tech: ['JavaScript', 'Kotlin', 'Java', 'WebGL'],
      repoUrl: 'https://github.com/Tarun-me/chessera',
      liveUrl: 'https://github.com/Tarun-me/chessera/releases',
      liveLabel: 'Releases',
    },
    {
      id: '02',
      title: 'Sarkari View',
      tag: 'Serverless Automation',
      year: '2026',
      description:
        'Automated government exam scraper running via GitHub Actions, Selenium, Groq Llama 3.3, and Supabase.',
      tech: ['Python', 'HTML', 'Selenium', 'Supabase'],
      repoUrl: 'https://github.com/Tarun-me/sarkari-view',
      liveUrl: null,
      liveLabel: null,
    },
  ],
};
