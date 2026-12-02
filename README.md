# ms.busy

Real-time messaging, media sharing, and voice/video calling application built with React, TypeScript, Tailwind CSS, Node.js/Express, WebSockets, Firebase, and LiveKit.

## Windows Laptop Setup

1. **Prerequisites**:
   - Install **Node.js 22 LTS** (`winget install OpenJS.NodeJS.LTS`).
   - Install **Git for Windows** and optionally **Docker Desktop** (for Redis & Nginx Compose stack).
   - Install **Firebase CLI** (`npm install -g firebase-tools`) if running local Firebase Emulators.

2. **Install & Configure**:
   ```powershell
   copy .env.example .env
   npm install
   ```

3. **Run Locally**:
   ```powershell
   npm run dev
   ```
   Open `http://localhost:3000`.

4. **Optional Firebase Emulators**:
   ```powershell
   firebase emulators:start --only auth,firestore,storage
   ```
   Set `VITE_FIREBASE_USE_EMULATORS="true"` in `.env`.

## Docker Compose (Nginx + Redis + Backend + Frontend)

```powershell
docker compose up --build
```
Access the proxied application on `http://127.0.0.1:8080`. Development Redis and backend containers remain isolated on the internal bridge network and are not exposed publicly.

## Local vs Google Cloud Networking

- **Local Development**: Nginx listens on `127.0.0.1:8080`, proxies `/api/` and `/ws` (WebSocket upgrade) to `backend:3000`, and serves the static SPA bundle.
- **Google Cloud Production**: Cloud Load Balancing + GCE HTTPS Ingress (`infra/k8s/frontend-and-ingress.yaml`) routes `/api` and `/ws` to `msbusy-backend` ClusterIP service and `/` to `msbusy-frontend`, fronted by Cloud API Gateway (`infra/api-gateway/openapi.yaml`) for Firebase JWT verification and quotas.

## Backup, Disaster Recovery & Rollback

- **Firestore Backups**: Enable daily scheduled Cloud Firestore exports (`gcloud firestore export gs://<backup-bucket>`) with 30-day retention and point-in-time recovery (PITR).
- **Deployment Rollback**:
  ```bash
  kubectl rollout undo deployment/msbusy-backend -n msbusy
  kubectl rollout undo deployment/msbusy-frontend -n msbusy
  ```

## Verification Commands

```bash
npm run lint        # TypeScript strict check
npm run lint:rules  # Firebase security rules ESLint audit
npm test            # Vitest unit, security, and API tests
npm run build       # Production Vite bundle
```
