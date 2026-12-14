import { api } from "../api.js";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBox.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useUi } from "../context/UiContext.jsx";
import { useLoad } from "../hooks/useLoad.js";
import { usePageFocus } from "../hooks/usePageFocus.js";

export default function AdminPage() {
  const { user, ready, isAdmin } = useAuth();
  const { requestLogin } = useUi();
  usePageFocus("Admin summary", ready);

  if (!ready) return <LoadingState label="Checking your session…" />;
  if (!user) {
    return (
      <>
      <h2 tabIndex={-1} className="visually-hidden">Admin summary</h2>
      <EmptyState title="Admins only." actions={<button type="button" className="button" onClick={() => requestLogin("Log in with an admin account to see this page.")}>Log in</button>}>
        This summary is for people with an admin account.
      </EmptyState>
      </>
    );
  }
  if (!isAdmin) {
    return (
      <>
        <h2 tabIndex={-1} className="visually-hidden">Admin summary</h2>
        <EmptyState title="You do not have access to this page.">This summary is only for admins. Your account is a student account.</EmptyState>
      </>
    );
  }
  return <Stats />;
}

function Stats() {
  const { status, data, error, reload } = useLoad((signal) => api.adminStats(signal), []);

  // The heading stays in place in every state, so focus set on it after navigation is not lost.
  if (status === "loading" || (status === "error" && !data)) {
    return (
      <section aria-labelledby="admin-heading">
        <h2 id="admin-heading" tabIndex={-1}>Admin summary</h2>
        {status === "loading"
          ? <LoadingState label="Loading the summary…" />
          : <ErrorState title="The summary could not be loaded." error={error} onRetry={reload} />}
      </section>
    );
  }

  const busiest = Math.max(1, ...data.byDay.map((row) => row.groups));

  return (
    <section aria-labelledby="admin-heading">
      <h2 id="admin-heading" tabIndex={-1}>Admin summary</h2>

      <dl className="stat-tiles">
        <div><dt>Accounts</dt><dd>{data.users}</dd></div>
        <div><dt>Study groups</dt><dd>{data.groups}</dd></div>
        <div><dt>Places taken</dt><dd>{data.memberships}</dd></div>
        <div><dt>Open seats</dt><dd>{data.openSeats}</dd></div>
        <div><dt>Full groups</dt><dd>{data.fullGroups}</dd></div>
      </dl>

      <h3>By course</h3>
      {data.byCourse.length === 0 ? <p>No groups yet.</p> : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Groups, members and how full each course is">
          <table>
            <caption className="visually-hidden">Groups, members and how full they are, for each course</caption>
            <thead>
              <tr><th scope="col">Course</th><th scope="col">Groups</th><th scope="col">Members</th><th scope="col">Seats</th><th scope="col">How full</th></tr>
            </thead>
            <tbody>
              {data.byCourse.map((row) => (
                <tr key={row.course}>
                  <th scope="row">{row.course}</th>
                  <td>{row.groups}</td>
                  <td>{row.members}</td>
                  <td>{row.seats}</td>
                  <td>
                    <progress value={row.fillPercent} max="100" aria-label={`${row.course} is ${row.fillPercent} percent full`} />
                    <span className="percent">{row.fillPercent}%</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>Groups by day</h3>
      <ul className="day-bars">
        {data.byDay.map((row) => (
          <li key={row.day}>
            <span className="day-name">{row.day}</span>
            <progress value={row.groups} max={busiest} aria-label={`${row.day}: ${row.groups} ${row.groups === 1 ? "group" : "groups"}`} />
            <span className="percent">{row.groups}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
