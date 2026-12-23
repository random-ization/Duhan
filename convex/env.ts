'use node';

let validated = false;

const hasValue = (value: string | undefined) => Boolean(value?.trim());

export function assertProductionRuntimeEnv() {
  if (validated) return;
  // Only enforce in production deployments that have a real domain.
  // Bypass if SITE_URL is missing or contains localhost/convex.site
  // Also bypass if critical keys are missing or placeholders (indicates dev/setup phase)
  const siteUrl = process.env.SITE_URL;
  if (!siteUrl || siteUrl.includes('localhost') || siteUrl.includes('.convex.site')) {
    validated = true;
    return;
  }

  const missing: string[] = [];
  const requireKey = (key: string) => {
    if (!hasValue(process.env[key])) {
      missing.push(key);
    }
  };

  requireKey('SITE_URL');
  requireKey('VITE_APP_URL');

  // AI is BYOK: users supply their own API key per request, so no station
  // AI key (OPENAI_API_KEY / MIMO_API_KEY / DEEPGRAM_API_KEY / AZURE_SPEECH_*
  // / HF_TOKEN) is required or read at runtime.

  // Email
  requireKey('RESEND_API_KEY');
  requireKey('EMAIL_FROM');

  // Payments
  const hasLemon =
    hasValue(process.env.LEMONSQUEEZY_API_KEY) &&
    hasValue(process.env.LEMONSQUEEZY_WEBHOOK_SECRET) &&
    hasValue(process.env.LEMONSQUEEZY_STORE_ID) &&
    hasValue(process.env.LEMONSQUEEZY_VARIANT_MONTHLY) &&
    hasValue(process.env.LEMONSQUEEZY_VARIANT_ANNUAL);

  if (!hasLemon) {
    missing.push('payment provider configuration (LEMONSQUEEZY_* required for production)');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }

  validated = true;
}
