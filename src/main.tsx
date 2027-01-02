import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';
import { AuthGate } from './components/AuthGate';
import './ui-system.css';
import './business-design.css';
import './sales-priority.css';
import './sales-document.css';
import './farmi-list.css';
import './mobile-dialog.css';
import './farmi-dropdown.css';
import './farmi-calendar.css';
import './farmi-ux.css';
import './farmi-operations-ux.css';
import './farmi-design-system.css';
import './farmi-palettes.css';
import './farmi-accessibility.css';
import './farmi-returns-window.css';
import './farmi-modular-style.css';
import './farmi-sales-history.css';
import './farmi-issued-document.css';
import './farmi-legibility.css';
import './farmi-paper-preview.css';
import './farmi-module-tones.css';
import './farmi-visual-remediation.css';
import {installFarmiCalendar} from './services/farmiCalendar';
import {installFarmiDropdown} from './services/farmiDropdown';
import {installMobileDialogViewport} from './services/mobileDialogViewport';
import {installGlobalSpellcheck} from './services/spanishAccents';

import {installDialogDragging} from './services/dialogDragging';

installGlobalSpellcheck();
installDialogDragging();
installFarmiDropdown();
installFarmiCalendar();
installMobileDialogViewport();

type BoundaryState = { error: string | null };

class AppErrorBoundary extends React.Component<React.PropsWithChildren, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error.message : 'Error inesperado al iniciar el sistema.' };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('DIFARMÁS ERP no pudo renderizar la aplicación:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f4f7f7', color: '#17252a', fontFamily: 'system-ui, sans-serif' }}>
          <section style={{ maxWidth: 640, width: '100%', background: '#fff', border: '1px solid #e2ebe9', borderRadius: 16, padding: 24 }}>
            <h1 style={{ marginTop: 0 }}>DIFARMÁS ERP no pudo iniciar</h1>
            <p>La página sí se cargó, pero ocurrió un error al abrir el sistema. No se han eliminado tus datos.</p>
            <p style={{ overflowWrap: 'anywhere', padding: 12, background: '#f8eeee', borderRadius: 8 }}><strong>Detalle:</strong> {this.state.error}</p>
            <button onClick={() => window.location.reload()} style={{ border: 0, borderRadius: 8, padding: '11px 16px', background: '#167b61', color: '#fff', cursor: 'pointer' }}>Volver a cargar</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <AppErrorBoundary>
        <AuthGate>
          {(user, signOut) => <App userId={user.id} userEmail={user.email ?? ''} userMetadata={user.user_metadata ?? {}} userAppMetadata={user.app_metadata ?? {}} signOut={signOut} />}
        </AuthGate>
      </AppErrorBoundary>
    </React.StrictMode>
  );
}
