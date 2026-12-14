// Loads the six Assignment 1 sample groups (and their members) into MongoDB.
//
//   npm run seed            create the sample data (does nothing if groups already exist)
//   npm run seed -- --reset empty the collections first and start again
//
// No password is stored in the repository. The demo accounts get the password from
// SGF_DEMO_PASSWORD / SGF_ADMIN_PASSWORD, or a random one that is printed once below.

import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { loadConfig } from "../src/config.js";
import { derive } from "../src/lib/time.js";
import { Group } from "../src/models/Group.js";
import { LoginAttempt } from "../src/models/LoginAttempt.js";
import { User } from "../src/models/User.js";

// The same six groups as Assignments 1 and 2. The first name in each list is the organiser.
export const SAMPLE_GROUPS = [
  ["CS 344", "Web Engineering revision", "Tuesday", "16:00", 90, "On campus", "SEECS library, table 3", 5, ["Ayesha", "Bilal"]],
  ["SE 315", "Cloud project planning", "Tuesday", "17:00", 60, "On campus", "SEECS cafeteria", 4, ["Sara", "Usman", "Zain"]],
  ["CS 330", "OS midterm prep", "Wednesday", "14:00", 120, "On campus", "Room 105", 3, ["Omar", "Hira", "Dawood"]],
  ["CS 344", "JavaScript practice night", "Thursday", "20:00", 60, "Online", "Google Meet (link in group chat)", 6, ["Hassan"]],
  ["MT 331", "Probability problem solving", "Friday", "11:00", 90, "Online", "Zoom (link in group chat)", 8, ["Maryam", "Ali"]],
  ["SE 315", "Exam revision circle", "Tuesday", "17:30", 60, "On campus", "NUST central library", 5, ["Fatima"]],
];

const randomPassword = () => crypto.randomBytes(9).toString("base64url");

export async function seed({ reset = false, rounds = 10, demoPassword, adminPassword } = {}) {
  if (reset) {
    await Promise.all([Group.deleteMany({}), User.deleteMany({}), LoginAttempt.deleteMany({})]);
  }
  await Promise.all([User.syncIndexes(), Group.syncIndexes(), LoginAttempt.syncIndexes()]);

  if ((await Group.countDocuments()) > 0) return null;

  // Sample members cannot log in: their password is random and thrown away.
  const names = [...new Set(SAMPLE_GROUPS.flatMap((group) => group[8]))];
  const users = new Map();
  for (const name of names) {
    const user = await User.create({
      username: name.toLowerCase(),
      displayName: name,
      passwordHash: await bcrypt.hash(crypto.randomBytes(16).toString("hex"), rounds),
    });
    users.set(name, user);
  }

  demoPassword ||= randomPassword();
  adminPassword ||= randomPassword();
  await User.create({ username: "demo", displayName: "Demo Student", passwordHash: await bcrypt.hash(demoPassword, rounds) });
  await User.create({ username: "admin", displayName: "Admin", role: "admin", passwordHash: await bcrypt.hash(adminPassword, rounds) });

  for (const [course, title, day, time, duration, mode, location, capacity, members] of SAMPLE_GROUPS) {
    await Group.create({
      owner: users.get(members[0])._id,
      course,
      title,
      day,
      ...derive({ day, time }),
      startTime: time,
      duration,
      mode,
      location,
      capacity,
      members: members.map((name) => users.get(name)._id),
    });
  }
  return { groups: SAMPLE_GROUPS.length, demoPassword, adminPassword };
}

// Run directly: node scripts/seed.js
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig({ ...process.env, JWT_SECRET: process.env.JWT_SECRET || "x".repeat(32) });
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  const result = await seed({
    reset: process.argv.includes("--reset"),
    rounds: config.bcryptRounds,
    demoPassword: process.env.SGF_DEMO_PASSWORD,
    adminPassword: process.env.SGF_ADMIN_PASSWORD,
  });
  if (!result) {
    console.log("The database already contains study groups. Run with --reset to rebuild it.");
  } else {
    console.log(`Seeded ${result.groups} study groups.\n`);
    console.log("Demo logins (for local testing only)");
    console.log(`  student  username: demo    password: ${result.demoPassword}`);
    console.log(`  admin    username: admin   password: ${result.adminPassword}`);
  }
  await mongoose.disconnect();
}
