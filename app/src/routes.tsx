import { createBrowserRouter } from 'react-router';
import { RootLayout } from '@/ui/components/RootLayout';
import { ErrorPage } from '@/ui/pages/ErrorPage';
import { Landing } from '@/ui/pages/Landing';

// La landing va en el paquete principal (primera pantalla). Todo lo demás se carga bajo demanda,
// para que la landing pese lo menos posible. Cada página lazy exporta un componente llamado `Component`.
export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      {
        // Los errores de una página se muestran dentro del layout (se conservan encabezado y pie).
        errorElement: <ErrorPage />,
        children: [
          { index: true, element: <Landing /> },
          { path: 'planes', lazy: () => import('@/ui/pages/Plans') },
          { path: 'ayuda', lazy: () => import('@/ui/pages/Help') },
          { path: 'ayuda/diagnostico', lazy: () => import('@/ui/pages/Diagnostics') },
          // TODO(fase 2): proyectos, nuevo proyecto y ajustes reemplazan esta pantalla provisional.
          { path: 'app/*', lazy: () => import('@/ui/pages/AppPlaceholder') },
          { path: '*', lazy: () => import('@/ui/pages/NotFound') },
        ],
      },
    ],
  },
]);
