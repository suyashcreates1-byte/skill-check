import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'skillcheck' });
  });

  app.post('/api/tee/evaluate', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const challengeId =
      typeof body?.challengeId === 'string' ? body.challengeId.trim() : '';
    const challengeTitle =
      typeof body?.challengeTitle === 'string' ? body.challengeTitle.trim().slice(0, 140) : '';
    const domain =
      typeof body?.domain === 'string' ? body.domain.trim().slice(0, 80) : '';
    const finalCode =
      typeof body?.finalCode === 'string' ? body.finalCode : '';
    const explanationText =
      typeof body?.explanationText === 'string' ? body.explanationText : '';
    const testSummaryRaw =
      body?.testSummary && typeof body.testSummary === 'object'
        ? (body.testSummary as Record<string, unknown>)
        : null;
    const telemetry =
      body?.telemetry && typeof body.telemetry === 'object'
        ? (body.telemetry as Record<string, unknown>)
        : null;

    if (!challengeId || challengeId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(challengeId)) {
      res.status(400).json({ error: 'Valid challengeId is required.' });
      return;
    }

    if (!finalCode || finalCode.length > 20000) {
      res.status(400).json({ error: 'finalCode must be a non-empty string up to 20,000 characters.' });
      return;
    }

    if (explanationText.length > 4000) {
      res.status(400).json({ error: 'explanationText must be 4,000 characters or fewer.' });
      return;
    }

    if (!telemetry) {
      res.status(400).json({ error: 'telemetry object is required.' });
      return;
    }

    const passed =
      typeof testSummaryRaw?.passed === 'number' && Number.isFinite(testSummaryRaw.passed)
        ? Math.max(0, Math.min(100, Math.round(testSummaryRaw.passed)))
        : 0;
    const total =
      typeof testSummaryRaw?.total === 'number' && Number.isFinite(testSummaryRaw.total)
        ? Math.max(1, Math.min(100, Math.round(testSummaryRaw.total)))
        : 3;

    const correctnessPct = Math.round((Math.min(passed, total) / total) * 100);
    const editCount = typeof telemetry.editCount === 'number' ? telemetry.editCount : 0;
    const pasteEvents = typeof telemetry.pasteEvents === 'number' ? telemetry.pasteEvents : 0;
    const processBonus = Math.max(60, Math.min(98, 78 + Math.min(editCount, 12) * 1.5 - pasteEvents * 8));
    const reasoningBonus = Math.max(55, Math.min(96, 62 + Math.min(explanationText.trim().length, 280) * 0.12));
    const estimatedScore = Math.round(
      correctnessPct * 0.55 + processBonus * 0.25 + reasoningBonus * 0.2
    );

    res.json({
      status: 'ready_for_tee_adapter',
      challengeId,
      challengeTitle,
      domain,
      receivedAt: new Date().toISOString(),
      attestationMode: 'LOCAL_CRYPTO_SANDBOX',
      testSummary: { passed: Math.min(passed, total), total },
      estimatedScore: Math.max(0, Math.min(100, estimatedScore)),
      note: 'TEE evaluation stub active. Source payload was validated and discarded without retention.',
    });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SkillCheck server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SkillCheck server:', err);
  process.exit(1);
});
