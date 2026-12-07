// Antrenman planı. img: img/<klasör>/0.jpg ve 1.jpg (free-exercise-db, Unlicense)
const CARDIO_MORNING = "25–30 dk kardiyo (15 eğim, 5 hız)";
const CARDIO_EVENING = "15–20 dk yürüyüş (15 eğim, 5 hız)";

const PLAN = [
  {
    day: "Pazartesi", short: "Pzt", title: "İtiş Günü", sub: "Göğüs, Omuz ve Arka Kol",
    exercises: [
      { id: "incline-db-press", tr: "Üst Göğüs Dambıl İtiş", en: "Incline Dumbbell Press", sets: 4, reps: "10–12", img: "Incline_Dumbbell_Press", desc: "Hafif eğimli sehpada dambılları yukarı it." },
      { id: "chest-press-machine", tr: "Makinede Göğüs İtiş", en: "Chest Press Machine", sets: 3, reps: "10–12", img: "Machine_Bench_Press", desc: "Oturarak kolları öne doğru it." },
      { id: "seated-db-shoulder-press", tr: "Oturarak Omuz İtiş", en: "Seated Dumbbell Shoulder Press", sets: 3, reps: "10–12", img: "Dumbbell_Shoulder_Press", desc: "Dik sehpada dambılları baş üzerine it." },
      { id: "pec-deck", tr: "Göğüs Sıkıştırma", en: "Pec Deck Fly", sets: 3, reps: "12–15", img: "Butterfly", desc: "Kelebek makinesinde kolları ortada birleştir." },
      { id: "db-lateral-raise", tr: "Omuz Yana Açış", en: "Dumbbell Lateral Raise", sets: 3, reps: "12–15", img: "Side_Lateral_Raise", desc: "Ayakta dambılları yanlara omuz hizasına kaldır." },
      { id: "tricep-pushdown", tr: "Kabloda Arka Kol İtiş", en: "Cable Tricep Pushdown", sets: 3, reps: "12–15", img: "Triceps_Pushdown_-_Rope_Attachment", desc: "Dirsekleri sabit tutup halatı aşağı bastır." },
    ],
  },
  {
    day: "Salı", short: "Sal", title: "Çekiş Günü", sub: "Sırt ve Ön Kol",
    exercises: [
      { id: "lat-pulldown", tr: "Üstten Geniş Çekiş", en: "Lat Pulldown", sets: 4, reps: "10–12", img: "Wide-Grip_Lat_Pulldown", desc: "Makinedeki uzun barı üst göğsüne doğru çek." },
      { id: "seated-cable-row", tr: "Oturarak Karına Çekiş", en: "Seated Cable Row", sets: 3, reps: "10–12", img: "Seated_Cable_Rows", desc: "Oturarak tutamacı karnına doğru çek." },
      { id: "one-arm-db-row", tr: "Tek Kol Dambıl Çekiş", en: "One-Arm Dumbbell Row", sets: 3, reps: "10–12", img: "One-Arm_Dumbbell_Row", desc: "Bir elinle sehpadan destek alıp diğer elinle dambılı kalçana çek." },
      { id: "face-pull", tr: "Yüze Çekiş", en: "Face Pull", sets: 3, reps: "12–15", img: "Face_Pull", desc: "Kablo halatını göz hizana doğru çek, arka omzu çalıştırır." },
      { id: "db-bicep-curl", tr: "Ayakta Dambıl Ön Kol", en: "Dumbbell Bicep Curl", sets: 3, reps: "10–12", img: "Dumbbell_Bicep_Curl", desc: "Dambılları sırayla omzuna doğru bük." },
      { id: "hammer-curl", tr: "Çekiç Tutuş Ön Kol", en: "Hammer Curl", sets: 3, reps: "12", img: "Hammer_Curls", desc: "Dambılları avuç içlerin birbirine bakacak şekilde kaldır." },
    ],
  },
  {
    day: "Çarşamba", short: "Çar", title: "Bacak ve Karın", sub: "Diz Dostu",
    exercises: [
      { id: "db-rdl", tr: "Kalça Menteşesi", en: "Dumbbell Romanian Deadlift", sets: 4, reps: "10–12", img: "Romanian_Deadlift", desc: "Dizleri çok hafif kırık sabit tutup kalçayı geriye iterek eğil ve kalk. (Görselde bar var, sen dambılla yap.)" },
      { id: "hip-thrust", tr: "Kalça İtiş", en: "Hip Thrust", sets: 4, reps: "12", img: "Barbell_Hip_Thrust", desc: "Sırtını sehpaya yaslayıp kalçandaki ağırlığı yukarı it." },
      { id: "lying-leg-curl", tr: "Yatarak Arka Bacak", en: "Lying Leg Curl", sets: 3, reps: "12–15", img: "Lying_Leg_Curls", desc: "Yüzüstü uzanıp makinedeki silindiri kalçana doğru çek." },
      { id: "hip-abduction", tr: "Kalça Açış Makinesi", en: "Hip Abduction", sets: 3, reps: "15", img: "Thigh_Abductor", desc: "Oturarak bacakları yanlara doğru aç." },
      { id: "plank", tr: "Plank (Karın Sabitleme)", en: "Plank", sets: 3, reps: "45 sn", unit: "sn", img: "Plank", desc: "Dirsekler üzerinde vücudu dümdüz tutup karnı sık." },
      { id: "reverse-crunch", tr: "Ters Mekik", en: "Reverse Crunch", sets: 3, reps: "15", noWeight: true, img: "Reverse_Crunch", desc: "Sırtüstü yatıp dizleri göğse doğru çek." },
    ],
  },
  {
    day: "Perşembe", short: "Per", title: "İtiş Günü – 2. Tur", sub: "Göğüs, Omuz ve Arka Kol",
    exercises: [
      { id: "flat-db-press", tr: "Düz Sehpa Dambıl İtiş", en: "Flat Dumbbell Press", sets: 4, reps: "10–12", img: "Dumbbell_Bench_Press", desc: "Düz sehpada dambılları yukarı it." },
      { id: "incline-chest-press", tr: "Üst Göğüs Makine İtiş", en: "Incline Chest Press", sets: 3, reps: "10–12", img: "Leverage_Incline_Chest_Press", desc: "Eğimli makinede kolları öne it." },
      { id: "shoulder-press-machine", tr: "Makinede Omuz İtiş", en: "Shoulder Press Machine", sets: 3, reps: "10–12", img: "Machine_Shoulder_Military_Press", desc: "Oturarak tutamaçları yukarı it." },
      { id: "cable-crossover", tr: "Kabloda Göğüs Sıkıştırma", en: "Cable Crossover", sets: 3, reps: "12–15", img: "Cable_Crossover", desc: "İki yandan kabloları göğüs önünde birleştir." },
      { id: "cable-lateral-raise", tr: "Kabloda Yana Açış", en: "Cable Lateral Raise", sets: 3, reps: "12–15", img: "Cable_Seated_Lateral_Raise", desc: "Tek kolla kabloyu yana omuz hizasına kaldır. (Görselde oturarak çift kol; sen ayakta tek kol yap.)" },
      { id: "overhead-tricep", tr: "Baş Üstü Arka Kol", en: "Overhead Cable Tricep Extension", sets: 3, reps: "12–15", img: "Cable_Rope_Overhead_Triceps_Extension", desc: "Halatı başının arkasından öne doğru uzat." },
    ],
  },
  {
    day: "Cuma", short: "Cum", title: "Çekiş Günü – 2. Tur", sub: "Sırt ve Ön Kol",
    exercises: [
      { id: "close-grip-pulldown", tr: "Dar Tutuş Üstten Çekiş", en: "Close-Grip Lat Pulldown", sets: 4, reps: "10–12", img: "Close-Grip_Front_Lat_Pulldown", desc: "Dar tutamaçla barı göğsüne çek." },
      { id: "chest-supported-row", tr: "Sırt Makinesi", en: "Chest Supported Row / T-Bar", sets: 3, reps: "10–12", img: "Lying_T-Bar_Row", desc: "Göğsünü sehpaya dayayıp ağırlığı kendine çek." },
      { id: "straight-arm-pulldown", tr: "Düz Kol Aşağı Bastırma", en: "Straight-Arm Pulldown", sets: 3, reps: "12–15", img: "Straight-Arm_Pulldown", desc: "Dirsekleri bükmeden barı kalçana doğru bastır." },
      { id: "reverse-pec-deck", tr: "Ters Kelebek", en: "Reverse Pec Deck", sets: 3, reps: "12–15", img: "Reverse_Machine_Flyes", desc: "Kelebek makinesine ters oturup kolları geriye aç." },
      { id: "ez-bar-curl", tr: "Z-Bar Ön Kol", en: "EZ-Bar Curl", sets: 3, reps: "10–12", img: "EZ-Bar_Curl", desc: "Kıvrımlı bar ile ön kol çalış." },
      { id: "incline-db-curl", tr: "Sehpada Ön Kol", en: "Incline Dumbbell Curl", sets: 3, reps: "12", img: "Incline_Dumbbell_Curl", desc: "Hafif eğimli sehpaya yaslanıp dambılları yukarı bük." },
    ],
  },
  {
    day: "Cumartesi", short: "Cmt", title: "Bacak ve Karın – 2. Tur", sub: "Diz Dostu",
    eveningLabel: "Ağırlık Sonrası Kardiyo",
    exercises: [
      { id: "cable-pull-through", tr: "Kabloda Kalça Çekiş", en: "Cable Pull-Through", sets: 4, reps: "12", img: "Pull_Through", desc: "Makineye arkanı dönüp halatı bacak arasından kalçanı sıkarak çek." },
      { id: "single-leg-bridge", tr: "Tek Bacak Kalça Köprüsü", en: "Single-Leg Glute Bridge", sets: 3, reps: "12", noWeight: true, img: "Single_Leg_Glute_Bridge", desc: "Yerde sırtüstü yatıp tek ayakla kalçayı yukarı kaldır." },
      { id: "seated-leg-curl", tr: "Oturarak Arka Bacak", en: "Seated Leg Curl", sets: 3, reps: "12–15", img: "Seated_Leg_Curl", desc: "Oturarak silindiri aşağı doğru çek." },
      { id: "hip-adduction", tr: "İç Bacak Makinesi", en: "Hip Adduction", sets: 3, reps: "15", img: "Thigh_Adductor", desc: "Oturarak bacakları ortada birleştir." },
      { id: "cable-crunch", tr: "Kabloda Karın Sıkıştırma", en: "Cable Crunch", sets: 3, reps: "15", img: "Cable_Crunch", desc: "Diz çöküp halatı baş hizasında tutarak öne eğil." },
      { id: "russian-twist", tr: "Yan Karın", en: "Russian Twist", sets: 3, reps: "20", img: "Russian_Twist", desc: "Oturup gövdeyi sağa ve sola çevir." },
    ],
  },
  {
    day: "Pazar", short: "Paz", title: "Tam Dinlenme", sub: "Kas onarımı ve toparlanma",
    rest: true, exercises: [],
  },
];
