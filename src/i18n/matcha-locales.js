"use strict";
{
  const keys = ["matchaEnter","matchaBlack","matchaWhite","matchaBlackWins","matchaWhiteWins","matchaAgain","matchaShowBoard","matchaSubtitle","matchaModeTitle"];
  const labels = {
  "ja": [
    "🍵抹茶ラテ",
    "宇治抹茶",
    "スチームミルク",
    "宇治抹茶の勝ち",
    "スチームミルクの勝ち",
    "もう一度点てる",
    "盤面をもう一度見る",
    "宇治抹茶とスチームミルクで点てる一杯。",
    "抹茶ラテ"
  ],
  "en": [
    "🍵Matcha Latte",
    "Uji Matcha",
    "Steamed Milk",
    "Uji Matcha wins",
    "Steamed Milk wins",
    "Whisk Again",
    "View Board",
    "Whisk Uji matcha and steamed milk into a cup.",
    "Matcha Latte"
  ],
  "es": [
    "🍵Latte de matcha",
    "Té Matcha",
    "Leche Vaporizada",
    "¡Gana Té Matcha!",
    "¡Gana Leche Vaporizada!",
    "Preparar otro",
    "Ver tablero",
    "Mezcla matcha de Uji y leche vaporizada.",
    "Latte de matcha"
  ],
  "pt": [
    "🍵Latte de matcha",
    "Chá Matcha",
    "Leite Vaporizado",
    "Chá Matcha venceu!",
    "Leite Vaporizado venceu!",
    "Preparar outro",
    "Ver tabuleiro",
    "Misture matcha de Uji e leite vaporizado.",
    "Latte de matcha"
  ],
  "zh-CN": [
    "🍵抹茶拿铁",
    "宇治抹茶",
    "热鲜奶",
    "宇治抹茶获胜",
    "热鲜奶获胜",
    "再点一杯",
    "查看棋盘",
    "用宇治抹茶与热鲜奶调成一杯。",
    "抹茶拿铁"
  ],
  "fr": [
    "🍵Matcha latte",
    "Thé Matcha",
    "Lait Moussé",
    "Thé Matcha gagne",
    "Lait Moussé gagne",
    "Préparer un autre",
    "Voir le plateau",
    "Fouettez le matcha d’Uji et le lait.",
    "Matcha latte"
  ],
  "de": [
    "🍵Matcha-Latte",
    "Uji-Matcha",
    "Milchschaum",
    "Uji-Matcha gewinnt!",
    "Milchschaum gewinnt!",
    "Nochmal aufschäumen",
    "Brett ansehen",
    "Uji-Matcha mit Milchschaum verrühren.",
    "Matcha-Latte"
  ],
  "ko": [
    "🍵말차 라테",
    "우지 말차",
    "스팀 밀크",
    "우지 말차 승리!",
    "스팀 밀크 승리!",
    "한 잔 더 타기",
    "보드 다시 보기",
    "우지 말차와 스팀 밀크를 섞어 보세요.",
    "말차 라테"
  ],
  "ru": [
    "🍵Матча-латте",
    "Матча",
    "Вспененное молоко",
    "Матча побеждает",
    "Молоко побеждает",
    "Приготовить ещё",
    "Посмотреть поле",
    "Взбейте матча и молоко.",
    "Матча-латте"
  ],
  "it": [
    "🍵Matcha latte",
    "Tè Matcha",
    "Latte Montato",
    "Vince Tè Matcha!",
    "Vince Latte Montato!",
    "Prepara un altro",
    "Vedi tavola",
    "Mescola matcha di Uji e latte montato.",
    "Matcha latte"
  ],
  "zh-TW": [
    "🍵抹茶拿鐵",
    "宇治抹茶",
    "熱鮮奶",
    "宇治抹茶獲勝",
    "熱鮮奶獲勝",
    "再點一杯",
    "查看棋盤",
    "以宇治抹茶與熱鮮奶調成一杯。",
    "抹茶拿鐵"
  ],
  "id": [
    "🍵Matcha Latte",
    "Teh Matcha",
    "Susu Kukus",
    "Teh Matcha menang!",
    "Susu Kukus menang!",
    "Seduh Lagi",
    "Lihat Papan",
    "Kocok matcha Uji dan susu kukus.",
    "Matcha Latte"
  ],
  "tr": [
    "🍵Matcha Latte",
    "Matcha Çayı",
    "Buharlı Süt",
    "Matcha Çayı kazandı!",
    "Buharlı Süt kazandı!",
    "Tekrar Çırp",
    "Tahtayı Gör",
    "Uji matcha ve buharlı sütü çırpın.",
    "Matcha Latte"
  ],
  "vi": [
    "🍵Matcha Latte",
    "Trà Matcha",
    "Sữa Nóng",
    "Trà Matcha thắng!",
    "Sữa Nóng thắng!",
    "Pha lại",
    "Xem bàn cờ",
    "Đánh trà matcha Uji cùng sữa nóng.",
    "Matcha Latte"
  ],
  "th": [
    "🍵มัทฉะลาเต้",
    "มัทฉะอุจิ",
    "นมสตีม",
    "มัทฉะอุจิชนะ!",
    "นมสตีมชนะ!",
    "ชงอีกครั้ง",
    "ดูกระดาน",
    "ตีมัทฉะอุจิกับนมสตีม",
    "มัทฉะลาเต้"
  ]
};
  for (const [lang, values] of Object.entries(labels)) {
    keys.forEach((key, i) => { Language.packs[lang][key] = values[i]; });
  }
}
