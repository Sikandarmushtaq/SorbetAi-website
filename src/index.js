import React from 'react';
import ReactDOM from 'react-dom/client';

const root = ReactDOM.createRoot(
  document.getElementById('root')
);

const widgetOrigin = String(
  process.env.REACT_APP_WEBCHAT_WIDGET_ORIGIN || ''
).replace(/\/+$/, '');

const widgetDeployment = Boolean(
  widgetOrigin &&
  window.location.origin === widgetOrigin
);

if (widgetDeployment) {
  // Dedicated website widget deployment.

  if (window.location.pathname === '/') {
    import('./Pages/widget/WebChatWidget')
      .then(({ default: Widget }) => {
        root.render(<Widget />);
      });
  }
} else {
  // Existing Bellbee application.
  // Authentication and public chatbot unchanged.

  Promise.all([
    import('./index.css'),
    import('./App'),
    import('./reportWebVitals'),
  ]).then(
    ([
      ,
      { default: App },
      { default: reportWebVitals },
    ]) => {
      root.render(
        <React.StrictMode>
          <App />
        </React.StrictMode>
      );

      reportWebVitals();
    }
  );
}