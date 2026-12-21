import { useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ConfigProvider, theme as antdTheme } from 'antd';
import AppLayout from './components/layout/AppLayout';
import HomePage from './pages/HomePage';
import StudioPage from './pages/StudioPage';
import { useResourceStore } from './store/resourceStore';
import { useThemeStore } from './store/themeStore';
import themes from './theme';

function App() {
  const loadResources = useResourceStore((s) => s.loadResources);
  const mode = useThemeStore((s) => s.mode);
  const currentTheme = themes[mode];

  useEffect(() => {
    loadResources();
  }, [loadResources]);

  // Apply data-theme attribute on <html> for CSS variable switching
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode);
  }, [mode]);

  return (
    <ConfigProvider
      theme={{
        algorithm: mode === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: currentTheme.antd.colorPrimary,
          borderRadius: currentTheme.antd.borderRadius,
        },
      }}
    >
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/studio" element={<StudioPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ConfigProvider>
  );
}

export default App;
