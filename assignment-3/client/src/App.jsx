import { useCallback, useMemo, useState } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import AuthDialog from "./components/AuthDialog.jsx";
import Header from "./components/Header.jsx";
import { useAuth } from "./context/AuthContext.jsx";
import { UiContext } from "./context/UiContext.jsx";
import AdminPage from "./pages/AdminPage.jsx";
import GroupDetailPage from "./pages/GroupDetailPage.jsx";
import GroupsPage from "./pages/GroupsPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import SchedulePage from "./pages/SchedulePage.jsx";

export default function App() {
  const { logout } = useAuth();
  const location = useLocation();
  const [dialog, setDialog] = useState({ open: false, notice: "" });
  const [announcement, setAnnouncement] = useState("");

  const requestLogin = useCallback((notice = "") => setDialog({ open: true, notice }), []);
  const ui = useMemo(() => ({ requestLogin }), [requestLogin]);

  async function handleLogout() {
    await logout();
    setAnnouncement("You have been logged out.");
  }

  return (
    <UiContext.Provider value={ui}>
      <a className="skip-link" href="#content">Skip to content</a>
      <Header onLogin={requestLogin} onLogout={handleLogout} />

      <main className="wrap" id="content" tabIndex={-1}>
        <p className="visually-hidden" role="status">{announcement}</p>
        <Routes location={location}>
          <Route path="/" element={<GroupsPage />} />
          <Route path="/groups/:id" element={<GroupDetailPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>

      <footer className="site-footer">
        <div className="wrap footer-inner">
          <div>
            <p className="footer-name">Study Group Finder</p>
            <p>CS 344 Web Engineering, Assignment 3 (React, Express, MongoDB). Groups are saved in the database.</p>
          </div>
          <p><a href="#top">Back to top</a></p>
        </div>
      </footer>

      <AuthDialog
        open={dialog.open}
        notice={dialog.notice}
        onClose={() => setDialog({ open: false, notice: "" })}
        onSuccess={(kind) => {
          setDialog({ open: false, notice: "" });
          setAnnouncement(kind === "register" ? "Your account has been created and you are logged in." : "You are logged in.");
        }}
      />
    </UiContext.Provider>
  );
}
