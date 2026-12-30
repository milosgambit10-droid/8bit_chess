8BIT CHESS — ANDROID + SUPABASE PROJEKAT

ŠTA JE PRIPREMLJENO
- Originalni HTML Artifakt ostaje u www/index.html.
- Dodata je kompatibilna zamena za Claude servise: Supabase baza, anonimna autentifikacija,
  Storage za fajlove i preuzimanje fajlova.
- Dodati su SQL šema i podešavanje projekta.
- Lokalni deo igre i localStorage/IndexedDB ostaju na uređaju.
- Supabase SDK se učitava tek kada aplikacija zatraži online funkciju, pa lokalni režimi
  mogu da se pokrenu i bez konekcije.
- Dodat je GitHub Actions workflow za automatsku izradu debug APK-a.

SUPABASE PROJEKAT JE VEĆ POVEZAN
- Project URL i javni publishable key već su upisani u www/supabase-config.js.
- Tabela app_documents, tabela app_locks, RLS pravila, funkcija za kratke brave,
  Storage bucket club-files i Realtime publikacija već su kreirani u povezanom projektu.
- Ne kopiraj service_role/secret ključ u aplikaciju. Ugrađeni publishable key je javni
  klijentski ključ i namenjen je za ovakvu upotrebu.
- Jedino podešavanje koje moraš ručno proveriti: Supabase Dashboard > Authentication >
  Sign In / Providers > Anonymous Sign-Ins > Enable. Aplikacija koristi anonimnu sesiju
  za povezivanje sa bazom; ne traži e-mail registraciju za ovaj backend.

IZRADA APK-A PREKO GITHUB ACTIONS
1. Napravi prazan GitHub repository.
2. Otpakuj ceo ZIP i postavi sve fajlove, uključujući skriveni folder .github.
3. Otvori repository > Actions.
4. Izaberi "Build 8bit Chess APK" i klikni "Run workflow".
5. Kada se završi, otvori uspešan workflow run i preuzmi artifact
   "8bit-chess-debug-apk". U ZIP-u je app-debug.apk.

LOKALNA IZRADA NA RAČUNARU
Potrebni su Node.js LTS, Android Studio i Android SDK. U ovom folderu:
  npm install
  npx cap add android
  npx cap sync android
  npx cap open android
U Android Studio: Build > Build Bundle(s) / APK(s) > Build APK(s).

VAŽNA OGRANIČENJA / BEZBEDNOST
- Ovaj paket nije gotov APK. Okruženje u kome je projekat pripremljen nema Android SDK,
  a preuzimanje npm zavisnosti nije završeno; zato APK nije moguće ovde kompajlirati.
- GitHub workflow pravi debug APK za instalaciju/testiranje, ne potpisani release APK za Play Store.
- Online funkcije zahtevaju da Anonymous Sign-Ins bude uključen u Supabase Authentication.
- Ovo je početna implementacija kompatibilnosti sa Claude DB API-jem. Pre javnog objavljivanja
  treba dodati strožu autorizaciju po klubu/meču, serversku validaciju poteza i rezultata,
  zaštitu od varanja, moderaciju prijava/poruka i rate limits.
- Korisnički nalozi igre se čuvaju u postojećem lokalnom modelu; Supabase anonimni identitet
  veže cloud sesiju za instalaciju/uređaj. Prenos naloga između uređaja zahteva zasebnu
  migraciju prijave na trajni Supabase Auth nalog.
- Supabase SDK se preuzima sa CDN-a; online režim zato zahteva internet vezu.
- Stockfish se u originalnom HTML-u i dalje učitava sa CDN-a. Potpuno offline analiza
  zahteva lokalno pakovanje odgovarajućeg Stockfish WASM/JS build-a.
