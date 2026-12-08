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
Tek Kol Dambıl Çekiş veya Sırt Makinesi | One-Arm Dumbbell Row / Chest Supported Row | 3x10–12 | Bir elinle sehpadan destek alıp diğer elinle dambılı kalçana çek. Ya da göğsünü sırt makinesine dayayıp kendine çek.
Kabloda Arka Kol İtiş | Cable Tricep Pushdown | 3x12–15 | Dirsekleri sabit tutup düz barı aşağı bastır.
Baş Üstü Kablo Arka Kol | Overhead Cable Extension | 3x12–15 | Halatı başının arkasından öne doğru uzat.
Halat Arka Kol İtiş | Rope Pushdown | 3x12–15 | Halatı aşağı bastır, en altta uçları iki yana aç.

# Çarşamba, Pazar: Omuz ve Karın (Diz Dostu)
Oturarak Omuz İtiş | Dumbbell / Machine Shoulder Press | 4x10–12 | Dik sehpada dambılları ya da makinede tutamaçları baş üzerine it.
Omuz Yana Açış | Dumbbell / Cable Lateral Raise | 4x12–15 | Dambılları ya da kabloyu yanlara omuz hizasına kaldır.
Arka Omuz Açış | Reverse Pec Deck / Face Pull | 3x12–15 | Kelebek makinesine ters oturup kolları geriye aç. Ya da kablo halatını göz hizana doğru çek.
Dambıl Omuz Silkme | Dumbbell Shrugs | 3x12–15 | Dambıllar yanında, kolları bükmeden omuzlarını kulaklarına doğru kaldır.
Ayakta Kabloda Gövde Çevirme | Cable Woodchopper | 3x15 (her yön) | Kabloyu çapraz şekilde, gövdeni döndürerek çek. Kalçanı sabit tut.
Asılarak Diz Çekme veya Ayakta Yan Eğilme | Hanging Knee Raise / Side Bend | 3x15 | Bardan asılıp dizlerini göğsüne doğru çek (görselde bacaklar düz, sen dizlerini bük). Alternatif: ayakta elinde dambılla yana eğil.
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
  "one-arm dumbbell row / chest supported row": "One-Arm_Dumbbell_Row",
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
  "hanging knee raise / side bend": "Hanging_Leg_Raise",
  "hanging knee raise": "Hanging_Leg_Raise",
  "side bend": "Dumbbell_Side_Bend",
  "flat dumbbell press": "Dumbbell_Bench_Press",
  "incline chest press": "Leverage_Incline_Chest_Press",
  "overhead cable tricep extension": "Cable_Rope_Overhead_Triceps_Extension",
  "close-grip lat pulldown": "Close-Grip_Front_Lat_Pulldown",
  "straight-arm pulldown": "Straight-Arm_Pulldown",
  "incline dumbbell curl": "Incline_Dumbbell_Curl",
  "dumbbell romanian deadlift": "Romanian_Deadlift",
  "hip thrust": "Barbell_Hip_Thrust",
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
};

// Programın kaydedildiği GitHub deposu
const REPO = "ybeydogan33/fitness_hareket";
const PROGRAM_FILE = "program.json";

const DAY_NAMES = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const DAY_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
