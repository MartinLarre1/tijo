import { useResolvedTheme } from '@/ui/state/preferences';

// El SVG del wordmark mide 4841 x 2540 (relación fija). Se usa como <img> para no meter SVG en el JS.
const RATIO = 4841 / 2540;

/** Wordmark de Tijo. Sobre fondo oscuro, el degradado dorado; sobre claro, la versión para claro. */
export function Logo({ height = 40 }: { height?: number }) {
  const theme = useResolvedTheme();
  const src = theme === 'dark' ? '/brand/tijo-logo-dark.svg' : '/brand/tijo-logo-light.svg';
  // alt vacío: el enlace que lo contiene ya tiene su propio nombre accesible ("Tijo, ir al inicio").
  return <img src={src} alt="" width={Math.round(height * RATIO)} height={height} />;
}
