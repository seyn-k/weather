import "./styles.css";
import { describeWeatherCode } from "./weatherCodes";
import { WeatherScene } from "./weatherScene";

type TemperatureUnit = "celsius" | "fahrenheit";
type DataSource = "live" | "cache" | "mock";

interface FavoriteCity {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
}

interface CityResult {
  id: string;
  name: string;
  country: string;
  admin1?: string;
  lat: number;
  lon: number;
}

interface WeatherPayload {
  location: { name: string; country: string; lat: number; lon: number };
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
  hourly: Array<{
    time: string;
    temperature: number;
    weatherCode: number;
    precipitationProbability: number;
  }>;
  daily: Array<{
    date: string;
    weatherCode: number;
    tempMax: number;
    tempMin: number;
    precipitationProbabilityMax: number;
  }>;
}

interface HealthPayload {
  status: string;
  uptimeSeconds: number;
  cacheEntries: number;
  savedCitiesCount: number;
}

const appRoot = document.getElementById("app")!;
const canvasEl = document.getElementById("weather-canvas") as HTMLCanvasElement | null;
const weatherScene = canvasEl ? new WeatherScene(canvasEl) : null;

const FX_PRESETS: Array<{ label: string; code: number; isDay: boolean }> = [
  { label: "Auto", code: -1, isDay: true },
  { label: "Clear", code: 0, isDay: true },
  { label: "Rain", code: 63, isDay: true },
  { label: "Storm", code: 95, isDay: true },
  { label: "Snow", code: 73, isDay: true },
  { label: "Night", code: 0, isDay: false }
];

const state: {
  unit: TemperatureUnit;
  favorites: FavoriteCity[];
  selected: FavoriteCity;
  weather: WeatherPayload | null;
  searchResults: CityResult[];
  searchOpen: boolean;
  health: HealthPayload | null;
  fxIndex: number;
  loading: boolean;
  error: string | null;
} = {
  unit: "celsius",
  favorites: [],
  selected: { id: "13.083,80.271", name: "Chennai", country: "India", lat: 13.0827, lon: 80.2707 },
  weather: null,
  searchResults: [],
  searchOpen: false,
  health: null,
  fxIndex: 0,
  loading: true,
  error: null
};

let searchTimer: number | undefined;
let activeQuery = "";

function unitSymbol(): string {
  return state.unit === "celsius" ? "°C" : "°F";
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatHour(isoTime: string): string {
  const part = isoTime.split("T")[1] ?? "00:00";
  return part.slice(0, 5);
}

function formatDay(isoDate: string, idx: number): string {
  if (idx === 0) return "Today";
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(`Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

async function refreshHealth(): Promise<void> {
  try {
    state.health = await fetchJson<HealthPayload>("/api/health");
  } catch {
    state.health = null;
  }
}

async function loadWeather(city: FavoriteCity): Promise<void> {
  state.selected = city;
  state.loading = true;
  state.error = null;
  render();

  try {
    const query = new URLSearchParams({
      lat: String(city.lat),
      lon: String(city.lon),
      name: city.name,
      country: city.country,
      unit: state.unit
    });
    state.weather = await fetchJson<WeatherPayload>(`/api/weather?${query.toString()}`);
    await refreshHealth();
  } catch (err) {
    state.error = err instanceof Error ? err.message : "Failed to load weather";
  } finally {
    state.loading = false;
    render();
  }
}

async function loadFavorites(): Promise<void> {
  try {
    const data = await fetchJson<{ favorites: FavoriteCity[] }>("/api/favorites");
    state.favorites = data.favorites;
    if (data.favorites.length > 0) {
      state.selected = data.favorites[0];
    }
  } catch {
    state.favorites = [state.selected];
  }
}

async function toggleFavoriteCurrent(): Promise<void> {
  const currentId = `${state.selected.lat.toFixed(3)},${state.selected.lon.toFixed(3)}`;
  const exists = state.favorites.some((item) => item.id === currentId);
  try {
    if (exists) {
      const data = await fetchJson<{ favorites: FavoriteCity[] }>(
        `/api/favorites/${encodeURIComponent(currentId)}`,
        { method: "DELETE" }
      );
      state.favorites = data.favorites;
    } else {
      const data = await fetchJson<{ favorites: FavoriteCity[] }>("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.selected)
      });
      state.favorites = data.favorites;
    }
    await refreshHealth();
    render();
  } catch {
    // Keep UI stable if backend is temporarily unreachable
  }
}

function sourceBadgeLabel(source: DataSource): string {
  if (source === "live") return "Live • Open-Meteo ($0)";
  if (source === "cache") return "Cached • Backend Memory";
  return "Mock • Offline Fallback";
}

function render(): void {
  const weather = state.weather;
  const preset = FX_PRESETS[state.fxIndex];
  const effectiveCode = preset.code >= 0 ? preset.code : (weather?.current.weatherCode ?? 0);
  const effectiveIsDay = preset.code >= 0 ? preset.isDay : (weather?.current.isDay ?? true);

  weatherScene?.setWeather(effectiveCode, effectiveIsDay);

  const meta = weather ? describeWeatherCode(weather.current.weatherCode, weather.current.isDay) : null;
  const themeMeta = describeWeatherCode(effectiveCode, effectiveIsDay);
  document.body.className = themeMeta.themeClass;

  const currentId = `${state.selected.lat.toFixed(3)},${state.selected.lon.toFixed(3)}`;
  const isSaved = state.favorites.some((item) => item.id === currentId);

  const dailyTemps = weather?.daily.flatMap((d) => [d.tempMin, d.tempMax]) ?? [0, 30];
  const minWeek = Math.min(...dailyTemps);
  const maxWeek = Math.max(...dailyTemps);
  const weekSpan = Math.max(1, maxWeek - minWeek);

  appRoot.innerHTML = `
    <main class="shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-dot" aria-hidden="true"></span>
          <h1>Atmosphere // Bio-HUD</h1>
          ${
            weather
              ? `<span class="pill ${weather.source}">${escapeHtml(sourceBadgeLabel(weather.source))}</span>`
              : `<span class="pill">Connecting…</span>`
          }
        </div>

        <div class="controls">
          <div class="search-wrap">
            <input
              id="city-search"
              class="search-input"
              type="search"
              placeholder="Search any city (e.g. Berlin, Mumbai)…"
              value="${escapeHtml(activeQuery)}"
              autocomplete="off"
            />
            ${
              state.searchOpen && state.searchResults.length > 0
                ? `<div class="search-dropdown">
                    ${state.searchResults
                      .map(
                        (city, index) => `
                      <button class="search-item" data-search-index="${index}">
                        <span>${escapeHtml(city.name)}${city.admin1 ? `, ${escapeHtml(city.admin1)}` : ""}</span>
                        <span style="color: var(--text-muted)">${escapeHtml(city.country)}</span>
                      </button>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
          </div>

          <button id="fx-toggle" class="btn" title="Preview 3D weather animations">
            ✨ 3D: ${preset.label}
          </button>
          <button id="unit-toggle" class="btn" title="Switch temperature unit">
            ${state.unit === "celsius" ? "°C" : "°F"}
          </button>
          <button id="refresh-btn" class="btn" title="Re-fetch weather">↻ Refresh</button>
        </div>
      </header>

      <section class="favorites-bar" aria-label="Saved cities">
        ${state.favorites
          .map(
            (city) => `
          <div class="fav-chip ${city.id === currentId ? "active" : ""}" data-fav-id="${escapeHtml(city.id)}">
            <span>${escapeHtml(city.name)}</span>
            <button class="fav-remove" data-remove-id="${escapeHtml(city.id)}" title="Remove ${escapeHtml(city.name)}">×</button>
          </div>`
          )
          .join("")}
        <button id="save-city-btn" class="btn">
          ${isSaved ? "★ Saved in Volume" : "☆ Save City"}
        </button>
      </section>

      ${
        state.error
          ? `<section class="card"><p>Unable to load weather: ${escapeHtml(state.error)}</p></section>`
          : ""
      }

      ${
        weather && meta
          ? `
        <section class="card hero">
          <div>
            <div class="hero-city">${escapeHtml(weather.location.name)}</div>
            <div class="hero-sub">
              ${escapeHtml(weather.location.country)} • ${meta.label}
              ${state.loading ? " • Updating…" : ""}
            </div>
            <div class="hero-temp-row">
              <span class="hero-icon">${meta.icon}</span>
              <span class="hero-temp">${Math.round(weather.current.temperature)}${unitSymbol()}</span>
            </div>
          </div>

          <div class="hero-stats">
            <div class="stat-box">
              <div class="stat-label">Feels Like</div>
              <div class="stat-val">${Math.round(weather.current.apparentTemperature)}${unitSymbol()}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Humidity</div>
              <div class="stat-val">${weather.current.humidity}%</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Wind</div>
              <div class="stat-val">${Math.round(weather.current.windSpeed)} km/h</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Precipitation</div>
              <div class="stat-val">${weather.current.precipitation} mm</div>
            </div>
          </div>
        </section>

        <div class="forecast-grid">
          <section class="card">
            <div class="section-title">Next 12 Hours</div>
            <div class="hourly-grid">
              ${weather.hourly
                .slice(0, 12)
                .map((hour) => {
                  const hMeta = describeWeatherCode(hour.weatherCode, true);
                  return `
                    <div class="hour-item">
                      <span style="font-size: 0.72rem; color: var(--text-muted)">${formatHour(hour.time)}</span>
                      <span style="font-size: 1.15rem">${hMeta.icon}</span>
                      <strong>${Math.round(hour.temperature)}${unitSymbol()}</strong>
                      <span style="font-size: 0.68rem; color: #7dd3fc">${hour.precipitationProbability}%</span>
                    </div>`;
                })
                .join("")}
            </div>
          </section>

          <section class="card">
            <div class="section-title">7-Day Forecast</div>
            <div class="daily-list">
              ${weather.daily
                .map((day, idx) => {
                  const dMeta = describeWeatherCode(day.weatherCode, true);
                  const leftPct = ((day.tempMin - minWeek) / weekSpan) * 100;
                  const widthPct = Math.max(8, ((day.tempMax - day.tempMin) / weekSpan) * 100);
                  return `
                    <div class="daily-row">
                      <span>${formatDay(day.date, idx)}</span>
                      <span>${dMeta.icon}</span>
                      <div class="range-bar">
                        <div class="range-fill" style="left: ${leftPct}%; width: ${widthPct}%"></div>
                      </div>
                      <span style="text-align: right">
                        <span style="color: var(--text-muted)">${Math.round(day.tempMin)}°</span> /
                        <strong>${Math.round(day.tempMax)}°</strong>
                      </span>
                    </div>`;
                })
                .join("")}
            </div>
          </section>
        </div>`
          : `<section class="card"><p>Loading weather forecast…</p></section>`
      }

      <footer class="card docker-footer">
        <span>Data provider: Open-Meteo Free API (No API key required)</span>
        <span>
          ${
            state.health
              ? `Backend: ${state.health.status} • Uptime ${state.health.uptimeSeconds}s • Cache entries: ${state.health.cacheEntries} • Saved cities: ${state.health.savedCitiesCount}`
              : "Backend health unavailable"
          }
        </span>
      </footer>
    </main>
  `;

  wireEvents();
}

function wireEvents(): void {
  const searchInput = document.getElementById("city-search") as HTMLInputElement | null;
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      activeQuery = searchInput.value;
      window.clearTimeout(searchTimer);
      if (!activeQuery.trim()) {
        state.searchResults = [];
        state.searchOpen = false;
        render();
        return;
      }
      searchTimer = window.setTimeout(async () => {
        try {
          const data = await fetchJson<{ results: CityResult[] }>(
            `/api/search?q=${encodeURIComponent(activeQuery)}`
          );
          state.searchResults = data.results;
          state.searchOpen = true;
          render();
          const refocused = document.getElementById("city-search") as HTMLInputElement | null;
          if (refocused) {
            refocused.focus();
            refocused.setSelectionRange(activeQuery.length, activeQuery.length);
          }
        } catch {
          state.searchResults = [];
        }
      }, 280);
    });
  }

  document.querySelectorAll<HTMLButtonElement>("[data-search-index]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.searchIndex);
      const chosen = state.searchResults[idx];
      if (!chosen) return;
      activeQuery = "";
      state.searchOpen = false;
      state.searchResults = [];
      void loadWeather({
        id: chosen.id,
        name: chosen.name,
        country: chosen.country,
        lat: chosen.lat,
        lon: chosen.lon
      });
    });
  });

  document.querySelectorAll<HTMLDivElement>("[data-fav-id]").forEach((chip) => {
    chip.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (target.dataset.removeId) return;
      const fav = state.favorites.find((item) => item.id === chip.dataset.favId);
      if (fav) void loadWeather(fav);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-remove-id]").forEach((btn) => {
    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      const id = btn.dataset.removeId;
      if (!id) return;
      try {
        const data = await fetchJson<{ favorites: FavoriteCity[] }>(
          `/api/favorites/${encodeURIComponent(id)}`,
          { method: "DELETE" }
        );
        state.favorites = data.favorites;
        await refreshHealth();
        render();
      } catch {
        // Ignore transient failure
      }
    });
  });

  document.getElementById("fx-toggle")?.addEventListener("click", () => {
    state.fxIndex = (state.fxIndex + 1) % FX_PRESETS.length;
    render();
  });

  document.getElementById("unit-toggle")?.addEventListener("click", () => {
    state.unit = state.unit === "celsius" ? "fahrenheit" : "celsius";
    void loadWeather(state.selected);
  });

  document.getElementById("refresh-btn")?.addEventListener("click", () => {
    void loadWeather(state.selected);
  });

  document.getElementById("save-city-btn")?.addEventListener("click", () => {
    void toggleFavoriteCurrent();
  });

  attachCursorCardEffects();
}

/**
 * Animates each `.card` box in 3D with a cursor-following spotlight and edge glow.
 */
function attachCursorCardEffects(): void {
  document.querySelectorAll<HTMLElement>(".card").forEach((card) => {
    card.addEventListener("pointermove", (event: PointerEvent) => {
      const rect = card.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const nx = x / Math.max(1, rect.width) - 0.5;
      const ny = y / Math.max(1, rect.height) - 0.5;

      card.classList.add("is-hovered");
      card.style.setProperty("--mx", `${x.toFixed(1)}px`);
      card.style.setProperty("--my", `${y.toFixed(1)}px`);
      card.style.setProperty("--rx", `${(-ny * 6.5).toFixed(2)}deg`);
      card.style.setProperty("--ry", `${(nx * 6.5).toFixed(2)}deg`);
      card.style.setProperty("--lift", "-2px");
    });

    card.addEventListener("pointerleave", () => {
      card.classList.remove("is-hovered");
      card.style.setProperty("--rx", "0deg");
      card.style.setProperty("--ry", "0deg");
      card.style.setProperty("--lift", "0px");
    });
  });
}

async function init(): Promise<void> {
  await loadFavorites();
  await loadWeather(state.selected);
}

void init();
