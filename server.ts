import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createExpressApp } from './server/app.ts';
import { serverEnv } from './server/config/env.ts';
import { setShuttingDown } from './server/controllers/healthController.ts';
import { cacheService } from './server/services/cacheService.ts';
import { logger } from './server/services/logger.ts';
import { wsHub } from './server/services/wsHub.ts';

async function bootstrap(): Promise<void> {
  const app = createExpressApp();
  const server = http.createServer(app);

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
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { maxAge: '1h' }));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(serverEnv.port, '0.0.0.0', () => {
    logger.info('ms.busy server listening', {
      port: serverEnv.port,
      env: serverEnv.nodeEnv,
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
