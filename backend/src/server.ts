import express, { type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FavoritesStore } from "./favoritesStore.js";
import { type TemperatureUnit, WeatherService } from "./weatherService.js";

const PORT = Number(process.env.PORT ?? 4000);
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), "data");
const FAVORITES_PATH = path.join(DATA_DIR, "favorites.json");

const weatherService = new WeatherService();
const favoritesStore = new FavoritesStore(FAVORITES_PATH);

export function createApp(service = weatherService, store = favoritesStore) {
  const app = express();
  app.use(express.json());

  app.get("/api/health", async (_req: Request, res: Response) => {
    const favorites = await store.list();
    res.json({
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
      cacheEntries: service.cacheSize,
      savedCitiesCount: favorites.length,
      dataPath: FAVORITES_PATH
    });
  });

  app.get("/api/search", async (req: Request, res: Response) => {
    const q = String(req.query.q ?? "");
    const payload = await service.searchCities(q);
    res.json(payload);
  });

  app.get("/api/weather", async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: "Valid lat and lon query parameters are required." });
      return;
    }

    const name = String(req.query.name ?? "Selected Location");
    const country = String(req.query.country ?? "");
    const unit: TemperatureUnit = req.query.unit === "fahrenheit" ? "fahrenheit" : "celsius";

    const weather = await service.getWeather({ lat, lon, name, country, unit });
    res.json(weather);
  });

  app.get("/api/favorites", async (_req: Request, res: Response) => {
    const favorites = await store.list();
    res.json({ favorites });
  });

  app.post("/api/favorites", async (req: Request, res: Response) => {
    const { name, country, lat, lon } = req.body ?? {};
    if (typeof name !== "string" || !name.trim() || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) {
      res.status(400).json({ error: "name, lat, and lon are required." });
      return;
    }
    const favorites = await store.add({
      name: name.trim(),
      country: typeof country === "string" ? country.trim() : "",
      lat: Number(lat),
      lon: Number(lon)
    });
    res.status(201).json({ favorites });
  });

  app.delete("/api/favorites/:id", async (req: Request, res: Response) => {
    const id = decodeURIComponent(String(req.params.id));
    const favorites = await store.remove(id);
    res.json({ favorites });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const app = createApp();
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Weather backend listening on http://0.0.0.0:${PORT}`);
  });
}
