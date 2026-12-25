# Tarun Jangir — Portfolio

Interactive 3D developer and designer portfolio featuring real-time WebGL particle morphing, scroll-driven choreography, an interactive raymarched symbiote with a containment capsule, and dark/light mode support.

**Live Demo:** _Coming soon (Cloudflare Pages)_

## Tech Stack

- **Framework:** React 19, Vite 6
- **3D & Shaders:** Three.js, React Three Fiber, Drei, custom GLSL raymarched SDF shader
- **Motion:** GSAP (ScrollTrigger), Lenis smooth scroll
- **Styling:** Tailwind CSS 4

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

## Production Build

```bash
npm run build
npm run preview
```

Outputs static assets to `dist/`. Deployed via Cloudflare Pages with `base: '/'` and SPA fallback routing in `public/_redirects`.

## License

[MIT](./LICENSE) © 2026 Tarun Jangir
