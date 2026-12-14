/**
 * Weather data types and Open-Meteo integration with caching + offline mock fallback.
 */

export type TemperatureUnit = "celsius" | "fahrenheit";
export type DataSource = "live" | "cache" | "mock";

export interface CityLocation {
  id: string;
  name: string;
  country: string;
  admin1?: string;
  lat: number;
  lon: number;
}

export interface HourlyForecastPoint {
  time: string;
  temperature: number;
  weatherCode: number;
  precipitationProbability: number;
}

export interface DailyForecastPoint {
  date: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipitationProbabilityMax: number;
}

export interface WeatherPayload {
  location: {
    name: string;
    country: string;
    lat: number;
    lon: number;
  };
  unit: TemperatureUnit;
  source: DataSource;
  fetchedAt: string;
  current: {
    temperature: number;
    apparentTemperature: number;
    humidity: number;
    windSpeed: number;
    precipitation: number;
    weatherCode: number;
    isDay: boolean;
  };
  hourly: HourlyForecastPoint[];
  daily: DailyForecastPoint[];
}

interface CacheEntry {
  expiresAt: number;
  payload: WeatherPayload;
}

export interface FetchFn {
  (input: string, init?: RequestInit): Promise<Response>;
}

const FALLBACK_CITIES: CityLocation[] = [
  { id: "london", name: "London", country: "United Kingdom", admin1: "England", lat: 51.5072, lon: -0.1276 },
  { id: "new-york", name: "New York", country: "United States", admin1: "New York", lat: 40.7128, lon: -74.006 },
  { id: "tokyo", name: "Tokyo", country: "Japan", admin1: "Tokyo", lat: 35.6762, lon: 139.6503 },
  { id: "bengaluru", name: "Bengaluru", country: "India", admin1: "Karnataka", lat: 12.9716, lon: 77.5946 },
  { id: "chennai", name: "Chennai", country: "India", admin1: "Tamil Nadu", lat: 13.0827, lon: 80.2707 },
  { id: "sydney", name: "Sydney", country: "Australia", admin1: "New South Wales", lat: -33.8688, lon: 151.2093 },
  { id: "paris", name: "Paris", country: "France", admin1: "Île-de-France", lat: 48.8566, lon: 2.3522 },
  { id: "reykjavik", name: "Reykjavik", country: "Iceland", admin1: "Capital Region", lat: 64.1466, lon: -21.9426 }
];

const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 6000;

/** Maps Open-Meteo WMO weather codes to deterministic mock patterns when offline. */
function convertCelsius(tempC: number, unit: TemperatureUnit): number {
  if (unit === "fahrenheit") {
    return Math.round(((tempC * 9) / 5 + 32) * 10) / 10;
  }
  return Math.round(tempC * 10) / 10;
}

/**
 * Generates deterministic simulated weather data for offline or rate-limited environments.
 */
export function buildMockWeather(
  name: string,
  country: string,
  lat: number,
  lon: number,
  unit: TemperatureUnit
): WeatherPayload {
  const seed = Math.abs(Math.round(lat * 10 + lon * 10));
  const baseTempC = Math.max(-2, Math.min(34, 28 - Math.abs(lat) * 0.35 + ((seed % 7) - 3)));
  const codes = [0, 1, 2, 3, 61, 80, 95];
  const currentCode = codes[seed % codes.length];
  const now = new Date();

  const hourly: HourlyForecastPoint[] = Array.from({ length: 24 }, (_, idx) => {
    const dt = new Date(now.getTime() + idx * 3600_000);
    const wave = Math.sin(((dt.getUTCHours() - 6) / 24) * Math.PI * 2) * 4;
    return {
      time: dt.toISOString().slice(0, 16),
      temperature: convertCelsius(baseTempC + wave, unit),
      weatherCode: codes[(seed + idx) % 5],
      precipitationProbability: currentCode >= 60 ? 55 + ((idx * 7) % 35) : (idx * 5) % 25
    };
  });

  const daily: DailyForecastPoint[] = Array.from({ length: 7 }, (_, idx) => {
    const dt = new Date(now.getTime() + idx * 86_400_000);
    const offset = ((seed + idx * 3) % 5) - 2;
    return {
      date: dt.toISOString().slice(0, 10),
      weatherCode: codes[(seed + idx) % codes.length],
      tempMax: convertCelsius(baseTempC + 4 + offset, unit),
      tempMin: convertCelsius(baseTempC - 4 + offset, unit),
      precipitationProbabilityMax: currentCode >= 60 ? 60 : (idx * 12) % 40
    };
  });

  return {
    location: { name, country, lat, lon },
    unit,
    source: "mock",
    fetchedAt: now.toISOString(),
    current: {
      temperature: convertCelsius(baseTempC, unit),
      apparentTemperature: convertCelsius(baseTempC + 1.2, unit),
      humidity: 48 + (seed % 38),
      windSpeed: 8 + (seed % 18),
      precipitation: currentCode >= 60 ? 2.4 : 0,
      weatherCode: currentCode,
      isDay: now.getUTCHours() >= 6 && now.getUTCHours() <= 18
    },
    hourly,
    daily
  };
}

/**
 * Provides cached Open-Meteo weather forecasts and city search with offline mock fallback.
 */
export class WeatherService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly fetchImpl: FetchFn;
  private readonly ttlMs: number;

  constructor(fetchImpl: FetchFn = fetch, ttlMs = CACHE_TTL_MS) {
    this.fetchImpl = fetchImpl;
    this.ttlMs = ttlMs;
  }

  get cacheSize(): number {
    return this.cache.size;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async searchCities(query: string): Promise<{ results: CityLocation[]; source: "live" | "mock" }> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { results: [], source: "live" };
    }

    const url =
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}` +
      "&count=6&language=en&format=json";

    try {
      const response = await this.fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!response.ok) {
        throw new Error(`Geocoding error: ${response.status}`);
      }
      const data = (await response.json()) as {
        results?: Array<{
          id?: number;
          name: string;
          country?: string;
          admin1?: string;
          latitude: number;
          longitude: number;
        }>;
      };
      const mapped: CityLocation[] = (data.results ?? []).map((item) => ({
        id: `${item.latitude.toFixed(3)},${item.longitude.toFixed(3)}`,
        name: item.name,
        country: item.country ?? "Unknown",
        admin1: item.admin1,
        lat: item.latitude,
        lon: item.longitude
      }));
      return { results: mapped, source: "live" };
    } catch {
      const lower = trimmed.toLowerCase();
      const filtered = FALLBACK_CITIES.filter(
        (city) => city.name.toLowerCase().includes(lower) || city.country.toLowerCase().includes(lower)
      );
      return { results: filtered, source: "mock" };
    }
  }

  async getWeather(params: {
    lat: number;
    lon: number;
    name: string;
    country: string;
    unit: TemperatureUnit;
  }): Promise<WeatherPayload> {
    const cacheKey = `${params.lat.toFixed(3)},${params.lon.toFixed(3)}:${params.unit}`;
    const existing = this.cache.get(cacheKey);
    if (existing && existing.expiresAt > Date.now()) {
      return { ...existing.payload, source: "cache" };
    }

    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${params.lat}&longitude=${params.lon}` +
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m" +
      "&hourly=temperature_2m,precipitation_probability,weather_code" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
      `&temperature_unit=${params.unit}&wind_speed_unit=kmh&timezone=auto&forecast_days=7`;

    try {
      const response = await this.fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!response.ok) {
        throw new Error(`Forecast error: ${response.status}`);
      }
      const data = (await response.json()) as {
        current: {
          temperature_2m: number;
          apparent_temperature: number;
          relative_humidity_2m: number;
          wind_speed_10m: number;
          precipitation: number;
          weather_code: number;
          is_day: number;
        };
        hourly: {
          time: string[];
          temperature_2m: number[];
          weather_code: number[];
          precipitation_probability: number[];
        };
        daily: {
          time: string[];
          weather_code: number[];
          temperature_2m_max: number[];
          temperature_2m_min: number[];
          precipitation_probability_max: number[];
        };
      };

      const hourly: HourlyForecastPoint[] = data.hourly.time.slice(0, 24).map((time, idx) => ({
        time,
        temperature: data.hourly.temperature_2m[idx],
        weatherCode: data.hourly.weather_code[idx],
        precipitationProbability: data.hourly.precipitation_probability[idx] ?? 0
      }));

      const daily: DailyForecastPoint[] = data.daily.time.map((date, idx) => ({
        date,
        weatherCode: data.daily.weather_code[idx],
        tempMax: data.daily.temperature_2m_max[idx],
        tempMin: data.daily.temperature_2m_min[idx],
        precipitationProbabilityMax: data.daily.precipitation_probability_max[idx] ?? 0
      }));

      const payload: WeatherPayload = {
        location: {
          name: params.name,
          country: params.country,
          lat: params.lat,
          lon: params.lon
        },
        unit: params.unit,
        source: "live",
        fetchedAt: new Date().toISOString(),
        current: {
          temperature: data.current.temperature_2m,
          apparentTemperature: data.current.apparent_temperature,
          humidity: data.current.relative_humidity_2m,
          windSpeed: data.current.wind_speed_10m,
          precipitation: data.current.precipitation,
          weatherCode: data.current.weather_code,
          isDay: data.current.is_day === 1
        },
        hourly,
        daily
      };

      this.cache.set(cacheKey, { expiresAt: Date.now() + this.ttlMs, payload });
      return payload;
    } catch {
      return buildMockWeather(params.name, params.country, params.lat, params.lon, params.unit);
    }
  }
}
