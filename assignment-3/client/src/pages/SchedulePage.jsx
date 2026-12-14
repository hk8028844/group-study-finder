import { Link } from "react-router-dom";
import { api } from "../api.js";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBox.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useUi } from "../context/UiContext.jsx";
import { useLoad } from "../hooks/useLoad.js";
import { usePageFocus } from "../hooks/usePageFocus.js";

// JavaScript counts Sunday as 0; the API's week starts on Monday.
const todayIndex = () => (new Date().getDay() + 6) % 7;

function hoursText(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export default function SchedulePage() {
  const { user, ready } = useAuth();
  const { requestLogin } = useUi();
  usePageFocus("My schedule", ready);

  if (!ready) return <LoadingState label="Checking your session…" />;
  if (!user) {
    return (
      <>
      <h2 tabIndex={-1} className="visually-hidden">My schedule</h2>
      <EmptyState
        title="Log in to see your schedule."
        actions={<button type="button" className="button" onClick={() => requestLogin("Log in to see the groups you have joined.")}>Log in or register</button>}
      >
        Your week of study groups appears here once you have joined some.
      </EmptyState>
      </>
    );
  }
  return <Schedule userId={user.id} />;
}

function Schedule({ userId }) {
  const { status, data, error, reload } = useLoad((signal) => api.mySchedule(signal), [userId]);

  if (status === "loading" || (status === "error" && !data)) {
    return (
      <section aria-labelledby="schedule-heading">
        <h2 id="schedule-heading" tabIndex={-1}>My schedule</h2>
        {status === "loading"
          ? <LoadingState label="Loading your schedule…" />
          : <ErrorState title="Your schedule could not be loaded." error={error} onRetry={reload} />}
      </section>
    );
  }

  const { days, summary } = data;
  const today = todayIndex();

  if (summary.groups === 0) {
    return (
      <>
        <h2 id="schedule-heading" tabIndex={-1}>My schedule</h2>
        <EmptyState title="You have not joined any study groups yet." actions={<Link className="button" to="/">Find a group</Link>}>
          Join a group and its weekly session shows up here.
        </EmptyState>
      </>
    );
  }

  return (
    <section aria-labelledby="schedule-heading">
      <div className="results-head">
        <h2 id="schedule-heading" tabIndex={-1}>My schedule</h2>
        <a className="button secondary" href="/api/me/schedule.ics" download>Add to my calendar (.ics)</a>
      </div>

      <dl className="stat-tiles">
        <div><dt>Groups joined</dt><dd>{summary.groups}</dd></div>
        <div><dt>Study time each week</dt><dd>{hoursText(summary.totalMinutes)}</dd></div>
        <div><dt>Busiest day</dt><dd>{summary.busiestDay ?? "None"}</dd></div>
        <div><dt>Online groups</dt><dd>{summary.onlineGroups}</dd></div>
      </dl>


      <ol className="week">
        {days.map((day, index) => (
          <li key={day.day} className={`week-day${index === today ? " is-today" : ""}${day.sessions.length === 0 ? " is-free" : ""}`}>
            <h3>
              {day.day}
              {index === today && <span className="badge">Today</span>}
            </h3>
            {day.sessions.length === 0 ? (
              <p className="hint">Nothing planned.</p>
            ) : (
              <ul>
                {day.sessions.map((session) => (
                  <li key={session.id} className="session">
                    <p className="session-time">{session.timeRange}</p>
                    <p className="session-title"><Link to={`/groups/${session.id}`}>{session.title}</Link></p>
                    <p className="hint">{session.course} · {session.mode} · {session.location}</p>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
