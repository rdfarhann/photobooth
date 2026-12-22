import {
  CameraError,
  listCameras,
  openCamera,
  stopCamera,
  toCameraError,
  type CameraDevice,
} from '@photobooth/camera';
import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'booth.camera';

function savedCamera(): string | undefined {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveCamera(id: string) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Pilihan kamera hanya kenyamanan; booth tetap jalan tanpanya.
  }
}

export interface CameraState {
  stream: MediaStream | null;
  devices: CameraDevice[];
  activeId: string | undefined;
  error: CameraError | null;
  select: (id: string) => void;
  retry: () => void;
}

export function useCamera(): CameraState {
  const [request, setRequest] = useState(() => ({ id: savedCamera(), attempt: 0 }));
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [error, setError] = useState<CameraError | null>(null);

  useEffect(() => {
    let active = true;
    let opened: MediaStream | null = null;
    const open = async () => {
      try {
        const next = await openCamera(request.id);
        if (!active) {
          stopCamera(next);
          return;
        }
        opened = next;
        next.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (!active) return;
          setStream(null);
          setError(new CameraError('disconnected'));
        });
        setStream(next);
        setError(null);
        const found = await listCameras();
        if (active) setDevices(found);
      } catch (e) {
        if (active) setError(toCameraError(e));
      }
    };
    void open();
    return () => {
      active = false;
      stopCamera(opened);
      setStream(null);
    };
  }, [request]);

  useEffect(() => {
    // Tidak ada di halaman non-HTTPS.
    const media = navigator.mediaDevices as MediaDevices | undefined;
    const refresh = () => {
      void listCameras().then(setDevices);
    };
    media?.addEventListener('devicechange', refresh);
    return () => media?.removeEventListener('devicechange', refresh);
  }, []);

  const select = useCallback((id: string) => {
    saveCamera(id);
    setRequest((r) => ({ id, attempt: r.attempt + 1 }));
  }, []);
  const retry = useCallback(() => {
    setRequest((r) => ({ ...r, attempt: r.attempt + 1 }));
  }, []);

  return {
    stream,
    devices,
    activeId: stream?.getVideoTracks()[0]?.getSettings().deviceId,
    error,
    select,
    retry,
  };
}
