export interface WeatherMeta {
  label: string;
  icon: string;
  themeClass: string;
}

/** Maps WMO weather interpretation codes to labels, icons, and atmospheric themes. */
export function describeWeatherCode(code: number, isDay = true): WeatherMeta {
  if (!isDay && code <= 2) {
    return {
      label: code === 0 ? "Clear Night" : "Partly Cloudy Night",
      icon: code === 0 ? "🌙" : "☁️",
      themeClass: "theme-night"
    };
  }
  if (code === 0) return { label: "Clear Sky", icon: "☀️", themeClass: "theme-clear" };
  if (code === 1) return { label: "Mainly Clear", icon: "🌤️", themeClass: "theme-clear" };
  if (code === 2) return { label: "Partly Cloudy", icon: "⛅", themeClass: "theme-cloudy" };
  if (code === 3) return { label: "Overcast", icon: "☁️", themeClass: "theme-cloudy" };
  if (code === 45 || code === 48) return { label: "Foggy", icon: "🌫️", themeClass: "theme-cloudy" };
  if (code >= 51 && code <= 57) return { label: "Drizzle", icon: "🌦️", themeClass: "theme-rain" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: "Rain", icon: "🌧️", themeClass: "theme-rain" };
  }
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) {
    return { label: "Snow", icon: "❄️", themeClass: "theme-snow" };
  }
  if (code >= 95) return { label: "Thunderstorm", icon: "⛈️", themeClass: "theme-storm" };
  return { label: "Variable", icon: "🌡️", themeClass: "theme-cloudy" };
}
