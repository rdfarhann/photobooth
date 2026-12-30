import { useEffect, useState } from 'react';
import { useBoothLink } from '../booth-link/store';
import { store, useStorage } from '../session-store/booth-store';
import type { SessionRecord } from '../session-store/store';

/** Null dalam mode coba, atau selama alamat galerinya belum diketahui. */
export function useGuestLink({ eventId, qrToken }: SessionRecord): string | null {
  const { config } = useBoothLink();
  return eventId && config?.galleryUrl ? `${config.galleryUrl}/g/${qrToken}` : null;
}

export type Delivery = 'sending' | 'sent' | 'waiting' | 'notSent';

export function useDelivery(id: string): Delivery {
  const { revision, stalled } = useStorage();
  const [session, setSession] = useState<SessionRecord>();
  useEffect(() => {
    let active = true;
    void store.session(id).then((found) => {
      if (active) setSession(found);
    });
    return () => {
      active = false;
    };
  }, [id, revision]);
  if (session?.ready) return 'sent';
  if (session?.sync === 'refused') return 'notSent';
  return stalled ? 'waiting' : 'sending';
}
