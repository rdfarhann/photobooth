import { ApiError } from '@photobooth/api-client';
import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';

export function Button({
  look = 'main',
  busy = false,
  className = '',
  children,
  ...rest
}: ComponentPropsWithRef<'button'> & {
  look?: 'main' | 'dark' | 'quiet' | 'danger';
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={`button ${look} ${className}`}
      disabled={rest.disabled ?? busy}
      aria-busy={busy}
    >
      {children}
    </button>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  children: (props: { id: string; 'aria-describedby'?: string }) => ReactNode;
}

export function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}) })}
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'good' | 'bad';
  children: ReactNode;
}) {
  return (
    <div className={`notice ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Terjadi kesalahan. Coba lagi.';
}

/** Pesan gagal dari satu tindakan. Tidak menampilkan apa pun selama tidak ada kesalahan. */
export function Failure({ of }: { of: { error: unknown }[] }) {
  const error = of.find((m) => m.error)?.error;
  if (!error) return null;
  const id = error instanceof ApiError && error.status >= 500 ? error.requestId : undefined;
  return (
    <Notice tone="bad">
      {messageOf(error)}
      {id && <small> Kode laporan: {id}</small>}
    </Notice>
  );
}

/** Konfirmasi tindakan yang tidak bisa dibatalkan. Fokus dan tombol Esc ditangani browser. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}

export function Confirm({
  title,
  action,
  busy,
  error,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  action: string;
  busy: boolean;
  error: unknown;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{children}</p>
      <Failure of={[{ error }]} />
      <div className="row end">
        <Button look="quiet" onClick={onClose}>
          Batal
        </Button>
        <Button look="danger" busy={busy} onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </Dialog>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

const TOAST_MS = 5_000;
let toastText = '';
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const toastListeners = new Set<() => void>();
const showToast = (text: string) => {
  toastText = text;
  toastListeners.forEach((notify) => {
    notify();
  });
};

/** Memberi tahu bahwa tindakan berhasil, termasuk setelah berpindah halaman. */
export function toast(text: string) {
  clearTimeout(toastTimer);
  showToast(text);
  toastTimer = setTimeout(() => {
    showToast('');
  }, TOAST_MS);
}

export function Toast() {
  const text = useSyncExternalStore(
    (notify) => {
      toastListeners.add(notify);
      return () => toastListeners.delete(notify);
    },
    () => toastText,
  );
  return (
    <div className="toast" role="status">
      {text && <p key={text}>{text}</p>}
    </div>
  );
}
