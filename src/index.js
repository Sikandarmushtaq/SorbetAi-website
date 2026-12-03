import React from 'react';
import ReactDOM from 'react-dom/client';

const root = ReactDOM.createRoot(
  document.getElementById('root')
);

const widgetOrigin = String(
  process.env.REACT_APP_WEBCHAT_WIDGET_ORIGIN || ''
).trim().replace(/\/+$/, '');

const params = new URLSearchParams(
  window.location.search
);

const isWidgetRequest =
  window.location.origin === widgetOrigin &&
  window.location.pathname === '/' &&
  params.has('key');

if (isWidgetRequest) {
  // Render only the embeddable chatbot.

  import('./Pages/widget/WebChatWidget')
    .then(({ default: WebChatWidget }) => {
      root.render(<WebChatWidget />);
    });

} else {
  // Render the complete existing Bellbee website.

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