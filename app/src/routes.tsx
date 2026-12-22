import { createBrowserRouter } from 'react-router';
import { RootLayout } from '@/ui/components/RootLayout';
import { PageLoading } from '@/ui/components/PageLoading';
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
        // Al entrar directo a una página, mientras baja su código (después se queda la anterior a la vista).
        hydrateFallbackElement: <PageLoading />,
        children: [
          { index: true, element: <Landing /> },
          { path: 'planes', lazy: () => import('@/ui/pages/Plans') },
          { path: 'ayuda', lazy: () => import('@/ui/pages/Help') },
          { path: 'ayuda/diagnostico', lazy: () => import('@/ui/pages/Diagnostics') },
          {
            path: 'app',
            lazy: () => import('@/ui/components/AppLayout'),
            children: [
              { index: true, lazy: () => import('@/ui/pages/Projects') },
              { path: 'nuevo', lazy: () => import('@/ui/pages/NewProject') },
              { path: 'ajustes', lazy: () => import('@/ui/pages/Settings') },
              // La pantalla de ideas. El análisis de una transcripción importada corre dentro de ella; la
              // transcripción de un video o un audio (audio, Whisper, ideas) tiene su propia pantalla.
              { path: 'p/:id', lazy: () => import('@/ui/pages/ProjectView') },
              { path: 'p/:id/procesando', lazy: () => import('@/ui/pages/Processing') },
              { path: 'p/:id/idea/:ideaId', lazy: () => import('@/ui/pages/ClipEditor') },
              { path: 'p/:id/exportar', lazy: () => import('@/ui/pages/Export') },
              { path: '*', lazy: () => import('@/ui/pages/NotFound') },
            ],
          },
          { path: '*', lazy: () => import('@/ui/pages/NotFound') },
        ],
      },
    ],
  },
]);
