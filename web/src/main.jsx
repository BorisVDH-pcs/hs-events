import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import NewVersion from './components/NewVersion.jsx';
import NoConnection from './components/NoConnection.jsx';
import { watchErrors } from './lib/reportError.js';
import './styles.css';
import './admin.css';
import './player.css';
import './seasons.css';
import './lib/season.js';

watchErrors();

// Outside StrictMode, not inside it. StrictMode double-invokes render in
// development and re-throws what a boundary caught so it reaches the console;
// with the boundary inside, that machinery sits under the thing it is meant to
// protect. Outermost is also simply where a last resort belongs.
createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <StrictMode>
      <App />
    </StrictMode>
  </ErrorBoundary>
);

// A tree of its own: a page that broke is the one a newer version may mend.
createRoot(document.getElementById('new-version')).render(<><NewVersion /><NoConnection /></>);
