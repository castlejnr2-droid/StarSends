import { z } from "zod";

// All settings come from environment variables. Secrets (WhatsApp token,
// master key) are set by the operator in the hosting dashboard, never in code.
const schema = z.object({
  PORT: z.coerce.number().default(8080),
  WEB_URL: z.string().url().default("https://starsends.vercel.app"),
  // WhatsApp Cloud API
  WHATSAPP_TOKEN: z.string().default(""),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(""),
  WHATSAPP_VERIFY_TOKEN: z.string().default(""),
  WHATSAPP_APP_SECRET: z.string().default(""),
  // WhatsApp Business Account id. When set, the bot subscribes the app to it on start, so Meta sends it messages.
  WHATSAPP_WABA_ID: z.string().default(""),
  // Twilio's WhatsApp test number (sandbox), used instead of Meta while Meta's account is restricted.
  // When TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN are set, messages to real numbers go through Twilio.
  TWILIO_ACCOUNT_SID: z.string().default(""),
  TWILIO_AUTH_TOKEN: z.string().default(""),
  TWILIO_WHATSAPP_FROM: z.string().default("whatsapp:+14155238886"),
  // The bot's own WhatsApp number in international format, used for claim links.
  BOT_NUMBER: z.string().default(""),
  // Name and language of an approved WhatsApp utility template, used to tell a past receiver about money
  // when they haven't written in the last 24 hours. Body: {{1}} amount, {{2}} sender. One URL button whose
  // suffix is the claim path. Without it, the sender gets the one-tap "Tell on WhatsApp" button instead.
  WHATSAPP_TEMPLATE_MONEY: z.string().default(""),
  WHATSAPP_TEMPLATE_LANG: z.string().default("en"),
  // 32-byte hex key used to encrypt each user's recovery phrase at rest.
  MASTER_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
  DATABASE_URL: z.string().optional(),
  // Stellar
  STELLAR_NETWORK: z.enum(["testnet"]).default("testnet"),
  SOROBAN_RPC_URL: z.string().url().default("https://soroban-testnet.stellar.org"),
  HORIZON_URL: z.string().url().default("https://horizon-testnet.stellar.org"),
  GUARANTEE_CONTRACT_ID: z.string().default(""),
  PAYOUT_CURRENCY: z.string().default("NGN"),
});

export type Config = z.infer<typeof schema>;
export const config: Config = schema.parse(process.env);
