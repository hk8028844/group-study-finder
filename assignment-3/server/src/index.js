import mongoose from "mongoose";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();

mongoose.set("strictQuery", true);
try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
} catch (error) {
  console.error(`Could not connect to MongoDB at ${config.mongoUri.replace(/\/\/.*@/, "//***@")}\n${error.message}`);
  process.exit(1);
}

// Make sure the indexes (unique username, no duplicate group, TTL for log-in attempts) exist.
await mongoose.connection.syncIndexes();

const server = createApp(config).listen(config.port, () => {
  console.log(`Study Group Finder API listening on http://localhost:${config.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => mongoose.disconnect().then(() => process.exit(0))));
}
