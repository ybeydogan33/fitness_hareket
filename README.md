# Antrenman Takip

Göğüs / sırt / omuz programı için mobil uyumlu antrenman rehberi.

- Günün hareketleri sırayla alt alta: hareketli görsel, kısa açıklama, set × tekrar, YouTube video araması
- Off günü haftalık seçilir, diğer 6 gün sırayla kayar (Göğüs → Sırt → Omuz → Göğüs → Sırt → Omuz)
- Off günü seçimi telefonun tarayıcısında saklanır, sunucu gerekmez

Program depodaki `program.json` dosyasında durur; sitedeki **Düzenle** sekmesinden şablona göre değiştirilip GitHub'a kaydedilir (bir kerelik, sadece bu depoya `Contents: Read and write` izinli bir GitHub anahtarı gerekir). `data.js`teki metin yedek/varsayılan programdır. Görseller İngilizce ada göre `exercise-index.js`teki listeden eşleştirilir; `img/` içinde olmayanlar free-exercise-db GitHub deposundan yüklenir.

Hareket görselleri: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense).
