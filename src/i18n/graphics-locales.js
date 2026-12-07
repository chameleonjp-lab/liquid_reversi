"use strict";

for (const [locale, label] of Object.entries({
  ja: "低描写モード",
  en: "Low graphics",
  es: "Gráficos reducidos",
  pt: "Gráficos reduzidos",
  "zh-CN": "低画质模式",
  fr: "Graphismes simplifiés",
  de: "Einfache Grafik",
  ko: "저사양 그래픽 모드",
  ru: "Упрощённая графика",
  it: "Grafica semplificata",
  "zh-TW": "低畫質模式",
  id: "Grafis sederhana",
  tr: "Düşük grafik modu",
  vi: "Chế độ đồ họa thấp",
  th: "โหมดกราฟิกต่ำ",
})) {
  Language.packs[locale].lowGraphics = label;
}
