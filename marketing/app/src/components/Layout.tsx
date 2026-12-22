import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth';

const navBtn =
  'inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition';
const navActive = navBtn + ' bg-sky-600 hover:bg-sky-500 text-white';
const navIdle = navBtn + ' bg-slate-800 hover:bg-slate-700 text-slate-100';

export function Layout() {
  const { session, isAdmin, signOut } = useAuth();
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/90 backdrop-blur sticky top-0 z-10">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4">
          <Link to="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-600 font-bold">M</div>
            <div>
              <div className="font-semibold leading-tight">Marketing Hub</div>
              <div className="text-xs text-slate-400">Books · Products · Websites</div>
            </div>
          </Link>
          <nav className="flex items-center gap-2">
            <NavLink to="/" end className={({ isActive }) => (isActive ? navActive : navIdle)}>
              Storefront
            </NavLink>
            <NavLink to="/admin" className={({ isActive }) => (isActive ? navActive : navIdle)}>
              Admin
            </NavLink>
            {session && (
              <button className={navIdle} onClick={() => void signOut()}>
                Sign out{isAdmin ? '' : ''}
              </button>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-slate-800 px-4 py-6 text-center text-xs text-slate-500">
        Marketing Hub · Powered by Supabase
      </footer>
    </div>
  );
}
