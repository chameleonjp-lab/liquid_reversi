"use strict";

// Ordered by rounded coffee percentage, from a cup of milk to pure black coffee.
const CAFE_NOTES = [
  ["純白しぼりたてミルク","珈琲の気配すら寄せ付けぬ純白。","牧場の朝のような濃厚な甘みです。","Fresh Farm Milk"],
  ["朝露ラテ","しぼりたての甘みに","小さな香ばしさが添います。","Morning Dew Latte"],
  ["淡雪のミルク","淡雪のように軽やか。","ほのかに焙煎が香ります。","Soft Snow Milk"],
  ["絹雲のスチーム","きめ細かな泡がほどけ、","最後に珈琲が顔を出します。","Silk Cloud Steamer"],
  ["白い月のラテ","白い月を映したような色。","舌にはやさしい甘みが残ります。","White Moon Latte"],
  ["ひとしずくオレ","ミルクを主役にした一杯。","ひとしずくの香りが光ります。","Single Drop au Lait"],
  ["白磁のスチーマー","白磁の縁で香りが立ち、","ミルクの旨みがほどけます。","Porcelain Steamer"],
  ["さざ波ミルク","白い液面に茶色のさざ波。","ごく淡いローストが広がります。","Ripple Milk"],
  ["ミルク・ベール","やわらかなミルクの奥から","珈琲の香ばしさがのぞきます。","Milk Veil"],
  ["絹ごしカフェ","泡は絹のようになめらか。","最後に香ばしさが残ります。","Silken Café"],
  ["ベルベット・スチーマー","ほんの数滴のエスプレッソが香る、","極上のスチームミルクをどうぞ。","Velvet Steamer"],
  ["ほの色ラテ","うっすら色づいたミルク。","飲み口は甘く、後味は軽め。","Pale Blush Latte"],
  ["朝もやオレ","朝もやを思わせる淡い色に、","ミルクの温かみが広がります。","Morning Haze au Lait"],
  ["ふわ雲ラテ","泡の軽さを楽しめる一杯。","珈琲は奥でそっと香ります。","Cloud Foam Latte"],
  ["まどろみミルク","ひと口目はミルクの甘さ。","後から焙煎の香りが続きます。","Drowsy Milk"],
  ["ホワイト・ドロップ","純白の中に微かな琥珀が灯る一杯。","ミルキーなコクが全体を満たします。","White Drop"],
  ["白琥珀のカップ","淡い琥珀色がゆっくり広がり、","甘い香りが湯気に乗ります。","White Amber Cup"],
  ["ミルク・ウィスパー","やさしい甘みのすぐ後に","珈琲の香りがそっと届きます。","Milk Whisper"],
  ["泡雪カフェ","泡雪のように口でほどけ、","ナッツを思わせる香りが残ります。","Snowcap Café"],
  ["朝焼けミルク","ミルクの白に焙煎色が差し、","やさしいコクが広がります。","Sunrise Milk"],
  ["ミルク・ハニー","ミルクに蜜を思わせる甘み。","焙煎の香りが余韻を結びます。","Milk Honey"],
  ["淡いキャラメルオレ","しっかりしたミルクの中に","淡いキャラメル色がにじみます。","Pale Caramel au Lait"],
  ["やさしいクレマ","薄いクレマが泡に混ざり、","ミルクの甘さが引き立ちます。","Gentle Crema"],
  ["ミルキー・ロースト","口当たりの丸いミルクに","焙煎の香りが重なります。","Milky Roast"],
  ["木漏れ日ラテ","淡い茶色がゆっくり広がる。","飲み口はまろやかで軽やかです。","Dappled Light Latte"],
  ["ブロンド・マキアート","柔らかなキャラメル色に染まる調和。","ミルクの甘みが贅沢に広がります。","Blonde Macchiato"],
  ["午後のブロンド","やわらかい焙煎の香りが","たっぷりのミルクに溶けます。","Afternoon Blonde"],
  ["キャラメル・リボン","茶色の筋がミルクをほどき、","甘く香ばしい余韻を残します。","Caramel Ribbon"],
  ["泡縁のオレ","カップの縁に白い泡が残り、","中から珈琲の甘い香りがします。","Foam-Rim au Lait"],
  ["淡琥珀ラテ","淡い琥珀色のやさしい一杯。","苦みは控えめで余韻はなめらか。","Pale Amber Latte"],
  ["ハニートーン・オレ","蜜のような色と丸い甘さ。","焙煎の香りが後を引きます。","Honey-Tone au Lait"],
  ["やわらぎブレンド","ミルクの熱で香りが開き、","穏やかな苦みが混ざります。","Softened Blend"],
  ["ミルクの小径","甘みの奥に焙煎が続き、","ゆっくりと香ばしくなります。","Milk Lane"],
  ["ミルクリッチ・ブレンド","コク深いミルクの中に漂う確かな苦み。","穏やかな午後に最適な一杯です。","Milk-Rich Blend"],
  ["午後三時のオレ","ミルクがふわっと香る一杯。","飲み終わりに珈琲が残ります。","Three O’Clock au Lait"],
  ["琥珀の休憩","甘みと香ばしさが行き交い、","口当たりはまだミルク寄り。","Amber Break"],
  ["サンドストーン・ラテ","柔らかな砂色の液面に、","ほどよい焙煎の香りが漂います。","Sandstone Latte"],
  ["まろやかブーケ","ミルクの甘さがふくらみ、","香ばしい香りへと変わります。","Mellow Bouquet"],
  ["キャラメルの午後","口当たりは丸くやわらか。","香ばしさが甘みを支えます。","Caramel Afternoon"],
  ["ミルクブラウン・オレ","ミルクの余韻を残しながら","珈琲のコクがゆっくり出ます。","Milk Brown au Lait"],
  ["双葉ブレンド","ミルクと珈琲の香りが","同時にふわりと立ち上ります。","Twin Leaf Blend"],
  ["陽だまりカフェオレ","温かな甘みが先に届き、","焙煎の深みがあとを追います。","Sunlit Café au Lait"],
  ["やさしい焙煎オレ","ミルクはなめらかで、","珈琲の香りもはっきりします。","Gentle Roast au Lait"],
  ["琥珀のカプチーノ","泡の下に琥珀色が広がる。","後味はほんの少しビターです。","Amber Cappuccino"],
  ["ミルクの余韻","香ばしい飲み口に続き、","ミルクの丸い甘みが残ります。","Milk Afterglow"],
  ["シルキー・オレ","ミルクのまろやかさが先立ちつつ、","後味にしっかり珈琲が残る絶妙さ。","Silky Café au Lait"],
  ["ダブルノート・オレ","ひと口の中で甘みと苦みが","順に響いて、静かに溶け合います。","Double Note au Lait"],
  ["シルクと焙煎","シルクのような口当たりに","冴えたローストが重なります。","Silk and Roast"],
  ["柔光のオレ","ほのかな明るさを残す液面。","味わいは甘みとコクの間です。","Soft Light au Lait"],
  ["スウィート・ハーモニー","わずかにミルクが微笑む完璧な均衡。","甘美な余韻が静かに響きます。","Sweet Harmony"],
  ["奇跡の黄金比カフェオレ","一滴の狂いもない完全黄金比カフェオレ。","コクと甘みが完璧に溶け合いました。","Golden-Ratio Café au Lait"],
  ["ディープ・ハーモニー","エスプレッソの意志が静かに勝る均衡。","重厚かつシルキーな口当たりです。","Deep Harmony"],
  ["焙煎のハーモニー","甘い飲み口のすぐあとに","香ばしいローストが続きます。","Roasted Harmony"],
  ["琥珀色の均衡","ミルクと珈琲が寄り添い、","苦みの輪郭が少し見えます。","Amber Balance"],
  ["ロースト・オレ","焙煎の香ばしさがミルクに溶け出し、","心地よい深みをもたらしています。","Roasted Café au Lait"],
  ["深みのカフェオレ","焙煎の香りがひと足先に立ち、","ミルクの甘さがあとを追います。","Deep Café au Lait"],
  ["ビターカラメル・オレ","カラメルを思わせる香り。","苦みの角はミルクで丸くなります。","Bitter Caramel au Lait"],
  ["クレマの余韻","珈琲の厚みが口に残り、","ほのかな甘さが長く続きます。","Crema Afterglow"],
  ["焙煎キャラメル","香ばしさに甘い香りが重なり、","少しビターな後味へ変わります。","Roasted Caramel"],
  ["ビターシルク・ラテ","ほろ苦さははっきりと、","口当たりはまだ絹のようです。","Bitter Silk Latte"],
  ["ビターリッチ・ブレンド","力強い苦みを包み込む上質なスチーム。","大人のための豊かなカフェオレです。","Bitter-Rich Blend"],
  ["月影のオレ","落ち着いた茶色の液面に","珈琲の香りが静かに立ちます。","Moonshadow au Lait"],
  ["ロースト・ベルベット","しっとりとした口当たり。","深い焙煎が余韻に続きます。","Velvet Roast"],
  ["夕凪のブレンド","波のない液面に香りが立ち、","後味に静かな苦みが残ります。","Evening Calm Blend"],
  ["ナッティ・ロースト","ナッツのような香ばしさに、","ミルクの甘みがよく合います。","Nutty Roast"],
  ["午後の深煎りオレ","深煎りの香りを先に感じ、","後味はミルクで落ち着きます。","Afternoon Dark au Lait"],
  ["焦がし糖のオレ","焦がし糖のような甘い香り。","飲み終わりにほろ苦さが残ります。","Burnt Sugar au Lait"],
  ["ココア・ロースト","ココアを思わせるコクがあり、","ミルクが香りを引き立てます。","Cocoa Roast"],
  ["夕影ラテ","やや暗い茶色の液面から、","焙煎と甘い香りが立ちます。","Evening Shade Latte"],
  ["深琥珀ブレンド","深い琥珀色のひと口目。","後味に焙煎が長く残ります。","Deep Amber Blend"],
  ["焙煎香のカップ","珈琲の香りが強く広がり、","ミルクが舌触りを整えます。","Roast Aroma Cup"],
  ["コク深クレマ","クレマの香ばしさが立ち、","かすかな甘みが追いかけます。","Full Crema"],
  ["エスプレッソ・ヴェール","エスプレッソが先に香り、","薄く広がったミルクが続きます。","Espresso Veil"],
  ["チョコレート・ロースト","ビターチョコのような後味。","温かなミルクが苦みを包みます。","Chocolate Roast"],
  ["宵のエスプレッソオレ","珈琲の香りがしっかり立ち、","ミルクは後味にそっと残ります。","Dusk Espresso au Lait"],
  ["カフェ・コン・パンナ風オレ","濃厚な珈琲が主役を堂々と務める。","ミルクは贅沢なアクセントです。","Con Panna Café au Lait"],
  ["濃紺のクレマ","見た目は暗く、香りは豊か。","泡の端にほのかなミルクが残ります。","Indigo Crema"],
  ["ミルクの一筆","濃い珈琲の上に白い筋。","小さな甘さが余韻をやわらげます。","Milk Brushstroke"],
  ["焦がし栗のブレンド","焼いた栗を思わせる香り。","少量のミルクがコクを足します。","Roasted Chestnut Blend"],
  ["ねっとりクレマ","濃いクレマがゆっくり広がり、","白い泡の甘さが後味を支えます。","Dense Crema"],
  ["エスプレッソ・マキアート","濃厚なブラックの海に浮かぶミルク泡。","鮮烈な苦みと微かな甘みの共演。","Espresso Macchiato"],
  ["クレマの小島","深煎りの液面に白い泡が浮き、","ところどころに甘みを感じます。","Crema Island"],
  ["ダーク・アンバー","暗い琥珀色のひと口。","焙煎のコクが長く残ります。","Dark Amber"],
  ["夜更けのカフェ","深い香りが静かに立ち、","わずかな甘さが後から届きます。","Late Night Café"],
  ["ビターカカオの一杯","カカオのような苦みが広がり、","ミルクの香りがわずかに残ります。","Bitter Cacao Cup"],
  ["蒸気のエスプレッソ","湯気に濃い焙煎香が乗る。","後味にかすかな丸みがあります。","Steaming Espresso"],
  ["ミッドナイト・ブレンド","深い色の液面から焙煎が香り、","余韻にほのかな甘みが残ります。","Midnight Blend"],
  ["トースト・ブラック","焼きたてのような香ばしさ。","苦みにはミルクの丸みが残ります。","Toasted Black"],
  ["薄泡の深煎り","細かな泡の奥に深煎りの香り。","ほぼブラックらしい切れ味です。","Dark Roast with Fine Foam"],
  ["ナイトロースト","甘みは奥にかすかに残り、","焙煎の香りが主役になります。","Night Roast"],
  ["ダーク・ドリップ","圧倒的な深煎りの芳醇が満ちる。","ミルクは隠し味として息づきます。","Dark Drip"],
  ["ビター・ドリフト","濃い苦みがゆっくり広がり、","余韻に焙煎の甘さが出ます。","Bitter Drift"],
  ["深夜のクレマ","黒に近い液面をクレマが縁取り、","焙煎の香りが長く続きます。","Midnight Crema"],
  ["一筋のミルク","濃い珈琲に白い筋が残り、","苦みに短い甘みを添えます。","Milk Streak"],
  ["深煎りの残光","深い苦みのあとに、","ごくわずかな甘さが光ります。","Dark Roast Afterlight"],
  ["黒曜ドリップ","黒曜石のような色合い。","味には焙煎の厚みがあります。","Obsidian Drip"],
  ["濃密ロースト","深煎りの香りが口いっぱいに。","ミルクの気配はごくわずかです。","Dense Roast"],
  ["黒蜜ロースト","苦みの奥に黒蜜のような香り。","余韻は濃く、穏やかに続きます。","Dark Syrup Roast"],
  ["墨夜のカップ","夜を映したように深い色。","焙煎の香りがまっすぐ立ちます。","Ink Night Cup"],
  ["宵闇のプレリュード","漆黒に混ざる一筋のミルクの軌跡。","ほぼ完全な苦みの世界が完成しました。","Prelude to Night"],
  ["完全無欠の漆黒ブラック","一滴のミルクも許さぬ孤高の漆黒。","極限まで研ぎ澄まされた重厚なコク。","Midnight Black"],
];

const CafeNotes = (function () {
  function indexFor(stats) {
    // Use the same integer units as the rules so exact half points round up.
    const total = stats.filled * BoardRules.Q_SCALE;
    const rounded = total ? Math.floor((200 * stats.blackSumQ + total) / (2 * total)) : 50;
    return Math.max(0, Math.min(100, rounded));
  }
  function at(stats, lang) {
    const index = indexFor(stats);
    const [name, firstLine, secondLine, englishName] = CAFE_NOTES[index];
    let englishComment;
    if (index === 0) englishComment = "Fresh dairy aroma\nRound and creamy";
    else if (index < 25) englishComment = "Silky steamed milk\nA whisper of roast";
    else if (index < 46) englishComment = "Soft caramel aroma\nMilk leads the cup";
    else if (index === 50) englishComment = "Milk and coffee meet\nIn perfect balance";
    else if (index < 56) englishComment = "Sweetness and roast\nMeet in the finish";
    else if (index < 80) englishComment = "Roast comes first\nWith a creamy finish";
    else if (index < 100) englishComment = "Bold and aromatic\nA trace of milk";
    else englishComment = "Deep roasted finish\nRich black coffee";
    return {
      number: String(index).padStart(3, "0"),
      name: lang === "ja" ? name : englishName,
      comment: lang === "ja" ? firstLine + "\n" + secondLine : englishComment,
    };
  }

  return {at, indexFor};
})();
