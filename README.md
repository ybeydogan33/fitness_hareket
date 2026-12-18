# Antrenman Takip

Göğüs / sırt / omuz programı için mobil uyumlu antrenman rehberi ve gün sonu kalori hesabı.

- Günün hareketleri sırayla alt alta: hareketli görsel, kısa açıklama, çalışan bölge / nerede yanmalı, set × tekrar, YouTube video araması
- Kalori sekmesi: gün sonunda adım, spor ve yemekler yazılır; Gemini (kullanıcının kendi ücretsiz anahtarıyla) yemek ve spor kalorilerini tahmin eder, açık BMR (Mifflin-St Jeor) × 1.2 + ek yakım − alınan olarak hesaplanır; günler tarihiyle saklanır (grafik, haftalık/aylık toplam, CSV yedek)
- Ne yesem?: yazı ya da ekran görüntüsüyle seçenekler verilir, Gemini günün kalan bütçesine göre en iyisini ve porsiyonunu (tabak/kase) söyler
- Off günü haftalık seçilir, diğer 6 gün sırayla kayar (Göğüs → Sırt → Omuz → Göğüs → Sırt → Omuz)
- Off günü seçimi telefonun tarayıcısında saklanır, sunucu gerekmez

Program depodaki `program.json` dosyasında durur; sitedeki **Düzenle** sekmesinden şablona göre değiştirilip GitHub'a kaydedilir (bir kerelik, sadece bu depoya `Contents: Read and write` izinli bir GitHub anahtarı gerekir). `data.js`teki metin yedek/varsayılan programdır. Görseller İngilizce ada göre `exercise-index.js`teki listeden eşleştirilir; `img/` içinde olmayanlar free-exercise-db GitHub deposundan yüklenir.

Hareket görselleri: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense).

## Giriş

`index.php` giriş kapısıdır: giriş yapılmışsa uygulamayı (`app.html`) açar, yapılmamışsa temaya uygun giriş ekranını gösterir ("Beni hatırla": o cihazda 1 yıl). Kullanıcı adı/şifre Ayarlar → Site girişi'nden belirlenir, hash'li olarak veri klasöründe durur (`auth.php`). Giriş kurulana kadar site SiteGround "Protected URLs" kilidiyle korunur; kurulunca o kilit kaldırılabilir.

## Kayıtlar

`api.php` (SiteGround, PHP): profil, gün sonu kayıtları, günlük "Ne yesem?" sohbetleri ve fotoğraflar sunucuda, web'den erişilemeyen `antrenman-data/` klasöründe (public_html'in dışında; yazılamazsa `antrenman/_data/`, erişimi kapalı) saklanır. Sunucu yoksa (localhost) tarayıcıda tutulur.

## Yayın

`main`e her push, GitHub Actions ile siteyi SiteGround'a yükler: https://yavuz.beydogan.com/antrenman/ (`.github/workflows/deploy.yml`, SSH + rsync). Klasöre özel ayarlar `server/antrenman.htaccess`te; sunucuda bu dosya yoksa ilk yüklemede kopyalanır, varsa (şifre kilidi eklenmiş olabilir) dokunulmaz.
