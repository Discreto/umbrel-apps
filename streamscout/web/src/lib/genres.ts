/** Genres for recommendations (same slugs as server/core.js GENRES). */
export const GENRES: [string, string][] = [
  ["action", "Action & adventure"], ["animation", "Animation"], ["comedy", "Comedy"], ["crime", "Crime"], ["documentary", "Documentary"],
  ["drama", "Drama"], ["family", "Family & kids"], ["scifi", "Sci-fi & fantasy"], ["history", "History & war"], ["horror", "Horror"],
  ["mystery", "Mystery & thriller"], ["romance", "Romance"], ["reality", "Reality"], ["western", "Western"],
];
export const RATINGS: [number, string][] = [[0, "Any rating"], [5, "5 or higher"], [6, "6 or higher"], [7, "7 or higher"], [8, "8 or higher"]];
export const SINCE = (): [number, string][] => { const y = new Date().getFullYear(); return [[0, "Any year"], [2000, "Since 2000"], [2010, "Since 2010"], [2015, "Since 2015"], [y - 3, "The last 3 years"]]; };
