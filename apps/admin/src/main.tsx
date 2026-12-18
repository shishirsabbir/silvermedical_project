import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@silver-medical/ui/tokens.css';
import '@silver-medical/ui/controls.css';
import './theme.css';
import 'tilework-ui/styles.css';
import { TileworkProvider } from 'tilework-ui';
import { App } from './App';
import { StaffWorkspace } from './live/StaffWorkspace';

const preview = import.meta.env.MODE === 'theme' || location.protocol === 'file:' || new URLSearchParams(location.search).get('preview') === 'theme';
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {preview ? <App /> : (
      <TileworkProvider className="staff-app" defaultAccent="teal">
        <StaffWorkspace />
      </TileworkProvider>
    )}
  </StrictMode>,
);
