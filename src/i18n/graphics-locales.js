"use strict";

for (const [locale, [high, low]] of Object.entries({
  ja: ["画質：高", "画質：低"],
  en: ["Quality: High", "Quality: Low"],
  es: ["Calidad: alta", "Calidad: baja"],
  pt: ["Qualidade: alta", "Qualidade: baixa"],
  "zh-CN": ["画质：高", "画质：低"],
  fr: ["Qualité : haute", "Qualité : basse"],
  de: ["Grafik: Hoch", "Grafik: Niedrig"],
  ko: ["화질: 높음", "화질: 낮음"],
  ru: ["Графика: высокая", "Графика: низкая"],
  it: ["Qualità: alta", "Qualità: bassa"],
  "zh-TW": ["畫質：高", "畫質：低"],
  id: ["Grafis: tinggi", "Grafis: rendah"],
  tr: ["Kalite: yüksek", "Kalite: düşük"],
  vi: ["Đồ họa: cao", "Đồ họa: thấp"],
  th: ["กราฟิก: สูง", "กราฟิก: ต่ำ"],
})) {
  Language.packs[locale].graphicsHigh = high;
  Language.packs[locale].graphicsLow = low;
}
