import { DialogA11y } from './components/DialogA11y';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <><App /><DialogA11y /></>
  </React.StrictMode>
);
