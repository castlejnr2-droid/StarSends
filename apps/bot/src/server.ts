import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { Bot } from "./bot.js";
import { config } from "./config.js";
import { Payments } from "./flows.js";
import { TestnetLedger } from "./ledger.js";
import { bootstrap, masterKey } from "./setup.js";
import { FileStore } from "./store.js";
import { WhatsApp, incomingMessages, validSignature, subscribeApp, validTwilioSignature } from "./whatsapp.js";
import { mountApi, type Live } from "./api.js";
import type { Ledger } from "./bot.js";

const store = new FileStore(process.env.STORE_FILE ?? "/data/store.json");
const master = masterKey(config);
const wa = new WhatsApp(config);
const live: Live = { payments: null, chain: null, setupError: null };

// The ledger needs the chain, which is set up after the server starts listening.
let ledgerImpl: Ledger | null = null;
const ledger: Ledger = {
  ensureAccount: (kp) => (ledgerImpl ? ledgerImpl.ensureAccount(kp) : Promise.reject(new Error("starting up"))),
  balanceUsd: (pk) => (ledgerImpl ? ledgerImpl.balanceUsd(pk) : Promise.resolve(0)),
  quote: (c) => (ledgerImpl ? ledgerImpl.quote(c) : Promise.reject(new Error("starting up"))),
};
const bot = new Bot(config, store, wa, ledger, master);
const app = new Hono();

app.get("/", (c) => c.text("StarSends bot server. See https://starsends.vercel.app"));
app.get("/health", (c) => c.json({ ok: true, ready: !!live.payments }));
mountApi(app, config, store, wa, ledger, bot, master, live);

// Meta calls this once to confirm the webhook URL.
app.get("/webhook", (c) => {
  const q = c.req.query();
  if (q["hub.mode"] === "subscribe" && config.WHATSAPP_VERIFY_TOKEN && q["hub.verify_token"] === config.WHATSAPP_VERIFY_TOKEN) {
    return c.text(q["hub.challenge"] ?? "");
  }
  return c.text("forbidden", 403);
});

const seen = new Set<string>();
app.post("/webhook", async (c) => {
  const raw = await c.req.text();
  if (!validSignature(raw, c.req.header("x-hub-signature-256"), config.WHATSAPP_APP_SECRET)) {
    return c.text("bad signature", 401);
  }
  const payload = JSON.parse(raw);
  // Delivery reports for our own messages: log any that WhatsApp could not deliver, without the number.
  for (const entry of payload?.entry ?? []) for (const ch of entry?.changes ?? []) for (const st of ch?.value?.statuses ?? []) {
    if (st?.status === "failed") console.error("[whatsapp] delivery failed", JSON.stringify((st.errors ?? []).map((e: any) => ({ code: e.code, title: e.title, details: e.error_data?.details }))));
    else console.log("[whatsapp] status", st?.status);
  }
  for (const m of incomingMessages(payload)) {
    if (seen.has(m.messageId)) continue; // Meta can deliver the same message twice
    seen.add(m.messageId);
    console.log("[whatsapp] message in", m.text.slice(0, 20));
    bot.handle(m.from, m.text, { username: m.username, bsuid: m.bsuid }).catch((e) => console.error("[bot]", e));
  }
  return c.text("ok");
});

// Twilio's WhatsApp test number posts incoming messages here as a form.
app.post("/twilio", async (c) => {
  const form = await c.req.parseBody();
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(form)) if (typeof v === "string") params[k] = v;
  const proto = c.req.header("x-forwarded-proto") ?? "https";
  const url = `${proto}://${c.req.header("host")}${new URL(c.req.url).pathname}`;
  if (!validTwilioSignature(url, params, c.req.header("x-twilio-signature"), config.TWILIO_AUTH_TOKEN)) {
    console.error("[twilio] bad signature");
    return c.text("bad signature", 401);
  }
  const from = (params.From ?? "").replace(/\D/g, "");
  const id = params.MessageSid ?? "";
  if (from && id && !seen.has(id)) {
    seen.add(id);
    const text = wa.resolveChoice(from, params.ButtonPayload || params.Body || "");
    console.log("[twilio] message in", text.slice(0, 20));
    bot.handle(from, text, {}).catch((e) => console.error("[bot]", e));
  }
  return c.body("<Response></Response>", 200, { "Content-Type": "text/xml" });
});

serve({ fetch: app.fetch, port: config.PORT }, (i) => {
  console.log(`StarSends bot on :${i.port}`);
  void subscribeApp(config);
});

async function start(attempt = 1): Promise<void> {
  try {
    const chain = await bootstrap(config, store, master);
    ledgerImpl = new TestnetLedger(chain);
    const payments = new Payments(config, store, wa, chain, ledger, bot, master);
    bot.payments = payments;
    live.payments = payments;
    live.setupError = null;
    live.chain = {
      guaranteeContract: chain.guarantee.contractId,
      priceFeed: chain.oracleId,
      dollarToken: chain.tokenId,
      payoutPartner: chain.partner.publicKey(),
      payoutPartners: Object.fromEntries(Object.entries(chain.partners).map(([k, v]) => [k, v.publicKey()])),
      treasury: chain.treasury.publicKey(),
      usdc: { code: chain.usdc.getCode(), issuer: chain.usdc.getIssuer() },
      setup: (await store.getMeta<any>("chain"))?.txs ?? [],
      priceFeedIsMock: (await store.getMeta<any>("chain"))?.oracleMock ?? null,
    };
    console.log("[setup] ready");
    let running = false;
    setInterval(async () => {
      if (running) return;
      running = true;
      await payments.tick().catch((e) => console.error("[tick]", e));
      running = false;
    }, 8000);
  } catch (e: any) {
    live.setupError = String(e?.message ?? e).slice(0, 300);
    console.error(`[setup] attempt ${attempt} failed`, e);
    setTimeout(() => start(attempt + 1), Math.min(60_000, attempt * 10_000));
  }
}
start();
