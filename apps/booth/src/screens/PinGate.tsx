import { useState, type ReactNode } from 'react';
import { checkPin } from '../booth-link/store';

const MAX_WRONG = 5;
const WAIT_MS = 30_000;

interface Props {
  unlocked: boolean;
  onUnlock: () => void;
  children: ReactNode;
}

/** Layar operator di booth yang terhubung hanya terbuka dengan PIN. */
export function PinGate({ unlocked, onUnlock, children }: Props) {
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(0);
  const [waiting, setWaiting] = useState(false);
  if (unlocked) return children;

  const submit = async () => {
    if (await checkPin(pin)) {
      onUnlock();
      return;
    }
    setPin('');
    setWrong(wrong + 1);
    if ((wrong + 1) % MAX_WRONG === 0) {
      setWaiting(true);
      setTimeout(() => {
        setWaiting(false);
      }, WAIT_MS);
    }
  };

  return (
    <main className="screen curtained">
      <form
        className="operator-card"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h1>Panel operator</h1>
        <p>Masukkan PIN yang dibuat saat booth ini dihubungkan.</p>
        <label className="field">
          <span>PIN</span>
          <input
            className="big-code"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            required
            disabled={waiting}
            value={pin}
            onChange={(e) => {
              setPin(e.target.value.replace(/\D/g, '').slice(0, 6));
            }}
          />
        </label>
        <p className="bad" role="alert">
          {waiting ? 'Terlalu banyak percobaan. Tunggu 30 detik.' : wrong > 0 ? 'PIN salah.' : ''}
        </p>
        <div className="operator-actions">
          <button type="submit" className="button" disabled={waiting}>
            Buka panel
          </button>
          <a className="button quiet" href="#">
            Kembali
          </a>
        </div>
        <p>
          Lupa PIN? Buat kode baru di dashboard, lalu <a href="#hubungkan">hubungkan ulang</a>.
        </p>
      </form>
    </main>
  );
}
