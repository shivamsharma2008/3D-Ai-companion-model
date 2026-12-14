# Elaina · v0.02.07 Beta

A browser-based 3D companion using React, Three.js, Vite, and Express. The interface uses the beta release number. The npm package retains version 1.0.0.

## Local setup

Use Node.js 24.x. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed by the server. To enable AI, copy `.env.example` to `.env` and set `GROQ_API_KEY` and optionally `GEMINI_API_KEY`. Keep credentials out of Git. Local movement previews are available under Settings → Movement. Memory is opt-in and stored in the browser.

## Build and test

```sh
npm run build:vercel
npm test
```

Build first because the cloud refresh test reads the generated public/index.html. The browser-extension directory and desktop path policy are included for regression tests. Neither is required to use the website.

## Vercel

Use the repository root, Express preset, Node 24.x, `npm ci` and `npm run build:vercel`. Keep the default output directory. The server and static build are configured in vercel.json. Set the provider keys and a random `ELAINA_SESSION_SECRET` of at least 32 characters in Vercel for Preview and Production. Use `AI_PROVIDER=groq` and `VOICE_PROVIDER=groq` for Groq and Hannah. Public requests can consume provider quota.

## Asset attribution

The supplied README credits **Antro** for [Elaina – Wandering Witch | VRChat/Quest Avatar](https://sketchfab.com/3d-models/elaina-wandering-witch-vrchatquest-avatar-91a65d069fb44892982b46be0a2a2553), under CC BY-NC 4.0. Preserve attribution and the model's noncommercial-use terms. The supplied background remains user-provided artwork; this project does not grant additional rights to it.
