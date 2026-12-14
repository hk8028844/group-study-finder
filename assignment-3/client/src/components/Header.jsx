import { NavLink } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export default function Header({ onLogin, onLogout }) {
  const { user, ready, isAdmin } = useAuth();

  return (
    <header className="site-header" id="top">
      <div className="wrap header-inner">
        <div>
          <h1>Study Group Finder</h1>
          <p>Find people to study with. Join a group that has seats left, or start your own.</p>
        </div>

        <div className="account" aria-label="Account">
          {!ready ? null : user ? (
            <>
              <p className="account-status">
                Signed in as {user.displayName}
                {isAdmin && <span className="badge">Admin</span>}
              </p>
              <button type="button" className="button secondary" onClick={onLogout}>Log out</button>
            </>
          ) : (
            <>
              <p className="account-status">Browsing as a guest</p>
              <button type="button" className="button" onClick={() => onLogin()}>Log in or register</button>
            </>
          )}
        </div>
      </div>

      <nav className="wrap main-nav" aria-label="Main">
        <NavLink to="/" end>Study groups</NavLink>
        <NavLink to="/schedule">My schedule</NavLink>
        {isAdmin && <NavLink to="/admin">Admin summary</NavLink>}
      </nav>
    </header>
  );
}
