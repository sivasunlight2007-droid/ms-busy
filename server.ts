import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createExpressApp } from './server/app.ts';
import { serverEnv, validateServerEnv } from './server/config/env.ts';
import { setShuttingDown } from './server/controllers/healthController.ts';
import { errorHandler } from './server/middleware/errorHandler.ts';
import { cacheService } from './server/services/cacheService.ts';
import { logger } from './server/services/logger.ts';
import { wsHub } from './server/services/wsHub.ts';

async function bootstrap(): Promise<void> {
  const envCheck = validateServerEnv();
  for (const warning of envCheck.warnings) {
    logger.warn('Server environment warning', { warning });
  }
  if (envCheck.errors.length > 0) {
    throw new Error(`Invalid server configuration:\n- ${envCheck.errors.join('\n- ')}`);
  }

  const app = createExpressApp({ attachErrorHandler: false });
  const server = http.createServer(app);
  // Align Node HTTP keep-alive above standard reverse-proxy idle timeouts (Render / Cloud LB)
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  // Attach authenticated real-time WebSocket hub on /ws
  wsHub.attach(server);

  if (!serverEnv.isProduction) {
    // Dynamic import keeps vite out of production runtime dependency path
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      throw new Error(
        `Frontend production build missing at ${indexHtmlPath}. Run "npm run build" before starting in production.`
      );
    }

    const assetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      app.use('/assets', express.static(assetsDir, { maxAge: '1y', immutable: true }));
    }
    app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/ws') {
        next();
        return;
      }
      if (req.path.startsWith('/assets/') || req.path.startsWith('/src/assets/')) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(errorHandler);

  server.listen(serverEnv.port, '0.0.0.0', () => {
    logger.info('ms.busy server listening', {
      port: serverEnv.port,
      host: '0.0.0.0',
      env: serverEnv.nodeEnv,
      firebaseProjectId: serverEnv.firebaseProjectId,
    });
  });

  const gracefulShutdown = async (signal: string) => {
    logger.info('Shutdown signal received', { signal });
    setShuttingDown(true);

    const forceTimer = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    try {
      await wsHub.close();
      await cacheService.close();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      logger.info('ms.busy server shut down cleanly');
      process.exit(0);
    } catch (err) {
      logger.error('Error during graceful shutdown', { err });
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.error('Fatal server startup error', { err });
  process.exit(1);
});
