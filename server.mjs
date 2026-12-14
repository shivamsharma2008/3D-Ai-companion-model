// Vercel's Express entrypoint retains both HTTP streaming and WebSocket upgrades.
import 'express';
export { default } from './server/index.mjs';
