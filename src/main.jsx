import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import {LanguageProvider} from './i18n.jsx';
import './style.css';
import './workshop.css';
import './makerCad.css';
import './theme.css';

createRoot(document.getElementById('root')).render(<LanguageProvider><App /></LanguageProvider>);
