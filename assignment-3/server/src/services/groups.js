import mongoose from "mongoose";
import { Group } from "../models/Group.js";
import { ApiError } from "../lib/ApiError.js";
import { validateGroup } from "../lib/validate.js";
import { derive, overlapFilter, overlaps, formatRange } from "../lib/time.js";

/*
  Study-group rules. Same rules as Groups.php in Assignment 2:
  seats, schedule clashes, duplicates, ownership. What changed in Assignment 3:
    - members live inside the group document, so "take the last seat" is ONE atomic update
      (findOneAndUpdate with a size check) instead of a SQL transaction;
    - admins can manage any group, owners can manage their own.
*/

const SORT = { dayIndex: 1, startMinutes: 1, _id: 1 };
const notFound = () => new ApiError(404, "not_found", "That study group no longer exists.");

export function parseId(value) {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value) || String(new mongoose.Types.ObjectId(value)) !== value) {
    throw new ApiError(400, "invalid_id", "That is not a valid study group id.");
  }
  return new mongoose.Types.ObjectId(value);
}

const sameId = (a, b) => String(a) === String(b);
const isAdmin = (user) => user?.role === "admin";
const canManage = (user, group) => Boolean(user) && (isAdmin(user) || sameId(group.owner?._id ?? group.owner, user._id));

function clashMessage(prefix, group) {
  return `${prefix} "${group.title}" (${group.day}, ${formatRange(group.startTime, group.duration)}).`;
}

/** Groups this user has joined (lean, with the fields needed for clash checks). */
function joinedGroups(userId) {
  return Group.find({ members: userId }).select("title day startTime startMinutes duration").lean();
}

/** A group this user has joined that overlaps the slot, other than `ignoreId`. */
function findUserClash(userId, slot, ignoreId) {
  const filter = { members: userId, ...overlapFilter(slot.day, slot.startMinutes, slot.duration) };
  if (ignoreId) filter._id = { $ne: ignoreId };
  return Group.findOne(filter).select("title day startTime duration").lean();
}

async function assertNoDuplicate(data, ignoreId) {
  const filter = { course: data.course, day: data.day, startTime: data.time, location: data.location };
  if (ignoreId) filter._id = { $ne: ignoreId };
  const exists = await Group.exists(filter).collation({ locale: "en", strength: 2 });
  if (exists) throw duplicateError();
}

function duplicateError() {
  const message = "A group with the same course, day, start time and location already exists.";
  return new ApiError(409, "duplicate_group", message, { location: message });
}

/** Turn a MongoDB duplicate-key error (two requests at the same moment) into the normal 409. */
function mapWriteError(error) {
  if (error?.code === 11000) return duplicateError();
  return error;
}

// ---------- Presenting groups to the browser ----------

/**
 * Turn lean, populated documents into what the browser receives, including what this visitor
 * can do with each group (join, leave, blocked by a clash, manage).
 */
function present(groups, user, mine) {
  return groups.map((group) => {
    const memberIds = group.members.map((member) => String(member._id));
    const isMember = Boolean(user) && memberIds.includes(String(user._id));
    const memberCount = group.members.length;
    const seatsLeft = Math.max(0, group.capacity - memberCount);

    let joinState = "open";
    let joinNote = "";
    if (isMember) {
      [joinState, joinNote] = ["joined", "You are in this group."];
    } else if (seatsLeft === 0) {
      [joinState, joinNote] = ["full", "This group is full."];
    } else {
      const clash = mine.find((other) => !sameId(other._id, group._id) && overlaps(group, other));
      if (clash) [joinState, joinNote] = ["clash", clashMessage("Overlaps with your group", clash)];
    }

    return {
      id: String(group._id),
      course: group.course,
      title: group.title,
      day: group.day,
      time: group.startTime,
      duration: group.duration,
      timeRange: formatRange(group.startTime, group.duration),
      mode: group.mode,
      location: group.location,
      capacity: group.capacity,
      memberCount,
      seatsLeft,
      members: group.members.map((member) => member.displayName),
      organiser: group.owner?.displayName ?? "Unknown",
      isOwner: Boolean(user) && sameId(group.owner?._id, user._id),
      isMember,
      canManage: canManage(user, group),
      joinState,
      joinNote,
    };
  });
}

function query() {
  return Group.find().populate("owner", "displayName").populate("members", "displayName");
}

async function presentOne(id, user) {
  const group = await Group.findById(id).populate("owner", "displayName").populate("members", "displayName").lean();
  if (!group) throw notFound();
  const mine = user ? await joinedGroups(user._id) : [];
  return present([group], user, mine)[0];
}

// ---------- Read ----------

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function searchGroups(user, filters) {
  const filter = {};
  if (filters.q !== "") {
    const pattern = new RegExp(escapeRegex(filters.q), "i");
    filter.$or = [{ title: pattern }, { course: pattern }];
  }
  if (filters.course !== "") filter.course = filters.course;
  if (filters.day !== "") filter.day = filters.day;
  if (filters.mode !== "") filter.mode = filters.mode;

  const [rows, courses, mine] = await Promise.all([
    query().find(filter).sort(SORT).lean(),
    Group.distinct("course"),
    user ? joinedGroups(user._id) : [],
  ]);

  const groups = present(rows, user, mine);
  return {
    groups,
    summary: {
      count: groups.length,
      openSeats: groups.reduce((total, group) => total + group.seatsLeft, 0),
      joined: mine.length,
    },
    courses: courses.sort(),
  };
}

export function getGroup(user, id) {
  return presentOne(parseId(id), user);
}

// ---------- Create, update, delete ----------

export async function createGroup(user, input) {
  const data = validateGroup(input);
  await assertNoDuplicate(data, null);

  const slot = { day: data.day, ...derive(data), duration: data.duration };
  const clash = await findUserClash(user._id, slot, null);
  if (clash) {
    const message = clashMessage("This overlaps with your group", clash);
    throw new ApiError(409, "schedule_clash", message, { time: message });
  }

  let group;
  try {
    // As in Assignments 1 and 2, the person who creates a group is its first member.
    group = await Group.create({
      owner: user._id,
      course: data.course,
      title: data.title,
      day: data.day,
      ...derive(data),
      startTime: data.time,
      duration: data.duration,
      mode: data.mode,
      location: data.location,
      capacity: data.capacity,
      members: [user._id],
    });
  } catch (error) {
    throw mapWriteError(error);
  }
  return presentOne(group._id, user);
}

export async function updateGroup(user, id, input) {
  const groupId = parseId(id);
  const group = await Group.findById(groupId).lean();                 // 404 first,
  if (!group) throw notFound();
  if (!canManage(user, group)) {                                      // then 403,
    throw new ApiError(403, "forbidden", "Only the person who created this group, or an admin, can change or delete it.");
  }
  const data = validateGroup(input);                                  // then 422.

  const members = group.members.length;
  if (data.capacity < members) {
    const message = `This group already has ${members} members, so the capacity cannot be lower than ${members}.`;
    throw new ApiError(422, "validation_failed", message, { capacity: message });
  }

  await assertNoDuplicate(data, groupId);

  const slot = { day: data.day, ...derive(data), duration: data.duration };
  const memberClash = await Group.exists({
    _id: { $ne: groupId },
    members: { $in: group.members },
    ...overlapFilter(slot.day, slot.startMinutes, slot.duration),
  });
  if (memberClash) {
    const message = "A current member already has another group at that time, so the schedule cannot be moved there.";
    throw new ApiError(409, "schedule_clash", message, { time: message });
  }

  let updated;
  try {
    // The size check is part of the filter, so a member who joins at the same moment cannot
    // push the group over its new capacity.
    updated = await Group.findOneAndUpdate(
      { _id: groupId, $expr: { $lte: [{ $size: "$members" }, data.capacity] } },
      {
        $set: {
          course: data.course,
          title: data.title,
          day: data.day,
          ...derive(data),
          startTime: data.time,
          duration: data.duration,
          mode: data.mode,
          location: data.location,
          capacity: data.capacity,
        },
      },
      { returnDocument: "after", runValidators: true },
    ).lean();
  } catch (error) {
    throw mapWriteError(error);
  }
  if (!updated) {
    const message = "Someone just joined, so the capacity cannot be lowered that far. Reload and try again.";
    throw new ApiError(409, "capacity_conflict", message, { capacity: message });
  }
  return presentOne(groupId, user);
}

export async function deleteGroup(user, id) {
  const groupId = parseId(id);
  const group = await Group.findById(groupId).select("owner").lean();
  if (!group) throw notFound();
  if (!canManage(user, group)) {
    throw new ApiError(403, "forbidden", "Only the person who created this group, or an admin, can change or delete it.");
  }
  await Group.deleteOne({ _id: groupId });
}

// ---------- Joining and leaving ----------

export async function joinGroup(user, id) {
  const groupId = parseId(id);
  const group = await Group.findById(groupId).lean();
  if (!group) throw notFound();

  if (group.members.some((member) => sameId(member, user._id))) {
    throw new ApiError(409, "already_member", "You are already in this group.");
  }
  if (group.members.length >= group.capacity) throw new ApiError(409, "group_full", "This group is full.");

  const clash = await findUserClash(user._id, group, groupId);
  if (clash) throw new ApiError(409, "schedule_clash", clashMessage("Overlaps with your group", clash));

  // One atomic step: add the user only if they are not in yet AND a seat is still free.
  // Two people racing for the last seat cannot both win.
  const joined = await Group.findOneAndUpdate(
    { _id: groupId, members: { $ne: user._id }, $expr: { $lt: [{ $size: "$members" }, "$capacity"] } },
    { $addToSet: { members: user._id } },
    { returnDocument: "after" },
  ).lean();

  if (!joined) {
    const current = await Group.findById(groupId).lean();
    if (!current) throw notFound();
    if (current.members.some((member) => sameId(member, user._id))) throw new ApiError(409, "already_member", "You are already in this group.");
    throw new ApiError(409, "group_full", "This group is full.");
  }

  // The clash check above and the update are two steps. If the same person joined two clashing
  // groups at the same moment, each request now sees the other one and backs out.
  const lateClash = await findUserClash(user._id, joined, groupId);
  if (lateClash) {
    await Group.updateOne({ _id: groupId }, { $pull: { members: user._id } });
    throw new ApiError(409, "schedule_clash", clashMessage("Overlaps with your group", lateClash));
  }

  return presentOne(groupId, user);
}

export async function leaveGroup(user, id) {
  const groupId = parseId(id);
  const left = await Group.findOneAndUpdate({ _id: groupId, members: user._id }, { $pull: { members: user._id } }, { returnDocument: "after" }).lean();
  if (!left) {
    if (!(await Group.exists({ _id: groupId }))) throw notFound();
    throw new ApiError(409, "not_member", "You are not in this group.");
  }
  return presentOne(groupId, user);
}
