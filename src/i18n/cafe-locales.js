"use strict";

// Keep the compact theme vocabulary together so every locale covers the same controls.
{
  const cafeKeys = [
    "cafeEnter", "cafeExit", "cafeSubtitle", "cafeBlack", "cafeWhite",
    "cafeBlackWins", "cafeWhiteWins", "cafeAgain", "cafeHome", "cafeShowBoard", "cafeViewResult",
  ];
  const cafeLocales = {
    ja: ["☕️ホッと一息", "インクに戻る", "コーヒーとミルクでつくる一杯。カフェオレモード",
      "ブラックコーヒー", "スチームミルク", "ブラックコーヒーの勝利！", "スチームミルクの勝利！",
      "もう一度淹れる", "ホームへ", "盤面をもう一度見る", "結果を見る"],
    en: ["☕️Coffee Bleak", "Back to Ink", "Blend coffee and milk in Café au Lait Mode",
      "Black Coffee", "Steamed Milk", "Black Coffee wins!", "Steamed Milk wins!",
      "Brew Again", "Home", "See Final Board", "See Results"],
    es: ["☕️Pausa para el café", "Volver a la tinta", "Mezcla café y leche en el modo Café con leche",
      "Café solo", "Leche caliente", "¡Gana el café solo!", "¡Gana la leche caliente!",
      "Preparar otra taza", "Inicio", "Ver tablero final", "Ver resultado"],
    pt: ["☕️Pausa para o café", "Voltar à tinta", "Misture café e leite no modo Café com leite",
      "Café preto", "Leite vaporizado", "O café preto venceu!", "O leite vaporizado venceu!",
      "Preparar outra xícara", "Início", "Ver tabuleiro final", "Ver resultado"],
    "zh-CN": ["☕️咖啡小憩", "返回墨水模式", "在欧蕾模式中调和咖啡与牛奶",
      "黑咖啡", "蒸汽牛奶", "黑咖啡获胜！", "蒸汽牛奶获胜！",
      "再冲一杯", "首页", "查看最终棋盘", "查看结果"],
    fr: ["☕️Pause café", "Retour à l’encre", "Mélangez café et lait en mode Café au lait",
      "Café noir", "Lait vapeur", "Le café noir gagne !", "Le lait vapeur gagne !",
      "Préparer une autre tasse", "Accueil", "Voir le plateau final", "Voir le résultat"],
    de: ["☕️Kaffeepause", "Zurück zur Tinte", "Mische Kaffee und Milch im Milchkaffee-Modus",
      "Schwarzer Kaffee", "Aufgeschäumte Milch", "Schwarzer Kaffee gewinnt!", "Aufgeschäumte Milch gewinnt!",
      "Noch eine Tasse", "Startseite", "Brett ansehen", "Ergebnis ansehen"],
    ko: ["☕️커피 한 잔", "잉크 모드로", "카페오레 모드에서 커피와 우유를 섞어 보세요",
      "블랙커피", "스팀 밀크", "블랙커피 승리!", "스팀 밀크 승리!",
      "한 잔 더 만들기", "홈", "최종 보드 보기", "결과 보기"],
    ru: ["☕️Кофе-пауза", "Назад к чернилам", "Смешайте кофе и молоко в режиме «Кофе с молоком»",
      "Чёрный кофе", "Взбитое молоко", "Чёрный кофе победил!", "Взбитое молоко победило!",
      "Сварить ещё", "Главная", "Посмотреть поле", "Посмотреть результат"],
    it: ["☕️Pausa caffè", "Torna all’inchiostro", "Mescola caffè e latte in modalità Caffellatte",
      "Caffè nero", "Latte montato", "Vince il caffè nero!", "Vince il latte montato!",
      "Prepara un’altra tazza", "Home", "Vedi il tabellone finale", "Vedi il risultato"],
    "zh-TW": ["☕️咖啡小憩", "返回墨水模式", "在歐蕾模式中調和咖啡與牛奶",
      "黑咖啡", "蒸氣牛奶", "黑咖啡獲勝！", "蒸氣牛奶獲勝！",
      "再沖一杯", "首頁", "查看最終棋盤", "查看結果"],
    id: ["☕️Rehat kopi", "Kembali ke tinta", "Campur kopi dan susu dalam Mode Café au Lait",
      "Kopi hitam", "Susu kukus", "Kopi hitam menang!", "Susu kukus menang!",
      "Seduh lagi", "Beranda", "Lihat papan akhir", "Lihat hasil"],
    tr: ["☕️Kahve molası", "Mürekkebe dön", "Sütlü Kahve Modunda kahve ve sütü karıştır",
      "Sade kahve", "Buharda ısıtılan süt", "Sade kahve kazandı!", "Süt kazandı!",
      "Yeniden demle", "Ana sayfa", "Son tahtayı gör", "Sonucu gör"],
    vi: ["☕️Nghỉ uống cà phê", "Về chế độ mực", "Pha cà phê với sữa trong chế độ Café au Lait",
      "Cà phê đen", "Sữa đánh nóng", "Cà phê đen thắng!", "Sữa đánh nóng thắng!",
      "Pha thêm một ly", "Trang chủ", "Xem bàn cờ cuối", "Xem kết quả"],
    th: ["☕️พักจิบกาแฟ", "กลับไปโหมดหมึก", "ผสมกาแฟกับนมในโหมดกาแฟใส่นม",
      "กาแฟดำ", "นมสตีม", "กาแฟดำชนะ!", "นมสตีมชนะ!",
      "ชงอีกแก้ว", "หน้าหลัก", "ดูกระดานสุดท้าย", "ดูผล"],
  };
  for (const [locale, labels] of Object.entries(cafeLocales)) {
    cafeKeys.forEach((key, index) => {
      Language.packs[locale][key] = labels[index];
    });
  }
}
