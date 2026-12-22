import type { Organization } from '@photobooth/contracts';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, switchOrganization } from '../lib/api';
import { signOut } from '../lib/auth';
import { Button, Failure, Field } from '../ui';
import { AuthFrame } from './auth';

/** Layar pertama akun baru. */
export function CreateOrganizationPage({ email }: { email: string }) {
  const [name, setName] = useState('');
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: () => api<Organization>('POST', '/v1/organizations', { name }),
    onSuccess: async (organization) => {
      await navigate({ to: '/events' });
      switchOrganization(organization.id);
    },
  });
  return (
    <AuthFrame title="Beri nama usaha Anda">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Nama usaha" hint="Tampil di dashboard dan undangan tim. Bisa diganti nanti.">
          {(p) => (
            <input
              {...p}
              required
              maxLength={80}
              autoComplete="organization"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          )}
        </Field>
        <Failure of={[create]} />
        <Button type="submit" busy={create.isPending}>
          Buat usaha
        </Button>
      </form>
      <p>
        Mau bergabung dengan tim yang sudah ada? Buka tautan undangan dari pemiliknya dengan akun{' '}
        {email}.
      </p>
      <p>
        <button type="button" className="link" onClick={() => void signOut()}>
          Keluar
        </button>
      </p>
    </AuthFrame>
  );
}

export function InvitationPage() {
  const token = window.location.hash.slice(1);
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: () => api<Organization>('POST', '/v1/invitations/accept', { token }),
    onSuccess: async (organization) => {
      await navigate({ to: '/events' });
      switchOrganization(organization.id);
    },
  });
  return (
    <AuthFrame title="Undangan tim">
      <p>Anda diundang untuk mengelola event photobooth bersama tim di sawostudio.</p>
      <Failure of={[accept]} />
      <div className="row">
        <Button
          busy={accept.isPending}
          onClick={() => {
            accept.mutate();
          }}
        >
          Terima undangan
        </Button>
        <Button look="quiet" onClick={() => void signOut()}>
          Pakai akun lain
        </Button>
      </div>
    </AuthFrame>
  );
}
