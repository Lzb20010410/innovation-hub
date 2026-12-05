import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import App from './App';
import './styles/global.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#155bc4',
          colorInfo: '#155bc4',
          colorSuccess: '#23734d',
          colorWarning: '#936213',
          colorError: '#bb3542',
          borderRadius: 10,
          colorBgContainer: '#ffffff',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
          colorBorder: '#d0dce9',
          colorBgLayout: '#eef3f9',
          colorText: '#20242b',
          colorTextSecondary: '#526072',
        },
        components: {
          Button: {
            borderRadius: 10,
            controlHeight: 44,
            primaryShadow: 'none',
          },
          Input: {
            borderRadius: 10,
            controlHeight: 44,
          },
          Card: {
            borderRadiusLG: 18,
          },
          Select: {
            borderRadius: 10,
            controlHeight: 44,
          },
        },
      }}
    >
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ConfigProvider>
  </React.StrictMode>
);
