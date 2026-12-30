import { useEffect } from 'react';
import { initSmooth, ScrollTrigger, scrollToHash } from './lib/smooth';
import Rail from './components/Rail';
import Header from './components/Header';
import Hero from './components/Hero';
import Manifesto from './components/Manifesto';
import Mosaic from './components/Mosaic';
import Schedule from './components/Schedule';
import Voices from './components/Voices';
import Club from './components/Club';
import Log from './components/Log';
import Contact from './components/Contact';
import Seam from './components/Seam';

export default function App() {
  useEffect(() => {
    const stop = initSmooth();
    // フォントが入ると行の幅が変わるので、測り直してから #schedule などの位置へ移る。
    document.fonts?.ready.then(() => {
      ScrollTrigger.refresh();
      if (location.hash.length > 1) scrollToHash(location.hash);
    });
    return stop;
  }, []);

  return (
    <>
      <Rail />
      <Header home />
      <main className="page">
        <Hero />
        <Manifesto />
        <Mosaic />
        <Schedule />
        <Seam color="#061c42" seed={3} />
        <Voices />
        <Seam color="#eaf2fb" seed={11} />
        <Club />
        <Log />
        <Contact />
      </main>
    </>
  );
}
