import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

function NavBar() {
  const { user, isAuthenticated, loading, logout } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    try {
      await logout()
    } finally {
      navigate('/')
    }
  }

  return (
    <>
      <header className="site-header">
        <div className="site-header__inner">
          <NavLink to="/" className="brand">
            Swap Chef
          </NavLink>
          <nav className="site-nav site-nav--desktop" aria-label="Main">
            <NavLink to="/" end>
              Browse
            </NavLink>
            <NavLink to="/recipes/new">New recipe</NavLink>
            {loading ? (
              <span className="nav-user muted">Checking session…</span>
            ) : isAuthenticated ? (
              <>
                <span className="nav-user">Hi, {user.username}</span>
                <button type="button" className="nav-button" onClick={handleLogout}>
                  Log out
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login">Log in</NavLink>
                <NavLink to="/register" className="nav-cta">
                  Register
                </NavLink>
              </>
            )}
          </nav>
        </div>
      </header>

      <nav className="mobile-dock" aria-label="Mobile">
        <NavLink to="/" end className="mobile-dock__link">
          <span className="mobile-dock__icon" aria-hidden="true">
            ⌂
          </span>
          <span>Browse</span>
        </NavLink>
        <NavLink to="/recipes/new" className="mobile-dock__link">
          <span className="mobile-dock__icon" aria-hidden="true">
            ✎
          </span>
          <span>Create</span>
        </NavLink>
        <NavLink
          to={isAuthenticated ? '/drafts' : '/login'}
          className="mobile-dock__link"
        >
          <span className="mobile-dock__icon" aria-hidden="true">
            ▤
          </span>
          <span>{isAuthenticated ? 'Drafts' : 'Log in'}</span>
        </NavLink>
        <NavLink
          to={isAuthenticated ? '/recipes/new' : '/register'}
          className="mobile-dock__link"
        >
          <span className="mobile-dock__icon" aria-hidden="true">
            ✶
          </span>
          <span>{isAuthenticated ? 'Publish' : 'Join'}</span>
        </NavLink>
      </nav>
    </>
  )
}

export default NavBar
