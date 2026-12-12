# ComandăLocal

Site în limba română pentru comenzi de la Bravo, Amore Sushi, Panda, Farmacie, Magazin de flori, Șampanie și băuturi alcoolice, Samurai Sushi, Davidan și Casa perfectă și curată. Clientul completează formularul și trimite comanda direct pe Telegram printr-un Cloudflare Worker; pagina nu redirecționează clientul în Telegram.

## Activarea trimiterii comenzilor în Telegram

Site-ul GitHub Pages este static, așa că tokenul Telegram nu trebuie pus în `index.html` sau în alt cod trimis browserului. Pentru trimitere directă, configurează `worker.js` ca Cloudflare Worker:

1. Creează un bot cu `@BotFather` în Telegram și copiază tokenul privat. Nu îl publica și nu îl trimite în conversații.
2. Deschide conversația cu botul și apasă **Start**.
3. Află ID-ul numeric al conversației tale (de exemplu, printr-un bot de tip `getUpdates` după ce ai scris botului) și păstrează-l privat.
4. În Cloudflare, creează un Worker nou și publică conținutul din `worker.js`.
5. În Worker **Settings → Variables and Secrets**, adaugă ca **secrets** `TELEGRAM_BOT_TOKEN` (tokenul de la BotFather) și `TELEGRAM_CHAT_ID` (ID-ul conversației destinatare). Nu le adăuga în repository.
6. Pentru numerele magazinelor, adaugă tot ca **secret** `STORE_PHONE_NUMBERS`, cu o valoare JSON. Exemplu de structură:

   ```json
   {
     "Amore Sushi": [{"number": "+373 XX XXX XXX"}],
     "Bravo": [{"number": "+373 XX XXX XXX"}],
     "Davidan": [
       {"label": "Iuliana", "number": "0XXXXXXXX"},
       {"number": "0XXXXXXXX"}
     ]
   }
   ```

   Adaugă doar magazinele pentru care ai număr. Aceste contacte apar numai în mesajele trimise de Worker către conversația Telegram configurată; nu sunt incluse în site sau în repository. Nu publica valoarea secretului.
7. În `index.html`, înlocuiește `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev` din `ORDER_API_URL` cu URL-ul Worker-ului publicat și salvează modificarea.
8. Pentru ca botul să poată trimite mesaje, ai nevoie să fi pornit conversația cu botul; apoi testează o comandă.

Worker-ul acceptă cereri doar de la originea GitHub Pages a acestui repository și trimite prin Telegram numele, telefonul, adresa și detaliile comenzii. Formularul nu impune un prefix anume pentru telefon; câmpul indică exemplul `061234567`. Dacă este configurat `STORE_PHONE_NUMBERS`, atașează fiecărui magazin comandat numărul lui de telefon, vizibil doar în conversația Telegram destinatară. Mesajul include suma produselor și livrarea, iar totalul de plată apare pe ultimul rând, evidențiat cu aldine. Pentru Farmacie, Magazin de flori și Șampanie și băuturi alcoolice, clientul poate descrie produsele dorite fără să introducă prețuri; Telegram indică suma și totalul ca parțiale, fără să estimeze produsele neprețuite. Pentru comenzile de flori și băuturi, formularul oferă și apel direct către curier la 060304052 pentru clarificări. Florăria este deschisă între 09:00 și 20:00, iar magazinul de băuturi între 09:00 și 22:00. Configurează politicile de confidențialitate și păstrează tokenul botului secret. Înainte de configurare, formularul nu trimite nicio comandă și afișează un mesaj informativ.

Primul magazin comandat este inclus în taxa de livrare, iar fiecare magazin suplimentar adaugă 10 lei. După modificarea `worker.js`, publică din nou codul în Cloudflare pentru ca validarea prețului și notificările comenzilor să rămână sincronizate cu site-ul.

Clientul alege mai întâi produsele, apoi localitatea și datele pentru livrare. Apăsarea unei fotografii de produs o deschide mărită, fără decupare. Selecția temporară este păstrată la revenirea în magazin, dar este inclusă în comandă numai după apăsarea „Salvează produsele”. Înainte de trimitere, pagina afișează suma produselor, livrarea și totalul de plată. Produsele unui magazin pot fi eliminate din sumar, iar totalul se recalculează. Pentru produse introduse manual fără preț, totalul este marcat ca parțial; interpretarea prețurilor trebuie păstrată în concordanță cu `getProductSubtotal` din `worker.js`.

Catalogul Amore Sushi afișează toate cele 84 de produse și imaginile lor într-o singură listă, fără categorii. Produsele selectate și totalul lor sunt atașate comenzii către curier.

Catalogul Davidan afișează produsele de patiserie într-o singură listă, cu prețurile și fotografiile lor. Produsele și totalul lor sunt atașate comenzii către curier.

Catalogul Casa perfectă și curată afișează produsele de îngrijire a copiilor, produsele din hârtie, articolele de curățenie și produsele de îngrijire personală într-o singură listă, cu prețurile lizibile din fotografiile furnizate. Imaginile decupate și optimizate din `assets/casa-curata-catalog/` nu afișează etichetele de preț de la raft.

Catalogul Bravo afișează toate produsele într-o singură listă, fără categorii. Pentru fiecare pizza, alege prin buton radio felia de 130 g (26 MDL) sau pizza întreagă de 520 g (105 MDL). Coca-Cola și Sprite de 0,5 l au prețul afișat per unitate.

Catalogul Panda afișează 24 de produse și prețurile într-o singură listă, fără categorii. Cele 22 de fotografii incluse în meniu sunt asociate produselor pe care le ilustrează; produsele fără fotografie în sursă nu primesc imagini inventate. Cafeaua, cocktailurile și băuturile cu sau fără alcool nu sunt incluse; catalogul se oprește la produsele dinainte de King Burger. Selecția include prețul fiecărui produs în suma comenzii.

Catalogul Samurai Sushi include Uramaki, Tempura, Gunkan, Hossomaki, Nigiri, Poke Bowl, Roll Dog, Sushi Burger și Seturi, cu produse selectabile, fotografiile disponibile și prețurile din meniurile furnizate. Cele 25 de seturi vizibile în capturile de meniu au fotografii asociate individual; produsele adăugate sunt Lovitura Samuraiului, Set Aiko și Set California. PDF-ul Uramaki include fotografii pentru primele 10 produse; celelalte produse nu au fotografii în fișier. Uramaki și Tempura permit alegerea porției de 4 sau 8 bucăți folosind prețurile din fotografiile meniului. Hossomaki oferă aceleași opțiuni, iar până la primirea unui preț separat pentru fiecare porție folosește prețul listat în PDF.

Evenimentul „Răzuiește și câștigă” afișează bannerul sezonier până la 30 decembrie 2026 inclusiv, după ora Europei/Chișinăului; de la 31 decembrie bannerul dispare automat și revine imaginea obișnuită. Un browser poate juca o dată pe zi. Rezultatul este stabilit de Worker cu șanse egale, iar premiul este ales dintre codurile promoționale active care oferă o reducere imediată la livrare. La câștig, pagina afișează artificii și suma reducerii, apoi completează și validează automat codul în formular; dacă numărul de telefon nu este completat, reducerea se activează automat după introducerea lui. Butonul „Continuă comanda” închide dialogul și duce clientul la următorul câmp necesar din formular. Pentru afișarea bannerului și acordarea premiilor, publică `worker.js` în Cloudflare și rulează migrarea `migrations/0005_scratch_attempts.sql` în baza D1 `PROMO_DB`. Păstrează configurat un secret stabil `PROMO_TRACKING_SECRET`; identificatorul browserului este pseudonimizat înainte de salvare. Ștergerea datelor site-ului din browser poate crea un identificator nou.

Cât timp dialogul de răzuire este deschis, pagina din fundal nu poate fi derulată; derularea revine după închiderea lui.

## Publicare GitHub Pages

În repository mergi la **Settings → Pages**, alege **Deploy from a branch**, ramura `main` și folderul `/ (root)`. Site-ul este la `https://curierfloresti.github.io/comenzi-magazine/` după publicare.

## Prezența în Google

Pagina are titlu, descriere, adresă canonică și date structurate pentru serviciul de livrare din Florești, Republica Moldova. Pentru a ajuta Google să descopere site-ul:

1. În [Google Search Console](https://search.google.com/search-console/), adaugă proprietatea de tip „Prefix URL” `https://curierfloresti.github.io/comenzi-magazine/` și verifică proprietatea folosind metoda oferită de Google.
2. În secțiunea „Sitemapuri”, trimite `https://curierfloresti.github.io/comenzi-magazine/sitemap.xml`. Folosește „Inspectarea adresei URL” pentru a verifica pagina principală și a solicita indexarea.
3. Dacă serviciul este eligibil, creează sau revendică un [Profil de companie pe Google](https://www.google.com/business/) și completează numai informații reale și actuale despre serviciu și zona deservită.

Fișierul `robots.txt` din acest repository este publicat sub `/comenzi-magazine/`; Google caută regulile robots la rădăcina domeniului, `/robots.txt`. Prin urmare, trimite sitemapul direct în Search Console. Indexarea și poziția în rezultate sunt decise de Google și nu pot fi garantate.

Logo-urile magazinelor și imaginile din cataloage folosesc variante WebP `*-optimized.webp`, redimensionate pentru afișare pe telefon; imaginile originale rămân păstrate. Dacă un logo nu se încarcă în varianta WebP, pagina încearcă imaginea originală și ascunde imaginea numai dacă eșuează și aceasta. Service worker-ul păstrează în cache logo-urile WebP după primul răspuns reușit pe care îl interceptează. Pentru fiecare fotografie JPG sau PNG adăugată la catalog, creează varianta WebP cu același nume de bază plus `-optimized` în directorul ei; catalogul revine la original dacă varianta optimizată lipsește sau nu se încarcă.

## Administrarea stării comenzilor

`admin.html` oferă autentificare, controlul stării comenzilor, statistici și configurarea site-ului. Statisticile afișează accesările, comenzile acceptate de Telegram (fără a stoca datele clienților), valoarea plăților pentru comenzile cu prețuri complete și numărul/media recenziilor aprobate, pe zi, săptămână, lună și an, după ora Europei/Chișinăului. Accesările de pe același browser sunt numărate cel mult o dată la 30 de minute; intervalul este păstrat local în browser, astfel încât reîncărcările rapide nu adaugă vizualizări. Ștergerea datelor site-ului sau folosirea altui browser/dispozitiv creează un contor separat. Butonul „Resetează vizitele la zero” începe o nouă perioadă de numărare doar pentru accesări; comenzile, vânzările și recenziile rămân neschimbate, iar evenimentele vechi expiră conform retenției existente. După autentificare, browserul păstrează local un token de sesiune (nu parola), care expiră după 30 de zile fără utilizare și se reînnoiește la accesarea administrației; butonul „Ieșire” revocă sesiunea. Tokenul este verificat și stocat numai ca hash în KV-ul Worker-ului. Browserul mai salvează local un marcaj pentru excluderea vizitelor acelui dispozitiv din statistici; marcajul rămâne după ieșirea din administrație și se elimină doar când se șterg datele site-ului. Evenimentele anonime sunt păstrate 400 de zile în binding-ul KV `ORDERS_STATUS`. Setările permit adăugarea, editarea și ștergerea localităților și tarifelor, schimbarea programului zilnic și a disponibilității magazinelor, precum și publicarea unui anunț temporar. Tarifele și localitățile se pot salva separat cu butonul „Salvează setările localităților”; butonul general salvează celelalte setări. Programul și disponibilitatea sunt verificate atât în formular, cât și pe Worker înainte de trimiterea comenzii. Recenziile au două evaluări (comandă și viteza livrării), un comentariu de cel mult 200 de caractere și un nume public opțional. Fiecare comandă acceptată de Telegram primește un token unic, iar Worker-ul permite o singură recenzie pentru fiecare comandă; browserul păstrează tokenurile până când recenziile sunt trimise. Ștergerea datelor browserului înainte de trimiterea recenziei pierde tokenurile salvate local. Recenziile rămân ascunse până când le aprobi din panoul de administrare și pot fi respinse și șterse definitiv. Pagina publică afișează cele mai recente 100 de recenzii aprobate. Worker-ul oferă configurarea publică la `/config`, înregistrează accesările la `/visit`, gestionează setările prin `/admin/settings`, statisticile prin `/admin/statistics` și participanții activi la promoții prin `/admin/promo-entries`, alături de rutele `/status`, `/reviews`, `/admin/auth`, `/admin/logout`, `/admin/status` și `/admin/reviews`. Nu pune parola în cod, URL, GitHub sau mesaje.

În administrație, apasă pe numele unei opțiuni pentru a o deschide ori închide; închiderea nu salvează modificările. În „Coduri promoționale”, poți adăuga o reducere aplicată o singură dată în perioada de 30 de zile sau una aplicată la o livrare aleasă, între a 2-a și a 10-a; poți modifica ori șterge codurile active din listă. Folosește „Salvează setările” pentru program și anunț sau butonul separat pentru localități.

Codul promoțional este opțional; clientul poate trimite comanda fără el. Dacă îl folosește, completează numărul de telefon afișat cu exemplul `061234567` și apasă „Aplică” o singură dată; nu se impune un prefix telefonic anume. Primul cod introdus este rezervat acelui număr timp de 30 de zile de la apăsarea „Aplică”; comenzile ulterioare nu prelungesc termenul. Dacă o comandă este trimisă în perioada aceasta, sistemul recunoaște automat numărul și urmărește progresul fără reintroducerea codului. În administrație apare lista codurilor active, numărul de telefon, tipul reducerii și timpul rămas până la expirare. Reducerea standard se aplică o singură dată în perioada de 30 de zile; promoția cu livrare aleasă se aplică o singură dată, la comanda selectată între a 2-a și a 10-a. După fiecare comandă, clientul vede câte livrări mai are până la reducerea aleasă. Numărătoarea începe de la zero pentru fiecare perioadă nouă de valabilitate. Comenzile noi se înregistrează în D1 numai cu starea, valoarea livrării și datele necesare promoției; numele, adresa și numărul de telefon nu sunt copiate în istoricul comenzilor. Istoricul vechi din KV nu este șters, dar nu intră în noua numărătoare. Numărul de telefon pentru codurile active este păstrat în D1 până la expirare; codurile expirate sunt eliminate la următoarea validare, trimitere a comenzii promoționale sau încărcare a listei. HMAC-ul numărului este folosit pentru asocierea sigură a progresului comenzilor. Pentru ca istoricul să rămână stabil dacă se schimbă tokenul Telegram, setează opțional secretul Cloudflare Worker `PROMO_TRACKING_SECRET` și păstrează-l neschimbat. Coșul se salvează automat numai în browserul/dispozitivul curent și se șterge după trimiterea reușită a comenzii; datele personale din formular nu sunt salvate în coș.

Pentru instalarea inițială, creează un KV namespace în Cloudflare și atașează-l la Worker cu binding `ORDERS_STATUS`. Creează și o bază D1, rulează în consola SQL migrarea `migrations/0001_promo_entries.sql`, apoi `migrations/0002_one_promo_per_phone.sql`, `migrations/0003_promo_first_order_window.sql`, `migrations/0004_promo_expiry_from_application.sql` și `migrations/0005_scratch_attempts.sql`, după care atașează baza la Worker cu binding-ul `PROMO_DB`. Configurează secretele `ORDERS_ADMIN_PASSWORD` și `PROMO_TRACKING_SECRET`, apoi publică `worker.js`. După modificarea Worker-ului, publică-l din nou în Cloudflare ca recenziile, statisticile, codurile promoționale și jocul de răzuire să poată funcționa. Publică apoi site-ul cu pagina `admin.html`. După configurare, lasă localitatea, numele, telefonul și adresa necompletate și scrie exact `admin` în câmpul „Detalii suplimentare” pentru a deschide automat pagina de autentificare, apoi introdu parola păstrată în secretul Worker. Poți deschide direct administratorul actualizat la `https://curierfloresti.github.io/comenzi-magazine/admin.html?v=promo-selected-delivery-20261209`. Cuvântul `admin` nu este o parolă: pagina poate fi accesată de oricine, dar schimbarea stării comenzilor și aprobarea recenziilor necesită autentificare.

## Instalare pe Android

Site-ul poate fi instalat din Google Chrome pe Android: deschide site-ul, apasă meniul **⋮** și alege **Instalează aplicația** sau **Adaugă pe ecranul principal**. Site-ul rămâne disponibil în browser; aplicația folosește aceeași pagină și același sistem de comenzi. Este necesară conexiune la internet pentru încărcarea catalogului și trimiterea comenzilor.

Pe iPhone, deschide site-ul în Safari și alege **Partajează → Adaugă la ecranul principal**. Pentru a vedea o pictogramă actualizată, poate fi necesar să elimini pictograma veche de pe ecranul principal și să adaugi din nou site-ul.

## Aplicația Android

Codul aplicației Android se află în `android/`. Aplicația deschide site-ul existent într-un WebView și are nevoie de internet pentru catalog și comenzi. Fluxul GitHub Actions construiește un APK release nesemnat; înainte de distribuire, APK-ul trebuie aliniat și semnat cu `zipalign` și `apksigner`. Cheia de semnare trebuie păstrată privată și în siguranță: actualizările unui APK instalat trebuie semnate cu aceeași cheie.
