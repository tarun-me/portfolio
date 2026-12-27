# Tarun Jangir — Portfolio

Interactive 3D developer and designer portfolio built with React, Three.js, GSAP, and custom GLSL shaders.

**Live Site:** [https://tarun-jangir.pages.dev/](https://tarun-jangir.pages.dev/)

## Highlights

- **Interactive Particle Portrait (`PhotoDots`)** — Samples `/me.png` into a 3D point cloud with swept-segment magnetic cursor repulsion, Dark Mode depth, and Light Mode print-halftone ink contrast (`#18181B`) with `#E64500` displacement accents.
- **Scroll-Driven GLB Morph & 3D LEGO Companion** — Uses `MeshSurfaceSampler` on `public/my-lego.glb` to morph portrait particles into a lit 3D LEGO figure that follows the cursor and guides each section.
- **Raymarched WebGL Symbiote & Containment Capsule** — Real-time GLSL SDF symbiote with wet specular highlights, 1-second idle host takeover, elastic tar-pull detachment, and toggleable containment capsule.
- **Gravity Mesh & Cloud Cursor** — Elastic spring-mass background grid (`GravityMeshBackground`) with click shockwaves and hero shield masking, layered behind the 3D scene alongside `CloudCursor`.
- **Dual-Theme Industrial Orange System** — Dark Mode (`#0A0A0C` / `#FF4D00`) and Light Mode (`#F5F4F0` / `#E64500`), live IST (`Asia/Kolkata`) greeting, letter-by-letter About reveal, Editorial Index Skills, and Cursor-Preview Projects.

## Tech Stack

- **Framework:** React 19, Vite 6
- **3D & Shaders:** Three.js, React Three Fiber, Drei, custom GLSL raymarched SDF shader
- **Motion:** GSAP (`ScrollTrigger`), Lenis smooth scroll
- **Styling:** Tailwind CSS 4

## Project Structure

```text
├── public/
│   ├── me.png              # Cutout portrait sampled into 3D particles
│   ├── my-lego.glb         # 3D LEGO model for morph & scroll companion
│   ├── robots.txt
│   └── sitemap.xml
└── src/
    ├── components/         # PhotoDots, LegoCompanion, VenomSymbiote, GravityMeshBackground, CloudCursor, etc.
    ├── config/
    │   └── portfolio.js    # Bio, skills, projects, and contact links
    ├── utils/              # Portrait/GLB sampling, circle texture, IST greeting
    └── App.jsx             # Scene layering & GSAP ScrollTrigger choreography
```

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

## Production Build & Deployment

```bash
npm run build
npm run preview
```

Outputs static assets to `dist/` and deploys to Cloudflare Pages at [https://tarun-jangir.pages.dev/](https://tarun-jangir.pages.dev/).

## Connect

- **Live Portfolio:** [tarun-jangir.pages.dev](https://tarun-jangir.pages.dev/)
- **GitHub:** [@Tarun-me](https://github.com/Tarun-me)
- **Instagram:** [@Tarun.me_](https://instagram.com/Tarun.me_)
- **Email:** [tarunjangir9413@gmail.com](mailto:tarunjangir9413@gmail.com)

## License

[MIT](./LICENSE) © 2026 Tarun Jangir
