import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PIN_PATTERN } from '../booth-link/pin';
import { pair, setPin, useBoothLink } from '../booth-link/store';

const LENGTH = 8;
const clean = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .slice(0, LENGTH);

function Card({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <main className="screen curtained">
      <form
        className="operator-card"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </main>
  );
}

interface CodeProps {
  /** Terisi bila dibuka dari tombol di dashboard. */
  initialCode: string;
  keepPin: boolean;
  onPaired: () => void;
}

export function PairScreen({ initialCode, keepPin, onPaired }: CodeProps) {
  const { config } = useBoothLink();
  const [code, setCode] = useState(() => clean(initialCode));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const started = useRef(false);

  const submit = async (value: string) => {
    if (started.current) return;
    started.current = true;
    setBusy(true);
    setProblem('');
    try {
      await pair(value, keepPin);
      onPaired();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Booth gagal dihubungkan.');
      setCode('');
    } finally {
      started.current = false;
      setBusy(false);
    }
  };
  const first = useRef(submit);
  useEffect(() => {
    const value = clean(initialCode);
    // Kode dari tautan dan kode yang selesai diketik sama-sama langsung dikirim.
    if (value.length === LENGTH) void first.current(value);
  }, [initialCode]);

  return (
    <Card onSubmit={() => void submit(code)}>
      <h1>Hubungkan booth</h1>
      <p>
        Ketik kode dari dashboard. Di sana, buka event Anda, pilih <strong>Booth</strong>, lalu klik{' '}
        <strong>Buat kode</strong>.
      </p>
      <label className="field">
        <span>Kode 8 karakter</span>
        <input
          className="big-code"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          required
          minLength={LENGTH + 1}
          placeholder="ABCD-2345"
          disabled={busy}
          value={code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code}
          onChange={(e) => {
            const next = clean(e.target.value);
            setCode(next);
            if (next.length === LENGTH) void submit(next);
          }}
        />
      </label>
      <p className="bad" role="alert">
        {problem}
      </p>
      <div className="operator-actions">
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Menghubungkan…' : 'Hubungkan'}
        </button>
        <a className="button quiet" href={config ? '#panel' : '#'}>
          Batal
        </a>
      </div>
    </Card>
  );
}

export function NewPinScreen({ onDone }: { onDone: () => void }) {
  const { config } = useBoothLink();
  const [pin, setPinText] = useState('');
  return (
    <Card onSubmit={() => void setPin(pin).then(onDone)}>
      <p className="good">
        <strong>Terhubung ke {config?.event?.name ?? 'event'}</strong>
      </p>
      <h1>Buat PIN operator</h1>
      <p>
        Tentukan sendiri 4 sampai 6 angka. PIN ini diminta setiap kali pengaturan booth dibuka,
        supaya tamu tidak bisa mengubahnya.
      </p>
      <label className="field">
        <span>PIN baru</span>
        {/* Sengaja terlihat: dibuat sekali, dan salah ketik tidak boleh lolos. */}
        <input
          className="big-code"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          required
          pattern={PIN_PATTERN}
          title="4 sampai 6 angka"
          value={pin}
          onChange={(e) => {
            setPinText(e.target.value.replace(/\D/g, '').slice(0, 6));
          }}
        />
      </label>
      <p>Kalau lupa, buat kode baru di dashboard untuk mengganti PIN.</p>
      <div className="operator-actions">
        <button type="submit" className="button" disabled={pin.length < 4}>
          Simpan PIN
        </button>
      </div>
    </Card>
  );
}
