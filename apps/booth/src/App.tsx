import { useEffect, useRef, useState } from 'react';
import { startReporting, useBoothLink } from './booth-link/store';
import { useCamera } from './camera-ui/use-camera';
import { CheckScreen } from './screens/CheckScreen';
import { NewPinScreen, PairScreen } from './screens/PairScreen';
import { PanelScreen } from './screens/PanelScreen';
import { PinGate } from './screens/PinGate';
import { SessionScreen } from './screens/SessionScreen';
import { loadCountdown, saveCountdown } from './settings';

export function App() {
  const [hash, setHash] = useState(window.location.hash);
  const [countdown, setCountdown] = useState(loadCountdown);
  const camera = useCamera();
  const { config, hasPin } = useBoothLink();
  const [unlocked, setUnlocked] = useState(false);

  const cameraReady = useRef(false);
  useEffect(() => {
    cameraReady.current = camera.stream !== null;
  }, [camera.stream]);
  useEffect(() => startReporting(() => cameraReady.current), []);

  useEffect(() => {
    const update = () => {
      setHash(window.location.hash);
    };
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('hashchange', update);
    };
  }, []);

  const openPanel = () => {
    setUnlocked(true);
    window.location.hash = '#panel';
  };
  if (hash.startsWith('#hubungkan')) {
    return (
      <PairScreen
        initialCode={hash.split('=')[1] ?? ''}
        keepPin={unlocked}
        onPaired={() => {
          window.location.replace('#panel');
        }}
      />
    );
  }
  if ((hash === '#panel' || hash === '#cek') && config && !hasPin) {
    return <NewPinScreen onDone={openPanel} />;
  }
  if (hash === '#panel' && config) {
    return (
      <PinGate
        unlocked={unlocked}
        onUnlock={() => {
          setUnlocked(true);
        }}
      >
        <PanelScreen
          camera={camera}
          onLeave={() => {
            setUnlocked(false);
          }}
        />
      </PinGate>
    );
  }
  if (hash === '#cek') {
    // Booth yang belum terhubung bisa langsung dicek; setelah terhubung perlu PIN.
    return (
      <PinGate
        unlocked={unlocked || !config}
        onUnlock={() => {
          setUnlocked(true);
        }}
      >
        <CheckScreen
          camera={camera}
          countdown={countdown}
          onCountdown={(seconds) => {
            setCountdown(seconds);
            saveCountdown(seconds);
          }}
        />
      </PinGate>
    );
  }
  return <SessionScreen camera={camera} countdownSeconds={countdown} />;
}
