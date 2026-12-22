import { coverCrop } from '@photobooth/imaging';
import { useEffect, useState, type ReactNode, type RefObject } from 'react';

interface Props {
  stream: MediaStream | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Ukuran slot foto. Area di luar potongan digelapkan supaya tamu tahu batasnya. */
  slot?: { w: number; h: number };
  children?: ReactNode;
}

const percent = (n: number) => `${n * 100}%`;

export function CameraStage({ stream, videoRef, slot, children }: Props) {
  const [size, setSize] = useState({ width: 16, height: 9 });

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.srcObject = stream;
  }, [stream, videoRef]);

  const readSize = (video: HTMLVideoElement) => {
    if (video.videoWidth > 0) setSize({ width: video.videoWidth, height: video.videoHeight });
  };
  const crop = slot && coverCrop(size, slot);

  return (
    <div className="stage" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      <video
        ref={videoRef}
        className="stage-video"
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => {
          readSize(e.currentTarget);
        }}
        onResize={(e) => {
          readSize(e.currentTarget);
        }}
      />
      {crop && stream && (
        <div
          className="stage-crop"
          style={{
            left: percent(crop.x / size.width),
            top: percent(crop.y / size.height),
            width: percent(crop.w / size.width),
            height: percent(crop.h / size.height),
          }}
        />
      )}
      {children}
    </div>
  );
}
