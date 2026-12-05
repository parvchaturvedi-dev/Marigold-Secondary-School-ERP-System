import React from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import App from './App.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: '#4768e8',
          colorSuccess: '#149777',
          colorWarning: '#e7a743',
          colorError: '#df6671',
          colorText: '#1e2b48',
          colorTextSecondary: '#78839b',
          colorBorder: '#e9edf4',
          borderRadius: 12,
          fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
          controlHeight: 42,
        },
        components: {
          Button: { fontWeight: 650 },
          Table: {
            headerBg: '#f8f9fc',
            headerColor: '#7c879d',
            rowHoverBg: '#f8faff',
          },
        },
      }}
    >
      <App />
    </ConfigProvider>
  </React.StrictMode>
);
