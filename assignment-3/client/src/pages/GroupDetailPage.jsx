import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api.js";
import Message from "../components/Message.jsx";
import SeatDots from "../components/SeatDots.jsx";
import { ErrorState, LoadingState } from "../components/StateBox.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useUi } from "../context/UiContext.jsx";
import { useLoad } from "../hooks/useLoad.js";
import { usePageFocus } from "../hooks/usePageFocus.js";

export default function GroupDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { requestLogin } = useUi();
  const { status, data, error, reload } = useLoad((signal) => api.getGroup(id, signal), [id, user?.id]);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const group = data?.group;
  usePageFocus(group ? group.title : "Study group", status !== "loading");

  async function toggle() {
    if (!user) return requestLogin("Log in or register to join a study group.");
    setBusy(true);
    try {
      if (group.isMember) {
        await api.leaveGroup(group.id);
        setMessage({ type: "success", text: `You left "${group.title}".` });
      } else {
        await api.joinGroup(group.id);
        setMessage({ type: "success", text: `You joined "${group.title}".` });
      }
      await reload();
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      setMessage({ type: problem.status === 409 ? "warning" : "error", text: problem.message });
      if ([404, 409].includes(problem.status)) reload();
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") return <LoadingState label="Loading this group…" />;
  if (status === "error" && !group) {
    return (
      <>
        <ErrorState title={error?.status === 404 ? "This study group no longer exists." : "This study group could not be loaded."} error={error} onRetry={error?.status === 404 ? null : reload} />
        <p className="back-link"><Link to="/">Back to all study groups</Link></p>
      </>
    );
  }

  const blocked = !group.isMember && (group.joinState === "full" || group.joinState === "clash");
  const label = group.isMember ? "Leave this group" : group.joinState === "full" ? "Group is full" : "Join this group";

  return (
    <article className="detail">
      <p className="back-link"><Link to="/">&larr; All study groups</Link></p>
      <h2 tabIndex={-1} id="detail-heading">{group.title}</h2>
      <p className="course">{group.course}</p>

      <dl className="facts">
        <div><dt>When</dt><dd>{group.day}, {group.timeRange}</dd></div>
        <div><dt>Mode</dt><dd>{group.mode}</dd></div>
        <div><dt>Where</dt><dd>{group.location}</dd></div>
        <div><dt>Organiser</dt><dd>{group.isOwner ? "You" : group.organiser}</dd></div>
        <div><dt>Seats</dt><dd><SeatDots capacity={group.capacity} memberCount={group.memberCount} seatsLeft={group.seatsLeft} /></dd></div>
      </dl>

      <h3>Members ({group.memberCount})</h3>
      {group.members.length === 0 ? <p>Nobody has joined yet.</p> : (
        <ul className="members">
          {group.members.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}
        </ul>
      )}

      <Message message={message} />
      {group.joinNote && !group.isMember && <p className="note" id="detail-note">{group.joinNote}</p>}
      <div className="card-actions">
        <button type="button" className={group.isMember ? "button secondary" : "button"} onClick={toggle} disabled={busy || blocked} aria-busy={busy || undefined} aria-describedby={group.joinNote ? "detail-note" : undefined}>
          {busy ? "Please wait…" : label}
        </button>
      </div>
    </article>
  );
}
