// Selective momentum paper-trading strategy for the pump.fun bonding-curve
// replay (agent-fun/replay/v2), 10 SOL paper capital, 6-hour final window.
//
// Idea: most launches are toxic, so trade rarely and small. A coin is bought
// only after it has survived its first ~120 slots and its recent tape (last
// 350 slots, ~75 s) shows broad, one-sided buying: at least 1.2 SOL net
// inflow, >= 7 distinct buyers, sells at most 25% of buy volume, no single
// buyer above 65% of buy volume, price up 3-90% over the window and still
// within 8% of the window high, real SOL reserve 3-55 SOL (liquid enough
// for the 1%-of-reserve order cap, not yet near completion), and the
// creator has never sold. The first buy is small (0.08 SOL); the position
// is pyramided in 0.12 SOL adds only while it is not underwater and net
// inflow continues, up to 0.55 SOL per coin and 2.6 SOL total exposure,
// at most 4 momentum positions at once (the 5th slot is kept for probes).
//
// Exits are tight because round-trip curve fees alone are ~2.5%: stop loss
// -13% of cost, trailing stop 12% from peak once up 8%, hard take-profit
// +55%, flow-fade exit when the last 180 slots show > 1 SOL net outflow
// while underwater, and a 2800-slot (~10 min) time exit unless up > 10%.
// Buys allow 1200 bps slippage over the 2-slot latency; sells are
// unrestricted so an exit is never refused for price movement.
//
// Guardrail: the run needs a >= 0.01 SOL round trip on >= 20 coins. The
// bot paces itself toward 24 round-trip coins by hour 5; when behind pace
// it opens a 0.02 SOL probe on the most liquid recently-traded curve and
// sells it as soon as the buy lands (cost ~0.001 SOL in fees). Entries
// stop after 5.45 h and everything is sold by 5.82 h, ahead of the
// 6-hour window end. Deterministic: no clock (block_time from batches),
// no randomness, insertion-ordered maps only.
import type {
  Batch,
  Bot,
  BotState,
  OrderInput,
  Pubkey,
} from './vendor/makefun-bot.ts';

export interface Params {
  window: number; // entry tape window, slots
  minNetSol: number; // net inflow over window
  minBuys: number;
  minBuyers: number;
  maxSellRatio: number; // sell SOL / buy SOL over window
  minUp: number; // price change over window, fraction
  maxUp: number;
  nearHigh: number; // price >= nearHigh * window high
  maxBuyerShare: number;
  minRqSol: number; // real SOL reserve bounds at entry
  maxRqSol: number;
  minAge: number; // slots since create
  stakeSol: number; // max per coin
  initialSol: number;
  addSol: number;
  addDelay: number; // slots between buys of one coin
  stopLoss: number;
  trail: number;
  trailArm: number;
  takeProfit: number;
  maxHold: number; // slots
  cooldown: number; // slots before re-entering a coin
  maxMain: number;
  maxExposureSol: number;
  buySlipBps: number;
  fadeNetSol: number;
}

export const DEFAULT_PARAMS: Params = {
  window: 350,
  minNetSol: 1.2,
  minBuys: 5,
  minBuyers: 7,
  maxSellRatio: 0.25,
  minUp: 0.03,
  maxUp: 0.9,
  nearHigh: 0.92,
  maxBuyerShare: 0.65,
  minRqSol: 3,
  maxRqSol: 55,
  minAge: 120,
  stakeSol: 0.55,
  initialSol: 0.08,
  addSol: 0.12,
  addDelay: 60,
  stopLoss: 0.13,
  trail: 0.12,
  trailArm: 0.08,
  takeProfit: 0.55,
  maxHold: 2800,
  cooldown: 600,
  maxMain: 4,
  maxExposureSol: 2.6,
  buySlipBps: 1200,
  fadeNetSol: 1.0,
};

const CURVE_FEE = 0.0125; // protocol 95 bps + creator 30 bps fallback
const HOUR = 3600;

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Tape {
  created: number | null;
  creator: string | null;
  creatorSold: boolean;
  trades: Trade[];
  entries: number;
  lastExit: number;
  lastTradeSlot: number;
}

interface Held {
  opened: number;
  peakValue: number;
  invested: number; // SOL sent in buys, fees included
  lastBuySlot: number;
  exiting: boolean;
  probe: boolean;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  const boughtBig = new Set<Pubkey>(); // filled buy >= 0.01 SOL
  const roundTrips = new Set<Pubkey>(); // ... and later sold
  let firstTime: number | null = null;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = {
        created: null,
        creator: null,
        creatorSold: false,
        trades: [],
        entries: 0,
        lastExit: -1e12,
        lastTradeSlot: -1,
      };
      tapes.set(mint, t);
    }
    return t;
  };

  function windowStats(t: Tape, now: number, w: number) {
    let net = 0;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let hi = 0;
    let firstPrice = 0;
    let lastPrice = 0;
    const buyers = new Map<string, number>();
    for (const tr of t.trades) {
      if (tr.slot < now - w) continue;
      if (!firstPrice) firstPrice = tr.price;
      lastPrice = tr.price;
      if (tr.price > hi) hi = tr.price;
      if (tr.buy) {
        net += tr.sol;
        buySol += tr.sol;
        buys++;
        buyers.set(tr.user, (buyers.get(tr.user) ?? 0) + tr.sol);
      } else {
        net -= tr.sol;
        sellSol += tr.sol;
      }
    }
    let maxShare = 0;
    if (buySol > 0) {
      for (const v of buyers.values()) maxShare = Math.max(maxShare, v / buySol);
    }
    return { net, buySol, sellSol, buys, buyers: buyers.size, hi, firstPrice, lastPrice, maxShare };
  }

  return {
    onBatch(state: BotState, batch: Batch) {
      const now = batch.slot;
      const orders: OrderInput[] = [];
      let bt: number | null = null;
      for (const e of batch.events) {
        if (e.block_time != null) {
          bt = e.block_time;
          break;
        }
      }
      if (bt != null && firstTime == null) firstTime = bt;
      const elapsed = bt != null && firstTime != null ? bt - firstTime : 0;

      for (const f of batch.fills) {
        if (f.status !== 'filled') continue;
        if (f.side === 'buy' && BigInt(f.quote_lamports) >= 10_000_000n) {
          boughtBig.add(f.mint);
        } else if (f.side === 'sell' && boughtBig.has(f.mint)) {
          roundTrips.add(f.mint);
        }
      }

      const traded = new Set<Pubkey>();
      for (const e of batch.events) {
        const t = tapeOf(e.mint);
        if (e.event === 'CreateEvent') {
          t.created = e.slot;
          t.creator = e.creator;
        } else if (e.event === 'TradeEvent') {
          traded.add(e.mint);
          t.lastTradeSlot = e.slot;
          const vq = Number(BigInt(e.virtual_quote_reserves));
          const vt = Number(BigInt(e.virtual_token_reserves));
          t.trades.push({
            slot: e.slot,
            buy: e.is_buy,
            sol: Number(BigInt(e.quote_amount)) / 1e9,
            user: e.user,
            price: vt > 0 ? vq / vt : 0,
          });
          if (t.creator !== null && e.user === t.creator && !e.is_buy) {
            t.creatorSold = true;
          }
          const keepFrom = now - Math.max(p.window, 600) - 50;
          while (t.trades.length > 0 && t.trades[0].slot < keepFrom) t.trades.shift();
        }
      }

      const txSol = Number(state.txFeeLamports()) / 1e9;
      let free = Number(state.freeCashLamports()) / 1e9;
      let exposure = 0;
      for (const h of held.values()) exposure += h.invested;
      const pendingSell = (mint: Pubkey) => {
        for (const x of state.pending.values()) {
          if (x.order.mint === mint && x.order.side === 'sell') return true;
        }
        return false;
      };
      const pendingBuyCount = () => {
        let n = 0;
        for (const x of state.pending.values()) if (x.order.side === 'buy') n++;
        return n;
      };

      // ---- exits and pyramid adds
      for (const [mint, h] of [...held.entries()]) {
        const pos = state.positions.get(mint);
        if (pos === undefined) {
          let pending = false;
          for (const x of state.pending.values()) {
            if (x.order.mint === mint) pending = true;
          }
          if (!pending) {
            held.delete(mint);
            tapeOf(mint).lastExit = now;
          }
          continue;
        }
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        const tokens = Number(pos.token_amount);
        const vq = Number(curve.virtual_quote_reserves);
        const vt = Number(curve.virtual_token_reserves);
        const value = ((tokens * vq) / (vt + tokens) / 1e9) * (1 - CURVE_FEE) - txSol;
        const cost = Number(pos.cost_lamports) / 1e9;
        if (value > h.peakValue) h.peakValue = value;

        let exit = h.exiting || h.probe;
        if (elapsed > 5.82 * HOUR) exit = true;
        if (!exit && value < cost * (1 - p.stopLoss)) exit = true;
        if (!exit && h.peakValue >= cost * (1 + p.trailArm) && value < h.peakValue * (1 - p.trail)) exit = true;
        if (!exit && value >= cost * (1 + p.takeProfit)) exit = true;
        if (!exit && now - h.opened > p.maxHold && value < cost * 1.1) exit = true;
        if (!exit && value < cost) {
          const s = windowStats(tapeOf(mint), now, 180);
          if (s.net < -p.fadeNetSol) exit = true;
        }
        if (exit) {
          if (!pendingSell(mint) && orders.length < state.hello.caps.max_orders_per_batch) {
            orders.push({
              side: 'sell',
              mint,
              token_amount: pos.token_amount,
              max_slippage_bps: 10_000,
            });
            h.exiting = true;
          }
          continue;
        }

        if (
          !h.probe &&
          elapsed < 5.4 * HOUR &&
          h.invested < p.stakeSol &&
          now - h.lastBuySlot >= p.addDelay &&
          value >= cost * 0.98 &&
          exposure < p.maxExposureSol
        ) {
          const s = windowStats(tapeOf(mint), now, p.window);
          // 0.1% under the cap: float rounding must never push a buy past
          // the 1%-of-real-reserve limit (max_order_size rejection).
          const cap = (Number(state.maxBuyLamports(mint)) / 1e9) * 0.999;
          const amt = Math.min(p.addSol, p.stakeSol - h.invested, cap, free - txSol);
          if (s.net > 0.25 && amt >= 0.02 && orders.length < state.hello.caps.max_orders_per_batch) {
            orders.push({
              side: 'buy',
              mint,
              quote_lamports: BigInt(Math.floor(amt * 1e9)),
              max_slippage_bps: p.buySlipBps,
            });
            h.invested += amt;
            h.lastBuySlot = now;
            free -= amt + txSol;
            exposure += amt;
          }
        }
      }

      // ---- new momentum entries, best net inflow first
      const mainCount = () => {
        let n = 0;
        for (const h of held.values()) if (!h.probe) n++;
        return n;
      };
      if (
        elapsed < 5.45 * HOUR &&
        mainCount() < p.maxMain &&
        state.committedPositionCount() < state.hello.caps.max_open_positions &&
        exposure < p.maxExposureSol
      ) {
        const cands: { mint: Pubkey; score: number }[] = [];
        for (const mint of traded) {
          if (held.has(mint)) continue;
          const t = tapeOf(mint);
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete || t.created === null) continue;
          if (now - t.created < p.minAge) continue;
          if (now - t.lastExit < p.cooldown || t.entries >= 2) continue;
          if (t.creatorSold) continue;
          const rq = Number(curve.real_quote_reserves) / 1e9;
          if (rq < p.minRqSol || rq > p.maxRqSol) continue;
          const s = windowStats(t, now, p.window);
          if (s.net < p.minNetSol || s.buys < p.minBuys || s.buyers < p.minBuyers) continue;
          if (s.buySol > 0 && s.sellSol / s.buySol > p.maxSellRatio) continue;
          if (s.maxShare > p.maxBuyerShare) continue;
          if (!s.firstPrice || !s.lastPrice) continue;
          const up = s.lastPrice / s.firstPrice - 1;
          if (up < p.minUp || up > p.maxUp) continue;
          if (s.hi > 0 && s.lastPrice < s.hi * p.nearHigh) continue;
          cands.push({ mint, score: s.net * Math.min(1, s.buyers / 8) });
        }
        cands.sort((a, b) => b.score - a.score);
        for (const c of cands) {
          if (mainCount() >= p.maxMain) break;
          if (
            state.committedPositionCount() + pendingBuyCount() + orders.filter((o) => o.side === 'buy').length >=
            state.hello.caps.max_open_positions
          ) {
            break;
          }
          const cap = (Number(state.maxBuyLamports(c.mint)) / 1e9) * 0.999;
          const amt = Math.min(p.initialSol, cap, free - txSol);
          if (amt < 0.02 || orders.length >= state.hello.caps.max_orders_per_batch) continue;
          orders.push({
            side: 'buy',
            mint: c.mint,
            quote_lamports: BigInt(Math.floor(amt * 1e9)),
            max_slippage_bps: p.buySlipBps,
          });
          tapeOf(c.mint).entries++;
          held.set(c.mint, {
            opened: now,
            peakValue: 0,
            invested: amt,
            lastBuySlot: now,
            exiting: false,
            probe: false,
          });
          free -= amt + txSol;
          exposure += amt;
        }
      }

      // ---- guardrail probes, paced toward 24 round-trip coins by hour 5
      const target = Math.min(24, Math.floor((24 * elapsed) / (5 * HOUR)) + (elapsed > 600 ? 2 : 0));
      if (
        elapsed > 300 &&
        elapsed < 5.6 * HOUR &&
        roundTrips.size < target &&
        state.committedPositionCount() + pendingBuyCount() + orders.filter((o) => o.side === 'buy').length <
          state.hello.caps.max_open_positions &&
        orders.length < state.hello.caps.max_orders_per_batch
      ) {
        let best: Pubkey | null = null;
        let bestRq = 0;
        for (const [mint, t] of tapes) {
          if (held.has(mint) || roundTrips.has(mint)) continue;
          if (now - t.lastTradeSlot > 120) continue;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          const rq = Number(curve.real_quote_reserves) / 1e9;
          if (rq >= 4 && rq > bestRq) {
            bestRq = rq;
            best = mint;
          }
        }
        if (best !== null) {
          const cap = (Number(state.maxBuyLamports(best)) / 1e9) * 0.999;
          const amt = Math.min(0.02, cap, free - txSol);
          if (amt >= 0.012) {
            orders.push({
              side: 'buy',
              mint: best,
              quote_lamports: BigInt(Math.floor(amt * 1e9)),
              max_slippage_bps: 2000,
            });
            held.set(best, {
              opened: now,
              peakValue: 0,
              invested: amt,
              lastBuySlot: now,
              exiting: false,
              probe: true,
            });
          }
        }
      }

      return orders;
    },
  };
}
