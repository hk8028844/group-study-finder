"use strict";

/*
  Study Group Finder, Assignment 2.
  The browser no longer owns the data. It asks the PHP server for it with fetch() and async/await,
  shows loading / success / empty / error states, and re-reads the list after every change.
  The server makes every real decision (validation, ownership, seats, clashes); this file only
  presents the result.
*/

// ---------- Constants ----------

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MODES = ["On campus", "Online"];
const DURATIONS = [
  { minutes: 30, label: "30 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 90, label: "1 hour 30 minutes" },
  { minutes: 120, label: "2 hours" },
  { minutes: 180, label: "3 hours" }
];

const API = {
  groups: "api/groups.php",
  membership: "api/membership.php",
  auth: "api/auth.php"
};

// The only thing kept in the browser: a non-sensitive filter preference.
const PREFS_KEY = "studyGroupFinder.filterPreference";
const SEARCH_DELAY_MS = 250;
const CREATE_HEADING = "Can't find a group? Create one";
const EDIT_HEADING = "Edit your group";

// ---------- State ----------

const state = {
  user: null,          // { username, display_name } or null for a guest
  csrf: "",            // token the server gave this session; sent with every change
  groups: [],
  summary: { count: 0, open_seats: 0, joined: 0 },
  hasLoaded: false,
  editingId: null,
  justAddedId: null,
  authMode: "login"
};

let filters = { search: "", course: "", day: "", mode: "" };
let loadController = null;
let searchTimer = null;

// ---------- Page elements ----------

const accountBox = document.getElementById("account");
const filterForm = document.getElementById("filter-form");
const searchInput = document.getElementById("search");
const courseFilter = document.getElementById("filter-course");
const dayFilter = document.getElementById("filter-day");
const modeFilter = document.getElementById("filter-mode");
const clearButton = document.getElementById("clear-filters");
const rememberBox = document.getElementById("remember");

const groupsHeading = document.getElementById("groups-heading");
const summaryBox = document.getElementById("summary");
const messageBox = document.getElementById("message");
const groupList = document.getElementById("group-list");

const createPanel = document.getElementById("create-panel");
const createHeading = document.getElementById("create-heading");
const createForm = document.getElementById("create-form");
const createMessage = document.getElementById("create-message");
const createSubmit = document.getElementById("create-submit");
const cancelEditButton = document.getElementById("cancel-edit");
const newDay = document.getElementById("new-day");
const newDuration = document.getElementById("new-duration");

const authDialog = document.getElementById("auth-dialog");
const authForm = document.getElementById("auth-form");
const authTitle = document.getElementById("auth-title");
const authNotice = document.getElementById("auth-notice");
const authNameField = document.getElementById("auth-name-field");
const authName = document.getElementById("auth-name");
const authPassword = document.getElementById("auth-password");
const authPasswordHint = document.getElementById("auth-password-hint");
const authError = document.getElementById("auth-error");
const authSwitch = document.getElementById("auth-switch");
const authCancel = document.getElementById("auth-cancel");
const authSubmit = document.getElementById("auth-submit");

const confirmDialog = document.getElementById("confirm-dialog");
const confirmTitle = document.getElementById("confirm-title");
const confirmText = document.getElementById("confirm-text");
const confirmOk = document.getElementById("confirm-ok");

// ---------- Talking to the server ----------

class ApiError extends Error {
  constructor(status, code, message, fields = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;   // HTTP status, or 0 when the server could not be reached
    this.code = code;
    this.fields = fields;   // { fieldName: message } for validation problems
  }
}

// One place that calls fetch(). Returns the "data" part of a successful JSON reply, throws ApiError otherwise.
async function send(url, { method = "GET", body, signal } = {}) {
  const headers = { Accept: "application/json" };
  if (method !== "GET") headers["X-CSRF-Token"] = state.csrf;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      signal,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(0, "network", "Could not reach the server. Check your connection and try again.");
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    if (error.name === "AbortError") throw error;   // otherwise: the reply was not JSON; handled below
  }

  if (!response.ok || !payload || payload.ok !== true) {
    const problem = payload && payload.error ? payload.error : {};
    throw new ApiError(
      response.status,
      problem.code || "unexpected",
      problem.message || `The server sent an unexpected reply (status ${response.status}).`,
      problem.fields || {}
    );
  }
  return payload.data;
}

// Same as send(), but if the security token has expired it fetches a fresh one and tries once more.
async function request(url, options = {}) {
  try {
    return await send(url, options);
  } catch (error) {
    if (error instanceof ApiError && error.code === "csrf_invalid") {
      await refreshSession();
      return send(url, options);
    }
    throw error;
  }
}

async function refreshSession() {
  const data = await send(API.auth);
  state.user = data.user;
  state.csrf = data.csrf_token;
  renderAccount();
}

// ---------- Small DOM helpers ----------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;   // textContent never interprets HTML
  return node;
}

function makeButton(label, className, action, id) {
  const button = el("button", className, label);
  button.type = "button";
  if (action) button.dataset.action = action;
  if (id !== undefined) button.dataset.id = id;
  return button;
}

function showMessage(text, type) {
  messageBox.textContent = text;
  messageBox.className = text ? `message ${type}` : "message";
}

function setBusy(button, label) {
  button.dataset.label = button.textContent;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = label;
}

function clearBusy(button) {
  if (button.dataset.label !== undefined) button.textContent = button.dataset.label;
  delete button.dataset.label;
  button.disabled = false;
  button.removeAttribute("aria-busy");
}

function addOptions(select, options) {
  options.forEach(({ value, label, selected }) => {
    const option = el("option", "", label);
    option.value = value;
    if (selected) option.defaultSelected = true;
    select.append(option);
  });
}

// ---------- Account area ----------

function renderAccount() {
  accountBox.replaceChildren();
  if (state.user) {
    accountBox.append(
      el("p", "account-status", `Signed in as ${state.user.display_name}`),
      makeButton("Log out", "button secondary", "logout")
    );
  } else {
    accountBox.append(
      el("p", "account-status", "Browsing as a guest"),
      makeButton("Log in or register", "button", "login")
    );
  }
}

// ---------- Rendering the list ----------

function createSeats(group) {
  const seats = el("div", "seats");
  const dots = el("span", "dots");
  dots.setAttribute("aria-hidden", "true");
  for (let i = 0; i < group.capacity; i++) {
    dots.append(el("span", i < group.member_count ? "dot taken" : "dot"));
  }
  const label = group.seats_left === 0 ? "No seats left" : `${group.seats_left} of ${group.capacity} seats left`;
  seats.append(dots, el("span", "seat-text", label));
  return seats;
}

function createActions(group) {
  const actions = el("div", "card-actions");

  const primary = el("button", "button primary-action");
  primary.type = "button";
  primary.dataset.id = group.id;
  if (group.join_state === "joined") {
    primary.dataset.action = "leave";
    primary.classList.add("secondary");
    primary.textContent = "Leave";
  } else {
    primary.dataset.action = "join";
    primary.textContent = group.join_state === "full" ? "Full" : "Join";
    primary.disabled = group.join_state === "full" || group.join_state === "clash";
  }
  primary.setAttribute("aria-label", `${primary.textContent}: ${group.title}`);
  if (group.join_state === "clash") primary.setAttribute("aria-describedby", `note-${group.id}`);
  actions.append(primary);

  if (group.is_owner) {
    const edit = makeButton("Edit", "button secondary", "edit", group.id);
    edit.setAttribute("aria-label", `Edit: ${group.title}`);
    const remove = makeButton("Delete", "button danger-outline", "delete", group.id);
    remove.setAttribute("aria-label", `Delete: ${group.title}`);
    actions.append(edit, remove);
  }

  const details = el("a", "button-link", "Details");
  details.href = `group.php?id=${encodeURIComponent(group.id)}`;
  details.setAttribute("aria-label", `Details: ${group.title}`);
  actions.append(details);
  return actions;
}

function createCard(group) {
  const card = el("article", `group-card is-${group.join_state}`);
  card.dataset.groupId = group.id;
  if (group.id === state.justAddedId) card.classList.add("is-new");

  const top = el("div", "card-top");
  top.append(el("span", "course", group.course), el("span", "mode", group.mode));

  const title = el("h3", "title", group.title);
  title.tabIndex = -1;

  card.append(
    top,
    title,
    el("p", "when", `${group.day}, ${group.time_range}`),
    el("p", "where", group.location),
    el("p", "organiser", group.is_owner ? "You organise this group." : `Organiser: ${group.organiser}`),
    createSeats(group)
  );

  if (group.join_note) {
    const note = el("p", "note", group.join_note);
    note.id = `note-${group.id}`;
    card.append(note);
  }

  card.append(createActions(group));
  return card;
}

function createLoadingState() {
  const box = el("div", "state-box loading");
  box.setAttribute("role", "status");
  const spinner = el("span", "spinner");
  spinner.setAttribute("aria-hidden", "true");
  box.append(spinner, el("p", "", "Loading study groups\u2026"));
  return box;
}

function createErrorState(error) {
  const box = el("div", "state-box failed");
  box.setAttribute("role", "alert");
  const actions = el("div", "empty-actions");
  actions.append(makeButton("Try again", "button", "retry"));
  box.append(el("p", "state-title", "The study groups could not be loaded."), el("p", "", error.message), actions);
  return box;
}

function createEmptyState() {
  const box = el("div", "empty");
  const filtered = hasActiveFilters();
  box.append(
    el("p", "empty-title", filtered ? "No groups match your search." : "There are no study groups yet."),
    el("p", "", filtered ? "Try different filters, or start the group yourself." : "Be the first to start one.")
  );

  const actions = el("div", "empty-actions");
  if (filtered) actions.append(makeButton("Clear filters", "button secondary", "clear"));
  actions.append(makeButton("Create a group", "button", "create"));
  box.append(actions);
  return box;
}

function updateSummary() {
  const { count, open_seats: openSeats, joined } = state.summary;
  let text = `${count} ${count === 1 ? "group" : "groups"} found, ${openSeats} ${openSeats === 1 ? "seat" : "seats"} open.`;
  if (joined > 0) text += ` You have joined ${joined}.`;
  summaryBox.textContent = text;
}

function renderGroups() {
  groupList.replaceChildren();
  if (state.groups.length === 0) {
    groupList.append(createEmptyState());
  } else {
    state.groups.forEach((group) => groupList.append(createCard(group)));
  }
  groupList.setAttribute("aria-busy", "false");
  updateSummary();
  clearButton.hidden = !hasActiveFilters();
}

function renderError(error) {
  groupList.replaceChildren(createErrorState(error));
  groupList.setAttribute("aria-busy", "false");
  summaryBox.textContent = "";
}

function showLoading() {
  groupList.replaceChildren(createLoadingState());
  groupList.setAttribute("aria-busy", "true");
  summaryBox.textContent = "";
}

function setRefreshing(on) {
  groupList.classList.toggle("is-refreshing", on);
  if (state.hasLoaded) groupList.setAttribute("aria-busy", String(on));
}

// Returns true when the chosen course no longer exists (for example its only group was deleted).
function fillCourseOptions(courses) {
  courseFilter.replaceChildren(el("option", "", "All courses"));
  courseFilter.firstChild.value = "";
  addOptions(courseFilter, courses.map((course) => ({ value: course, label: course })));

  courseFilter.value = filters.course;
  if (courseFilter.value !== filters.course) {
    filters.course = courseFilter.value;
    return true;
  }
  return false;
}

// ---------- Loading from the server ----------

function buildQuery() {
  const params = new URLSearchParams();
  if (filters.search.trim() !== "") params.set("q", filters.search.trim());
  if (filters.course !== "") params.set("course", filters.course);
  if (filters.day !== "") params.set("day", filters.day);
  if (filters.mode !== "") params.set("mode", filters.mode);
  return params.toString();
}

async function loadGroups() {
  if (loadController) loadController.abort();   // a newer request makes the older one irrelevant
  const controller = new AbortController();
  loadController = controller;

  if (state.hasLoaded) {
    setRefreshing(true);
  } else {
    showLoading();
  }

  try {
    const data = await send(`${API.groups}?${buildQuery()}`, { signal: controller.signal });
    state.groups = data.groups;
    state.summary = data.summary;
    state.hasLoaded = true;

    if (fillCourseOptions(data.courses)) {
      savePreference();
      return loadGroups();
    }
    renderGroups();
  } catch (error) {
    if (error.name === "AbortError") return;
    state.hasLoaded = false;
    renderError(error);
  } finally {
    if (loadController === controller) {
      loadController = null;
      setRefreshing(false);
    }
  }
}

// ---------- Filters ----------

function readFilters() {
  filters = {
    search: searchInput.value,
    course: courseFilter.value,
    day: dayFilter.value,
    mode: modeFilter.value
  };
}

function hasActiveFilters() {
  return filters.search.trim() !== "" || filters.course !== "" || filters.day !== "" || filters.mode !== "";
}

function updateFilters() {
  clearTimeout(searchTimer);
  readFilters();
  state.justAddedId = null;
  showMessage("");
  savePreference();
  return loadGroups();
}

function resetFilters() {
  const remember = rememberBox.checked;
  filterForm.reset();
  rememberBox.checked = remember;
  readFilters();
  savePreference();
}

// ---------- Remembered filter preference (the only use of browser storage) ----------

function loadPreference() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY));
    if (!saved || saved.remember !== true) return null;
    return {
      course: typeof saved.course === "string" && /^[A-Za-z0-9 -]{0,20}$/.test(saved.course) ? saved.course : "",
      day: DAYS.includes(saved.day) ? saved.day : "",
      mode: MODES.includes(saved.mode) ? saved.mode : ""
    };
  } catch (error) {
    return null;   // storage blocked or the value was edited by hand
  }
}

function savePreference() {
  try {
    if (rememberBox.checked) {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ remember: true, course: filters.course, day: filters.day, mode: filters.mode }));
    } else {
      localStorage.removeItem(PREFS_KEY);
    }
  } catch (error) {
    // Storage is unavailable (private mode, blocked). The page works fine without it.
  }
}

function applyPreference() {
  const preference = loadPreference();
  if (!preference) return;
  rememberBox.checked = true;
  dayFilter.value = preference.day;
  modeFilter.value = preference.mode;
  readFilters();
  filters.course = preference.course;   // the course list is not loaded yet; fillCourseOptions applies it
}

// ---------- Running one action with a busy button ----------

function findPrimaryButton(id) {
  return groupList.querySelector(`[data-group-id="${id}"] .primary-action`);
}

async function runAction(button, busyLabel, work) {
  setBusy(button, busyLabel);
  try {
    await work();
    return true;
  } catch (error) {
    handleActionError(error);
    return false;
  } finally {
    if (button.isConnected) clearBusy(button);
  }
}

function handleActionError(error) {
  if (error instanceof ApiError && error.status === 401) {
    state.user = null;
    renderAccount();
    loadGroups();
    openAuth("login", "Please log in to do that.");
    return;
  }
  showMessage(error.message, error instanceof ApiError && error.status === 409 ? "warning" : "error");
  // The page may be out of date (someone else filled the group, or deleted it): refresh the list.
  if (error instanceof ApiError && (error.status === 404 || error.status === 409)) loadGroups();
}

// ---------- Joining, leaving, deleting ----------

async function joinGroup(id, button) {
  if (!state.user) {
    openAuth("login", "Log in to join a study group.");
    return;
  }
  const group = state.groups.find((item) => item.id === id);
  const done = await runAction(button, "Joining\u2026", async () => {
    await request(`${API.membership}?group_id=${id}`, { method: "POST" });
    await loadGroups();
    showMessage(`You joined "${group.title}".`, "success");
  });
  if (done || button.isConnected === false) (findPrimaryButton(id) || groupsHeading).focus();
}

async function leaveGroup(id, button) {
  const group = state.groups.find((item) => item.id === id);
  const done = await runAction(button, "Leaving\u2026", async () => {
    await request(`${API.membership}?group_id=${id}`, { method: "DELETE" });
    await loadGroups();
    showMessage(`You left "${group.title}".`, "success");
  });
  if (done || button.isConnected === false) (findPrimaryButton(id) || groupsHeading).focus();
}

function askToConfirm(title, text, okLabel) {
  confirmTitle.textContent = title;
  confirmText.textContent = text;
  confirmOk.textContent = okLabel;
  confirmDialog.returnValue = "";
  return new Promise((resolve) => {
    confirmDialog.addEventListener("close", () => resolve(confirmDialog.returnValue === "confirm"), { once: true });
    confirmDialog.showModal();
  });
}

async function deleteGroup(id, button) {
  const group = state.groups.find((item) => item.id === id);
  if (!group) return;

  const confirmed = await askToConfirm(
    `Delete "${group.title}"?`,
    "Everyone who joined will lose their place. This cannot be undone.",
    "Delete group"
  );
  if (!confirmed) {
    button.focus();
    return;
  }

  const done = await runAction(button, "Deleting\u2026", async () => {
    await request(`${API.groups}?id=${id}`, { method: "DELETE" });
    if (state.editingId === id) cancelEdit();
    await loadGroups();
    showMessage(`Deleted "${group.title}".`, "success");
  });
  if (done) groupsHeading.focus();
}

// ---------- Create and edit form ----------

function clean(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function readCreateForm() {
  const form = new FormData(createForm);
  return {
    course: clean(form.get("course")),
    title: clean(form.get("title")),
    day: clean(form.get("day")),
    time: clean(form.get("time")),
    duration: Number(form.get("duration")),
    mode: clean(form.get("mode")),
    location: clean(form.get("location")),
    capacity: Number(form.get("capacity"))
  };
}

function clearFormErrors() {
  createMessage.hidden = true;
  createMessage.replaceChildren();
  createForm.querySelectorAll("[aria-invalid]").forEach((field) => field.removeAttribute("aria-invalid"));
}

function showFormErrors(container, error, form) {
  const fieldNames = Object.keys(error.fields || {});
  const messages = fieldNames.length > 0 ? Object.values(error.fields) : [error.message];

  container.replaceChildren(...messages.map((text) => el("p", "", text)));
  container.hidden = false;

  fieldNames.forEach((name) => {
    const field = form.querySelector(`[name="${name}"]`);
    if (field) field.setAttribute("aria-invalid", "true");
  });
  const first = fieldNames.length > 0 ? form.querySelector(`[name="${fieldNames[0]}"]`) : null;
  if (first) first.focus();
}

function startEdit(id) {
  const group = state.groups.find((item) => item.id === id);
  if (!group) return;

  state.editingId = id;
  clearFormErrors();
  createForm.elements.course.value = group.course;
  createForm.elements.title.value = group.title;
  createForm.elements.day.value = group.day;
  createForm.elements.time.value = group.time;
  createForm.elements.duration.value = String(group.duration);
  createForm.elements.capacity.value = group.capacity;
  createForm.elements.mode.value = group.mode;
  createForm.elements.location.value = group.location;

  createHeading.textContent = EDIT_HEADING;
  createSubmit.textContent = "Save changes";
  cancelEditButton.hidden = false;
  createPanel.classList.add("is-editing");
  createPanel.open = true;
  createForm.elements.title.focus();
}

function cancelEdit() {
  state.editingId = null;
  createForm.reset();
  clearFormErrors();
  createHeading.textContent = CREATE_HEADING;
  createSubmit.textContent = "Create group";
  cancelEditButton.hidden = true;
  createPanel.classList.remove("is-editing");
}

function openCreatePanel() {
  createPanel.open = true;
  createForm.elements.course.focus();
}

async function handleCreateSubmit(event) {
  event.preventDefault();
  if (!state.user) {
    openAuth("login", "Log in to create a study group.");
    return;
  }

  const editingId = state.editingId;
  const body = readCreateForm();
  clearFormErrors();
  setBusy(createSubmit, editingId ? "Saving\u2026" : "Creating\u2026");

  try {
    const url = editingId ? `${API.groups}?id=${editingId}` : API.groups;
    const data = await request(url, { method: editingId ? "PUT" : "POST", body });
    const group = data.group;

    clearBusy(createSubmit);
    cancelEdit();
    createPanel.open = false;
    resetFilters();           // so the saved group is not hidden by an old filter
    state.justAddedId = group.id;

    await loadGroups();
    showMessage(editingId ? `Saved your changes to "${group.title}".` : `Created "${group.title}". You are its first member.`, "success");

    const heading = groupList.querySelector(`[data-group-id="${group.id}"] h3`);
    (heading || groupsHeading).focus();
  } catch (error) {
    clearBusy(createSubmit);
    if (error instanceof ApiError && error.status === 401) {
      handleActionError(error);
    } else {
      showFormErrors(createMessage, error, createForm);
    }
  }
}

// ---------- Log in, register, log out ----------

function setAuthMode(mode) {
  const registering = mode === "register";
  state.authMode = mode;

  authTitle.textContent = registering ? "Create an account" : "Log in";
  authSubmit.textContent = registering ? "Create account" : "Log in";
  authSwitch.textContent = registering ? "I already have an account" : "Create a new account";

  authNameField.hidden = !registering;
  authName.disabled = !registering;
  authName.required = registering;
  authPasswordHint.hidden = !registering;
  authPassword.autocomplete = registering ? "new-password" : "current-password";
  if (registering) {
    authPassword.setAttribute("minlength", "8");
  } else {
    authPassword.removeAttribute("minlength");
  }
}

function openAuth(mode, notice) {
  setAuthMode(mode);
  authForm.reset();
  authNotice.textContent = notice || "";
  authNotice.hidden = !notice;
  authError.hidden = true;
  authError.replaceChildren();
  authForm.querySelectorAll("[aria-invalid]").forEach((field) => field.removeAttribute("aria-invalid"));
  if (!authDialog.open) authDialog.showModal();
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const registering = state.authMode === "register";
  const form = new FormData(authForm);

  const body = {
    action: state.authMode,
    username: clean(form.get("username")),
    password: String(form.get("password") ?? "")
  };
  if (registering) body.display_name = clean(form.get("display_name"));

  authError.hidden = true;
  setBusy(authSubmit, registering ? "Creating\u2026" : "Logging in\u2026");

  try {
    const data = await request(API.auth, { method: "POST", body });
    state.user = data.user;
    state.csrf = data.csrf_token;
    clearBusy(authSubmit);
    authDialog.close();
    authForm.reset();
    renderAccount();

    await loadGroups();
    showMessage(registering ? `Welcome, ${state.user.display_name}. Your account is ready.` : `Welcome back, ${state.user.display_name}.`, "success");
  } catch (error) {
    clearBusy(authSubmit);
    showFormErrors(authError, error, authForm);
  }
}

async function logOut(button) {
  await runAction(button, "Logging out\u2026", async () => {
    const data = await request(API.auth, { method: "POST", body: { action: "logout" } });
    state.user = null;
    state.csrf = data.csrf_token;
    cancelEdit();
    renderAccount();
    await loadGroups();
    showMessage("You have logged out.", "success");
  });
}

// ---------- Events ----------

searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(updateFilters, SEARCH_DELAY_MS);   // wait until typing pauses
});
[courseFilter, dayFilter, modeFilter].forEach((select) => select.addEventListener("change", updateFilters));
rememberBox.addEventListener("change", savePreference);
filterForm.addEventListener("submit", (event) => event.preventDefault());
clearButton.addEventListener("click", () => {
  resetFilters();
  state.justAddedId = null;
  loadGroups();
  searchInput.focus();
});

groupList.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;

  const id = Number(button.dataset.id);
  switch (button.dataset.action) {
    case "join": joinGroup(id, button); break;
    case "leave": leaveGroup(id, button); break;
    case "edit": startEdit(id); break;
    case "delete": deleteGroup(id, button); break;
    case "retry": loadGroups(); break;
    case "clear": resetFilters(); loadGroups(); break;
    case "create": openCreatePanel(); break;
    default: break;
  }
});

accountBox.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.action === "login") openAuth("login");
  if (button.dataset.action === "logout") logOut(button);
});

createForm.addEventListener("submit", handleCreateSubmit);
createForm.addEventListener("input", clearFormErrors);
cancelEditButton.addEventListener("click", cancelEdit);

authForm.addEventListener("submit", handleAuthSubmit);
authSwitch.addEventListener("click", () => openAuth(state.authMode === "login" ? "register" : "login"));
authCancel.addEventListener("click", () => authDialog.close());
authForm.addEventListener("input", (event) => event.target.removeAttribute("aria-invalid"));

// ---------- Start ----------

async function start() {
  addOptions(dayFilter, DAYS.map((day) => ({ value: day, label: day })));
  addOptions(modeFilter, MODES.map((mode) => ({ value: mode, label: mode })));
  addOptions(newDay, DAYS.map((day) => ({ value: day, label: day })));
  addOptions(newDuration, DURATIONS.map((option) => ({
    value: option.minutes,
    label: option.label,
    selected: option.minutes === 60
  })));

  applyPreference();
  renderAccount();

  try {
    await refreshSession();   // who am I, and which security token belongs to this session
  } catch (error) {
    // If the server is down the list below shows the error with a retry button.
  }
  await loadGroups();
}

start();
