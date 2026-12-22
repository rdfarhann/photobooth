import { useEffect, useState } from 'react';
import { useCamera } from './camera-ui/use-camera';
import { CheckScreen } from './screens/CheckScreen';
import { SessionScreen } from './screens/SessionScreen';
import { loadCountdown, saveCountdown } from './settings';

export function App() {
  const [hash, setHash] = useState(window.location.hash);
  const [countdown, setCountdown] = useState(loadCountdown);
  const camera = useCamera();

  useEffect(() => {
    const update = () => {
      setHash(window.location.hash);
    };
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('hashchange', update);
    };
  }, []);

  if (hash === '#cek') {
    return (
      <CheckScreen
        camera={camera}
        countdown={countdown}
        onCountdown={(seconds) => {
          setCountdown(seconds);
          saveCountdown(seconds);
        }}
      />
    );
  }
  return <SessionScreen camera={camera} countdownSeconds={countdown} />;
}
