import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api.js";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import FilterBar from "../components/FilterBar.jsx";
import GroupCard from "../components/GroupCard.jsx";
import GroupForm from "../components/GroupForm.jsx";
import Message from "../components/Message.jsx";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBox.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useUi } from "../context/UiContext.jsx";
import { loadPreference, savePreference } from "../hooks/useFilterPreference.js";
import { useLoad } from "../hooks/useLoad.js";
import { usePageFocus } from "../hooks/usePageFocus.js";

const NO_FILTERS = { search: "", course: "", day: "", mode: "" };
const SEARCH_DELAY_MS = 250;

function buildQuery(filters) {
  const params = new URLSearchParams();
  if (filters.search.trim() !== "") params.set("q", filters.search.trim());
  for (const key of ["course", "day", "mode"]) if (filters[key] !== "") params.set(key, filters[key]);
  return params.toString();
}

export default function GroupsPage() {
  const { user, refresh } = useAuth();
  const { requestLogin } = useUi();

  const [preference] = useState(loadPreference);
  const [remember, setRemember] = useState(Boolean(preference));
  const [filters, setFilters] = useState({ ...NO_FILTERS, ...(preference ?? {}) });
  const [searchText, setSearchText] = useState("");   // what the server is asked for (debounced)
  const [message, setMessage] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [justAddedId, setJustAddedId] = useState(null);
  const listRef = useRef(null);
  const panelRef = useRef(null);

  // Typing in the search box waits a moment before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => setSearchText(filters.search), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filters.search]);

  const query = useMemo(() => buildQuery({ ...filters, search: searchText }), [filters, searchText]);
  const { status, data, error, refreshing, reload } = useLoad((signal) => api.listGroups(query, signal), [query, user?.id]);

  usePageFocus("Study groups");

  const courses = data?.courses ?? [];
  const hasFilters = Object.values(filters).some((value) => value.trim() !== "");

  // If the chosen course no longer exists (its only group was deleted), drop that filter.
  useEffect(() => {
    if (data && filters.course !== "" && !data.courses.includes(filters.course)) {
      setFilters((previous) => ({ ...previous, course: "" }));
    }
  }, [data, filters.course]);

  // After creating or editing, move focus to that card's title.
  useEffect(() => {
    if (!justAddedId || status !== "ready") return;
    listRef.current?.querySelector(`[data-group-id="${justAddedId}"] .title`)?.focus();
  }, [justAddedId, status, data]);

  const say = useCallback((type, text) => setMessage({ type, text }), []);

  function changeFilters(next) {
    setFilters(next);
    setMessage(null);
    setJustAddedId(null);
    savePreference(remember, next);
  }

  function changeRemember(value) {
    setRemember(value);
    savePreference(value, filters);
  }

  // Show every group again. "Clear filters" also forgets the saved choice; showing a new group does not.
  function showEverything() {
    setFilters({ ...NO_FILTERS });
    setSearchText("");
  }

  function clearFilters() {
    showEverything();
    savePreference(remember, NO_FILTERS);
  }

  // Something went wrong in an action: say so, and re-read the list if the cause may be stale data.
  async function handleActionError(problem) {
    if (!(problem instanceof ApiError)) throw problem;
    if (problem.status === 401) {
      await refresh();
      requestLogin("Your session has ended. Please log in again.");
      return;
    }
    say(problem.status === 409 ? "warning" : "error", problem.message);
    if ([404, 409].includes(problem.status)) reload();
  }

  async function act(group, work) {
    setBusyId(group.id);
    try {
      await work();
    } catch (problem) {
      await handleActionError(problem);
    } finally {
      setBusyId(null);
    }
  }

  function join(group) {
    if (!user) return requestLogin("Log in or register to join a study group.");
    return act(group, async () => {
      await api.joinGroup(group.id);
      say("success", `You joined "${group.title}".`);
      await reload();
    });
  }

  function leave(group) {
    return act(group, async () => {
      await api.leaveGroup(group.id);
      say("success", `You left "${group.title}".`);
      await reload();
    });
  }

  function startEditing(group) {
    setEditing(group);
    setPanelOpen(true);
    setMessage(null);
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: "start" }));
  }

  function openCreate() {
    if (!user) return requestLogin("Log in or register to create a study group.");
    setEditing(null);
    setPanelOpen(true);
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: "start" }));
  }

  async function submitGroup(values) {
    const saved = editing ? await api.updateGroup(editing.id, values) : await api.createGroup(values);
    say("success", editing ? `Saved changes to "${saved.group.title}".` : `Created "${saved.group.title}". You are its first member.`);
    setJustAddedId(saved.group.id);
    setEditing(null);
    setPanelOpen(false);
    // The new group may not match the current filters, so show everything.
    if (!editing) showEverything();
    await reload();
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await api.deleteGroup(toDelete.id);
      say("success", `Deleted "${toDelete.title}".`);
      setToDelete(null);
      await reload();
    } catch (problem) {
      setToDelete(null);
      await handleActionError(problem);
    } finally {
      setDeleting(false);
    }
  }

  function summaryText() {
    if (!data) return "";
    const { count, openSeats, joined } = data.summary;
    let text = `${count} ${count === 1 ? "group" : "groups"} found, ${openSeats} ${openSeats === 1 ? "seat" : "seats"} open.`;
    if (joined > 0) text += ` You have joined ${joined}.`;
    return text;
  }

  let content;
  if (status === "loading") {
    content = <LoadingState label="Loading study groups…" />;
  } else if (status === "error" && !data) {
    content = <ErrorState title="The study groups could not be loaded." error={error} onRetry={reload} />;
  } else if (data.groups.length === 0) {
    content = (
      <EmptyState
        title={hasFilters ? "No groups match your search." : "There are no study groups yet."}
        actions={
          <>
            {hasFilters && <button type="button" className="button secondary" onClick={clearFilters}>Clear filters</button>}
            <button type="button" className="button" onClick={openCreate}>Create a group</button>
          </>
        }
      >
        {hasFilters ? "Try different filters, or start the group yourself." : "Be the first to start one."}
      </EmptyState>
    );
  } else {
    content = data.groups.map((group) => (
      <GroupCard
        key={group.id}
        group={group}
        busy={busyId === group.id}
        highlight={group.id === justAddedId}
        onJoin={join}
        onLeave={leave}
        onEdit={startEditing}
        onDelete={setToDelete}
      />
    ));
  }

  return (
    <>
      <FilterBar
        filters={filters}
        courses={courses}
        remember={remember}
        hasFilters={hasFilters}
        onChange={changeFilters}
        onRemember={changeRemember}
        onClear={clearFilters}
      />

      <section className="results" aria-labelledby="groups-heading">
        <div className="results-head">
          <h2 id="groups-heading" tabIndex={-1}>Study groups</h2>
          <p id="summary">{summaryText()}</p>
        </div>
        <Message message={message} />
        {status === "error" && data && <ErrorState title="Could not refresh the list." error={error} onRetry={reload} />}
        <div
          ref={listRef}
          className={`group-list${refreshing ? " is-refreshing" : ""}`}
          aria-busy={status === "loading" || refreshing}
        >
          {content}
        </div>
      </section>

      <details
        className={`create${editing ? " is-editing" : ""}`}
        ref={panelRef}
        open={panelOpen}
        onToggle={(event) => setPanelOpen(event.currentTarget.open)}
      >
        <summary>
          <h2 id="create-heading">{editing ? "Edit your group" : "Can't find a group? Create one"}</h2>
        </summary>
        {user ? (
          <GroupForm group={editing} onSubmit={submitGroup} onCancel={() => { setEditing(null); setPanelOpen(false); }} />
        ) : (
          <div className="create-login">
            <p>Log in or register to start a study group.</p>
            <button type="button" className="button" onClick={() => requestLogin("Log in or register to create a study group.")}>Log in or register</button>
          </div>
        )}
      </details>

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete this group?"
        text={toDelete ? `"${toDelete.title}" and its ${toDelete.memberCount} ${toDelete.memberCount === 1 ? "member's place" : "members' places"} will be removed. This cannot be undone.` : ""}
        confirmLabel="Delete group"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}
