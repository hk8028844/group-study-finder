import { Group } from "../models/Group.js";
import { User } from "../models/User.js";
import { DAYS } from "../lib/time.js";

// Admin summary view: how busy the groups are, by course and by day.
export async function adminStats() {
  const [users, perCourse, perDay, totals] = await Promise.all([
    User.countDocuments(),
    Group.aggregate([
      { $group: { _id: "$course", groups: { $sum: 1 }, members: { $sum: { $size: "$members" } }, seats: { $sum: "$capacity" } } },
      { $sort: { _id: 1 } },
    ]),
    Group.aggregate([{ $group: { _id: "$day", groups: { $sum: 1 } } }]),
    Group.aggregate([
      {
        $group: {
          _id: null,
          groups: { $sum: 1 },
          members: { $sum: { $size: "$members" } },
          seats: { $sum: "$capacity" },
          full: { $sum: { $cond: [{ $gte: [{ $size: "$members" }, "$capacity"] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const total = totals[0] ?? { groups: 0, members: 0, seats: 0, full: 0 };
  const dayCounts = Object.fromEntries(perDay.map((row) => [row._id, row.groups]));

  return {
    users,
    groups: total.groups,
    memberships: total.members,
    openSeats: total.seats - total.members,
    fullGroups: total.full,
    byCourse: perCourse.map((row) => ({
      course: row._id,
      groups: row.groups,
      members: row.members,
      seats: row.seats,
      fillPercent: row.seats === 0 ? 0 : Math.round((row.members / row.seats) * 100),
    })),
    byDay: DAYS.map((day) => ({ day, groups: dayCounts[day] ?? 0 })),
  };
}
