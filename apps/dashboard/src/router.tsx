import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Navigate,
  Outlet,
} from '@tanstack/react-router';
import { useAuthState } from './lib/auth';
import { ActivationsPage } from './pages/admin';
import { AuthFrame, LoginPage, NewPasswordPage, ResetPage, SignupPage } from './pages/auth';
import { EditEventPage, EventLayout, EventOverviewPage } from './pages/event';
import { EventActivatePage } from './pages/event-activate';
import { EventBoothsPage } from './pages/event-booths';
import { NewEventPage } from './pages/event-form';
import { EventSessionsPage } from './pages/event-sessions';
import { EventTemplatesPage } from './pages/event-templates';
import { EventsPage } from './pages/events';
import { InvitationPage } from './pages/organization';
import { SettingsPage } from './pages/settings';
import { Loading, PageProblem, RequireSession, Shell } from './pages/shell';

const root = createRootRoute({
  component: Outlet,
  notFoundComponent: () => (
    <AuthFrame title="Halaman tidak ditemukan">
      <p>
        <Link to="/events">Ke daftar event</Link>
      </p>
    </AuthFrame>
  ),
});

/** Halaman yang tidak berguna lagi setelah masuk. */
function SignedOutOnly({ page: Page }: { page: () => React.ReactNode }) {
  const state = useAuthState();
  if (state === 'loading') return <Loading />;
  return state === 'signed-out' ? <Page /> : <Navigate to="/events" />;
}

const shell = createRoute({ getParentRoute: () => root, id: 'shell', component: Shell });
const event = createRoute({
  getParentRoute: () => shell,
  path: '/events/$id',
  component: EventLayout,
});

const tree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <Navigate to="/events" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/login',
    component: () => <SignedOutOnly page={LoginPage} />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/signup',
    component: () => <SignedOutOnly page={SignupPage} />,
  }),
  createRoute({ getParentRoute: () => root, path: '/reset', component: ResetPage }),
  createRoute({
    getParentRoute: () => root,
    path: '/reset/baru',
    component: () => (
      <RequireSession>
        <NewPasswordPage />
      </RequireSession>
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/undangan',
    component: () => (
      <RequireSession>
        <InvitationPage />
      </RequireSession>
    ),
  }),
  shell.addChildren([
    createRoute({ getParentRoute: () => shell, path: '/events', component: EventsPage }),
    createRoute({ getParentRoute: () => shell, path: '/events/new', component: NewEventPage }),
    event.addChildren([
      createRoute({ getParentRoute: () => event, path: '/', component: EventOverviewPage }),
      createRoute({ getParentRoute: () => event, path: '/edit', component: EditEventPage }),
      createRoute({
        getParentRoute: () => event,
        path: '/templates',
        component: EventTemplatesPage,
      }),
      createRoute({ getParentRoute: () => event, path: '/booths', component: EventBoothsPage }),
      createRoute({ getParentRoute: () => event, path: '/sessions', component: EventSessionsPage }),
      createRoute({ getParentRoute: () => event, path: '/activate', component: EventActivatePage }),
    ]),
    createRoute({ getParentRoute: () => shell, path: '/settings', component: SettingsPage }),
    createRoute({
      getParentRoute: () => shell,
      path: '/admin/activations',
      component: ActivationsPage,
    }),
  ]),
]);

export const router = createRouter({
  routeTree: tree,
  defaultErrorComponent: PageProblem,
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
