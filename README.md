# Talep Arşivi

Telefonda çalışan kumaş talep, sunum ve aylık iyi iş takip uygulaması. İnternetsiz de açılır.

## GitHub'a yükleme

1. GitHub'da **New repository** deyin. Ad: `kumas-talep`, görünürlük: **Public**. **Create repository**'ye basın.
2. **uploading an existing file** bağlantısına tıklayın. Bu klasörün **içindeki tüm dosyaları** (klasörün kendisini veya zip'i değil) sürükleyip bırakın, **Commit changes** deyin.
3. **Settings > Pages** bölümünde Branch: `main`, klasör: `/ (root)` seçip **Save** deyin.
4. Birkaç dakika sonra adresiniz açılır: `https://KULLANICI-ADINIZ.github.io/kumas-talep/`

## Telefona ekleme

- **iPhone:** Adresi Safari'de açın, Paylaş > **Ana Ekrana Ekle**.
- **Android:** Adresi Chrome'da açın, ⋮ > **Ana ekrana ekle** / **Uygulamayı yükle**.

Kayıt girmeye ana ekrandaki simgeden başlayın. iPhone'da Safari'de girilen kayıtlar ana ekrandaki uygulamada görünmez.

## Veriler

- Kayıtlar ve görseller yalnızca o telefonda saklanır, GitHub'a gitmez.
- Telefonlar arasında eşitleme yoktur. İki ayrı telefonda kayıt girilirse ikisi de aynı kodu üretebilir.
- **Yedek** sekmesinden düzenli yedek alın ve dosyayı telefon dışında bir yerde saklayın. Uygulamayı ya da tarayıcı verilerini silmek kayıtları da siler.
- Uygulama dosyalarını GitHub'da güncellemek telefondaki kayıtları silmez.

## Kodlar

Kod düzeni: `harf-yılay-sıra`, örneğin `M-2612-0001`. Harfler: `M` metraj, `K` kartela, `N` numune topu, `S` sunduğum. Sıra her harf ve ay için 0001'den başlar. Eski düzendeki kodlar (`M-26-12-001`, `T-26-12-001`) değişmez ve aranabilir; aynı ayda eski kod varsa sıra oradan devam eder. Tedarikçiden gelen her kumaşın kendi kodu vardır: tedarikçinin ilk 3 harfi, yıl, ay ve sıra (`GÖK-2612-0001`). Yıl ve ay, kaydın tarihinden alınır. Talepte birden fazla tip seçildiyse harf, seçilenlerden metraj, kartela, numune topu sırasında ilk gelenindir.

Kumaşı bulmak için Liste sekmesindeki aramaya kodu yazın (`m26120001` de olur, tedarikçi kodu da yazılabilir).

Excel dosyaları [ExcelJS](https://github.com/exceljs/exceljs) (MIT) ile oluşturulur.
