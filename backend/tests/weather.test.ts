import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { FavoritesStore } from "../src/favoritesStore.ts";
import { WeatherService } from "../src/weatherService.ts";

describe("WeatherService", () => {
  it("returns live data first and serves cached data on subsequent calls", async () => {
    let calls = 0;
    const mockFetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          current: {
            temperature_2m: 28.5,
            apparent_temperature: 30.1,
            relative_humidity_2m: 68,
            wind_speed_10m: 14.2,
            precipitation: 0,
            weather_code: 1,
            is_day: 1
          },
          hourly: {
            time: ["2026-12-14T12:00", "2026-12-14T13:00"],
            temperature_2m: [28.5, 29.0],
            weather_code: [1, 2],
            precipitation_probability: [10, 15]
          },
          daily: {
            time: ["2026-12-14"],
            weather_code: [1],
            temperature_2m_max: [31.2],
            temperature_2m_min: [23.4],
            precipitation_probability_max: [20]
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const service = new WeatherService(mockFetch, 60_000);
    const first = await service.getWeather({
      lat: 13.0827,
      lon: 80.2707,
      name: "Chennai",
      country: "India",
      unit: "celsius"
    });
    const second = await service.getWeather({
      lat: 13.0827,
      lon: 80.2707,
      name: "Chennai",
      country: "India",
      unit: "celsius"
    });

    assert.equal(calls, 1);
    assert.equal(first.source, "live");
    assert.equal(second.source, "cache");
    assert.equal(second.current.temperature, 28.5);
  });

  it("falls back to mock weather data when upstream fetch fails", async () => {
    const failingFetch = async () => {
      throw new Error("Network offline");
    };

    const service = new WeatherService(failingFetch);
    const result = await service.getWeather({
      lat: 51.5072,
      lon: -0.1276,
      name: "London",
      country: "United Kingdom",
      unit: "celsius"
    });

    assert.equal(result.source, "mock");
    assert.equal(result.hourly.length, 24);
    assert.equal(result.daily.length, 7);
  });

  it("falls back to built-in cities when geocoding fails", async () => {
    const failingFetch = async () => {
      throw new Error("Network offline");
    };

    const service = new WeatherService(failingFetch);
    const search = await service.searchCities("Tokyo");

    assert.equal(search.source, "mock");
    assert.equal(search.results[0]?.name, "Tokyo");
  });
});

describe("FavoritesStore", () => {
  it("persists added and removed favorite cities to disk", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "weather-favs-"));
    try {
      const store = new FavoritesStore(path.join(tempDir, "favorites.json"));
      const initial = await store.list();
      assert.ok(initial.length > 0);

      const afterAdd = await store.add({ name: "Paris", country: "France", lat: 48.8566, lon: 2.3522 });
      assert.equal(afterAdd.some((c) => c.name === "Paris"), true);

      const paris = afterAdd.find((c) => c.name === "Paris")!;
      const afterRemove = await store.remove(paris.id);
      assert.equal(afterRemove.some((c) => c.name === "Paris"), false);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
