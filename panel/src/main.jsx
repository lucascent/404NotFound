import { StrictMode, useLayoutEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { SceneProvider } from './scene/SceneProvider.jsx';
import { getLanguage, subscribeLanguage } from './i18n/language.js';
import App from './App.jsx';
import { FeedbackProvider } from './ui/Feedback.jsx';
import { installDetailsMotion } from './ui/detailsMotion.js';
import './styles/tokens.css';
import './styles/base.css';
import './styles/material.css';
import './styles/controls.css';
import './styles/login.css';
import './styles/shell.css';
import './styles/ui.css';
import './styles/management.css';
import './styles/arrival.css';
import './styles/search.css';

function Panel() {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage);
  useLayoutEffect(() => { document.documentElement.lang = language; }, [language]);
  return <SceneProvider><FeedbackProvider><App /></FeedbackProvider></SceneProvider>;
}

// Every <details> opens and closes with motion instead of jumping (ui/detailsMotion.js).
installDetailsMotion();

createRoot(document.getElementById('root')).render(<StrictMode><Panel /></StrictMode>);
