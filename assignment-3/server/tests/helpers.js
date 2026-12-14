import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { seed } from "../scripts/seed.js";

export const DEMO_PASSWORD = "demo-password-1";
export const ADMIN_PASSWORD = "admin-password-1";

// A separate database for the tests. The name must end in "_test" because every test run empties it.
const uri = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27017/sgf_test";
if (!/_test(\?|$)/.test(uri)) throw new Error(`Refusing to run tests on "${uri}": the database name must end in _test.`);

export const config = loadConfig({
  NODE_ENV: "test",
  JWT_SECRET: "test-secret-that-is-at-least-32-characters-long",
  MONGODB_URI: uri,
  CLIENT_ORIGIN: "http://localhost:5173",
  BCRYPT_ROUNDS: "4",   // fast hashing for tests only
  DNS_SERVERS: process.env.DNS_SERVERS,   // same DNS workaround as the app, if you set one in .env
});

export const app = createApp(config);

export async function connect() {
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
}

export async function disconnect() {
  await mongoose.disconnect();
}

/** Empty the test database and load the six sample groups plus the demo and admin accounts. */
export async function resetDatabase() {
  await seed({ reset: true, rounds: 4, demoPassword: DEMO_PASSWORD, adminPassword: ADMIN_PASSWORD });
}

/** A client that keeps its cookies, like a browser tab. `csrf` is set after logging in. */
export function newClient() {
  const agent = request.agent(app);
  const client = {
    agent,
    csrf: null,
    async login(username, password) {
      const res = await agent.post("/api/auth/login").send({ username, password });
      if (res.status === 200) client.csrf = res.body.data.csrfToken;
      return res;
    },
    async register(username, displayName = "Test Student", password = "a-long-password") {
      const res = await agent.post("/api/auth/register").send({ username, displayName, password });
      if (res.status === 201) client.csrf = res.body.data.csrfToken;
      return res;
    },
    // Unsafe requests carry the CSRF token, like the React app does.
    post: (url, body) => withToken(agent.post(url), client, body),
    put: (url, body) => withToken(agent.put(url), client, body),
    delete: (url) => withToken(agent.delete(url), client),
    get: (url) => agent.get(url),
  };
  return client;
}

function withToken(req, client, body) {
  if (client.csrf) req.set("X-CSRF-Token", client.csrf);
  return body === undefined ? req : req.send(body);
}

export async function loggedIn(username, password) {
  const client = newClient();
  const res = await client.login(username, password);
  if (res.status !== 200) throw new Error(`Could not log in as ${username}: ${res.status}`);
  return client;
}

export const demo = () => loggedIn("demo", DEMO_PASSWORD);
export const admin = () => loggedIn("admin", ADMIN_PASSWORD);

export const validGroup = (overrides = {}) => ({
  course: "CS 344",
  title: "Fetch and async practice",
  day: "Monday",
  time: "10:00",
  duration: 60,
  mode: "On campus",
  location: "SEECS library, table 5",
  capacity: 4,
  ...overrides,
});

export async function groupByTitle(client, title) {
  const res = await client.get("/api/groups");
  return res.body.data.groups.find((group) => group.title === title);
}
