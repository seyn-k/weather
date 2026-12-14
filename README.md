# Atmosphere Weather App (Dockerized + Free Open-Meteo API)

A full-stack weather dashboard using the **Open-Meteo** free API ($0, no API key required), packaged into two Docker containers (`frontend` + `backend`) with caching, offline mock fallback, and persistent saved cities.

## Architecture
- **Frontend** (`./frontend`): Vite + TypeScript dashboard built in a Node stage and served by `nginx:1.27-alpine` on port `8080`, reverse-proxying `/api/*` to `http://backend:4000/api/*`.
- **Backend** (`./backend`): Express + TypeScript API on port `4000` with 10-minute in-memory forecast caching, Open-Meteo integration, offline mock fallback, and JSON persistence in `/app/data/favorites.json` backed by the `weather_data` Docker volume.

## Run in Docker
```bash
docker compose up --build -d
```
Then open `http://localhost:8080` in your browser.

## Things to Check After Starting
- Container status & healthcheck: `docker compose ps`
- Live logs from both containers: `docker compose logs -f`
- Image sizes (multi-stage build): `docker images | findstr weather`
- Resource usage: `docker stats --no-stream`
- Volume persistence: Save a city in the UI, run `docker compose down`, then `docker compose up -d` — your saved city remains!
