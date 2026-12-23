// ============================================================
//  VARSAYILAN ANTRENMAN PROGRAMI (şablon formatında)
//  Asıl program GitHub'daki program.json dosyasında durur (sitede "Düzenle" sekmesinden değiştirilir).
//  Bu metin sadece program.json okunamazsa ve "Varsayılana dön"de kullanılır.
// ============================================================
const DEFAULT_PROGRAM = `SABAH: 07.15 · 25–30 dk yürüyüş (15 eğim, 5 hız)
AKŞAM: 20.00 · 50–55 dk ağırlık antrenmanı
SONRA: Ağırlıktan hemen sonra 15–20 dk yürüyüş (15 eğim, 5 hız)
OFF: Cuma

# Pazartesi, Perşembe: Göğüs ve Ön Kol
Üst Göğüs Dambıl İtiş | Incline Dumbbell Press | 4x10–12 | Hafif eğimli sehpada dambılları yukarı it.
Makinede Göğüs İtiş | Chest Press Machine | 3x10–12 | Oturarak kolları öne doğru it.
Göğüs Sıkıştırma | Pec Deck Fly / Cable Crossover | 3x12–15 | Kelebek makinesinde ya da iki yandan kablolarla kolları göğüs önünde birleştir.
Ayakta Dambıl Ön Kol | Dumbbell Bicep Curl | 3x10–12 | Dambılları sırayla omzuna doğru bük.
Çekiç Tutuş Ön Kol | Hammer Curl | 3x12 | Dambılları avuç içlerin birbirine bakacak şekilde kaldır.
Z-Bar veya Kabloda Ön Kol | Cable Curl / EZ-Bar Curl | 3x12–15 | Kablo tutamacını ya da Z-barı dirsekleri sabit tutarak omzuna doğru bük.

# Salı, Cumartesi: Sırt ve Arka Kol
Üstten Geniş Çekiş | Lat Pulldown | 4x10–12 | Makinedeki uzun barı üst göğsüne doğru çek.
Oturarak Karına Çekiş | Seated Cable Row | 3x10–12 | Oturarak tutamacı karnına doğru çek.
Dar Tutuş Önden Çekiş | Close-Grip Lat Pulldown | 3x10–12 | Aynı çekiş makinesinde dar (V) tutamakla tutamacı göğsüne çek, dirsekleri aşağı-geriye indir.
Kabloda Arka Kol İtiş | Cable Tricep Pushdown | 3x12–15 | Dirsekleri sabit tutup düz barı aşağı bastır.
Makinede Arka Kol (Dips Makinesi) | Dip Machine | 3x12–15 | Oturup tutamaçları kollarını tam düzeltene kadar aşağı it, yavaşça geri gel.
Halat Arka Kol İtiş | Rope Pushdown | 3x12–15 | Halatı aşağı bastır, en altta uçları iki yana aç.

# Çarşamba, Pazar: Omuz ve Bacak (Diz Dostu)
Oturarak Omuz İtiş | Dumbbell / Machine Shoulder Press | 4x10–12 | Dik sehpada dambılları ya da makinede tutamaçları baş üzerine it.
Omuz Yana Açış | Dumbbell / Cable Lateral Raise | 4x12–15 | Dambılları ya da kabloyu yanlara omuz hizasına kaldır.
Dambıl Omuz Silkme | Dumbbell Shrugs | 3x12–15 | Dambıllar yanında, kolları bükmeden omuzlarını kulaklarına doğru kaldır.
Oturarak Ön Bacak | Leg Extension | 3x12–15 | Makineye otur, silindiri ayak bileğinin önüne al, bacaklarını yukarı kaldırıp yavaşça indir. Hafif ağırlık; en üstte dizi kilitleme, dizde ağrı ya da tıklama olursa hareketi kısalt.
Yatarak Arka Bacak | Lying Leg Curl | 3x12–15 | Yüzüstü uzan, silindiri topuklarına doğru bük. Hafif ağırlık; silindiri kalçana kadar getirme, yarı yolda dur (dizin çok bükülünce menisküs sıkışır).
Makinede Dış Kalça Açış | Hip Abduction | 3x15 | Makineye otur, dizlerini pedlerle dışa doğru aç, yavaşça kapat. Hafif ağırlık.
`;

// Elle seçilmiş görseller (İngilizce ad → img klasörü). Burada olmayanlar otomatik eşleştirilir.
const IMG_MAP = {
  "incline dumbbell press": "Incline_Dumbbell_Press",
  "chest press machine": "Machine_Bench_Press",
  "pec deck fly / cable crossover": "Butterfly",
  "pec deck fly": "Butterfly",
  "cable crossover": "Cable_Crossover",
  "dumbbell bicep curl": "Dumbbell_Bicep_Curl",
  "hammer curl": "Hammer_Curls",
  "cable curl / ez-bar curl": "Standing_Biceps_Cable_Curl",
  "cable curl": "Standing_Biceps_Cable_Curl",
  "ez-bar curl": "EZ-Bar_Curl",
  "lat pulldown": "Wide-Grip_Lat_Pulldown",
  "seated cable row": "Seated_Cable_Rows",
    "one-arm dumbbell row": "One-Arm_Dumbbell_Row",
  "chest supported row": "Lying_T-Bar_Row",
  "cable tricep pushdown": "Triceps_Pushdown",
  "overhead cable extension": "Cable_Rope_Overhead_Triceps_Extension",
  "rope pushdown": "Triceps_Pushdown_-_Rope_Attachment",
  "dumbbell / machine shoulder press": "Dumbbell_Shoulder_Press",
  "dumbbell shoulder press": "Dumbbell_Shoulder_Press",
  "machine shoulder press": "Machine_Shoulder_Military_Press",
  "shoulder press machine": "Machine_Shoulder_Military_Press",
  "dumbbell / cable lateral raise": "Side_Lateral_Raise",
  "dumbbell lateral raise": "Side_Lateral_Raise",
  "cable lateral raise": "Cable_Seated_Lateral_Raise",
  "reverse pec deck / face pull": "Reverse_Machine_Flyes",
  "reverse pec deck": "Reverse_Machine_Flyes",
  "face pull": "Face_Pull",
  "dumbbell shrugs": "Dumbbell_Shrug",
  "cable woodchopper": "Standing_Cable_Wood_Chop",
  "close-grip lat pulldown": "Close-Grip_Front_Lat_Pulldown",
  "dip machine": "Dip_Machine",
  "ab crunch machine": "Ab_Crunch_Machine",
  "hanging knee raise / side bend": "Hanging_Leg_Raise",
  "hanging knee raise": "Hanging_Leg_Raise",
  "side bend": "Dumbbell_Side_Bend",
  "flat dumbbell press": "Dumbbell_Bench_Press",
  "incline chest press": "Leverage_Incline_Chest_Press",
  "overhead cable tricep extension": "Cable_Rope_Overhead_Triceps_Extension",
  "straight-arm pulldown": "Straight-Arm_Pulldown",
  "incline dumbbell curl": "Incline_Dumbbell_Curl",
  "dumbbell romanian deadlift": "Romanian_Deadlift",
  "hip thrust": "Barbell_Hip_Thrust",
  "leg extension": "Leg_Extensions",
  "lying leg curl": "Lying_Leg_Curls",
  "seated leg curl": "Seated_Leg_Curl",
  "hip abduction": "Thigh_Abductor",
  "hip adduction": "Thigh_Adductor",
  "plank": "Plank",
  "reverse crunch": "Reverse_Crunch",
  "cable crunch": "Cable_Crunch",
  "russian twist": "Russian_Twist",
  "cable pull-through": "Pull_Through",
  "single-leg glute bridge": "Single_Leg_Glute_Bridge",
  "glute bridge": "Barbell_Glute_Bridge",
};

// Programın kaydedildiği GitHub deposu
const REPO = "ybeydogan33/fitness_hareket";
const PROGRAM_FILE = "program.json";

const DAY_NAMES = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const DAY_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

// ============================================================
//  HEDEF BÖLGE: hareket hangi kası çalıştırır, nerede yanma hissetmelisin.
//  Anahtar: İngilizce ad (küçük harf). "a / b" yazılan hareketlerde parçalara da bakılır.
//  mus: kaslar "ana|yardımcı" (kodlar app.js MUSCLES'ta) · m: çalışan bölge · f: nerede hissetmelisin · w: başka yerde hissedersen
// ============================================================
const TARGETS = {
  "incline dumbbell press": { mus: "ch,fd|tri", m: "Üst göğüs · ön omuz · arka kol", f: "Göğsün üst kısmında, köprücük kemiğinin hemen altında.", w: "Daha çok omzunda hissedersen sehpanın eğimini azalt, dirsekleri biraz içeri al." },
  "chest press machine": { mus: "ch|fd,tri", m: "Göğüs (orta) · arka kol", f: "Göğsün ortasında, iterken göğüs kaslarının sıkıştığını hissetmelisin.", w: "Omuzlar öne kalkıyorsa sırtını iyice yasla, kürek kemiklerini geride tut." },
  "pec deck fly": { mus: "ch|fd", m: "Göğüs (iç ve orta)", f: "Göğsün ortasında, kolları birleştirirken iki göğüs arasının sıkışması.", w: "Omzun önü yanıyorsa kolları daha az geriye aç." },
  "cable crossover": { mus: "ch|fd", m: "Göğüs (iç ve alt)", f: "Göğsün ortası ve alt kısmı, eller birleşince.", w: "Kollarınla değil göğsünle çek; dirsekleri hafif bükük sabit tut." },
  "dumbbell bicep curl": { mus: "bi|fa", m: "Ön kol (pazı / biceps)", f: "Kolunun önünde, dirsekle omuz arasındaki kasta.", w: "Bel ya da omuz çalışıyorsa ağırlığı azalt, gövdeni sallama." },
  "hammer curl": { mus: "bi,fa|", m: "Ön kol (pazının dışı) · önkol", f: "Kolun ön-dış kısmında ve dirseğin altındaki önkolda.", w: "Bilek ağrırsa ağırlığı azalt." },
  "cable curl": { mus: "bi|fa", m: "Ön kol (pazı / biceps)", f: "Pazının tamamında, en üstte sıkıştır.", w: "Dirsekler öne kayarsa omuz devreye girer; dirsekleri gövdene yapıştır." },
  "ez-bar curl": { mus: "bi|fa", m: "Ön kol (pazı / biceps)", f: "Pazının tamamında.", w: "Belinden destek alma, dik dur." },
  "lat pulldown": { mus: "la|bi,rd,mb", m: "Sırtın yanları (kanatlar) · ön kol", f: "Koltuk altından beline doğru inen kaslarda, sırtının yanlarında.", w: "Sadece kollar yanıyorsa barı ellerinle değil dirseklerinle aşağı çektiğini düşün." },
  "seated cable row": { mus: "mb,la|bi,rd,tr", m: "Sırtın ortası · kanatlar · arka omuz", f: "İki kürek kemiğinin arasında, sırtın ortasında; çekince kürek kemiklerini birbirine yaklaştır.", w: "Belin yanıyorsa geriye yatma, gövdeni dik ve sabit tut." },
  "close-grip lat pulldown": { mus: "la|bi,mb", m: "Sırtın yanları (alt kanatlar) · sırt ortası", f: "Sırtının yanlarında, belin biraz üstünde; dirsekler aşağı inince.", w: "Ön kol çok yanıyorsa tutuşu gevşet, dirseklerinle çek." },
  "cable tricep pushdown": { mus: "tri|", m: "Arka kol (triceps)", f: "Kolunun arkasında, dirsekle omuz arası; en altta kol tam düzken.", w: "Omuz yanıyorsa dirsekler kımıldıyordur; dirsekleri yanlara sabitle." },
  "dip machine": { mus: "tri|ch,fd", m: "Arka kol (triceps) · alt göğüs", f: "Kolunun arkasında; kollar tam düzleşirken.", w: "Omzun önü ağrırsa daha az aşağı in, hareketi kısalt." },
  "rope pushdown": { mus: "tri|", m: "Arka kol (triceps, dış kısım)", f: "Kolunun arkası ve dış yanı; en altta halatı açınca.", w: "Bilek yanıyorsa ağırlığı azalt, bilekleri düz tut." },
  "dumbbell shoulder press": { mus: "fd,sd|tri,tr", m: "Omuz (ön ve yan) · arka kol", f: "Omuzların üstünde ve önünde.", w: "Belin kavisleniyorsa sırtını sehpaya yasla, ağırlığı azalt." },
  "machine shoulder press": { mus: "fd,sd|tri,tr", m: "Omuz (ön ve yan) · arka kol", f: "Omuzların üstünde ve önünde.", w: "Boyun yanıyorsa omuzlarını kulaklardan uzak tut." },
  "dumbbell lateral raise": { mus: "sd|tr", m: "Omuz (yan) — omza genişlik veren kas", f: "Omzun dış yanında, kolun en üst kısmında.", w: "Boyun/trapez yanıyorsa ağırlığı azalt, omuzlarını kaldırma; kolları omuz hizasından yukarı çıkarma." },
  "cable lateral raise": { mus: "sd|tr", m: "Omuz (yan)", f: "Omzun dış yanında.", w: "Boyun yanıyorsa omuzunu aşağıda tut." },
  "reverse pec deck": { mus: "rd|mb,tr", m: "Arka omuz · sırtın üstü", f: "Omzun arkasında ve kürek kemiklerinin üstünde.", w: "Sırtın ortası çok çalışıyorsa kürek kemiklerini fazla sıkıştırma, kollarla geriye aç." },
  "face pull": { mus: "rd|mb,tr", m: "Arka omuz · sırtın üstü", f: "Omuzların arkasında.", w: "Kollar yanıyorsa ağırlığı azalt, dirsekleri yukarıda tut." },
  "dumbbell shrugs": { mus: "tr|", m: "Trapez (boyun ile omuz arası)", f: "Boynunla omzun arasındaki kasta, en üstte 1 sn bekle.", w: "Omuzlarını döndürme, sadece yukarı-aşağı." },
  "ab crunch machine": { mus: "ab|ob", m: "Karın (ön, özellikle üst kısım)", f: "Karnının ön tarafında, göğsün altından göbeğe kadar.", w: "Kollar ya da boyun yanıyorsa ağırlığı azalt; kendini kollarınla değil karnını büzerek çek." },
  "glute bridge": { mus: "gl|ha,lb", m: "Kalça · arka bacak", f: "Kalçanda, en üstte sıkınca.", w: "Belin yanıyorsa belini fazla kavisleme; arka bacak kramp girerse ayakları kalçana biraz yaklaştır." },
  "hip abduction": { mus: "abd|gl", m: "Dış kalça (kalçanın yanı)", f: "Kalçanın dış yanında.", w: "Dizinde ağrı olursa ağırlığı azalt ve açıklığı kısalt." },
  "hip adduction": { mus: "ad|", m: "İç bacak (uyluğun iç tarafı)", f: "Uyluğunun iç tarafında.", w: "Dizinin iç tarafında ağrı olursa hareketi bırak ya da ağırlığı çok azalt." },
  "cable pull-through": { mus: "gl,ha|lb", m: "Kalça · arka bacak", f: "Kalçanda ve uyluğun arkasında, doğrulurken.", w: "Belinde hissedersen sırtını düz tut, hareketi kollarla değil kalçayla yap." },
  "leg extension": { mus: "qu|", m: "Ön bacak (uyluğun önü)", f: "Uyluğunun ön tarafında, dizin üstünde.", w: "Dizinin içinde ağrı ya da tıklama hissedersen ağırlığı azalt, hareketi kısalt ya da bırak." },
  "lying leg curl": { mus: "ha|ca", m: "Arka bacak (uyluğun arkası)", f: "Uyluğunun arkasında.", w: "Dizinin arkasında ağrı olursa daha az bük; silindiri kalçana kadar getirme." },
  "plank": { mus: "ab|ob,lb", m: "Karın · bel · tüm gövde", f: "Karnın tamamında, titreme normal.", w: "Bel ağrırsa kalçan düşmüştür: kalçanı biraz kaldır, karnını sık; gerekirse dizleri yere koy." },
};
