import { useEffect, useState } from 'react';
import { useCamera } from './camera-ui/use-camera';
import { CheckScreen } from './screens/CheckScreen';
import { SessionScreen } from './screens/SessionScreen';

const CHECK = '#cek';

export function App() {
  const [hash, setHash] = useState(window.location.hash);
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

  const checking = hash === CHECK;
  return (
    <div className="app">
      <header>
        <span className="brand">Photobooth</span>
        <nav>
          <a href="#" aria-current={checking ? undefined : 'page'}>
            Foto
          </a>
          <a href={CHECK} aria-current={checking ? 'page' : undefined}>
            Cek perangkat
          </a>
        </nav>
      </header>
      {checking ? <CheckScreen camera={camera} /> : <SessionScreen camera={camera} />}
    </div>
  );
}
