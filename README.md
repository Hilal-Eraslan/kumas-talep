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

Kod düzeni: `harf-yıl-ay-sıra`, örneğin `M-26-12-001`. Harfler: `M` metraj, `K` kartela, `N` numune topu, `T` tarafımca sunulan. Sıra her harf ve ay için 001'den başlar. Yıl ve ay, kaydın tarihinden alınır. Talepte birden fazla tip seçildiyse harf, seçilenlerden metraj, kartela, numune topu sırasında ilk gelenindir.

Kumaşı bulmak için Liste sekmesindeki aramaya kodu yazın (`m2612001` de olur).

Excel dosyaları [ExcelJS](https://github.com/exceljs/exceljs) (MIT) ile oluşturulur.
