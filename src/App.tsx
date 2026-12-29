import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { SessionProvider } from './context/SessionContext';
import { CampusMatchPage } from './pages/CampusMatchPage';
import { LandingPage } from './pages/LandingPage';
import { ReceiptPage } from './pages/ReceiptPage';
import { ReviewPage } from './pages/ReviewPage';
import { RoiPage } from './pages/RoiPage';
import { VerifyPage } from './pages/VerifyPage';
import { WorkspacePage } from './pages/WorkspacePage';

export default function App() {
  return (
    <ErrorBoundary>
      <SessionProvider>
        <BrowserRouter>
          <Layout>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/workspace" element={<WorkspacePage />} />
              <Route path="/receipt/:id" element={<ReceiptPage />} />
              <Route path="/verify" element={<VerifyPage />} />
              <Route path="/campus-match" element={<CampusMatchPage />} />
              <Route path="/review" element={<ReviewPage />} />
              <Route path="/roi" element={<RoiPage />} />
            </Routes>
          </Layout>
        </BrowserRouter>
      </SessionProvider>
    </ErrorBoundary>
  );
}
