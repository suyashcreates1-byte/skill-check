import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { RequireAuth } from './components/RequireAuth';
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
              <Route
                path="/workspace"
                element={
                  <RequireAuth
                    pageLabel="Workspace"
                    description="Sign in with Google to run proof-of-work checks, answer your defense follow-up, and mint signed credentials."
                  >
                    <WorkspacePage />
                  </RequireAuth>
                }
              />
              <Route path="/receipt/:id" element={<ReceiptPage />} />
              <Route path="/verify" element={<VerifyPage />} />
              <Route
                path="/campus-match"
                element={
                  <RequireAuth
                    pageLabel="Role Match"
                    description="Sign in with Google to match verified credentials with open roles and submit zero-leak proof applications."
                  >
                    <CampusMatchPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/review"
                element={
                  <RequireAuth
                    pageLabel="Reviewer Desk"
                    description="Sign in with Google to access the human review queue, inspect private video evidence, and manage role blueprints."
                  >
                    <ReviewPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/roi"
                element={
                  <RequireAuth
                    pageLabel="ROI Calculator"
                    description="Sign in with Google to model tuition payback and skill-to-education ROI against live institution data."
                  >
                    <RoiPage />
                  </RequireAuth>
                }
              />
            </Routes>
          </Layout>
        </BrowserRouter>
      </SessionProvider>
    </ErrorBoundary>
  );
}
