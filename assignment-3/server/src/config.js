import "dotenv/config";
import dns from "node:dns";

/**
 * Settings come from environment variables, so no secret is ever written in the code.
 * `loadConfig` is also used by the tests, which pass their own values.
 */
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || "development";
  const jwtSecret = env.JWT_SECRET || "";

  // Some networks refuse the DNS lookup that mongodb+srv:// addresses need. Listing DNS servers here
  // (for example DNS_SERVERS=8.8.8.8,1.1.1.1) makes Node ask those servers instead of the system ones.
  const dnsServers = (env.DNS_SERVERS || "").split(",").map((server) => server.trim()).filter(Boolean);
  if (dnsServers.length > 0) dns.setServers(dnsServers);

  if (jwtSecret.length < 32) {
    throw new Error(
      "JWT_SECRET is missing or too short (it needs at least 32 characters). " +
        "Copy .env.example to .env and set it.",
    );
  }

  return {
    nodeEnv,
    port: Number(env.PORT) || 4000,
    mongoUri: env.MONGODB_URI || "mongodb://127.0.0.1:27017/study_group_finder",
    jwtSecret,
    // Browser origins allowed to send changes to the API (the Origin check).
    allowedOrigins: (env.CLIENT_ORIGIN || "http://localhost:5173").split(",").map((origin) => origin.trim()).filter(Boolean),
    secureCookies: env.COOKIE_SECURE ? env.COOKIE_SECURE === "true" : nodeEnv === "production",
    bcryptRounds: Number(env.BCRYPT_ROUNDS) || 10,
    sessionHours: 8,
  };
}
