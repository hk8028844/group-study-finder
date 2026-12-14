import { Link } from "react-router-dom";
import SeatDots from "./SeatDots.jsx";

/**
 * One study group. Everything it can do is decided by the server (joinState, canManage);
 * the card only shows it. Buttons are disabled while that group has a request in flight (`busy`).
 */
export default function GroupCard({ group, busy = false, highlight = false, onJoin, onLeave, onEdit, onDelete }) {
  const joined = group.joinState === "joined";
  const blocked = group.joinState === "full" || group.joinState === "clash";
  const primaryLabel = joined ? "Leave" : group.joinState === "full" ? "Full" : "Join";

  return (
    <article className={`group-card is-${group.joinState}${highlight ? " is-new" : ""}`} data-group-id={group.id}>
      <div className="card-top">
        <span className="course">{group.course}</span>
        <span className="mode">{group.mode}</span>
      </div>
      <h3 className="title" tabIndex={-1}>{group.title}</h3>
      <p className="when">{group.day}, {group.timeRange}</p>
      <p className="where">{group.location}</p>
      <p className="organiser">{group.isOwner ? "You organise this group." : `Organiser: ${group.organiser}`}</p>
      <SeatDots capacity={group.capacity} memberCount={group.memberCount} seatsLeft={group.seatsLeft} />
      {group.joinNote && <p className="note" id={`note-${group.id}`}>{group.joinNote}</p>}

      <div className="card-actions">
        <button
          type="button"
          className={joined ? "button secondary primary-action" : "button primary-action"}
          disabled={busy || (!joined && blocked)}
          aria-busy={busy || undefined}
          aria-label={`${primaryLabel}: ${group.title}`}
          aria-describedby={group.joinState === "clash" ? `note-${group.id}` : undefined}
          onClick={() => (joined ? onLeave(group) : onJoin(group))}
        >
          {busy ? (joined ? "Leaving\u2026" : "Joining\u2026") : primaryLabel}
        </button>

        {group.canManage && (
          <>
            <button type="button" className="button secondary" disabled={busy} aria-label={`Edit: ${group.title}`} onClick={() => onEdit(group)}>Edit</button>
            <button type="button" className="button danger-outline" disabled={busy} aria-label={`Delete: ${group.title}`} onClick={() => onDelete(group)}>Delete</button>
          </>
        )}

        <Link className="button-link" to={`/groups/${group.id}`} aria-label={`Details: ${group.title}`}>Details</Link>
      </div>
      {group.canManage && !group.isOwner && <p className="hint">You can manage this group as an admin.</p>}
    </article>
  );
}
