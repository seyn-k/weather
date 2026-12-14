import { promises as fs } from "node:fs";
import path from "node:path";

export interface FavoriteCity {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  addedAt: string;
}

const DEFAULT_FAVORITES: FavoriteCity[] = [
  {
    id: "13.083,80.271",
    name: "Chennai",
    country: "India",
    lat: 13.0827,
    lon: 80.2707,
    addedAt: "2026-01-01T00:00:00.000Z"
  },
  {
    id: "51.507,-0.128",
    name: "London",
    country: "United Kingdom",
    lat: 51.5072,
    lon: -0.1276,
    addedAt: "2026-01-01T00:00:00.000Z"
  },
  {
    id: "35.676,139.650",
    name: "Tokyo",
    country: "Japan",
    lat: 35.6762,
    lon: 139.6503,
    addedAt: "2026-01-01T00:00:00.000Z"
  }
];

/**
 * JSON-backed store for favorite cities so user data persists across Docker container restarts.
 */
export class FavoritesStore {
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private async ensureInitialized(): Promise<FavoriteCity[]> {
    try {
      const raw = await fs.readFile(this.filePath, "utf-8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as FavoriteCity[]) : [...DEFAULT_FAVORITES];
    } catch {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      await fs.writeFile(this.filePath, JSON.stringify(DEFAULT_FAVORITES, null, 2), "utf-8");
      return [...DEFAULT_FAVORITES];
    }
  }

  private async saveAll(items: FavoriteCity[]): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(items, null, 2), "utf-8");
  }

  async list(): Promise<FavoriteCity[]> {
    return this.ensureInitialized();
  }

  async add(city: { name: string; country: string; lat: number; lon: number }): Promise<FavoriteCity[]> {
    const items = await this.ensureInitialized();
    const id = `${city.lat.toFixed(3)},${city.lon.toFixed(3)}`;
    if (items.some((item) => item.id === id)) {
      return items;
    }
    const next: FavoriteCity[] = [
      ...items,
      {
        id,
        name: city.name,
        country: city.country,
        lat: city.lat,
        lon: city.lon,
        addedAt: new Date().toISOString()
      }
    ];
    await this.saveAll(next);
    return next;
  }

  async remove(id: string): Promise<FavoriteCity[]> {
    const items = await this.ensureInitialized();
    const next = items.filter((item) => item.id !== id);
    await this.saveAll(next);
    return next;
  }
}
