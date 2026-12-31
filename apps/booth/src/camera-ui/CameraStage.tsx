import { useEffect, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';

interface Props {
  stream: MediaStream | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  /**
   * Rasio slot foto. Preview dipotong persis seperti hasil: `object-position` 50% 40% di CSS
   * sama dengan `FOCUS_Y` di paket imaging. Tanpa rasio, seluruh gambar kamera ditampilkan.
   */
  slotRatio?: number;
  mirror: boolean;
  children?: ReactNode;
}

export function CameraStage({ stream, videoRef, slotRatio, mirror, children }: Props) {
  const [cameraRatio, setCameraRatio] = useState(16 / 9);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.srcObject = stream;
  }, [stream, videoRef]);

  const readRatio = (video: HTMLVideoElement) => {
    if (video.videoHeight > 0) setCameraRatio(video.videoWidth / video.videoHeight);
  };

  return (
    <div className="stage" style={{ '--ratio': slotRatio ?? cameraRatio } as CSSProperties}>
      <video
        ref={videoRef}
        className="stage-video"
        data-mirror={mirror}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => {
          readRatio(e.currentTarget);
        }}
        onResize={(e) => {
          readRatio(e.currentTarget);
        }}
      />
      {children}
    </div>
  );
}
