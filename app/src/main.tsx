// Los estilos globales van PRIMERO: así los CSS Modules de cada componente (que se cargan al importar
// las rutas) quedan después en la cascada y pueden ajustar los estilos globales.
import './styles/tokens.css';
import './styles/fonts.css';
import './styles/base.css';
import './styles/components.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { initPreferences } from '@/ui/state/preferences';
import { router } from './routes';

initPreferences();

const container = document.getElementById('root');
if (!container) throw new Error('No se encontró el elemento #root en index.html');

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
