import { Outlet } from 'react-router-dom'
import { FoodDecor } from './FoodArt'
import NavBar from './NavBar'

function Layout() {
  return (
    <div className="app-shell">
      <FoodDecor />
      <NavBar />
      <main className="app-main">
        <Outlet />
      </main>
      <footer className="site-footer">
        <p>Swap Chef — publish, fork, compare, and trace recipe lineage.</p>
      </footer>
    </div>
  )
}

export default Layout
