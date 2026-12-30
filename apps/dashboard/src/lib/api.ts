import { ApiError, createApi } from '@photobooth/api-client';
import type {
  Booth,
  CreatedInvitation,
  Event,
  EventGallery,
  Invitation,
  Me,
  Member,
  Page,
  PendingActivation,
  SavedTemplate,
  Session,
} from '@photobooth/contracts';
import { QueryClient, queryOptions, infiniteQueryOptions } from '@tanstack/react-query';
import { accessToken, requireSecondFactor, signOut } from './auth';

export type { CreatedInvitation };

const ORG_KEY = 'dashboard.organisasi';

/** Organisasi dipilih per browser, karena satu akun bisa menjadi anggota beberapa vendor. */
export const chosenOrganization = {
  get: () => localStorage.getItem(ORG_KEY),
  set: (id: string) => {
    localStorage.setItem(ORG_KEY, id);
  },
  clear: () => {
    localStorage.removeItem(ORG_KEY);
  },
};

export const api = createApi({
  headers: async () => {
    const token = await accessToken();
    const organization = chosenOrganization.get();
    return {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(organization ? { 'X-Org-Id': organization } : {}),
    };
  },
  onError: (error) => {
    if (error.status === 401) void signOut();
    if (error.code === 'TWO_FACTOR_PENDING') requireSecondFactor();
  },
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Hanya gangguan sementara yang layak dicoba lagi.
      retry: (count, error) =>
        count < 2 && error instanceof ApiError && (error.status === 0 || error.status >= 500),
    },
  },
});

/** Alamat gambar berlaku 10 menit, jadi datanya diperbarui sebelum habis. */
const RENEW_MS = 5 * 60_000;

export const queries = {
  me: queryOptions({ queryKey: ['me'], queryFn: () => api<Me>('GET', '/v1/me') }),
  events: infiniteQueryOptions({
    queryKey: ['events'],
    queryFn: ({ pageParam }) =>
      api<Page<Event>>('GET', `/v1/events?limit=30${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor,
  }),
  event: (id: string) =>
    queryOptions({ queryKey: ['event', id], queryFn: () => api<Event>('GET', `/v1/events/${id}`) }),
  templates: queryOptions({
    queryKey: ['templates'],
    queryFn: () => api<SavedTemplate[]>('GET', '/v1/templates'),
    refetchInterval: RENEW_MS,
  }),
  booths: (eventId: string) =>
    queryOptions({
      queryKey: ['event', eventId, 'booths'],
      queryFn: () => api<Booth[]>('GET', `/v1/events/${eventId}/booths`),
      refetchInterval: 5_000,
    }),
  sessions: (eventId: string) =>
    infiniteQueryOptions({
      queryKey: ['event', eventId, 'sessions'],
      queryFn: ({ pageParam }) =>
        api<Page<Session>>(
          'GET',
          `/v1/events/${eventId}/sessions?limit=30${pageParam ? `&cursor=${pageParam}` : ''}`,
        ),
      initialPageParam: '',
      getNextPageParam: (last) => last.nextCursor,
      refetchInterval: RENEW_MS,
    }),
  gallery: (eventId: string) =>
    queryOptions({
      queryKey: ['event', eventId, 'gallery'],
      queryFn: () => api<EventGallery | null>('GET', `/v1/events/${eventId}/gallery`),
    }),
  members: queryOptions({
    queryKey: ['members'],
    queryFn: () => api<Member[]>('GET', '/v1/members'),
  }),
  invitations: queryOptions({
    queryKey: ['invitations'],
    queryFn: () => api<Invitation[]>('GET', '/v1/invitations'),
  }),
  activations: queryOptions({
    queryKey: ['activations'],
    queryFn: () => api<PendingActivation[]>('GET', '/v1/admin/activations'),
  }),
};

/** Menyimpan event terbaru dari server ke semua layar yang memakainya. */
export function eventChanged(event: Event) {
  queryClient.setQueryData(queries.event(event.id).queryKey, event);
  void queryClient.invalidateQueries({ queryKey: ['events'] });
}

/** Pindah organisasi: tidak ada data organisasi lama yang boleh tersisa di layar. */
export function switchOrganization(id: string) {
  chosenOrganization.set(id);
  // Berbeda dari clear(), layar yang sedang terbuka ikut memuat ulang.
  void queryClient.resetQueries();
}
