// Pump.fun 6H Paper Sprint entrypoint. The grader runs `node main.ts`;
// the strategy lives in strategy.ts and the protocol shim is the kit's
// sdk/ts/makefun-bot.ts, vendored byte for byte under vendor/.
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

// Explicit params: the shipped settings are the dev-window-tuned defaults
// documented in strategy.ts / NOTES.md, not hidden fallbacks.
await runBot(createStrategy(DEFAULT_PARAMS));
