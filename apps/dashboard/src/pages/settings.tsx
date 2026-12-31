import type { Invitation, Member, Organization, Role } from '@photobooth/contracts';
import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, queries, queryClient, type CreatedInvitation } from '../lib/api';
import { authMessage, supabase } from '../lib/auth';
import { ROLE_LABELS, useMe } from '../lib/event';
import { longDate } from '../lib/time';
import { Button, Confirm, Failure, Field, Notice, toast } from '../ui';
import { CodeField } from './auth';

function OrganizationName() {
  const { current } = useMe();
  const [name, setName] = useState(current?.name ?? '');
  const save = useMutation({
    mutationFn: () => api<Organization>('PATCH', '/v1/organization', { name }),
    onSuccess: async () => {
      await queryClient.invalidateQueries(queries.me);
      toast('Nama usaha disimpan.');
    },
  });
  return (
    <section className="paper stack">
      <h2>Usaha</h2>
      <form
        className="row bottom"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Nama usaha">
          {(p) => (
            <input
              {...p}
              required
              maxLength={80}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          )}
        </Field>
        <Button type="submit" busy={save.isPending} disabled={name.trim() === current?.name}>
          Simpan nama
        </Button>
      </form>
      <Failure of={[save]} />
    </section>
  );
}

function Invite() {
  const { data: invitations } = useSuspenseQuery(queries.invitations);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Invitation['role']>('staff');
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState(false);
  const link = created && `${window.location.origin}/undangan#${created.token}`;
  const invite = useMutation({
    mutationFn: () => api<CreatedInvitation>('POST', '/v1/invitations', { email, role }),
    onSuccess: (invitation) => {
      setCreated(invitation);
      setCopied(false);
      setEmail('');
      return queryClient.invalidateQueries(queries.invitations);
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api('DELETE', `/v1/invitations/${id}`),
    onSuccess: async (_, id) => {
      if (created?.id === id) setCreated(null);
      await queryClient.invalidateQueries(queries.invitations);
    },
  });
  return (
    <>
      <h3>Undang anggota</h3>
      <form
        className="row bottom"
        onSubmit={(e) => {
          e.preventDefault();
          invite.mutate();
        }}
      >
        <Field label="Email">
          {(p) => (
            <input
              {...p}
              type="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
              }}
            />
          )}
        </Field>
        <Field label="Peran">
          {(p) => (
            <select
              {...p}
              value={role}
              onChange={(e) => {
                setRole(e.target.value as Invitation['role']);
              }}
            >
              <option value="staff">Staf: melihat event, menghubungkan booth</option>
              <option value="admin">Admin: mengelola semua event</option>
            </select>
          )}
        </Field>
        <Button type="submit" busy={invite.isPending}>
          Buat undangan
        </Button>
      </form>
      <Failure of={[invite, cancel]} />
      {link && (
        <Notice tone="good">
          <p>
            Kirim tautan ini ke {created.email}. Hanya tampil sekali dan berlaku sampai{' '}
            {longDate(created.expiresAt)}.
          </p>
          <div className="row">
            <input
              readOnly
              aria-label="Tautan undangan"
              value={link}
              onFocus={(e) => {
                e.target.select();
              }}
            />
            <Button
              look="dark"
              onClick={() => {
                void navigator.clipboard.writeText(link).then(() => {
                  setCopied(true);
                });
              }}
            >
              {copied ? 'Tersalin' : 'Salin tautan'}
            </Button>
          </div>
        </Notice>
      )}
      {invitations.length > 0 && (
        <>
          <h3>Menunggu diterima</h3>
          <ul className="people">
            {invitations.map((i) => (
              <li key={i.id}>
                <span>{i.email}</span>
                <span>{ROLE_LABELS[i.role]}</span>
                <button
                  type="button"
                  className="link"
                  aria-label={`Batalkan undangan ${i.email}`}
                  onClick={() => {
                    cancel.mutate(i.id);
                  }}
                >
                  Batalkan
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Members() {
  const { user, isOwner } = useMe();
  const { data: members } = useSuspenseQuery(queries.members);
  const [removing, setRemoving] = useState<Member | null>(null);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(queries.members),
      queryClient.invalidateQueries(queries.me),
    ]);
  const change = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      api('PATCH', `/v1/members/${userId}`, { role }),
    onSuccess: () => {
      toast('Peran diubah.');
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (member: Member) => api('DELETE', `/v1/members/${member.userId}`),
    onSuccess: async () => {
      await refresh();
      setRemoving(null);
      toast('Anggota dikeluarkan.');
    },
  });
  const owners = members.filter((m) => m.role === 'owner').length;
  /** Pemilik terakhir tidak bisa diturunkan atau dikeluarkan, jadi pilihannya tidak ditampilkan. */
  const editable = (m: Member) => isOwner && !(m.role === 'owner' && owners === 1);
  return (
    <section className="paper stack">
      <h2>Anggota tim</h2>
      <ul className="people">
        {members.map((m) => (
          <li key={m.userId}>
            <span>
              {m.email}
              {m.userId === user.id && ' (Anda)'}
            </span>
            {editable(m) ? (
              <select
                aria-label={`Peran ${m.email}`}
                value={m.role}
                disabled={change.isPending}
                onChange={(e) => {
                  change.mutate({ userId: m.userId, role: e.target.value as Role });
                }}
              >
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            ) : (
              <span>{ROLE_LABELS[m.role]}</span>
            )}
            {editable(m) && (
              <button
                type="button"
                className="link"
                aria-label={`Keluarkan ${m.email}`}
                onClick={() => {
                  setRemoving(m);
                }}
              >
                Keluarkan
              </button>
            )}
          </li>
        ))}
      </ul>
      <Failure of={[change]} />
      {isOwner && <Invite />}
      {removing && (
        <Confirm
          title={`Keluarkan ${removing.email}?`}
          action="Keluarkan"
          busy={remove.isPending}
          error={remove.error}
          onConfirm={() => {
            remove.mutate(removing);
          }}
          onClose={() => {
            remove.reset();
            setRemoving(null);
          }}
        >
          Aksesnya langsung hilang. Event yang sudah dibuatnya tetap ada.
        </Confirm>
      )}
    </section>
  );
}

const factorsKey = ['factors'];

function Security() {
  const [code, setCode] = useState('');
  const factors = useQuery({
    queryKey: factorsKey,
    queryFn: async () => {
      const result = await supabase?.auth.mfa.listFactors();
      if (result?.error) throw new Error(authMessage(result.error));
      return result?.data ?? null;
    },
    enabled: supabase !== null,
  });
  const active = factors.data?.totp[0];
  const enroll = useMutation({
    mutationFn: async () => {
      if (!supabase) return null;
      // Pemasangan yang ditinggalkan di tengah jalan akan menghalangi yang baru.
      for (const old of factors.data?.all.filter((f) => f.status === 'unverified') ?? []) {
        await supabase.auth.mfa.unenroll({ factorId: old.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'sawostudio',
      });
      if (error) throw new Error(authMessage(error));
      return data;
    },
  });
  const verify = useMutation({
    mutationFn: async () => {
      if (!supabase || !enroll.data) return;
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: enroll.data.id,
        code,
      });
      if (error) throw new Error(authMessage(error));
    },
    onSuccess: async () => {
      enroll.reset();
      setCode('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: factorsKey }),
        queryClient.invalidateQueries(queries.me),
      ]);
    },
  });
  const [turningOff, setTurningOff] = useState(false);
  const turnOff = useMutation({
    mutationFn: async () => {
      if (!supabase || !active) return;
      const { error } = await supabase.auth.mfa.unenroll({ factorId: active.id });
      if (error) throw new Error(authMessage(error));
      await supabase.auth.refreshSession();
    },
    onSuccess: async () => {
      setTurningOff(false);
      await queryClient.invalidateQueries({ queryKey: factorsKey });
    },
  });

  return (
    <section className="paper stack">
      <h2>Verifikasi dua langkah</h2>
      <p>
        Selain kata sandi, Anda memasukkan kode dari ponsel setiap kali masuk. Akun tetap aman walau
        kata sandinya bocor.
      </p>
      {!supabase ? (
        <Notice>Akun uji tidak memakai verifikasi dua langkah.</Notice>
      ) : active ? (
        <>
          <Notice tone="good">Verifikasi dua langkah aktif.</Notice>
          <div>
            <Button
              look="quiet"
              onClick={() => {
                setTurningOff(true);
              }}
            >
              Matikan
            </Button>
          </div>
        </>
      ) : enroll.data ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            verify.mutate();
          }}
        >
          <p>
            Pindai gambar ini dengan Google Authenticator atau aplikasi sejenis, lalu ketik kode
            yang muncul.
          </p>
          <img className="qr" src={enroll.data.totp.qr_code} alt="Kode QR untuk autentikator" />
          <p>
            Tidak bisa memindai? Ketik kunci ini: <code>{enroll.data.totp.secret}</code>
          </p>
          <CodeField value={code} onChange={setCode} />
          <Failure of={[verify]} />
          <div className="row">
            <Button type="submit" busy={verify.isPending}>
              Aktifkan
            </Button>
            <Button
              look="quiet"
              onClick={() => {
                enroll.reset();
              }}
            >
              Batal
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button
            busy={enroll.isPending || factors.isPending}
            onClick={() => {
              enroll.mutate();
            }}
          >
            Pasang verifikasi
          </Button>
        </div>
      )}
      <Failure of={[factors, enroll]} />
      {turningOff && (
        <Confirm
          title="Matikan verifikasi dua langkah?"
          action="Matikan"
          busy={turnOff.isPending}
          error={turnOff.error}
          onConfirm={() => {
            turnOff.mutate();
          }}
          onClose={() => {
            turnOff.reset();
            setTurningOff(false);
          }}
        >
          Akun Anda hanya akan dilindungi kata sandi.
        </Confirm>
      )}
    </section>
  );
}

export function TeamPage() {
  const { canManage } = useMe();
  return (
    <>
      <h1>Tim</h1>
      {canManage ? <Members /> : <Notice>Daftar anggota hanya untuk pemilik dan admin.</Notice>}
    </>
  );
}

export function SettingsPage() {
  const { current, isOwner } = useMe();
  return (
    <>
      <h1>Pengaturan</h1>
      {isOwner && <OrganizationName key={current?.id} />}
      <Security />
    </>
  );
}
