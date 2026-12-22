import { useEffect, useRef } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { useT } from '@/i18n/use-t';
import { Footer } from './Footer';
import { Header } from './Header';

/** Estructura común: enlace para saltar, encabezado, contenido y pie. */
export function RootLayout() {
  const t = useT();
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  const firstRender = useRef(true);

  // Al cambiar de página, llevamos el foco al contenido para que teclado y lectores de pantalla
  // empiecen desde arriba (patrón recomendado en aplicaciones de una sola página).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!location.hash) main.current?.focus({ preventScroll: true });
  }, [location.pathname, location.hash]);

  return (
    <>
      <a className="skip-link" href="#main">
        {t('common.skipToContent')}
      </a>
      <Header />
      <main id="main" ref={main} tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
      {/* Toda carga completa tiene la clave 'default': sin distinguir la dirección, al abrir otra página en la misma
          pestaña se restauraba el desplazamiento de la anterior. */}
      <ScrollRestoration getKey={({ key, pathname }) => (key === 'default' ? pathname : key)} />
    </>
  );
}
